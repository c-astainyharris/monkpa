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

The seed is safe to run again: it adds what is missing and leaves your own data alone. Recent migrations add rent-or-sale on listings, availability confirmation (`ConfirmToken`, `AvailabilityRequest`), feedback and the source of each community.

## Demo data and accounts
- **Sample listings:** three rooms in Red Light, Duport Road South and King Gray-ELWA (one Verified, one MonKpa Certified). They are seeded only outside production.
- **Sample photos:** each sample listing gets four drawn photos (room, outside, bathroom, compound) from `apps/api/prisma/data/sample-photos/`, each labelled "Sample photo" so nobody mistakes them for a real place. They are copied into `apps/api/uploads` when `MEDIA_MODE=local` (the development default). To redraw them: `pip install cairocffi pillow`, then `python apps/api/prisma/data/sample-photos/generate.py`.
- **Signing in:** open `/sign-in` and enter any Liberian number (for example `0770 123 456`). With `OTP_MODE=console` the 6-digit code is printed in the API terminal (`[otp] sms code for +231770123456: 123456`). No SMS is sent.
- **Admin:** set `SUPER_ADMIN_PHONE` in `.env` (for example `0770123456`), run `npm run db:seed`, then sign in with that number and open `/admin`.
- **API testing with curl or Postman:** with `NODE_ENV=development` and `AUTH_DEV_USER_HEADER=true`, protected routes accept `X-Dev-User-Id: <user id>`. The seed prints a demo lister id and a demo super admin id.

## What is built
Phase 1 requirements from the specification:

| Requirement | Status |
|---|---|
| REQ-AUTH-001 Phone sign-in with SMS codes | Built (development code printer; SMS provider not connected) |
| REQ-LOC-001 Gazetteer: counties, districts, communities, local spellings | Built |
| REQ-PIL-001 Montserrado pilot | Built |
| REQ-LOC-002 Listers add a missing community; staff review | Built |
| REQ-CAT-001 Categories with their own form fields | Built |
| REQ-LST-001 Create, edit and submit a listing | Built |
| REQ-MED-001 Photos and video (Cloudinary), duplicate and AI-photo checks | Built |
| REQ-MOD-001 Review before publishing | Built |
| REQ-AVL-001 Availability confirmation, ranking drop, hide and expiry | Built (links printed in development; SMS waits for REQ-NOT-001) |
| REQ-CON-001 Contact reveal, Call and WhatsApp | Built |
| REQ-RPT-001 Reports; scam reports hide the listing | Built |
| REQ-FAV-001 Saved listings and contact history | Built |
| REQ-FDB-001 Feedback and suggestions | Built |
| REQ-VER-001 Verified and Certified badges | Badges display; the request and review flow is next |
| REQ-SRCH-001 Search, filters, sort | Mostly built; cursor paging still to do |
| REQ-ADM-001 System Settings, feature switches, audit log screen | Settings and audit rows exist; the admin screens are to do |
| REQ-NOT-001, CUR-001, DASH-001, SEO-001 | Not started |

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
- In the posting form the community is a search box. A lister can add a missing community; it joins the list at once, marked "Added by a lister", and staff keep it, fix the spelling, merge it into an existing community or remove it from the admin page. Each lister can add 5 a day.
- Map pins must fall inside the chosen county (`422 location.pin_outside_county`). Room and house pins are shown within about 200 m; hotels and restaurants show exact pins.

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
- No SMS provider is connected yet: with `OTP_MODE=console` the message is printed in the API terminal (`[sms] to +231…`). The super admin can run the job at once with `POST /api/v1/admin/jobs/freshness`.

### Contact, saved listings and reports
- `POST /api/v1/listings/{id}/contact-reveal` (signed in) returns the owner's number with Call and WhatsApp links: 30 numbers an hour and 100 a day. The number is never in the public listing.
- Saved listings: `GET /api/v1/favorites`, `PUT` and `DELETE /api/v1/favorites/{listingId}`. Contact history: `GET /api/v1/users/me/contacts`.
- Reports: `POST /api/v1/reports`. A scam report hides the listing until the super admin decides.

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
| `otp.*` | see file | Sign-in code limits |

Environment variables are listed in `.env.example`. Important ones: `DATABASE_URL`, `JWT_SECRET`, `OTP_SECRET`, `OTP_MODE`, `MEDIA_MODE` with the `CLOUDINARY_*` keys, `WEB_ORIGIN`, `API_PUBLIC_URL`, `SUPER_ADMIN_PHONE`, `JOBS_ENABLED`.

## Tests
- `npm test --workspace @monkpa/api` runs the unit tests (Node's built-in test runner): locations, sign-in, contact and reports, listings and media, freshness, AI-photo labels.
- The API end-to-end and browser checks used during development cover every requirement listed above at phone, tablet and desktop widths. They run against a scratch database and are not yet part of this repository.

## Project structure
- `apps/web`: the React app (`src/pages` for screens, `src/ui` for shared parts, `src/api.ts` for API calls).
- `apps/api`: the Express API (`src/modules/<area>` for routes and rules, `prisma/schema.prisma`, `prisma/migrations`, `prisma/seed.ts`, `prisma/data` for locations and sample photos).
- `docs`: the specification, `api/openapi.yaml` and implementation notes.
- `design-reference`: the original mobile screen exports.

The API base path is `/api/v1`.

## Not production-ready yet
Before a public launch, these still need doing and testing:
- an SMS provider for sign-in codes and confirm links (the code printer is development only);
- the Verified and Certified badge request flow, admin TOTP, the System Settings and audit screens;
- Redis/BullMQ jobs instead of in-process timers, monitoring, backups and deployment hardening;
- a review of the location data with local knowledge (for example the Commonwealth District and some St. Paul River spellings).

No payments are processed. Features the specification switches off stay off.

## Roadmap
Next, in the specification's order: REQ-VER-001 (badge requests and review), then REQ-SRCH-001 (cursor paging), REQ-ADM-001 (settings, switches and audit screens), and the P1 items: notifications by SMS (REQ-NOT-001), USD/LRD reference rate, the lister dashboard and shareable listing pages.
