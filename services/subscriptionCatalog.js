const db = require('../config/db');

// Super Admin uses status for availability. The boolean is retained for legacy records.
const activePlan = "lower(COALESCE(status, CASE WHEN active THEN 'active' ELSE 'inactive' END)) = 'active'";

async function listActivePlans(client = db) {
  const { rows } = await client.query(`
    SELECT id, name, description, staff_limit, features
    FROM subscription_plans WHERE ${activePlan} ORDER BY id
  `);
  return rows;
}

async function findActivePlan(client, { id, name }, lock = false) {
  const byId = id != null;
  if (byId && (!Number.isInteger(id) || id < 1 || id > 2147483647)) return null;
  if (!byId && (typeof name !== 'string' || !name.trim())) return null;
  const { rows: [plan] } = await client.query(`
    SELECT id, name, staff_limit FROM subscription_plans
    WHERE ${activePlan} AND ${byId ? 'id = $1' : 'lower(trim(name)) = lower($1)'}
    ORDER BY id LIMIT 1${lock ? ' FOR SHARE' : ''}
  `, [byId ? id : name.trim()]);
  return plan || null;
}

module.exports = { listActivePlans, findActivePlan };
