import crypto from 'node:crypto';
import { computeOrderFromCart, formatPrice } from '../../lib/products.js';
import { sendEmail } from '../../lib/email.js';
import { escapeHtml, isValidEmail, readRawBody } from '../../lib/http.js';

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

function formatLineItemsText(items) {
  return items
    .map(item => `- ${item.name} (${item.id}) · Size ${item.size} × ${item.quantity} · ${formatPrice(item.lineTotalGhs)}`)
    .join('\n');
}

function formatLineItemsHtml(items) {
  return items
    .map(item => {
      const label = `${escapeHtml(item.name)} — Size ${escapeHtml(item.size)} × ${escapeHtml(item.quantity)}`;
      return `<tr><td style="padding:10px 0;border-bottom:1px solid #d7e1d9">${label}</td><td style="padding:10px 0;border-bottom:1px solid #d7e1d9;text-align:right;white-space:nowrap">${escapeHtml(formatPrice(item.lineTotalGhs))}</td></tr>`;
    })
    .join('');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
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

  const data = event.data;
  const reference = String(data.reference || '');
  const metadata = data.metadata || {};
  const buyer = metadata.buyer || {};
  const delivery = metadata.delivery || {};
  const paidGhs = Number(data.amount) / 100;

  if (data.currency !== 'GHS' || !Number.isFinite(paidGhs) || paidGhs <= 0) {
    console.error('Unexpected Paystack charge currency/amount', reference, data.currency, data.amount);
    return res.status(200).json({ ok: true, flagged: true });
  }

  const orderCheck = computeOrderFromCart(metadata.items);
  const items = orderCheck.ok ? orderCheck.items : (Array.isArray(metadata.items) ? metadata.items : []);
  const amountMatches = orderCheck.ok && Math.round(orderCheck.totalGhs * 100) === Math.round(Number(data.amount));
  if (!amountMatches) {
    console.error('Paystack paid amount mismatch', { reference, paidGhs, expected: orderCheck.totalGhs });
  }

  const fromEmail = process.env.ORDER_FROM_EMAIL;
  const storeEmail = process.env.ORDER_TO_EMAIL;
  const buyerEmail = String(buyer.email || data.customer?.email || '').trim();
  const buyerName = String(buyer.name || 'Customer').trim();
  const buyerPhone = String(buyer.phone || '').trim();

  if (process.env.RESEND_API_KEY && fromEmail && storeEmail) {
    const mismatchBanner = amountMatches ? '' : '\n⚠️ WARNING: Paid amount does not match current catalog total. Please verify before fulfilling.\n';
    const storeText = [
      'House of Aura — PAID Order',
      mismatchBanner,
      `Reference: ${reference}`,
      `Amount paid: ${formatPrice(paidGhs)}`,
      '',
      `Buyer: ${buyerName}`,
      `Email: ${buyerEmail}`,
      `Phone: ${buyerPhone}`,
      `Delivery address: ${delivery.address || 'Not provided'}`,
      `City / region: ${delivery.location || 'Not provided'}`,
      `Delivery notes: ${delivery.notes || 'None'}`,
      '',
      'Items:',
      items.length ? formatLineItemsText(items) : 'No item metadata'
    ].join('\n');

    try {
      await sendEmail({
        from: fromEmail,
        to: [storeEmail],
        replyTo: isValidEmail(buyerEmail) ? buyerEmail : undefined,
        subject: `${amountMatches ? 'Paid' : 'Review'} House of Aura order (${reference})`,
        text: storeText
      });
    } catch (error) {
      console.error('Failed to send store order email', reference, error.message);
      return res.status(502).json({ error: 'Unable to send order notification.' });
    }

    if (isValidEmail(buyerEmail)) {
      const receiptHtml = `
        <div style="background:#f3f5ef;padding:36px 16px;font-family:Arial,sans-serif;color:#173b27">
          <div style="max-width:560px;margin:auto;background:#fff;padding:40px;border-top:5px solid #0b6435">
            <p style="letter-spacing:3px;font-size:12px;font-weight:bold;color:#0b6435;margin:0">HOUSE OF AURA</p>
            <h1 style="font-family:Georgia,serif;font-size:32px;font-weight:normal;margin:24px 0 12px">Thank you for your order.</h1>
            <p style="font-size:15px;line-height:1.65;color:#53665a">Hi ${escapeHtml(buyerName)}, we’ve received your payment and started preparing your pieces.</p>
            <p style="font-size:13px;color:#53665a;margin:18px 0"><strong>Reference:</strong> ${escapeHtml(reference)}</p>
            <table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0">
              <tbody>${formatLineItemsHtml(items)}</tbody>
              <tfoot>
                <tr>
                  <td style="padding:14px 0 0;font-weight:bold">Total paid</td>
                  <td style="padding:14px 0 0;text-align:right;font-weight:bold">${escapeHtml(formatPrice(paidGhs))}</td>
                </tr>
              </tfoot>
            </table>
            <p style="font-size:13px;line-height:1.6;color:#53665a;margin-top:24px">
              <strong>Delivery:</strong> ${escapeHtml(delivery.address || '')}${delivery.location ? `, ${escapeHtml(delivery.location)}` : ''}<br>
              Accra delivery typically takes 1–3 working days; other regions take 2–5 working days after confirmation.
            </p>
            <p style="font-size:12px;color:#7b8a80;margin-top:32px">Questions? Reply to this email or message us on WhatsApp.</p>
          </div>
        </div>
      `;

      try {
        await sendEmail({
          from: fromEmail,
          to: [buyerEmail],
          replyTo: storeEmail,
          subject: `Your House of Aura order confirmation (${reference})`,
          text: `Hi ${buyerName},\n\nThank you for your House of Aura order.\nReference: ${reference}\nTotal paid: ${formatPrice(paidGhs)}\n\nItems:\n${formatLineItemsText(items)}\n\nDelivery: ${delivery.address || ''}${delivery.location ? `, ${delivery.location}` : ''}`,
          html: receiptHtml
        });
      } catch (error) {
        // Log receipt error but still return 200 since the store notification succeeded.
        console.error('Failed to send buyer receipt email', reference, error.message);
      }
    }
  } else {
    console.warn('Order email env vars not configured; skipping webhook email for', reference);
  }

  return res.status(200).json({ ok: true });
}
