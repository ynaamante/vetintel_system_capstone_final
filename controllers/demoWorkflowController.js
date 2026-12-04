const db = require('../config/db');
const audit = require('../utils/audit');
const mailer = require('../utils/mailer');
const { validDay } = require('../utils/dateFilters');
const { publish } = require('../utils/clinicEvents');

const contactMethods = new Set(['phone', 'email', 'video', 'in_person']);
const contactOutcomes = new Set(['reached', 'follow_up_needed', 'no_response', 'not_interested']);
const timeFormat = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const emailFormat = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const representativeQuery = `
  SELECT u.id, COALESCE(NULLIF(trim(u.name), ''), u.email) AS name
  FROM users u JOIN roles r ON r.id = u.role_id
  WHERE lower(r.name) = 'super_admin' AND COALESCE(u.is_active, true)
    AND u.metadata->>'deleted_at' IS NULL
`;
const clinicOwnerQuery = `
  SELECT u.id, u.clinic_id, u.name, u.email, c.name AS clinic_name
  FROM users u JOIN roles r ON r.id = u.role_id JOIN clinics c ON c.id = u.clinic_id
  WHERE lower(regexp_replace(trim(r.name), '[[:space:]-]+', '_', 'g')) IN ('clinic_owner', 'owner')
    AND COALESCE(u.is_active, true) AND u.metadata->>'deleted_at' IS NULL
    AND (NOT COALESCE(u.email_verification_required, false) OR u.email_verified_at IS NOT NULL)
    AND NOT COALESCE(c.archived, false)
    AND COALESCE(c.metadata->>'status', '') NOT IN ('suspended', 'pending_activation')
`;
const demoDateLabel = new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
});
const text = value => typeof value === 'string' ? value.trim() : '';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

const handle = handler => async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try { await handler(req, res); }
  catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    next(error);
  }
};

async function transaction(run) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function lockRequest(client, value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || String(id) !== value) fail(400, 'Invalid demo request ID.');
  const { rows: [request] } = await client.query(
    'SELECT id, clinic_id, clinic_name, contact_name, status, email, address, demo_schedule FROM demo_requests WHERE id = $1 FOR UPDATE', [id],
  );
  if (!request) fail(404, 'Demo request not found.');
  return request;
}

function auditAction(client, req, request, action, status, details) {
  return audit.logAudit({
    user_id: req.user.id, role: req.user.role, action, table_name: 'demo_requests', record_id: request.id,
    old_data: { status: request.status }, new_data: { status, clinic_name: request.clinic_name, ...details }, ip_address: req.ip,
  }, client);
}

exports.representatives = handle(async (_req, res) => {
  const { rows } = await db.query(representativeQuery + ' ORDER BY name, u.id');
  res.json(rows);
});

exports.clinicOwners = handle(async (_req, res) => {
  const { rows } = await db.query(clinicOwnerQuery + ' ORDER BY c.name, u.name, u.id');
  res.json(rows);
});

async function findScheduleRecipient(client, request, recipientId) {
  const { rows } = await client.query(clinicOwnerQuery + `
    AND ($2::integer IS NULL OR u.clinic_id = $2)
    AND ${recipientId ? 'u.id = $1' : 'lower(trim(u.email)) = lower(trim($1))'}
    LIMIT 2`, [recipientId ?? request.email, request.clinic_id]);
  if (rows.length === 1) return rows[0];
  if (recipientId) fail(422, 'The selected clinic owner is unavailable for this request.');
  return null;
}

exports.recordContact = handle(async (req, res) => {
  const { method, outcome } = req.body || {};
  const followUpDate = text(req.body?.follow_up_date);
  const notes = text(req.body?.notes);
  if (!contactMethods.has(method) || !contactOutcomes.has(outcome)) fail(422, 'Choose a contact method and outcome.');
  if ((followUpDate && !validDay(followUpDate)) || (outcome === 'follow_up_needed' && !followUpDate)) {
    fail(422, 'Enter a valid follow-up date.');
  }
  if (notes.length > 2000) fail(422, 'Contact notes must be 2,000 characters or fewer.');
  const result = await transaction(async client => {
    const request = await lockRequest(client, req.params.id);
    if (!['New', 'Contacted', 'Scheduled'].includes(request.status)) fail(409, 'This request is closed.');
    const status = request.status === 'New' ? 'Contacted' : request.status;
    const { rows: [contact] } = await client.query(
      `INSERT INTO demo_request_contacts (request_id, method, outcome, follow_up_date, notes, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, method, outcome, follow_up_date::text, notes, created_at`,
      [request.id, method, outcome, followUpDate || null, notes || null, req.user.id],
    );
    await client.query('UPDATE demo_requests SET status = $2, updated_at = now() WHERE id = $1', [request.id, status]);
    await auditAction(client, req, request, 'Recorded demo request contact', status, { contact_id: contact.id, method, outcome });
    return { status, contact };
  });
  res.status(201).json(result);
});

function meetingUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && url.hostname ? url.href : null;
  } catch {
    return null;
  }
}

async function notify(request, schedule) {
  let sent = false;
  try {
    const delivery = await mailer.sendDemoSchedule({
      email: request.email, contactName: request.contact_name, address: request.address, date: schedule.date, time: schedule.time,
      representative: schedule.representative, mode: schedule.mode, meetingLink: schedule.meeting_link,
    });
    sent = delivery.sent === true;
  } catch (error) {
    console.error('Demo schedule email failed', error.code || error.name);
  }

  const { rows: [updated] } = await db.query(
    `UPDATE demo_requests
     SET demo_schedule = demo_schedule || jsonb_build_object('notification', $2::text, 'notified_at', $3::timestamptz)
     WHERE id = $1 AND demo_schedule->>'notification' = 'sending'
     RETURNING status, demo_schedule AS schedule`,
    [request.id, sent ? 'sent' : 'failed', sent ? new Date() : null],
  );
  return updated;
}

exports.schedule = handle(async (req, res) => {
  const { mode, representative_id: representativeId, clinic_owner_id: recipientId } = req.body || {};
  const date = text(req.body?.date);
  const time = text(req.body?.time);
  const notes = text(req.body?.notes);
  const link = text(req.body?.meeting_link);
  if (!['online', 'on_site'].includes(mode)) fail(422, 'Choose a demo mode.');
  if (!validDay(date) || !timeFormat.test(time)) fail(422, 'Enter a valid demo date and Philippine time.');
  if (!Number.isInteger(representativeId) || representativeId < 1 || representativeId > 2147483647) fail(422, 'Choose an assigned representative.');
  if (recipientId != null && (!Number.isInteger(recipientId) || recipientId < 1 || recipientId > 2147483647)) {
    fail(422, 'Choose a valid clinic owner.');
  }
  if (notes.length > 2000) fail(422, 'Internal notes must be 2,000 characters or fewer.');
  const meetingLink = mode === 'online' && link.length <= 2048 ? meetingUrl(link) : null;
  if (mode === 'online' && !meetingLink) fail(422, 'Enter a valid HTTPS meeting link for the online demo.');

  const { request, schedule, recipient } = await transaction(async client => {
    const request = await lockRequest(client, req.params.id);
    if (!['New', 'Contacted'].includes(request.status) || request.demo_schedule?.notification === 'sending') {
      fail(409, 'Only new or contacted requests can be scheduled.');
    }
    if (!emailFormat.test(request.email || '')) fail(422, 'The request needs a valid clinic email before scheduling.');
    const { rows: [representative] } = await client.query(representativeQuery + ' AND u.id = $1', [representativeId]);
    if (!representative) fail(422, 'The assigned representative is unavailable.');
    const recipient = await findScheduleRecipient(client, request, recipientId);
    const schedule = {
      mode, date, time, representative_id: representative.id, representative: representative.name,
      meeting_link: meetingLink, notes: notes || null, notification: 'sending', in_app_notified: Boolean(recipient),
    };
    await client.query(
      `UPDATE demo_requests SET status = 'Scheduled', demo_schedule = $2, assigned_representative = $3,
        meeting_link = $4, updated_at = now() WHERE id = $1`,
      [request.id, schedule, representative.name, meetingLink],
    );
    if (recipient) {
      const localDateTime = demoDateLabel.format(new Date(`${date}T${time}:00+08:00`));
      const location = mode === 'online' ? 'Online via video call.' : 'On-site at your clinic.';
      await client.query(
        `INSERT INTO clinic_notifications (clinic_id, recipient_user_id, title, text, demo_request_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [recipient.clinic_id, recipient.id, 'VetIntel Demo Scheduled', `${localDateTime} PHT. ${location} Your representative is ${representative.name}.`, request.id],
      );
    }
    await auditAction(client, req, request, 'Scheduled demo request', 'Scheduled', {
      mode, date, time, representative_id: representative.id, notified_clinic_owner_id: recipient?.id ?? null,
    });
    return { request, schedule, recipient };
  });
  if (recipient) publish(recipient.clinic_id, 'demo_schedule', recipient.id);
  res.status(201).json(await notify(request, schedule));
});

exports.retryNotification = handle(async (req, res) => {
  const { request, schedule } = await transaction(async client => {
    const request = await lockRequest(client, req.params.id);
    if (request.status !== 'Scheduled' || request.demo_schedule?.notification !== 'failed') {
      fail(409, 'Only a scheduled demo with a failed notification can be retried.');
    }
    if (!emailFormat.test(request.email || '')) fail(422, 'The request needs a valid clinic email.');
    const schedule = { ...request.demo_schedule, notification: 'sending' };
    await client.query('UPDATE demo_requests SET demo_schedule = $2 WHERE id = $1', [request.id, schedule]);
    return { request, schedule };
  });
  res.json(await notify(request, schedule));
});
