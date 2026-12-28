import { ensureOrderNotificationsTable, getSql, isDatabaseConfigured } from './db.js';
import { sendEmail } from './email.js';
import { escapeHtml, isValidEmail } from './http.js';
import { computeOrderFromCart, formatPrice, STORE_CONTACT } from './products.js';

export function cleanEnv(value) {
  return String(value || '').trim().replace(/^["']|["']$/g, '');
}

export function parsePaystackMetadata(rawMetadata) {
  if (rawMetadata == null) return {};
  if (typeof rawMetadata === 'string') {
    const trimmed = rawMetadata.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof rawMetadata === 'object' && !Array.isArray(rawMetadata)) {
    return rawMetadata;
  }
  return {};
}

function getLineTotalGhs(item) {
  if (Number.isFinite(Number(item?.lineTotalGhs))) {
    return Number(item.lineTotalGhs);
  }
  const qty = Number(item?.quantity);
  const quantity = Number.isFinite(qty) && qty > 0 ? qty : 1;
  const unitPrice = Number(item?.unitPriceGhs ?? item?.priceGhs ?? item?.price);
  if (Number.isFinite(unitPrice)) {
    return unitPrice * quantity;
  }
  return 0;
}

function formatLineItemsText(items) {
  return items
    .map(item => {
      const name = String(item?.name || 'Item');
      const id = String(item?.id || 'unknown');
      const size = String(item?.size || 'N/A');
      const quantity = Number.isFinite(Number(item?.quantity)) ? Number(item.quantity) : 1;
      const lineTotal = getLineTotalGhs(item);
      return `- ${name} (${id}) · Size ${size} × ${quantity} · ${formatPrice(lineTotal)}`;
    })
    .join('\n');
}

function formatLineItemsHtml(items) {
  return items
    .map(item => {
      const name = String(item?.name || 'Item');
      const size = String(item?.size || 'N/A');
      const quantity = Number.isFinite(Number(item?.quantity)) ? Number(item.quantity) : 1;
      const lineTotal = getLineTotalGhs(item);
      const label = `${escapeHtml(name)} — Size ${escapeHtml(size)} × ${escapeHtml(quantity)}`;
      return `<tr><td style="padding:10px 0;border-bottom:1px solid #d7e1d9">${label}</td><td style="padding:10px 0;border-bottom:1px solid #d7e1d9;text-align:right;white-space:nowrap">${escapeHtml(formatPrice(lineTotal))}</td></tr>`;
    })
    .join('');
}

/**
 * Sends the store notification email and buyer receipt email for a verified paid Paystack charge.
 * Uses an atomic Neon DB claim on `order_notifications` when configured so webhook and verify
 * send emails at most once per reference. Releases the claim if sending the store email fails.
 */
export async function sendPaidOrderEmails(data) {
  const reference = String(data?.reference || '').trim();
  const amountPesewas = Math.round(Number(data?.amount));
  const paidGhs = Number(data?.amount) / 100;

  if (!reference || data?.currency !== 'GHS' || !Number.isFinite(paidGhs) || paidGhs <= 0 || !Number.isFinite(amountPesewas) || amountPesewas <= 0) {
    console.error('Unexpected Paystack charge currency/amount', reference, data?.currency, data?.amount);
    return { ok: false, sent: false, flagged: true, reason: 'invalid_currency_or_amount' };
  }

  const resendApiKey = cleanEnv(process.env.RESEND_API_KEY);
  const fromEmail = cleanEnv(process.env.ORDER_FROM_EMAIL);
  const storeEmail = cleanEnv(process.env.ORDER_TO_EMAIL);

  if (!resendApiKey || !fromEmail || !storeEmail) {
    console.warn('Order email env vars not configured; skipping order emails for', reference);
    return { ok: true, sent: false, skipped: true, reason: 'email_not_configured' };
  }

  const metadata = parsePaystackMetadata(data.metadata);
  const buyer = metadata.buyer && typeof metadata.buyer === 'object' ? metadata.buyer : {};
  const delivery = metadata.delivery && typeof metadata.delivery === 'object' ? metadata.delivery : {};

  const orderCheck = computeOrderFromCart(metadata.items);
  const items = orderCheck.ok ? orderCheck.items : (Array.isArray(metadata.items) ? metadata.items : []);
  const amountMatches = orderCheck.ok && Math.round(orderCheck.totalGhs * 100) === amountPesewas;
  if (!amountMatches) {
    console.error('Paystack paid amount mismatch', { reference, paidGhs, expected: orderCheck.totalGhs });
  }

  const buyerEmail = String(buyer.email || data.customer?.email || '').trim();
  const buyerName = String(buyer.name || 'Customer').trim();
  const buyerPhone = String(buyer.phone || '').trim();

  let sql = null;
  let claimed = false;

  if (isDatabaseConfigured()) {
    try {
      sql = getSql();
      await ensureOrderNotificationsTable(sql);
      const inserted = await sql`
        INSERT INTO order_notifications (reference, amount_pesewas, buyer_email)
        VALUES (${reference}, ${amountPesewas}, ${buyerEmail || null})
        ON CONFLICT (reference) DO NOTHING
        RETURNING reference
      `;
      if (!Array.isArray(inserted) || inserted.length === 0) {
        return { ok: true, sent: false, alreadyNotified: true };
      }
      claimed = true;
    } catch (error) {
      console.error('Failed to claim order notification in DB', reference, error.message);
      sql = null;
      claimed = false;
    }
  }

  const mismatchBanner = amountMatches
    ? ''
    : '\n⚠️ WARNING: Paid amount does not match current catalog total. Please verify before fulfilling.\n';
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
    if (claimed && sql) {
      try {
        await sql`DELETE FROM order_notifications WHERE reference = ${reference}`;
      } catch (releaseError) {
        console.error('Failed to release order notification claim', reference, releaseError.message);
      }
    }
    return { ok: false, sent: false, storeSent: false, receiptSent: false, reason: 'store_email_failed' };
  }

  let receiptSent = false;
  if (isValidEmail(buyerEmail)) {
    const itemsText = items.length ? formatLineItemsText(items) : 'No item metadata';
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
          <p style="font-size:12px;color:#7b8a80;margin-top:32px">Questions? Reply to this email or <a href="${escapeHtml(STORE_CONTACT.whatsappUrl)}" style="color:#0b6435;font-weight:bold;text-decoration:underline">message us on WhatsApp</a>.</p>
        </div>
      </div>
    `;

    try {
      await sendEmail({
        from: fromEmail,
        to: [buyerEmail],
        replyTo: storeEmail,
        subject: `Your House of Aura order confirmation (${reference})`,
        text: `Hi ${buyerName},\n\nThank you for your House of Aura order.\nReference: ${reference}\nTotal paid: ${formatPrice(paidGhs)}\n\nItems:\n${itemsText}\n\nDelivery: ${delivery.address || ''}${delivery.location ? `, ${delivery.location}` : ''}\n\nQuestions? Reply to this email or message us on WhatsApp: ${STORE_CONTACT.whatsappUrl}`,
        html: receiptHtml
      });
      receiptSent = true;
    } catch (error) {
      // Log receipt error but keep the claim since the store notification succeeded.
      console.error('Failed to send buyer receipt email', reference, error.message);
    }
  }

  return { ok: true, sent: true, storeSent: true, receiptSent };
}
