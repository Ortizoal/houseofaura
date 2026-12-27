import { ensureAuthTables, getSql, isDatabaseConfigured } from '../../lib/db.js';
import { createSession, setSessionCookie, verifyPassword } from '../../lib/auth.js';
import { cleanText, isValidEmail, parseJsonBody } from '../../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  if (!isDatabaseConfigured()) {
    return res.status(500).json({ error: 'Account service is not configured yet.' });
  }

  const body = parseJsonBody(req);
  if (!body) {
    return res.status(400).json({ error: 'Invalid request body.' });
  }

  const email = cleanText(body.email, 254).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidEmail(email) || !password) {
    return res.status(400).json({ error: 'Please enter your email and password.' });
  }

  try {
    const sql = getSql();
    await ensureAuthTables(sql);

    const rows = await sql`
      SELECT id, name, email, password_hash, created_at
      FROM users
      WHERE email = ${email}
      LIMIT 1
    `;

    if (!rows.length) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    const row = rows[0];
    const valid = await verifyPassword(password, row.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    const token = await createSession(sql, row.id);
    setSessionCookie(req, res, token);

    return res.status(200).json({
      ok: true,
      user: {
        id: String(row.id),
        name: row.name,
        email: row.email,
        createdAt: row.created_at
      }
    });
  } catch (error) {
    console.error('Login failed', error);
    return res.status(500).json({ error: 'Unable to log in right now. Please try again.' });
  }
}
