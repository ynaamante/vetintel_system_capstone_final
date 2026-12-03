const db = require('../config/db');
const audit = require('../utils/audit');
const { validDay } = require('../utils/dateFilters');

const manilaDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});
const text = value => typeof value === 'string' ? value.trim() : '';
const storedDay = value => typeof value === 'string' && validDay(value.slice(0, 10)) ? value.slice(0, 10) : null;
const todayInManila = () => manilaDay.format(new Date());

function clinicSummary(row) {
  const subscription = row.metadata?.subscription || {};
  const accessType = ['trial', 'complimentary'].includes(subscription.accessType) ? subscription.accessType : null;
  const expiresOn = storedDay(subscription.expiresOn) || storedDay(row.metadata?.subscriptionExpiry);
  const nextRenewalOn = subscription.autoRenew === true ? storedDay(subscription.nextRenewalOn) : null;
  const assignedPlan = row.plan_name || text(subscription.planName) || text(row.metadata?.plan) || null;
  const confirmed = Boolean(row.plan_name && subscription.planId && text(subscription.reference) && subscription.activatedAt);
  const subscriptionStatus = expiresOn && expiresOn < todayInManila()
    ? (subscription.autoRenew === true ? 'Renewal confirmation needed' : 'Expired')
    : accessType === 'trial' ? 'Trial access'
    : accessType === 'complimentary' ? 'Complimentary access'
    : confirmed ? 'Confirmed'
    : assignedPlan ? 'Confirmation missing'
    : 'No assigned plan';

  return {
    id: row.id, name: row.name, owner: row.owner, address: row.address, email: row.email, phone: row.phone,
    status: row.access_status, registered_at: row.created_at,
    activated_at: row.access_status === 'pending_activation' ? null : row.metadata?.activatedAt || subscription.activatedAt || null,
    active_staff_accounts: row.active_staff_accounts,
    subscription: {
      plan: assignedPlan, requested_plan: text(row.metadata?.application?.plan) || null,
      access_type: accessType, status: subscriptionStatus,
      price: row.plan_price, billing_cycle: row.billing_cycle, staff_limit: row.staff_limit,
      expires_on: expiresOn, auto_renew: subscription.autoRenew === true, next_renewal_on: nextRenewalOn,
    },
  };
}

exports.list = async (req, res, next) => {
  try {
    const { rows } = await db.query(`
      SELECT c.id, c.name, c.owner, c.address, c.email, c.phone, c.created_at, c.metadata,
        CASE WHEN c.archived THEN 'archived' ELSE COALESCE(c.metadata->>'status', 'active') END AS access_status,
        plan.name AS plan_name, plan.price AS plan_price, plan.billing_cycle, plan.staff_limit,
        (SELECT COUNT(*)::int FROM users u
          LEFT JOIN roles r ON r.id = u.role_id
          WHERE u.clinic_id = c.id AND COALESCE(u.is_active, true)
            AND u.metadata->>'deleted_at' IS NULL
            AND regexp_replace(lower(trim(COALESCE(r.name, ''))), '[[:space:]-]+', '_', 'g') NOT IN ('super_admin', 'pet_owner')
        ) AS active_staff_accounts
      FROM clinics c
      LEFT JOIN LATERAL (
        SELECT id, name, price, billing_cycle, staff_limit FROM subscription_plans
        WHERE id::text = (c.metadata#>>'{subscription,planId}')
          OR (c.metadata#>>'{subscription,planId}' IS NULL
            AND lower(trim(name)) = lower(trim(COALESCE(c.metadata#>>'{subscription,planName}', c.metadata->>'plan'))))
        ORDER BY id LIMIT 1
      ) plan ON true
      WHERE COALESCE(c.metadata->>'status', 'active') IN ('active', 'pending_activation', 'suspended')
      ORDER BY c.created_at DESC, c.id DESC
    `);
    res.setHeader('Cache-Control', 'no-store');
    res.json(rows.map(clinicSummary));
  } catch (error) { next(error); }
};

exports.update = async (req, res, next) => {
  const id = Number(req.params.id);
  const status = req.body?.status;
  const reason = text(req.body?.reason);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return res.status(400).json({ error: 'Invalid clinic ID.' });
  if (!['suspended', 'active'].includes(status)) return res.status(422).json({ error: 'Choose a valid clinic status.' });
  if (status === 'suspended' && (!reason || reason.length > 2000)) {
    return res.status(422).json({ error: 'Enter a suspension reason of up to 2,000 characters.' });
  }

  const expectedStatus = status === 'suspended' ? 'active' : 'suspended';
  let client;
  try {
    client = await db.pool.connect();
    await client.query('BEGIN');
    const { rows: [clinic] } = await client.query(
      `SELECT id, name, COALESCE(metadata->>'status', 'active') AS status
       FROM clinics WHERE id = $1 AND NOT COALESCE(archived, false) FOR UPDATE`, [id],
    );
    if (!clinic || clinic.status !== expectedStatus) {
      await client.query('ROLLBACK');
      return res.status(clinic ? 409 : 404).json({
        error: clinic ? 'The clinic status changed or requires the activation workflow. Refresh and try again.' : 'Clinic not found.',
      });
    }
    await client.query(
      `UPDATE clinics SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('status', $2::text),
        updated_at = now() WHERE id = $1`, [id, status],
    );
    await audit.logAudit({
      user_id: req.user.id, role: req.user.role,
      action: status === 'suspended' ? 'Suspended clinic' : 'Reactivated clinic',
      table_name: 'clinics', record_id: id,
      old_data: { status: clinic.status },
      new_data: { status, clinic_id: id, clinic_name: clinic.name },
      reason: status === 'suspended' ? reason : null,
      ip_address: req.ip,
    }, client);
    await client.query('COMMIT');
    res.json({ id, status });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client?.release();
  }
};
