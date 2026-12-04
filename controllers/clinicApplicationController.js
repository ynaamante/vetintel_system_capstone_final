const db = require('../config/db');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const path = require('path');
const { serializeClinic } = require('./clinicController');
const { sendOwnerCredentials, sendApplicationInformationRequest } = require('../utils/mailer');
const { logAudit } = require('../utils/audit');

const reviewable = ['pending', 'under_review', 'needs_information'];
const positions = ['Clinic Owner', 'Authorized Clinic Representative'];
const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const revisionFields = {
  clinicName: 'Clinic name', clinicEmail: 'Clinic email', clinicPhone: 'Clinic contact number',
  ownerName: 'Applicant name', ownerEmail: 'Applicant email', ownerPhone: 'Applicant contact number',
  applicantRole: 'Position / role', staffCount: 'Estimated staff accounts', clinicAddress: 'Clinic address',
};
const addressFields = { street: 'Street / building', barangay: 'Barangay', municipality: 'Municipality / city', province: 'Province' };
const revisionPagePath = '/api/clinic-applications/revision';
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const text = value => typeof value === 'string' ? value.trim() : '';
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

function applicationRevisionUrl(req) {
  const explicitUrl = text(process.env.CLINIC_APPLICATION_REVISION_URL);
  const railwayDomain = text(process.env.RAILWAY_PUBLIC_DOMAIN);
  const deploymentOrigin = text(process.env.RENDER_EXTERNAL_URL) || (railwayDomain ? `https://${railwayDomain}` : '');
  if (explicitUrl || deploymentOrigin) {
    let url;
    try {
      url = explicitUrl ? new URL(explicitUrl) : new URL(revisionPagePath, deploymentOrigin);
    } catch { /* Report invalid configuration below. */ }
    if (url?.protocol === 'https:' && !url.username && !url.password && !loopbackHosts.has(url.hostname)) return url;
    fail(503, 'Configure CLINIC_APPLICATION_REVISION_URL with the public HTTPS revision page.');
  }

  const localAddress = req.socket?.remoteAddress;
  if (process.env.NODE_ENV !== 'production' && loopbackHosts.has(req.hostname) &&
      ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(localAddress)) {
    return new URL(revisionPagePath, `http://localhost:${req.socket.localPort}`);
  }
  fail(503, 'Configure CLINIC_APPLICATION_REVISION_URL with the public HTTPS revision page.');
}

function statusOf(clinic) {
  const status = clinic.metadata?.application?.status || clinic.metadata?.status || 'pending';
  if (['active', 'suspended', 'pending_activation'].includes(status)) return 'approved';
  return status;
}

function applicationBody(clinic) {
  return { ...serializeClinic(clinic), applicationStatus: statusOf(clinic) };
}

async function transaction(work) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const handle = fn => async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try { await fn(req, res); }
  catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'The designated administrator email is already in use.' });
    if (error.status) return res.status(error.status).json({ error: error.message });
    next(error);
  }
};

async function getClinic(client, id, lock = false) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 1 || numericId > 2147483647) fail(400, 'Invalid clinic application ID.');
  const { rows: [clinic] } = await client.query(
    'SELECT * FROM clinics WHERE id = $1 AND NOT COALESCE(archived, false)' + (lock ? ' FOR UPDATE' : ''), [numericId],
  );
  if (!clinic?.metadata?.application) fail(404, 'Clinic application not found.');
  return clinic;
}

async function saveClinic(client, clinic, metadata) {
  const { rows: [updated] } = await client.query(
    'UPDATE clinics SET metadata = $2, updated_at = now() WHERE id = $1 RETURNING *', [clinic.id, metadata],
  );
  return updated;
}

function auditClinicAction(client, req, clinic, action, oldStatus, newStatus, reason) {
  return logAudit({
    user_id: req.user.id,
    role: req.user.role,
    action,
    table_name: 'clinics',
    record_id: clinic.id,
    old_data: { status: oldStatus },
    new_data: { status: newStatus, clinic_name: clinic.name },
    reason,
    ip_address: req.ip,
  }, client);
}

async function accountReady(client, clinic, lock = false) {
  const administratorId = clinic.metadata.application.administrator?.userId;
  if (!administratorId) return false;
  const { rows: [account] } = await client.query(
    "SELECT u.is_active, u.must_change_password FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 AND u.clinic_id = $2 AND lower(r.name) IN ('clinic_owner','owner')" + (lock ? ' FOR SHARE OF u' : ''),
    [administratorId, clinic.id],
  );
  return account?.is_active === true && account.must_change_password === false;
}

exports.detail = handle(async (req, res) => {
  const clinic = await getClinic(db, req.params.id);
  const setupReady = clinic.metadata.status === 'pending_activation' && await accountReady(db, clinic);
  res.json({ ...applicationBody(clinic), setupReady });
});

