const { publish: publishClinicEvent } = require('../utils/clinicEvents');
const db = require('../config/db');
const dns = require('dns').promises;
const crypto = require('crypto');
const { validateOwnerFields, validateClinicalDates, validateOverrideReason } = require('../validation');
const { logAudit } = require('../utils/audit');
const { consumeLinkedInventory } = require('../utils/inventoryConsumption');
const { has: hasPermission } = require('../utils/rolePermissions');
const defaultClinicCatalog = require('../data/defaultClinicCatalog');
const labTestTypes = require('../data/labTestTypes');
const additionalClinicCatalog = require('../data/additionalClinicCatalog');
const ownerCatalog202610 = require('../data/ownerCatalog202610');

const normalizeClinicId = (value) => {
  if (value === undefined || value === null) return null;
  const clinicId = parseInt(value, 10);
  return Number.isNaN(clinicId) ? null : clinicId;
};

const calculatePetAge = (birthDate) => {
  if (!birthDate) return null;
  const dateText = birthDate instanceof Date
    ? birthDate.toISOString().slice(0, 10)
    : String(birthDate).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month - 1 || birth.getUTCDate() !== day) return null;

  const today = new Date();
  let years = today.getFullYear() - year;
  let months = today.getMonth() + 1 - month;
  if (today.getDate() < day) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return null;
  return years ? `${years} yr${months ? ` ${months} mo` : ''}` : `${months} mo`;
};

const withPetAge = (pet) => ({
  ...pet,
  age: calculatePetAge(pet.birth_date) || pet.metadata?.age || pet.age || null,
});

const getClinicIdFromRequest = (req) => {
  const explicitClinicId = normalizeClinicId(req.query.clinic_id);
  const userClinicId = normalizeClinicId(req.user && req.user.clinic_id);

  if (explicitClinicId) {
    if (req.user && req.user.role === 'super_admin') return explicitClinicId;
    if (userClinicId && explicitClinicId === userClinicId) return explicitClinicId;
  }

  return userClinicId;
};

const requireClinicId = (req, res) => {
  const clinicId = getClinicIdFromRequest(req);
  if (!clinicId) {
    res.status(400).json({ error: 'Clinic id required for this resource' });
    return null;
  }
  return clinicId;
};

const billingCatalogTypes = new Set(['consultation', 'treatment', 'medication', 'vaccination', 'lab_test', 'inpatient', 'product']);
const billingCatalogCategories = new Set([
  'Consultation', 'Treatment', 'Medication', 'Vaccination', 'Laboratory', 'Confinement',
  'Surgery', 'Dental', 'Grooming', 'General', 'Medical Supplies', 'Wound Care',
  'Laboratory Supplies', 'Grooming & Hygiene', 'Surgical Equipment', 'Clinic Accessories',
]);
for (const category of Object.keys(require('../data/importedInventory205.json').categories)) billingCatalogCategories.add(category);
const defaultCategoryByType = {
  consultation: 'Consultation', treatment: 'Treatment', medication: 'Medication',
  vaccination: 'Vaccination', lab_test: 'Laboratory', inpatient: 'Confinement',
};
const canManageBillingCatalog = role => ['clinic_owner', 'owner', 'super_admin'].includes(String(role || '').toLowerCase());
const canManageClinicalRecords = role => ['doctor', 'assistant_doctor', 'veterinarian', 'clinic_owner', 'owner', 'super_admin']
  .includes(String(role || '').trim().toLowerCase().replace(/[\s-]+/g, '_'));

const listBillingCatalog = (bookingOnly = false) => async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const includeInactive = !bookingOnly && req.query.include_inactive === 'true';
    const includeUnpriced = !bookingOnly && (canManageBillingCatalog(req.user?.role) || req.query.include_unpriced === 'true');
    const result = await db.query(
      `SELECT id, clinic_id, item_type, category, name, description, unit, duration, unit_price, active, created_at, updated_at, catalog_kind, source_sku, source_key, inventory_notes
       FROM clinic_billing_catalog
       WHERE clinic_id = $1
         AND ($2::boolean OR active = true)
         AND replaced_by_source IS NULL
         AND ($3::boolean OR unit_price IS NOT NULL)
         AND (NOT $4::boolean OR catalog_kind = 'service')
         AND NULLIF(BTRIM(name), '') IS NOT NULL
       ORDER BY item_type, name`,
      [clinicId, includeInactive, includeUnpriced, bookingOnly]
    );
    return res.json(await require('./catalogConnections').enrich(result.rows,clinicId));
  } catch (error) {
    return next(error);
  }
};

exports.listBillingCatalog = listBillingCatalog();
exports.listAppointmentServices = listBillingCatalog(true);

exports.seedDefaultBillingCatalog = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageBillingCatalog(req.user?.role)) {
      return res.status(403).json({ error: 'Only clinic owners can add the suggested clinic price catalog.' });
    }
    const replacement = await client.query('SELECT 1 FROM clinic_inventory_imports WHERE clinic_id=$1 LIMIT 1', [clinicId]);
    if (replacement.rows.length) return res.json({ added: 0, replaced_by_pdf: true });
    await client.query(`
      CREATE TABLE IF NOT EXISTS clinic_billing_catalog_seeds (
        clinic_id INTEGER NOT NULL,
        seed_key TEXT NOT NULL,
        seeded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (clinic_id, seed_key)
      )
    `);
    await client.query('BEGIN');
    const baseSeed = await client.query(
      `INSERT INTO clinic_billing_catalog_seeds (clinic_id, seed_key)
       VALUES ($1, 'owner-price-list-2026-10')
       ON CONFLICT DO NOTHING
       RETURNING clinic_id`,
      [clinicId]
    );
    let applied = 0;
    if (baseSeed.rowCount) {
      const baseResult = await client.query(
        `INSERT INTO clinic_billing_catalog (clinic_id, item_type, category, name, description, unit, unit_price)
       SELECT $1, item.item_type, item.category, item.name, item.description, item.unit, item.unit_price
       FROM jsonb_to_recordset($2::jsonb) AS item(
         item_type text, category text, name text, description text, unit text, unit_price numeric
       )
       ON CONFLICT (clinic_id, item_type, name) DO UPDATE SET
         category=EXCLUDED.category,
         description=EXCLUDED.description,
         unit=EXCLUDED.unit,
         unit_price=EXCLUDED.unit_price,
         updated_at=now()
       RETURNING id`,
      [clinicId, JSON.stringify(defaultClinicCatalog.map(item => ({
        item_type: item.item_type,
        category: defaultCategoryByType[item.item_type] || 'General',
        name: item.name,
        description: item.description,
        unit: item.unit,
        unit_price: item.price,
      })))]
      );
      applied += baseResult.rowCount;
    }
    const additionalSeed = await client.query(
      `INSERT INTO clinic_billing_catalog_seeds (clinic_id, seed_key)
       VALUES ($1, 'owner-price-list-additions-2026-10')
       ON CONFLICT DO NOTHING
       RETURNING clinic_id`,
      [clinicId]
    );
    if (additionalSeed.rowCount) {
      const additionsResult = await client.query(
        `INSERT INTO clinic_billing_catalog (clinic_id, item_type, category, name, description, unit, unit_price)
         SELECT $1, item.item_type, item.category, item.name, item.description, item.unit, item.unit_price
         FROM jsonb_to_recordset($2::jsonb) AS item(
           item_type text, category text, name text, description text, unit text, unit_price numeric
         )
         ON CONFLICT (clinic_id, item_type, name) DO NOTHING
         RETURNING id`,
        [clinicId, JSON.stringify(additionalClinicCatalog.map(item => ({
          item_type: item.item_type,
          category: item.category,
          name: item.name,
          description: item.description,
          unit: item.unit,
          unit_price: item.price,
        })))]
      );
      applied += additionsResult.rowCount;
    }
    const ownerCatalogSeed = await client.query(
      `INSERT INTO clinic_billing_catalog_seeds (clinic_id, seed_key)
       VALUES ($1, 'owner-catalog-2026-10-21')
       ON CONFLICT DO NOTHING
       RETURNING clinic_id`,
      [clinicId]
    );
    if (ownerCatalogSeed.rowCount) {
      const ownerCatalogResult = await client.query(
        `INSERT INTO clinic_billing_catalog (clinic_id, item_type, category, name, description, unit, unit_price)
         SELECT $1, item.item_type, item.category, item.name, item.description, item.unit, item.unit_price
         FROM jsonb_to_recordset($2::jsonb) AS item(
           sku text, item_type text, category text, name text, description text, unit text, price numeric, unit_price numeric
         )
         WHERE NOT EXISTS (
           SELECT 1
           FROM clinic_billing_catalog existing
           WHERE existing.clinic_id = $1
             AND existing.item_type = item.item_type
             AND LOWER(existing.name) = LOWER(item.name)
         )
         ON CONFLICT (clinic_id, item_type, name) DO NOTHING
         RETURNING id`,
        [clinicId, JSON.stringify(ownerCatalog202610.map(item => ({
          sku: item.sku,
          item_type: item.item_type,
          category: item.category,
          name: item.name,
          description: item.description,
          unit: item.unit,
          price: item.price,
          unit_price: item.price,
        })))]
      );
      applied += ownerCatalogResult.rowCount;
    }
    await client.query('COMMIT');
    return res.json({ added: applied });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
};

exports.createBillingCatalogItem = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageBillingCatalog(req.user?.role)) return res.status(403).json({ error: 'Only clinic owners can manage billing prices.' });
    const itemType = String(req.body.item_type || '').trim().toLowerCase();
    const category = String(req.body.category || defaultCategoryByType[itemType] || 'General').trim();
    const name = String(req.body.name || '').trim();
    const unit = String(req.body.unit || 'item').trim() || 'item';
    const rawPrice = req.body.unit_price;
    const price = Number(rawPrice);
    const active = req.body.active === undefined ? true : req.body.active;
    if (!billingCatalogTypes.has(itemType) || !billingCatalogCategories.has(category) || !name || name.length > 160 || req.body.unit_price === null || req.body.unit_price === undefined || String(req.body.unit_price).trim() === '' || !Number.isFinite(price) || price < 0 || typeof active !== 'boolean') {
      return res.status(422).json({ error: 'Enter a valid item type, name, and non-negative price.' });
    }
    const result = await db.query(
      `INSERT INTO clinic_billing_catalog (clinic_id, item_type, category, name, description, unit, duration, unit_price, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (clinic_id, item_type, name) DO NOTHING
       RETURNING id, clinic_id, item_type, category, name, description, unit, duration, unit_price, active, created_at, updated_at`,
      [clinicId, itemType, category, name, String(req.body.description || '').trim() || null, unit,
        String(req.body.duration || '').trim() || null, price, active]
    );
    if (!result.rows.length) return res.status(409).json({ error: 'An item with this name and type already exists.' });
    await logAudit({
      user_id:req.user?.id || null, role:req.user?.role || null, action:'create_service', table_name:'clinic_billing_catalog',
      record_id:result.rows[0].id, new_data:result.rows[0], ip_address:req.ip || req.connection?.remoteAddress || null,
    });
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    return next(error);
  }
};

exports.updateBillingCatalogItem = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageBillingCatalog(req.user?.role)) return res.status(403).json({ error: 'Only clinic owners can manage billing prices.' });
    const id = Number.parseInt(req.params.id, 10);
    const itemType = String(req.body.item_type || '').trim().toLowerCase();
    const category = String(req.body.category || defaultCategoryByType[itemType] || 'General').trim();
    const name = String(req.body.name || '').trim();
    const unit = String(req.body.unit || 'item').trim() || 'item';
    const price = Number(req.body.unit_price);
    if (!Number.isInteger(id) || id < 1 || !billingCatalogTypes.has(itemType) || !billingCatalogCategories.has(category) || !name || name.length > 160 || req.body.unit_price === null || req.body.unit_price === undefined || String(req.body.unit_price).trim() === '' || !Number.isFinite(price) || price < 0
      || (req.body.active !== undefined && typeof req.body.active !== 'boolean')) {
      return res.status(422).json({ error: 'Enter valid catalog item details.' });
    }
    const before = await db.query('SELECT * FROM clinic_billing_catalog WHERE id=$1 AND clinic_id=$2',[id,clinicId]);
    if (!before.rows.length) return res.status(404).json({ error: 'Billing catalog item not found.' });
    const result = await db.query(
      `WITH updated AS (UPDATE clinic_billing_catalog
       SET item_type=$1, category=$2, name=$3, description=$4, unit=$5, duration=$6, unit_price=$7,
           active=COALESCE($8, active), updated_at=now()
       WHERE id=$9 AND clinic_id=$10
       RETURNING *), inventory_sync AS (UPDATE clinic_inventory_items i SET name=c.name,unit=c.unit,category=c.category,active=c.active,updated_at=now() FROM updated c WHERE i.catalog_item_id=c.id AND i.clinic_id=c.clinic_id), vaccine_sync AS (UPDATE clinic_vaccine_batches v SET product_name=c.name,active=c.active,updated_at=now() FROM updated c WHERE v.catalog_item_id=c.id AND v.clinic_id=c.clinic_id) SELECT * FROM updated`,
      [itemType, category, name, String(req.body.description || '').trim() || null, unit,
        String(req.body.duration || '').trim() || null, price,
        req.body.active === undefined ? null : req.body.active, id, clinicId]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Billing catalog item not found.' });
    await logAudit({
      user_id:req.user?.id || null, role:req.user?.role || null, action:'update_service', table_name:'clinic_billing_catalog',
      record_id:id, old_data:before.rows[0], new_data:result.rows[0], ip_address:req.ip || req.connection?.remoteAddress || null,
    });
    publishClinicEvent(clinicId, 'inventory');
    return res.json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'An item with this name and type already exists.' });
    return next(error);
  }
};

exports.setBillingCatalogActive = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageBillingCatalog(req.user?.role)) return res.status(403).json({ error: 'Only clinic owners can archive or restore catalog items.' });
    const id = Number.parseInt(req.params.id, 10);
    const active = req.body?.active === true;
    if (!Number.isInteger(id) || id < 1) return res.status(422).json({ error: 'Invalid catalog item.' });
    const before = await db.query('SELECT * FROM clinic_billing_catalog WHERE id=$1 AND clinic_id=$2',[id,clinicId]);
    if (!before.rows.length) return res.status(404).json({ error: 'Billing catalog item not found.' });
    const result = await db.query(
      `WITH updated AS (UPDATE clinic_billing_catalog SET active=$1,updated_at=now() WHERE id=$2 AND clinic_id=$3 RETURNING *),
       inventory_sync AS (UPDATE clinic_inventory_items i SET active=c.active,updated_at=now() FROM updated c WHERE i.catalog_item_id=c.id AND i.clinic_id=c.clinic_id),
       vaccine_sync AS (UPDATE clinic_vaccine_batches v SET active=c.active,updated_at=now() FROM updated c WHERE v.catalog_item_id=c.id AND v.clinic_id=c.clinic_id)
       SELECT * FROM updated`, [active, id, clinicId]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Billing catalog item not found.' });
    await logAudit({
      user_id:req.user?.id || null, role:req.user?.role || null, action:active?'restore_service':'archive_service', table_name:'clinic_billing_catalog',
      record_id:id, old_data:before.rows[0], new_data:result.rows[0], ip_address:req.ip || req.connection?.remoteAddress || null,
    });
    publishClinicEvent(clinicId, 'inventory');
    return res.json(result.rows[0]);
  } catch (error) {
    return next(error);
  }
};

exports.listClients = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;

    const result = await db.query(
      `SELECT c.id,
              c.name,
              c.email,
              c.phone,
              c.address,
              COALESCE((c.metadata->>'archived')::boolean, false) AS archived,
              COALESCE((SELECT COUNT(*) FROM pets p WHERE p.client_id = c.id), 0) AS pets,
              COALESCE((SELECT json_agg(p.name ORDER BY p.name) FROM pets p WHERE p.client_id = c.id), '[]'::json) AS pet_names,
              c.created_at,
              c.updated_at
       FROM clients c
       WHERE c.clinic_id = $1
       ORDER BY c.name ASC`,
      [clinicId]
    );

    res.json(result.rows);
  } catch (e) {
    next(e);
  }
};

exports.createClient = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;

    const { errors, normalized } = validateOwnerFields(req.body);
    const { name, email, phone } = normalized;
    const address = String(req.body.address || '').trim();

    if (Object.keys(errors).length) return res.status(422).json({ error: 'Validation failed', fields: errors });

    const emailDomain = email.split('@')[1];
    let emailDomainVerified = false;
    try {
      emailDomainVerified = (await dns.resolveMx(emailDomain)).length > 0;
    } catch {
      // DNS availability is not a reliable reason to block local clinic records.
      emailDomainVerified = false;
    }

    const duplicate = await db.query(
      `SELECT id, name, email, phone
       FROM clients
       WHERE clinic_id = $1
         AND (
           LOWER(TRIM(email)) = LOWER($2)
           OR right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = right($3, 10)
         )
       LIMIT 1`,
      [clinicId, email, phone]
    );
    if (duplicate.rows.length) {
      const existing = duplicate.rows[0];
      const sameEmail = String(existing.email || '').trim().toLowerCase() === email;
      return res.status(409).json({
        error: sameEmail
          ? 'This email address is already registered to another owner.'
          : 'This contact number is already registered to another owner.',
        fields: { [sameEmail ? 'email' : 'phone']: sameEmail ? 'Use a different email address.' : 'Use a different contact number.' },
      });
    }

    const result = await db.query(
      `INSERT INTO clients (clinic_id, name, email, phone, address, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, clinic_id, name, email, phone, address, metadata, created_at, updated_at`,
      [clinicId, name, email, phone, address || null, JSON.stringify({
        verification: {
          email_domain_verified: emailDomainVerified,
          phone_verified: false,
          status: 'pending_phone_verification',
        },
      })]
    );
    const client = { ...result.rows[0], pets: 0, archived: false };

    await logAudit({
      user_id: req.user && req.user.id ? req.user.id : null,
      role: req.user && req.user.role,
      action: 'create',
      table_name: 'clients',
      record_id: client.id,
      new_data: client,
      reason: 'Owner record created.',
      ip_address: req.ip || req.connection.remoteAddress,
    });

    res.status(201).json(client);
  } catch (e) {
    next(e);
  }
};

exports.updateClient = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid owner ID.' });
    const existing = (await db.query('SELECT * FROM clients WHERE id=$1 AND clinic_id=$2', [id, clinicId])).rows[0];
    if (!existing) return res.status(404).json({ error: 'Owner not found.' });
    const { errors, normalized } = validateOwnerFields(req.body);
    if (Object.keys(errors).length) return res.status(422).json({ error: 'Validation failed', fields: errors });
    const { name, email, phone } = normalized;
    const duplicate = await db.query(`SELECT id FROM clients WHERE clinic_id=$1 AND id<>$2 AND
      (LOWER(TRIM(email))=LOWER($3) OR right(regexp_replace(phone,'[^0-9]','','g'),10)=right($4,10)) LIMIT 1`, [clinicId,id,email,phone]);
    if (duplicate.rows.length) return res.status(409).json({ error: 'This email or contact number is already registered to another owner.' });
    const saved = (await db.query(`UPDATE clients SET name=$1,email=$2,phone=$3,address=$4,updated_at=now()
      WHERE id=$5 AND clinic_id=$6 RETURNING id,clinic_id,name,email,phone,address,updated_at`,
      [name,email,phone,String(req.body.address || '').trim() || null,id,clinicId])).rows[0];
    await logAudit({ user_id:req.user.id, role:req.user.role, action:'update', table_name:'clients', record_id:id,
      old_data:existing, new_data:saved, reason:'Owner profile updated.', ip_address:req.ip || req.connection.remoteAddress });
    res.json(saved);
  } catch (error) { next(error); }
};

exports.archiveClient = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const clientId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(clientId)) return res.status(400).json({ error: 'Invalid owner ID.' });

    const current = await db.query(
      `SELECT id, clinic_id, name, email, phone, address, metadata
       FROM clients WHERE id = $1 AND clinic_id = $2`,
      [clientId, clinicId]
    );
    if (!current.rows.length) return res.status(404).json({ error: 'Owner not found.' });

    const existing = current.rows[0];
    const archived = req.body.archived === true;
    const metadata = { ...(existing.metadata || {}), archived };
    const result = await db.query(
      `UPDATE clients SET metadata = $1, updated_at = now()
       WHERE id = $2 AND clinic_id = $3
       RETURNING id, clinic_id, name, email, phone, address, metadata, updated_at`,
      [JSON.stringify(metadata), clientId, clinicId]
    );
    const client = {
      ...result.rows[0],
      archived,
      pets: Number((await db.query('SELECT COUNT(*) FROM pets WHERE client_id = $1', [clientId])).rows[0].count),
    };

    await db.query(
      `INSERT INTO audit_trail (user_id, action, table_name, record_id, old_data, new_data, ip_address)
       VALUES ($1, $2, 'clients', $3, $4, $5, $6)`,
      [req.user && req.user.id ? req.user.id : null, archived ? 'archive' : 'restore', clientId, JSON.stringify(existing), JSON.stringify(client), req.ip || req.connection.remoteAddress]
    );

    res.json(client);
  } catch (e) {
    next(e);
  }
};

const listClinicPets = async (req, res, next, patientSummary = false) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;

    const petId = patientSummary ? Number(req.params.id) : null;
    if (patientSummary && (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(petId) || petId < 1 || petId > 2147483647)) {
      return res.status(400).json({ error: 'Invalid pet ID.' });
    }

    const result = await db.query(
      `SELECT ${patientSummary ? `
              p.id AS pet_id,
              latest_encounter.visit_at AS last_visit_at,
              latest_encounter.reason AS last_visit_reason,
              next_appointment.start_time AS next_appointment_at,
              next_appointment.reason AS next_appointment_reason,
              latest_weight.weight,
              latest_weight.measured_at AS weight_measured_at,
              p.metadata->>'weight_target' AS weight_target,
              vaccination.vaccine_name AS last_vaccine_name,
              TO_CHAR(vaccination.date_given, 'YYYY-MM-DD') AS last_vaccination_date,
              TO_CHAR(vaccination.next_due, 'YYYY-MM-DD') AS next_vaccine_dose_due
              ` : `p.id,
              p.name,
              p.species,
              p.breed,
              p.sex,
              p.birth_date,
              p.color,
              p.microchip,
              p.notes,
              p.metadata->>'age' AS age,
              p.metadata->>'weight' AS weight,
              p.metadata->>'weight_target' AS weight_target,
              COALESCE(p.metadata->>'allergies', 'Not recorded') AS allergies,
              COALESCE(p.metadata->'medical_alerts', '[]'::jsonb) AS medical_alerts,
              COALESCE((p.metadata->>'archived')::boolean, false) AS archived,
              last_visit.visit_at AS last_visit_at,
              next_appointment.start_time AS next_appointment_at,
              next_appointment.reason AS next_appointment_reason,
              next_appointment.status AS next_appointment_status,
              next_appointment.practitioner AS next_appointment_practitioner,
              profile_photo.id AS photo_attachment_id,
              p.client_id,
              c.name AS owner,
              c.phone AS owner_phone,
              c.email AS owner_email,
              p.created_at,
              p.updated_at`}
       FROM pets p
       LEFT JOIN clients c ON p.client_id = c.id AND c.clinic_id = p.clinic_id
       LEFT JOIN LATERAL (
         SELECT COALESCE(co.completed_at, a.start_time) AS visit_at, a.reason
         FROM appointments a
         LEFT JOIN consultations co ON co.appointment_id = a.id AND co.clinic_id = a.clinic_id
         WHERE a.clinic_id = p.clinic_id AND a.pet_id = p.id
           AND COALESCE(a.archived, false) = false
           AND COALESCE(co.completed_at, a.start_time) <= now()
           AND (LOWER(COALESCE(a.status::text, '')) IN ('completed', 'complete')
             OR LOWER(COALESCE(co.status, '')) IN ('completed', 'complete')
             OR co.completed_at IS NOT NULL)
         ORDER BY COALESCE(co.completed_at, a.start_time) DESC, a.id DESC
         LIMIT 1
       ) last_visit ON true
       LEFT JOIN LATERAL (
         SELECT a.start_time, a.reason, a.status::text AS status, u.name AS practitioner
         FROM appointments a
         LEFT JOIN users u ON u.id = a.practitioner_id
         WHERE a.clinic_id = p.clinic_id AND a.pet_id = p.id
           AND COALESCE(a.archived, false) = false
           AND a.start_time > now()
           AND LOWER(COALESCE(a.status::text, '')) NOT IN ('completed', 'complete', 'cancelled', 'canceled', 'no_show', 'no-show', 'rescheduled')
         ORDER BY a.start_time ASC, a.id ASC
         LIMIT 1
       ) next_appointment ON true
       ${patientSummary ? `LEFT JOIN LATERAL (
         SELECT v.vaccine_name, v.date_given, v.next_due
         FROM vaccinations v
         WHERE v.clinic_id = p.clinic_id AND v.pet_id = p.id
           AND COALESCE(v.archived, false) = false
           AND v.date_given <= CURRENT_DATE
           AND LOWER(COALESCE(v.status::text, '')) NOT IN ('scheduled', 'cancelled', 'canceled')
         ORDER BY v.date_given DESC, v.id DESC
         LIMIT 1
       ) vaccination ON true
       LEFT JOIN LATERAL (
         SELECT encounter.visit_at, encounter.reason
         FROM (
           SELECT last_visit.visit_at, last_visit.reason, 1 AS priority
           UNION ALL
           SELECT COALESCE(s.admitted_at, s.admitted_on::timestamp), s.admission_reason, 2
           FROM clinic_inpatient_stays s
           WHERE s.clinic_id = p.clinic_id AND s.pet_id = p.id
             AND LOWER(COALESCE(s.status::text, '')) NOT IN ('cancelled', 'canceled')
           UNION ALL
           SELECT vaccination.date_given::timestamp, COALESCE(vaccination.vaccine_name, 'Vaccination'), 3
         ) encounter
         WHERE encounter.visit_at <= now()
         ORDER BY encounter.visit_at DESC, encounter.priority
         LIMIT 1
       ) latest_encounter ON true
       LEFT JOIN LATERAL (
         SELECT measurement.weight, measurement.measured_at
         FROM (
           SELECT p.metadata->>'weight' AS weight,
                  (p.metadata->>'weight_measured_at')::timestamptz AS measured_at,
                  p.id, 4 AS priority
           UNION ALL
           SELECT o.vitals->>'weight', o.observed_at, o.id, 1
           FROM diagnosis_observations o
           WHERE o.clinic_id = p.clinic_id AND o.pet_id = p.id
           UNION ALL
           SELECT d.clinical_assessment->>'weight', d.recorded_at, d.id, 2
           FROM patient_diagnoses d
           WHERE d.clinic_id = p.clinic_id AND d.pet_id = p.id AND d.record_status = 'finalized'
           UNION ALL
           SELECT s.patient_weight::text, COALESCE(s.admitted_at, s.admitted_on::timestamp), s.id, 3
           FROM clinic_inpatient_stays s
           WHERE s.clinic_id = p.clinic_id AND s.pet_id = p.id
             AND LOWER(COALESCE(s.status::text, '')) NOT IN ('cancelled', 'canceled')
         ) measurement
         WHERE CASE WHEN BTRIM(measurement.weight) ~ '^[0-9]*[.]?[0-9]+$'
                    THEN BTRIM(measurement.weight)::numeric > 0 ELSE false END
           AND (measurement.measured_at IS NULL OR measurement.measured_at <= now())
         ORDER BY measurement.measured_at DESC NULLS LAST, measurement.priority, measurement.id DESC
         LIMIT 1
       ) latest_weight ON true` : `LEFT JOIN LATERAL (
         SELECT a.id
         FROM attachments a
         WHERE a.clinic_id = p.clinic_id
           AND a.owner_table = 'pets'
           AND a.owner_id = p.id
           AND a.metadata->>'source' = 'pet_profile_photo'
         ORDER BY a.uploaded_at DESC, a.id DESC
         LIMIT 1
       ) profile_photo ON true`}
       WHERE p.clinic_id = $1
       ${patientSummary ? 'AND p.id = $2' : 'ORDER BY p.name ASC'}`,
      patientSummary ? [clinicId, petId] : [clinicId]
    );

    if (patientSummary) {
      if (!result.rows.length) return res.status(404).json({ error: 'Patient not found.' });
      return res.json(result.rows[0]);
    }
    res.json(result.rows.map(withPetAge));
  } catch (e) {
    next(e);
  }
};

exports.listPets = (req, res, next) => listClinicPets(req, res, next);
exports.getPatientSummary = (req, res, next) => listClinicPets(req, res, next, true);

