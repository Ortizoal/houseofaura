const RESEND_ENDPOINT = 'https://api.resend.com/emails';

export async function sendEmail({ from, to, replyTo, subject, text, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !from) {
    throw new Error('EMAIL_NOT_CONFIGURED');
  }

  const recipients = Array.isArray(to) ? to.filter(Boolean) : [to].filter(Boolean);
  if (!recipients.length) {
    throw new Error('NO_RECIPIENTS');
  }

  const payload = { from, to: recipients, subject, text };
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
