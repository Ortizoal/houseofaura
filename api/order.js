import { formatPrice, getProductById } from '../lib/products.js';
import { sendEmail } from '../lib/email.js';
import { cleanText, isValidEmail, parseJsonBody } from '../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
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
  const deliveryAddress = cleanText(body.deliveryAddress || body.location, 500);
  const deliveryLocation = cleanText(body.deliveryLocation || body.location, 120);
  const deliveryNotes = cleanText(body.deliveryNotes, 500);
  const message = cleanText(body.message || body.dress, 2000);

  if (!name || !email || !phone || !deliveryLocation) {
    return res.status(400).json({ error: 'Please complete all required fields.' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  if (!process.env.RESEND_API_KEY || !process.env.ORDER_TO_EMAIL || !process.env.ORDER_FROM_EMAIL) {
    return res.status(500).json({ error: 'Order email is not configured.' });
  }

  const itemLines = [];
  if (Array.isArray(body.items)) {
    for (const raw of body.items.slice(0, 50)) {
      if (!raw || typeof raw !== 'object') continue;
      const product = getProductById(raw.id);
      if (product) {
        const size = cleanText(String(raw.size || ''), 16);
        const qty = Number.isInteger(Number(raw.quantity)) ? Math.max(1, Math.min(20, Number(raw.quantity))) : 1;
        itemLines.push(`- ${product.name} (${product.id})${size ? ` · Size ${size}` : ''} × ${qty} · ${formatPrice(product.priceGhs * qty)}`);
      }
    }
  }

  const text = [
    'House of Aura — Order Enquiry',
    '',
    `Name: ${name}`,
    `Email: ${email}`,
    `Phone: ${phone}`,
    `Address: ${deliveryAddress || 'Not provided'}`,
    `City / region: ${deliveryLocation}`,
    `Delivery notes: ${deliveryNotes || 'None'}`,
    '',
    itemLines.length ? `Items:\n${itemLines.join('\n')}` : `Enquiry:\n${message || 'None'}`
  ].join('\n');

  try {
    // Send strictly to the store inbox — never relay emails to arbitrary user-supplied addresses.
    await sendEmail({
      from: process.env.ORDER_FROM_EMAIL,
      to: [process.env.ORDER_TO_EMAIL],
      replyTo: email,
      subject: `House of Aura order enquiry from ${name}`,
      text
    });
  } catch (error) {
    console.error('Order enquiry email failed', error.message);
    return res.status(502).json({ error: 'Unable to deliver order enquiry.' });
  }

  return res.status(200).json({ ok: true });
}