exports.getPatientReportProfile = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number(req.params.id);
    if (!/^\d+$/.test(req.params.id) || !Number.isInteger(petId) || petId < 1 || petId > 2147483647) {
      return res.status(400).json({ error: 'Invalid patient ID.' });
    }

    const canViewHistory = hasPermission(req.user, 'View Medical History');
    const canIncludeNotes = canViewHistory && canManageClinicalRecords(req.user?.role);
    const result = await db.query(
      `SELECT p.id, p.name, p.species, p.breed, p.sex, p.color, p.birth_date, p.microchip,
              p.metadata->>'weight' AS weight, p.metadata->>'age' AS age,
              p.metadata->>'allergies' AS allergies, p.metadata->'medical_alerts' AS medical_alerts,
              COALESCE((p.metadata->>'archived')::boolean, false) AS archived,
              c.name AS owner, c.phone AS owner_phone, c.email AS owner_email,
              CASE WHEN $3::boolean THEN c.address END AS owner_address,
              CASE WHEN $4::boolean THEN p.notes END AS internal_note
       FROM pets p
       LEFT JOIN clients c ON c.id = p.client_id AND c.clinic_id = p.clinic_id
       WHERE p.clinic_id = $1 AND p.id = $2`,
      [clinicId, petId, hasPermission(req.user, 'View Owners'), canIncludeNotes]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Patient not found in this clinic.' });

    let history = [];
    if (canViewHistory) {
      const savedHistory = await db.query(
        `SELECT * FROM (
           SELECT 'consultation-' || co.id AS id,
                  COALESCE(co.completed_at, co.started_at, co.created_at) AS date,
                  COALESCE(NULLIF(co.notes->>'diagnosis', ''), NULLIF(co.notes->>'chiefComplaint', ''), 'Consultation') AS title,
                  NULLIF(co.notes->>'clinicalFindings', '') AS detail, co.status::text AS status,
                  vet.name AS veterinarian
           FROM consultations co
           LEFT JOIN appointments a ON a.id = co.appointment_id AND a.clinic_id = co.clinic_id
           LEFT JOIN users vet ON vet.id = co.doctor_id AND vet.clinic_id = co.clinic_id
           WHERE co.clinic_id = $1 AND co.pet_id = $2
             AND LOWER(co.status::text) IN ('completed', 'complete')
             AND NOT COALESCE(a.archived, false)
           UNION ALL
           SELECT 'treatment-' || tr.id, COALESCE(tr.performed_at, tr.created_at),
                  COALESCE(NULLIF(tr.procedure, ''), NULLIF(tr.diagnosis, ''), 'Treatment'),
                  NULLIF(tr.outcome, ''), tr.status::text, vet.name
           FROM treatment_records tr
           LEFT JOIN users vet ON vet.id = tr.performed_by AND vet.clinic_id = tr.clinic_id
           WHERE tr.clinic_id = $1 AND tr.pet_id = $2 AND NOT COALESCE(tr.archived, false)
         ) history ORDER BY date DESC NULLS LAST, id`,
        [clinicId, petId]
      );
      history = savedHistory.rows;
    }

    const patient = withPetAge(result.rows[0]);
    if (!canViewHistory) {
      delete patient.allergies;
      delete patient.medical_alerts;
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ patient, history, canIncludeNotes });
  } catch (error) { return next(error); }
};

exports.getVisitRelatedRecords = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const appointmentId = Number(req.params.id);
    if (!/^\d+$/.test(req.params.id) || !Number.isInteger(appointmentId) || appointmentId < 1 || appointmentId > 2147483647) {
      return res.status(400).json({ error: 'Invalid appointment ID.' });
    }

    const canViewVaccinations = hasPermission(req.user, 'View Vaccinations');
    const canViewTreatments = hasPermission(req.user, 'View Treatment Plans');
    const canViewLabs = hasPermission(req.user, 'View Laboratory Results');
    const canViewAdmissions = hasPermission(req.user, 'View Inpatient Care');
    const { rows: [records] } = await db.query(
      `WITH visit AS (
         SELECT id, clinic_id, pet_id FROM appointments
         WHERE clinic_id = $1 AND id = $2 AND COALESCE(archived, false) = false
       ), vaccines AS (
         SELECT v.sticker_attachment_id FROM vaccinations v JOIN visit a
           ON v.clinic_id = a.clinic_id AND v.pet_id = a.pet_id AND v.appointment_id = a.id
         WHERE $3::boolean AND COALESCE(v.archived, false) = false
       ), labs AS (
         SELECT l.id FROM lab_results l JOIN visit a
           ON l.clinic_id = a.clinic_id AND l.pet_id = a.pet_id
           AND COALESCE(NULLIF(l.metadata->>'appointment_id', ''), l.metadata->>'appointmentId') = a.id::text
         WHERE $5::boolean AND COALESCE(l.metadata->>'archived', 'false') <> 'true'
       ), admissions AS (
         SELECT s.id FROM clinic_inpatient_stays s JOIN visit a
           ON s.clinic_id = a.clinic_id AND s.pet_id = a.pet_id AND s.appointment_id = a.id
       ), files AS (
         SELECT f.id, f.filename, f.content_type, f.uploaded_at
         FROM attachments f JOIN visit a ON f.clinic_id = a.clinic_id
         WHERE (f.owner_table = 'lab_results' AND f.metadata->>'source' = 'lab_result_report'
                  AND f.owner_id IN (SELECT id FROM labs))
            OR (f.owner_table = 'vaccinations' AND f.metadata->>'source' = 'vaccination_sticker'
                  AND f.id IN (SELECT sticker_attachment_id FROM vaccines))
            OR ($6::boolean AND f.owner_table = 'clinic_inpatient_stays' AND f.metadata->>'source' = 'inpatient_attachment'
                  AND f.owner_id IN (SELECT id FROM admissions))
       )
       SELECT CASE WHEN $3 THEN (SELECT COUNT(*)::int FROM vaccines) END AS vaccinations,
              CASE WHEN $4 THEN (
                SELECT COUNT(*)::int FROM treatment_records t
                WHERE t.clinic_id = a.clinic_id AND t.pet_id = a.pet_id AND t.appointment_id = a.id
                  AND COALESCE(t.archived, false) = false
              ) END AS treatments,
              CASE WHEN $4 THEN (
                SELECT COUNT(*)::int FROM prescriptions p
                WHERE p.clinic_id = a.clinic_id AND p.pet_id = a.pet_id AND COALESCE(p.archived, false) = false
                  AND (p.metadata->>'appointment_id' = a.id::text OR p.inpatient_stay_id IN (SELECT id FROM admissions))
              ) END AS medications,
              CASE WHEN $5 THEN (SELECT COUNT(*)::int FROM labs) END AS labs,
              CASE WHEN $6 THEN (SELECT COUNT(*)::int FROM admissions) END AS admissions,
              COALESCE((SELECT jsonb_agg(f ORDER BY f.uploaded_at DESC, f.id DESC) FROM files f), '[]'::jsonb) AS files
       FROM visit a`,
      [clinicId, appointmentId, canViewVaccinations, canViewTreatments, canViewLabs, canViewAdmissions]
    );
    if (!records) return res.status(404).json({ error: 'Visit not found.' });

    const { files, ...counts } = records;
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      counts: { ...counts, files: files.length },
      attachments: files.map(file => ({
        attachmentId: file.id,
        title: file.filename,
        fileName: file.filename,
        contentType: file.content_type,
        date: file.uploaded_at,
        downloadEndpoint: `/clinic-records/attachments/${file.id}/content`,
      })),
    });
  } catch (error) {
    return next(error);
  }
};

exports.uploadPetPhoto = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(petId) || petId < 1) return res.status(400).json({ error: 'Invalid pet ID.' });

    const petResult = await db.query(
      'SELECT id FROM pets WHERE id = $1 AND clinic_id = $2',
      [petId, clinicId]
    );
    if (!petResult.rows.length) return res.status(404).json({ error: 'Pet not found.' });

    const filename = String(req.body.filename || '').trim().slice(0, 255);
    const contentType = String(req.body.content_type || '').trim().toLowerCase();
    const data = String(req.body.data || '');
    const prefix = `data:${contentType};base64,`;
    if (!filename || !['image/jpeg', 'image/png', 'image/webp'].includes(contentType) || !data.startsWith(prefix)) {
      return res.status(422).json({ error: 'Choose a valid JPEG, PNG, or WEBP pet photo.' });
    }
    const encoded = data.slice(prefix.length);
    if (!encoded || encoded.length > 1_400_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
      return res.status(413).json({ error: 'Pet photos must be smaller than 1 MB.' });
    }
    const imageBytes = Buffer.from(encoded, 'base64');
    if (!imageBytes.length || imageBytes.length > 1_048_576) {
      return res.status(413).json({ error: 'Pet photos must be smaller than 1 MB.' });
    }

    const existing = await db.query(
      `SELECT id
       FROM attachments
       WHERE clinic_id = $1 AND owner_table = 'pets' AND owner_id = $2
         AND metadata->>'source' = 'pet_profile_photo'
       ORDER BY uploaded_at DESC, id DESC
       LIMIT 1`,
      [clinicId, petId]
    );
    const metadata = JSON.stringify({ source: 'pet_profile_photo', uploaded_by: req.user.id });
    const saved = existing.rows.length
      ? await db.query(
          `UPDATE attachments
           SET filename = $1, content_type = $2, url = $3, metadata = $4::jsonb, uploaded_at = now()
           WHERE id = $5 AND clinic_id = $6
           RETURNING id, filename, content_type, url, uploaded_at`,
          [filename, contentType, data, metadata, existing.rows[0].id, clinicId]
        )
      : await db.query(
          `INSERT INTO attachments (clinic_id, owner_table, owner_id, filename, content_type, url, metadata)
           VALUES ($1, 'pets', $2, $3, $4, $5, $6::jsonb)
           RETURNING id, filename, content_type, url, uploaded_at`,
          [clinicId, petId, filename, contentType, data, metadata]
        );

    await logAudit({
      user_id: req.user.id,
      role: req.user.role,
      action: 'upload_profile_photo',
      table_name: 'pets',
      record_id: petId,
      reason: 'Pet profile photo uploaded.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.status(201).json({ photo_url: saved.rows[0].url });
  } catch (error) {
    return next(error);
  }
};

exports.createPet = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const name = String(req.body.name || '').trim();
    const species = String(req.body.species || '').trim();
    const breed = String(req.body.breed || '').trim();
    const notes = String(req.body.notes || '').trim();
    const age = String(req.body.age || '').trim();
    const allergies = String(req.body.allergies || '').trim();
    const sex = ['male', 'female'].includes(String(req.body.sex || '').toLowerCase()) ? String(req.body.sex).toLowerCase() : 'unknown';
    const birthDate = String(req.body.birth_date || '').trim() || null;
    const color = String(req.body.color || '').trim();
    const microchip = String(req.body.microchip || '').trim();
    const weight = String(req.body.weight || '').trim();
    const clientId = Number.parseInt(req.body.client_id, 10);
    const errors = {};
    if (!/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(name)) errors.name = 'Enter a valid pet name.';
    if (!species) errors.species = 'Select a species.';
    if (!breed || breed.length > 80) errors.breed = 'Enter a valid breed.';
    if (!Number.isInteger(clientId)) errors.client_id = 'Select a registered owner.';
    if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) errors.birth_date = 'Enter a valid date of birth.';
    if (weight && (!Number.isFinite(Number(weight)) || Number(weight) <= 0)) errors.weight = 'Enter a valid weight.';
    if (Object.keys(errors).length) return res.status(422).json({ error: 'Validation failed', fields: errors });

    const owner = await db.query('SELECT id FROM clients WHERE id = $1 AND clinic_id = $2', [clientId, clinicId]);
    if (!owner.rows.length) return res.status(422).json({ error: 'Selected owner is not registered at this clinic.' });

    const result = await db.query(
      `INSERT INTO pets (clinic_id, client_id, name, species, breed, sex, birth_date, color, microchip, notes, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::sex_type, $7, NULLIF($8, ''), NULLIF($9, ''), NULLIF($10, ''),
         jsonb_build_object('allergies', NULLIF($11, ''), 'age', NULLIF($12, ''), 'weight', NULLIF($13, '')::numeric))
       RETURNING id, clinic_id, client_id, name, species, breed, sex, birth_date, color, microchip, notes, metadata, created_at, updated_at`,
      [clinicId, clientId, name, species, breed, sex, birthDate, color, microchip, notes, allergies, age, weight]
    );
    const ownerDetails = await db.query(
      `SELECT name AS owner, phone AS owner_phone, email AS owner_email
       FROM clients WHERE id = $1 AND clinic_id = $2`,
      [clientId, clinicId]
    );
    const pet = withPetAge({
      ...result.rows[0],
      ...ownerDetails.rows[0],
      age,
      weight: weight || null,
      allergies: allergies || 'Not recorded',
      photo_url: null,
      archived: false,
    });
    await logAudit({
      user_id: req.user && req.user.id ? req.user.id : null,
      role: req.user && req.user.role,
      action: 'create',
      table_name: 'pets',
      record_id: pet.id,
      new_data: pet,
      reason: 'Patient record created.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    res.status(201).json(pet);
  } catch (e) {
    next(e);
  }
};

exports.updatePet = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number.parseInt(req.params.id, 10);
    const clientId = Number.parseInt(req.body.client_id, 10);
    if (!Number.isInteger(petId)) return res.status(400).json({ error: 'Invalid pet ID.' });
    const current = await db.query('SELECT * FROM pets WHERE id = $1 AND clinic_id = $2', [petId, clinicId]);
    if (!current.rows.length) return res.status(404).json({ error: 'Pet not found.' });
    const existing = current.rows[0];
    const isTransfer = Number.isInteger(clientId) && clientId !== Number(existing.client_id);
    if (isTransfer || req.body.client_id != null) {
      if (!Number.isInteger(clientId)) return res.status(400).json({ error: 'Invalid owner ID.' });
      const owner = await db.query('SELECT id FROM clients WHERE id = $1 AND clinic_id = $2', [clientId, clinicId]);
      if (!owner.rows.length) return res.status(422).json({ error: 'Selected owner is not registered at this clinic.' });
    }
    const name = String(req.body.name ?? existing.name).trim();
    const species = String(req.body.species ?? existing.species ?? '').trim();
    const breed = String(req.body.breed ?? existing.breed ?? '').trim();
    const sexValue = String(req.body.sex ?? existing.sex ?? 'unknown').toLowerCase();
    const birthDate = req.body.birth_date === undefined ? existing.birth_date : (String(req.body.birth_date || '').trim() || null);
    const color = String(req.body.color ?? existing.color ?? '').trim();
    const microchip = String(req.body.microchip ?? existing.microchip ?? '').trim();
    const notes = String(req.body.notes ?? existing.notes ?? '').trim();
    if (!/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(name)) return res.status(422).json({ error: 'Enter a valid pet name.' });
    if (!species) return res.status(422).json({ error: 'Select a species.' });
    if (!breed || breed.length > 80) return res.status(422).json({ error: 'Enter a valid breed.' });
    if (!['male', 'female', 'unknown'].includes(sexValue)) return res.status(422).json({ error: 'Select a valid gender.' });
    if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(birthDate).slice(0, 10))) return res.status(422).json({ error: 'Enter a valid date of birth.' });
    const previousMetadata = existing.metadata || {};
    const metadata = {
      ...previousMetadata,
      age: String(req.body.age ?? previousMetadata.age ?? ''),
      allergies: String(req.body.allergies ?? previousMetadata.allergies ?? ''),
      weight: req.body.weight === undefined ? previousMetadata.weight : String(req.body.weight || ''),
      weight_target: req.body.weight_target === undefined ? previousMetadata.weight_target : String(req.body.weight_target || ''),
      archived: req.body.archived === undefined ? previousMetadata.archived : req.body.archived === true,
    };
    if (metadata.weight && (!Number.isFinite(Number(metadata.weight)) || Number(metadata.weight) <= 0)) return res.status(422).json({ error: 'Enter a valid weight.' });
    if (req.body.medical_alerts !== undefined) {
      const alerts = req.body.medical_alerts;
      const categories = ['medication', 'vaccine', 'anesthesia', 'food', 'precaution'];
      if (!Array.isArray(alerts) || alerts.length > 20 || alerts.some(alert =>
        !alert || !categories.includes(alert.category)
        || !['warning', 'urgent'].includes(alert.priority)
        || !['unspecified', 'owner_reported', 'clinic_documented'].includes(alert.source)
        || typeof alert.trigger !== 'string' || !alert.trigger.trim() || alert.trigger.length > 120
        || typeof alert.details !== 'string' || alert.details.length > 500
      )) {
        return res.status(422).json({ error: 'Enter up to 20 medical alerts with a valid category, priority, source, and trigger.' });
      }
      metadata.medical_alerts = alerts.map(({ category, priority, source, trigger, details }) => ({
        category, priority, source, trigger: trigger.trim(), details: details.trim(),
      }));
    }
    if (req.body.weight !== undefined && Number(metadata.weight) !== Number(previousMetadata.weight)) {
      metadata.weight_measured_at = metadata.weight ? new Date().toISOString() : null;
    }
    const result = await db.query(
      `UPDATE pets SET client_id = $1, name = $2, species = $3, breed = $4, sex = $5::sex_type,
         birth_date = $6, color = NULLIF($7, ''), microchip = NULLIF($8, ''), notes = NULLIF($9, ''),
         metadata = $10::jsonb, updated_at = now()
      WHERE id = $11 AND clinic_id = $12
       RETURNING id, clinic_id, client_id, name, species, breed, sex, birth_date, color, microchip, notes, metadata, updated_at`,
      [Number.isInteger(clientId) ? clientId : existing.client_id, name, species, breed, sexValue, birthDate, color, microchip, notes, JSON.stringify(metadata), petId, clinicId]
    );
    const ownerDetails = await db.query(
      `SELECT name AS owner, phone AS owner_phone, email AS owner_email
       FROM clients WHERE id = $1 AND clinic_id = $2`,
      [result.rows[0].client_id, clinicId]
    );
    const pet = withPetAge({
      ...result.rows[0],
      ...ownerDetails.rows[0],
      weight: result.rows[0].metadata?.weight || null,
      allergies: result.rows[0].metadata?.allergies || 'Not recorded',
    });
    await db.query(
      `INSERT INTO audit_trail (user_id, action, table_name, record_id, old_data, new_data, ip_address)
      VALUES ($1, $2, 'pets', $3, $4, $5, $6)`,
      [req.user && req.user.id ? req.user.id : null, isTransfer ? 'transfer' : 'update', petId, JSON.stringify(existing), JSON.stringify(pet), req.ip || req.connection.remoteAddress]
    );
    res.json(pet);
  } catch (e) {
    next(e);
  }
};

exports.archivePet = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(petId)) return res.status(400).json({ error: 'Invalid pet ID.' });
    const current = await db.query('SELECT * FROM pets WHERE id = $1 AND clinic_id = $2', [petId, clinicId]);
    if (!current.rows.length) return res.status(404).json({ error: 'Pet not found.' });
    const archived = req.body.archived === true;
    const metadata = { ...(current.rows[0].metadata || {}), archived };
    const result = await db.query(
      `UPDATE pets SET metadata = $1, updated_at = now()
       WHERE id = $2 AND clinic_id = $3
       RETURNING id, clinic_id, client_id, name, species, breed, notes, metadata, updated_at`,
      [JSON.stringify(metadata), petId, clinicId]
    );
    const pet = { ...result.rows[0], archived };
    await logAudit({
      user_id: req.user && req.user.id ? req.user.id : null,
      role: req.user && req.user.role,
      action: archived ? 'archive' : 'restore',
      table_name: 'pets',
      record_id: petId,
      old_data: current.rows[0],
      new_data: pet,
      reason: String(req.body.reason || '').trim() || 'Pet record status updated.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    res.json(pet);
  } catch (e) {
    next(e);
  }
};

const archiveClinicRecord = async (req, res, next, tableName, recordLabel) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const recordId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(recordId)) return res.status(400).json({ error: `Invalid ${recordLabel} ID.` });
    const archived = req.body.archived === true;
    const reason = String(req.body.reason || '').trim();

    const current = await db.query(
      `SELECT * FROM ${tableName} WHERE id = $1 AND clinic_id = $2`,
      [recordId, clinicId]
    );
    if (!current.rows.length) return res.status(404).json({ error: `${recordLabel} not found.` });

    const result = await db.query(
      `UPDATE ${tableName}
       SET archived = $1
       WHERE id = $2 AND clinic_id = $3
       RETURNING *`,
      [archived, recordId, clinicId]
    );
    const record = { ...result.rows[0], archived };

    await logAudit({
      user_id: req.user && req.user.id ? req.user.id : null,
      role: req.user && req.user.role,
      action: archived ? 'archive' : 'restore',
      table_name: tableName,
      record_id: recordId,
      old_data: current.rows[0],
      new_data: record,
      reason: reason || 'Record restored.',
      ip_address: req.ip || req.connection.remoteAddress,
    });

    res.json(record);
  } catch (e) {
    next(e);
  }
};

exports.archiveAppointment = (req, res, next) => archiveClinicRecord(req, res, next, 'appointments', 'appointment');
exports.archiveVaccination = (req, res, next) => archiveClinicRecord(req, res, next, 'vaccinations', 'vaccination');
exports.archiveTreatment = (req, res, next) => archiveClinicRecord(req, res, next, 'prescriptions', 'treatment');

exports.finalizeTreatment = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const treatmentId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(treatmentId)) return res.status(400).json({ error: 'Invalid treatment ID.' });
    if (!['doctor', 'clinic_owner', 'super_admin'].includes(String(req.user.role || '').toLowerCase())) {
      return res.status(403).json({ error: 'Only an authorized clinical user can finalize treatment records.' });
    }

    const currentResult = await db.query(
      `SELECT pr.*, p.name AS pet, c.name AS owner, u.name AS issued_by
       FROM prescriptions pr
       LEFT JOIN pets p ON p.id = pr.pet_id
       LEFT JOIN clients c ON c.id = p.client_id
       LEFT JOIN users u ON u.id = pr.issued_by
       WHERE pr.id=$1 AND pr.clinic_id=$2`,
      [treatmentId, clinicId]
    );
    if (!currentResult.rows.length) return res.status(404).json({ error: 'Treatment not found.' });
    const current = currentResult.rows[0];
    if (current.status === 'finalized') return res.json(current);
    if (current.archived) return res.status(409).json({ error: 'Archived treatment records cannot be finalized.' });

    const activeDuplicate = await db.query(
      `SELECT id, medication, dosage, status
       FROM prescriptions
       WHERE clinic_id=$1 AND pet_id=$2 AND id<>$3
         AND LOWER(COALESCE(medication, ''))=LOWER(COALESCE($4, ''))
         AND status IN ('active', 'finalized') AND archived=false`,
      [clinicId, current.pet_id, treatmentId, current.medication]
    );
    if (activeDuplicate.rows.length && !String(req.body.override_reason || '').trim()) {
      return res.status(409).json({
        error: 'Potential duplicate active medication detected.',
        code: 'POTENTIAL_DUPLICATE_MEDICATION',
        potential_duplicates: activeDuplicate.rows,
        requires_override_reason: true,
      });
    }
    const overrideReason = String(req.body.override_reason || '').trim();
    if (activeDuplicate.rows.length && overrideReason.length < 15) {
      return res.status(422).json({ error: 'A clinical reason of at least 15 characters is required for this medication override.' });
    }

    const result = await db.query(
      `UPDATE prescriptions SET status='finalized', metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb
       WHERE id=$2 AND clinic_id=$3
       RETURNING *`,
      [JSON.stringify({ finalized_by: req.user.id, finalized_at: new Date().toISOString(), override_reason: overrideReason || null }), treatmentId, clinicId]
    );
    const saved = { ...result.rows[0], pet: current.pet, owner: current.owner, issued_by: current.issued_by };
    await logAudit({
      user_id: req.user.id,
      role: req.user.role,
      action: 'finalize',
      table_name: 'prescriptions',
      record_id: treatmentId,
      old_data: current,
      new_data: saved,
      reason: overrideReason || 'Treatment record finalized.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.json(saved);
  } catch (e) {
    return next(e);
  }
};

exports.createAppointment = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number.parseInt(req.body.pet_id, 10);
    const clientId = Number.parseInt(req.body.client_id, 10);
    const reason = String(req.body.reason || req.body.type || '').trim();
    const notes = req.body.notes && typeof req.body.notes === 'object' && !Array.isArray(req.body.notes)
      ? req.body.notes
      : String(req.body.notes || '').trim();
    const reasonForVisit = String(req.body.reason_for_visit || notes.reason_for_visit || '').trim();
    const workflowType = String(req.body.workflow_type || '').trim() || null;
    const workflowReason = String(req.body.workflow_reason || reasonForVisit || '').trim() || null;
    const parentAppointmentId = req.body.parent_appointment_id == null || req.body.parent_appointment_id === ''
      ? null : Number.parseInt(req.body.parent_appointment_id, 10);
    const relatedTreatmentPlanValue = notes && typeof notes === 'object' && !Array.isArray(notes)
      ? notes.related_treatment_plan_id : null;
    const relatedTreatmentPlanId = relatedTreatmentPlanValue == null || relatedTreatmentPlanValue === ''
      ? null : Number.parseInt(relatedTreatmentPlanValue, 10);
    const startDate = new Date(req.body.start_time);
    const requestedDuration = req.body.duration_minutes == null || req.body.duration_minutes === ''
      ? 30
      : Number.parseInt(req.body.duration_minutes, 10);
    if (!Number.isInteger(requestedDuration) || requestedDuration < 5 || requestedDuration > 1440) {
      return res.status(422).json({ error: 'Appointment duration must be between 5 minutes and 24 hours.' });
    }
    let practitionerId = req.user?.id || null;
    if (Object.prototype.hasOwnProperty.call(req.body, 'practitioner_id')) {
      if (req.body.practitioner_id === '' || req.body.practitioner_id == null) practitionerId = null;
      else {
        practitionerId = Number.parseInt(req.body.practitioner_id, 10);
        if (!Number.isInteger(practitionerId) || practitionerId < 1) {
          return res.status(422).json({ error: 'Select a valid veterinarian.' });
        }
        const veterinarian = await db.query(
          `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
           WHERE u.id = $1 AND u.clinic_id = $2 AND u.is_active = true
             AND lower(replace(replace(r.name, ' ', '_'), '-', '_')) IN ('doctor', 'veterinarian', 'assistant_doctor')`,
          [practitionerId, clinicId]
        );
        if (!veterinarian.rows.length) return res.status(422).json({ error: 'The selected veterinarian is not active clinical staff at this clinic.' });
      }
    }
    if (!Number.isInteger(petId) || !Number.isInteger(clientId)) {
      return res.status(422).json({ error: 'Select a registered pet and owner.' });
    }
    if (!reason) return res.status(422).json({ error: 'Choose an appointment type.' });
    if (req.body.parent_appointment_id != null && req.body.parent_appointment_id !== ''
      && (!Number.isInteger(parentAppointmentId) || parentAppointmentId < 1)) {
      return res.status(422).json({ error: 'Choose a valid original appointment for this follow-up.' });
    }
    if (relatedTreatmentPlanValue != null && relatedTreatmentPlanValue !== ''
      && (!Number.isInteger(relatedTreatmentPlanId) || relatedTreatmentPlanId < 1)) {
      return res.status(422).json({ error: 'Choose a valid related treatment plan.' });
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'reason_for_visit') && !reasonForVisit) {
      return res.status(422).json({ error: 'Enter a reason for the visit.' });
    }
    const dateInClinicTimezone = date => new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(date);
    if (!req.body.start_time || Number.isNaN(startDate.getTime())
      || dateInClinicTimezone(startDate) < dateInClinicTimezone(new Date())) {
      return res.status(422).json({ error: 'Choose today or a future appointment date.' });
    }

    const petResult = await db.query(
      `SELECT p.id, p.client_id FROM pets p
       WHERE p.id = $1 AND p.clinic_id = $2 AND COALESCE((p.metadata->>'archived')::boolean, false) = false`,
      [petId, clinicId]
    );
    if (!petResult.rows.length) return res.status(422).json({ error: 'Selected pet is not active at this clinic.' });
    if (Number(petResult.rows[0].client_id) !== clientId) {
      return res.status(422).json({ error: 'Selected owner does not match the pet’s registered owner.' });
    }
    if(notes?.service_catalog_item_id){const checked=await require('../utils/productValidation').service(db,{pet_id:petId,notes,workflow_type:workflowType},clinicId);if(checked.error)return res.status(422).json({error:checked.error});}
    if (parentAppointmentId) {
      const parent = await db.query(
        `SELECT id FROM appointments WHERE id=$1 AND clinic_id=$2 AND pet_id=$3 AND COALESCE(archived,false)=false`,
        [parentAppointmentId, clinicId, petId]
      );
      if (!parent.rows.length) return res.status(422).json({ error: 'The original appointment must belong to the selected patient and clinic.' });
    }
    if (relatedTreatmentPlanId) {
      const relatedPlan = await db.query(
        `SELECT id FROM treatment_plans WHERE id=$1 AND clinic_id=$2 AND pet_id=$3`,
        [relatedTreatmentPlanId, clinicId, petId]
      );
      if (!relatedPlan.rows.length) return res.status(422).json({ error: 'The related treatment plan must belong to the selected patient and clinic.' });
    }

    const endDate = new Date(startDate.getTime() + requestedDuration * 60 * 1000);
    const inserted = await db.query(
      `INSERT INTO appointments
         (clinic_id, pet_id, client_id, practitioner_id, status, start_time, end_time, reason, notes,
          workflow_type, workflow_reason, parent_appointment_id)
       VALUES ($1, $2, $3, $4, 'scheduled', $5, $6, $7, $8::jsonb, $9, $10, $11)
       RETURNING id`,
      [clinicId, petId, clientId, practitionerId, startDate.toISOString(), endDate.toISOString(), reason,
        JSON.stringify(notes), workflowType, workflowReason, parentAppointmentId]
    );
    const result = await db.query(
      `SELECT a.id, a.pet_id, a.client_id, a.practitioner_id, a.status, a.start_time, a.end_time,
              a.reason, a.notes, a.parent_appointment_id, a.workflow_type, a.workflow_reason,
              a.archived, a.created_at, a.updated_at,
              p.name AS pet, c.name AS owner, u.name AS practitioner
       FROM appointments a
       LEFT JOIN pets p ON p.id = a.pet_id
       LEFT JOIN clients c ON c.id = a.client_id
       LEFT JOIN users u ON u.id = a.practitioner_id
       WHERE a.id = $1 AND a.clinic_id = $2`,
      [inserted.rows[0].id, clinicId]
    );
    const appointment = {
      ...result.rows[0],
      notes: result.rows[0].notes || '',
      type: reason,
      archived: false,
    };
    await logAudit({
      user_id: req.user?.id || null,
      role: req.user?.role,
      action: 'create',
      table_name: 'appointments',
      record_id: appointment.id,
      new_data: appointment,
      reason: 'Appointment scheduled.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.status(201).json(appointment);
  } catch (e) {
    next(e);
  }
};

