@AGENTS.md

# Kalacar shop (kalacar.in): guide for Claude

Kalacar is a small family business selling small devotional murtis (idols) for the car, the home
mandir (Devghar) and gifting. This repo is the customer-facing shop and the **API for the owner
dashboard** (`digisuraj/kalacar-web-dashboard`, a separate Vite app). The dashboard has no
database of its own: every `/api/admin/*` route lives here.

Hero product today: Cute Krishna Holding Bansuri, ₹699, 5 inches, 125 g, polyresin and marble,
glossy finish. Only use product facts the owner gives; never invent specs, reviews or counts.

## Stack

- Next.js 16 App Router (`cacheComponents` on), React 19, TypeScript, Tailwind 4.
  **Read `AGENTS.md`.** This Next.js differs from older versions; check `node_modules/next/dist/docs/`.
- MySQL through `mysql2` (`src/lib/catalogue-db.ts`). Tables are all named `kalacar_*`.
- Razorpay for payment (`src/lib/razorpay-payments.ts`, webhook `src/app/api/webhooks/razorpay`).
- Email by SMTP (`nodemailer`), web push (`web-push`), live updates (Pusher).
- Hosting: Hostinger. **Pushing to `main` deploys to the live site** (npm install, build, restart).

## Where things are

| Path | What |
|---|---|
| `src/app/` | Pages (home, `products/[slug]`, cart, checkout, order pages, policy pages) and `api/` routes |
| `src/app/api/admin/*` | Owner-only APIs used by the dashboard; each must call the owner check in `src/lib/customer-auth.ts` |
| `src/app/api/checkout/*` | Create order, verify payment, coupons, left-checkout leads, leaving survey |
| `src/components/` | UI. `storefront.tsx`, `home-sections.tsx`, `product-detail-client.tsx`, `bag-flow.tsx` (checkout), `trust.tsx`, `whatsapp-float.tsx`, `tracking-tags.tsx` |
| `src/data/site-content.ts` | Types and defaults for **everything the owner can edit** (home sections, product page, trust, footer…) |
| `src/data/page-defaults.ts` | Default text of policy pages (privacy, returns, shipping…) |
| `src/lib/catalogue-db.ts` | DB connection, table creation and migrations (`initialize()`) |
| `src/lib/` | One file per feature: `orders`-related, `coupons.ts`, `checkout-leads.ts`, `owner-emails.ts`, `customer-emails.ts`, `couriers.ts`, `campaigns.ts` + `visit-*.ts` (ad tracking), `tracking.ts` (Meta/Google tags), `seo.ts` … |
| `tests/unit/` | Vitest tests |
| `tests/browser/` | Playwright tests (they mock the API; see `mock-shop.ts`) |
| `qa/` | Full regression suites against a **separate test database** (see `qa/README.md`) |

## Rules (from the owner)

1. **Do not disturb the current look and flow.** Keep the theme, colours, fonts and spacing. New
   things must look like they were always there, on phone and desktop. Phone comes first; most
   buyers come from Instagram on a phone.
2. **Everything visible must be editable from the dashboard**: words, icons, and an on/off switch.
   Add the field and its default in `src/data/site-content.ts`, use it in the shop, and add the
   editor in the dashboard repo. Old saved settings must still load (fill missing fields with defaults).
3. **Honest trust only.** No fake "only 2 left", fake timers, fake buyer counts, fake reviews,
   or Cash on Delivery claims (COD is not offered). No free gift offer.
4. **Never put secrets in code, commits, chat or files.** Keys and passwords only go in
   Hostinger's environment variables and in your local `.env.local` (git-ignored). This repo is
   **public**. Also do not add personal emails or phone numbers that aren't already public on the site.
5. **Careful with the live database.** `catalogue-db.ts` accepts only the shop's one database
   name and user, so if `.env.local` holds the real DB settings, `npm run dev` reads and writes
   **live orders, products and customers**. Don't create, edit or delete data locally unless the
   owner agrees. Unit and Playwright tests mock the database and are safe. The `qa/` suites need
   a separate test database (`QA_DB_NAME`) and refuse to run without one.
6. Never commit `public/demo/`, `test-results/`, `.env*`, or screenshots.

## Database changes

There are no migration files. Add new tables with `CREATE TABLE IF NOT EXISTS` and new columns
with the "SHOW COLUMNS … LIKE … then ALTER TABLE" pattern inside `initialize()` in
`src/lib/catalogue-db.ts`. They run on the next start after deploy. Never drop or rename a
column holding real data.

## Environment variables (names only; values live in Hostinger and `.env.local`)

`DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD`, `NEXT_PUBLIC_SITE_URL`, `KALACAR_OWNER_EMAILS`
(comma list of Google accounts allowed into the dashboard), `GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET`,
`GOOGLE_MAPS_SERVER_KEY NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`, `RAZORPAY_WEBHOOK_SECRET` (Razorpay
keys themselves are saved from the dashboard), `SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD
MAIL_FROM MAIL_REPLY_TO`, `VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT`,
`META_CAPI_TOKEN` (and `META_CAPI_TEST_CODE` only while testing), `KALACAR_ALLOW_SEARCH`, `KALACAR_LOW_STOCK_THRESHOLD`.

## Run and check

```bash
npm install
npm run dev                    # http://localhost:3000
npx tsc --noEmit -p .          # types
npm test                       # unit tests (vitest)
npx playwright test            # browser tests; needs `npm run dev` running.
                               # Uses Brave by default; for Chrome set
                               # TEST_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
npm run build                  # MUST pass before any push: a broken build breaks the live site
```

Open pages once in the browser before running Playwright (the first dev compile is slow).
`npm run lint` has one known old warning in `whatsapp-float.tsx`.

## How to ship a change

1. `git switch -c feat/<short-name> origin/main`
2. Make the change, add or update tests, run the checks above (`npm run build` at least).
3. Commit, push, open a PR into `main`. If the change also needs a dashboard screen, open the
   matching PR in the dashboard repo with the **same branch name**, and **merge the shop PR first**
   (the dashboard calls the shop's API).
4. Merging to `main` deploys. After a deploy, open kalacar.in on a phone and check the page you changed.

## Features already built (so you don't rebuild them)

- Catalogue with colours/variants, stock, gift packaging, coupons, reviews, Google reviews, SEO
  settings and permalinks, festive overlay, store open/closed switch.
- Loading: every page carries the owner's texts, photos and logo (`site-content-cache.ts`, cleared on save), so the
  built-in defaults never show first; product and home pages also carry their products (`shop-open-products.ts`, `catalogue-seed.tsx`), then the
  browser refreshes them from `/api/products`. Hostinger stops the server after 5 quiet minutes, so shop data
  is requested with `fetch-retry.ts`; `load-problem.tsx` reloads a page left open across a deploy.
- "Buy 2" offer per product (`pair-offer.ts`, `pair-offer-card.tsx`): every two of the same colour cost the offer price. The card, bag, coupon preview
  and `reserveOrder` all use `lineTotal`; the order keeps the full unit price and `pair_saving`. Tapping the card sets the bag to exactly two of that colour and opens checkout; Buy now tops the bag up to the chosen quantity (`addUpTo`), never doubling it. Price, words, icon and switch are in the product form.
- Trust and checkout: trust strip (up to 4 items, reorderable), delivery dates by pincode above
  Add to bag, "Secured by" logos line, secure checkout title, saved/left checkouts, "Before you go"
  leaving survey with WhatsApp first (only on Back, at most once in 24 hours), floating WhatsApp button (on a product page only after the highlights are scrolled past). All editable with switches.
- Orders: Razorpay payment + webhook; only paid orders show in Orders, unpaid ones go to Checkouts;
  order sheet (called "Order reports" in the dashboard, with ad cost per month and net profit); WhatsApp orders entered by the owner; delete test orders; print label; Delhivery
  courier link; owner emails (new order, left checkout, test email); push alerts.
- Tracking: Meta Pixel / Google tags / Microsoft Clarity recordings (`tracking.ts`, `tracking-tags.tsx`). Anything that shows a customer's details needs `data-clarity-mask="true"`. Paid orders are also sent to
  Meta from the server (`meta-purchase.ts`, needs `META_CAPI_TOKEN`) with the same event ID as the Pixel,
  `purchase-<orderId>`, so Meta counts each sale once. Keep the two IDs identical.
- **Checkout steps** (`journey.ts` in the browser, `checkout-step-rules.ts`, `checkout-steps.ts`, `api/checkout/step`): how far every visit gets, from the product page to paid, with empty boxes,
  payment failures and the app the shop was opened in. Table `kalacar_checkout_steps`, two years, never what was typed. Shown in the dashboard's Checkouts for any dates (`?from=&to=`). Nothing in checkout waits for it.
- **Ad results** (which ad brings visitors, add to bag, orders): the visitor's ad comes from
  `utm_content` (or `?ad=`/`utm_campaign`), kept 7 days in localStorage, last ad wins. Saved in
  `kalacar_visits` and `kalacar_campaigns`; paid orders get `kalacar_orders.ad_code`. Code:
  `visit-rules.ts`, `visit-source.ts`, `campaigns.ts`, `api/visit`, `api/admin/campaigns`.
  File names and URLs avoid the word "ad" on purpose, because ad blockers block them.
  Known limits: WhatsApp orders aren't credited to an ad; a click in Instagram's browser followed
  by buying in Chrome shows as "without an ad".

## Talking with the owner

The owner is not a developer. Explain in short, plain words (Hindi/Hinglish is fine), say what
will change on the site, show a phone screenshot when possible, and ask before anything that
touches live orders, payments or customer data.
