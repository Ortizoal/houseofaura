import crypto from 'node:crypto';
import { readRawBody } from '../../lib/http.js';
import { cleanEnv, sendPaidOrderEmails } from '../../lib/orders.js';

export const config = {
  api: {
    bodyParser: false
  }
};

function verifySignature(rawBody, signature, secret) {
  if (typeof signature !== 'string' || !signature.trim()) return false;
  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(signature.trim(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const secretKey = cleanEnv(process.env.PAYSTACK_SECRET_KEY);
  if (!secretKey) {
    return res.status(500).json({ error: 'Webhook is not configured.' });
  }

  let rawBody;
  try {
    rawBody = await readRawBody(req);
  } catch {
    return res.status(400).json({ error: 'Unable to read request body.' });
  }

  const signature = req.headers['x-paystack-signature'];
  if (!verifySignature(rawBody, signature, secretKey)) {
    return res.status(401).json({ error: 'Invalid signature.' });
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON payload.' });
  }

  if (event?.event !== 'charge.success' || event?.data?.status !== 'success') {
    return res.status(200).json({ ok: true, ignored: true });
  }

  const emailResult = await sendPaidOrderEmails(event.data);
  if (emailResult.flagged) {
    return res.status(200).json({ ok: true, flagged: true });
  }
  if (!emailResult.ok) {
    return res.status(502).json({ error: 'Unable to send order notification.' });
  }

  return res.status(200).json({
    ok: true,
    ...(emailResult.alreadyNotified ? { alreadyNotified: true } : {})
  });
}