exports.updateScheduledVaccinationAppointment = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const appointmentId = Number.parseInt(req.params.id, 10);
    const vaccineName = String(req.body?.vaccine_name || '').trim();
    const manufacturer = String(req.body?.manufacturer || '').trim();
    const lotNumber = String(req.body?.batch_number || '').trim();
    const expiryDate = req.body?.expiry_date || '';
    const dose = String(req.body?.dose || '').trim();
    const nextDue = req.body?.next_due || '';
    if (!Number.isInteger(appointmentId) || appointmentId < 1 || !vaccineName) {
      return res.status(422).json({ error: 'A valid appointment and vaccine name are required.' });
    }
    if (!isValidClinicalDate(expiryDate) || !isValidClinicalDate(nextDue)) {
      return res.status(422).json({ error: 'Expiry and next due dates must be valid dates.' });
    }
    const currentResult = await db.query(
      `SELECT id, pet_id, reason, notes, status, archived FROM appointments
       WHERE id=$1 AND clinic_id=$2`,
      [appointmentId, clinicId]
    );
    const current = currentResult.rows[0];
    if (!current || current.archived) return res.status(404).json({ error: 'Scheduled vaccination appointment not found.' });
    const appointmentNotes = current.notes && typeof current.notes === 'object' ? current.notes : {};
    if (String(appointmentNotes.service_category || '').toLowerCase() !== 'vaccination') {
      return res.status(409).json({ error: 'This appointment is not a scheduled vaccination.' });
    }
    if (['completed', 'complete', 'cancelled', 'canceled'].includes(String(current.status || '').toLowerCase())) {
      return res.status(409).json({ error: 'Only scheduled vaccinations can be edited here.' });
    }
    const nextNotes = {
      ...appointmentNotes,
      vaccination_type: vaccineName,
      service_name: vaccineName,
      vaccination_details: {
        ...(appointmentNotes.vaccination_details || {}),
        manufacturer: manufacturer || '',
        lot_number: lotNumber || '',
        expiry_date: expiryDate || '',
        dose: dose || '',
        next_due: nextDue || '',
      },
    };
    const reason = `Vaccination — ${vaccineName}`;
    const updated = await db.query(
      `UPDATE appointments SET reason=$1, notes=$2::jsonb, updated_at=now()
       WHERE id=$3 AND clinic_id=$4
       RETURNING id, pet_id, reason, notes, start_time, status`,
      [reason, JSON.stringify(nextNotes), appointmentId, clinicId]
    );
    await logAudit({
      user_id: req.user?.id || null,
      role: req.user?.role || null,
      action: 'update',
      table_name: 'appointments',
      record_id: appointmentId,
      old_data: current,
      new_data: updated.rows[0],
      reason: 'Scheduled vaccination details updated.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.json(updated.rows[0]);
  } catch (e) {
    return next(e);
  }
};

exports.listAppointments = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = req.query.pet_id == null ? null : Number(req.query.pet_id);
    if (petId !== null && (!Number.isInteger(petId) || petId < 1 || petId > 2147483647)) {
      return res.status(400).json({ error: 'A valid pet_id is required.' });
    }

    // Schedule views pass a bounded range; other clinic screens can continue
    // requesting the full list by omitting these optional parameters.
    let from, to;
    try { ({ from, to } = require('../utils/dateFilters').dateFilters(req.query)); }
    catch (error) { return res.status(400).json({ error: error.message }); }

    const result = await db.query(
      `SELECT a.id,
              a.pet_id,
              a.practitioner_id,
              COALESCE(NULLIF(a.notes->>'service_category',''), NULLIF(a.notes->>'appointment_type',''), a.reason) AS appointment_type,
              CASE
                WHEN LOWER(COALESCE(q.status, '')) = 'waiting' THEN 'checked_in'
                WHEN LOWER(COALESCE(q.status, '')) IN ('in-consultation', 'in_consultation') THEN 'in_consultation'
                WHEN a.workflow_type = 'pending_confirmation' AND a.status::text = 'scheduled' THEN 'pending'
                WHEN LOWER(COALESCE(a.status::text, '')) = 'scheduled' AND a.start_time < now() THEN 'due'
                ELSE a.status::text
              END AS status,
              a.start_time,
              a.end_time,
              a.reason,
              a.notes,
              a.parent_appointment_id,
              a.workflow_type,
              a.workflow_reason,
              a.original_start_time,
              COALESCE(a.archived, false) AS archived,
              co.status AS consultation_status,
              co.completed_at AS consultation_completed_at,
              p.name AS pet,
              COALESCE(p.metadata->>'allergies', 'Not recorded') AS known_allergies,
              c.name AS owner,
              u.name AS practitioner,
              related.id AS related_appointment_id,
              related.start_time AS related_start_time,
              related.end_time AS related_end_time,
              related.status AS related_status,
              a.created_at,
              a.updated_at
       FROM appointments a
       LEFT JOIN pets p ON a.pet_id = p.id
       LEFT JOIN clients c ON a.client_id = c.id
       LEFT JOIN users u ON a.practitioner_id = u.id
       LEFT JOIN consultations co ON co.appointment_id = a.id AND co.clinic_id = a.clinic_id
       LEFT JOIN patient_queue q ON q.appointment_id = a.id
       LEFT JOIN LATERAL (
         SELECT child.id, child.start_time, child.end_time, child.status
         FROM appointments child
         WHERE child.parent_appointment_id = a.id AND child.clinic_id = a.clinic_id
         ORDER BY child.created_at DESC, child.id DESC
         LIMIT 1
       ) related ON true
       WHERE a.clinic_id = $1
         AND ($2::timestamptz IS NULL OR a.start_time >= $2::timestamptz)
         AND ($3::timestamptz IS NULL OR a.start_time <= $3::timestamptz)
         AND ($4::integer IS NULL OR a.pet_id = $4)
       ORDER BY a.start_time DESC`,
      [clinicId, from, to, petId]
    );

    res.json(result.rows.map((row) => ({
      ...row,
      notes: row.notes ? (typeof row.notes === 'string' ? row.notes : JSON.stringify(row.notes)) : '',
    })));
  } catch (e) {
    next(e);
  }
};

exports.listVisits = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const result = await db.query(
      `SELECT a.id AS appointment_id, a.pet_id, a.start_time AS visit_date, a.reason,
              a.status AS appointment_status, a.archived,
              p.name AS pet, p.species, c.name AS owner,
              COALESCE(co.doctor_id, a.practitioner_id) AS veterinarian_id,
              COALESCE(doctor.name, assigned.name) AS veterinarian,
              co.id AS consultation_id, co.status AS consultation_status,
              co.notes AS consultation_notes, co.started_at, co.completed_at
       FROM appointments a
       JOIN pets p ON p.id=a.pet_id AND p.clinic_id=a.clinic_id
       LEFT JOIN clients c ON c.id=p.client_id
       LEFT JOIN consultations co ON co.appointment_id=a.id AND co.clinic_id=a.clinic_id
       LEFT JOIN users doctor ON doctor.id=co.doctor_id
       LEFT JOIN users assigned ON assigned.id=a.practitioner_id
       WHERE a.clinic_id=$1 AND (
         co.id IS NOT NULL OR LOWER(COALESCE(a.reason,'')) LIKE '%check%up%'
         OR LOWER(COALESCE(a.status::text,''))='completed'
       )
       ORDER BY a.start_time DESC, a.id DESC`,
      [clinicId]
    );
    return res.json(result.rows);
  } catch (error) { return next(error); }
};

exports.listDashboardAlerts = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const result = await db.query(
      `SELECT * FROM (
         SELECT 'treatment-' || tp.id AS id, tp.pet_id, p.name AS pet, p.species,
                'Treatment follow-up' AS tag,
                COALESCE(tp.title, tp.diagnosis, 'Active treatment plan') AS detail,
                tp.updated_at AS created_at, 'high' AS severity, 'treatment' AS source
         FROM treatment_plans tp JOIN pets p ON p.id=tp.pet_id AND p.clinic_id=tp.clinic_id
         WHERE tp.clinic_id=$1 AND COALESCE(tp.archived,false)=false
           AND LOWER(COALESCE(tp.status,'')) NOT IN ('completed','cancelled','archived')
           AND tp.follow_up IS NOT NULL AND tp.follow_up <= CURRENT_DATE + INTERVAL '7 days'
         UNION ALL
         SELECT 'lab-' || lr.id AS id, lr.pet_id, p.name AS pet, p.species,
                'Lab Result Pending' AS tag,
                COALESCE(lr.test_name, 'Laboratory result') || ' awaiting review' AS detail,
                COALESCE(lr.collected_at, now()) AS created_at,
                CASE WHEN COALESCE((lr.metadata->>'urgent')::boolean,false) THEN 'high' ELSE 'medium' END AS severity,
                'laboratory' AS source
         FROM lab_results lr JOIN pets p ON p.id=lr.pet_id AND p.clinic_id=lr.clinic_id
         WHERE lr.clinic_id=$1 AND COALESCE((lr.metadata->>'archived')::boolean,false)=false
           AND LOWER(COALESCE(lr.metadata->>'status','ordered')) IN ('ordered','in-progress','pending','pending-review')
         UNION ALL
         SELECT 'appointment-' || a.id AS id, a.pet_id, p.name AS pet, p.species,
                'Appointment Due' AS tag, COALESCE(a.reason, 'Scheduled appointment needs attention') AS detail,
                a.start_time AS created_at, 'medium' AS severity, 'appointment' AS source
         FROM appointments a JOIN pets p ON p.id=a.pet_id AND p.clinic_id=a.clinic_id
         WHERE a.clinic_id=$1 AND COALESCE(a.archived,false)=false AND a.start_time < now()
           AND LOWER(COALESCE(a.status::text,'')) IN ('scheduled','pending')
       ) alerts ORDER BY created_at DESC LIMIT 20`,
      [clinicId]
    );
    return res.json(result.rows);
  } catch (error) { return next(error); }
};

exports.getDiseaseIntelligenceSummary = require('./diseaseIntelligenceController').summary;

exports.getClinicDashboardSummary = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;

    const [appointments, alerts, vaccinations, labResults] = await Promise.all([
      db.query(
        `SELECT a.id, a.pet_id, a.status::text AS status, a.start_time, a.end_time,
                a.reason, COALESCE(a.archived, false) AS archived,
                p.name AS pet, p.species, c.name AS owner, u.name AS practitioner,
                profile_photo.id AS pet_photo_attachment_id
         FROM appointments a
         LEFT JOIN pets p ON p.id = a.pet_id AND p.clinic_id = a.clinic_id
         LEFT JOIN clients c ON c.id = a.client_id
         LEFT JOIN users u ON u.id = a.practitioner_id
         LEFT JOIN LATERAL (
           SELECT profile.id FROM attachments profile
           WHERE profile.clinic_id = a.clinic_id AND profile.owner_table = 'pets'
             AND profile.owner_id = p.id
             AND (profile.metadata->>'source' = 'pet_profile_photo' OR profile.content_type LIKE 'image/%')
           ORDER BY profile.uploaded_at DESC, profile.id DESC LIMIT 1
         ) profile_photo ON true
         WHERE a.clinic_id = $1 AND a.start_time >= now()
           AND a.start_time < now() + INTERVAL '30 days'
           AND COALESCE(a.archived, false) = false
           AND LOWER(COALESCE(a.status::text, '')) NOT IN ('completed', 'cancelled', 'canceled', 'no_show', 'no-show')
         ORDER BY a.start_time ASC LIMIT 4`,
        [clinicId]
      ),
      db.query(
        `SELECT alerts.*, profile_photo.id AS pet_photo_attachment_id
         FROM (
           SELECT 'treatment-' || tp.id AS id, tp.pet_id, p.name AS pet, p.species,
                  'Treatment follow-up' AS tag,
                  COALESCE(tp.title, tp.diagnosis, 'Active treatment plan') AS detail,
                  tp.updated_at AS created_at, 'high' AS severity
           FROM treatment_plans tp JOIN pets p ON p.id=tp.pet_id AND p.clinic_id=tp.clinic_id
           WHERE tp.clinic_id=$1 AND COALESCE(tp.archived,false)=false
             AND LOWER(COALESCE(tp.status,'')) NOT IN ('completed','cancelled','archived')
             AND tp.follow_up IS NOT NULL AND tp.follow_up <= CURRENT_DATE + INTERVAL '7 days'
           UNION ALL
           SELECT 'lab-' || lr.id AS id, lr.pet_id, p.name AS pet, p.species,
                  'Lab Result Pending' AS tag,
                  COALESCE(lr.test_name, 'Laboratory result') || ' awaiting review' AS detail,
                  COALESCE(lr.collected_at, now()) AS created_at,
                  CASE WHEN COALESCE((lr.metadata->>'urgent')::boolean,false) THEN 'high' ELSE 'medium' END AS severity
           FROM lab_results lr JOIN pets p ON p.id=lr.pet_id AND p.clinic_id=lr.clinic_id
           WHERE lr.clinic_id=$1 AND COALESCE((lr.metadata->>'archived')::boolean,false)=false
             AND LOWER(COALESCE(lr.metadata->>'status','ordered')) IN ('ordered','in-progress','pending','pending-review')
           UNION ALL
           SELECT 'appointment-' || a.id AS id, a.pet_id, p.name AS pet, p.species,
                  'Appointment Due' AS tag, COALESCE(a.reason, 'Scheduled appointment needs attention') AS detail,
                  a.start_time AS created_at, 'medium' AS severity
           FROM appointments a JOIN pets p ON p.id=a.pet_id AND p.clinic_id=a.clinic_id
           WHERE a.clinic_id=$1 AND COALESCE(a.archived,false)=false AND a.start_time < now()
             AND LOWER(COALESCE(a.status::text,'')) IN ('scheduled','pending')
         ) alerts
         LEFT JOIN LATERAL (
           SELECT profile.id FROM attachments profile
           WHERE profile.clinic_id=$1 AND profile.owner_table='pets'
             AND profile.owner_id=alerts.pet_id
             AND (profile.metadata->>'source'='pet_profile_photo' OR profile.content_type LIKE 'image/%')
           ORDER BY profile.uploaded_at DESC, profile.id DESC LIMIT 1
         ) profile_photo ON true
         ORDER BY alerts.created_at DESC LIMIT 20`,
        [clinicId]
      ),
      db.query(
        `SELECT COUNT(*)::int AS count FROM vaccinations
         WHERE clinic_id=$1 AND COALESCE(archived,false)=false AND next_due <= CURRENT_DATE`,
        [clinicId]
      ),
      db.query(
        `SELECT COUNT(*)::int AS count FROM lab_results
         WHERE clinic_id=$1 AND COALESCE((metadata->>'archived')::boolean,false)=false
           AND LOWER(COALESCE(metadata->>'status','ordered')) IN ('ordered','in-progress','pending','pending-review')`,
        [clinicId]
      ),
    ]);

    return res.json({
      appointments: appointments.rows,
      alerts: alerts.rows,
      pendingVaccinations: vaccinations.rows[0]?.count || 0,
      pendingLabResults: labResults.rows[0]?.count || 0,
    });
  } catch (error) { return next(error); }
};

exports.createRelatedAppointment = async (req, res, next) => {
  const actorRole = String(req.user?.role || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (!['receptionist', 'doctor', 'assistant_doctor', 'veterinarian', 'owner', 'clinic_owner', 'super_admin'].includes(actorRole)) {
    return res.status(403).json({ error: 'Clinic staff access is required.' });
  }
  const client = await db.pool.connect();
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const parentId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(parentId) || parentId < 1) return res.status(400).json({ error: 'Invalid appointment ID.' });

    const { action, start_time: startTime, reason, visit_type: visitType } = req.body || {};
    if (!['follow_up', 'reschedule', 'rebook'].includes(action)) {
      return res.status(400).json({ error: 'Choose a valid follow-up, reschedule, or rebook action.' });
    }
    const startDate = new Date(startTime);
    if (!startTime || Number.isNaN(startDate.getTime()) || startDate.getTime() <= Date.now()) {
      return res.status(422).json({ error: 'Choose a future date and time for the new appointment.' });
    }
    if (action !== 'reschedule' && (typeof reason !== 'string' || !reason.trim())) {
      return res.status(422).json({ error: 'Enter a reason for the appointment.' });
    }
    if (typeof visitType !== 'string' || !visitType.trim()) {
      return res.status(422).json({ error: 'Choose an appointment type.' });
    }

    await client.query('BEGIN');
    const parentResult = await client.query(
      `SELECT id, clinic_id, pet_id, client_id, practitioner_id, status, start_time, end_time, reason, notes, workflow_type
       FROM appointments WHERE id=$1 AND clinic_id=$2 FOR UPDATE`,
      [parentId, clinicId]
    );
    const parent = parentResult.rows[0];
    if (!parent) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Appointment not found in this clinic.' });
    }
    const parentStatus = String(parent.status || '').toLowerCase();
    if (actorRole === 'receptionist' && String(parent.workflow_type || '').includes('request')) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'The assigned doctor must review this request first.' });
    }
    const workflowReason = typeof reason === 'string' && reason.trim()
      ? reason.trim()
      : 'Rescheduled by clinic staff.';
    if (action === 'follow_up' && parentStatus !== 'completed') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Follow-up appointments can only be scheduled from a completed appointment.' });
    }
    if (action === 'reschedule' && !['scheduled', 'confirmed', 'pending', 'checked_in', 'no_show', 'rescheduled'].includes(parentStatus)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This appointment cannot be rescheduled from its current status.' });
    }
    if (action === 'rebook' && !['cancelled', 'canceled', 'no_show'].includes(parentStatus)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Only a cancelled or missed appointment can be rebooked.' });
    }

    const arrived = await client.query(`SELECT status FROM patient_queue WHERE appointment_id=$1 AND clinic_id=$2 FOR UPDATE`, [parentId, clinicId]);
    if (action === 'reschedule' && (arrived.rows.some(row => ['in_consultation', 'in-consultation'].includes(row.status))
      || ((parentStatus === 'checked_in' || arrived.rows.some(row => row.status === 'waiting'))
        && (req.body.arrival_confirmed !== true || !String(reason || '').trim())))) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Confirm the arrived patient reschedule and enter a reason. Consultation must not have started.' });
    }

    const durationMs = parent.end_time && parent.start_time
      ? new Date(parent.end_time).getTime() - new Date(parent.start_time).getTime()
      : 30 * 60 * 1000;
    const endTime = new Date(startDate.getTime() + (durationMs > 0 ? durationMs : 30 * 60 * 1000));
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [clinicId]);
    const conflicts = await client.query(`SELECT id FROM appointments WHERE clinic_id=$1
      AND practitioner_id=$2 AND id<>$3 AND status::text NOT IN ('cancelled','no_show','rescheduled','completed')
      AND start_time < $5 AND COALESCE(end_time, start_time + interval '30 minutes') > $4 LIMIT 1`,
    [clinicId, parent.practitioner_id, parentId, startDate.toISOString(), endTime.toISOString()]);
    if (conflicts.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'The assigned doctor already has an appointment at that time.' });
    }
    const savedResult = await client.query(
      `INSERT INTO appointments
         (clinic_id, pet_id, client_id, practitioner_id, status, start_time, end_time, reason, notes,
          parent_appointment_id, workflow_type, workflow_reason, original_start_time)
       VALUES ($1,$2,$3,$4,'scheduled',$5,$6,$7,$8::jsonb,$9,$10,$11,$12)
       RETURNING id, clinic_id, pet_id, client_id, practitioner_id, status, start_time, end_time, reason, notes,
                 parent_appointment_id, workflow_type, workflow_reason, original_start_time, created_at`,
      [
        clinicId, parent.pet_id, parent.client_id, parent.practitioner_id || req.user.id,
        startDate.toISOString(), endTime.toISOString(), visitType.trim(),
        JSON.stringify({}),
        parent.id, action, workflowReason, parent.start_time,
      ]
    );

    let updatedParent = parent;
    if (action === 'reschedule') {
      await client.query(`UPDATE patient_queue SET status='rescheduled', updated_at=now() WHERE appointment_id=$1 AND clinic_id=$2`, [parent.id, clinicId]);
      const parentUpdate = await client.query(
        `UPDATE appointments
         SET status='rescheduled', workflow_type='rescheduled', workflow_reason=$1, updated_at=now()
         WHERE id=$2 AND clinic_id=$3
         RETURNING id, status, start_time, end_time, reason, notes`,
        [workflowReason, parent.id, clinicId]
      );
      updatedParent = parentUpdate.rows[0];
    }

    await client.query('COMMIT');
    const saved = savedResult.rows[0];
    const appointmentResult = await db.query(
      `SELECT a.id, a.status, a.start_time, a.end_time, a.reason, a.notes,
              a.parent_appointment_id, a.workflow_type, a.workflow_reason, a.original_start_time,
              p.name AS pet, c.name AS owner, u.name AS practitioner
       FROM appointments a
       LEFT JOIN pets p ON p.id=a.pet_id
       LEFT JOIN clients c ON c.id=a.client_id
       LEFT JOIN users u ON u.id=a.practitioner_id
       WHERE a.id=$1 AND a.clinic_id=$2`,
      [saved.id, clinicId]
    );
    const appointment = appointmentResult.rows[0];
    await logAudit({
      user_id: req.user.id,
      role: req.user.role,
      action: action === 'reschedule' ? 'reschedule' : action === 'rebook' ? 'rebook' : 'schedule_follow_up',
      table_name: 'appointments',
      record_id: saved.id,
      old_data: { parent_appointment_id: parent.id, parent_status: parent.status, parent_start_time: parent.start_time },
      new_data: appointment,
      reason: workflowReason,
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.status(201).json({ appointment, parent: updatedParent });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
};

const consultationQuery = `
  SELECT co.id, co.clinic_id, co.appointment_id, co.pet_id, co.doctor_id,
         co.status, co.notes, co.owner_visible, co.started_at, co.completed_at,
         co.completed_by, co.created_at, co.updated_at,
         p.name AS pet, c.name AS owner, u.name AS doctor
  FROM consultations co
  LEFT JOIN pets p ON p.id = co.pet_id
  LEFT JOIN clients c ON c.id = p.client_id
  LEFT JOIN users u ON u.id = co.doctor_id
`;

async function getAppointmentForClinic(appointmentId, clinicId) {
  const result = await db.query(
    `SELECT a.id, a.clinic_id, a.pet_id, a.practitioner_id, a.status,
            q.status AS queue_status
     FROM appointments a
     LEFT JOIN patient_queue q ON q.appointment_id = a.id
     WHERE a.id = $1 AND a.clinic_id = $2`,
    [appointmentId, clinicId]
  );
  return result.rows[0] || null;
}

exports.startConsultation = async (req, res, next) => {
  if (!['doctor', 'assistant_doctor', 'veterinarian'].includes(String(req.user?.role || '').toLowerCase().replace(/[\s-]+/g, '_'))) {
    return res.status(403).json({ error: 'Only veterinarians can start consultations.' });
  }
  const client = await db.pool.connect();
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const appointmentId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(appointmentId)) return res.status(400).json({ error: 'Invalid appointment ID.' });
    const appointment = await getAppointmentForClinic(appointmentId, clinicId);
    if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
    if (appointment.status === 'cancelled') {
      return res.status(409).json({ error: 'This appointment cannot start a consultation from its current status.' });
    }
    if (appointment.practitioner_id && Number(appointment.practitioner_id) !== Number(req.user.id)) {
      return res.status(403).json({ error: 'This appointment is assigned to another doctor.' });
    }
    if (appointment.status === 'completed') {
      const completedConsultation = await db.query(
        `${consultationQuery} WHERE co.appointment_id=$1 AND co.clinic_id=$2`,
        [appointmentId, clinicId]
      );
      if (!completedConsultation.rows.length) {
        return res.status(409).json({ error: 'This completed appointment has no consultation available for billing.' });
      }
    return res.json(completedConsultation.rows[0]);
    }

    await client.query('BEGIN');
    const consultation = await client.query(
      `INSERT INTO consultations (clinic_id, appointment_id, pet_id, doctor_id, status)
       VALUES ($1,$2,$3,$4,'in_progress')
       ON CONFLICT (appointment_id) DO UPDATE
       SET status='in_progress', doctor_id=EXCLUDED.doctor_id, updated_at=now()
       RETURNING id`,
      [clinicId, appointmentId, appointment.pet_id, req.user.id]
    );
    await client.query(
      `UPDATE appointments SET status='in_consultation', practitioner_id=COALESCE(practitioner_id,$1), updated_at=now()
       WHERE id=$2 AND clinic_id=$3`,
      [req.user.id, appointmentId, clinicId]
    );
    await client.query(
      `UPDATE patient_queue SET status='in_consultation', updated_at=now()
       WHERE appointment_id=$1 AND clinic_id=$2`,
      [appointmentId, clinicId]
    );
    await client.query('COMMIT');
    const saved = await db.query(`${consultationQuery} WHERE co.id = $1 AND co.clinic_id = $2`, [consultation.rows[0].id, clinicId]);
    await logAudit({
      user_id: req.user.id, role: req.user.role, action: 'start_consultation',
      table_name: 'consultations', record_id: consultation.rows[0].id,
      old_data: { appointment_status: appointment.status, queue_status: appointment.queue_status },
      new_data: saved.rows[0], reason: 'Consultation started.', ip_address: req.ip || req.connection.remoteAddress,
    });
    publishClinicEvent(clinicId, 'consultation');
    return res.status(201).json(saved.rows[0]);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally {
    client.release();
  }
};

exports.getConsultation = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const appointmentId = Number.parseInt(req.params.id, 10);
    const result = await db.query(`${consultationQuery} WHERE co.appointment_id = $1 AND co.clinic_id = $2`, [appointmentId, clinicId]);
    if (!result.rows.length) return res.status(404).json({ error: 'Consultation not found.' });
    return res.json(result.rows[0]);
  } catch (e) {
    return next(e);
  }
};

exports.saveConsultation = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const appointmentId = Number.parseInt(req.params.id, 10);
    const appointment = await getAppointmentForClinic(appointmentId, clinicId);
    if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
    const notes = req.body && typeof req.body.notes === 'object' && req.body.notes !== null ? req.body.notes : {};
    const ownerVisible = req.body.owner_visible === true;
    const current = await db.query(`${consultationQuery} WHERE co.appointment_id = $1 AND co.clinic_id = $2`, [appointmentId, clinicId]);
    if (!current.rows.length) return res.status(409).json({ error: 'Start the consultation before saving notes.' });
    const result = await db.query(
      `UPDATE consultations SET notes=$1, owner_visible=$2, updated_at=now()
       WHERE appointment_id=$3 AND clinic_id=$4 RETURNING id`,
      [JSON.stringify(notes), ownerVisible, appointmentId, clinicId]
    );
    const saved = await db.query(`${consultationQuery} WHERE co.id = $1 AND co.clinic_id = $2`, [result.rows[0].id, clinicId]);
    await logAudit({
      user_id: req.user.id, role: req.user.role, action: 'update',
      table_name: 'consultations', record_id: result.rows[0].id,
      old_data: current.rows[0], new_data: saved.rows[0], reason: 'Consultation notes saved.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.json(saved.rows[0]);
  } catch (e) {
    return next(e);
  }
};

