# MonKpa

MonKpa helps people in Liberia find an empty room, apartment or house in the community they want, and reach the owner directly by Call or WhatsApp. It also lists shops, offices, hotels, guest houses, restaurants and cook shops. The first launch is a pilot in **Montserrado County**, free for listers for the first year.

The product rules are in `docs/MonKpa Product and Engineering Specification v3.2.docx`. Version 3.2 describes what is built, including every feature that starts switched off. The original 26 mobile screen designs are in `design-reference/`.

## Contents
- [What MonKpa does](#what-monkpa-does)
- [Stack](#stack)
- [Start locally](#start-locally)
- [Updating an existing setup](#updating-an-existing-setup)
- [Demo data and accounts](#demo-data-and-accounts)
- [What is built](#what-is-built)
- [Launch features](#launch-features)
- [Features that start switched off](#features-that-start-switched-off)
- [Admin console](#admin-console)
- [Settings](#settings)
- [Brand: logo and icons](#brand-logo-and-icons)
- [Environment variables](#environment-variables)
- [Deployment](#deployment)
- [Tests](#tests)
- [Project structure](#project-structure)
- [Before a public launch](#before-a-public-launch)

## What MonKpa does
- **Seekers** search by community, price and type; see photos, the place on a map and when the owner last confirmed it; and reveal the owner's number to Call or WhatsApp. They can save listings, ask "still available?", and report scams.
- **Listers** post in seven steps (type, details and price, place, 3 to 5 photos, contact, preview, submit), keep listings current with one tap, and see views and contact taps on a dashboard. They can ask for a **Verified** badge (call and ownership proof) or **MonKpa Certified** (site visit).
- **Staff** review every listing before it shows, handle reports, appeals, badges, field agents, places and categories, and change settings, all with an authenticator app and an audit log nobody can edit.
- **Later features** (chat, reviews, pay-to-post, payments, booking, promotions, agent portal, AI search, offline mode, disputes, bulk upload) are built and tested but **switched off**. The super admin turns each on from Settings when its gate in the spec is met.

## Stack
- **Web:** React 18, TypeScript, Vite 6, Tailwind CSS 3.4 with the mockups' design tokens. Fonts and Material Symbols icons are self-hosted. One service worker (`apps/web/public/sw.js`) handles web push and, when switched on, the offline cache.
- **API:** Node.js 20+, Express, TypeScript (run with `tsx`), Zod validation, Problem+JSON errors, Socket.IO for chat.
- **Data:** MySQL 8 through Prisma 6. Redis is optional (shares chat between API instances).
- **Media:** Cloudinary in production; files on disk in development.
- **Messages:** Orange Liberia SMS API, any SMTP service, web push (VAPID).
- **Payments:** one adapter for Orange Money and MTN MoMo; a test provider until merchant keys exist. MonKpa never holds anyone's money.

## Start locally
Requirements: Node.js 20.19+ or 22.12+, npm, and Docker Desktop (or a local MySQL 8).

In the `monkpa` folder (Windows PowerShell or CMD works):

1. Copy `.env.example` to `.env`. Set `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD`, and make `DATABASE_URL` use the same user, password and port. Set `SUPER_ADMIN_PHONE` to your number.
2. Start the database: `docker compose up -d mysql` (add `redis` if you want to try chat across two API processes).
3. Install packages: `npm install`
4. Generate the Prisma client: `npm run db:generate`
5. Create the tables: `npm run db:migrate`
6. Add the locations, categories, settings and demo data: `npm run db:seed`
7. Start the web app and API: `npm run dev`
8. Open `http://localhost:5173`. API health check: `http://localhost:8000/api/v1/health`.

The web app calls the API on its own address (`/api/v1`) and Vite forwards those calls, with chat and local photos, to `http://localhost:8000` (change it with `API_PROXY_TARGET`). So the app also works when opened by this computer's IP address (for example `http://172.30.64.1:5173`) or from a phone on the same Wi-Fi, without CORS errors. For photos to show on a phone too, set `API_PUBLIC_URL=http://<this computer's IP>:5173` in `.env`. Redis is not needed for local use; chat works on one API process without it.

## Updating an existing setup
After pulling new changes, run:

```
npm install
npm run db:generate
npm run db:migrate --workspace @monkpa/api
npm run db:seed --workspace @monkpa/api
```

`npm install` matters after this update: the API now uses `socket.io`, `@socket.io/redis-adapter` and `redis` (chat), and the web app uses `socket.io-client`.

The seed is safe to run again: it adds what is missing and leaves your data alone. The newest migrations add:

| Migration | Tables |
|---|---|
| `20261223090000_chat` | `Conversation`, `Message`, `MessageReport`; contact kind `message` |
| `20261224090000_reviews` | `Review` |
| `20261225090000_payments` | `Payment`, `LedgerEntry` (append-only, protected by triggers), `ListingPaidPeriod` |
| `20261226090000_booking` | `Booking` |
| `20261227090000_promotions_agents` | `Promotion`, `PropertyAgent` |
| `20261228090000_disputes_bulk` | `Dispute`, `DisputeMessage`, `BulkBatch`; role `bulk_uploader` |

These tables stay empty while their switches are off.

## Demo data and accounts
- **Sample listings:** three rooms in Red Light, Duport Road South and King Gray-ELWA (one Verified, one MonKpa Certified), seeded only outside production. Each has four drawn photos labelled "Sample photo".
- **Signing in:** open `/sign-in` and enter any Liberian number (for example `0770 123 456`). With `OTP_MODE=console` the 6-digit code is printed in the API terminal. No SMS is sent.
- **Admin:** sign in with `SUPER_ADMIN_PHONE` and open `/admin`. The first visit sets up an authenticator app.
- **API testing with curl or Postman:** with `NODE_ENV=development` and `AUTH_DEV_USER_HEADER=true`, protected routes accept `X-Dev-User-Id: <user id>`. The seed prints a demo lister id and the super admin id.
- **Trying a switched-off feature:** in `/admin` → Settings & Audit, switch it on (you need a reason and an authenticator code). With `PAYMENT_PROVIDER=test`, payment screens show **Approve on phone (test)** so you can finish a payment without money.

## What is built

| Requirement | Status |
|---|---|
| REQ-AUTH-001 Phone sign-in with SMS codes | Built |
| REQ-LOC-001 Gazetteer, REQ-PIL-001 Montserrado pilot, REQ-LOC-002 lister-added communities | Built |
| REQ-CAT-001 Categories with their own fields | Built (land, school, park and event centre exist, switched off) |
| REQ-LST-001, MED-001, MOD-001 Posting, photos and video, review before publishing | Built |
| REQ-AVL-001 Availability confirmation and expiry | Built |
| REQ-CON-001 Contact reveal, Call and WhatsApp | Built |
| REQ-RPT-001 Reports | Built |
| REQ-FAV-001 Saved listings and contact history | Built |
| REQ-FDB-001 Feedback | Built |
| REQ-VER-001 Verified and Certified badges | Built |
| REQ-SRCH-001 Search, filters, sort | Built |
| REQ-ADM-001 Settings, switches, audit log, staff two-step sign-in | Built |
| REQ-CUR-001 USD/LRD rate | Built |
| REQ-NOT-001 Push, email and SMS notifications | Built |
| REQ-DASH-001 Lister dashboard | Built |
| REQ-SEO-001 Shareable listing pages | Built |
| Admin console: reports and cases, users and appeals, field agents, locations and categories | Built |
| In-app chat (`feature.messaging`) | Built, off |
| Reviews and ratings (`feature.reviews`) | Built, off |
| Pay-to-post (`feature.paid_listings`) and payments (`feature.payments`) | Built with a test provider, off |
| Hotel and guest-house booking (`feature.booking`) | Built, off |
| Promotions (`feature.promotions`) | Built, off |
| Agent portal (`feature.agent_portal`) | Built, off |
| AI search (`feature.ai_search`) | Built (parser in the API, no outside service), off |
| Offline cache (`feature.offline_cache`) | Built, off |
| Dispute resolution centre (`feature.disputes`) | Built, off |
| Bulk upload (`feature.bulk_upload`) | Built, off |

Phones keep the mockup design with a bottom tab bar; tablets and desktops have their own layouts. Low-data mode hides photos and is remembered.

## Launch features

### Sign-in (REQ-AUTH-001)
- Codes: 6 digits, 5 minutes, single use, stored only as HMAC hashes. 5 codes per number per hour and 10 per day, 30 seconds between sends; 5 wrong codes lock the number for 15 minutes.
- Sessions: a 15-minute access token and a 30-day refresh token in httpOnly, SameSite=Lax cookies (Secure in production). Reusing an old refresh token ends every session from that sign-in.
- Every POST, PATCH and DELETE from the browser sends `X-CSRF-Token` and must come from `WEB_ORIGIN`.
- Production refuses to start without real `JWT_SECRET` and `OTP_SECRET`, or with `OTP_MODE=console`.

### Locations and the Montserrado pilot
- All 15 counties and 139 districts are loaded. Montserrado holds the communities from the National Elections Commission's 2023 list of voter registration centres (`apps/api/prisma/data/montserrado.ts`); other counties have their main towns.
- Local spellings and the city, township or clan are stored as aliases, so "Redlight" finds Red Light.
- During the pilot (`launch.pilot_county` = `Montserrado`) listings elsewhere are refused with `422 location.outside_pilot`. Empty the setting to open every county.
- A lister can add a missing community (5 a day); staff keep, rename, merge or remove it on **Locations & Categories**.
- Map pins must fall inside the chosen county. Room and house pins are shown within about 200 m; hotels and restaurants show exact pins.

### Posting and review (REQ-CAT-001, LST-001, MED-001, MOD-001)
- The posting form at `/create-listing` has seven steps. Only the fields for the chosen type are shown, and the price follows the type: rent per month or year, one-time sale, per night, or a typical meal price.
- Photos are shrunk on the phone to 1,600 px, which also removes GPS data. A photo matching another account's listing, or scam wording such as "viewing fee", flags the listing for the reviewer. Photos labelled as AI-made or AI-edited are refused (`422 media.ai_generated`).
- Every listing is reviewed in `/admin` before it shows. Over the daily cap (50) new listings wait as "In line for review".
- Owners manage listings at `/my-listings`. Changing the price, place or photos of a live listing sends it back to review.

### Keeping listings current (REQ-AVL-001)
- An hourly job moves each listing by how long ago the owner confirmed it. Rooms and housing for rent: "Not recently confirmed" after 14 days, hidden after 21, expired after 45. For sale: 30, 45, 90. Hotels: 30, 60, 120. Restaurants: 90, 120, 365. The super admin can change the days per category.
- Owners get a one-tap link (`/confirm/{token}`, once, 72 hours). Seekers can ask "still available?" once a day per listing; two "already rented" reports in 72 hours mark it not recently confirmed.

### Search (REQ-SRCH-001) and the USD/LRD rate (REQ-CUR-001)
- Only live listings show. Keywords use MySQL FULLTEXT on title and description; partial words and community names or spellings also match.
- **Most relevant** adds five parts: words (0–40), recent confirmation (0–25), badge (Certified 15, Verified 10), completeness (0–10) and a place named in the words (25 for that community, 10 for its district). See `apps/api/src/modules/search/ranking.ts`. When pay-to-post is on, listings with a paid period come first and say "Paid listing"; the badge never changes.
- Results come 20 at a time with a cursor (`GET /api/v1/listings?...&cursor=...`).
- The super admin sets the USD/LRD rate with a source. Price filters then find listings in both currencies, the other one marked "≈". A warning shows when the rate is older than 7 days.

### Contact, saved listings, reports and feedback
- `POST /api/v1/listings/{id}/contact-reveal` (signed in) returns the owner's number with Call and WhatsApp links: 30 an hour, 100 a day. The number is never in the public page.
- Saved listings and contact history are under Account. A scam report hides the listing until staff decide.
- Anyone can send feedback from `/feedback` (5 an hour per address).

### Verified and Certified badges (REQ-VER-001)
- On a live listing with 3 to 5 photos and a walkthrough video, the lister sends ownership proof (photos or PDF) and picks a call window. The super admin calls, checks a list and approves **Verified** (60 days) or **MonKpa Certified** (90 days, needs a field visit within 50 m of the pin), asks for more, or rejects.
- Proof is private: a private Cloudinary folder in production, `apps/api/private-uploads` in development. Only the super admin opens it, through 5-minute links, and each view is logged. Files are deleted 90 days after the decision.

### Notifications (REQ-NOT-001)
- Push and email first; SMS only for sign-in codes and the last reminder before a listing leaves search. At most 5 texts a person a day (`sms.daily_cap_per_user`). Quiet hours 22:00–06:00 hold everything except sign-in codes.
- Every message is a queue row, retried after 1 and 5 minutes; failures show in the admin **Messages** box. Until providers are set, messages print in the API terminal.

### Lister dashboard (REQ-DASH-001)
- `/dashboard` shows the last 30 days: listings by status, views (once per person a day, bots excluded), phone reveals, call and WhatsApp taps, people who reached out, saves, and what needs attention. `/my-listings/{id}/analytics` shows one listing day by day.

### Shareable listing pages (REQ-SEO-001)
- Every live listing has a stable address, `/l/{county}/{community}/{slug}-{id}`; old addresses redirect (301). WhatsApp and Facebook previews show the first photo, title, price, community and a current badge, never a phone number.
- **Hosting:** the web host must send `/l/*` to the API. `npm run dev` does this through Vite.

## Features that start switched off
Each feature has a switch in Settings & Audit. **While a switch is off, its API paths answer `404 not_found` like unknown paths, `GET /api/v1/config` does not name it, and no screen shows it.** Switched on, the screens appear at once. Every one has its own API and browser tests.

### In-app chat (`feature.messaging`)
- **Message the owner** on a listing starts a chat tied to that listing. `/messages` lists chats with unread counts; messages arrive live over Socket.IO (path `/api/v1/realtime`, signed in by the session cookie) and refresh every 20 seconds as a fallback.
- MonKpa shows neither side's number; people may share their own in a message. Scam wording (such as a viewing fee) adds a warning and an automatic report. Either side can block. When the listing closes, the seeker can no longer write.
- Limits: 60 messages an hour, 20 new chats a day. Reported messages go to **Reports & Cases** (decide within 12 hours). Chats are kept 24 months for disputes, then deleted by a daily job.
- With more than one API instance set `REDIS_URL`.

### Reviews and ratings (`feature.reviews`)
- Only someone who contacted the owner (number reveal, call, WhatsApp or chat) at least 24 hours ago, and within 180 days, can rate a listing 1 to 5 with words. One review per listing; editable for 30 days. Names show as "Kebeh S."; contact details are removed.
- Owners reply once. Anyone can report a review; moderators see the author's contact history as proof and keep or hide it.

### Pay-to-post (`feature.paid_listings`)
- Charging starts the day after **Free period ends** (`free_period.ends_at`), or at once if that is empty. Prices per period are settings: empty room US$2, apartment/house/shop/office US$5 (30 days), sale US$10 (60 days), hotel/guest house/restaurant/cook shop US$10.
- Submitting a listing that has no paid period answers `402 payment.required`; the form opens `/my-listings/{id}/pay`. The lister enters an Orange Money or MTN MoMo number and approves on the phone; the page updates by itself and then sends the listing for review.
- Paid listings come first in "Most relevant" with a "Paid listing" label. Verification stays free; paying never changes the badge.

### Payments (`feature.payments`)
- One adapter (`apps/api/src/modules/payments/providers.ts`) for every mobile-money provider: charge, check status, refund, and a signed callback at `POST /api/v1/payments/callback/{provider}`. `PAYMENT_PROVIDER=test` moves no money; Orange Money and MTN MoMo report "not connected" until merchant keys are added. Production refuses the test provider unless `PAYMENT_ALLOW_TEST=true` (staging only).
- Every money movement is a row in `LedgerEntry`, which database triggers make append-only. A reconciliation job asks the provider about pending payments every 10 minutes and cancels those with no answer after 24 hours.
- Finance (super admin, admin) see payments, ledger totals and refunds under **Settings & Audit → Payments**. People see theirs at **Account → Payments**.

### Hotel and guest-house booking (`feature.booking`)
- On a hotel or guest house, **Request to book** asks for dates (up to 60 nights, a year ahead) and guests. The owner accepts or declines within 24 hours; numbers are shared once accepted.
- With payments on, accepting asks for a deposit (20% of the stay by default) paid within 24 hours straight to the owner's number; the booking is then confirmed. Without payments, accepting confirms it and the guest pays at the place.
- The owner cancelling refunds the deposit; a guest cancelling 48 hours or more before check-in is refunded. Unanswered requests and unpaid deposits lapse automatically.

### Promotions (`feature.promotions`)
- A lister promotes a live listing for 7, 14 or 30 days: a **Featured** slot (2 per community at a time) or a **Sponsored** banner line (checked by a moderator first; rejected banners are refunded).
- Only communities with at least 20 confirmed listings take promotions. Promotions show in a labelled strip above search results when a community is chosen and **never change the order of results or any badge**. Views and opens are counted for the lister.

### Agent portal (`feature.agent_portal`)
- Property agents apply at `/agent-portal` with business name, licence and office. Admins check and approve under **Users & Appeals**.
- Approved agents may keep up to 200 listings live (`agent.listing_cap`) and get a lead dashboard: people interested, views, saves, numbers seen, calls, WhatsApp, chats, availability questions and booking requests per listing, for 7, 30 or 90 days, with CSV export. Seekers show as stable labels ("Seeker 4F2A"), never numbers.

### AI search (`feature.ai_search`)
- An **Ask** box on search turns "2 bedroom in Sinkor under $200" into the ordinary filters (type, bedrooms, price and currency, rent or sale, water, power, fence, kitchen, bathroom, furnished, verified, community or district). It runs in the API (`apps/api/src/modules/ask/parser.ts`) with no outside service.
- The filters are shown back as chips, words not understood are listed, and results are always the normal search over real listings. Sample questions are in `parser.test.ts`.

### Offline cache (`feature.offline_cache`)
- The service worker keeps the app, the last 20 searches and the last 50 listings opened, newest first, and shows them with a "You are offline" banner when the phone has no connection. Online, fresh data always wins. Switching it off deletes the cache.

### Dispute resolution centre (`feature.disputes`)
- From a confirmed or cancelled booking, or a completed payment, either side opens a dispute (within 30 days) with a reason and what they want. The other side answers within 72 hours; staff decide within 5 days under **Reports & Cases**: refund (through the provider), no refund, or settled between them. Every step is kept and audited.

### Bulk upload (`feature.bulk_upload`)
- For NGOs, government offices and school proprietors given the **Bulk uploader** role in Users & Appeals. At `/bulk` they download a CSV template for a category, check a file (up to 200 rows), and import good rows as drafts. Each draft still needs photos and the normal review. Rows name the county, district and community in words; a community with a known centre fills in the pin.

## Admin console
`/admin` needs a staff role and an authenticator app. Views:
- **Overview & Queue:** figures, the review queue, feedback, messages, USD/LRD rate.
- **Reports & Cases:** listing reports and cases; when switched on, reported chat messages, reported reviews, banners to check and disputes.
- **Users & Appeals:** search people, restrict or suspend with a reason, appeals, give roles (field agent, moderator, admin, bulk uploader); when on, property-agent applications.
- **Field work** and **Field agents:** site visits and listings made for owners.
- **Locations & Categories:** places and their spellings, merges; categories, their order and freshness days.
- **Review & Verify:** badge requests and calls.
- **Settings & Audit:** every setting and switch (a reason and a fresh code to change), the audit log; when payments are on, the Payments list.

## Settings
System Settings are rows in `SystemSetting`, written by the seed with defaults from `apps/api/src/settings.ts`. Main ones:

| Key | Default | What it does |
|---|---|---|
| `launch.pilot_county` | Montserrado | Only county taking listings; empty opens all |
| `free_period.ends_at` | empty | Last free day (YYYY-MM-DD) before pay-to-post charges |
| `listing.new_per_day_cap` | 50 | New listings reviewed per day |
| `listing.per_lister_cap` | 3 | Live listings per lister |
| `contact.reveal.*` | 30 an hour, 100 a day | Owner numbers one user may see |
| `sms.daily_cap_per_user` | 5 | Texts per person per day (sign-in codes excluded) |
| `notify.quiet_hours` | true | Hold messages 22:00–06:00 |
| `verification.calls_per_day` | 10 | Badge calls offered per day |
| `chat.messages_per_hour`, `chat.new_conversations_per_day` | 60, 20 | Chat limits |
| `pricing.room_usd_cents` … `pricing.business_usd_cents` | 200, 500, 1000, 1000 | Pay-to-post prices |
| `booking.deposit_percent`, `booking.owner_answer_hours`, `booking.free_cancel_hours` | 20, 24, 48 | Booking rules |
| `promotions.min_confirmed_listings`, `promotions.featured_slots` | 20, 2 | Promotion gate and slots |
| `pricing.featured_week_usd_cents`, `pricing.banner_week_usd_cents` | 500, 1000 | Promotion prices per week |
| `agent.listing_cap` | 200 | Live listings for an approved property agent |
| `social.*`, `footer.*` | empty | Footer and social links (see below) |
| `feature.*` | false | The eleven switches above |

### Help, Terms and Privacy pages
- `/help` is a Help & FAQ for guests and listers: a search box, two tabs (Finding a place, Posting a place) and questions that open on tap, most linking to the right screen. Answers about a switched-off feature appear only when it is on. The content is in `apps/web/src/ui/helpContent.ts`. It is linked from Account, the Safety Centre, the footer, the photo step and unconfirmed listings.
- `/terms` and `/privacy` hold a plain-language Terms of use and Privacy policy (`apps/web/src/pages/Legal.tsx`), linked from the footer and the sign-in screen. **They are a starting draft: have a Liberian lawyer review them before a public launch.**

### Footer and social links
The super admin sets the links in the site footer under **Admin → Settings & Audit → Footer and social links**, like any other setting (a reason and an authenticator code; every change is in the audit log):
- Social pages: Facebook, WhatsApp (a `https://wa.me/231…` chat or a channel link), Instagram, TikTok, X, YouTube, LinkedIn.
- Other links: About MonKpa, Help centre, News, Terms of use, Privacy policy, a contact email and a contact phone number.

Web addresses must start with `https://`. Social pages, About, News and the contact details show only when filled in. Help & FAQ, Terms of use and Privacy policy always show: MonKpa's own pages, or the address you set instead. They appear in the footer on tablets and desktops, and at the bottom of the home page on phones, and open in a new tab. Platforms are named in text; no brand logos are bundled.

## Brand: logo and icons

The logo, app icon and colours follow the brand board in `docs/brand/MonKpa brand board.png`: two roof halves and an open door, the wordmark "MonKpa" in Jost Bold ("Mon" in Deep Forest `#012D1D`, "Kpa" in Fresh Green `#006E2D`), tagline "Connecting People to Places."

- **In the app:** `apps/web/src/ui/BrandLogo.tsx` (`BrandSymbol`, `BrandWordmark`, `BrandLockup`) draws the logo in the header, footer, sign-in screen and admin sidebar (white symbol).
- **Files for printing, social media and partners** (`apps/web/public/brand/`): `monkpa-logo.svg`, `-tagline`, `-stacked`, `-reversed` (white, for dark backgrounds), `-mono` (charcoal), `monkpa-symbol.svg`, `monkpa-app-icon.svg`, plus PNG copies of the logo, reversed logo and app icon.
- **Browser and phone icons** (`apps/web/public/`): `favicon.ico`, `icon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `badge-96.png` (notification badge) and `manifest.webmanifest`, so phones can add MonKpa to the home screen with its icon.
- **Link previews:** a listing shared without a photo shows `brand/monkpa-share.png` (1200 x 630).
- To change a colour or size, edit and run `docs/brand/make_brand_files.py` (needs Python with fontTools; it reads the Jost font from `node_modules`), then render PNGs with `rsvg-convert`.

## Environment variables
All are listed with comments in `.env.example`. Important ones: `DATABASE_URL`, `JWT_SECRET`, `OTP_SECRET`, `MFA_ENCRYPTION_KEY`, `OTP_MODE`, `WEB_ORIGIN`, `API_PUBLIC_URL`, `WEB_INDEX_FILE`, `SUPER_ADMIN_PHONE`, `JOBS_ENABLED`, `TRUST_PROXY`, `COOKIE_DOMAIN`, `MEDIA_MODE` with `CLOUDINARY_*`, `SMS_PROVIDER` with `ORANGE_*`, `EMAIL_PROVIDER` with `SMTP_*`, `VAPID_*`, and for the later features `REDIS_URL`, `PAYMENT_PROVIDER`, `PAYMENT_WEBHOOK_SECRET`, `PAYMENT_ALLOW_TEST`. The web app reads `VITE_API_URL` at build time.

## Deployment
Hosting on Railway (MySQL, optional Redis, the API and the web app) is planned and will be set up separately. The web host must send `/l/*` to the API for shareable listing pages, and `PAYMENT_PROVIDER=test` must not be used for real users.

## Tests
- `npm test --workspace @monkpa/api` runs the unit tests (Node's test runner): locations, sign-in, contact, listings and media, freshness, AI-photo labels, badge rules, ranking and paging, currency, authenticator codes and secrets, notifications, view counting, shareable pages, cases and accounts, field agents, categories, chat, reviews, payments, booking, promotions, agent portal, the AI-search parser (sample questions), disputes and CSV import.
- During development every requirement and every switched-off feature was also checked end to end: API scripts for each module and browser runs at phone, tablet and desktop widths, each on a fresh database. These run against a scratch database and are not part of this repository yet.

## Project structure
- `apps/web`: the React app (`src/pages` screens, `src/ui` shared parts, `src/api.ts` API calls, `public/sw.js` service worker).
- `apps/api`: the Express API (`src/modules/<area>` routes and rules; `prisma/schema.prisma`, `prisma/migrations`, `prisma/seed.ts`, `prisma/data`).
  - Later features live in `chat`, `reviews`, `payments`, `booking`, `promotions`, `portal`, `ask`, `disputes` and `bulk`; their switches and gates are in `admin/routes.ts` (`FEATURE_ROUTES`).
- `docs`: the specification (v3.2), the user manual (`MonKpa User Manual.docx` and `USER-MANUAL.md`), `api/openapi.yaml`, `implementation/UI-SPEC-ALIGNMENT.md`, `ops/database-users.sql`.
- `design-reference`: the original mobile screen exports.

The API base path is `/api/v1`. The only route outside it is the shareable listing page, `/l/...`.

## Before a public launch
- Orange SMS, SMTP email and web push keys in production, and a test message through each.
- Production database users as in `docs/ops/database-users.sql` (no UPDATE or DELETE on `AuditLog` or `LedgerEntry`), backups and a nightly audit-log export.
- The private Cloudinary proof folder checked end to end.
- Monitoring; Redis-backed jobs if more than one API instance runs the timers (`JOBS_ENABLED=false` on the others).
- A review of the location data with local knowledge.
- Before switching on a later feature, its gate in the spec: for example a signed merchant agreement and the live Orange Money / MTN MoMo adapter for payments, legal advice for deposits, and 300 sample questions for AI search.
