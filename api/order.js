const RESEND_ENDPOINT = 'https://api.resend.com/emails';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }

  const { name, email, phone, dress = '', location = '', recipientName = name, recipientEmail = email, deliveryAddress = location, deliveryLocation = location, deliveryNotes = '', items = [], website } = body;

  // Silent honeypot rejection for simple bots.
  if (website) return res.status(200).json({ ok: true });

  if (![name, email, phone, recipientName, recipientEmail, deliveryAddress, deliveryLocation].every(value => typeof value === 'string' && value.trim())) {
    return res.status(400).json({ error: 'Please complete all required fields.' });
  }

  if (!/^\S+@\S+\.\S+$/.test(email.trim()) || !/^\S+@\S+\.\S+$/.test(recipientEmail.trim()) || name.trim().length > 120 || phone.trim().length > 60 || deliveryAddress.trim().length > 500 || deliveryLocation.trim().length > 120) {
    return res.status(400).json({ error: 'Please check the submitted details.' });
  }

  if (!process.env.RESEND_API_KEY || !process.env.ORDER_TO_EMAIL || !process.env.ORDER_FROM_EMAIL) {
    return res.status(500).json({ error: 'Order email is not configured.' });
  }

  let response;
  let providerResult = {};
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.ORDER_FROM_EMAIL,
        to: [process.env.ORDER_TO_EMAIL, email.trim(), recipientEmail.trim()],
        reply_to: email.trim(),
        subject: `House of Aura order details for ${recipientName.trim()}`,
        text: `House of Aura order details\n\nBuyer: ${name.trim()}\nBuyer email: ${email.trim()}\nPhone: ${phone.trim()}\nRecipient: ${recipientName.trim()}\nDelivery email: ${recipientEmail.trim()}\nAddress: ${deliveryAddress.trim()}\nCity / region: ${deliveryLocation.trim()}\nDelivery notes: ${deliveryNotes.trim() || 'None'}\n\nItems:\n${items.map(item => `- ${item.name}${item.size ? ` · Size ${item.size}` : ''} · ${item.price}`).join('\n') || dress.trim()}`
      })
    });
    try { providerResult = await response.json(); } catch { /* keep generic error */ }
  } catch {
    return res.status(502).json({ error: 'Unable to reach the email service.' });
  }

  if (!response.ok) {
    console.error('Resend order enquiry failed', response.status, providerResult);
    return res.status(502).json({ error: 'Unable to deliver order enquiry.' });
  }
  return res.status(200).json({ ok: true });
}