exports.completeConsultation = async (req, res, next) => {
  if (!['doctor','assistant_doctor','veterinarian'].includes(String(req.user?.role || '').toLowerCase().replace(/[\s-]+/g,'_'))) {
    return res.status(403).json({ error: 'Only veterinarians can complete consultations.' });
  }
  const client = await db.pool.connect();
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const appointmentId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(appointmentId) || appointmentId < 1) return res.status(400).json({ error: 'Invalid appointment ID.' });
    await client.query('BEGIN');
    const appointmentResult = await client.query(
      `SELECT id, clinic_id, pet_id, client_id, practitioner_id, reason, status, notes AS appointment_notes
       FROM appointments WHERE id=$1 AND clinic_id=$2 FOR UPDATE`,
      [appointmentId, clinicId]
    );
    const current = appointmentResult.rows[0];
    if (!current) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (current.practitioner_id && Number(current.practitioner_id) !== Number(req.user.id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'This appointment is assigned to another veterinarian.' });
    }
    if (/vaccin|rabies/i.test(current.reason || '')) {
      const vaccines = await client.query(`SELECT status, verified FROM vaccinations WHERE appointment_id=$1 AND clinic_id=$2 AND COALESCE(archived,false)=false FOR SHARE`, [appointmentId,clinicId]);
      if (!vaccines.rows.length || vaccines.rows.some(v => v.status === 'scheduled' || !v.verified)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Administer and verify the visit vaccinations before completing consultation.' });
      }
    }
    const consultationResult = await client.query(
      `SELECT id, status, notes FROM consultations
       WHERE appointment_id=$1 AND clinic_id=$2 FOR UPDATE`,
      [appointmentId, clinicId]
    );
    if (!consultationResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Start the consultation before completing it.' });
    }
    const consultation = consultationResult.rows[0];
    const existingLinkedInvoice = await client.query(
      'SELECT id, total, status FROM invoices WHERE consultation_id=$1 LIMIT 1 FOR UPDATE',
      [consultation.id]
    );
    const notes = consultation.notes && typeof consultation.notes === 'object' ? consultation.notes : {};
    const requestedItems = Array.isArray(notes.billingItems) ? notes.billingItems : [];
    if (consultation.status === 'completed' && (existingLinkedInvoice.rows.length || !requestedItems.length)) {
      await client.query('COMMIT');
      const saved = await db.query(`${consultationQuery} WHERE co.id=$1 AND co.clinic_id=$2`, [consultation.id, clinicId]);
      return res.json({ consultation: saved.rows[0], invoice: existingLinkedInvoice.rows[0] || null });
    }
    const appointmentNotes = current.appointment_notes && typeof current.appointment_notes === 'object'
      ? current.appointment_notes
      : {};
    const lineItems = requestedItems.map((item, index) => ({
      catalogId: Number(item?.catalog_item_id),
      quantity: Number(item?.quantity),
      clinicalDetails: String(item?.clinical_details || '').trim().slice(0, 2000),
      index,
    }));
    if (lineItems.some(item => !Number.isInteger(item.catalogId) || item.catalogId < 1
      || !Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 10000)) {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: 'Each invoice item needs an active clinic catalog item and a positive quantity.' });
    }
    let issuedInvoice = null;
    if (lineItems.length) {
      if (!current.client_id || !current.pet_id) {
        await client.query('ROLLBACK');
        return res.status(422).json({ error: 'This appointment must be linked to an owner and patient before billing.' });
      }
      const catalogIds = [...new Set(lineItems.map(item => item.catalogId))];
      const catalogResult = await client.query(
        `SELECT id, item_type, name, unit, unit_price
         FROM clinic_billing_catalog
         WHERE clinic_id=$1 AND active=true AND unit_price IS NOT NULL AND id=ANY($2::integer[])`,
        [clinicId, catalogIds]
      );
      const catalogById = new Map(catalogResult.rows.map(item => [Number(item.id), item]));
      if (lineItems.some(item => !catalogById.has(item.catalogId))) {
        await client.query('ROLLBACK');
        return res.status(422).json({ error: 'One or more selected items are no longer active in this clinic price catalog.' });
      }
      if (lineItems.some(item => catalogById.get(item.catalogId).item_type === 'inpatient' && item.quantity !== 1)) {
        await client.query('ROLLBACK');
        return res.status(422).json({ error: 'Inpatient items are billed once per day; use a quantity of 1 for the admission day.' });
      }
      const inpatientCatalogIds = lineItems
        .filter(item => catalogById.get(item.catalogId).item_type === 'inpatient')
        .map(item => item.catalogId);
      if (new Set(inpatientCatalogIds).size !== inpatientCatalogIds.length) {
        await client.query('ROLLBACK');
        return res.status(422).json({ error: 'Add an inpatient catalog item only once per consultation; its daily charge continues until discharge.' });
      }
      const existingInvoice = await client.query(
        `SELECT id, status, tax
         FROM invoices
         WHERE appointment_id=$1 AND status IN ('draft', 'issued')
         ORDER BY created_at DESC
         LIMIT 1 FOR UPDATE`,
        [appointmentId]
      );
      let invoiceId = existingInvoice.rows[0]?.id;
      if (!invoiceId) {
        const insertedInvoice = await client.query(
          `INSERT INTO invoices
            (clinic_id, client_id, appointment_id, consultation_id, status, currency, subtotal, tax, total, issued_at)
           VALUES ($1,$2,$3,$4,'issued','PHP',0,0,0,now())
           RETURNING id, total`,
          [clinicId, current.client_id, appointmentId,
            existingLinkedInvoice.rows.length ? null : consultation.id]
        );
        invoiceId = insertedInvoice.rows[0].id;
      } else {
        await client.query(
          `UPDATE invoices SET consultation_id=$1, status='issued', issued_at=COALESCE(issued_at, now()), updated_at=now()
           WHERE id=$2`,
          [consultation.id, invoiceId]
        );
      }
      const inpatientItems = [];
      for (const item of lineItems) {
        const catalogItem = catalogById.get(item.catalogId);
        const unitPrice = Number(catalogItem.unit_price);
        const lineTotalCents = Math.round(unitPrice * item.quantity * 100);
        const description = item.clinicalDetails
          ? `${catalogItem.name} — ${item.clinicalDetails}`
          : catalogItem.name;
        const invoiceItem = await client.query(
          `INSERT INTO invoice_items
            (invoice_id, description, unit_price, quantity, catalog_item_id, item_type)
           VALUES ($1,$2,$3,$4,$5,$6)
           RETURNING id`,
          [invoiceId, description, unitPrice, item.quantity, catalogItem.id, catalogItem.item_type]
        );
        if (catalogItem.item_type === 'treatment') {
          await client.query(
            `INSERT INTO treatment_records
                (clinic_id, pet_id, appointment_id, diagnosis, procedure, outcome, notes, status, performed_at, performed_by, cost)
               VALUES ($1,$2,$3,$4,$5,$6,$7,'completed',now(),$8,$9)`,
              [clinicId, current.pet_id, appointmentId, String(notes.diagnosis || notes.chiefComplaint || 'Consultation').trim(),
              catalogItem.name, String(notes.outcome || '').trim() || null,
              item.clinicalDetails || String(notes.treatment || '').trim() || null, req.user.id || null,
              (lineTotalCents / 100).toFixed(2)]
          );
        } else if (catalogItem.item_type === 'medication') {
          await client.query(
            `INSERT INTO prescriptions
              (pet_id, clinic_id, medication, dosage, quantity, instructions, issued_by, issued_at, status, metadata)
             VALUES ($1,$2,$3,$4,$5,$6,$7,now(),'active',jsonb_build_object('appointment_id', $8::integer))`,
            [current.pet_id, clinicId, catalogItem.name,
              item.clinicalDetails || String(notes.medications || 'See consultation notes').trim(),
              Number.isInteger(item.quantity) ? item.quantity : null,
              String(notes.followUpInstructions || '').trim() || null, req.user.id || null, appointmentId]
          );
        } else if (catalogItem.item_type === 'vaccination') {
          const vaccinationDetails = appointmentNotes.vaccination_details && typeof appointmentNotes.vaccination_details === 'object'
            ? appointmentNotes.vaccination_details
            : {};
          const linkedScheduled = await client.query(
            `UPDATE vaccinations
             SET status='administered', date_given=CURRENT_DATE, administered_by=$1
             WHERE clinic_id=$2 AND appointment_id=$3 AND status='scheduled'
             RETURNING id`,
            [req.user.id || null, clinicId, appointmentId]
          );
          const duplicate = await client.query(
            `SELECT id FROM vaccinations
             WHERE clinic_id=$1 AND pet_id=$2 AND LOWER(vaccine_name)=LOWER($3)
               AND date_given=CURRENT_DATE AND archived=false LIMIT 1`,
            [clinicId, current.pet_id, catalogItem.name]
          );
          if (!linkedScheduled.rows.length && !duplicate.rows.length) {
            const vaccination = await client.query(
              `INSERT INTO vaccinations
                (pet_id, clinic_id, vaccine_name, date_given, next_due, batch_number, manufacturer,
                 expiry_date, dose, administered_by, notes, status)
               VALUES ($1,$2,$3,CURRENT_DATE,$4,$5,$6,$7,$8,$9,$10,'administered')
               RETURNING id, clinic_id, pet_id, vaccine_name, status`,
              [current.pet_id, clinicId, catalogItem.name, vaccinationDetails.next_due || notes.followUpDate || null,
                vaccinationDetails.lot_number || null, vaccinationDetails.manufacturer || null,
                vaccinationDetails.expiry_date || null, vaccinationDetails.dose || null,
                req.user.id || null, item.clinicalDetails || String(notes.vaccinations || '').trim() || null]
            );
            await writeClinicalAudit(client, req, 'create', 'vaccinations', vaccination.rows[0].id, vaccination.rows[0]);
          }
        } else if (catalogItem.item_type === 'lab_test') {
          const labTest = await client.query(
            `INSERT INTO lab_results (pet_id, clinic_id, test_name, results, metadata)
             VALUES ($1,$2,$3,$4::jsonb,$5::jsonb)
             RETURNING id, clinic_id, pet_id, test_name`,
            [current.pet_id, clinicId, catalogItem.name,
              JSON.stringify({ summary: 'Awaiting laboratory result', measurements: [] }),
              JSON.stringify({ status: 'ordered', appointment_id: appointmentId, requestedBy: req.user.name || 'Clinic veterinarian',
                orderDateTime: new Date().toISOString(), indication: item.clinicalDetails })]
          );
          await writeClinicalAudit(client, req, 'create', 'lab_results', labTest.rows[0].id, { ...labTest.rows[0], status: 'ordered' });
        } else if (catalogItem.item_type === 'inpatient') {
          inpatientItems.push({ catalogItem, invoiceItemId: invoiceItem.rows[0].id });
        }
        if (catalogItem.item_type !== 'vaccination') {
          await consumeLinkedInventory(client, {
            clinicId, catalogItem, quantity:item.quantity, user:req.user,
            ipAddress:req.ip || req.connection?.remoteAddress || null,
          });
        }
      }
      const invoiceTotals = await client.query(
        `UPDATE invoices i
         SET subtotal=totals.subtotal, total=totals.subtotal + i.tax, updated_at=now()
         FROM (
           SELECT COALESCE(SUM(line_total), 0) AS subtotal
           FROM invoice_items WHERE invoice_id=$1
         ) totals
         WHERE i.id=$1
         RETURNING id, status, currency, subtotal, tax, total, issued_at`,
        [invoiceId]
      );
      issuedInvoice = invoiceTotals.rows[0];
      for (const inpatient of inpatientItems) {
        const stay = await client.query(
          `INSERT INTO clinic_inpatient_stays
            (clinic_id, pet_id, appointment_id, consultation_id, catalog_item_id, invoice_id, daily_price)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (consultation_id, catalog_item_id) DO NOTHING
           RETURNING id, clinic_id, pet_id, status`,
          [clinicId, current.pet_id, appointmentId, consultation.id, inpatient.catalogItem.id,
            invoiceId, inpatient.catalogItem.unit_price]
        );
        if (stay.rows.length) await writeClinicalAudit(client, req, 'create', 'clinic_inpatient_stays', stay.rows[0].id, stay.rows[0]);
      }
    } else if (existingLinkedInvoice.rows.length) {
      issuedInvoice = existingLinkedInvoice.rows[0];
    }
    await client.query(
      `UPDATE consultations SET status='completed', completed_at=now(), completed_by=$1, updated_at=now()
       WHERE appointment_id=$2 AND clinic_id=$3`,
      [req.user.id, appointmentId, clinicId]
    );
    await client.query(`UPDATE appointments SET status='completed', updated_at=now() WHERE id=$1 AND clinic_id=$2`, [appointmentId, clinicId]);
    await writeClinicalAudit(client, req, 'complete', 'appointments', appointmentId, {
      clinic_id: clinicId,
      pet_id: current.pet_id,
      status: 'completed',
    });
    await client.query(
      `UPDATE patient_queue SET status='completed', updated_at=now()
       WHERE appointment_id=$1 AND clinic_id=$2`,
      [appointmentId, clinicId]
    );
    await client.query('COMMIT');
    const saved = await db.query(`${consultationQuery} WHERE co.id = $1 AND co.clinic_id = $2`, [consultation.id, clinicId]);
    await logAudit({
      user_id: req.user.id, role: req.user.role, action: 'complete_consultation',
      table_name: 'consultations', record_id: consultation.id,
      old_data: { appointment: current, consultation },
      new_data: { appointment_status: 'completed', consultation: saved.rows[0], invoice: issuedInvoice },
      reason: String(req.body.reason || '').trim() || 'Consultation completed.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    publishClinicEvent(clinicId, 'inventory');
    publishClinicEvent(clinicId, 'consultation');
    return res.json({ consultation: saved.rows[0], invoice: issuedInvoice });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === 'INSUFFICIENT_INVENTORY') return res.status(422).json({ error:e.message });
    return next(e);
  } finally {
    client.release();
  }
};

exports.transferAppointment = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const appointmentId = Number.parseInt(req.params.id, 10);
    const toDoctorId = Number.parseInt(req.body.to_doctor_id || req.body.toDoctorId, 10);
    const reason = String(req.body.reason || '').trim();
    const notes = String(req.body.notes || '').trim() || null;
    const urgency = String(req.body.urgency || 'Routine — no rush').trim();
    if (!Number.isInteger(appointmentId) || !Number.isInteger(toDoctorId)) {
      return res.status(422).json({ error: 'A valid appointment and receiving doctor are required.' });
    }
    if (reason.length < 15) return res.status(422).json({ error: 'Enter a clinical handoff reason of at least 15 characters.' });
    const appointment = await getAppointmentForClinic(appointmentId, clinicId);
    if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
    if (['completed', 'cancelled'].includes(String(appointment.status))) {
      return res.status(409).json({ error: 'Completed or cancelled appointments cannot be transferred.' });
    }
    const doctor = await db.query(
      `SELECT u.id, u.name FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.id=$1 AND u.clinic_id=$2
         AND LOWER(COALESCE(r.name, '')) IN ('doctor', 'veterinarian', 'assistant_doctor')`,
      [toDoctorId, clinicId]
    );
    if (!doctor.rows.length) return res.status(422).json({ error: 'The receiving doctor is not available at this clinic.' });
    if (Number.isInteger(req.user.id) && toDoctorId === req.user.id) {
      return res.status(422).json({ error: 'Select a different receiving doctor.' });
    }
    await client.query('BEGIN');
    const transfer = await client.query(
      `INSERT INTO appointment_transfers
       (clinic_id, appointment_id, pet_id, from_doctor_id, to_doctor_id, reason, urgency, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [clinicId, appointmentId, appointment.pet_id, appointment.practitioner_id || req.user.id, toDoctorId, reason, urgency, notes, req.user.id]
    );
    await client.query(
      `UPDATE appointments SET practitioner_id=$1, updated_at=now()
       WHERE id=$2 AND clinic_id=$3`,
      [toDoctorId, appointmentId, clinicId]
    );
    await client.query('COMMIT');
    const saved = await db.query(
      `SELECT t.*, fd.name AS from_doctor, td.name AS to_doctor
       FROM appointment_transfers t
       LEFT JOIN users fd ON fd.id=t.from_doctor_id
       LEFT JOIN users td ON td.id=t.to_doctor_id
       WHERE t.id=$1`,
      [transfer.rows[0].id]
    );
    await logAudit({
      user_id: req.user.id, role: req.user.role, action: 'transfer',
      table_name: 'appointments', record_id: appointmentId,
      old_data: appointment, new_data: { practitioner_id: toDoctorId, transfer: saved.rows[0] },
      reason, ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.status(201).json(saved.rows[0]);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally {
    client.release();
  }
};

exports.listVaccinations = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = req.query.pet_id == null ? null : Number(req.query.pet_id);
    if (petId !== null && (!Number.isInteger(petId) || petId < 1 || petId > 2147483647)) {
      return res.status(400).json({ error: 'A valid pet_id is required.' });
    }

    const result = await db.query(
      `SELECT v.id,
              v.pet_id,
              v.vaccine_name,
              TO_CHAR(v.date_given, 'YYYY-MM-DD') AS date_given,
              TO_CHAR(v.next_due, 'YYYY-MM-DD') AS next_due,
              v.batch_number,
              v.manufacturer,
              TO_CHAR(v.expiry_date, 'YYYY-MM-DD') AS expiry_date,
              v.dose,
              v.verified,
              v.verified_by,
              v.verified_at,
              verifier.name AS verified_by_name,
              v.verification_reason,
              v.sticker_attachment_id,
              a.filename AS sticker_filename,
              v.notes,
              v.status,
              v.appointment_id,
              COALESCE(v.archived, false) AS archived,
              p.name AS pet,
              profile_photo.id AS pet_photo_attachment_id,
              p.metadata AS pet_metadata,
              c.name AS owner,
              c.email AS owner_email,
              u.name AS administered_by,
              v.created_at
       FROM vaccinations v
       LEFT JOIN pets p ON v.pet_id = p.id
       LEFT JOIN clients c ON p.client_id = c.id
       LEFT JOIN users u ON v.administered_by = u.id
       LEFT JOIN users verifier ON v.verified_by = verifier.id
       LEFT JOIN attachments a ON a.id = v.sticker_attachment_id
       LEFT JOIN LATERAL (
         SELECT profile.id
         FROM attachments profile
         WHERE profile.clinic_id = v.clinic_id
           AND profile.owner_table = 'pets'
           AND profile.owner_id = p.id
           AND profile.metadata->>'source' = 'pet_profile_photo'
         ORDER BY profile.uploaded_at DESC, profile.id DESC
         LIMIT 1
       ) profile_photo ON true
       WHERE v.clinic_id = $1
         AND ($2::integer IS NULL OR v.pet_id = $2)
       ORDER BY v.date_given DESC`,
      [clinicId, petId]
    );

    res.json(result.rows.map(({ pet_metadata: petMetadata, ...row }) => {
      const share = (Array.isArray(petMetadata?.owner_shared_records) ? petMetadata.owner_shared_records : [])
        .find(item => Array.isArray(item.records) && item.records.some(record => record.id === `vaccine:${row.id}`));
      return { ...row, shared: Boolean(share), shared_by: share?.sharedBy || null, shared_at: share?.createdAt || null };
    }));
  } catch (e) {
    next(e);
  }
};

const getVaccinationInput = (body) => ({
  petId: Number.isInteger(Number.parseInt(body.pet_id || body.petId, 10))
    ? Number.parseInt(body.pet_id || body.petId, 10)
    : null,
  vaccineName: String(body.vaccine_name || body.vaccineName || body.type || '').trim(),
  dateGiven: body.date_given || body.dateGiven || null,
  nextDue: body.next_due || body.nextDue || null,
  batchNumber: String(body.batch_number || body.batchNumber || body.lotNumber || '').trim() || null,
  manufacturer: String(body.manufacturer || '').trim() || null,
  expiryDate: body.expiry_date || body.expiryDate || null,
  dose: String(body.dose || '').trim() || null,
  notes: String(body.notes || '').trim() || null,
  administeredBy: Number.isInteger(Number.parseInt(body.administered_by || body.administeredBy, 10))
    ? Number.parseInt(body.administered_by || body.administeredBy, 10)
    : null,
  administeredByName: String(body.administered_by_name || body.administeredByName || body.attendingDoctor || '').trim(),
  overrideReason: String(body.override_reason || body.overrideReason || '').trim(),
  scheduled: body.scheduled === true || String(body.status || '').toLowerCase() === 'scheduled',
  appointmentId: Number.isInteger(Number.parseInt(body.appointment_id || body.appointmentId, 10))
    ? Number.parseInt(body.appointment_id || body.appointmentId, 10) : null,
});

const vaccinationResponseQuery = `
  SELECT v.id, v.pet_id, v.clinic_id, v.vaccine_name,
         TO_CHAR(v.date_given, 'YYYY-MM-DD') AS date_given,
         TO_CHAR(v.next_due, 'YYYY-MM-DD') AS next_due,
         v.batch_number, v.manufacturer, TO_CHAR(v.expiry_date, 'YYYY-MM-DD') AS expiry_date, v.dose, v.notes,
         v.administered_by, u.name AS administered_by_name, v.verified,
         v.status, v.appointment_id,
         v.verified_by, verifier.name AS verified_by_name, v.verified_at, v.verification_reason,
         v.sticker_attachment_id, a.filename AS sticker_filename,
         COALESCE(v.archived, false) AS archived,
         v.created_at, p.name AS pet, profile_photo.id AS pet_photo_attachment_id, c.name AS owner
  FROM vaccinations v
  LEFT JOIN users u ON v.administered_by = u.id
  LEFT JOIN users verifier ON v.verified_by = verifier.id
  LEFT JOIN pets p ON v.pet_id = p.id
  LEFT JOIN clients c ON p.client_id = c.id
  LEFT JOIN attachments a ON a.id = v.sticker_attachment_id
  LEFT JOIN LATERAL (
    SELECT profile.id
    FROM attachments profile
    WHERE profile.clinic_id = v.clinic_id
      AND profile.owner_table = 'pets'
      AND profile.owner_id = p.id
      AND profile.metadata->>'source' = 'pet_profile_photo'
    ORDER BY profile.uploaded_at DESC, profile.id DESC
    LIMIT 1
  ) profile_photo ON true
`;

async function resolveVaccinationAdministeredBy(input, clinicId) {
  if (Number.isInteger(input.administeredBy)) {
    const user = await db.query(
      'SELECT id, name FROM users WHERE id = $1 AND (clinic_id = $2 OR clinic_id IS NULL)',
      [input.administeredBy, clinicId]
    );
    if (!user.rows.length) return { error: 'The administering user is not assigned to this clinic.' };
    return { id: user.rows[0].id };
  }
  if (!input.administeredByName) return { error: 'Administered by is required.' };
  const user = await db.query(
    `SELECT id FROM users
     WHERE (clinic_id = $1 OR clinic_id IS NULL) AND LOWER(name) = LOWER($2)
     LIMIT 1`,
    [clinicId, input.administeredByName]
  );
  if (!user.rows.length) return { error: 'The administering user could not be found in this clinic.' };
  return { id: user.rows[0].id };
}

function vaccinationDateErrors(input) {
  const errors = validateClinicalDates({
    dateGiven: input.scheduled ? null : input.dateGiven,
    nextDue: input.nextDue,
    administrationDate: input.scheduled ? null : input.dateGiven,
    expiry: input.expiryDate,
  });
  if (!input.vaccineName) errors.vaccineName = 'Vaccine or product name is required.';
  if (!Number.isInteger(input.petId)) errors.petId = 'A valid pet is required.';
  return errors;
}

async function getVaccinationForClinic(id, clinicId) {
  const result = await db.query(`${vaccinationResponseQuery} WHERE v.id = $1 AND v.clinic_id = $2`, [id, clinicId]);
  return result.rows[0] || null;
}

exports.createVaccination = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const input = getVaccinationInput(req.body);
    const errors = vaccinationDateErrors(input);
    if (input.scheduled && !input.appointmentId) errors.appointmentId = 'A scheduled vaccination must be linked to its appointment.';
    const pet = input.petId
      ? await db.query(
        `SELECT p.id, p.name, p.client_id FROM pets p
         JOIN clients c ON c.id = p.client_id AND c.clinic_id = $2
         WHERE p.id = $1 AND p.clinic_id = $2`,
        [input.petId, clinicId]
      )
      : { rows: [] };
    if (!pet.rows.length) errors.petId = 'The selected pet is not registered at this clinic.';
    if (input.scheduled && input.appointmentId && pet.rows.length) {
      const appointment = await db.query(
        `SELECT id FROM appointments
         WHERE id=$1 AND clinic_id=$2 AND pet_id=$3 AND status='scheduled' AND COALESCE(archived,false)=false`,
        [input.appointmentId, clinicId, input.petId]
      );
      if (!appointment.rows.length) errors.appointmentId = 'The linked appointment is not an active appointment for this pet.';
    }
    const administrator = await resolveVaccinationAdministeredBy(input, clinicId);
    if (administrator.error) errors.administeredBy = administrator.error;
    if (Object.keys(errors).length) return res.status(422).json({ error: 'Validation failed', fields: errors });

    const duplicate = await db.query(
      `SELECT id, vaccine_name, date_given, batch_number
       FROM vaccinations
       WHERE clinic_id = $1 AND pet_id = $2 AND archived = false
         AND LOWER(vaccine_name) = LOWER($3)
         AND date_given = $4
         AND COALESCE(batch_number, '') = COALESCE($5, '')`,
      [clinicId, input.petId, input.vaccineName, input.dateGiven, input.batchNumber]
    );
    if (duplicate.rows.length && !input.overrideReason) {
      return res.status(409).json({
        error: 'Potential duplicate vaccination detected.',
        code: 'POTENTIAL_DUPLICATE',
        potential_duplicates: duplicate.rows,
        requires_override_reason: true,
      });
    }
    if (duplicate.rows.length) {
      const overrideError = validateOverrideReason(input.overrideReason);
      if (overrideError || !['doctor', 'clinic_owner', 'super_admin'].includes(req.user.role)) {
        return res.status(422).json({ error: overrideError || 'Only an authorized clinical user can override a duplicate warning.' });
      }
    }

    const result = await db.query(
      `INSERT INTO vaccinations
       (pet_id, clinic_id, vaccine_name, date_given, next_due, batch_number, manufacturer,
        expiry_date, dose, administered_by, notes, status, appointment_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING id`,
      [input.petId, clinicId, input.vaccineName, input.dateGiven, input.nextDue, input.batchNumber,
        input.manufacturer, input.expiryDate, input.dose, administrator.id, input.notes,
        input.scheduled ? 'scheduled' : 'administered', input.appointmentId]
    );
    const vaccination = await getVaccinationForClinic(result.rows[0].id, clinicId);
    await logAudit({
      user_id: req.user.id,
      role: req.user.role,
      action: 'create',
      table_name: 'vaccinations',
      record_id: vaccination.id,
      new_data: vaccination,
      reason: input.overrideReason || 'Vaccination record created.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.status(201).json(vaccination);
  } catch (e) {
    return next(e);
  }
};

exports.updateVaccination = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid vaccination ID.' });
    const current = await getVaccinationForClinic(id, clinicId);
    if (!current) return res.status(404).json({ error: 'Vaccination not found.' });
    const input = getVaccinationInput({ ...current, ...req.body });
    const errors = vaccinationDateErrors(input);
    const pet = input.petId
      ? await db.query(
        `SELECT p.id FROM pets p JOIN clients c ON c.id = p.client_id AND c.clinic_id = $2
         WHERE p.id = $1 AND p.clinic_id = $2`,
        [input.petId, clinicId]
      )
      : { rows: [] };
    if (!pet.rows.length) errors.petId = 'The selected pet is not registered at this clinic.';
    const administrator = await resolveVaccinationAdministeredBy(input, clinicId);
    if (administrator.error) errors.administeredBy = administrator.error;
    if (Object.keys(errors).length) return res.status(422).json({ error: 'Validation failed', fields: errors });

    const changedVerifiedFields = ['vaccineName', 'dateGiven', 'batchNumber', 'expiryDate', 'dose']
      .some(field => String(input[field] || '') !== String(field === 'vaccineName' ? current.vaccine_name || '' : current[field === 'dateGiven' ? 'date_given' : field === 'batchNumber' ? 'batch_number' : field === 'expiryDate' ? 'expiry_date' : 'dose'] || ''));
    const verified = changedVerifiedFields ? false : Boolean(current.verified);
    const result = await db.query(
      `UPDATE vaccinations
       SET pet_id=$1, vaccine_name=$2, date_given=$3, next_due=$4, batch_number=$5,
           manufacturer=$6, expiry_date=$7, dose=$8, administered_by=$9, notes=$10,
           verified=$11, verified_by=CASE WHEN $11 THEN verified_by ELSE NULL END,
           verified_at=CASE WHEN $11 THEN verified_at ELSE NULL END,
           verification_reason=CASE WHEN $11 THEN verification_reason ELSE NULL END
       WHERE id=$12 AND clinic_id=$13
       RETURNING id`,
      [input.petId, input.vaccineName, input.dateGiven, input.nextDue, input.batchNumber, input.manufacturer,
        input.expiryDate, input.dose, administrator.id, input.notes, verified, id, clinicId]
    );
    const vaccination = await getVaccinationForClinic(result.rows[0].id, clinicId);
    await logAudit({
      user_id: req.user.id,
      role: req.user.role,
      action: 'update',
      table_name: 'vaccinations',
      record_id: id,
      old_data: current,
      new_data: vaccination,
      reason: input.overrideReason || (changedVerifiedFields ? 'Vaccination fields changed; verification removed.' : 'Vaccination record updated.'),
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.json(vaccination);
  } catch (e) {
    return next(e);
  }
};

exports.updateVaccinationVerification = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const id = Number.parseInt(req.params.id, 10);
    const current = await getVaccinationForClinic(id, clinicId);
    if (!current) return res.status(404).json({ error: 'Vaccination not found.' });
    if (!['doctor','assistant_doctor','veterinarian'].includes(String(req.user?.role || '').toLowerCase().replace(/[\s-]+/g,'_'))) return res.status(403).json({ error: 'Only veterinarians can verify vaccinations.' });
    const verified = req.body.verified !== false;
    if (verified && current.status === 'scheduled') return res.status(409).json({ error: 'Administer the vaccination before verifying it.' });
    const reason = String(req.body.reason || '').trim();
    if (verified && req.body.attestation_confirmed !== true) {
      return res.status(422).json({ error: 'Confirm the physical sticker and clinic administration before verifying this record.' });
    }
    if (!verified && !reason) return res.status(422).json({ error: 'A reason is required to remove verification.' });
    if(verified&&current.appointment_id){const mismatch=await require('../utils/productValidation').savedVaccination(db,current,clinicId);if(mismatch)return res.status(422).json({error:mismatch});}
    if (verified && current.verified === true) return res.json(current);
    const result = await db.query(
      `UPDATE vaccinations
       SET verified=$1, verified_by=$2, verified_at=CASE WHEN $1 THEN now() ELSE NULL END,
           verification_reason=$3
       WHERE id=$4 AND clinic_id=$5
       RETURNING id`,
      [verified, verified ? req.user.id : null, reason || 'Record verification removed.', id, clinicId]
    );
    const vaccination = await getVaccinationForClinic(result.rows[0].id, clinicId);
    await logAudit({
      user_id: req.user.id,
      role: req.user.role,
      action: verified ? 'verify' : 'unverify',
      table_name: 'vaccinations',
      record_id: id,
      old_data: current,
      new_data: vaccination,
      reason: reason || 'Vaccination record verified.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    publishClinicEvent(clinicId, 'vaccination');
    return res.json(vaccination);
  } catch (e) {
    return next(e);
  }
};

exports.uploadVaccinationSticker = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const id = Number.parseInt(req.params.id, 10);
    const current = await getVaccinationForClinic(id, clinicId);
    if (!current) return res.status(404).json({ error: 'Vaccination not found.' });
    const filename = String(req.body.filename || '').trim();
    const contentType = String(req.body.content_type || '').trim().toLowerCase();
    const data = String(req.body.data || '');
    if (!filename || !/^image\/(jpeg|png|webp|gif)$/.test(contentType) || !data.startsWith(`data:${contentType};base64,`)) {
      return res.status(422).json({ error: 'Upload a valid JPEG, PNG, WEBP, or GIF image.' });
    }
    const encoded = data.slice(data.indexOf(',') + 1);
    if (!encoded || encoded.length > 5 * 1024 * 1024) {
      return res.status(413).json({ error: 'Sticker image must be smaller than 5 MB.' });
    }
    const attachment = await db.query(
      `INSERT INTO attachments (clinic_id, owner_table, owner_id, filename, content_type, url, metadata)
       VALUES ($1, 'vaccinations', $2, $3, $4, $5, $6)
       RETURNING id, filename, content_type, url, uploaded_at`,
      [clinicId, id, filename, contentType, data, JSON.stringify({ source: 'vaccination_sticker', uploaded_by: req.user.id })]
    );
    await db.query(
      'UPDATE vaccinations SET sticker_attachment_id = $1, verified = false, verified_by = NULL, verified_at = NULL, verification_reason = NULL WHERE id = $2 AND clinic_id = $3',
      [attachment.rows[0].id, id, clinicId]
    );
    const saved = await getVaccinationForClinic(id, clinicId);
    await logAudit({
      user_id: req.user.id,
      role: req.user.role,
      action: 'upload_sticker',
      table_name: 'vaccinations',
      record_id: id,
      old_data: {
        id: current.id,
        sticker_attachment_id: current.sticker_attachment_id || null,
        sticker_filename: current.sticker_filename || null,
        verified: current.verified,
      },
      new_data: {
        id: saved.id,
        sticker_attachment_id: saved.sticker_attachment_id || null,
        sticker_filename: saved.sticker_filename || filename,
        verified: saved.verified,
      },
      reason: 'Vaccination sticker image uploaded; verification removed.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.status(201).json(saved);
  } catch (e) {
    return next(e);
  }
};

exports.listPrescriptions = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = req.query.pet_id ? Number(req.query.pet_id) : null;
    const includeArchived = req.query.include_archived === 'true';
    if (req.query.pet_id && (!Number.isInteger(petId) || petId < 1)) {
      return res.status(400).json({ error: 'A valid pet_id is required' });
    }

    const result = await db.query(
      `SELECT pr.id,
              pr.pet_id,
              pr.treatment_plan_id,
              pr.medication,
              pr.dosage,
              pr.route,
              pr.frequency,
              pr.start_date,
              pr.end_date,
              pr.quantity,
              pr.instructions,
              pr.metadata->>'cost' AS cost,
              CASE
                WHEN LOWER(COALESCE(tp.status, '')) = 'completed'
                  AND LOWER(COALESCE(pr.status, 'active')) = 'active' THEN 'completed'
                ELSE pr.status
              END AS status,
              COALESCE(pr.archived, false) AS archived,
              pr.issued_at,
              p.name AS pet,
              c.name AS owner,
              u.name AS issued_by,
              tp.title AS treatment_plan,
              tp.diagnosis AS treatment_plan_diagnosis
       FROM prescriptions pr
       LEFT JOIN pets p ON pr.pet_id = p.id
       LEFT JOIN clients c ON p.client_id = c.id
       LEFT JOIN users u ON pr.issued_by = u.id
       LEFT JOIN treatment_plans tp ON pr.treatment_plan_id = tp.id
       WHERE pr.clinic_id = $1
         AND ($2::integer IS NULL OR pr.pet_id = $2)
         AND ($3::boolean OR COALESCE(pr.archived, false) = false)
       ORDER BY pr.issued_at DESC`,
      [clinicId, petId, includeArchived]
    );

    return res.json(result.rows);
  } catch (e) {
    return next(e);
  }
};

const validatePetForClinic = async (client, petId, clinicId) => {
  const result = await client.query(
    `SELECT id FROM pets
     WHERE id = $1 AND clinic_id = $2
       AND COALESCE((metadata->>'archived')::boolean, false) = false`,
    [petId, clinicId]
  );
  return result.rows.length > 0;
};

const writeClinicalAudit = async (client, req, action, tableName, recordId, newData) => {
  const auditData = {
    ...newData,
    _audit: {
      user_id: req.user?.id || null,
      role: req.user?.role || null,
      recorded_at: new Date().toISOString(),
    },
  };
  await client.query(
    `INSERT INTO audit_trail (user_id, action, table_name, record_id, new_data, ip_address)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [req.user?.id || null, action, tableName, recordId, JSON.stringify(auditData), req.ip || req.connection.remoteAddress]
  );
};

