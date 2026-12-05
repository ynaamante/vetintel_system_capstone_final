const db = require('../config/db');
const audit = require('../utils/audit');
const { findActivePlan } = require('../services/subscriptionCatalog');
const applicationEmail = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

const publicClinicMetadata = metadata => {
  if (!metadata) return metadata;
  const { applicationRevision, ...visible } = metadata;
  return visible;
};

const serializeClinic = (row) => ({
  ...row,
  metadata: publicClinicMetadata(row.metadata),
  owner: row.owner,
  doctors: row.doctors || 0,
  receptionists: row.receptionists || 0,
  total_users: row.total_users || 0,
  totalStaff: row.total_users || 0,
  status: row.status || row.metadata?.status || 'active',
});

const auditClinicSnapshot = row => {
  if (!row) return row;
  const snapshot = { ...row, metadata: { ...(row.metadata || {}) } };
  const clinicProfile = snapshot.metadata.clinicProfile;
  if (clinicProfile?.logoDataUrl) {
    snapshot.metadata.clinicProfile = { ...clinicProfile, logoDataUrl: '[clinic logo stored]' };
  }
  return snapshot;
};

exports.serializeClinic = serializeClinic;

exports.list = async (req, res, next) => {
  try {
    const result = await db.query(`
      SELECT c.id,
             c.name,
             c.owner,
             c.email,
             c.phone,
             c.address,
             c.timezone,
             c.metadata,
             c.created_at,
             c.updated_at,
             (SELECT COUNT(*) FROM users u WHERE u.clinic_id = c.id) AS total_users,
             (SELECT COUNT(*) FROM users u JOIN roles r ON u.role_id = r.id WHERE u.clinic_id = c.id AND lower(r.name) = 'doctor') AS doctors,
             (SELECT COUNT(*) FROM users u JOIN roles r ON u.role_id = r.id WHERE u.clinic_id = c.id AND lower(r.name) = 'receptionist') AS receptionists
      FROM clinics c
      WHERE COALESCE(c.archived, false) = false
      ORDER BY c.created_at DESC
    `);
    res.json(result.rows.map(serializeClinic));
  } catch (e) {
    next(e);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const isSuperAdmin = String(req.user?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_') === 'super_admin';
    const isClinicMember = String(req.user?.clinic_id || '') === String(id);
    if (!isSuperAdmin && !isClinicMember) return res.status(403).json({ error: 'You do not have access to this clinic.' });
    const result = await db.query(
      `SELECT c.id, c.name, c.owner, c.email, c.phone, c.address, c.timezone, c.metadata, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM users u WHERE u.clinic_id = c.id) AS total_users,
              (SELECT COUNT(*) FROM users u JOIN roles r ON u.role_id = r.id WHERE u.clinic_id = c.id AND lower(r.name) = 'doctor') AS doctors,
              (SELECT COUNT(*) FROM users u JOIN roles r ON u.role_id = r.id WHERE u.clinic_id = c.id AND lower(r.name) = 'receptionist') AS receptionists
       FROM clinics c WHERE c.id = $1 AND COALESCE(c.archived, false) = false`,
      [id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Clinic not found' });
    res.json(serializeClinic(result.rows[0]));
  } catch (e) {
    next(e);
  }
};

exports.create = async (req, res, next) => {
  try {
    const { name, owner, email, phone, address, timezone, status } = req.body;
    if (!name) return res.status(400).json({ error: 'name required' });
    if (status !== undefined && status !== 'pending') {
      return res.status(409).json({ error: 'Use the clinic application and activation workflow.' });
    }
    const metadata = { status: 'pending' };
    const result = await db.query(
      `INSERT INTO clinics (name, owner, email, phone, address, timezone, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, owner, email, phone, address, timezone, metadata, created_at, updated_at`,
      [name, owner, email, phone, address, timezone || 'UTC', metadata]
    );

    const auditUserId = req.user && req.user.id ? parseInt(req.user.id, 10) : null;
    audit.logAudit({
      user_id: auditUserId,
      action: 'Created clinic',
      table_name: 'clinics',
      record_id: result.rows[0].id,
      new_data: result.rows[0],
      ip_address: req.ip || req.connection.remoteAddress,
    });

    res.status(201).json(serializeClinic(result.rows[0]));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Clinic already exists' });
    next(e);
  }
};

exports.createApplication = async (req, res, next) => {
  try {
    const {
      name,
      clinicEmail,
      ownerName,
      ownerEmail,
      ownerPhone,
      applicantRole,
      phone,
      address,
      staffCount,
      addressParts,
      plan,
      planId,
      notes,
    } = req.body;

    if (![name, clinicEmail, ownerName, ownerEmail, phone, address].every(value => typeof value === 'string' && value.trim())) {
      return res.status(400).json({ error: 'Clinic, applicant, contact, and address information are required.' });
    }
    if (![clinicEmail, ownerEmail].every(value => value.length <= 254 && applicationEmail.test(value))) {
      return res.status(422).json({ error: 'Enter valid clinic and applicant email addresses.' });
    }

    const estimatedStaff = staffCount == null ? null : Number(staffCount);
    if (estimatedStaff !== null && (!Number.isSafeInteger(estimatedStaff) || estimatedStaff < 1)) {
      return res.status(422).json({ error: 'Staff accounts must be a positive whole number.' });
    }
    if (applicantRole && !['Clinic Owner', 'Authorized Clinic Representative'].includes(applicantRole)) {
      return res.status(422).json({ error: 'Choose a valid applicant position.' });
    }
    const location = Object.fromEntries(['street', 'barangay', 'municipality', 'province'].map(key => [
      key, typeof addressParts?.[key] === 'string' ? addressParts[key].trim() : '',
    ]));
    if (addressParts && (!location.street || !location.municipality || !location.province || !ownerPhone || !applicantRole || estimatedStaff === null)) {
      return res.status(422).json({ error: 'Complete the clinic address, applicant information, and staff estimate.' });
    }
    const hasPlan = planId != null || Boolean(plan);
    const selectedPlan = hasPlan ? await findActivePlan(db, { id: planId, name: plan }) : null;
    if (hasPlan && selectedPlan?.staff_limit == null) {
      return res.status(422).json({ error: 'Choose an available subscription plan.' });
    }
    const metadata = {
      status: 'pending',
      application: {
        status: 'pending',
        ...(addressParts ? { addressParts: location } : {}),
        clinicName: name,
        clinicEmail,
        clinicPhone: phone,
        clinicAddress: addressParts ? Object.values(location).filter(Boolean).join(', ') : address,
        ownerName,
        ownerEmail,
        ownerPhone: ownerPhone || null,
        applicantRole: typeof applicantRole === 'string' ? applicantRole.trim() || null : null,
        staffCount: estimatedStaff,
        ...(selectedPlan ? { plan: selectedPlan.name, planId: selectedPlan.id } : {}),
        ...(req.user?.role === 'super_admin' && typeof notes === 'string' && notes.trim() ? { notes: notes.trim().slice(0, 2000) } : {}),
      },
    };

    const result = await db.query(
      `INSERT INTO clinics (name, owner, email, phone, address, timezone, metadata)
       VALUES ($1, $2, $3, $4, $5, 'UTC', $6)
       RETURNING id, name, owner, email, phone, address, timezone, metadata, created_at, updated_at`,
      [name, applicantRole === 'Clinic Owner' ? ownerName : null, clinicEmail, phone,
        addressParts ? Object.values(location).filter(Boolean).join(', ') : address, metadata]
    );

    res.status(201).json({ ...serializeClinic(result.rows[0]), message: 'Application submitted for review' });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A clinic with this information already exists' });
    next(error);
  }
};

exports.update = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, owner, email, phone, address, timezone, status } = req.body;

    const role = String(req.user?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const isSuperAdmin = role === 'super_admin';
    const isSameClinic = String(req.user?.clinic_id || '') === String(id);
    const hasOwnerProfileSettings = Object.prototype.hasOwnProperty.call(req.body || {}, 'clinicProfile');
    if (!isSuperAdmin && !isSameClinic) return res.status(403).json({ error: 'You do not have access to this clinic.' });
    if (!isSuperAdmin && !['owner', 'clinic_owner'].includes(role)) {
      return res.status(403).json({ error: 'Clinic owner access is required to update clinic details.' });
    }
    if (hasOwnerProfileSettings && (!isSameClinic || !['owner', 'clinic_owner'].includes(role))) {
      return res.status(403).json({ error: 'Only the owner of this clinic can update its settings.' });
    }

    const profileFields = ['municipality', 'province', 'zipCode', 'about', 'operatingDays', 'operatingHours', 'clinicType'];
    const clinicProfile = req.body.clinicProfile && typeof req.body.clinicProfile === 'object' && !Array.isArray(req.body.clinicProfile)
      ? Object.fromEntries(profileFields
        .filter(key => typeof req.body.clinicProfile[key] === 'string')
        .map(key => [key, req.body.clinicProfile[key].trim().slice(0, key === 'about' ? 250 : 120)]))
      : null;
    const before = await db.query('SELECT * FROM clinics WHERE id = $1', [id]);
    const current = before.rows[0];
    if (status !== undefined && !isSuperAdmin) {
      return res.status(403).json({ error: 'Super Admin access is required to change clinic status.' });
    }
    if (status !== undefined && status !== (current?.metadata?.status || 'active')) {
      return res.status(409).json({ error: 'Use the clinic application, activation, or access workflow to change this status.' });
    }

    const result = await db.query(
      `UPDATE clinics
       SET name = COALESCE($1, name),
           owner = COALESCE($2, owner),
           email = COALESCE($3, email),
           phone = COALESCE($4, phone),
           address = COALESCE($5, address),
           timezone = COALESCE($6, timezone),
           metadata = CASE WHEN $7::jsonb IS NULL THEN metadata
             ELSE jsonb_set(COALESCE(metadata, '{}'::jsonb), '{clinicProfile}',
               COALESCE(metadata->'clinicProfile', '{}'::jsonb) || $7::jsonb, true) END,
           updated_at = now()
       WHERE id = $8
       RETURNING id, name, owner, email, phone, address, timezone, metadata, created_at, updated_at`,
      [name, owner, email, phone, address, timezone, clinicProfile ? JSON.stringify(clinicProfile) : null, id],
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Clinic not found' });

    const auditUserId = req.user && req.user.id ? parseInt(req.user.id, 10) : null;
    audit.logAudit({
      user_id: auditUserId,
      action: 'Updated clinic',
      table_name: 'clinics',
      record_id: id,
      old_data: auditClinicSnapshot(before.rows[0] || null),
      new_data: auditClinicSnapshot(result.rows[0]),
      ip_address: req.ip || req.connection.remoteAddress,
    });

    res.json({ ...serializeClinic(result.rows[0]), ownerCredentials: null });
  } catch (e) {
    next(e);
  }
};

exports.delete = async (req, res, next) => {
  try {
    const { id } = req.params;
    const numericId = parseInt(id, 10);

    if (Number.isNaN(numericId)) {
      return res.status(400).json({ error: 'invalid clinic id' });
    }

    const before = await db.query('SELECT * FROM clinics WHERE id = $1', [numericId]);
    const result = await db.query(
      'UPDATE clinics SET archived = true, updated_at = now() WHERE id = $1 RETURNING id',
      [numericId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: 'Clinic not found' });

    const auditUserId = req.user && req.user.id ? parseInt(req.user.id, 10) : null;
    audit.logAudit({
      user_id: auditUserId,
      action: 'Archived clinic',
      table_name: 'clinics',
      record_id: numericId,
      old_data: before.rows[0] || null,
      new_data: { ...before.rows[0], archived: true },
      ip_address: req.ip || req.connection.remoteAddress,
    });

    res.json({ success: true });
  } catch (e) {
    next(e);
  }
};

exports.getStaffByClinic = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { role, status } = req.query;

    const conditions = ['u.clinic_id = $1'];
    const params = [id];

    if (role) {
      params.push(role);
      conditions.push(`r.name = $${params.length}`);
    }

    if (status) {
      const isActive = status.toLowerCase() === 'active';
      params.push(isActive);
      conditions.push(`u.is_active = $${params.length}`);
    }

    const result = await db.query(
      `SELECT u.id,
              u.name,
              u.email,
              u.is_active,
              u.updated_at,
              r.name AS role,
              u.clinic_id
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY u.name ASC`,
      params
    );

    res.json(result.rows);
  } catch (e) {
    next(e);
  }
};

exports.logExport = async (req, res, next) => {
  try {
    const { format } = req.body;
    const auditUserId = req.user && req.user.id ? parseInt(req.user.id, 10) : null;

    audit.logAudit({
      user_id: auditUserId,
      action: `Exported clinics to ${format || 'PDF'}`,
      table_name: 'clinics',
      record_id: null,
      new_data: { format: format || 'PDF', export_type: 'report' },
      ip_address: req.ip || req.connection.remoteAddress,
    });

    res.json({ success: true, message: 'Export logged' });
  } catch (e) {
    next(e);
  }
};
