import { clearSessionCookie, deleteSessionByRequest } from '../../lib/auth.js';
import { isDatabaseConfigured } from '../../lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    if (isDatabaseConfigured()) {
      await deleteSessionByRequest(req);
    }
  } catch (error) {
    console.error('Logout session delete failed', error);
  }

  clearSessionCookie(req, res);
  return res.status(200).json({ ok: true });
}