const isValidClinicalDate = (value) => {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

exports.listTreatmentPlans = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = req.query.pet_id ? Number(req.query.pet_id) : null;
    const includeArchived = req.query.include_archived === 'true';
    if (req.query.pet_id && (!Number.isInteger(petId) || petId < 1)) {
      return res.status(400).json({ error: 'A valid pet_id is required' });
    }
    const result = await db.query(
      `SELECT tp.id, tp.pet_id, tp.title, tp.diagnosis, tp.status, tp.severity,
              tp.follow_up, tp.steps, tp.monitoring, tp.notes, tp.clinical_updates, tp.issued_by, tp.created_at, tp.updated_at,
              COALESCE(tp.archived, false) AS archived,
              p.name AS pet, c.name AS owner,
              COALESCE(attending_vet.name, u.name) AS veterinarian,
              tp.attending_veterinarian_id,
              COALESCE(rx.prescriptions, '[]'::jsonb) AS prescriptions
       FROM treatment_plans tp
       JOIN pets p ON p.id = tp.pet_id
       LEFT JOIN clients c ON c.id = p.client_id
       LEFT JOIN users u ON u.id = tp.issued_by
       LEFT JOIN users attending_vet ON attending_vet.id = tp.attending_veterinarian_id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
           'id', pr.id, 'medication', pr.medication, 'dosage', pr.dosage,
           'route', pr.route, 'frequency', pr.frequency, 'start_date', pr.start_date,
           'end_date', pr.end_date, 'instructions', pr.instructions, 'status', pr.status
         ) ORDER BY pr.issued_at DESC) AS prescriptions
         FROM prescriptions pr
         WHERE pr.treatment_plan_id = tp.id AND COALESCE(pr.archived, false) = false
       ) rx ON true
       WHERE tp.clinic_id = $1
         AND ($2::integer IS NULL OR tp.pet_id = $2)
         AND ($3::boolean OR COALESCE(tp.archived, false) = false)
       ORDER BY tp.created_at DESC`,
      [clinicId, petId, includeArchived]
    );
    return res.json(result.rows);
  } catch (e) {
    return next(e);
  }
};

exports.archiveTreatmentPlan = (req, res, next) => archiveClinicRecord(req, res, next, 'treatment_plans', 'treatment plan');

exports.addTreatmentPlanNote = async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const planId = Number(req.params.id);
    const text = String(req.body?.text || '').trim();
    if (!Number.isInteger(planId) || planId < 1 || !text || text.length > 5000) {
      return res.status(400).json({ error: 'A valid plan id and a note of 1 to 5000 characters are required' });
    }
    await client.query('BEGIN');
    const authorResult = await client.query('SELECT name FROM users WHERE id = $1 AND clinic_id = $2', [req.user?.id || null, clinicId]);
    const note = {
      text,
      date: new Date().toISOString(),
      author: authorResult.rows[0]?.name || 'Clinic team',
    };

    const result = await client.query(
      `UPDATE treatment_plans
       SET notes = COALESCE(notes, '[]'::jsonb) || jsonb_build_array($1::jsonb), updated_at = now()
       WHERE id = $2 AND clinic_id = $3
       RETURNING id, notes`,
      [JSON.stringify(note), planId, clinicId]
    );
    if (!result.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Treatment plan not found' });
    }
    await writeClinicalAudit(client, req, 'update', 'treatment_plans', planId, {
      id: planId,
      note_added: note,
      notes: result.rows[0].notes,
    });
    await client.query('COMMIT');
    return res.status(201).json({ note, notes: result.rows[0].notes });
  } catch (e) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally {
    if (client) client.release();
  }
};

exports.createTreatmentPlan = async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number(req.body.pet_id);
    const title = String(req.body.title || '').trim();
    const diagnosis = String(req.body.diagnosis || '').trim();
    const veterinarianId = req.body.attending_veterinarian_id ? Number(req.body.attending_veterinarian_id) : null;
    const steps = Array.isArray(req.body.steps) ? req.body.steps : [];
    const prescription = req.body.prescription || null;
    if (!Number.isInteger(petId) || petId < 1 || !title || !diagnosis || !steps.length
      || steps.some((step) => !String(typeof step === 'string' ? step : step?.title || '').trim())) {
      return res.status(400).json({ error: 'Pet, title, diagnosis, and at least one plan step are required' });
    }
    if (prescription && (!String(prescription.medication || '').trim() || !String(prescription.dosage || '').trim())) {
      return res.status(400).json({ error: 'Medication name and dosage are required for a linked prescription' });
    }
    if (prescription && (!isValidClinicalDate(prescription.start_date) || !isValidClinicalDate(prescription.end_date)
      || (prescription.start_date && prescription.end_date && prescription.start_date > prescription.end_date))) {
      return res.status(400).json({ error: 'Prescription dates must be valid and the end date cannot be before the start date' });
    }
    if (!isValidClinicalDate(req.body.follow_up)) {
      return res.status(400).json({ error: 'Follow-up date must be a valid calendar date' });
    }
    if (req.body.attending_veterinarian_id && (!Number.isInteger(veterinarianId) || veterinarianId < 1)) {
      return res.status(400).json({ error: 'Select a valid attending veterinarian' });
    }
    if (prescription && prescription.pet_id && Number(prescription.pet_id) !== petId) {
      return res.status(400).json({ error: 'The prescription must belong to the plan patient' });
    }
    await client.query('BEGIN');
    if (!await validatePetForClinic(client, petId, clinicId)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Patient not found in this clinic' });
    }
    if (veterinarianId) {
      const veterinarian = await client.query(
        `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.id = $1 AND u.clinic_id = $2 AND u.is_active = true
           AND lower(replace(replace(r.name, ' ', '_'), '-', '_')) IN ('doctor', 'veterinarian', 'assistant_doctor')`,
        [veterinarianId, clinicId]
      );
      if (!veterinarian.rows.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'The selected veterinarian is not active clinical staff at this clinic' });
      }
    }
    const planResult = await client.query(
      `INSERT INTO treatment_plans (clinic_id, pet_id, title, diagnosis, status, severity, follow_up, steps, issued_by, attending_veterinarian_id)
       VALUES ($1, $2, $3, $4, 'active', $5, $6, $7::jsonb, $8, $9)
       RETURNING *`,
      [clinicId, petId, title, diagnosis, req.body.severity || null, req.body.follow_up || null, JSON.stringify(steps), req.user?.id || null, veterinarianId]
    );
    let savedPrescription = null;
    if (prescription) {
      const prescriptionResult = await client.query(
        `INSERT INTO prescriptions
          (pet_id, clinic_id, medication, dosage, quantity, instructions, issued_by, issued_at, status,
           route, frequency, start_date, end_date, treatment_plan_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now(), 'active', $8, $9, $10, $11, $12)
         RETURNING id, pet_id, treatment_plan_id, medication, dosage, route, frequency, start_date, end_date, quantity, instructions, status, issued_at`,
        [petId, clinicId, String(prescription.medication).trim(), String(prescription.dosage).trim(),
          prescription.quantity || null, prescription.instructions || null, req.user?.id || null,
          prescription.route || null, prescription.frequency || null, prescription.start_date || null,
          prescription.end_date || null, planResult.rows[0].id]
      );
      savedPrescription = prescriptionResult.rows[0];
      await writeClinicalAudit(client, req, 'create', 'prescriptions', savedPrescription.id, savedPrescription);
    }
    await writeClinicalAudit(client, req, 'create', 'treatment_plans', planResult.rows[0].id, {
      ...planResult.rows[0], prescription_id: savedPrescription?.id || null,
    });
    await client.query('COMMIT');
    return res.status(201).json({ ...planResult.rows[0], prescription: savedPrescription });
  } catch (e) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally {
    if (client) client.release();
  }
};

exports.updateTreatmentPlan = async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const planId = Number(req.params.id);
    const status = req.body.status === undefined ? null : String(req.body.status);
    const allowedStatuses = ['active', 'completed', 'paused', 'discontinued'];
    const hasMonitoring = Object.prototype.hasOwnProperty.call(req.body, 'monitoring');
    const hasSteps = Object.prototype.hasOwnProperty.call(req.body, 'steps');
    if (!Number.isInteger(planId) || planId < 1
      || (!status && !hasMonitoring && !hasSteps)
      || (status && !allowedStatuses.includes(status))) {
      return res.status(400).json({ error: 'A valid plan id and at least one supported field are required' });
    }
    let steps = null;
    if (hasSteps) {
      if (!Array.isArray(req.body.steps) || req.body.steps.length > 100
        || req.body.steps.some(step => {
          if (typeof step === 'string') return !step.trim() || step.length > 500;
          return !step || typeof step !== 'object' || Array.isArray(step)
            || typeof step.title !== 'string' || !step.title.trim() || step.title.length > 500
            || (step.done !== undefined && typeof step.done !== 'boolean')
            || Object.entries(step).some(([key, value]) => (
              ['title', 'detail', 'date', 'due', 'assignee', 'completedAt'].includes(key)
              && value !== undefined && (typeof value !== 'string' || value.length > 500)
            ));
        })) {
        return res.status(400).json({ error: 'Treatment plan steps must be a list of up to 100 valid steps' });
      }
      steps = req.body.steps;
    }
    let monitoring = null;
    if (hasMonitoring) {
      const allowedMonitoringFields = [
        'temperature', 'temperatureStatus', 'weight', 'heart_rate', 'respiratory_rate',
        'hydration', 'appetite', 'pain_assessment',
        'whiteBloodCellCount', 'whiteBloodCellStatus', 'lastUpdatedAt',
        'latestObservation', 'observations',
      ];
      if (!req.body.monitoring || typeof req.body.monitoring !== 'object' || Array.isArray(req.body.monitoring)) {
        return res.status(400).json({ error: 'Monitoring information must be an object' });
      }
      const unknownField = Object.keys(req.body.monitoring).find(field => !allowedMonitoringFields.includes(field));
      if (unknownField) {
        return res.status(400).json({ error: `Unsupported monitoring field: ${unknownField}` });
      }
      monitoring = {};
      for (const field of allowedMonitoringFields) {
        const value = req.body.monitoring[field];
        if (value === undefined) continue;
        if (field === 'observations') {
          const observationFields = [
            'date', 'author', 'text', 'temperature', 'weight', 'hydration',
            'heart_rate', 'respiratory_rate', 'appetite', 'pain_assessment',
            'followUpAction',
          ];
          if (!Array.isArray(value) || value.length > 100) {
            return res.status(400).json({ error: 'Monitoring observations must be a list of no more than 100 entries' });
          }
          const invalidObservation = value.some(observation => (
            !observation || typeof observation !== 'object' || Array.isArray(observation)
            || Object.keys(observation).some(key => !observationFields.includes(key))
            || typeof observation.date !== 'string' || Number.isNaN(Date.parse(observation.date))
            || observationFields.slice(1).some(key => observation[key] !== undefined
              && (typeof observation[key] !== 'string' || observation[key].length > 5000))
            || ['temperature', 'weight', 'heart_rate', 'respiratory_rate'].some(key => {
              const measurement = observation[key];
              if (measurement === undefined || measurement === '') return false;
              const number = Number(measurement);
              return !Number.isFinite(number) || number < 0
                || (['heart_rate', 'respiratory_rate'].includes(key) && !Number.isInteger(number));
            })
          ));
          if (invalidObservation) {
            return res.status(400).json({ error: 'Each monitoring observation must contain a valid date and supported text fields' });
          }
          monitoring[field] = value;
          continue;
        }
        const maximumLength = field === 'latestObservation' ? 5000 : 500;
        if (typeof value !== 'string' || value.length > maximumLength) {
          return res.status(400).json({ error: `Monitoring field ${field} must be text no longer than ${maximumLength} characters` });
        }
        monitoring[field] = value.trim();
      }
      if (monitoring.lastUpdatedAt && Number.isNaN(Date.parse(monitoring.lastUpdatedAt))) {
        return res.status(400).json({ error: 'Monitoring last-updated time must be a valid date' });
      }
    }
    await client.query('BEGIN');
    const currentPlanResult = await client.query(
      'SELECT pet_id, monitoring FROM treatment_plans WHERE id=$1 AND clinic_id=$2 FOR UPDATE',
      [planId, clinicId]
    );
    if (!currentPlanResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Treatment plan not found' });
    }
    const currentPlan = currentPlanResult.rows[0];
    const previousMonitoring = currentPlan.monitoring && typeof currentPlan.monitoring === 'object'
      ? currentPlan.monitoring
      : {};
    const newMonitoringObservations = hasMonitoring && Array.isArray(monitoring.observations)
      ? monitoring.observations.filter(observation => (
        ['temperature', 'weight', 'heart_rate', 'respiratory_rate', 'hydration', 'appetite', 'pain_assessment', 'followUpAction']
          .some(field => observation[field] !== undefined && String(observation[field]).trim() !== '')
        && !(
          Array.isArray(previousMonitoring.observations)
          && previousMonitoring.observations.some(previous => previous.date === observation.date && previous.text === observation.text)
        )
      ))
      : [];
    const result = await client.query(
      `UPDATE treatment_plans
       SET status = COALESCE($1, status),
           monitoring = CASE WHEN $2::boolean THEN $3::jsonb ELSE monitoring END,
           steps = CASE WHEN $4::boolean THEN $5::jsonb ELSE steps END,
           updated_at = now()
       WHERE id = $6 AND clinic_id = $7 RETURNING *`,
      [status, hasMonitoring, monitoring === null ? null : JSON.stringify(monitoring), hasSteps,
        steps === null ? null : JSON.stringify(steps), planId, clinicId]
    );
    if (newMonitoringObservations.length > 0) {
      const activeStays = await client.query(
        "SELECT id FROM clinic_inpatient_stays WHERE treatment_plan_id=$1 AND clinic_id=$2 AND status='active'",
        [planId, clinicId]
      );
      for (const planObservation of newMonitoringObservations) {
        const observedAt = new Date(planObservation.date);
        const followUpAction = String(planObservation.followUpAction || '').trim();
        const text = String(planObservation.text || '').trim();
        const actionLine = followUpAction ? `Follow-up action: ${followUpAction}` : '';
        const clinicalProgress = actionLine && text.endsWith(actionLine)
          ? text.slice(0, -actionLine.length).trim()
          : text;
        const values = ['temperature', 'weight', 'heart_rate', 'respiratory_rate'].map(field => (
          planObservation[field] === undefined || planObservation[field] === '' ? null : Number(planObservation[field])
        ));
        const observationHydration = String(planObservation.hydration || '').trim() || null;
        const observationAppetite = String(planObservation.appetite || '').trim() || null;
        const painAssessment = String(planObservation.pain_assessment || '').trim() || null;
        for (const stay of activeStays.rows) {
          const exists = await client.query(
            'SELECT id FROM clinic_inpatient_observations WHERE stay_id=$1 AND observed_at=$2::timestamptz AND clinical_progress=$3 LIMIT 1',
            [stay.id, observedAt.toISOString(), clinicalProgress || 'Measurements recorded.']
          );
          if (exists.rows.length) continue;
          const savedObservation = await client.query(
            `INSERT INTO clinic_inpatient_observations
              (stay_id, recorded_by, observed_at, temperature, weight, heart_rate, respiratory_rate,
               hydration, appetite, pain_assessment, clinical_progress, follow_up_action)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
            [stay.id, req.user?.id || null, observedAt.toISOString(), ...values,
              observationHydration, observationAppetite, painAssessment,
              clinicalProgress || 'Measurements recorded.', followUpAction || null]
          );
          await writeClinicalAudit(client, req, 'create', 'clinic_inpatient_observations', savedObservation.rows[0].id, savedObservation.rows[0]);
        }
      }
    }
    // A plan marked complete closes any medication course still active on that plan.
    // Keep this in the same transaction so the plan and medication list cannot drift.
    if (status === 'completed') {
      const prescriptions = await client.query(
        `UPDATE prescriptions
         SET status = 'completed'
         WHERE treatment_plan_id = $1 AND clinic_id = $2
           AND LOWER(COALESCE(status, 'active')) = 'active'
           AND COALESCE(archived, false) = false
         RETURNING id, pet_id, treatment_plan_id, medication, dosage, status`,
        [planId, clinicId]
      );
      for (const prescription of prescriptions.rows) {
        await writeClinicalAudit(client, req, 'update', 'prescriptions', prescription.id, prescription);
      }
    }
    await writeClinicalAudit(client, req, 'update', 'treatment_plans', planId, result.rows[0]);
    await client.query('COMMIT');
    return res.json(result.rows[0]);
  } catch (e) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally {
    if (client) client.release();
  }
};

exports.createPrescription = async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number(req.body.pet_id);
    const medication = String(req.body.medication || '').trim();
    const dosage = String(req.body.dosage || '').trim();
    if (!Number.isInteger(petId) || petId < 1 || !medication || !dosage) {
      return res.status(400).json({ error: 'Patient, medication name, and dosage are required' });
    }
    if (!isValidClinicalDate(req.body.start_date) || !isValidClinicalDate(req.body.end_date)
      || (req.body.start_date && req.body.end_date && req.body.start_date > req.body.end_date)) {
      return res.status(400).json({ error: 'Prescription dates must be valid and the end date cannot be before the start date' });
    }
    await client.query('BEGIN');
    if (!await validatePetForClinic(client, petId, clinicId)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Patient not found in this clinic' });
    }
    const planId = req.body.treatment_plan_id ? Number(req.body.treatment_plan_id) : null;
    const inpatientStayId = req.body.inpatient_stay_id ? Number(req.body.inpatient_stay_id) : null;
    if (req.body.treatment_plan_id && (!Number.isInteger(planId) || planId < 1)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'A valid treatment_plan_id is required' });
    }
    if (req.body.inpatient_stay_id && (!Number.isInteger(inpatientStayId) || inpatientStayId < 1)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'A valid inpatient_stay_id is required' });
    }
    if (planId) {
      const plan = await client.query(
        'SELECT id FROM treatment_plans WHERE id = $1 AND pet_id = $2 AND clinic_id = $3',
        [planId, petId, clinicId]
      );
      if (!plan.rows.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'The selected plan does not belong to this patient and clinic' });
      }
    }
    if (inpatientStayId) {
      const stay = await client.query(
        `SELECT id FROM clinic_inpatient_stays
         WHERE id = $1 AND pet_id = $2 AND clinic_id = $3 AND status = 'active'`,
        [inpatientStayId, petId, clinicId]
      );
      if (!stay.rows.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'The selected inpatient stay is not active or does not belong to this patient and clinic' });
      }
    }
    const result = await client.query(
      `INSERT INTO prescriptions
        (pet_id, clinic_id, medication, dosage, quantity, instructions, issued_by, issued_at, status,
         route, frequency, start_date, end_date, treatment_plan_id, inpatient_stay_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now(), 'active', $8, $9, $10, $11, $12, $13)
       RETURNING id, pet_id, treatment_plan_id, inpatient_stay_id, medication, dosage, route, frequency, start_date, end_date, quantity, instructions, status, issued_at`,
      [petId, clinicId, medication, dosage, req.body.quantity || null, req.body.instructions || null,
        req.user?.id || null, req.body.route || null, req.body.frequency || null,
        req.body.start_date || null, req.body.end_date || null, planId, inpatientStayId]
    );
    await writeClinicalAudit(client, req, 'create', 'prescriptions', result.rows[0].id, result.rows[0]);
    await client.query('COMMIT');
    return res.status(201).json(result.rows[0]);
  } catch (e) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally {
    if (client) client.release();
  }
};

exports.listTreatmentRecords = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = req.query.pet_id ? Number(req.query.pet_id) : null;
    if (req.query.pet_id && (!Number.isInteger(petId) || petId < 1)) {
      return res.status(400).json({ error: 'A valid pet_id is required' });
    }
    const result = await db.query(
      `SELECT tr.id, tr.pet_id, tr.appointment_id, tr.treatment_plan_id, tp.title AS treatment_plan,
              tr.diagnosis, tr.procedure, tr.outcome, tr.notes,
              tr.status, tr.performed_at, tr.cost, tr.follow_up_instructions,
              u.name AS veterinarian, p.name AS pet,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'id', pr.id,
                  'administered', trp.administered
                ) ORDER BY pr.issued_at DESC)
                FROM treatment_record_prescriptions trp
                JOIN prescriptions pr ON pr.id = trp.prescription_id
                WHERE trp.treatment_record_id = tr.id
              ), '[]'::json) AS medications
       FROM treatment_records tr
       JOIN pets p ON p.id = tr.pet_id
       LEFT JOIN treatment_plans tp ON tp.id = tr.treatment_plan_id AND tp.clinic_id = tr.clinic_id
       LEFT JOIN users u ON u.id = tr.performed_by
       WHERE tr.clinic_id = $1 AND tr.archived = false
         AND ($2::integer IS NULL OR tr.pet_id = $2)
       ORDER BY tr.performed_at DESC`,
      [clinicId, petId]
    );
    return res.json(result.rows);
  } catch (e) {
    return next(e);
  }
};

exports.createTreatmentRecord = async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number(req.body.pet_id);
    const treatmentPlanId = req.body.treatment_plan_id ? Number(req.body.treatment_plan_id) : null;
    const diagnosis = String(req.body.diagnosis || '').trim();
    const procedure = String(req.body.procedure || '').trim();
    const performedAt = req.body.performed_at;
    const rawCost = req.body.cost;
    const cost = rawCost === '' || rawCost == null ? null : Number(rawCost);
    const followUpInstructions = String(req.body.follow_up_instructions || '').trim() || null;
    if (req.body.medications !== undefined && !Array.isArray(req.body.medications)) {
      return res.status(400).json({ error: 'Selected medications must be provided as a list' });
    }
    const medications = Array.isArray(req.body.medications) ? req.body.medications : [];
    const validMedicationEntries = medications.every(item => item && typeof item === 'object' && !Array.isArray(item));
    const prescriptionIds = validMedicationEntries ? medications.map(item => Number(item.prescription_id)) : [];
    if (!Number.isInteger(petId) || petId < 1 || !diagnosis || !procedure) {
      return res.status(400).json({ error: 'Patient, diagnosis, and treatment/procedure are required' });
    }
    if (req.body.treatment_plan_id && (!Number.isInteger(treatmentPlanId) || treatmentPlanId < 1)) {
      return res.status(400).json({ error: 'A valid treatment_plan_id is required' });
    }
    if (performedAt && Number.isNaN(Date.parse(performedAt))) {
      return res.status(400).json({ error: 'A valid treatment date is required' });
    }
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) {
      return res.status(400).json({ error: 'Treatment cost must be a non-negative amount' });
    }
    if (!validMedicationEntries || medications.length !== prescriptionIds.length || prescriptionIds.some(id => !Number.isInteger(id) || id < 1)
      || new Set(prescriptionIds).size !== prescriptionIds.length
      || medications.some(item => typeof item.administered !== 'boolean')) {
      return res.status(400).json({ error: 'Selected medications are invalid' });
    }
    await client.query('BEGIN');
    if (!await validatePetForClinic(client, petId, clinicId)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Patient not found in this clinic' });
    }
    if (treatmentPlanId) {
      const plan = await client.query(
        'SELECT id FROM treatment_plans WHERE id = $1 AND pet_id = $2 AND clinic_id = $3',
        [treatmentPlanId, petId, clinicId]
      );
      if (!plan.rows.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'The selected treatment plan does not belong to this patient and clinic' });
      }
    }
    const result = await client.query(
      `INSERT INTO treatment_records
        (clinic_id, pet_id, treatment_plan_id, diagnosis, procedure, outcome, notes, status, performed_by,
         performed_at, cost, follow_up_instructions)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, now()), $11, $12)
       RETURNING *`,
      [clinicId, petId, treatmentPlanId, diagnosis, procedure, req.body.outcome || null, req.body.notes || null,
        req.body.status === 'planned' ? 'planned' : 'completed', req.user?.id || null,
        performedAt || null, cost, followUpInstructions]
    );
    if (medications.length) {
      const linkedPrescriptions = await client.query(
        `SELECT id FROM prescriptions
         WHERE clinic_id = $1 AND pet_id = $2 AND id = ANY($3::integer[])`,
        [clinicId, petId, prescriptionIds]
      );
      if (linkedPrescriptions.rows.length !== prescriptionIds.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Selected medications must belong to this patient and clinic' });
      }
      for (const medication of medications) {
        await client.query(
          `INSERT INTO treatment_record_prescriptions
            (treatment_record_id, prescription_id, administered)
           VALUES ($1, $2, $3)`,
          [result.rows[0].id, Number(medication.prescription_id), medication.administered]
        );
      }
    }
    await writeClinicalAudit(client, req, 'create', 'treatment_records', result.rows[0].id, result.rows[0]);
    await client.query('COMMIT');
    return res.status(201).json(result.rows[0]);
  } catch (e) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally {
    if (client) client.release();
  }
};

exports.updateTreatmentRecord = async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const recordId = Number(req.params.id);
    const diagnosis = String(req.body.diagnosis || '').trim();
    const procedure = String(req.body.procedure || '').trim();
    const status = String(req.body.status || '');
    const performedAt = req.body.performed_at;
    const costProvided = Object.prototype.hasOwnProperty.call(req.body, 'cost');
    const rawCost = req.body.cost;
    const cost = rawCost === '' || rawCost == null ? null : Number(rawCost);
    const followUpProvided = Object.prototype.hasOwnProperty.call(req.body, 'follow_up_instructions');
    const followUpInstructions = String(req.body.follow_up_instructions || '').trim() || null;
    if (!Number.isInteger(recordId) || recordId < 1 || !diagnosis || !procedure) {
      return res.status(400).json({ error: 'A valid record id, diagnosis, and treatment/procedure are required' });
    }
    if (!['planned', 'active', 'paused', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'Treatment status must be planned, active, paused, or completed' });
    }
    if (!performedAt || Number.isNaN(Date.parse(performedAt))) {
      return res.status(400).json({ error: 'A valid treatment date is required' });
    }
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) {
      return res.status(400).json({ error: 'Treatment cost must be a non-negative amount' });
    }

    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE treatment_records
       SET diagnosis = $1,
           procedure = $2,
           outcome = $3,
           notes = $4,
           status = $5,
           performed_at = $6,
           cost = CASE WHEN $9::boolean THEN $7 ELSE cost END,
           follow_up_instructions = CASE WHEN $10::boolean THEN $8 ELSE follow_up_instructions END
       WHERE id = $11 AND clinic_id = $12 AND archived = false
       RETURNING *`,
      [diagnosis, procedure, String(req.body.outcome || '').trim() || null,
        String(req.body.notes || '').trim() || null, status, performedAt, cost, followUpInstructions,
        costProvided, followUpProvided, recordId, clinicId]
    );
    if (!result.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Treatment record not found in this clinic' });
    }
    await writeClinicalAudit(client, req, 'update', 'treatment_records', recordId, result.rows[0]);
    await client.query('COMMIT');
    return res.json(result.rows[0]);
  } catch (e) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally {
    if (client) client.release();
  }
};

