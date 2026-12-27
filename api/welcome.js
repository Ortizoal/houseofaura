const RESEND_ENDPOINT = 'https://api.resend.com/emails';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const email = String(body.email || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (!process.env.RESEND_API_KEY || !process.env.ORDER_FROM_EMAIL) return res.status(500).json({ error: 'Welcome email is not configured.' });
  const html = `<div style="background:#f3f5ef;padding:36px 16px;font-family:Arial,sans-serif;color:#173b27"><div style="max-width:560px;margin:auto;background:#fff;padding:42px;border-top:5px solid #0b6435"><p style="letter-spacing:3px;font-size:12px;font-weight:bold;color:#0b6435">HOUSE OF AURA</p><h1 style="font-family:Georgia,serif;font-size:38px;font-weight:normal;margin:30px 0 14px">Welcome to your aura.</h1><p style="font-size:16px;line-height:1.7;color:#53665a">You’re officially in. Expect new pieces, styling notes and first access to the House of Aura edit — made for women who embrace their presence.</p><a href="${process.env.SITE_URL || 'https://houseofaura.com'}/#shop" style="display:inline-block;background:#0b6435;color:#fff;text-decoration:none;padding:15px 22px;margin-top:18px;font-weight:bold">Explore the collection →</a><p style="font-size:12px;line-height:1.6;color:#7b8a80;margin-top:40px">You’re receiving this because you signed up on House of Aura.</p></div></div>`;
  const response = await fetch(RESEND_ENDPOINT, { method:'POST', headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'}, body:JSON.stringify({from:process.env.ORDER_FROM_EMAIL,to:[email],subject:'Welcome to House of Aura',html,text:'Welcome to House of Aura. Explore the collection: '+(process.env.SITE_URL || 'https://houseofaura.com')+'/#shop'}) });
  if (!response.ok) return res.status(502).json({ error: 'Unable to send the welcome email.' });
  return res.status(200).json({ ok: true });
}
