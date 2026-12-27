import crypto from 'node:crypto';
import { computeOrderFromCart } from '../../lib/products.js';
import { cleanText, getSiteUrl, isValidEmail, parseJsonBody } from '../../lib/http.js';

const PAYSTACK_ENDPOINT = 'https://api.paystack.co/transaction/initialize';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    return res.status(500).json({ error: 'Payment is not configured yet.' });
  }

  const body = parseJsonBody(req);
  if (!body) {
    return res.status(400).json({ error: 'Invalid request body.' });
  }

  // Silent honeypot rejection for simple bots.
  if (body.website) {
    return res.status(200).json({ ok: true });
  }

  const name = cleanText(body.name, 120);
  const email = cleanText(body.email, 254).toLowerCase();
  const phone = cleanText(body.phone, 40);
  const deliveryAddress = cleanText(body.deliveryAddress, 500);
  const deliveryLocation = cleanText(body.deliveryLocation, 120);
  const deliveryNotes = cleanText(body.deliveryNotes, 500);

  if (!name || !email || !phone || !deliveryAddress || !deliveryLocation) {
    return res.status(400).json({ error: 'Please complete all required checkout fields.' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  // Compute authoritative total from server-side catalog — never trust client amount.
  const order = computeOrderFromCart(body.items);
  if (!order.ok) {
    return res.status(400).json({ error: order.error });
  }

  const reference = `hoa_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const callbackUrl = `${getSiteUrl()}/?payment=verify`;

  let response;
  let result;
  try {
    response = await fetch(PAYSTACK_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email,
        amount: Math.round(order.totalGhs * 100),
        currency: 'GHS',
        reference,
        callback_url: callbackUrl,
        metadata: {
          source: 'houseofaura-web',
          buyer: { name, email, phone },
          delivery: {
            address: deliveryAddress,
            location: deliveryLocation,
            notes: deliveryNotes
          },
          items: order.items,
          totalGhs: order.totalGhs
        }
      })
    });
    result = await response.json();
  } catch (error) {
    console.error('Paystack initialize failed', error);
    return res.status(502).json({ error: 'Unable to reach the payment service. Please try again.' });
  }

  if (!response.ok || !result?.status || !result?.data?.authorization_url) {
    console.error('Paystack initialize rejected', response.status, result?.message);
    return res.status(502).json({ error: 'Unable to start payment. Please try again.' });
  }

  return res.status(200).json({
    authorization_url: result.data.authorization_url,
    reference,
    totalGhs: order.totalGhs
  });
}