exports.review = handle(async (req, res) => {
  const action = req.body?.action;
  const reason = text(req.body?.reason);
  if (!['start_review', 'request_information', 'reject'].includes(action)) fail(422, 'Choose a valid review action.');
  if (action !== 'start_review' && (!reason || reason.length > 2000)) fail(422, 'Enter a reason of up to 2,000 characters.');

  let token;
  let revisionUrl;
  if (action === 'request_information') {
    const url = applicationRevisionUrl(req);
    token = crypto.randomBytes(32).toString('base64url');
    url.hash = token;
    revisionUrl = url.href;
  }

  const updated = await transaction(async client => {
    const clinic = await getClinic(client, req.params.id, true);
    const previousStatus = statusOf(clinic);
    if (!reviewable.includes(previousStatus)) fail(409, 'This application has already been decided.');
    const status = action === 'reject' ? 'rejected' : action === 'request_information' ? 'needs_information' : 'under_review';
    if (action === 'start_review' && !['pending', 'needs_information'].includes(previousStatus)) {
      fail(409, 'Only a pending application or an application awaiting information can be moved into review.');
    }
    const auditAction = {
      start_review: 'Started clinic application review',
      request_information: 'Requested clinic application information',
      reject: 'Rejected clinic application',
    }[action];
    await auditClinicAction(client, req, clinic, auditAction, previousStatus, status, reason);
    const { applicationRevision, ...metadata } = clinic.metadata;
    return saveClinic(client, clinic, {
      ...metadata,
      status: status === 'rejected' ? 'rejected' : 'pending',
      application: {
        ...metadata.application,
        status,
        reviewedAt: new Date().toISOString(),
        reviewedBy: req.user.id ?? null,
        reviewReason: action === 'start_review' ? metadata.application.reviewReason ?? null : reason,
      },
      ...(token ? { applicationRevision: { digest: hashToken(token), expiresAt: Date.now() + 7 * 86400000 } } : {}),
    });
  });

  if (action !== 'request_information') return res.json(applicationBody(updated));

  const email = text(updated.metadata.application.ownerEmail);
  let delivery = { sent: false, reason: 'The applicant email is missing or invalid.' };
  if (emailPattern.test(email)) {
    try {
      delivery = await sendApplicationInformationRequest({
        email, applicantName: updated.metadata.application.ownerName, clinicName: updated.name, reason, revisionUrl,
      });
    } catch {
      delivery = { sent: false, reason: 'The mail provider could not send the information request.' };
    }
  }
  res.json({ ...applicationBody(updated), informationDelivery: { email, ...delivery } });
});

async function findRevision(client, token, lock = false) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) fail(404, 'This revision link is invalid or expired.');
  const { rows: [clinic] } = await client.query(
    "SELECT * FROM clinics WHERE metadata->'applicationRevision'->>'digest' = $1 AND NOT COALESCE(archived, false)" +
      (lock ? ' FOR UPDATE' : ''), [hashToken(token)],
  );
  if (!clinic || statusOf(clinic) !== 'needs_information' || !(Number(clinic.metadata.applicationRevision.expiresAt) > Date.now())) {
    fail(404, 'This revision link is invalid or expired.');
  }
  return clinic;
}

exports.revisionPage = (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.sendFile(path.join(__dirname, '../LandingPage/ApplicationRevision.html'));
};

exports.revisionDetails = handle(async (req, res) => {
  const clinic = await findRevision(db, text(req.body?.token));
  const application = clinic.metadata.application;
  const fields = Object.fromEntries(Object.keys(revisionFields).map(key => [key, application[key] ?? null]));
  res.json({
    ...fields, clinicName: fields.clinicName || clinic.name, reviewReason: application.reviewReason,
    addressParts: application.addressParts,
  });
});

exports.revise = handle(async (req, res) => {
  const { token, staffCount, response, addressParts, ...fields } = req.body || {};
  if (!Number.isSafeInteger(staffCount) || staffCount < 1 || text(response).length > 2000) {
    fail(422, 'Enter a positive whole number of staff accounts and a response of up to 2,000 characters.');
  }
  await transaction(async client => {
    const clinic = await findRevision(client, text(token), true);
    const { applicationRevision, application, ...metadata } = clinic.metadata;
    const revised = { ...application, staffCount };
    for (const key of Object.keys(revisionFields)) {
      if (key === 'staffCount' || (key === 'clinicAddress' && application.addressParts) || !Object.hasOwn(fields, key)) continue;
      revised[key] = text(fields[key]);
      if (revised[key].length > (key === 'clinicAddress' ? 500 : 254)) fail(422, `${revisionFields[key]} is too long.`);
      if (['clinicEmail', 'ownerEmail'].includes(key) && !emailPattern.test(revised[key])) {
        fail(422, `Enter a valid ${revisionFields[key].toLowerCase()}.`);
      }
      if (['clinicName', 'clinicPhone', 'ownerName', 'clinicAddress'].includes(key) && !revised[key]) {
        fail(422, `${revisionFields[key]} is required.`);
      }
    }
    if (!positions.includes(revised.applicantRole)) fail(422, 'Select your position in the clinic.');
    if (addressParts && application.addressParts) {
      revised.addressParts = Object.fromEntries(Object.keys(addressFields).map(key => [key, text(addressParts[key])]));
      if (['street', 'municipality', 'province'].some(key => !revised.addressParts[key]) ||
          Object.values(revised.addressParts).some(value => value.length > 160)) {
        fail(422, 'Complete the street, municipality, and province using up to 160 characters per field.');
      }
      revised.clinicAddress = Object.values(revised.addressParts).filter(Boolean).join(', ');
    }
    const showValue = value => value === '' || value == null ? null : value;
    const changes = Object.keys(revisionFields).flatMap(key => {
      const previous = showValue(application[key]);
      const current = showValue(revised[key]);
      return previous === current ? [] : [{ label: revisionFields[key], previous, current }];
    });
    await client.query('UPDATE clinics SET name = $2, email = $3, phone = $4, address = $5, owner = $6 WHERE id = $1', [
      clinic.id, revised.clinicName || clinic.name, revised.clinicEmail || clinic.email, revised.clinicPhone || clinic.phone,
      revised.clinicAddress || clinic.address, revised.applicantRole === 'Clinic Owner' ? revised.ownerName || clinic.owner : null,
    ]);
    await saveClinic(client, clinic, {
      ...metadata, status: 'pending',
      application: {
        ...revised,
        previousSelection: null,
        revisionChanges: changes,
        status: 'under_review',
        applicantResponse: text(response) || null, revisedAt: new Date().toISOString(),
      },
    });
  });
  res.json({ status: 'under_review' });
});

