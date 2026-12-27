# House of Aura

Ready-to-wear storefront for House of Aura built with vanilla HTML, CSS, ES modules, and Vercel serverless functions for **Paystack** checkout and **Resend** emails.

## Project Structure

- `index.html`, `styles.css`, `script.js` — Storefront UI (native `<dialog>` modals, `localStorage` cart, lazy loading, responsive layout)
- `lib/products.js` — **Single source of truth** for product catalog, images, sizes, and prices (shared by both browser UI and server APIs)
- `lib/http.js`, `lib/email.js` — Shared validation, escaping, safe URL resolution, and Resend email helpers
- `api/paystack/initialize.js` — Validates cart & delivery details, computes totals strictly server-side from `lib/products.js`, and initializes Paystack
- `api/paystack/webhook.js` — Verifies Paystack HMAC-SHA512 signatures on `charge.success` and sends store + buyer confirmation emails
- `api/paystack/verify.js` — Verifies transaction status on redirect back from Paystack
- `api/auth/signup.js`, `api/auth/login.js`, `api/auth/logout.js`, `api/auth/me.js` — User accounts backed by **Neon PostgreSQL** (`scrypt` password hashing + `HttpOnly` SHA-256-hashed sessions)
- `lib/db.js`, `lib/auth.js`, `sql/schema.sql` — Neon serverless client, auth helpers, and database schema
- `api/order.js` — Hardened manual order enquiry endpoint (sends strictly to `ORDER_TO_EMAIL`)
- `api/welcome.js` — Newsletter welcome email endpoint
- `assets/products/` — Normalized compressed product images
- `assets/archive/` — Upcoming dress photos & optimized reel saved out of the live catalog

## Updating Products & Prices

Edit `lib/products.js` only. Both the storefront display and Paystack server-side checkout totals update automatically from that file.

Note: The two **Enyo** entries are intentionally separate products with identical details:
- `id: 'enyo'` — 3 photos (`enyo-1.jpg`..`enyo-3.jpg`), `GH₵ 650`
- `id: 'enyo-coral-bloom'` — 2 red dress photos (`coral-bloom-1.jpg`, `coral-bloom-2.jpg`), currently `GH₵ 1` (temporary testing price — update before launch)

## Neon Database Setup (Accounts & Login)

1. In your **Neon** dashboard (or via Vercel's **Storage → Neon** integration), create a database and copy its pooled connection string.
2. Add it to Vercel environment variables as `DATABASE_URL` (Production + Preview).
3. Tables (`users` and `sessions`) are created automatically on the first signup/login request. You can also run `sql/schema.sql` manually in the Neon SQL Editor.

## Environment Variables

Copy `.env.example` to `.env` for local testing and configure the same variables in Vercel:

- `DATABASE_URL`
- `PAYSTACK_SECRET_KEY`
- `RESEND_API_KEY`
- `ORDER_TO_EMAIL`
- `ORDER_FROM_EMAIL`
- `SITE_URL`

## Paystack Webhook Setup

In the Paystack Dashboard (`Settings → API Keys & Webhooks`), set your Webhook URL to:

```text
https://<your-domain>/api/paystack/webhook
```

Order confirmation emails are only sent after Paystack posts a valid, HMAC-SHA512-signed `charge.success` event.
> **Note:** Paystack can retry webhooks. If you later add a database, store processed transaction references to guarantee strict idempotency.

## Deploying

Push to your connected GitHub repository on Vercel. `vercel.json` handles the `/contact` rewrite, asset caching headers, and baseline security headers.