exports.listPatientQueue = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const from = req.query.from || null;
    const to = req.query.to || null;
    if ((from && !Number.isFinite(Date.parse(from))) || (to && !Number.isFinite(Date.parse(to)))
      || (from && to && Date.parse(from) >= Date.parse(to))) {
      return res.status(422).json({ error: 'Choose a valid queue date range.' });
    }

    const result = await db.query(
      `SELECT q.id,
              q.appointment_id,
              q.position,
              q.status,
              q.checkin_at,
              q.updated_at,
              a.start_time AS appointment_start,
              a.reason AS visit_type,
              a.workflow_type,
              a.practitioner_id,
              p.name AS pet,
              p.species,
              c.name AS owner,
              u.name AS practitioner,
              co.started_at AS consultation_started_at,
              co.completed_at
       FROM patient_queue q
       LEFT JOIN appointments a ON q.appointment_id = a.id
       LEFT JOIN pets p ON q.pet_id = p.id
       LEFT JOIN clients c ON a.client_id = c.id
       LEFT JOIN users u ON a.practitioner_id = u.id
       LEFT JOIN consultations co ON co.appointment_id=a.id AND co.clinic_id=q.clinic_id
       WHERE q.clinic_id = $1
         AND ($2::timestamptz IS NULL OR q.checkin_at >= $2)
         AND ($3::timestamptz IS NULL OR q.checkin_at < $3)
       ORDER BY q.position ASC`,
      [clinicId, from, to]
    );

    res.json(result.rows);
  } catch (e) {
    next(e);
  }
};

exports.accrueInpatientCharges = async (clinicId = null) => {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const dueStays = await client.query(
      `SELECT s.id, s.clinic_id, s.pet_id, s.appointment_id, s.consultation_id, s.catalog_item_id,
              s.invoice_id, s.daily_price, s.last_charged_on, c.name AS service_name,
              a.client_id
       FROM clinic_inpatient_stays s
       JOIN clinic_billing_catalog c ON c.id=s.catalog_item_id
       JOIN appointments a ON a.id=s.appointment_id
       WHERE s.status='active' AND s.last_charged_on < CURRENT_DATE
         AND ($1::integer IS NULL OR s.clinic_id=$1)
       ORDER BY s.id FOR UPDATE OF s`,
      [clinicId]
    );
    const todayResult = await client.query('SELECT CURRENT_DATE::text AS today');
    const today = todayResult.rows[0].today;
    for (const stay of dueStays.rows) {
      if (!stay.client_id) throw new Error(`Inpatient stay ${stay.id} has no appointment owner for billing.`);
      let chargeDate = new Date(`${stay.last_charged_on}T00:00:00.000Z`);
      while (chargeDate.toISOString().slice(0, 10) < today) {
        chargeDate.setUTCDate(chargeDate.getUTCDate() + 1);
        const date = chargeDate.toISOString().slice(0, 10);
        const invoiceResult = await client.query(
          `SELECT id FROM invoices
           WHERE appointment_id=$1 AND status IN ('draft', 'issued')
           ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
          [stay.appointment_id]
        );
        let invoiceId = invoiceResult.rows[0]?.id;
        if (!invoiceId) {
          const newInvoice = await client.query(
            `INSERT INTO invoices
              (clinic_id, client_id, appointment_id, status, currency, subtotal, tax, total, issued_at)
             VALUES ($1,$2,$3,'issued','PHP',0,0,0,now())
             RETURNING id`,
            [stay.clinic_id, stay.client_id, stay.appointment_id]
          );
          invoiceId = newInvoice.rows[0].id;
        }
        const line = await client.query(
          `INSERT INTO invoice_items
            (invoice_id, description, unit_price, quantity, catalog_item_id, item_type)
           VALUES ($1,$2,$3,1,$4,'inpatient')
           RETURNING id`,
          [invoiceId, `${stay.service_name} — ${date}`, stay.daily_price, stay.catalog_item_id]
        );
        const charge = await client.query(
          `INSERT INTO clinic_inpatient_stay_charges (stay_id, invoice_item_id, charge_date)
           VALUES ($1,$2,$3)
           ON CONFLICT (stay_id, charge_date) DO NOTHING
           RETURNING id`,
          [stay.id, line.rows[0].id, date]
        );
        if (!charge.rows.length) {
          await client.query('DELETE FROM invoice_items WHERE id=$1', [line.rows[0].id]);
        } else {
          await client.query(
            `UPDATE invoices
             SET subtotal=subtotal + $1, total=subtotal + $1 + tax, updated_at=now()
             WHERE id=$2`,
            [stay.daily_price, invoiceId]
          );
          await client.query(
            `UPDATE clinic_inpatient_stays
             SET invoice_id=$1, last_charged_on=$2, updated_at=now()
             WHERE id=$3`,
            [invoiceId, date, stay.id]
          );
        }
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};

exports.createInpatientStay = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageClinicalRecords(req.user?.role)) return res.status(403).json({ error: 'Clinical staff access is required to admit a patient.' });
    const petId = Number.parseInt(req.body.pet_id, 10);
    const reason = String(req.body.admission_reason || '').trim();
    const ward = String(req.body.ward || '').trim();
    const consentStatus = String(req.body.consent_status || 'pending').trim().toLowerCase();
    const estimatedCost = req.body.estimated_cost === '' || req.body.estimated_cost === undefined || req.body.estimated_cost === null
      ? null : Number(req.body.estimated_cost);
    const numericField = field => req.body[field] === '' || req.body[field] === undefined || req.body[field] === null ? null : Number(req.body[field]);
    const patientWeight = numericField('patient_weight');
    const temperature = numericField('temperature');
    const heartRate = numericField('heart_rate');
    const respiratoryRate = numericField('respiratory_rate');
    const estimatedAddOns = numericField('estimated_add_ons') ?? 0;
    const authorizedLimit = numericField('authorized_limit');
    const admittedAt = req.body.admitted_at ? new Date(req.body.admitted_at) : new Date();
    const urgencyLevel = String(req.body.urgency_level || 'Normal').trim();
    const presentingComplaint = String(req.body.presenting_complaint || '').trim();
    if (!Number.isInteger(petId) || petId < 1 || !reason || !ward || !presentingComplaint || Number.isNaN(admittedAt.getTime())) {
      return res.status(422).json({ error: 'Patient, admission reason, presenting complaint, ward/cage, and a valid admission date are required.' });
    }
    if (!['pending', 'obtained', 'declined', 'emergency'].includes(consentStatus)
      || !['Normal', 'Urgent', 'Emergency'].includes(urgencyLevel)
      || [estimatedCost, patientWeight, temperature, heartRate, respiratoryRate, estimatedAddOns, authorizedLimit].some(value => value !== null && (!Number.isFinite(value) || value < 0))) {
      return res.status(422).json({ error: 'Enter valid admission details and non-negative clinical and estimate values.' });
    }
    const pet = await db.query('SELECT id FROM pets WHERE id=$1 AND clinic_id=$2', [petId, clinicId]);
    if (!pet.rows.length) return res.status(404).json({ error: 'Patient not found in this clinic.' });
    let planId = req.body.treatment_plan_id ? Number.parseInt(req.body.treatment_plan_id, 10) : null;
    if (planId) {
      const plan = await db.query('SELECT id FROM treatment_plans WHERE id=$1 AND clinic_id=$2 AND pet_id=$3 AND archived=false', [planId, clinicId, petId]);
      if (!plan.rows.length) return res.status(422).json({ error: 'Choose an active treatment plan for this patient.' });
    }
    const doctorId = req.body.attending_veterinarian_id ? Number.parseInt(req.body.attending_veterinarian_id, 10) : null;
    if (doctorId) {
      const doctor = await db.query(
        `SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
         WHERE u.id=$1 AND u.clinic_id=$2 AND u.is_active=true
           AND lower(replace(replace(r.name, ' ', '_'), '-', '_')) IN ('doctor','veterinarian','assistant_doctor')`,
        [doctorId, clinicId]
      );
      if (!doctor.rows.length) return res.status(422).json({ error: 'Choose a valid attending veterinarian.' });
    }
    const result = await db.query(
      `WITH saved_stay AS (
        INSERT INTO clinic_inpatient_stays
        (clinic_id, pet_id, ward, admitted_at, admission_reason, initial_assessment, attending_veterinarian_id,
         treatment_plan_id, expected_discharge_at, admitted_by, consent_status, consent_notes, estimated_cost,
         urgency_level, presenting_complaint, provisional_diagnosis, patient_weight, temperature, heart_rate,
         respiratory_rate, physical_notes, known_allergies, relevant_medical_history, estimated_add_ons, authorized_limit)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
       RETURNING id, clinic_id, pet_id, status
      ), recorded_audit AS (
        INSERT INTO audit_trail(user_id, action, table_name, record_id, new_data)
        SELECT $10, 'create', 'clinic_inpatient_stays', id, to_jsonb(saved_stay) FROM saved_stay
      )
      SELECT id FROM saved_stay`,
      [clinicId, petId, ward, admittedAt.toISOString(), reason, String(req.body.initial_assessment || '').trim() || null,
        doctorId, planId, req.body.expected_discharge_at || null, req.user?.id || null, consentStatus,
        String(req.body.consent_notes || '').trim() || null, estimatedCost, urgencyLevel, presentingComplaint,
        String(req.body.provisional_diagnosis || '').trim() || null, patientWeight, temperature, heartRate, respiratoryRate,
        String(req.body.physical_notes || '').trim() || null, String(req.body.known_allergies || '').trim() || null,
        String(req.body.relevant_medical_history || '').trim() || null, estimatedAddOns, authorizedLimit]
    );
    return res.status(201).json({ id: result.rows[0].id });
  } catch (error) {
    return next(error);
  }
};

exports.listInpatientStays = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = req.query.pet_id == null ? null : Number(req.query.pet_id);
    if (petId !== null && (!Number.isInteger(petId) || petId < 1 || petId > 2147483647)) {
      return res.status(400).json({ error: 'A valid pet_id is required.' });
    }
    const result = await db.query(
      `SELECT s.id, s.pet_id, s.appointment_id, s.admitted_on, s.admitted_at, s.last_charged_on,
              s.status, s.discharged_at, s.daily_price, p.name AS pet, c.name AS owner,
              cat.name AS service_name, s.ward, s.admission_reason, s.initial_assessment,
              s.attending_veterinarian_id, vet.name AS veterinarian, s.treatment_plan_id,
              tp.title AS treatment_plan_title, tp.status AS treatment_plan_status,
              tp.steps AS treatment_plan_steps, tp.follow_up AS treatment_plan_follow_up,
              tp.monitoring AS treatment_plan_monitoring, tp.clinical_updates AS treatment_plan_clinical_updates,
              COALESCE(rx.medications, '[]'::jsonb) AS treatment_plan_medications,
              s.expected_discharge_at, s.discharge_assessment, s.home_instructions,
              s.outstanding_concerns, s.follow_up_recommendations,
              s.consent_status, s.consent_notes, s.estimated_cost, s.urgency_level, s.presenting_complaint,
              s.provisional_diagnosis, s.patient_weight, s.temperature, s.heart_rate, s.respiratory_rate,
              s.physical_notes, s.known_allergies, s.relevant_medical_history, s.estimated_add_ons, s.authorized_limit
       FROM clinic_inpatient_stays s
       JOIN pets p ON p.id=s.pet_id
       LEFT JOIN appointments a ON a.id=s.appointment_id
       LEFT JOIN clients c ON c.id=COALESCE(a.client_id, p.client_id)
       LEFT JOIN clinic_billing_catalog cat ON cat.id=s.catalog_item_id
       LEFT JOIN users vet ON vet.id=s.attending_veterinarian_id
       LEFT JOIN treatment_plans tp ON tp.id=s.treatment_plan_id AND tp.clinic_id=s.clinic_id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
           'id', pr.id, 'medication', pr.medication, 'dosage', pr.dosage,
           'route', pr.route, 'frequency', pr.frequency, 'start_date', pr.start_date,
           'end_date', pr.end_date, 'instructions', pr.instructions, 'status', pr.status
         ) ORDER BY pr.issued_at DESC) AS medications
         FROM prescriptions pr
         WHERE pr.clinic_id=s.clinic_id
           AND COALESCE(pr.archived, false)=false
           AND (
             pr.inpatient_stay_id=s.id
             OR (tp.id IS NOT NULL AND pr.treatment_plan_id=tp.id)
             OR (
               tp.id IS NULL AND pr.pet_id=s.pet_id AND pr.treatment_plan_id IS NULL
               AND pr.inpatient_stay_id IS NULL
               AND pr.issued_at >= COALESCE(s.admitted_at, s.admitted_on::timestamp)
               AND pr.issued_at <= COALESCE(s.discharged_at, now())
             )
           )
       ) rx ON true
       WHERE s.clinic_id=$1
         AND ($2::integer IS NULL OR s.pet_id = $2)
       ORDER BY CASE WHEN s.status='active' THEN 0 ELSE 1 END, s.admitted_on DESC`,
      [clinicId, petId]
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
};

exports.getInpatientCare = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const stayId = Number.parseInt(req.params.id, 10);
    const stay = await db.query('SELECT id FROM clinic_inpatient_stays WHERE id=$1 AND clinic_id=$2', [stayId, clinicId]);
    if (!stay.rows.length) return res.status(404).json({ error: 'Inpatient stay not found.' });
    const [observations, medications, attachments] = await Promise.all([
      db.query(`SELECT o.*, u.name AS recorded_by_name FROM clinic_inpatient_observations o
        LEFT JOIN users u ON u.id=o.recorded_by WHERE o.stay_id=$1 ORDER BY o.observed_at DESC`, [stayId]),
      db.query(`SELECT m.*, u.name AS recorded_by_name FROM clinic_inpatient_medication_administrations m
        LEFT JOIN users u ON u.id=m.recorded_by WHERE m.stay_id=$1 ORDER BY m.event_at DESC`, [stayId]),
      db.query(`SELECT id, filename, content_type, uploaded_at FROM attachments
        WHERE clinic_id=$1 AND owner_table='clinic_inpatient_stays' AND owner_id=$2
          AND metadata->>'source'='inpatient_attachment'
        ORDER BY uploaded_at DESC, id DESC`, [clinicId, stayId]),
    ]);
    return res.json({ observations: observations.rows, medications: medications.rows, attachments: attachments.rows });
  } catch (error) {
    return next(error);
  }
};

exports.uploadInpatientAttachment = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageClinicalRecords(req.user?.role)) return res.status(403).json({ error: 'Clinical staff access is required to upload inpatient attachments.' });
    const stayId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(stayId) || stayId < 1) return res.status(400).json({ error: 'Invalid inpatient stay ID.' });
    const stay = await db.query('SELECT id FROM clinic_inpatient_stays WHERE id=$1 AND clinic_id=$2', [stayId, clinicId]);
    if (!stay.rows.length) return res.status(404).json({ error: 'Inpatient stay not found.' });

    const filename = String(req.body.filename || '').trim().replace(/[\\/\r\n]/g, '_').slice(0, 255);
    const contentType = String(req.body.content_type || '').trim().toLowerCase();
    const data = String(req.body.data || '');
    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
    const prefix = `data:${contentType};base64,`;
    if (!filename || !allowedTypes.includes(contentType) || !data.startsWith(prefix)) {
      return res.status(422).json({ error: 'Upload a PDF, JPG, or PNG inpatient attachment.' });
    }
    const encoded = data.slice(prefix.length);
    if (!encoded || encoded.length > 5_600_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
      return res.status(413).json({ error: 'Inpatient attachments must be 4 MB or smaller.' });
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length || bytes.length > 4_194_304) return res.status(413).json({ error: 'Inpatient attachments must be 4 MB or smaller.' });
    const validSignature = contentType === 'application/pdf' ? bytes.subarray(0, 5).toString() === '%PDF-'
      : contentType === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!validSignature) return res.status(422).json({ error: 'The uploaded file does not match its selected format.' });

    const saved = await db.query(
      `INSERT INTO attachments (clinic_id, owner_table, owner_id, filename, content_type, url, metadata)
       VALUES ($1, 'clinic_inpatient_stays', $2, $3, $4, $5, $6::jsonb)
       RETURNING id, filename, content_type, uploaded_at`,
      [clinicId, stayId, filename, contentType, data, JSON.stringify({ source: 'inpatient_attachment', uploaded_by: req.user.id })]
    );
    await logAudit({ user_id: req.user.id, role: req.user.role, action: 'upload_attachment', table_name: 'clinic_inpatient_stays', record_id: stayId, reason: 'Inpatient attachment uploaded.', ip_address: req.ip || req.connection.remoteAddress });
    return res.status(201).json(saved.rows[0]);
  } catch (error) {
    return next(error);
  }
};

exports.createInpatientObservation = async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageClinicalRecords(req.user?.role)) return res.status(403).json({ error: 'Clinical staff access is required to record inpatient observations.' });
    const stayId = Number.parseInt(req.params.id, 10);
    const progress = String(req.body.clinical_progress || '').trim();
    if (!progress) return res.status(422).json({ error: 'Enter clinical progress for this observation.' });
    const observedAt = req.body.observed_at ? new Date(req.body.observed_at) : new Date();
    if (!Number.isInteger(stayId) || stayId < 1 || Number.isNaN(observedAt.getTime()) || observedAt > new Date()) {
      return res.status(422).json({ error: 'Enter a valid observation date and time that is not in the future.' });
    }
    const numericField = field => req.body[field] === '' || req.body[field] === undefined || req.body[field] === null
      ? null
      : Number(req.body[field]);
    const temperature = numericField('temperature');
    const weight = numericField('weight');
    const heartRate = numericField('heart_rate');
    const respiratoryRate = numericField('respiratory_rate');
    if ([temperature, weight, heartRate, respiratoryRate].some(value => value !== null && (!Number.isFinite(value) || value < 0))
      || [heartRate, respiratoryRate].some(value => value !== null && !Number.isInteger(value))) {
      return res.status(422).json({ error: 'Enter valid non-negative clinical measurements; heart and respiratory rates must be whole numbers.' });
    }
    const followUpAction = String(req.body.follow_up_action || '').trim();
    await client.query('BEGIN');
    const stayResult = await client.query(
      "SELECT id, pet_id, treatment_plan_id FROM clinic_inpatient_stays WHERE id=$1 AND clinic_id=$2 AND status='active'",
      [stayId, clinicId]
    );
    if (!stayResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active inpatient stay not found.' });
    }
    const stay = stayResult.rows[0];
    let planMonitoring = null;
    if (stay.treatment_plan_id) {
      const planResult = await client.query(
        'SELECT monitoring FROM treatment_plans WHERE id=$1 AND pet_id=$2 AND clinic_id=$3 FOR UPDATE',
        [stay.treatment_plan_id, stay.pet_id, clinicId]
      );
      if (!planResult.rows.length) throw new Error('The linked treatment plan could not be found for this inpatient stay.');
      planMonitoring = planResult.rows[0].monitoring;
    }
    const activeStay = await client.query(
      "SELECT id FROM clinic_inpatient_stays WHERE id=$1 AND clinic_id=$2 AND status='active' FOR UPDATE",
      [stayId, clinicId]
    );
    if (!activeStay.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active inpatient stay not found.' });
    }
    const authorResult = await client.query('SELECT name FROM users WHERE id=$1 AND clinic_id=$2', [req.user?.id || null, clinicId]);
    const author = authorResult.rows[0]?.name || 'Clinic staff';
    const observationResult = await client.query(
      `INSERT INTO clinic_inpatient_observations
        (stay_id, recorded_by, observed_at, temperature, weight, heart_rate, respiratory_rate, hydration, appetite, pain_assessment, clinical_progress, follow_up_action)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [stayId, req.user?.id || null, observedAt.toISOString(), temperature, weight, heartRate, respiratoryRate,
        String(req.body.hydration || '').trim() || null, String(req.body.appetite || '').trim() || null,
        String(req.body.pain_assessment || '').trim() || null, progress, followUpAction || null]
    );
    const observation = observationResult.rows[0];
    await writeClinicalAudit(client, req, 'create', 'clinic_inpatient_observations', observation.id, observation);
    if (stay.treatment_plan_id) {
      const currentMonitoring = planMonitoring && typeof planMonitoring === 'object'
        ? planMonitoring
        : {};
      const priorObservations = Array.isArray(currentMonitoring.observations) ? currentMonitoring.observations : [];
      const text = [progress, followUpAction ? `Follow-up action: ${followUpAction}` : ''].filter(Boolean).join('\n');
      const planObservation = {
        date: observedAt.toISOString(),
        author,
        text,
        temperature: temperature === null ? '' : String(temperature),
        weight: weight === null ? '' : String(weight),
        heart_rate: heartRate === null ? '' : String(heartRate),
        respiratory_rate: respiratoryRate === null ? '' : String(respiratoryRate),
        hydration: String(req.body.hydration || '').trim(),
        appetite: String(req.body.appetite || '').trim(),
        pain_assessment: String(req.body.pain_assessment || '').trim(),
        followUpAction,
      };
      const updatedMonitoring = {
        ...currentMonitoring,
        ...Object.fromEntries([
          ['temperature', planObservation.temperature],
          ['weight', planObservation.weight],
          ['heart_rate', planObservation.heart_rate],
          ['respiratory_rate', planObservation.respiratory_rate],
          ['hydration', planObservation.hydration],
          ['appetite', planObservation.appetite],
          ['pain_assessment', planObservation.pain_assessment],
        ].filter(([, value]) => value)),
        lastUpdatedAt: observedAt.toISOString(),
        latestObservation: text,
        observations: [planObservation, ...priorObservations].slice(0, 100),
      };
      const updatedPlan = await client.query(
        'UPDATE treatment_plans SET monitoring=$1::jsonb, updated_at=now() WHERE id=$2 AND clinic_id=$3 RETURNING id, monitoring',
        [JSON.stringify(updatedMonitoring), stay.treatment_plan_id, clinicId]
      );
      await writeClinicalAudit(client, req, 'update', 'treatment_plans', stay.treatment_plan_id, updatedPlan.rows[0]);
    }
    await client.query('COMMIT');
    return res.status(201).json(observation);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    if (client) client.release();
  }
};

exports.createInpatientMedicationAdministration = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageClinicalRecords(req.user?.role)) return res.status(403).json({ error: 'Clinical staff access is required to record medication events.' });
    const stayId = Number.parseInt(req.params.id, 10);
    const medication = String(req.body.medication || '').trim();
    const status = String(req.body.status || '').trim().toLowerCase();
    if (!medication || !['administered', 'missed', 'withheld', 'delayed'].includes(status)) {
      return res.status(422).json({ error: 'Medication and a valid administration status are required.' });
    }
    const validStay = await db.query("SELECT id FROM clinic_inpatient_stays WHERE id=$1 AND clinic_id=$2 AND status='active'", [stayId, clinicId]);
    if (!validStay.rows.length) return res.status(404).json({ error: 'Active inpatient stay not found.' });
    if (req.body.prescription_id) {
      const prescription = await db.query(
        `SELECT rx.id FROM prescriptions rx JOIN clinic_inpatient_stays s ON s.pet_id=rx.pet_id AND s.clinic_id=rx.clinic_id
         WHERE rx.id=$1 AND s.id=$2 AND rx.clinic_id=$3`,
        [req.body.prescription_id, stayId, clinicId]
      );
      if (!prescription.rows.length) return res.status(422).json({ error: 'Medication prescription does not belong to this patient and clinic.' });
    }
    const result = await db.query(
      `INSERT INTO clinic_inpatient_medication_administrations
        (stay_id, prescription_id, medication, dose, status, event_at, recorded_by, notes)
       VALUES ($1,$2,$3,$4,$5,COALESCE($6::timestamptz,now()),$7,$8) RETURNING *`,
      [stayId, req.body.prescription_id || null, medication, String(req.body.dose || '').trim() || null,
        status, req.body.event_at || null, req.user?.id || null, String(req.body.notes || '').trim() || null]
    );
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    return next(error);
  }
};

exports.dischargeInpatientStay = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageClinicalRecords(req.user?.role)) return res.status(403).json({ error: 'Clinical staff access is required to discharge a patient.' });
    const stayId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(stayId) || stayId < 1) return res.status(400).json({ error: 'Invalid inpatient stay ID.' });
    const dischargeAssessment = String(req.body.discharge_assessment || '').trim();
    const homeInstructions = String(req.body.home_instructions || '').trim();
    if (!dischargeAssessment) return res.status(422).json({ error: 'Enter a discharge assessment before discharging this patient.' });
    await exports.accrueInpatientCharges(clinicId);
    await client.query('BEGIN');
    const stay = await client.query(
      `UPDATE clinic_inpatient_stays
       SET status='discharged', discharged_at=COALESCE($3::timestamptz,now()),
           discharge_assessment=$4, home_instructions=$5,
           outstanding_concerns=$6, follow_up_recommendations=$7, updated_at=now()
       WHERE id=$1 AND clinic_id=$2 AND status='active'
       RETURNING id, status, discharged_at, discharge_assessment, home_instructions,
                 outstanding_concerns, follow_up_recommendations`,
      [stayId, clinicId, req.body.discharged_at || null, dischargeAssessment, homeInstructions || null,
        String(req.body.outstanding_concerns || '').trim() || null,
        String(req.body.follow_up_recommendations || '').trim() || null]
    );
    if (!stay.rows.length) {
      await client.query('ROLLBACK');
      const exists = await db.query('SELECT id FROM clinic_inpatient_stays WHERE id=$1 AND clinic_id=$2', [stayId, clinicId]);
      return res.status(exists.rows.length ? 409 : 404).json({
        error: exists.rows.length ? 'This inpatient stay has already been discharged.' : 'Inpatient stay not found.',
      });
    }
    await writeClinicalAudit(client, req, 'discharge', 'clinic_inpatient_stays', stayId, {
      clinic_id: clinicId,
      status: stay.rows[0].status,
      discharged_at: stay.rows[0].discharged_at,
    });
    await client.query('COMMIT');
    return res.json(stay.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
};

