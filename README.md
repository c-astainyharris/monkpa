# MonKpa

MonKpa helps people in Liberia find an empty room, apartment or house in the community they want, and reach the owner directly by Call or WhatsApp. It also lists shops, offices, hotels, guest houses, restaurants and cook shops. The first launch is a pilot in **Montserrado County**.

The product rules come from `docs/MonKpa — Product & Engineering Specification v3.0.docx` (now at v3.1; the latest changes are summarised in `docs/SPEC-CHANGES-v3.1.md`). The original 26 mobile screen designs are kept in `design-reference/`.

## Contents
- [Stack](#stack)
- [Start locally](#start-locally)
- [Updating an existing setup](#updating-an-existing-setup)
- [Demo data and accounts](#demo-data-and-accounts)
- [What is built](#what-is-built)
- [Feature notes](#feature-notes)
- [Settings](#settings)
- [Tests](#tests)
- [Project structure](#project-structure)
- [Not production-ready yet](#not-production-ready-yet)
- [Roadmap](#roadmap)

## Stack
- **Web:** React 18, TypeScript, Vite 6, Tailwind CSS 3.4 with the mockups' design tokens (`apps/web/tailwind.config.js`). Fonts (Jost, Radio Canada Big, Red Hat Mono) and Material Symbols icons are self-hosted.
- **API:** Node.js, Express, TypeScript, Zod validation, Problem+JSON errors.
- **Data:** MySQL 8 through Prisma.
- **Media:** Cloudinary in production; files on disk in development.
- **Local services:** Docker Compose (MySQL, Redis).

## Start locally
Requirements: Node.js 20.19+ or 22.12+, npm, and Docker Desktop (or a local MySQL 8).

Windows PowerShell or CMD, in the `monkpa` folder:

1. Copy `.env.example` to `.env`. Set `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD`, and make `DATABASE_URL` use the same user, password and port.
2. Start the database: `docker compose up -d mysql`
3. Install packages: `npm install`
4. Generate the Prisma client: `npm run db:generate`
5. Create the tables: `npm run db:migrate`
6. Add the locations, categories, settings and demo data: `npm run db:seed`
7. Start the web app and API: `npm run dev`
8. Open `http://localhost:5173`. API health check: `http://localhost:8000/api/v1/health`.

## Updating an existing setup
After pulling new changes, run:

```
npm install
npm run db:migrate --workspace @monkpa/api
npm run db:seed --workspace @monkpa/api
```

`npm install` matters after these updates: the admin page uses the `qrcode` package for the authenticator QR code, and the API uses `web-push` and `nodemailer` for notifications.

The seed is safe to run again: it adds what is missing and leaves your own data alone. Recent migrations add rent-or-sale on listings, availability confirmation (`ConfirmToken`, `AvailabilityRequest`), feedback, the source of each community, badge requests (`VerificationEvent`, `VerificationFile`, new columns on `Verification`), a FULLTEXT index on listing titles and descriptions, `ExchangeRate`, listing views (`ListingView`), field agents (`AgentCommunity`, `ListingConsent`, `SiteVisit`), reports and users admin (`ModerationAction`, `Appeal`, decision columns on `User`, `Report` and `ModerationCase`), notifications (`Notification`, `PushSubscription`, email choices on `Profile`), and staff two-step sign-in (`StaffRecoveryCode`, new columns on `User` and `Session`) with triggers that stop any change to `AuditLog`.

## Demo data and accounts
- **Sample listings:** three rooms in Red Light, Duport Road South and King Gray-ELWA (one Verified, one MonKpa Certified). They are seeded only outside production.
- **Sample photos:** each sample listing gets four drawn photos (room, outside, bathroom, compound) from `apps/api/prisma/data/sample-photos/`, each labelled "Sample photo" so nobody mistakes them for a real place. They are copied into `apps/api/uploads` when `MEDIA_MODE=local` (the development default). To redraw them: `pip install cairocffi pillow`, then `python apps/api/prisma/data/sample-photos/generate.py`.
- **Signing in:** open `/sign-in` and enter any Liberian number (for example `0770 123 456`). With `OTP_MODE=console` the 6-digit code is printed in the API terminal (`[otp] sms code for +231770123456: 123456`). No SMS is sent.
- **Admin:** set `SUPER_ADMIN_PHONE` in `.env` (for example `0770123456`), run `npm run db:seed`, then sign in with that number and open `/admin`. The first visit asks you to set up an authenticator app (see Admin security below).
- **API testing with curl or Postman:** with `NODE_ENV=development` and `AUTH_DEV_USER_HEADER=true`, protected routes accept `X-Dev-User-Id: <user id>`. The seed prints a demo lister id and a demo super admin id.

## What is built
Phase 1 requirements from the specification:

| Requirement | Status |
|---|---|
| REQ-AUTH-001 Phone sign-in with SMS codes | Built (codes printed in development; Orange SMS with `OTP_MODE=sms`) |
| REQ-LOC-001 Gazetteer: counties, districts, communities, local spellings | Built |
| REQ-PIL-001 Montserrado pilot | Built |
| REQ-LOC-002 Listers add a missing community; staff review | Built |
| REQ-CAT-001 Categories with their own form fields | Built |
| REQ-LST-001 Create, edit and submit a listing | Built |
| REQ-MED-001 Photos and video (Cloudinary), duplicate and AI-photo checks | Built |
| REQ-MOD-001 Review before publishing | Built |
| REQ-AVL-001 Availability confirmation, ranking drop, hide and expiry | Built (reminders by push and email; the last one also by SMS) |
| REQ-CON-001 Contact reveal, Call and WhatsApp | Built |
| REQ-RPT-001 Reports; scam reports hide the listing | Built |
| Field agents: list for owners with consent, owner SMS confirmation, site visits, assigned communities | Built |
| Admin console: reports and cases, users, appeals | Built: claim a case, dismiss, hold, remove or warn with a reason; reporters hear the outcome; search users by phone; restrict or suspend with a reason; appeals within 14 days |
| REQ-FAV-001 Saved listings and contact history | Built |
| REQ-FDB-001 Feedback and suggestions | Built |
| REQ-VER-001 Verified and Certified badges | Built: request with proof and call time, super admin review, expiry and proof deletion |
| REQ-SRCH-001 Search, filters, sort | Built: FULLTEXT keyword search, ranking, cursor paging |
| REQ-ADM-001 System Settings, feature switches, audit log screen | Built: authenticator two-step sign-in for staff, settings and switches, audit log viewer, audit rows protected by the database |
| REQ-CUR-001 USD/LRD rate | Built: admin rate with source and date, "≈" prices, a warning when the rate is older than 7 days, a converted hint on the listing form |
| REQ-NOT-001 Notifications (push, email, SMS) | Built: queue with retries, quiet hours, SMS cap, Orange SMS, SMTP email, web push |
| REQ-DASH-001 Lister dashboard | Built: views once per person a day (bots excluded), reveals, call and WhatsApp taps, leads, saves, what needs attention, per-listing analytics |
| REQ-SEO-001 Shareable listing pages | Built: stable address `/l/{county}/{community}/{slug}-{id}`, WhatsApp and Open Graph preview (title, price, community, badge, first photo), no phone numbers in the page |

Screens: home, search with type-aware filters and a map on tap, location picker, listing page, sign in, saved listings, contact history, account, Safety Centre, badge guide, the seven-step posting form, My listings, confirm link, feedback and the admin review console. Phones keep the mockup design with a bottom tab bar; tablets and desktops have their own layouts (top navigation, filter sidebar, two-column listing page). Low-data mode hides photos and is remembered.

## Feature notes

### Sign-in (REQ-AUTH-001)
- Codes: 6 digits, 5 minutes, single use, stored only as HMAC hashes. 5 codes per number per hour and 10 per day, 30 seconds between sends; 5 wrong codes lock the number for 15 minutes.
- Sessions: a 15-minute access token and a 30-day refresh token in httpOnly, SameSite=Lax cookies (Secure in production). Reusing an old refresh token ends every session from that sign-in.
- Every POST, PATCH and DELETE from the browser sends `X-CSRF-Token` (from `GET /api/v1/auth/csrf`) and must come from `WEB_ORIGIN`.
- Production refuses to start without real `JWT_SECRET` and `OTP_SECRET` values, or with `OTP_MODE=console`.

### Locations and the Montserrado pilot
- All 15 counties and 139 districts are loaded. Montserrado's districts hold the towns and communities from the National Elections Commission's 2023 list of voter registration centres (`apps/api/prisma/data/montserrado.ts`): Greater Monrovia 173, Careysburg 24, Todee 26, St. Paul River 55. Commonwealth has none, because NEC lists no places under it. Other counties have their main towns (`apps/api/prisma/data/towns.ts`); River Gee has none yet.
- Local spellings and the city, township or clan are stored as aliases, so "Redlight" finds Red Light and "Brewerville" finds every Brewerville community.
- During the pilot (`launch.pilot_county` = `Montserrado`), listings and new communities in other counties are refused with `422 location.outside_pilot`. The posting form fixes the county, and the location picker offers only Montserrado. Set the setting to an empty value to open every county.
- In the posting form the community is a search box. A lister can add a missing community; it joins the list at once, marked "Added by a lister", and staff keep it, fix the spelling, merge it into an existing community or remove it on **Locations & Categories** in the admin area. Each lister can add 5 a day.
- Map pins must fall inside the chosen county (`422 location.pin_outside_county`). Room and house pins are shown within about 200 m; hotels and restaurants show exact pins.

### Locations & Categories (admin console)
- **Categories** (changes by the super admin; admins can look):
  - Switch a category on or off; switched-off ones can't be chosen for new listings.
  - Rename a category, set its order, and set its freshness days (confirmation due, hidden from search, expired; each must be later than the one before).
  - Land is ready to switch on. School, Park and Event centre have no form fields yet, so they stay off until their fields are added in `apps/api/src/modules/listings/fields.ts`, as the spec asks.
  - The main room category can't be switched off. Switching a category off leaves its live listings up until they expire.
  - New freshness days apply from each listing's next confirmation. Hiding uses the new hide days at once.
  - Re-running the seed refreshes only the field lists. Names, order, days and on/off stay as you set them.
- **Locations:**
  - Browse a county's districts and communities, with how many live listings and field agents each has.
  - Add districts and communities, rename them, and edit their other spellings. Search uses the spellings straight away.
  - **Merge** a duplicate community into the right one: its listings and field-agent assignments move, and its name becomes one of the other's spellings.
  - A community nobody uses can be deleted from its Edit form.
- The review of communities added by listers is on the same screen. Every change is in the audit log.

### Posting and review (REQ-CAT-001, LST-001, MED-001, MOD-001)
- The posting form at `/create-listing` has seven steps: type, details and price, location, 3 to 5 photos, contact, preview, submitted. Only the fields for the chosen type are shown, and the price follows the type: rent per month or year, a one-time sale price, per night for hotels, or a typical meal price.
- Photos are shrunk on the phone to 1,600 px, which also removes GPS data. A photo that matches another account's live listing, or scam wording such as "viewing fee", flags the listing for the reviewer.
- **AI-generated photos:** before shrinking, the phone reads the original file's labels and refuses photos marked as made or edited with AI (Content Credentials or IPTC source type, a generator's name such as DALL·E, Midjourney, Stable Diffusion or Adobe Firefly, or Stable Diffusion and ComfyUI settings in PNG files). The server repeats the check on any file it receives (`422 media.ai_generated`). Unlabelled AI images, screenshots and images sent through WhatsApp are not caught; reviewers can reject them with the reason "Photos are AI-generated or edited with AI". The check is in `apps/api/src/modules/media/aiMarks.ts`, with an identical copy in `apps/web/src/ui/aiMarks.ts`.
- Reviewers use `/admin` (super admin, admin or moderator). Every decision needs a reason and writes the status history and an audit row together. Over the daily cap (50) new listings wait as "In line for review".
- Owners manage listings at `/my-listings`: edit, confirm still available, close (rented, sold, withdrawn) and delete. Changing the price, place or photos of a live listing sends it back to review.

### Keeping listings current (REQ-AVL-001)
- An hourly job moves each listing by how long ago the owner last confirmed it. Rooms and housing for rent: "Not recently confirmed" after 14 days, hidden from search after 21, expired after 45. For sale: 30, 45 and 90 days. Hotels: 30, 60 and 120. Restaurants: 90, 120 and 365.
- A stale listing's owner gets a one-tap link (`/confirm/{token}`): still free, rented or sold, or edit, with no sign-in. The link works once and lasts 72 hours.
- Seekers can ask the owner if a listing is still free (once a day per listing). Two "Already rented" reports from different people within 72 hours mark the listing "Not recently confirmed".
- Reminders go by push and email. Only the last reminder, two days before the listing leaves search, also goes by SMS (see Notifications). The super admin can run the job at once with `POST /api/v1/admin/jobs/freshness`.

### Lister dashboard (REQ-DASH-001)
- **`/dashboard`** (from Account or My listings) shows the last 30 days:
  - your listings by status, plus views, phone reveals, call taps, WhatsApp taps, people who reached out, and saves;
  - **what needs attention:** a confirmation due soon or overdue, with a one-tap "Confirm still available", a badge request waiting for proof, and a listing that needs changes, with the reason;
  - your recent listings, each with its own figures.
- **`/my-listings/{id}/analytics`** (the "Views and contact taps" link on a live listing) shows one listing for the last 7 or 30 days, day by day.
- **Views** are counted once per person per day. "Person" means the signed-in account, or a random visitor cookie for guests; only a hash of either is stored. The listing page reports the view after it opens, so link previews and crawlers that do not run the page are never counted. Known bots, scripts, headless browsers and the owner's own views are ignored as well.
- Call taps and WhatsApp taps are labelled as taps: they count seekers opening the contact, not completed conversations, as the spec asks.

### Shareable listing pages (REQ-SEO-001)
- Every live listing has a stable address, `/l/{county}/{community}/{slug}-{id}`, for example `/l/montserrado/red-light/spacious-single-room-in-paynesville-<id>`. The Share button on the listing page hands out this address (the phone's share sheet, or a copied link on a computer).
- Only the ID at the end finds the listing. If the title or place changes, or someone types `/l/{id}`, the old address redirects (301) to the current one, so links already shared keep working.
- When the link is pasted into WhatsApp or Facebook, the preview shows the first photo, the title, the price, the community and a "Verified ✓" or "MonKpa Certified ✓" badge, but only while that badge is current. Cloudinary photos are sent as 1200 × 630 JPEG.
- The page is the web app's own `index.html` with those tags added by the API (`apps/api/src/modules/share`), so people get the normal app and preview fetchers get the tags without running JavaScript. Phone numbers are never written into it: the text is cleaned of numbers and links again before it goes in, and the owner's number still comes only from the signed-in reveal.
- A listing that is not confirmed for a while still opens but asks search engines not to list it. A closed, rejected, pending or removed listing answers 404 with no preview. Opening the page counts no view; the app counts the view after it starts.
- **Hosting:** the web host must send `/l/*` to the API (same path). `npm run dev` already does this through Vite. In production add one rewrite rule, for example nginx `location /l/ { proxy_pass https://api.your-domain/l/; }`, or the equivalent rewrite in Netlify, Vercel or Cloudflare. The API reads the app's `index.html` from `WEB_INDEX_FILE` (the built `apps/web/dist/index.html`) when that is set, and otherwise fetches it from `WEB_ORIGIN`.

### Notifications (REQ-NOT-001)
- **Push and email first.** People turn on notifications for a phone or computer, and can add an email, in **Account → Notifications**. They are told about reminders to confirm a listing, review results, badge decisions and staff sign-ins.
- **SMS only for sign-in codes and the last reminder** before a listing leaves search (two days before it is hidden). Each person gets at most 5 texts a day (`sms.daily_cap_per_user`); sign-in codes are not counted. Someone with no push and no email gets the last reminder by SMS and sees everything else in the app.
- **Quiet hours** 22:00–06:00 Liberia time hold every message except sign-in codes until 06:00 (`notify.quiet_hours`).
- **Retries:** each message is a row in a send queue. A provider error is retried after 1 minute, then after 5 minutes. After 3 failed attempts the message is marked failed, logged, and shown in the admin **Messages** box, where it can be sent again. A browser that unsubscribed is removed rather than retried.
- **Providers**, set in `.env`:
  - SMS: `SMS_PROVIDER=orange` with your Orange Developer "SMS Liberia" keys (`ORANGE_CLIENT_ID`, `ORANGE_CLIENT_SECRET`, `ORANGE_SENDER_NUMBER`). Set `OTP_MODE=sms` to send sign-in codes the same way.
  - Email: `EMAIL_PROVIDER=smtp` with any SMTP service (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`).
  - Push: run `npm run push:keys --workspace @monkpa/api` once and put the two keys in `.env`. Push needs HTTPS in production (localhost works for testing). On iPhone it works after "Add to Home Screen".
  - Until these are set, everything is printed in the API terminal (`[sms]`, `[email]`, `[push]`).

### Admin security, settings and audit (REQ-ADM-001)
- **Two-step sign-in for staff.** After signing in with their phone, anyone with a staff role (super admin, admin, moderator, field agent) needs a code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy). On the first visit `/admin` shows a QR code. You scan it, type the 6-digit code, and save ten one-time recovery codes. After that, admin stays open on that device for 8 hours, then asks for the code again. Five wrong codes lock the check for 15 minutes. Each staff sign-in is written to the audit log, and an alert goes to the staff member by push and email.
- **Lost phone:** use a recovery code on the code screen. If those are gone too, someone with server access runs `npm run mfa:reset --workspace @monkpa/api -- 0770123456`, and the next visit asks for setup again. The reset is audited.
- Authenticator secrets are encrypted in the database (AES-256-GCM, key from `MFA_ENCRYPTION_KEY`, or derived from `JWT_SECRET` when that is empty). Keep the key stable.
- **Settings & Audit** (super admin): every System Setting and feature switch in groups, with its default and who changed it last. A change takes effect at once and needs a reason plus a fresh code from the app. The old value, new value, person, reason and address go to the audit log. `admin.mfa_required` is shown but cannot be switched off from the screen.
- **Feature switches:** everything outside the free launch (chat, payments, booking, reviews, disputes, promotions and more) is off. While a switch is off, its API paths (for example `/api/v1/conversations`) answer 404 like any unknown path, and `GET /api/v1/config` does not name it, so no screen shows it.
- **Audit log:** newest first, filtered by person (phone or name), kind of action, listing/user/setting id and dates. Click a row for the full before/after. Rows cannot be changed or deleted: database triggers refuse it for every user. For production database users see `docs/ops/database-users.sql`.
- With `X-Dev-User-Id` (development only, never in production) the two-step check is skipped, so API testing with curl keeps working.

### Search (REQ-SRCH-001) and the USD/LRD rate (REQ-CUR-001)
- Search shows only live listings (active, or not recently confirmed but still inside the window). Pending, rejected, expired, closed and draft listings never appear.
- Keywords (up to 100 characters) use MySQL FULLTEXT in natural-language mode on the title and description. Partial words ("Paynes") and community names or local spellings ("room in Redlight") also match.
- **Most relevant** adds up five parts: how well the words match (0–40), how recently the owner confirmed (0–25), the badge (Certified 15, Verified 10), how complete the listing is (photos, video, description, community: 0–10), and a place named in the words (that community 25, its district 10). Paying never changes the rank. The rules are in `apps/api/src/modules/search/ranking.ts`.
- Results come 20 at a time (50 at most) with a cursor: `GET /api/v1/listings?…&cursor=…` returns `{ data, nextCursor, hasMore, total }`. The next page continues exactly after the last result, so a new listing never repeats or skips one. "Show more" on the search page uses it.
- Search ranks every match in memory, which is fine for the pilot (up to 5,000 matches). With about 1,100 listings, 95% of searches for "room" in Red Light under $30 finished within 40 ms (the spec allows 400 ms). A database-side ranking can replace this when listings grow.
- **USD/LRD rate:** the super admin sets today's rate on `/admin` ("USD/LRD reference rate"; it needs a source and earlier rates are kept). After that, a price filter in dollars also finds listings priced in Liberian dollars, converted with that rate and marked "≈" (L$4,500 shows "≈ $24"), and the other way round. The listing page shows the converted price too. With no rate set, a price filter only finds listings in its own currency.
- When no rate has been set in the last 7 days, the admin overview shows a warning with a button to the rate box. On the listing form, a hint under the price shows it in the other currency ("≈ L$5,700 at MonKpa's rate"); the price is still saved exactly as typed, in the currency chosen (no silent conversion).

### Verified and Certified badges (REQ-VER-001)
- A lister opens **Get the Verified badge** on a live listing in `/my-listings`. The listing needs 3 to 5 photos and a walkthrough video. The lister picks the proof they have (lease, receipt, LEC or water bill, caretaker letter, or a letter from the community leader), adds photos or a PDF of it (10 MB each, up to 5), and picks a two-hour call window. There are morning and afternoon windows, Monday to Saturday, over the next three working days, with `verification.calls_per_day` shared between them.
- The super admin works the queue under **Review & Verify** in `/admin`, with the earliest call first. **Start call** opens a checklist: photos match, video matches, call completed, proof accepted. From there the super admin can approve **Verified** (60 days), approve **MonKpa Certified** (90 days, which needs the site-visit GPS within 50 m of the pin), ask for more proof, or reject. Approving without proof returns `422 needs_info`.
- A live badge can be removed at once for fraud. The reason and a note are required, and the lister is told they can appeal within 14 days. Every step is written to the request's timeline and the audit log. The lister is told about each decision by push and email.
- **Ownership proof is private.** In production it goes to a private Cloudinary folder (`CLOUDINARY_PROOF_FOLDER`, "authenticated" uploads). In development it is saved in `apps/api/private-uploads`, which the API never serves as `/media`. Only the super admin can open a file, through a link that works for 5 minutes, and each view is logged (`verification.proof_viewed`). Files are deleted 90 days after the decision unless the listing has an open moderation case.
- An hourly job ends badges on their expiry date. The listing stays live without the badge, and the public page already hides an expired badge before the job runs. The same job deletes old proof files. The super admin can run it at once with `POST /api/v1/admin/jobs/verifications`.
- The public listing shows "Verified by MonKpa (call), 11 Dec 2026" or "MonKpa Certified (site visit), …", with the end date and what was checked. Changing the price, place or photos of a verified listing suspends the badge until the listing is approved again.

### Contact, saved listings and reports
- `POST /api/v1/listings/{id}/contact-reveal` (signed in) returns the owner's number with Call and WhatsApp links: 30 numbers an hour and 100 a day. The number is never in the public listing.
- Saved listings: `GET /api/v1/favorites`, `PUT` and `DELETE /api/v1/favorites/{listingId}`. Contact history: `GET /api/v1/users/me/contacts`.
- Reports: `POST /api/v1/reports`. A scam report hides the listing until the super admin decides.

### Field agents
- **Giving the role:** the super admin opens a person in **Users & Appeals** and taps **Give role** for field agent, moderator or admin. That is how the team grows, with no code change. Every staff role needs the authenticator app.
- **Assigning communities:** in **Field agents** (super admin and admins), assign each agent's communities. An agent lists rooms and records visits only there. The same screen shows each agent's figures and the listings they made for owners, with whether each owner confirmed.
- **Listing for an owner:**
  1. A field agent fills in the listing as usual (at least 3 photos).
  2. At the last step they choose **For an owner I am helping**, enter the owner's number and name and how the owner agreed, then tick that the owner agreed.
  3. The listing becomes the owner's, and an account is made for their number if they have none.
  4. The owner gets an SMS link (`/owner-confirm/…`, valid 7 days). It shows the listing and the agent's name, with **Yes, list it** or **No**.
- **Approval waits for the owner.** Approval waits until the owner taps Yes, and the review queue shows "Waiting for the owner" or "Owner confirmed". If the owner says no, the listing is withdrawn.
- **Re-sending the link:** the agent can send the link again once an hour, up to 5 times. Calls and WhatsApp messages from seekers go to the owner's number, never the agent's.
- **Site visits:** in **Field work**, the agent picks a listing in their communities and taps **Use my position** at the door. They record whether the room matches the photos, and the visit is saved with its distance from the pin. The super admin sees these visits on the badge review and can use one for MonKpa Certified (within 50 m).

### Reports, users and appeals (admin console)
- **Reports & Cases** (super admin, admins and moderators): every report opens or joins its listing's case. Scam cases are due the same day and the rest within 24 hours, and the list shows which are overdue. **Claim** a case to work on it for 30 minutes, so two people don't act on it at once. Then choose:
  - **Dismiss:** the report is not upheld, and a held listing goes back where it was.
  - **Warn the owner:** the listing stays, and the owner is told what to correct.
  - **Hold:** the listing leaves search while you check, and the case stays open.
  - **Remove:** the listing is closed as removed, and the owner may appeal within 14 days.
- Each action needs a reason code, and a note when the reason is "Other". It writes the case step, the listing's status history and an audit row together. Reporters are told the outcome by push or email, never SMS. Approving or removing a held listing from the review queue closes its case the same way.
- **Users & Appeals** (super admin and admins): search by phone number in any usual spelling, or by name. A person's page shows their listings, reports against them and reports they made.
- **Restrict:** the person can still sign in, browse, save and keep their listings current. They cannot post or edit listings, see owners' numbers, report, ask about availability, request badges or add communities.
- **Suspend:** the person is signed out everywhere and their listings leave search. Restoring the account puts those listings back.
- Staff accounts and your own account can't be changed here. Every decision needs a reason, and nothing is automatic.
- **Appeals:** a restricted person, or an owner whose listing was removed, appeals from Account (My listings shows a notice). A suspended person sees the reason when they try to sign in and can appeal there for 30 minutes after proving their number. Decide an appeal with a note: accepting it restores the account or the listing, keeping the decision leaves it as it is. Either way the person is told.


### Feedback (REQ-FDB-001)
- Anyone, signed in or not, can send an idea, a problem, praise or another note from `/feedback` (linked in the footer, home page and Account). Guests may leave a phone number or email for a reply.
- Limits: 5 messages an hour per address or user, a hidden anti-bot field, and the address stored only as a keyed hash. Staff read and mark feedback in the admin page.

## Settings
System Settings are rows in the `SystemSetting` table, written by the seed with these defaults (see `apps/api/src/settings.ts` for all of them):

| Key | Default | What it does |
|---|---|---|
| `launch.pilot_county` | Montserrado | Only county taking listings; empty opens all |
| `listing.new_per_day_cap` | 50 | New listings reviewed per day; the rest wait in line |
| `community.adds_per_day` | 5 | Communities one lister may add per day |
| `feedback.per_ip_per_hour` | 5 | Feedback messages per address or user per hour |
| `contact.reveal.*` | 30 an hour, 100 a day | Owner numbers one user may see |
| `sms.daily_cap_per_user` | 5 | Texts per person per day (sign-in codes excluded) |
| `notify.quiet_hours` | true | Hold messages 22:00–06:00 except sign-in codes |
| `verification.calls_per_day` | 10 | Verification calls offered per day (split between the two windows) |
| `verified.requires_video` | true | A walkthrough video is needed before asking for the badge |
| `otp.*` | see file | Sign-in code limits |

Environment variables are listed in `.env.example`. Important ones: `DATABASE_URL`, `JWT_SECRET`, `OTP_SECRET`, `OTP_MODE`, `MEDIA_MODE` with the `CLOUDINARY_*` keys (including `CLOUDINARY_PROOF_FOLDER`), `WEB_ORIGIN`, `WEB_INDEX_FILE` (optional, for shareable pages), `API_PUBLIC_URL`, `SUPER_ADMIN_PHONE`, `JOBS_ENABLED`, `MFA_ENCRYPTION_KEY`, and for notifications `SMS_PROVIDER` with the `ORANGE_*` keys, `EMAIL_PROVIDER` with the `SMTP_*` keys, and `VAPID_*`.

## Tests
- `npm test --workspace @monkpa/api` runs the unit tests (Node's built-in test runner): locations, sign-in, contact and reports, listings and media, freshness, AI-photo labels, badge rules (call windows, expiry, 50 m visit, signed proof links), search ranking and cursor paging, USD/LRD conversion, authenticator codes (RFC 6238 test values), secret encryption and setting checks, notification rules (channels, SMS cap, quiet hours, retries), view counting (bots, viewer hash, day series), shareable pages (addresses, redirects, preview tags, no phone numbers), case and account rules (due times, claims, phone search, appeal tokens), field-agent rules (owner link states, resend limits, community limits, SMS text), category rules (freshness day order, readiness).
- The API end-to-end and browser checks used during development cover every requirement listed above at phone, tablet and desktop widths. They run against a scratch database and are not yet part of this repository.

## Project structure
- `apps/web`: the React app (`src/pages` for screens, `src/ui` for shared parts, `src/api.ts` for API calls).
- `apps/api`: the Express API (`src/modules/<area>` for routes and rules, `prisma/schema.prisma`, `prisma/migrations`, `prisma/seed.ts`, `prisma/data` for locations and sample photos).
- `docs`: the specification, `api/openapi.yaml` and implementation notes.
- `design-reference`: the original mobile screen exports.

The API base path is `/api/v1`. The only route outside it is the shareable listing page, `/l/...`.

## Not production-ready yet
Before a public launch, these still need doing and testing:
- Orange SMS, SMTP email and web push keys set in production, and a test message through each;
- production database users as in `docs/ops/database-users.sql`, and a nightly export of the audit log;
- for badges in production: set up the private Cloudinary folder and check a proof link end to end;
- Redis/BullMQ jobs instead of in-process timers, monitoring, backups and deployment hardening;
- a review of the location data with local knowledge (for example the Commonwealth District and some St. Paul River spellings).

No payments are processed. Features the specification switches off stay off.

## Roadmap
All P0 and P1 requirements are built, and so is every item of the spec's admin console: review queue, verification queue, reports and cases, users and appeals, field agents, locations and categories, exchange rate, settings and the audit log. What is left before launch is in "Not production-ready yet" above: hosting with the `/l/*` rewrite, Redis jobs, monitoring and backups. After launch come the features the spec keeps switched off (chat, pay-to-post, booking and others), each behind its own setting.
