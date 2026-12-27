import { ensureAuthTables, getSql, isDatabaseConfigured } from '../../lib/db.js';
import { createSession, hashPassword, setSessionCookie } from '../../lib/auth.js';
import { sendEmail } from '../../lib/email.js';
import { cleanText, escapeHtml, getSiteUrl, isValidEmail, parseJsonBody } from '../../lib/http.js';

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

  // Silent honeypot rejection for simple bots.
  if (body.website) {
    return res.status(200).json({ ok: true });
  }

  const name = cleanText(body.name, 100);
  const email = cleanText(body.email, 254).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!name) {
    return res.status(400).json({ error: 'Please enter your name.' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
  }

  let user;
  try {
    const sql = getSql();
    await ensureAuthTables(sql);

    const existing = await sql`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
    if (existing.length) {
      return res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
    }

    const passwordHash = await hashPassword(password);
    const inserted = await sql`
      INSERT INTO users (name, email, password_hash)
      VALUES (${name}, ${email}, ${passwordHash})
      RETURNING id, name, email, created_at
    `;
    const row = inserted[0];
    user = {
      id: String(row.id),
      name: row.name,
      email: row.email,
      createdAt: row.created_at
    };

    const token = await createSession(sql, row.id);
    setSessionCookie(req, res, token);
  } catch (error) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
    }
    console.error('Signup failed', error);
    return res.status(500).json({ error: 'Unable to create your account right now. Please try again.' });
  }

  // Send welcome email as best-effort so account creation succeeds even if email fails.
  let welcomeEmailSent = false;
  if (process.env.RESEND_API_KEY && process.env.ORDER_FROM_EMAIL) {
    const shopUrl = `${getSiteUrl()}/#shop`;
    const html = `
      <div style="background:#f3f5ef;padding:36px 16px;font-family:Arial,sans-serif;color:#173b27">
        <div style="max-width:560px;margin:auto;background:#fff;padding:42px;border-top:5px solid #0b6435">
          <p style="letter-spacing:3px;font-size:12px;font-weight:bold;color:#0b6435;margin:0">HOUSE OF AURA</p>
          <h1 style="font-family:Georgia,serif;font-size:36px;font-weight:normal;margin:28px 0 14px">Welcome to your aura, ${escapeHtml(name)}.</h1>
          <p style="font-size:16px;line-height:1.7;color:#53665a">Your account is all set. You can log in anytime to shop new drops and check out faster with your details ready.</p>
          <a href="${escapeHtml(shopUrl)}" style="display:inline-block;background:#0b6435;color:#fff;text-decoration:none;padding:15px 22px;margin-top:18px;font-weight:bold">Explore the collection →</a>
          <p style="font-size:12px;line-height:1.6;color:#7b8a80;margin-top:40px">You’re receiving this because you created an account on House of Aura.</p>
        </div>
      </div>
    `;
    try {
      await sendEmail({
        from: process.env.ORDER_FROM_EMAIL,
        to: [email],
        subject: 'Welcome to House of Aura',
        html,
        text: `Welcome to House of Aura, ${name}. Your account is ready. Explore the collection: ${shopUrl}`
      });
      welcomeEmailSent = true;
    } catch (error) {
      console.error('Welcome email after signup failed', error.message);
    }
  }

  return res.status(201).json({ ok: true, user, welcomeEmailSent });
}