exports.listInvoices = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;

    await exports.accrueInpatientCharges(clinicId);
    const result = await db.query(
      `SELECT i.id,
              i.status,
              i.currency,
              i.subtotal,
              i.tax,
              i.total,
              i.issued_at,
              i.paid_at,
              i.appointment_id,
              i.consultation_id,
              i.metadata,
              COALESCE(i.metadata->'invoice_clinical_summary', jsonb_build_object(
                'chiefComplaint', COALESCE(co.notes->'chiefComplaint', to_jsonb(a.reason), invoice_lab.metadata->'indication'),
                'diagnosis', co.notes->'diagnosis',
                'clinicalFindings', COALESCE(co.notes->'clinicalFindings', invoice_lab.results->'summary', invoice_lab.metadata->'interpretation'),
                'treatment', co.notes->'treatment',
                'medications', co.notes->'medications',
                'vaccinations', co.notes->'vaccinations',
                'labTests', COALESCE(co.notes->'labTests', to_jsonb(invoice_lab.test_name)),
                'followUpInstructions', co.notes->'followUpInstructions',
                'plan', COALESCE(co.notes->'plan', co.notes->'followUpInstructions')
              )) AS consultation_notes,
              co.completed_at AS consultation_completed_at,
              COALESCE(
                u.name,
                appointment_vet.name,
                lab_appointment_vet.name,
                NULLIF(invoice_lab.metadata->>'requestedBy', ''),
                NULLIF(invoice_lab.metadata->>'requested_by', ''),
                NULLIF(invoice_lab.metadata->>'createdBy', ''),
                NULLIF(invoice_lab.metadata->>'lastUpdatedBy', '')
              ) AS doctor,
              COALESCE(a.pet_id,
                (SELECT s.pet_id FROM clinic_inpatient_stays s WHERE s.invoice_id = i.id ORDER BY s.id DESC LIMIT 1),
                CASE WHEN i.metadata->>'pet_id' ~ '^[0-9]+$' THEN (i.metadata->>'pet_id')::integer END
              ) AS pet_id,
              p.species,
              p.breed,
              p.sex::text AS pet_sex,
              p.birth_date,
              p.metadata->>'weight' AS pet_weight,
              a.reason AS appointment_reason,
              a.status::text AS appointment_status,
              a.start_time AS visit_date,
              COALESCE(a.notes->>'service_category', a.workflow_type, invoice_lab.metadata->>'testType') AS appointment_type,
              invoice_lab.test_name AS lab_test_name,
              invoice_lab.metadata->>'indication' AS lab_indication,
              invoice_lab.metadata->>'status' AS lab_status,
              pet_photo.id AS pet_photo_attachment_id,
              COALESCE((SELECT SUM(pay.amount) FROM payments pay WHERE pay.invoice_id = i.id), 0) AS amount_paid,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'id', ii.id, 'description', ii.description, 'unit_price', ii.unit_price,
                  'quantity', ii.quantity, 'line_total', ii.line_total, 'item_type', ii.item_type
                ) ORDER BY ii.id)
                FROM invoice_items ii WHERE ii.invoice_id=i.id
              ), '[]'::json) AS items,
              COALESCE(report_attachments.items, '[]'::json) AS attachments,
              c.name AS owner,
              c.phone AS owner_phone,
              p.name AS pet
       FROM invoices i
       LEFT JOIN consultations co ON co.id = i.consultation_id
       LEFT JOIN users u ON u.id = co.doctor_id
       LEFT JOIN clients c ON i.client_id = c.id
       LEFT JOIN appointments a ON i.appointment_id = a.id
       LEFT JOIN users appointment_vet ON appointment_vet.id = a.practitioner_id
       LEFT JOIN pets p ON p.id = COALESCE(a.pet_id,
         (SELECT s.pet_id FROM clinic_inpatient_stays s WHERE s.invoice_id = i.id ORDER BY s.id DESC LIMIT 1),
         CASE WHEN i.metadata->>'pet_id' ~ '^[0-9]+$' THEN (i.metadata->>'pet_id')::integer END)
       LEFT JOIN lab_results invoice_lab
         ON invoice_lab.clinic_id=i.clinic_id
        AND invoice_lab.id=CASE WHEN i.metadata->>'lab_test_id' ~ '^[0-9]+$'
          THEN (i.metadata->>'lab_test_id')::integer END
       LEFT JOIN appointments lab_appointment
         ON lab_appointment.clinic_id=i.clinic_id
        AND lab_appointment.id::text=COALESCE(invoice_lab.metadata->>'appointment_id', invoice_lab.metadata->>'appointmentId')
       LEFT JOIN users lab_appointment_vet ON lab_appointment_vet.id=lab_appointment.practitioner_id
       LEFT JOIN LATERAL (
         SELECT profile.id
         FROM attachments profile
         WHERE profile.clinic_id=i.clinic_id
           AND profile.owner_table='pets'
           AND profile.owner_id=p.id
           AND profile.metadata->>'source'='pet_profile_photo'
         ORDER BY profile.uploaded_at DESC, profile.id DESC
         LIMIT 1
       ) pet_photo ON true
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object(
           'id', att.id,
           'filename', att.filename,
           'content_type', att.content_type,
           'uploaded_at', att.uploaded_at,
           'downloadEndpoint', '/clinic-records/attachments/' || att.id || '/content'
         ) ORDER BY att.uploaded_at DESC, att.id DESC) AS items
         FROM attachments att
         WHERE att.clinic_id=i.clinic_id AND NOT (COALESCE(i.metadata->'hidden_invoice_attachment_ids','[]'::jsonb) @> to_jsonb(att.id)) AND (
           (att.owner_table='invoices' AND att.owner_id=i.id AND att.metadata->>'source'='invoice_attachment') OR
           (att.owner_table='lab_results' AND att.metadata->>'source'='lab_result_report'
             AND EXISTS(SELECT 1 FROM lab_results lr WHERE lr.id=att.owner_id AND lr.clinic_id=i.clinic_id
               AND (lr.id::text=i.metadata->>'lab_test_id' OR lr.metadata->>'appointment_id'=COALESCE(i.appointment_id,co.appointment_id)::text)))
           OR (att.owner_table='vaccinations' AND att.metadata->>'source'='vaccination_sticker'
             AND EXISTS(SELECT 1 FROM vaccinations v WHERE v.id=att.owner_id AND v.clinic_id=i.clinic_id
               AND v.sticker_attachment_id=att.id AND COALESCE(v.archived,false)=false
               AND v.appointment_id=COALESCE(i.appointment_id,co.appointment_id)))
           OR (att.owner_table='clinic_inpatient_stays' AND att.metadata->>'source'='inpatient_attachment'
             AND EXISTS(SELECT 1 FROM clinic_inpatient_stays stay WHERE stay.id=att.owner_id AND stay.clinic_id=i.clinic_id AND stay.invoice_id=i.id))
         )
       ) report_attachments ON true
       WHERE i.clinic_id = $1
         AND ($2::boolean = false OR i.metadata->>'sent_to_reception' = 'true')
       ORDER BY i.issued_at DESC`,
      [clinicId, req.query.sent_to_reception === 'true']
    );

    res.json(result.rows.map(invoice=>({...invoice,...(invoice.metadata?.billing_visit_details || {})})));
  } catch (e) {
    next(e);
  }
};

exports.sendInvoiceToReception = async (req, res, next) => {
  if (!canManageClinicalRecords(req.user?.role)) {
    return res.status(403).json({ error: 'Clinical staff access is required to send an invoice to reception.' });
  }
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const invoiceId = Number(req.params.id);
    if (!Number.isInteger(invoiceId) || invoiceId < 1) return res.status(400).json({ error: 'A valid invoice id is required.' });
    const result = await db.query(
      `UPDATE invoices
       SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
         'sent_to_reception', true,
         'sent_to_reception_at', COALESCE(metadata->>'sent_to_reception_at', now()::text),
         'sent_to_reception_by', COALESCE(metadata->>'sent_to_reception_by', $3::text)
       ), updated_at=now()
       WHERE id=$1 AND clinic_id=$2 AND status <> 'void'
       RETURNING id, clinic_id, status, total, issued_at, metadata`,
      [invoiceId, clinicId, req.user?.id || null]
    );
    if (!result.rows.length) {
      const exists = await db.query('SELECT id, status FROM invoices WHERE id=$1 AND clinic_id=$2', [invoiceId, clinicId]);
      if (!exists.rows.length) return res.status(404).json({ error: 'Invoice not found for this clinic.' });
      return res.status(409).json({ error: 'A void invoice cannot be sent to reception.' });
    }
    await logAudit({
      user_id: req.user?.id, role: req.user?.role, action: 'send_invoice_to_reception',
      table_name: 'invoices', record_id: invoiceId, new_data: result.rows[0],
      reason: 'Clinic staff sent an invoice to the receptionist billing queue.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    publishClinicEvent(clinicId, 'billing');
    return res.json(result.rows[0]);
  } catch (error) {
    return next(error);
  }
};

exports.listPayments = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const { invoice_id: rawInvoiceId } = req.query;
    const invoiceId = rawInvoiceId === undefined ? null : Number(rawInvoiceId);
    if (rawInvoiceId !== undefined && (typeof rawInvoiceId !== 'string' || !/^\d+$/.test(rawInvoiceId) || !Number.isSafeInteger(invoiceId) || invoiceId < 1 || invoiceId > 2147483647)) {
      return res.status(400).json({ error: 'A valid invoice_id is required.' });
    }

    const result = await db.query(
      `SELECT pay.id,
              pay.invoice_id,
              pay.amount,
              pay.method,
              pay.reference,
              pay.paid_at,
              pay.metadata,
              i.status AS invoice_status,
              c.name AS owner,
              p.name AS pet
       FROM payments pay
       LEFT JOIN invoices i ON pay.invoice_id = i.id
       LEFT JOIN appointments a ON i.appointment_id = a.id
       LEFT JOIN pets p ON p.id = COALESCE(a.pet_id,
         (SELECT s.pet_id FROM clinic_inpatient_stays s WHERE s.invoice_id=i.id ORDER BY s.id DESC LIMIT 1),
         CASE WHEN i.metadata->>'pet_id' ~ '^[0-9]+$' THEN (i.metadata->>'pet_id')::integer END)
       LEFT JOIN clients c ON i.client_id = c.id
       WHERE pay.clinic_id = $1
         AND ($2::integer IS NULL OR (pay.invoice_id = $2 AND i.clinic_id = $1))
       ORDER BY pay.paid_at DESC`,
      [clinicId, invoiceId]
    );

    res.json(result.rows);
  } catch (e) {
    next(e);
  }
};

exports.createInvoicePayment = async (req, res, next) => {
  if (!hasPermission(req.user, 'Process Payment')) {
    return res.status(403).json({ error: 'Payment processing permission is required.' });
  }
  const client = await db.pool.connect();
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const invoiceId = Number(req.params.id);
    const amount = Number(req.body.amount);
    const method = String(req.body.method || '').trim().toLowerCase();
    const allowedMethods = new Set(['cash', 'card', 'transfer', 'cheque', 'other']);
    const paymentChannel = String(req.body.payment_channel || '').trim().toLowerCase();
    const paymentChannelMethods = {
      cash: 'cash',
      qr_ph: 'transfer',
      gcash: 'transfer',
      maya: 'transfer',
      credit_card: 'card',
      debit_card: 'card',
      bank_transfer: 'transfer',
    };
    const reference = String(req.body.reference || '').trim().slice(0, 200) || null;
    const paymentNotes = String(req.body.notes || '').trim();
    const paidAt = req.body.paid_at ? new Date(req.body.paid_at) : null;
    if (paymentNotes.length > 2000 || (paidAt && (Number.isNaN(paidAt.getTime()) || paidAt.getTime() > Date.now() + 60000))) {
      return res.status(400).json({ error: 'Enter a valid payment date that is not in the future and notes up to 2000 characters.' });
    }
    if (!Number.isInteger(invoiceId) || invoiceId < 1 || !Number.isFinite(amount) || amount <= 0 || !allowedMethods.has(method)) {
      return res.status(400).json({ error: 'Enter a valid payment amount and payment method.' });
    }
    if (paymentChannel && paymentChannelMethods[paymentChannel] !== method) {
      return res.status(400).json({ error: 'The payment channel does not match the selected payment method.' });
    }

    await client.query('BEGIN');
    const invoiceResult = await client.query(
      `SELECT id, total, status, metadata FROM invoices
       WHERE id=$1 AND clinic_id=$2 FOR UPDATE`,
      [invoiceId, clinicId]
    );
    const invoice = invoiceResult.rows[0];
    if (!invoice) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Invoice not found for this clinic.' });
    }
    if (invoice.metadata?.void_request_status === 'pending') {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'This invoice is awaiting the doctor?s void decision and cannot accept payment.'});
    }
    if (invoice.status === 'void') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'A void invoice cannot accept a payment.' });
    }
    if (invoice.metadata?.billing_review_status === 'returned') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This bill needs correction before a payment can be recorded.' });
    }
    const paidResult = await client.query(
      'SELECT COALESCE(SUM(amount),0)::numeric(12,2) AS paid FROM payments WHERE invoice_id=$1 AND clinic_id=$2',
      [invoiceId, clinicId]
    );
    const balance = Math.max(0, Number(invoice.total) - Number(paidResult.rows[0].paid));
    if (balance <= 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This invoice has no remaining balance.' });
    }
    if (amount - balance > 0.005) {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: `Payment exceeds the remaining balance of ${balance.toFixed(2)}.` });
    }
    const paymentResult = await client.query(
      `INSERT INTO payments (clinic_id, invoice_id, amount, method, reference, metadata, paid_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,COALESCE($7::timestamptz,now()))
       RETURNING id, clinic_id, invoice_id, amount, method, reference, paid_at, metadata`,
      [clinicId, invoiceId, amount.toFixed(2), method, reference, JSON.stringify({
        recorded_by: req.user?.id || null,
        ...(paymentChannel ? { payment_channel: paymentChannel } : {}),
        ...(paymentNotes ? { notes: paymentNotes } : {}),
      }), paidAt ? paidAt.toISOString() : null]
    );
    const newPaid = Number(paidResult.rows[0].paid) + amount;
    const updatedInvoiceResult = await client.query(
      `UPDATE invoices SET status=CASE WHEN $2 >= total - 0.005 THEN 'paid'::invoice_status ELSE 'issued'::invoice_status END,
         paid_at=CASE WHEN $2 >= total - 0.005 THEN COALESCE($4::timestamptz,now()) ELSE NULL END, updated_at=now()
       WHERE id=$1 AND clinic_id=$3
       RETURNING id, status, total, paid_at`,
      [invoiceId, newPaid, clinicId, paidAt ? paidAt.toISOString() : null]
    );
    await client.query('COMMIT');
    await logAudit({
      user_id: req.user?.id, role: req.user?.role, action: 'record_invoice_payment',
      table_name: 'payments', record_id: paymentResult.rows[0].id,
      new_data: { ...paymentResult.rows[0], invoice: updatedInvoiceResult.rows[0] },
      reason: 'Receptionist recorded an invoice payment.', ip_address: req.ip || req.connection.remoteAddress,
    });
    publishClinicEvent(clinicId, 'billing');
    return res.status(201).json({ payment: paymentResult.rows[0], invoice: updatedInvoiceResult.rows[0], amount_paid: newPaid });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
};

exports.listReminders = require('./reminderController').list;

const canShareOwnerRecords = (role) => [
  'doctor',
  'assistant_doctor',
  'veterinarian',
  'clinic_owner',
  'super_admin',
].includes(String(role || '').trim().toLowerCase().replace(/[\s-]+/g, '_'));

exports.listShareablePetRecords = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canShareOwnerRecords(req.user && req.user.role)) {
      return res.status(403).json({ error: 'Only clinical staff can prepare records to share with an owner.' });
    }

    const petName = String(req.query.pet_name || '').trim();
    const ownerEmail = String(req.query.owner_email || '').trim().toLowerCase();
    if (!petName || !ownerEmail) {
      return res.status(422).json({ error: 'Pet name and owner email are required to find the clinic record.' });
    }

    const petResult = await db.query(
      `SELECT p.id, p.name, p.metadata, c.id AS client_id, c.name AS owner, c.email
       FROM pets p
       JOIN clients c ON c.id = p.client_id AND c.clinic_id = p.clinic_id
       WHERE p.clinic_id = $1
         AND LOWER(TRIM(p.name)) = LOWER($2)
         AND LOWER(TRIM(c.email)) = LOWER($3)
         AND COALESCE((p.metadata->>'archived')::boolean, false) = false
       ORDER BY p.id`,
      [clinicId, petName, ownerEmail]
    );
    if (!petResult.rows.length) {
      return res.status(404).json({ error: 'No clinic patient matches this pet name and owner email. Verify the patient and owner records first.' });
    }
    if (petResult.rows.length > 1) {
      return res.status(409).json({ error: 'More than one clinic patient matches these details. Update the patient record so the owner can be identified unambiguously.' });
    }

    const pet = petResult.rows[0];
    const [visits, vaccinations, medications] = await Promise.all([
      db.query(
        `SELECT id, reason, status, start_time, practitioner_id
         FROM appointments
         WHERE clinic_id = $1 AND pet_id = $2 AND COALESCE(archived, false) = false
           AND status = 'completed'
         ORDER BY start_time DESC NULLS LAST, id DESC`,
        [clinicId, pet.id]
      ),
      db.query(
        `SELECT v.id, v.vaccine_name, v.date_given, v.next_due, v.dose,
                v.manufacturer, v.batch_number, v.administered_by,
                v.verified, v.verified_at, verifier.name AS verified_by_name
         FROM vaccinations v
         LEFT JOIN users verifier ON verifier.id = v.verified_by
         WHERE v.clinic_id = $1 AND v.pet_id = $2 AND COALESCE(v.archived, false) = false
         ORDER BY v.date_given DESC NULLS LAST, v.id DESC`,
        [clinicId, pet.id]
      ),
      db.query(
        `SELECT id, medication, dosage, instructions, status, issued_at
         FROM prescriptions
         WHERE clinic_id = $1 AND pet_id = $2 AND COALESCE(archived, false) = false
         ORDER BY issued_at DESC NULLS LAST, id DESC`,
        [clinicId, pet.id]
      ),
    ]);

    const vaccinationShares = new Map(
      (Array.isArray(pet.metadata?.owner_shared_records) ? pet.metadata.owner_shared_records : [])
        .flatMap(share => (Array.isArray(share.records) ? share.records : [])
          .filter(item => item.type === 'vaccine')
          .map(item => [item.id, share]))
    );
    const records = [
      ...visits.rows.map((row) => ({
        id: `visit:${row.id}`,
        type: 'visit',
        category: 'Visit',
        title: row.reason || 'Clinic visit',
        detail: `Visit · ${row.status}`,
        date: row.start_time,
      })),
      ...vaccinations.rows.map((row) => ({
        id: `vaccine:${row.id}`,
        type: 'vaccine',
        category: 'Vaccine',
        title: row.vaccine_name,
        detail: [
          'Vaccination',
          row.dose,
          row.manufacturer,
          row.batch_number ? `Lot ${row.batch_number}` : null,
          row.next_due ? `Next due ${new Date(row.next_due).toLocaleDateString()}` : null,
        ].filter(Boolean).join(' · '),
        date: row.date_given,
        clinicVerified: row.verified === true,
        verifiedBy: row.verified_by_name || null,
        verifiedAt: row.verified_at || null,
        shared: vaccinationShares.has(`vaccine:${row.id}`),
        sharedBy: vaccinationShares.get(`vaccine:${row.id}`)?.sharedBy || null,
        sharedAt: vaccinationShares.get(`vaccine:${row.id}`)?.createdAt || null,
      })),
      ...medications.rows.map((row) => ({
        id: `medication:${row.id}`,
        type: 'medication',
        category: 'Medication',
        title: row.medication,
        detail: [row.dosage, row.instructions].filter(Boolean).join(' · ') || `Prescription · ${row.status}`,
        date: row.issued_at,
      })),
    ];
    return res.json({ pet: { id: pet.id, name: pet.name, owner: pet.owner, email: pet.email }, records });
  } catch (error) {
    return next(error);
  }
};

exports.sharePetRecordsWithOwner = async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canShareOwnerRecords(req.user && req.user.role)) {
      return res.status(403).json({ error: 'Only clinical staff can share records with an owner.' });
    }

    const petId = Number.parseInt(req.body.pet_id, 10);
    const requestedRecords = Array.isArray(req.body.records) ? req.body.records : [];
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
    if (!Number.isInteger(petId) || petId < 1) return res.status(422).json({ error: 'A valid patient record is required.' });
    if (!requestedRecords.length || requestedRecords.length > 100) return res.status(422).json({ error: 'Select between 1 and 100 records to share.' });
    if (message.length > 600) return res.status(422).json({ error: 'The owner message must be 600 characters or fewer.' });

    await client.query('BEGIN');
    const petResult = await client.query(
      `SELECT p.id, p.name, p.metadata, c.name AS owner, c.email
       FROM pets p
       JOIN clients c ON c.id = p.client_id AND c.clinic_id = p.clinic_id
       WHERE p.id = $1 AND p.clinic_id = $2
         AND COALESCE((p.metadata->>'archived')::boolean, false) = false
       FOR UPDATE OF p`,
      [petId, clinicId]
    );
    if (!petResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Patient record not found in this clinic.' });
    }
    const pet = petResult.rows[0];
    if (!String(pet.email || '').trim()) {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: 'Add the owner email to the clinic record before sharing records.' });
    }

    const selectedIds = [...new Set(requestedRecords.map(item => String(item && item.id || '').trim()))];
    const typedIds = { visit: [], vaccine: [], medication: [] };
    const doctorUpdates = [];
    for (const item of requestedRecords) {
      const id = String(item && item.id || '').trim();
      const separator = id.indexOf(':');
      const type = separator >= 0 ? id.slice(0, separator) : '';
      const sourceId = separator >= 0 ? Number.parseInt(id.slice(separator + 1), 10) : NaN;
      if (type === 'doctor-update' && id.startsWith('doctor-update:')) {
        const title = String(item.title || '').trim();
        const detail = String(item.detail || '').trim();
        const category = String(item.category || 'Doctor update').trim();
        if (!title || title.length > 160 || !detail || detail.length > 3000) {
          await client.query('ROLLBACK');
          return res.status(422).json({ error: 'Doctor updates need a title (up to 160 characters) and details (up to 3,000 characters).' });
        }
        doctorUpdates.push({
          id: `doctor-update:${crypto.randomUUID()}`,
          type: 'doctor-update',
          category,
          title,
          detail,
          date: new Date().toISOString(),
        });
      } else if (Object.prototype.hasOwnProperty.call(typedIds, type) && Number.isInteger(sourceId) && sourceId > 0) {
        typedIds[type].push(sourceId);
      } else {
        await client.query('ROLLBACK');
        return res.status(422).json({ error: 'One of the selected records is not valid.' });
      }
    }

    const [visits, vaccines, medications] = await Promise.all([
      typedIds.visit.length ? client.query(
        `SELECT id, reason, status, start_time
         FROM appointments
         WHERE clinic_id = $1 AND pet_id = $2 AND id = ANY($3::int[])
           AND status = 'completed' AND COALESCE(archived, false) = false`,
        [clinicId, petId, typedIds.visit]
      ) : { rows: [] },
      typedIds.vaccine.length ? client.query(
        `SELECT v.id, v.vaccine_name, v.date_given, v.next_due, v.dose,
                v.manufacturer, v.batch_number, v.verified,
                v.verified_at, verifier.name AS verified_by_name
         FROM vaccinations v
         LEFT JOIN users verifier ON verifier.id = v.verified_by
         WHERE v.clinic_id = $1 AND v.pet_id = $2 AND v.id = ANY($3::int[])
           AND COALESCE(v.archived, false) = false AND v.verified = true`,
        [clinicId, petId, typedIds.vaccine]
      ) : { rows: [] },
      typedIds.medication.length ? client.query(
        `SELECT id, medication, dosage, instructions, status, issued_at
         FROM prescriptions
         WHERE clinic_id = $1 AND pet_id = $2 AND id = ANY($3::int[])
           AND COALESCE(archived, false) = false`,
        [clinicId, petId, typedIds.medication]
      ) : { rows: [] },
    ]);
    if (visits.rows.length !== typedIds.visit.length || vaccines.rows.length !== typedIds.vaccine.length || medications.rows.length !== typedIds.medication.length) {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: 'A selected record is no longer available for this patient. Refresh the list and try again.' });
    }

    const records = [
      ...visits.rows.map(row => ({ id: `visit:${row.id}`, type: 'visit', category: 'Visit', title: row.reason || 'Clinic visit', detail: `Visit · ${row.status}`, date: row.start_time })),
      ...vaccines.rows.map(row => ({
        id: `vaccine:${row.id}`,
        type: 'vaccine',
        category: 'Vaccine',
        title: row.vaccine_name,
        detail: [
          'Vaccination',
          row.dose,
          row.manufacturer,
          row.batch_number ? `Lot ${row.batch_number}` : null,
          row.next_due ? `Next due ${new Date(row.next_due).toLocaleDateString()}` : null,
        ].filter(Boolean).join(' · '),
        date: row.date_given,
        clinicVerified: true,
        verifiedBy: row.verified_by_name || null,
        verifiedAt: row.verified_at || null,
      })),
      ...medications.rows.map(row => ({ id: `medication:${row.id}`, type: 'medication', category: 'Medication', title: row.medication, detail: [row.dosage, row.instructions].filter(Boolean).join(' · ') || `Prescription · ${row.status}`, date: row.issued_at })),
      ...doctorUpdates,
    ];
    if (records.length !== selectedIds.length) {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: 'Selected records must be unique.' });
    }

    const share = {
      id: `share:${crypto.randomUUID()}`,
      records,
      message,
      notificationRequested: req.body.notification_requested === true,
      createdAt: new Date().toISOString(),
      sharedBy: req.user.name || req.user.email,
    };
    const metadata = pet.metadata && typeof pet.metadata === 'object' ? pet.metadata : {};
    const previousShares = Array.isArray(metadata.owner_shared_records) ? metadata.owner_shared_records : [];
    const result = await client.query(
      `UPDATE pets
       SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('owner_shared_records', $1::jsonb),
           updated_at = now()
       WHERE id = $2 AND clinic_id = $3
       RETURNING id`,
      [JSON.stringify([...previousShares, share]), petId, clinicId]
    );
    await client.query(
      `INSERT INTO audit_trail (user_id, action, table_name, record_id, new_data, ip_address)
       VALUES ($1, 'share', 'pets', $2, $3, $4)`,
      [
        req.user.id || null,
        petId,
        JSON.stringify({
          pet: pet.name,
          owner: pet.owner,
          share_id: share.id,
          record_count: records.length,
          _audit: {
            role: req.user.role,
            recorded_at: share.createdAt,
            reason: 'Selected patient records shared to the linked owner account.',
          },
        }),
        req.ip || req.connection.remoteAddress,
      ]
    );
    await client.query('COMMIT');
    return res.status(201).json({ pet_id: result.rows[0].id, share });
  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back owner record share transaction', rollbackError);
      }
    }
    return next(error);
  } finally {
    if (client) client.release();
  }
};

exports.listOwnerSharedRecords = async (req, res, next) => {
  try {
    const ownerEmail = String(req.user && req.user.email || '').trim().toLowerCase();
    if (!ownerEmail) return res.status(403).json({ error: 'The signed-in account does not have an email address.' });

    const result = await db.query(
      `SELECT p.id AS pet_id, p.name AS pet_name, p.species, p.breed,
              cl.name AS clinic_name,
              p.metadata->'owner_shared_records' AS shares
       FROM clients c
       JOIN pets p ON p.client_id = c.id AND p.clinic_id = c.clinic_id
       LEFT JOIN clinics cl ON cl.id = p.clinic_id
       WHERE LOWER(TRIM(c.email)) = $1
         AND COALESCE((p.metadata->>'archived')::boolean, false) = false
         AND jsonb_typeof(p.metadata->'owner_shared_records') = 'array'
       ORDER BY p.name ASC`,
      [ownerEmail]
    );
    const pets = result.rows.flatMap(row => {
      const shares = Array.isArray(row.shares) ? row.shares : [];
      return shares.filter(share => share && Array.isArray(share.records) && share.records.length).map(share => ({
        petId: row.pet_id,
        petName: row.pet_name,
        species: row.species,
        breed: row.breed,
        clinicName: row.clinic_name || 'Veterinary clinic',
        ...share,
      }));
    });
    return res.json(pets);
  } catch (error) {
    return next(error);
  }
};

const mapLabTest = row => {
  const metadata = row.metadata || {};
  const results = row.results && typeof row.results === 'object' ? row.results : {};
  return {
    id: `LAB-${String(row.id).padStart(3, '0')}`,
    patientId: row.pet_id,
    pet: row.pet,
    owner: row.owner,
    testType: row.test_name || '',
    date: metadata.orderDateTime || row.collected_at || row.reported_at,
    laboratory: metadata.laboratory || 'In-house',
    ...metadata,
    databaseId: row.id,
    summary: results.summary || (metadata.status === 'cancelled' ? 'Test cancelled.' : 'Awaiting laboratory result'),
    status: metadata.status || (row.reported_at ? 'results-ready' : 'ordered'),
    interpretation: results.interpretation || '',
    measurements: Array.isArray(results.measurements) ? results.measurements : [],
    reportAttachmentId: row.report_attachment_id || null,
    fileName: row.report_filename || metadata.fileName || '',
    reportContentType: row.report_content_type || '',
    reportUploadedAt: row.report_uploaded_at || null,
    reportSizeBytes: Number(row.report_size_bytes) || null,
    downloadable: Boolean(row.report_attachment_id || metadata.downloadable),
  };
};

