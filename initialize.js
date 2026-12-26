const PAYSTACK_ENDPOINT = 'https://api.paystack.co/transaction/initialize';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const { email, name, phone, amount, items } = body;
  if (!process.env.PAYSTACK_SECRET_KEY) return res.status(500).json({ error: 'Payment is not configured yet.' });
  if (!email || !name || !phone || !Number.isFinite(Number(amount)) || !Array.isArray(items) || !items.length) return res.status(400).json({ error: 'Please complete your checkout details.' });
  const response = await fetch(PAYSTACK_ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: String(email).trim(), amount: Math.round(Number(amount) * 100), currency: 'GHS', reference: `hoa_${Date.now()}`, metadata: { name, phone, items }, callback_url: `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers.host}/` }) });
  const result = await response.json();
  if (!response.ok || !result.status) return res.status(502).json({ error: 'Unable to start payment.' });
  return res.status(200).json({ authorization_url: result.data.authorization_url });
}
