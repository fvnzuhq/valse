# QVSP Reseller API

Sell QVSP Valorant accounts on your own website. You pull our live stock, we hold the account while your buyer pays by card, and we hand you the login the second the money lands.

**Base URL:** `https://nfa.qvsp.net/partner/v1`
**Auth:** every request needs the header `Authorization: Bearer YOUR_API_KEY`
**Format:** JSON in, JSON out. Errors look like `{"ok": false, "error": "code", "message": "..."}`

Keep your key secret and server side. Never put it in browser code.

**Getting your key:** log in at [qvsp.net](https://qvsp.net), open the **Earn** tab, and click **Get your API key** on the NFA Reselling card. It is shown once, so copy it straight away. The same card is where you set the crypto wallet we pay you on, watch your sales and balance, and rotate your key if it ever leaks.

---

## How a sale works

1. **Pull stock.** `GET /stock` gives you every available account with a price. That price is YOUR cost.
2. **Show it on your site** at whatever price you want (must be at least your cost).
3. **Buyer clicks buy.** Your server calls `POST /orders`. We reserve that exact account (nobody else can buy it) and give you back a checkout URL.
4. **Send your buyer to that URL.** They pay on a page hosted by our payment provider. If crypto is enabled for your account, you also get a `crypto_checkout_url` and can show a "Pay with crypto" button next to card.
5. **Wait for the account.** Two ways, pick either:
   - **Webhook (recommended).** Register a URL once and we POST the login to your server the moment the payment lands. See [Webhooks](#webhooks-stop-polling).
   - **Poll `GET /orders/{id}`.** When `status` is `completed`, the response contains the account login.

   Both give you the identical order object, and both work the same whether your buyer paid by card or crypto.
6. **Show the login to your buyer.** Done.

Your profit is your price minus our price. We pay it out to you in crypto on request.

If nobody pays before the reservation expires, it is released and the account goes back on sale. Always use the `expires_at` in the order response as the deadline (30 minutes for card only, 60 minutes when crypto is enabled, because crypto takes longer to confirm).

---

## Money

- Our price to you is the `price` shown in `GET /stock`. That is your cost.
- You set your own sale price. It must be at least our price.
- Your buyer's card is charged your sale price plus the card processor's own fee, added on the payment page (about 12.5 percent; the exact total is shown to your buyer before they pay). Your sale price reaches us intact.
- Crypto is charged your sale price plus a similar service fee (about 10 percent plus 0.50), so your buyer pays about the same either way and your sale price still reaches us intact. Crypto payments are final and cannot be charged back.
- Your markup (your sale price minus our price) accrues per completed order. Check it with `GET /earnings`, and we send it to your crypto wallet when you ask.
- **Payouts start at $50 owed.** Under that it stays on your balance and rolls into the next payout, so nothing is ever lost.

---

## Paying from your wallet (skip the checkout)

Instead of sending every buyer to a card checkout, you can keep a **wallet** with us and pay for orders straight out of it. You collect from your own buyer however you like; we just take your cost from your balance and hand you the login on the spot.

- **Top up** your wallet on [qvsp.net](https://qvsp.net) (card or crypto), or ask QVSP to credit it.
- **Point an order at it:** add `"pay_with": "wallet"` to `POST /orders`. We charge your wallet your cost, reserve the account, and return it **already `completed` with the login in the same response**. No checkout, no waiting.
- **If your wallet is short**, the order does not fail: we fall back to a normal checkout for it, and the response comes back with a `checkout_url` and `"wallet_insufficient": true`. Either send your buyer to that checkout, or top up your wallet and place a **new order with a new `idempotency_key`** to pay from the wallet. Reusing the same key just returns that same checkout link, it does not re-charge the wallet.
- **Check your balance** any time with `GET /balance`, or read `wallet_balance` on `GET /earnings`.
- **It is your money.** Unused balance can be withdrawn like any QVSP balance, whenever you want.
- **Replacement refunds land here.** When a replacement is approved, we credit the refund back into this wallet for you to reuse.

Leave `pay_with` off (or set it to `"checkout"`) and orders work exactly as before: you get a `checkout_url` and send your buyer to it.

---

## Endpoints

### `GET /ping`
Check your key works.

```json
{"ok": true, "partner": "Your Shop", "products": ["skinned", "ranked"]}
```

### `GET /regions?kind=skinned`
Which regions have stock, and how much.

```json
{"ok": true, "regions": [{"code": "NA", "count": 42}, {"code": "EU", "count": 17}]}
```

### `GET /stock?kind=skinned&region=NA`
Live stock. `kind` is `skinned` or `ranked`. `price` is YOUR cost in USD.

```json
{
  "ok": true,
  "items": [
    {
      "id": "9f2ab41c77de0e51",
      "kind": "skinned",
      "region": "NA",
      "level": 87,
      "rank": "Gold 2",
      "peak": "Platinum 1",
      "vp": 1420,
      "skin_count": 23,
      "skins": ["Prime Vandal", "Reaver Sheriff"],
      "last_played": "2026-05-02",
      "price": 12.60
    }
  ]
}
```

That example is a **skinned** account. `vp`, `skin_count`, `skins` and `last_played` are skinned-only. A **ranked** item has just `id`, `kind`, `region`, `level`, `rank`, `peak` and `price`, and its credentials come back without the skin fields.

The `id` is what you pass to `POST /orders`. It is temporary: it changes whenever our service restarts. Always order against a freshly fetched `id`. A stale `id` returns a `sold` error and never charges anyone.

Never show our `price` to your buyers. That is your cost.

### `POST /orders`
Reserve an account and get a checkout link for your buyer.

Request:
```json
{
  "kind": "skinned",
  "id": "9f2ab41c77de0e51",
  "sale_price": 19.99,
  "idempotency_key": "your-order-1041",
  "buyer_email": "buyer@example.com",
  "return_url": "https://yoursite.com/order/1041/done",
  "cancel_url": "https://yoursite.com/order/1041/cancelled"
}
```

- `sale_price` is what YOUR buyer pays. Must be at least our price for that account. Required for a checkout order; not needed for a `wallet` order (you buy at your cost).
- `idempotency_key` is your own unique string for this order (8 to 64 characters). This is what makes retries safe.
- `buyer_email` is optional but recommended: your buyer gets a receipt with our terms, which protects you both if they ever dispute the card charge.
- `return_url` and `cancel_url` are optional. Your buyer lands there after paying or cancelling.
- `pay_with` is optional. `"checkout"` (default) reserves the account and returns a checkout link for your buyer. `"wallet"` pays from your QVSP wallet at your cost and delivers the login instantly, no checkout (and no `sale_price` needed). See [Paying from your wallet](#paying-from-your-wallet-skip-the-checkout).

Response:
```json
{
  "ok": true,
  "order_id": 1041,
  "status": "pending_payment",
  "kind": "skinned",
  "region": "NA",
  "owner_price": 12.60,
  "sale_price": 19.99,
  "markup": 7.39,
  "checkout_url": "https://moneymotion.io/checkout/...",
  "crypto_checkout_url": "https://nowpayments.io/payment/...",
  "expires_at": "2026-07-14T09:30:00Z"
}
```

Send your buyer to `checkout_url` for card. If `crypto_checkout_url` is present (crypto is enabled for your account), you can also show it as a "Pay with crypto" button. Both cost your buyer about the same and deliver the same way; whichever your buyer completes first finishes the order. Once `status` is no longer `pending_payment`, stop showing the pay buttons so nobody pays twice.

**Paid from your wallet** (`"pay_with": "wallet"`): there is no checkout step. The order comes back already `completed`, marked `"paid_from": "wallet"`, with the login right there:

```json
{
  "ok": true,
  "order_id": 1042,
  "status": "completed",
  "paid_from": "wallet",
  "owner_price": 12.60,
  "account_username": "example_user",
  "completed_at": "2026-07-14T09:12:44Z",
  "credentials": {"username": "example_user", "password": "example_pass", "region": "NA", "rank": "Gold 2", "level": 87}
}
```

Almost always this comes back `completed` with the login inline. Rarely, if final delivery is still settling, you get `status: "paid"` and no `credentials` yet: just poll `GET /orders/{id}` until `completed` (a second or two).

If your wallet could not cover it, you get the normal checkout response instead, plus `"wallet_insufficient": true`. Either use that checkout, or top up your wallet and place a **new order with a new `idempotency_key`** to pay from the wallet. Reusing the same key only returns the existing checkout link, it never re-charges the wallet.

### `GET /orders/{order_id}`
Poll this until `status` is `completed`. Poll every 3 to 5 seconds; delivery is usually a few seconds after payment. If you set up a [webhook](#webhooks-stop-polling) you do not need to poll at all, we push this same object to you instead.

Completed:
```json
{
  "ok": true,
  "order_id": 1041,
  "status": "completed",
  "account_username": "example_user",
  "sale_price": 19.99,
  "completed_at": "2026-07-14T09:12:44Z",
  "credentials": {
    "username": "example_user",
    "password": "example_pass",
    "region": "NA",
    "rank": "Gold 2",
    "peak": "Platinum 1",
    "level": 87,
    "vp": 1420,
    "skin_count": 23,
    "skins": ["Prime Vandal", "Reaver Sheriff"]
  }
}
```

Credentials are returned on `GET /orders/{id}` for a completed order **indefinitely**, so you can always re-fetch a login you missed. (A revoked key is capped to 24 hours, so killing a leaked key stops it pulling your history.) Still store them your side when you receive them; do not rely on re-fetching as your only copy.

### `GET /orders?limit=50`
Your recent orders. Passwords are never included in the list.

### `POST /orders/{order_id}/cancel`
Release the account early (your buyer walked away). Only works while the order is still `pending_payment`.

**Important:** cancelling does not kill the checkout link that was already issued. Stop showing that URL to your buyer. If they somehow pay it anyway and the account is still free, we complete the order normally; if the account is gone, we contact QVSP support to refund them.

### `GET /balance`
Your wallet balance, the pool a `pay_with: "wallet"` order draws from.

```json
{"ok": true, "balance": 40.00, "currency": "USD"}
```

Top it up on [qvsp.net](https://qvsp.net). It is your money: unused balance is withdrawable like any QVSP balance.

### `GET /earnings`
What we owe you, plus your wallet balance.

```json
{
  "ok": true,
  "wallet_balance": 40.00,
  "unsettled_markup": 214.60,
  "refund_credits_owed": 12.60,
  "total_owed": 227.20,
  "orders_unsettled": 18,
  "min_payout": 50.00,
  "payable": true,
  "short_by": 0.00
}
```

Ask QVSP to pay it out and we send it to your crypto wallet.

**Minimum payout: $50.** `total_owed` has to reach $50 before we send anything. Nothing is lost below that, it just stays on your balance and rolls into the next payout. `payable` tells you if you are over the line, and `short_by` is how much more you need.

**Send QVSP your crypto wallet address (coin, network, address) before your first payout**, otherwise there is nowhere to send your money.

### Check your sales from Discord

You do not need the API for this. **DM the QVSP NFA bot the word `sales`** (or `/sales`) and it replies with:

- how many accounts you have sold
- what your customers paid you in total
- what you paid us
- your profit
- what we still owe you
- your last 10 sales

Only your Discord account can see this. Ask QVSP when you want the money sent.

---

## Webhooks (stop polling)

Give us a URL and we POST the event to your server the moment it happens, usually within a second of the payment landing. You get the same order object you would have polled for, credentials and all, so your buyer sees their login without waiting on your next poll.

### Set it up

`PUT /webhook`

```json
{"url": "https://yoursite.com/qvsp/webhook"}
```

Response:

```json
{"ok": true, "webhook_url": "https://yoursite.com/qvsp/webhook", "secret": "qvsp_whsec_xxxxxxxx"}
```

That `secret` is how you prove a request really came from us. Store it somewhere safe. It is returned every time you set the URL, so you can always read it back by setting the same URL again. Send `"rotate_secret": true` to mint a new one, which kills the old one immediately.

Rules for the URL:

- Must be `https://`. We will not send account credentials over plain http.
- Must resolve to a public internet address. localhost and private ranges are rejected.
- We never follow redirects. Give us the final URL.

`GET /webhook` shows your current URL and your delivery counters (delivered, pending, failed, plus the last one and why it failed).
`DELETE /webhook` switches it off and you go back to polling.
`POST /webhook/test` fires a `webhook.test` event at your endpoint right now and hands back exactly what your server answered:

```json
{"ok": true, "result": {"delivered": true, "status_code": 200, "response": ""}}
```

`delivered` is true only on a 2xx. On a refusal you get the status code, and on a network problem you get an `error` string instead. The test is sent once and never retried, so it does not touch your real event queue. Use it while you are building, it is the fastest way to find out your signature check is wrong.

### What we send

A POST with `Content-Type: application/json` and these headers:

| Header | What it is |
|---|---|
| `X-QVSP-Event` | the event name |
| `X-QVSP-Delivery` | delivery id. Unique per event, and the SAME across retries of that event. |
| `X-QVSP-Attempt` | 1 on the first try, 2 on the first retry, and so on |
| `X-QVSP-Timestamp` | unix seconds. Part of what is signed. |
| `X-QVSP-Signature` | `sha256=` followed by the hex HMAC |

Body:

```json
{
  "event": "order.completed",
  "sent_at": "2026-07-29T09:12:44Z",
  "order": {
    "order_id": 1041,
    "status": "completed",
    "account_username": "example_user",
    "sale_price": 19.99,
    "completed_at": "2026-07-29T09:12:44Z",
    "credentials": {"username": "example_user", "password": "example_pass", "region": "NA", "rank": "Gold 2", "level": 87}
  }
}
```

`order` holds exactly the same fields `GET /orders/{id}` gives you, so both can feed the same handler. The only difference is where they sit: the poll response puts them at the top level next to `"ok": true`, the webhook nests them under `"order"`.

We only queue an event if a webhook URL is set at the moment it happens, so register your URL before you start selling. Switching it off with `DELETE /webhook` also throws away anything still queued for you, so turning it back on later will never dump a backlog of old events on your server.

| Event | When | What to do |
|---|---|---|
| `order.completed` | Payment landed and the account is yours. | Show the login to your buyer. |
| `order.expired` | Nobody paid in time, the account went back on sale. | Close the buyer's checkout and stop showing the pay link. |
| `order.paid_late` | Your buyer paid after the hold lapsed and the account was already gone. | No account is delivered and **no refund is issued** (they paid after the deadline). Handle your own buyer however you see fit. |
| `webhook.test` | You called `POST /webhook/test`. | Nothing, it is a wiring check. It carries no `order` and is never retried. |

### Verify the signature (do not skip this)

Anyone on the internet can POST to your URL. Check every request:

1. Signed string is the timestamp header, a full stop, then the **raw request body**: `1753776764.{"event":"order.completed",...}`
2. HMAC-SHA256 it with your secret.
3. Compare the hex against whatever follows `sha256=`, using a constant-time compare.
4. Reject anything with a timestamp more than 5 minutes old, so a captured request cannot be replayed at you later.

You must use the **raw body bytes exactly as received**. If your framework parses the JSON and you re-serialise it, the bytes change and the signature will never match.

Node / Express:

```js
const crypto = require('crypto');

app.post('/qvsp/webhook', express.raw({type: 'application/json'}), (req, res) => {
  const ts  = req.get('X-QVSP-Timestamp') || '';
  const got = (req.get('X-QVSP-Signature') || '').replace('sha256=', '');
  const want = crypto.createHmac('sha256', process.env.QVSP_WEBHOOK_SECRET)
                     .update(ts + '.' + req.body.toString('utf8'))
                     .digest('hex');
  if (got.length !== want.length ||
      !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return res.sendStatus(401);
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return res.sendStatus(401);

  const evt = JSON.parse(req.body.toString('utf8'));
  storeIt(req.get('X-QVSP-Delivery'), evt);   // your job, must be idempotent
  res.sendStatus(200);
});
```

Python / Flask:

```python
@app.post("/qvsp/webhook")
def qvsp_webhook():
    ts  = request.headers.get("X-QVSP-Timestamp", "")
    got = request.headers.get("X-QVSP-Signature", "").replace("sha256=", "")
    want = hmac.new(QVSP_WEBHOOK_SECRET.encode(),
                    f"{ts}.{request.get_data(as_text=True)}".encode(),
                    hashlib.sha256).hexdigest()
    if not hmac.compare_digest(got, want):
        return "", 401
    if abs(time.time() - int(ts or 0)) > 300:
        return "", 401
    store_it(request.headers.get("X-QVSP-Delivery"), request.get_json())
    return "", 200
```

### Answering us

Reply **2xx** and we mark it delivered. Anything else, or taking longer than **10 seconds**, counts as a failure.

Retries: immediately, then **30 seconds, 2 minutes, 10 minutes, 30 minutes, 2 hours**. Six attempts in total, then we stop and log it.

Store the event and answer 2xx first, then do your slow work. If you deliver the account to your buyer before replying and that takes 12 seconds, we will have already given up on that attempt and will send it again.

**Handle duplicates.** A retry can land after you already processed the first attempt. Key off `X-QVSP-Delivery`, or off `order_id` plus the event name, and ignore anything you have seen before.

**Keep a poll as your safety net.** If your server is down for all six attempts nothing is lost: the order is still `completed` and `GET /orders/{id}` still hands over the credentials for 24 hours. A daily sweep over `GET /orders` catching anything your handler missed is cheap insurance, and it is the difference between one bad deploy costing you nothing and it costing you a day of undelivered sales.

---

## Order statuses

| Status | Meaning |
|---|---|
| `pending_payment` | Account reserved, waiting for your buyer to pay. Expires 30 min after creation. |
| `paid` | Card payment landed. We are finalising, usually within seconds. |
| `completed` | Done. Credentials available on `GET /orders/{id}`. |
| `expired` | Nobody paid in time. The account went back on sale. No charge was made. |
| `cancelled` | You cancelled it. Account back on sale. |
| `refunded` | A replacement was approved. See Replacements below. |
| `paid_late` | Payment landed after the deadline and the account was already gone. No delivery, and **no refund** (they paid too late). Handle your own buyer as you see fit. |

**A late payment can revive an expired order.** If a checkout could not be voided in time and the buyer pays late, an order that already fired `order.expired` can still finish as `completed` (the account was still free, so it is delivered) or `paid_late` (account gone). The later event is authoritative: treat `completed` as final, it carries the login.

---

## Replacements

Accounts are sold **as-is (NFA)**. A replacement is only for an account that **does not log in**.

**A replacement is a REFUND, not a new account.** If we approve it, we credit the refund straight into your **QVSP wallet** (check `GET /balance`) for you to reuse; we never send a second account. Filing through this API is the recommended way to get a bad account sorted: every claim is reviewed by a QVSP auditor through our ticketing. How you then make it right with your own buyer is entirely up to you: a refund, store credit, a coupon, or a replacement you source yourself. You are never required to handle your buyer any particular way.

**Covered:** the login does not work, the account is banned, or it is locked behind MFA.
**Not covered (auto-denied instantly):** rank, region, skins, level. Those are exactly what was listed, so they are not replaceable.

**The window is 15 minutes from purchase.** Your buyer must test the account fast, and your site must file the claim inside that window. After 15 minutes we cannot help.

### `POST /replace`
```json
{"account_username": "example_user", "category": "login", "reason": "Buyer says password is rejected"}
```
`category` is one of: `login`, `banned`, `mfa`, `other`. (`rank`, `region`, `skins`, `level` are rejected on the spot.)

Response: `{"ok": true, "ticket_id": 88, "status": "pending_create"}`

### `GET /replace/{ticket_id}`
Poll for the outcome.

```json
{
  "ok": true,
  "ticket": {"id": 88, "status": "approved", "account_username": "example_user"},
  "messages": [{"id": 1, "author_name": "QVSP", "body": "Checked, login is dead. Approved."}],
  "resolution": "refund",
  "credited_to": "wallet",
  "refund_amount": 19.99
}
```

Ticket statuses: `pending_create`, `open`, `approved`, `denied`, `closing`, `closed`, `error`. `error` is terminal (stop polling and contact us).

When `status` is `approved`:
- `resolution` is `refund`.
- `refund_amount` is what your buyer paid, so it is what **you refund your buyer** (their full sale price).
- `credited_to` is `wallet`: we put the refund straight into your **QVSP wallet** so you can spend it again on your next order. Check it with `GET /balance`.

On the other terminal endings (`denied`, `closed`, `error`) the response carries `resolution` set to that same word, so you can branch on `resolution` for every finished ticket.

A human auditor may review the claim, so approval is not always instant.

### `POST /replace/{ticket_id}/say`
Add a message to the ticket: `{"body": "Buyer sent a screenshot of the error"}`

### `POST /replace/{ticket_id}/proof`
Upload video or image proof as multipart form data, field name `file`. Video is the strongest evidence for a dead login.

You don't need to be in the QVSP Discord for replacements. We review each claim on our side and the outcome comes back to you through the API. The Discord ID you registered is only used to identify your sales.

---

## Errors

| Code | HTTP | What to do |
|---|---|---|
| `unauthorized` | 401 | Bad key, or your key was switched off. A switched-off key can still read orders that were already paid for. |
| `product_not_enabled` | 403 | Your key is not allowed to sell that kind. |
| `bad_request` | 400 / 404 / 409 / 413 | Missing or bad field, unknown order/ticket, or an upload that was too big. The `message` says which. |
| `sold` | 409 | That account is gone. Re-fetch stock and pick another. Nobody was charged. |
| `bad_price` | 400 | Your `sale_price` is below our price. |
| `failed_check` | 409 | The account failed our live login test. No checkout was created. Pick another. |
| `not_covered` | 409 | That replacement reason is not covered (rank, region, skins, level). Accounts are sold as-is. |
| `not_eligible` | 409 | Outside the 15 minute window, or that account is not one of yours. |
| `too_many_pending` | 429 | You have 25 unpaid orders holding stock. Let them expire, cancel them, or wait for payment. |
| `in_progress` | 409 | You tried to cancel an order that is already paid. |
| `expired` | 409 | You tried to cancel an order that already expired. |
| `checkout_unavailable` | 502 | Our payment provider did not answer. **Retry with the SAME idempotency_key.** No charge was created. |
| `checkout_failed` | 502 | We could not void the checkout link on a cancel, so the order was left open. Try the cancel again in a moment. |
| `server_error` | 500 | Retry with the same idempotency_key. |

---

## Retries and idempotency (read this once, it saves you money)

Every `POST /orders` carries your own `idempotency_key`.

- **New key** = new order.
- **Same key again** = you get back the SAME order and the SAME checkout URL. It never creates a second order, never reserves a second account, and never charges anyone twice.

So if a request times out, the network drops, or you get a 500 or a `checkout_unavailable`, just **retry with the same key**. That is always safe. Generate a fresh key only for a genuinely new sale.

Set your HTTP client timeout to **at least 180 seconds** on `POST /orders`: skinned accounts run a live login check before we take your buyer's money, and that can take a while.

---

## Limits

- No rate limits. Pull stock and create orders as often as your shop needs.
- **Up to 25 unpaid orders at once.** An unpaid order is holding an account that nobody else can buy, so we cap how many you can sit on. Paid, expired and cancelled orders do not count. If you hit it you get `too_many_pending`: let some expire, cancel them, or wait for payment.
- Cancelling an order costs nothing.

---

## Terms

- Your buyers are **your** customers. You handle their support. They should never contact QVSP directly.
- Chargebacks from your buyers are **your** responsibility and come out of what we owe you.
- Accounts are sold as-is. The 15 minute dead-login replacement above is the entire warranty.
- We can revoke your key at any time. Orders already paid for still deliver, and anything we owe you is still paid out.
