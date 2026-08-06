# QVSP Shop

A self-hosted storefront for selling Valorant accounts through the **QVSP Reseller API**, ready to deploy on Railway as a single service. It pulls QVSP's live stock, lets buyers pay by card or crypto, and hands over the login the moment payment lands — with an admin panel for pricing, orders, earnings and replacements.

The design matches the uploaded SellAuth theme (near-black `#06060c`, crimson accent `#d71539`, *Play* font).

> **Note on SellAuth:** a SellAuth *theme* can't run on Railway — it renders inside SellAuth's own platform. This app is the standalone alternative: it reproduces the theme's look and talks to QVSP directly, so the whole thing (shop + checkout + admin) is one Railway app you control. If instead you want to keep selling *on* SellAuth, you'd upload the theme to SellAuth and run only a small middleware here — ask and I'll build that variant.

---

## How it works

```
Buyer → your shop (Railway) ──POST /orders──▶ QVSP  ──▶ card/crypto checkout
   ▲                                             │
   └──────── login shown on order page ◀── webhook/poll delivers credentials
```

1. Shop pulls `GET /stock` from QVSP, applies your markup, hides your cost.
2. Buyer clicks **Buy** → your server calls `POST /orders`, reserves that exact account, gets a checkout URL.
3. Buyer pays on QVSP's hosted checkout (card, and crypto if enabled). **You never touch card data or need Stripe.**
4. QVSP webhook (or the built-in poller as a safety net) delivers the credentials → shown on the buyer's order page.
5. Your markup accrues to your QVSP balance; QVSP pays it out in crypto on request (min $50).

Account ids from QVSP are temporary, so the shop re-resolves each account by a stable **fingerprint** at buy time — no stale-id failures.

---

## Deploy to Railway

1. Push this folder to a GitHub repo.
2. On [railway.app](https://railway.app): **New Project → Deploy from GitHub repo**, pick it. Nixpacks builds it automatically (`npm start`).
3. **Variables** tab — set:
   | Variable | Value |
   |---|---|
   | `QVSP_API_KEY` | your key from qvsp.net → Earn → *Get your API key* |
   | `ADMIN_PASSWORD` | a long password for `/admin` |
   | `SHOP_NAME` | your shop name (optional) |
   | `DATA_DIR` | `/data` |
4. **Settings → Networking → Generate Domain.** Copy it, then add one more variable:
   | `PUBLIC_URL` | `https://your-domain.up.railway.app` |
   Redeploy. On boot the app registers its QVSP delivery webhook automatically.
5. **Settings → Volumes → New Volume**, mount path `/data`. This keeps your order history and delivered logins across redeploys. (Even without it you're safe: QVSP re-serves completed logins via `GET /orders/{id}` indefinitely.)

That's it. Visit your domain for the shop, `/admin` for the panel.

### Run locally

```bash
cp .env.example .env      # fill in QVSP_API_KEY + ADMIN_PASSWORD
npm install
npm run dev               # http://localhost:3000  (admin at /admin)
```

---

## Admin panel (`/admin`)

- **Dashboard** — what QVSP owes you, wallet balance, order counts, payout status, webhook health.
- **Orders** — every order, its status, cost → sale price, delivered username.
- **Live stock** — current QVSP stock with your cost, your price and margin side by side.
- **Settings** — set your markup (percent or fixed, optional `.99` rounding), delivery mode, and register/test the webhook.
- **Replacements** — file a dead-login claim (`login`/`banned`/`mfa`/`other`) and check ticket status. Approved claims refund into your QVSP wallet.

---

## Pricing & delivery modes

- **Markup** is applied live to every stock item; buyers never see your QVSP cost.
- **Delivery mode** (Settings):
  - **Checkout** (default, recommended for a public site) — QVSP collects the money and delivers. You do nothing but set the price.
  - **Wallet** — you pay QVSP from your prepaid balance at your cost and get the login instantly, *without* a QVSP checkout. Only use this if you collect the buyer's money some other way, since the public shop won't charge them in this mode.

---

## Security notes

- `QVSP_API_KEY` and the webhook secret stay server-side. The `/api/stock` response strips your cost.
- Webhook requests are verified with HMAC-SHA256 over `timestamp.body`, with a 5-minute replay window and delivery-id de-duplication.
- Admin sessions are signed cookies; set a strong `ADMIN_PASSWORD`.

## Legal

Reselling Valorant accounts is against Riot's Terms of Service — that's a business risk you take on, independent of this software. Accounts are sold as-is (NFA); the 15-minute dead-login replacement is the entire warranty QVSP provides.
