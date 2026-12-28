import { cleanEnv, sendPaidOrderEmails } from '../../lib/orders.js';

const REFERENCE_REGEX = /^hoa_[a-zA-Z0-9_-]{6,80}$/;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const secretKey = cleanEnv(process.env.PAYSTACK_SECRET_KEY);
  if (!secretKey) {
    return res.status(500).json({ error: 'Payment verification is not configured.' });
  }

  const reference = String(req.query?.reference || '').trim();
  if (!REFERENCE_REGEX.test(reference)) {
    return res.status(400).json({ error: 'Invalid payment reference.' });
  }

  let response;
  let result;
  try {
    response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secretKey}`
      }
    });
    result = await response.json();
  } catch (error) {
    console.error('Paystack verify failed', error);
    return res.status(502).json({ error: 'Unable to verify payment right now.' });
  }

  if (!response.ok || !result?.status || !result?.data) {
    return res.status(502).json({ error: 'Unable to verify payment.' });
  }

  const data = result.data;
  const paid = data.status === 'success' && data.currency === 'GHS';
  let emailsSent = false;

  if (paid) {
    const emailResult = await sendPaidOrderEmails({
      ...data,
      reference: String(data.reference || reference)
    });
    emailsSent = Boolean(emailResult.sent || emailResult.alreadyNotified);
  }

  return res.status(200).json({
    paid,
    status: String(data.status || 'unknown'),
    reference: String(data.reference || reference),
    totalGhs: Number.isFinite(Number(data.amount)) ? Number(data.amount) / 100 : null,
    emailsSent
  });
}