exports.listLabTests = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = req.query.pet_id ? Number(req.query.pet_id) : null;
    if (req.query.pet_id && (!Number.isInteger(petId) || petId < 1)) return res.status(400).json({ error: 'A valid pet_id is required.' });
    const includeArchived = req.query.include_archived === 'true';
    const result = await db.query(
      `SELECT lr.id, lr.pet_id, lr.test_name, lr.results, lr.collected_at, lr.reported_at, lr.metadata,
              p.name AS pet, c.name AS owner,
              report.id AS report_attachment_id, report.filename AS report_filename,
              report.content_type AS report_content_type, report.uploaded_at AS report_uploaded_at, report.metadata->>'file_size' AS report_size_bytes
       FROM lab_results lr
       JOIN pets p ON p.id = lr.pet_id AND p.clinic_id = lr.clinic_id
       LEFT JOIN clients c ON c.id = p.client_id
       LEFT JOIN LATERAL (
         SELECT a.id, a.filename, a.content_type, a.uploaded_at, a.metadata FROM attachments a
         WHERE a.clinic_id = lr.clinic_id AND a.owner_table = 'lab_results'
           AND a.owner_id = lr.id AND a.metadata->>'source' = 'lab_result_report'
         ORDER BY a.uploaded_at DESC, a.id DESC LIMIT 1
       ) report ON true
       WHERE lr.clinic_id = $1 AND ($2::integer IS NULL OR lr.pet_id = $2)
         AND ($3::boolean OR COALESCE((lr.metadata->>'archived')::boolean, false) = false)
       ORDER BY lr.id DESC`,
      [clinicId, petId, includeArchived]
    );
    return res.json(result.rows.map(mapLabTest));
  } catch (error) { return next(error); }
};

exports.completeLabTestService = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    if (!canManageClinicalRecords(req.user?.role)) {
      return res.status(403).json({ error: 'Clinical staff access is required to complete and bill this laboratory service.' });
    }
    const labTestId = Number(String(req.params.id).replace(/^LAB-/i, ''));
    const catalogItemId = Number(req.body.catalog_item_id);
    if (!Number.isInteger(labTestId) || labTestId < 1 || !Number.isInteger(catalogItemId) || catalogItemId < 1) {
      return res.status(400).json({ error: 'A valid lab test and clinic service are required.' });
    }

    await client.query('BEGIN');
    const labTestResult = await client.query(
      `SELECT lr.id, lr.pet_id, lr.test_name, lr.metadata, p.client_id
       FROM lab_results lr
       JOIN pets p ON p.id=lr.pet_id AND p.clinic_id=lr.clinic_id
       WHERE lr.id=$1 AND lr.clinic_id=$2
         AND COALESCE((lr.metadata->>'archived')::boolean, false)=false
       FOR UPDATE OF lr`,
      [labTestId, clinicId]
    );
    const labTest = labTestResult.rows[0];
    if (!labTest) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Lab test not found.' });
    }
    const metadata = labTest.metadata && typeof labTest.metadata === 'object' ? labTest.metadata : {};
    if (metadata.serviceCompleted === true || metadata.serviceInvoiceId) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This laboratory service has already been completed and billed.' });
    }
    if (!labTest.client_id) {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: 'This patient must be linked to an owner before billing.' });
    }

    const catalogResult = await client.query(
      `SELECT id, item_type, name, unit_price
       FROM clinic_billing_catalog
       WHERE id=$1 AND clinic_id=$2 AND active=true AND unit_price IS NOT NULL AND replaced_by_source IS NULL`,
      [catalogItemId, clinicId]
    );
    const catalogItem = catalogResult.rows[0];
    if (!catalogItem || catalogItem.item_type !== 'lab_test') {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: 'Select an active laboratory service from this clinic price catalog.' });
    }

    const unitPrice = Number(catalogItem.unit_price);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: 'The selected laboratory service has an invalid clinic price.' });
    }
    const invoiceMetadata = JSON.stringify({
      source: 'patient_lab_service',
      pet_id: labTest.pet_id,
      lab_test_id: labTest.id,
      catalog_item_id: catalogItem.id,
    });
    const invoiceResult = await client.query(
      `INSERT INTO invoices
        (clinic_id, client_id, status, currency, subtotal, tax, total, issued_at, metadata)
       VALUES ($1,$2,'issued','PHP',$3,0,$3,now(),$4::jsonb)
       RETURNING id, status, currency, subtotal, tax, total, issued_at`,
      [clinicId, labTest.client_id, unitPrice, invoiceMetadata]
    );
    const invoice = invoiceResult.rows[0];
    await client.query(
      `INSERT INTO invoice_items
        (invoice_id, description, unit_price, quantity, catalog_item_id, item_type)
       VALUES ($1,$2,$3,1,$4,'lab_test')`,
      [invoice.id, catalogItem.name, unitPrice, catalogItem.id]
    );
    const updatedMetadata = {
      ...metadata,
      serviceCompleted: true,
      serviceCompletedAt: invoice.issued_at,
      serviceInvoiceId: invoice.id,
      serviceCatalogItemId: catalogItem.id,
    };
    await client.query(
      `UPDATE lab_results SET metadata=$1::jsonb WHERE id=$2 AND clinic_id=$3`,
      [JSON.stringify(updatedMetadata), labTest.id, clinicId]
    );
    await client.query('COMMIT');

    await logAudit({
      user_id: req.user?.id,
      role: req.user?.role,
      action: 'complete_and_bill_lab_service',
      table_name: 'lab_results',
      record_id: labTest.id,
      new_data: { invoice, catalog_item: catalogItem },
      reason: 'Laboratory service confirmed complete and sent to billing.',
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.status(201).json({ invoice, lab_test_id: labTest.id });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client.release();
  }
};

exports.uploadLabReport = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const id = Number(String(req.params.id).replace(/^LAB-/i, ''));
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid lab test ID.' });
    const test = await db.query(
      `SELECT id, pet_id FROM lab_results WHERE id=$1 AND clinic_id=$2`, [id, clinicId]
    );
    if (!test.rows.length) return res.status(404).json({ error: 'Lab test not found.' });

    const filename = String(req.body.filename || '').trim().replace(/[\\/\r\n]/g, '_').slice(0, 255);
    const contentType = String(req.body.content_type || '').trim().toLowerCase();
    const data = String(req.body.data || '');
    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
    const prefix = `data:${contentType};base64,`;
    if (!filename || !allowedTypes.includes(contentType) || !data.startsWith(prefix)) {
      return res.status(422).json({ error: 'Upload a PDF, JPG, or PNG laboratory report.' });
    }
    const encoded = data.slice(prefix.length);
    if (!encoded || encoded.length > 5_600_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
      return res.status(413).json({ error: 'Laboratory reports must be 4 MB or smaller.' });
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length || bytes.length > 4_194_304) return res.status(413).json({ error: 'Laboratory reports must be 4 MB or smaller.' });
    const validSignature = contentType === 'application/pdf' ? bytes.subarray(0, 5).toString() === '%PDF-'
      : contentType === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!validSignature) return res.status(422).json({ error: 'The uploaded file does not match its selected format.' });

    const existing = await db.query(
      `SELECT id FROM attachments WHERE clinic_id=$1 AND owner_table='lab_results'
       AND owner_id=$2 AND metadata->>'source'='lab_result_report'
       ORDER BY uploaded_at DESC, id DESC LIMIT 1`, [clinicId, id]
    );
    const metadata = JSON.stringify({ source: 'lab_result_report', pet_id: test.rows[0].pet_id, uploaded_by: req.user.id, file_size: bytes.length });
    const saved = existing.rows.length
      ? await db.query(
          `UPDATE attachments SET filename=$1, content_type=$2, url=$3, metadata=$4::jsonb, uploaded_at=now()
           WHERE id=$5 AND clinic_id=$6 RETURNING id, filename, content_type, uploaded_at`,
          [filename, contentType, data, metadata, existing.rows[0].id, clinicId]
        )
      : await db.query(
          `INSERT INTO attachments (clinic_id, owner_table, owner_id, filename, content_type, url, metadata)
           VALUES ($1, 'lab_results', $2, $3, $4, $5, $6::jsonb)
           RETURNING id, filename, content_type, uploaded_at`,
          [clinicId, id, filename, contentType, data, metadata]
        );
    await db.query("UPDATE lab_results SET metadata = (COALESCE(metadata,'{}'::jsonb) - 'verifiedBy' - 'verifiedByName' - 'verifiedAt') || '{\"verified\":false}'::jsonb WHERE id=$1 AND clinic_id=$2", [id, clinicId]);
    await logAudit({ user_id: req.user.id, role: req.user.role, action: 'upload_report', table_name: 'lab_results', record_id: id, reason: 'Laboratory report uploaded.', ip_address: req.ip || req.connection.remoteAddress });
    return res.status(201).json({ id: saved.rows[0].id, filename: saved.rows[0].filename, content_type: saved.rows[0].content_type, uploaded_at: saved.rows[0].uploaded_at, size_bytes: bytes.length });
  } catch (error) { return next(error); }
};

exports.listPatientDocuments = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number(req.params.id);
    if (!Number.isInteger(petId) || petId < 1) return res.status(400).json({ error: 'Invalid patient ID.' });
    const result = await db.query(
      `SELECT a.id, a.filename, a.content_type, a.uploaded_at, lr.id AS lab_test_id,
              lr.test_name, lr.collected_at, lr.reported_at,
              lr.metadata->>'requestedBy' AS requested_by,
              lr.metadata->>'collector' AS collector,
              lr.metadata->>'lastUpdatedBy' AS result_entered_by,
              COALESCE(NULLIF(lr.results->>'interpretation', ''), NULLIF(lr.metadata->>'interpretation', '')) AS interpretation,
              COALESCE(NULLIF(lr.results->>'summary', ''), NULLIF(lr.metadata->>'summary', '')) AS result_summary,
              u.name AS uploaded_by
       FROM attachments a
       JOIN lab_results lr ON lr.id=a.owner_id AND lr.clinic_id=a.clinic_id
       LEFT JOIN users u ON u.id=(a.metadata->>'uploaded_by')::integer
       WHERE a.clinic_id=$1 AND lr.pet_id=$2 AND a.owner_table='lab_results'
         AND a.metadata->>'source'='lab_result_report'
       ORDER BY a.uploaded_at DESC, a.id DESC`, [clinicId, petId]
    );
    return res.json(result.rows.map(row => ({
      id: row.id, attachmentId: row.id, title: row.filename, fileName: row.filename,
      contentType: row.content_type,
      interpretation: row.interpretation || '', resultSummary: row.result_summary || '',
      requestedBy: row.requested_by || '', collector: row.collector || '',
      resultEnteredBy: row.result_entered_by || '', collectedAt: row.collected_at || null,
      reportedAt: row.reported_at || null,
      fileType: row.content_type === 'application/pdf' ? 'PDF' : row.content_type === 'image/png' ? 'PNG' : 'JPG',
      date: row.uploaded_at,
      doctor: row.uploaded_by || 'Clinic staff', linkedTo: `Lab test ${row.lab_test_id}: ${row.test_name}`,
      status: 'Available', labTestId: `LAB-${String(row.lab_test_id).padStart(3, '0')}`,
      downloadEndpoint: `/clinic-records/attachments/${row.id}/content`,
    })));
  } catch (error) { return next(error); }
};

exports.downloadClinicAttachment = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid attachment ID.' });
    const result = await db.query(
      `SELECT filename, content_type, url FROM attachments
       WHERE id=$1 AND clinic_id=$2
         AND ((owner_table='invoices' AND metadata->>'source'='invoice_attachment')
          OR (owner_table='lab_results' AND metadata->>'source'='lab_result_report')
          OR (owner_table='patient_registration_intakes' AND metadata->>'source'='patient_registration'
            AND EXISTS (
              SELECT 1 FROM patient_registration_intakes i
              WHERE i.id=attachments.owner_id AND i.clinic_id=attachments.clinic_id
                AND (
                  lower(regexp_replace(trim($4::text), '[[:space:]-]+', '_', 'g')) IN ('receptionist', 'clinic_owner', 'owner', 'super_admin')
                  OR (
                    lower(regexp_replace(trim($4::text), '[[:space:]-]+', '_', 'g')) IN ('doctor', 'assistant_doctor', 'veterinarian')
                    AND i.assigned_doctor_id=$3
                  )
                )
            ))
          OR (owner_table='pets' AND (metadata->>'source'='pet_profile_photo' OR content_type LIKE 'image/%'))
           OR (owner_table='vaccinations' AND metadata->>'source'='vaccination_sticker')
           OR (owner_table='clinic_inpatient_stays' AND metadata->>'source'='inpatient_attachment'))`, [
        id, clinicId, Number(req.user?.id), String(req.user?.role || ''),
      ]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Attachment not found.' });
    const attachment = result.rows[0];
    const prefix = `data:${attachment.content_type};base64,`;
    if (!String(attachment.url || '').startsWith(prefix)) return res.status(404).json({ error: 'Attachment content is unavailable.' });
    const filename = String(attachment.filename || 'lab-report').replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', attachment.content_type);
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(Buffer.from(attachment.url.slice(prefix.length), 'base64'));
  } catch (error) { return next(error); }
};

exports.listLabTestTypes = (req, res) => {
  if (!requireClinicId(req, res)) return;
  return res.json(labTestTypes);
};

exports.createLabTest = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number(req.body.pet_id);
    const testName = String(req.body.testType || '').trim();
    const veterinarian = String(req.body.requestedBy || '').trim();
    if (!Number.isInteger(petId) || petId < 1 || !testName || !veterinarian) {
      return res.status(422).json({ error: 'A valid patient, test type, and ordering veterinarian are required.' });
    }
    const pet = await db.query(`SELECT id FROM pets WHERE id=$1 AND clinic_id=$2 AND COALESCE((metadata->>'archived')::boolean, false)=false`, [petId, clinicId]);
    if (!pet.rows.length) return res.status(404).json({ error: 'Patient not found in this clinic.' });
    const diagnosisId = req.body.diagnosis_id;
    if (req.body.requestedFromDiagnosis === true && diagnosisId == null) return res.status(422).json({ error: 'A diagnosis laboratory request must include its saved diagnosis link.' });
    if (diagnosisId != null) {
      if (!Number.isInteger(diagnosisId) || diagnosisId < 1) return res.status(422).json({ error: 'Invalid linked diagnosis.' });
      const diagnosis = await db.query('SELECT id FROM patient_diagnoses WHERE id=$1 AND pet_id=$2 AND clinic_id=$3', [diagnosisId, petId, clinicId]);
      if (!diagnosis.rows.length) return res.status(422).json({ error: 'Linked diagnosis must belong to this patient and clinic.' });
    }
    const requestedOrderDateTime = req.body.orderDateTime ? new Date(req.body.orderDateTime) : new Date();
    if (Number.isNaN(requestedOrderDateTime.getTime())) {
      return res.status(422).json({ error: 'A valid order date and time are required.' });
    }
    const orderDateTime = requestedOrderDateTime.toISOString();
    const metadata = { ...req.body, orderDateTime, status: 'ordered', laboratory: 'In-house', verified: false };
    delete metadata.verifiedBy; delete metadata.verifiedByName; delete metadata.verifiedAt;
    delete metadata.pet_id;
    delete metadata.results;
    const result = await db.query(
      `WITH saved_lab AS (
       INSERT INTO lab_results (pet_id, clinic_id, test_name, results, metadata)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)
       RETURNING id, pet_id, clinic_id, test_name, results, collected_at, reported_at, metadata
      ), recorded_audit AS (
       INSERT INTO audit_trail(user_id, action, table_name, record_id, new_data)
       SELECT $6, 'create', 'lab_results', id,
              jsonb_build_object('clinic_id', clinic_id, 'pet_id', pet_id, 'test_name', test_name, 'status', 'ordered')
       FROM saved_lab
      )
      SELECT * FROM saved_lab`,
      [petId, clinicId, testName, JSON.stringify({ summary: 'Awaiting laboratory result', measurements: [] }), JSON.stringify(metadata), req.user.id]
    );
    const joined = await db.query(`SELECT p.name AS pet, c.name AS owner FROM pets p LEFT JOIN clients c ON c.id=p.client_id WHERE p.id=$1 AND p.clinic_id=$2`, [petId, clinicId]);
    return res.status(201).json(mapLabTest({ ...result.rows[0], ...joined.rows[0] }));
  } catch (error) { return next(error); }
};

exports.updateLabTest = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const id = Number(String(req.params.id).replace(/^LAB-/i, ''));
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid lab test ID.' });
    const current = await db.query(`SELECT * FROM lab_results WHERE id=$1 AND clinic_id=$2`, [id, clinicId]);
    if (!current.rows.length) return res.status(404).json({ error: 'Lab test not found.' });
    const old = current.rows[0];
    const allowed = ['testType', 'indication', 'priority', 'sampleId', 'specimenType', 'collectionDate', 'collectionTime', 'collectionMethod', 'collector', 'notes', 'requestedBy', 'status', 'laboratory', 'summary', 'interpretation', 'measurements', 'resultDate', 'resultTime', 'lastUpdatedBy', 'testResult', 'testSpecificResults'];
    const metadata = { ...(old.metadata || {}) };
    allowed.forEach(key => { if (Object.prototype.hasOwnProperty.call(req.body, key)) metadata[key] = req.body[key]; });
    if (Object.hasOwn(req.body, 'diagnosis_id')) {
      if (!canManageClinicalRecords(req.user?.role)) return res.status(403).json({ error: 'Clinical staff access required to link a diagnosis.' });
      const diagnosisId = req.body.diagnosis_id;
      if (!Number.isInteger(diagnosisId) || diagnosisId < 1) return res.status(422).json({ error: 'Select a valid diagnosis.' });
      const diagnosis = await db.query('SELECT id FROM patient_diagnoses WHERE id=$1 AND pet_id=$2 AND clinic_id=$3', [diagnosisId, old.pet_id, clinicId]);
      if (!diagnosis.rows.length) return res.status(422).json({ error: 'Linked diagnosis must belong to this patient and clinic.' });
      if (old.metadata?.diagnosis_id && Number(old.metadata.diagnosis_id) !== diagnosisId) return res.status(409).json({ error: 'This test is already linked to another diagnosis.' });
      metadata.diagnosis_id = diagnosisId;
    }
    const results = { ...(old.results || {}) };
    ['summary', 'interpretation', 'measurements'].forEach(key => { if (Object.prototype.hasOwnProperty.call(req.body, key)) results[key] = req.body[key]; });
    const testName = String(req.body.testType || old.test_name || '').trim();
    if (req.body.testResult != null && !['Positive','Negative','Inconclusive','Not applicable',''].includes(req.body.testResult)) return res.status(422).json({ error: 'Select a valid test result.' });
    if (Object.hasOwn(req.body, 'testSpecificResults')) {
      const fieldError = require('../utils/labResultSchema').validateTestSpecificResults(req.body.testSpecificResults, testName);
      if (fieldError) return res.status(422).json({ error: fieldError });
    } else if (testName !== old.test_name) { delete metadata.testSpecificResults; }
    const status = String(metadata.status || 'ordered').toLowerCase();
    if (req.body.verifyResults === true) {
      if (status !== 'finalized' || !['Positive','Negative','Inconclusive','Not applicable'].includes(metadata.testResult) || !String(results.summary || '').trim() || results.summary === 'Awaiting laboratory result' || !req.body.resultDate || !req.body.resultTime) return res.status(422).json({ error: 'Complete the laboratory result, summary, and result date and time before verification.' });
      const verifier = await db.query('SELECT name FROM users WHERE id=$1 AND clinic_id=$2', [req.user.id, clinicId]);
      metadata.verified = true;
      metadata.verifiedBy = req.user.id;
      metadata.verifiedByName = verifier.rows[0]?.name || null;
      metadata.verifiedAt = new Date().toISOString();
    } else if (['summary','interpretation','measurements','testResult','resultDate','resultTime','status','testType','testSpecificResults'].some(key => {
      if (!Object.hasOwn(req.body, key)) return false;
      const previous = ['summary','interpretation','measurements'].includes(key) ? old.results?.[key] : key === 'testType' ? old.test_name : old.metadata?.[key];
      return !require('node:util').isDeepStrictEqual(req.body[key], previous);
    })) {
      // Changes to previously reviewed findings require a fresh verification.
      metadata.verified = false;
      delete metadata.verifiedBy;
      delete metadata.verifiedByName;
      delete metadata.verifiedAt;
    }

    const hasResultDate = Boolean(req.body.resultDate);
    const hasResultTime = Boolean(req.body.resultTime);
    if (hasResultDate !== hasResultTime) return res.status(422).json({ error: 'Enter both a result date and time.' });
    let resultDateTime = null;
    if (hasResultDate && hasResultTime) {
      const validResultDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.resultDate);
      const validResultTime = /^\d{2}:\d{2}$/.test(req.body.resultTime);
      const parsedResultDateTime = new Date(`${req.body.resultDate}T${req.body.resultTime}:00`);
      if (!validResultDate || !validResultTime || Number.isNaN(parsedResultDateTime.getTime())) {
       return res.status(422).json({ error: 'Enter a valid result date and time.' });
      }
      resultDateTime = `${req.body.resultDate}T${req.body.resultTime}:00`;
    }
    const updated = await db.query(
      `WITH saved_lab AS (UPDATE lab_results SET test_name=$1, results=$2::jsonb,
         collected_at=COALESCE($3::timestamptz, collected_at),
         reported_at=CASE WHEN $4 IN ('results-ready','finalized') THEN COALESCE($8::timestamptz, reported_at, now()) ELSE reported_at END,
         metadata=$5::jsonb
       WHERE id=$6 AND clinic_id=$7
       RETURNING id, pet_id, test_name, results, collected_at, reported_at, metadata),
       previous_diagnosis AS MATERIALIZED (
         SELECT d.* FROM patient_diagnoses d JOIN saved_lab l
           ON d.id::text=l.metadata->>'diagnosis_id' AND d.pet_id=l.pet_id
         WHERE d.clinic_id=$7 AND d.record_status='finalized'
           AND d.case_classification IN ('suspected','probable')
           AND l.metadata->>'status'='finalized' AND l.metadata->>'testResult'='Positive'
           AND l.metadata->>'verified'='true' AND COALESCE(l.metadata->>'archived','false')<>'true'
         FOR UPDATE OF d
       ), confirmed_diagnosis AS (
         UPDATE patient_diagnoses d SET case_classification='confirmed',
           clinical_assessment=COALESCE(d.clinical_assessment,'{}'::jsonb)||'{"final_diagnosis":"Confirmed"}'::jsonb,
           updated_at=now()
         FROM previous_diagnosis previous WHERE d.id=previous.id RETURNING d.*
       ), diagnosis_audit AS (
         INSERT INTO audit_trail(user_id,action,table_name,record_id,old_data,new_data)
         SELECT $9,'confirm_diagnosis_from_lab','patient_diagnoses',d.id,to_jsonb(previous),to_jsonb(d)
         FROM confirmed_diagnosis d JOIN previous_diagnosis previous ON previous.id=d.id
       ) SELECT * FROM saved_lab`,
      [testName, JSON.stringify(results), req.body.collectionDate && req.body.collectionTime ? `${req.body.collectionDate}T${req.body.collectionTime}:00` : null, status, JSON.stringify(metadata), id, clinicId, resultDateTime, req.user.id]
    );
    const joined = await db.query(`SELECT p.name AS pet, c.name AS owner, report.id AS report_attachment_id, report.filename AS report_filename, report.content_type AS report_content_type, report.uploaded_at AS report_uploaded_at, report.metadata->>'file_size' AS report_size_bytes
      FROM pets p LEFT JOIN clients c ON c.id=p.client_id
      LEFT JOIN LATERAL (SELECT a.* FROM attachments a WHERE a.clinic_id=$2 AND a.owner_table='lab_results' AND a.owner_id=$3 AND a.metadata->>'source'='lab_result_report' ORDER BY a.uploaded_at DESC,a.id DESC LIMIT 1) report ON true
      WHERE p.id=$1 AND p.clinic_id=$2`, [old.pet_id, clinicId, id]);
    publishClinicEvent(clinicId, 'diagnosis');
    return res.json(mapLabTest({ ...updated.rows[0], ...joined.rows[0] }));
  } catch (error) { return next(error); }
};

exports.archiveLabTest = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const id = Number(String(req.params.id).replace(/^LAB-/i, ''));
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid lab test ID.' });
    if (typeof req.body.archived !== 'boolean') return res.status(400).json({ error: 'Archived must be true or false.' });

    const current = await db.query(
      `SELECT * FROM lab_results WHERE id=$1 AND clinic_id=$2`,
      [id, clinicId]
    );
    if (!current.rows.length) return res.status(404).json({ error: 'Lab test not found.' });

    const old = current.rows[0];
    const archived = req.body.archived;
    const metadata = { ...(old.metadata || {}), archived };
    const updated = await db.query(
      `UPDATE lab_results SET metadata=$1::jsonb
       WHERE id=$2 AND clinic_id=$3
       RETURNING id, pet_id, test_name, results, collected_at, reported_at, metadata`,
      [JSON.stringify(metadata), id, clinicId]
    );
    const joined = await db.query(
      `SELECT p.name AS pet, c.name AS owner
       FROM pets p LEFT JOIN clients c ON c.id=p.client_id
       WHERE p.id=$1 AND p.clinic_id=$2`,
      [old.pet_id, clinicId]
    );
    const record = mapLabTest({ ...updated.rows[0], ...joined.rows[0] });
    await logAudit({
      user_id: req.user && req.user.id ? req.user.id : null,
      role: req.user && req.user.role,
      action: archived ? 'archive' : 'restore',
      table_name: 'lab_results',
      record_id: id,
      old_data: old,
      new_data: updated.rows[0],
      reason: String(req.body.reason || '').trim() || `Lab test ${archived ? 'archived' : 'restored'}.`,
      ip_address: req.ip || req.connection.remoteAddress,
    });
    return res.json(record);
  } catch (error) { return next(error); }
};

exports.getPatientClinicalAlerts = async (req, res, next) => {
  try {
    const clinicId = requireClinicId(req, res);
    if (!clinicId) return;
    const petId = Number(req.params.id);
    if (!Number.isInteger(petId) || petId < 1) return res.status(400).json({ error: 'Invalid patient ID.' });
    const petResult = await db.query(
      `SELECT id, notes, metadata FROM pets WHERE id=$1 AND clinic_id=$2 AND COALESCE((metadata->>'archived')::boolean, false)=false`,
      [petId, clinicId]
    );
    if (!petResult.rows.length) return res.status(404).json({ error: 'Patient not found in this clinic.' });
    const pet = petResult.rows[0];
    const [prescriptions, plans, records, consultations] = await Promise.all([
      db.query(`SELECT medication, dosage, route, frequency, status, instructions FROM prescriptions WHERE clinic_id=$1 AND pet_id=$2 AND COALESCE(archived,false)=false AND LOWER(COALESCE(status,'active')) NOT IN ('completed','cancelled','discontinued','stopped') ORDER BY issued_at DESC`, [clinicId, petId]),
      db.query(`SELECT diagnosis, title, status FROM treatment_plans WHERE clinic_id=$1 AND pet_id=$2 AND LOWER(status) NOT IN ('completed','cancelled','archived') ORDER BY updated_at DESC`, [clinicId, petId]),
      db.query(`SELECT diagnosis, procedure, outcome, notes, performed_at FROM treatment_records WHERE clinic_id=$1 AND pet_id=$2 AND COALESCE(archived,false)=false ORDER BY performed_at DESC LIMIT 20`, [clinicId, petId]),
      db.query(`SELECT notes, started_at FROM consultations WHERE clinic_id=$1 AND pet_id=$2 ORDER BY started_at DESC LIMIT 20`, [clinicId, petId]),
    ]);
    const allergies = pet.metadata?.allergies || '';
    const history = [
      ...plans.rows.map(item => [item.title, item.diagnosis, item.status].filter(Boolean).join(' · ')),
      ...records.rows.map(item => [item.diagnosis, item.procedure, item.outcome, item.notes].filter(Boolean).join(' · ')),
      ...consultations.rows.map(item => {
        const notes = item.notes && typeof item.notes === 'object' ? item.notes : {};
        const content = Object.entries(notes).filter(([, value]) => typeof value === 'string' && value.trim()).map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value.trim()}`);
        return content.length ? `Consultation (${new Date(item.started_at).toLocaleDateString()}): ${content.join(' · ')}` : '';
      }),
      pet.notes,
    ].filter(Boolean);
    return res.json({
      currentTreatments: prescriptions.rows.map(item => ({ name: item.medication, dosage: item.dosage, route: item.route, frequency: item.frequency, status: item.status, notes: item.instructions })),
      allergies: String(allergies).trim(),
      allergiesDocumented: Boolean(String(allergies).trim()) && !/^not recorded$/i.test(String(allergies).trim()),
      medicalHistory: [...new Set(history)],
    });
  } catch (error) { return next(error); }
};
