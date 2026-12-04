const bcrypt = require('bcryptjs');
const { OAuth2Client } = require('google-auth-library');
const db = require('../config/db');
const auth = require('../middleware/auth');

const google = new OAuth2Client();
const matchingOwner = `
  u.is_active IS NOT FALSE
  AND u.clinic_id IS NULL
  AND u.role_id IS NULL
  AND u.metadata->>'account_type' = 'pet_owner'
  AND u.email_verified_at IS NOT NULL
  AND u.must_change_password IS NOT TRUE
  AND lower(trim(u.email)) = $1
  AND EXISTS (
    SELECT 1 FROM clients c JOIN clinics cl ON cl.id = c.clinic_id
    WHERE lower(trim(c.email)) = $1 AND COALESCE(cl.archived, false) = false
  )
`;

exports.login = async (req, res, next) => {
  const audience = process.env.GOOGLE_WEB_CLIENT_ID?.trim();
  if (!audience) return res.status(503).json({ error: 'Google sign-in is unavailable.' });

  const { idToken, password } = req.body || {};
  if (typeof idToken !== 'string' || !idToken || idToken.length > 8192) {
    return res.status(400).json({ error: 'A Google sign-in token is required.' });
  }

  let identity;
  try {
    identity = (await google.verifyIdToken({ idToken, audience })).getPayload();
  } catch {
    return res.status(401).json({ error: 'Google could not verify this sign-in. Please try again.' });
  }
  if (!identity?.sub || !identity.email_verified || !identity.email) {
    return res.status(401).json({ error: 'Choose a Google account with a verified email address.' });
  }

  const email = identity.email.trim().toLowerCase();
  try {
    const owners = (await db.query(`
      SELECT u.id, u.password_hash, u.metadata->>'google_sub' AS google_sub
      FROM users u WHERE ${matchingOwner} LIMIT 2
    `, [email])).rows;
    const owner = owners.length === 1 ? owners[0] : null;
    if (!owner || (owner.google_sub && owner.google_sub !== identity.sub)) {
      return res.status(403).json({ error: 'Choose the Google account with the same email your clinic has on file for your verified PetLaya account.' });
    }

    if (!owner.google_sub) {
      if (typeof password !== 'string' || !password || password.length > 72
          || !owner.password_hash || !await bcrypt.compare(password, owner.password_hash)) {
        return res.status(403).json({
          code: 'GOOGLE_LINK_PASSWORD_REQUIRED',
          email,
          error: 'Enter your current PetLaya password to link this Google account, then continue with Google again.',
        });
      }
      await db.query(`
        UPDATE users u SET metadata = jsonb_set(u.metadata, '{google_sub}', to_jsonb($3::text))
        WHERE ${matchingOwner}
          AND u.id = $2 AND u.metadata->>'google_sub' IS NULL AND u.password_hash = $4
      `, [email, owner.id, identity.sub, owner.password_hash]);
    }

    const user = (await db.query(`
      SELECT u.id, u.name, u.email, u.password_reset_at
      FROM users u WHERE ${matchingOwner}
        AND u.id = $2 AND u.metadata->>'google_sub' = $3
    `, [email, owner.id, identity.sub])).rows[0];
    if (!user) return res.status(403).json({ error: 'This Google account could not be linked. Please sign in with your PetLaya password.' });

    const session = { ...user, role: 'user', clinic_id: null };
    const token = auth.signUserToken({ ...session, iat: Date.now(), exp: Date.now() + 86400000 });
    return res.json({ id: user.id, name: user.name, email: user.email, role: session.role, token });
  } catch (error) {
    return next(error);
  }
};
