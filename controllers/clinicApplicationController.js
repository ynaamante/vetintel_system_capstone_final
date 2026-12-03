const db = require('../config/db');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const path = require('path');
const { serializeClinic } = require('./clinicController');
const { sendOwnerCredentials, sendApplicationRevision } = require('../utils/mailer');
const { logAudit } = require('../utils/audit');

const reviewable = ['pending', 'under_review', 'needs_information'];
const positions = ['Clinic Owner', 'Authorized Clinic Representative'];
const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const text = value => typeof value === 'string' ? value.trim() : '';
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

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

  const token = action === 'request_information' ? crypto.randomBytes(32).toString('base64url') : null;
  const updated = await transaction(async client => {
    const clinic = await getClinic(client, req.params.id, true);
    const previousStatus = statusOf(clinic);
    if (!reviewable.includes(previousStatus)) fail(409, 'This application has already been decided.');
    const status = action === 'reject' ? 'rejected' : action === 'request_information' ? 'needs_information' : 'under_review';
    if (action === 'start_review' && previousStatus !== 'pending') fail(409, 'Only a pending application can be moved into review.');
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
        reviewReason: reason || null,
      },
      ...(token ? { applicationRevision: { digest: hashToken(token), expiresAt: Date.now() + 7 * 86400000 } } : {}),
    });
  });

  let revisionPath;
  let emailSent = false;
  if (token) {
    revisionPath = '/api/clinic-applications/revision#' + token;
    const configuredUrl = text(process.env.CLINIC_APPLICATION_REVISION_URL);
    if (configuredUrl && emailPattern.test(text(updated.metadata.application.ownerEmail))) {
      try {
        const url = new URL(configuredUrl);
        if (!['https:', 'http:'].includes(url.protocol)) throw Error('Invalid revision URL');
        url.hash = token;
        const delivery = await sendApplicationRevision({
          email: updated.metadata.application.ownerEmail,
          clinicName: updated.name, reason, url: url.toString(),
        });
        emailSent = delivery.sent;
      } catch (error) {
        console.error('Could not deliver the clinic application information request.');
      }
    }
  }
  res.json({ ...applicationBody(updated), revisionPath, emailSent });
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
  const { staffCount, reviewReason, applicantRole } = clinic.metadata.application;
  res.json({ clinicName: clinic.name, staffCount, reviewReason, needsPosition: !positions.includes(applicantRole) });
});

exports.revise = handle(async (req, res) => {
  const { token, staffCount, response, applicantRole } = req.body || {};
  if (!Number.isSafeInteger(staffCount) || staffCount < 1 || text(response).length > 2000) {
    fail(422, 'Enter a positive whole number of staff accounts and a response of up to 2,000 characters.');
  }
  await transaction(async client => {
    const clinic = await findRevision(client, text(token), true);
    const { applicationRevision, application, ...metadata } = clinic.metadata;
    const position = positions.includes(application.applicantRole) ? application.applicantRole : applicantRole;
    if (!positions.includes(position)) fail(422, 'Select your position in the clinic.');
    await saveClinic(client, clinic, {
      ...metadata, status: 'pending',
      application: {
        ...application,
        previousSelection: { staffCount: application.staffCount },
        status: 'under_review', staffCount, applicantRole: position,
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
    delivery = { sent: false };
  }
  res.json({
    ...applicationBody(updated),
    accountDelivery: { email: adminEmail, emailSent: delivery.sent, ...(delivery.sent ? {} : { temporaryPassword }) },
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