exports.approve = handle(async (req, res) => {
  if (req.body?.authorityConfirmed !== true) fail(422, 'Confirm the designated administrator?s authority before approving.');
  const adminName = text(req.body?.administratorName);
  const adminEmail = text(req.body?.administratorEmail).toLowerCase();
  if (!adminName || adminName.length > 160 || !emailPattern.test(adminEmail) || adminEmail.length > 254) {
    fail(422, 'Enter the designated clinic administrator’s full name and email.');
  }
  const temporaryPassword = crypto.randomBytes(12).toString('base64url');
  const passwordHash = await bcrypt.hash(temporaryPassword, 10);
  const updated = await transaction(async client => {
    const clinic = await getClinic(client, req.params.id, true);
    if (!['pending', 'under_review'].includes(statusOf(clinic))) fail(409, 'This application is not ready for approval.');
    const { applicationRevision, application, ...metadata } = clinic.metadata;
    if (!positions.includes(application.applicantRole)) fail(422, 'Review and confirm the applicant’s position before approving.');
    const { rows: [role] } = await client.query(
      "SELECT id FROM roles WHERE lower(name) IN ('clinic_owner','owner') ORDER BY lower(name) = 'clinic_owner' DESC LIMIT 1",
    );
    if (!role) fail(409, 'The clinic administrator account role is not configured.');
    const existing = await client.query('SELECT id FROM users WHERE lower(trim(email)) = $1', [adminEmail]);
    if (existing.rows.length) fail(409, 'The designated administrator email already belongs to an account.');
    const { rows: [administrator] } = await client.query(
      'INSERT INTO users (clinic_id, role_id, name, email, password_hash, is_active, must_change_password) VALUES ($1,$2,$3,$4,$5,true,true) RETURNING id',
      [clinic.id, role.id, adminName, adminEmail, passwordHash],
    );
    await auditClinicAction(client, req, clinic, 'Approved clinic application', statusOf(clinic), 'approved');
    return saveClinic(client, clinic, {
      ...metadata, status: 'pending_activation',
      application: {
        ...application,
        status: 'approved',
        approvedStaffLimit: application.staffCount ?? null,
        reviewedAt: new Date().toISOString(),
        reviewedBy: req.user.id ?? null,
        administrator: { userId: administrator.id, name: adminName, email: adminEmail },
      },
    });
  });

  let delivery;
  try {
    delivery = await sendOwnerCredentials({ email: adminEmail, ownerName: adminName, clinicName: updated.name, temporaryPassword, pendingActivation: true });
  } catch {
    delivery = { sent: false, reason: 'The mail provider could not send the setup email.' };
  }
  res.json({
    ...applicationBody(updated),
    accountDelivery: {
      email: adminEmail, emailSent: delivery.sent,
      ...(delivery.sent ? {} : { temporaryPassword, reason: delivery.reason }),
    },
  });
});

exports.activate = handle(async (req, res) => {
  const activated = await transaction(async client => {
    const clinic = await getClinic(client, req.params.id, true);
    if (statusOf(clinic) !== 'approved' || clinic.metadata.status !== 'pending_activation') {
      fail(409, 'Only an approved clinic awaiting activation can be activated.');
    }
    if (!await accountReady(client, clinic, true)) fail(409, 'The designated administrator must complete account setup first.');
    await auditClinicAction(client, req, clinic, 'Activated clinic', 'pending_activation', 'active');
    return saveClinic(client, clinic, {
      ...clinic.metadata, status: 'active', activatedAt: new Date().toISOString(),
    });
  });
  res.json(applicationBody(activated));
});

