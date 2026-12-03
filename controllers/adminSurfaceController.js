const db = require('../config/db');
const { createHash, randomBytes } = require('node:crypto');
const audit = require('../utils/audit');
const { sendMessageNotification, sendPurchaseOrder } = require('../utils/mailer');
const { validDay } = require('../utils/dateFilters');
const { listActivePlans, findActivePlan } = require('../services/subscriptionCatalog');

const idOf = (value) => {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
};

function writeAudit(req, action, table, id, oldData, newData) {
  audit.logAudit({
    user_id: req.user && req.user.id ? Number.parseInt(req.user.id, 10) : null,
    role: req.user?.role,
    action,
    table_name: table,
    record_id: id,
    old_data: oldData,
    new_data: newData,
    ip_address: req.ip || req.connection.remoteAddress,
  });
}

function normalizeRequestedRole(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function staffLimitOf(value) {
  if (value == null || String(value).trim() === '') return null;
  if (String(value).trim().toLowerCase() === 'unlimited') return 0;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

async function provisionClinicApplicationRoles(clinicId) {
  const clinicResult = await db.query(
    `SELECT name, metadata
     FROM clinics
     WHERE id = $1 AND lower(coalesce(metadata->>'status', '')) = 'active'`,
    [clinicId],
  );
  if (!clinicResult.rows.length) return;

  const requestedRoles = clinicResult.rows[0].metadata?.application?.requestedRoles;
  if (!Array.isArray(requestedRoles)) return;

  for (const requested of requestedRoles) {
    const roleName = normalizeRequestedRole(requested?.role || requested?.name || requested);
    if (!roleName || roleName === 'owner' || roleName === 'clinic_owner' || roleName === 'super_admin') continue;

    await db.query(
      `INSERT INTO roles (name, permissions)
       SELECT $1, '{}'::jsonb
       WHERE NOT EXISTS (SELECT 1 FROM roles WHERE lower(name) = lower($1))`,
      [roleName],
    );

    const existingRequest = await db.query(
      `SELECT id FROM role_requests
       WHERE clinic_id = $1 AND lower(regexp_replace(requested_role, '[\s-]+', '_', 'g')) = lower($2)
       LIMIT 1`,
      [clinicId, roleName],
    );
    if (existingRequest.rows.length) {
      await db.query(
        `UPDATE role_requests
         SET status = 'approved',
             reviewed_at = COALESCE(reviewed_at, now()),
             updated_at = now()
         WHERE id = $1`,
        [existingRequest.rows[0].id],
      );
    } else {
      await db.query(
        `INSERT INTO role_requests
          (clinic_id, clinic_name, requested_role, requested_users, reason, status, reviewed_at)
         VALUES ($1, $2, $3, $4, $5, 'approved', now())`,
        [
          clinicId,
          clinicResult.rows[0].name,
          roleName,
          Math.max(1, Number(requested?.count || requested?.users) || 1),
          'Provisioned from the approved clinic application.',
        ],
      );
    }
  }
}

function list(table, order = 'created_at') {
  return async (req, res, next) => {
    try {
      const result = await db.query(`SELECT * FROM ${table} ORDER BY ${order} DESC`);
      res.json(result.rows);
    } catch (error) { next(error); }
  };
}

function detail(table) {
  return async (req, res, next) => {
    const id = idOf(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid id' });
    try {
      const result = await db.query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
      if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
      res.json(result.rows[0]);
    } catch (error) { next(error); }
  };
}

async function updateStatus(req, res, next, table, statusColumn = 'status') {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid id' });
  const { status } = req.body;
  if (!status || typeof status !== 'string') return res.status(400).json({ error: 'status required' });
  try {
    const before = await db.query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
    if (!before.rows.length) return res.status(404).json({ error: 'Not found' });
    const reviewFields = table === 'role_requests'
      ? ', reviewed_by = $3, reviewed_at = now()'
      : '';
    const params = table === 'role_requests'
      ? [status, id, req.user && req.user.id ? req.user.id : null]
      : [status, id];
    const result = await db.query(
      `UPDATE ${table} SET ${statusColumn} = $1, updated_at = now()${reviewFields} WHERE id = $2 RETURNING *`,
      params,
    );
    if (table === 'role_requests' && String(status).toLowerCase() === 'approved') {
      const requestedRole = String(result.rows[0].requested_role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
      if (requestedRole) {
        await db.query(
          `INSERT INTO roles (name, permissions)
           SELECT $1, '{}'::jsonb
           WHERE NOT EXISTS (SELECT 1 FROM roles WHERE lower(name) = lower($1))`,
          [requestedRole],
        );
      }
    }
    writeAudit(req, `Updated ${table} status`, table, id, before.rows[0], result.rows[0]);
    res.json(result.rows[0]);
  } catch (error) { next(error); }
}

exports.roleRequests = {
  list: async (req, res, next) => {
    try {
      const result = await db.query(`
        SELECT rr.*,
               COALESCE(
                 NULLIF(BTRIM(c.owner), ''),
                 NULLIF(BTRIM(c.metadata->'application'->>'ownerName'), ''),
                 NULLIF(BTRIM(clinic_owner.name), ''),
                 '—'
               ) AS owner
        FROM role_requests rr
        LEFT JOIN clinics c ON c.id = rr.clinic_id
        LEFT JOIN LATERAL (
          SELECT u.name
          FROM users u
          LEFT JOIN roles r ON r.id = u.role_id
          WHERE u.clinic_id = c.id
            AND LOWER(COALESCE(r.name, '')) IN ('clinic_owner', 'owner')
          ORDER BY u.is_active DESC, u.id
          LIMIT 1
        ) clinic_owner ON TRUE
        ORDER BY rr.created_at DESC
      `);
      res.json(result.rows);
    } catch (error) { next(error); }
  },
  detail: async (req, res, next) => {
    const id = idOf(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid id' });
    try {
      const result = await db.query(`
        SELECT rr.*,
               COALESCE(
                 NULLIF(BTRIM(c.owner), ''),
                 NULLIF(BTRIM(c.metadata->'application'->>'ownerName'), ''),
                 NULLIF(BTRIM(clinic_owner.name), ''),
                 '—'
               ) AS owner,
               COALESCE(
                 NULLIF(BTRIM(c.metadata->'application'->>'ownerEmail'), ''),
                 NULLIF(BTRIM(c.email), ''),
                 NULLIF(BTRIM(clinic_owner.email), ''),
                 '—'
               ) AS owner_email,
               COALESCE(
                 NULLIF(BTRIM(c.metadata->'application'->>'ownerPhone'), ''),
                 NULLIF(BTRIM(c.phone), ''),
                 NULLIF(BTRIM(clinic_owner.phone), ''),
                 '—'
               ) AS owner_phone,
               COALESCE(NULLIF(BTRIM(c.address), ''), '—') AS clinic_address,
               c.name AS resolved_clinic_name,
               reviewer.name AS reviewer_name,
               reviewer.email AS reviewer_email
        FROM role_requests rr
        LEFT JOIN clinics c ON c.id = rr.clinic_id
        LEFT JOIN LATERAL (
          SELECT u.name, u.email, u.phone
          FROM users u
          LEFT JOIN roles r ON r.id = u.role_id
          WHERE u.clinic_id = c.id
            AND LOWER(COALESCE(r.name, '')) IN ('clinic_owner', 'owner')
          ORDER BY u.is_active DESC, u.id
          LIMIT 1
        ) clinic_owner ON TRUE
        LEFT JOIN users reviewer ON reviewer.id = rr.reviewed_by
        WHERE rr.id = $1
        LIMIT 1
      `, [id]);
      if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
      res.json(result.rows[0]);
    } catch (error) { next(error); }
  },
  status: (req, res, next) => updateStatus(req, res, next, 'role_requests'),
  listMine: async (req, res, next) => {
    try {
      const clinicId = req.user && Number.parseInt(req.user.clinic_id, 10);
      if (!clinicId) return res.json([]);
      await provisionClinicApplicationRoles(clinicId);
      const result = await db.query(
        'SELECT * FROM role_requests WHERE clinic_id = $1 ORDER BY created_at DESC',
        [clinicId],
      );
      res.json(result.rows);
    } catch (error) { next(error); }
  },
  createMine: async (req, res, next) => {
    try {
      const clinicId = req.user && Number.parseInt(req.user.clinic_id, 10);
      const { requested_role, requested_users = 1, reason = '' } = req.body || {};
      if (!clinicId) return res.status(400).json({ error: 'A clinic is required to request a role' });
      if (!requested_role || !String(requested_role).trim()) return res.status(400).json({ error: 'requested_role is required' });
      const clinic = await db.query('SELECT name FROM clinics WHERE id = $1', [clinicId]);
      if (!clinic.rows.length) return res.status(404).json({ error: 'Clinic not found' });
      const result = await db.query(
        `INSERT INTO role_requests (clinic_id, clinic_name, requested_role, requested_users, reason)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [clinicId, clinic.rows[0].name, String(requested_role).trim(), Math.max(1, Number(requested_users) || 1), reason],
      );
      res.status(201).json(result.rows[0]);
    } catch (error) { next(error); }
  },
};

exports.plans = {
  publicList: async (_req, res, next) => {
    try {
      const plans = await listActivePlans();
      res.setHeader('Cache-Control', 'no-store');
      res.json(plans.map(plan => ({
        id: plan.id, name: plan.name, description: plan.description, staff_limit: plan.staff_limit,
        features: (Array.isArray(plan.features) ? plan.features : [])
          .filter(feature => feature?.type !== 'addon')
          .map(feature => typeof feature === 'string' ? feature : feature?.name)
          .filter(feature => typeof feature === 'string' && feature.trim()),
      })));
    } catch (error) { next(error); }
  },
  list: async (req, res, next) => {
    try {
      const result = await db.query(`
        SELECT sp.*,
               (
                 SELECT COUNT(*)::int
                 FROM clinics c
                 WHERE COALESCE(c.archived, false) = false
                   AND COALESCE(
                     COALESCE(c.metadata#>>'{subscription,planId}', c.metadata#>>'{application,planId}') = sp.id::text,
                     LOWER(BTRIM(COALESCE(NULLIF(c.metadata#>>'{application,plan}', ''), c.metadata->>'plan'))) = LOWER(BTRIM(sp.name))
                   )
               ) AS subscribed_clinics
        FROM subscription_plans sp
        ORDER BY sp.created_at DESC
      `);
      res.json(result.rows);
    } catch (error) { next(error); }
  },
  create: async (req, res, next) => {
    try {
      const { name, description = '', price = null, annual_price = null, annualPrice, staff_limit = null, staffLimit, features = [], billing_cycle = 'monthly', active = true, status } = req.body;
      if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
      const normalizedStaffLimit = staffLimitOf(staff_limit == null ? staffLimit : staff_limit);
      if (normalizedStaffLimit === undefined) return res.status(400).json({ error: 'staff_limit must be a non-negative number or Unlimited' });
      const result = await db.query(
        `INSERT INTO subscription_plans
          (name, description, price, annual_price, staff_limit, features, billing_cycle, active, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [String(name).trim(), description, price, annual_price == null ? annualPrice || null : annual_price,
          normalizedStaffLimit,
          JSON.stringify(Array.isArray(features) ? features : []), billing_cycle, Boolean(active), status || (active ? 'active' : 'inactive')],
      );
      writeAudit(req, 'Created subscription plan', 'subscription_plans', result.rows[0].id, null, result.rows[0]);
      res.status(201).json(result.rows[0]);
    } catch (error) { next(error); }
  },
  update: async (req, res, next) => {
    const id = idOf(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid id' });
    try {
      const before = await db.query('SELECT * FROM subscription_plans WHERE id = $1', [id]);
      if (!before.rows.length) return res.status(404).json({ error: 'Plan not found' });
      const body = req.body;
      const suppliedStaffLimit = body.staff_limit == null ? body.staffLimit : body.staff_limit;
      const normalizedStaffLimit = staffLimitOf(suppliedStaffLimit);
      if (normalizedStaffLimit === undefined) return res.status(400).json({ error: 'staff_limit must be a non-negative number or Unlimited' });
      const result = await db.query(
        `UPDATE subscription_plans SET
          name = COALESCE($1,name), description = COALESCE($2,description), price = COALESCE($3,price),
          annual_price = COALESCE($4,annual_price), staff_limit = COALESCE($5,staff_limit), features = COALESCE($6,features),
          billing_cycle = COALESCE($7,billing_cycle), active = COALESCE($8,active),
          status = COALESCE($9,status), updated_at = now()
         WHERE id = $10 RETURNING *`,
        [body.name, body.description, body.price, body.annual_price == null ? body.annualPrice : body.annual_price,
          normalizedStaffLimit,
          body.features == null ? null : JSON.stringify(body.features), body.billing_cycle,
          body.active, body.status, id],
      );
      writeAudit(req, 'Updated subscription plan', 'subscription_plans', id, before.rows[0], result.rows[0]);
      res.json(result.rows[0]);
    } catch (error) { next(error); }
  },
  status: (req, res, next) => updateStatus(req, res, next, 'subscription_plans'),
};

exports.demoRequests = {
  create: async (req, res, next) => {
    try {
      const b = req.body || {};
      if (![b.clinic_name, b.contact_name, b.email].every(value => typeof value === 'string' && value.trim())) {
        return res.status(400).json({ error: 'Clinic name, contact person, and email are required' });
      }
      let planInterest = b.plan_interest || null;
      const date = b.preferred_date ?? '';
      const time = b.preferred_time ?? '';
      if (typeof date !== 'string' || typeof time !== 'string' || Boolean(date) !== Boolean(time)) {
        return res.status(400).json({ error: 'Select both a preferred date and time, or leave both blank.' });
      }
      if (date && (!validDay(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) {
        return res.status(400).json({ error: 'Enter a valid preferred date and time.' });
      }
      if (b.plan_interest_id != null || (planInterest && planInterest !== 'Not Sure Yet')) {
        const plan = await findActivePlan(db, { id: b.plan_interest_id, name: planInterest });
        if (!plan) return res.status(400).json({ error: 'Choose an available plan of interest or select Not Sure Yet.' });
        planInterest = plan.name;
      }
      const result = await db.query(
        `INSERT INTO demo_requests
          (clinic_name, contact_name, phone, email, staff_count, preferred_date, preferred_time, notes, plan_interest, privacy_acknowledged)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [b.clinic_name.trim(), b.contact_name.trim(), b.phone || null, b.email.trim(), b.staff_count || null,
          date || null, time || null, b.notes || null, planInterest,
          typeof b.privacy_acknowledged === 'boolean' ? b.privacy_acknowledged : null],
      );
      res.status(201).json(result.rows[0]);
    } catch (error) { next(error); }
  },
  list: list('demo_requests'),
  dashboard: async (req, res, next) => {
    try {
      const { rows: [summary] } = await db.query(`
        SELECT count(*)::int AS total,
          (count(*) FILTER (WHERE lower(status) = 'new'))::int AS uncontacted,
          (SELECT COALESCE(json_agg(recent ORDER BY recent.created_at DESC, recent.id DESC), '[]'::json)
           FROM (
             SELECT id, clinic_name, plan_interest, status, created_at
             FROM demo_requests
             ORDER BY created_at DESC, id DESC
             LIMIT 3
           ) recent) AS recent
        FROM demo_requests
      `);
      res.json(summary);
    } catch (error) { next(error); }
  },
  detail: async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1 || id > 2147483647 || String(id) !== req.params.id) {
      return res.status(400).json({ error: 'Invalid demo request ID' });
    }
    try {
      // Keep the preferred date a calendar date when sending it to another timezone.
      const { rows } = await db.query(`
        SELECT to_jsonb(d) || jsonb_build_object('contacts', COALESCE((
          SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id DESC)
          FROM demo_request_contacts c WHERE c.request_id = d.id
        ), '[]'::jsonb)) AS request
        FROM demo_requests d WHERE d.id = $1
      `, [id]);
      if (!rows.length) return res.status(404).json({ error: 'Demo request not found' });
      res.json(rows[0].request);
    } catch (error) { next(error); }
  },
  update: async (req, res, next) => {
    const id = idOf(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid id' });
    try {
      const before = await db.query('SELECT * FROM demo_requests WHERE id = $1', [id]);
      if (!before.rows.length) return res.status(404).json({ error: 'Demo request not found' });
      const b = req.body;
      const result = await db.query(
        `UPDATE demo_requests SET clinic_name=COALESCE($1,clinic_name), contact_name=COALESCE($2,contact_name),
          phone=COALESCE($3,phone), email=COALESCE($4,email), staff_count=COALESCE($5,staff_count),
          preferred_date=COALESCE($6,preferred_date), preferred_time=COALESCE($7,preferred_time),
          address=COALESCE($8,address), notes=COALESCE($9,notes), status=COALESCE($10,status),
          plan_interest=CASE WHEN $11 THEN $12 ELSE plan_interest END, updated_at=now()
         WHERE id=$13 RETURNING *`,
        [b.clinic_name || b.clinic, b.contact_name || b.contact, b.phone, b.email, b.staff_count || b.staff,
          b.preferred_date || b.preferredDate, b.preferred_time || b.preferredTime, b.address, b.notes, b.status,
          Object.hasOwn(b, 'plan_interest'), b.plan_interest || null, id],
      );
      writeAudit(req, 'Updated demo request', 'demo_requests', id, before.rows[0], result.rows[0]);
      res.json(result.rows[0]);
    } catch (error) { next(error); }
  },
  status: (req, res, next) => updateStatus(req, res, next, 'demo_requests'),
};

const guestTokenPattern = /^[A-Za-z0-9_-]{43}$/;
const guestDigest = token => createHash('sha256').update(token).digest('hex');
const guestAuthorization = req => (req.get('authorization') || '').replace(/^Bearer /i, '');
const guestSendWindow = 10 * 60 * 1000;
const guestSends = new Map();
let guestSendReset = 0;

function allowGuestSend(ip) {
  if (Date.now() >= guestSendReset) {
    guestSends.clear();
    guestSendReset = Date.now() + guestSendWindow;
  }
  const count = guestSends.get(ip) || 0;
  if (count >= 30 || (!count && guestSends.size >= 5000)) return false;
  guestSends.set(ip, count + 1);
  return true;
}

exports.messages = {
  guestHistory: async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = guestAuthorization(req);
    if (!guestTokenPattern.test(token)) return res.status(401).json({ error: 'A guest conversation key is required.' });
    try {
      const { rows } = await db.query(
        `SELECT m.id, m.body, m.created_at, COALESCE(json_agg(json_build_object(
            'body', r.body, 'created_at', r.created_at
          ) ORDER BY r.id) FILTER (WHERE r.id IS NOT NULL), '[]') AS replies
         FROM (SELECT id, body, created_at FROM messages WHERE guest_thread_digest = $1 ORDER BY id DESC LIMIT 50) m
         LEFT JOIN message_replies r ON r.message_id = m.id
         GROUP BY m.id, m.body, m.created_at ORDER BY m.id DESC`,
        [guestDigest(token)],
      );
      res.json(rows);
    } catch (error) { next(error); }
  },
  guestSend: async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body || body.length > 2000) return res.status(422).json({ error: 'Enter a message of 1 to 2,000 characters.' });
    const existingToken = guestAuthorization(req);
    if (req.get('authorization') && !guestTokenPattern.test(existingToken)) {
      return res.status(401).json({ error: 'The guest conversation key is invalid.' });
    }
    if (!allowGuestSend(req.ip || req.socket?.remoteAddress || 'unknown')) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((guestSendReset - Date.now()) / 1000))));
      return res.status(429).json({ error: 'Too many messages. Please try again shortly.' });
    }
    const token = existingToken || randomBytes(32).toString('base64url');
    try {
      const { rows: [message] } = await db.query(
        `INSERT INTO messages (sender_name, audience, subject, body, guest_thread_digest)
         VALUES ('Landing page visitor', 'Landing Page Visitor', 'Landing page help', $1, $2)
         RETURNING id, body, created_at`,
        [body, guestDigest(token)],
      );
      res.status(201).json({ message, conversationToken: token });
    } catch (error) { next(error); }
  },
  create: async (req, res, next) => {
    try {
      const b = req.body;
      if (!req.user || !req.user.email || !b.body) {
        return res.status(400).json({ error: 'A signed-in account and message are required' });
      }
      const result = await db.query(
        `INSERT INTO messages (sender_name, sender_email, audience, subject, body)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [req.user.name || req.user.email, req.user.email, b.audience || req.user.role || null, b.subject || 'Message to VetIntel Admin', String(b.body).trim()],
      );
      res.status(201).json(result.rows[0]);
    } catch (error) { next(error); }
  },
  list: list('messages'),
  mine: async (req, res, next) => {
    try {
      const result = await db.query(
        `SELECT m.*, COALESCE(json_agg(r ORDER BY r.created_at) FILTER (WHERE r.id IS NOT NULL), '[]') AS replies
         FROM messages m LEFT JOIN message_replies r ON r.message_id = m.id
         WHERE lower(m.sender_email) = lower($1)
         GROUP BY m.id ORDER BY m.created_at DESC`,
        [req.user.email],
      );
      res.json(result.rows);
    } catch (error) { next(error); }
  },
  detail: async (req, res, next) => {
    const id = idOf(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid id' });
    try {
      const message = await db.query('SELECT * FROM messages WHERE id=$1', [id]);
      if (!message.rows.length) return res.status(404).json({ error: 'Message not found' });
      const replies = await db.query('SELECT * FROM message_replies WHERE message_id=$1 ORDER BY created_at ASC', [id]);
      res.json({ ...message.rows[0], replies: replies.rows });
    } catch (error) { next(error); }
  },
  read: async (req, res, next) => {
    const id = idOf(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid id' });
    try {
      const result = await db.query('UPDATE messages SET is_read=true, read_at=now(), updated_at=now() WHERE id=$1 RETURNING *', [id]);
      if (!result.rows.length) return res.status(404).json({ error: 'Message not found' });
      res.json(result.rows[0]);
    } catch (error) { next(error); }
  },
  reply: async (req, res, next) => {
    const messageId = idOf(req.params.id);
    if (!messageId) return res.status(400).json({ error: 'invalid id' });
    const body = req.body.body || req.body.content;
    if (!body || !String(body).trim()) return res.status(400).json({ error: 'reply body required' });
    try {
      const parent = await db.query('SELECT id FROM messages WHERE id=$1', [messageId]);
      if (!parent.rows.length) return res.status(404).json({ error: 'Message not found' });
      const result = await db.query(
        `INSERT INTO message_replies (message_id, body, author_id, created_at)
         VALUES ($1,$2,$3,now()) RETURNING *`,
        [messageId, String(body).trim(), req.user && req.user.id ? req.user.id : null],
      );
      await db.query('UPDATE messages SET is_read=true, read_at=COALESCE(read_at,now()), updated_at=now() WHERE id=$1', [messageId]);
      const message = await db.query('SELECT sender_email, sender_name, subject FROM messages WHERE id=$1', [messageId]);
      if (message.rows[0]?.sender_email) {
        const notification = await sendMessageNotification({
          email: message.rows[0].sender_email,
          senderName: message.rows[0].sender_name,
          subject: message.rows[0].subject,
        });
        result.rows[0].emailSent = notification.sent;
      }
      writeAudit(req, 'Replied to message', 'messages', messageId, null, result.rows[0]);
      res.status(201).json(result.rows[0]);
    } catch (error) { next(error); }
  },
};

exports.purchaseOrders = {
  send: async (req, res, next) => {
    try {
      const { email, supplier, purchaseOrderId, requestedBy, expectedDeliveryDate = '', notes = '' } = req.body || {};
      if (!email || !supplier || !purchaseOrderId || !requestedBy) {
        return res.status(400).json({ error: 'Supplier email, supplier, purchase order ID, and requester are required' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
        return res.status(400).json({ error: 'A valid supplier email is required' });
      }
      const result = await sendPurchaseOrder({
        email: String(email).trim(),
        supplier: String(supplier).trim(),
        purchaseOrderId: String(purchaseOrderId).trim(),
        requestedBy: String(requestedBy).trim(),
        expectedDeliveryDate: String(expectedDeliveryDate).trim(),
        notes: String(notes).trim(),
      });
      if (!result.sent) return res.status(503).json({ error: result.reason });
      res.json({ sent: true, purchaseOrderId });
    } catch (error) { next(error); }
  },
};
