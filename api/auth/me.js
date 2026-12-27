import { getSessionUser } from '../../lib/auth.js';
import { isDatabaseConfigured } from '../../lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  if (!isDatabaseConfigured()) {
    return res.status(200).json({ user: null, configured: false });
  }

  try {
    const user = await getSessionUser(req);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ user, configured: true });
  } catch (error) {
    console.error('Session lookup failed', error);
    return res.status(200).json({ user: null, configured: true });
  }
}
