const RESEND_ENDPOINT = 'https://api.resend.com/emails';

export async function sendEmail({ from, to, replyTo, subject, text, html }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  const cleanFrom = String(from || '').trim().replace(/^["']|["']$/g, '');
  if (!apiKey || !cleanFrom) {
    throw new Error('EMAIL_NOT_CONFIGURED');
  }

  const recipients = Array.isArray(to) ? to.filter(Boolean) : [to].filter(Boolean);
  if (!recipients.length) {
    throw new Error('NO_RECIPIENTS');
  }

  const payload = { from: cleanFrom, to: recipients, subject, text };
  if (html) payload.html = html;
  if (replyTo) payload.reply_to = replyTo;

  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    let providerBody = '';
    try {
      providerBody = await response.text();
    } catch {
      // Ignore body read failures.
    }
    console.error('Resend API error', response.status, providerBody);
    throw new Error('EMAIL_SEND_FAILED');
  }

  try {
    return await response.json();
  } catch {
    return { ok: true };
  }
}
