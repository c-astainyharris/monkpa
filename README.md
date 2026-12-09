# MonKpa — local development scaffold

Mobile-first Liberia accommodation and local-business marketplace. This scaffold follows the uploaded **MonKpa Product & Engineering Specification v3.0** and its Stitch export. The exported 26-screen HTML designs and design system are preserved in `design-reference/`.

## Stack
- Web: React + TypeScript + Vite + Tailwind CSS 3.4 (the mockups' design tokens in `apps/web/tailwind.config.js`), self-hosted Jost / Radio Canada Big / Red Hat Mono fonts and Material Symbols icons as inline SVG
- API: Node.js + Express + TypeScript
- Data: MySQL 8 + Prisma ORM
- Local support services: Docker Compose (MySQL and Redis)

## Requirements
Node.js 20.19+ or 22.12+, npm, and Docker Desktop (or a local MySQL 8 instance).

## Start locally (Windows PowerShell or CMD)
1. Extract the ZIP.
2. Open a terminal in the extracted `monkpa` folder.
3. Copy `.env.example` to `.env`. Set `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD`, and make `DATABASE_URL` use the same user, password and port. Docker Compose reads these from `.env`; passwords are never written in `docker-compose.yml`.
4. Start database: `docker compose up -d mysql`
5. Install packages: `npm install`
6. Generate Prisma client: `npm run db:generate`
7. Create database tables: `npm run db:migrate` (when you change the schema, Prisma asks for a name for the new migration)
8. Add sample data: `npm run db:seed`
9. Start web and API: `npm run dev`
10. Open `http://localhost:5173`. API health: `http://localhost:8000/api/v1/health`.

## Demo access and safety
The initial frontend is a development shell with seeded sample listings. OTP mode `console` prints a development OTP to the API terminal; it is not SMS delivery and must not be used as production authentication. Set up a real SMS provider, secrets, rate limits, HTTPS, monitoring and reviewed operational controls before public launch. Never deploy the example JWT secret.

## What's scaffolded
- Seeker screens built from the mobile mockups: home, search with filters and map on tap, select location, room details, sign in, saved rooms, contact history, profile, Safety Centre and verification badges. Low-data mode hides photos and is remembered.
- Listings, location/category, user/profile, media metadata, verification, favourites, contact events, reports, moderation, settings and audit schema foundations.
- Public listing search/read API, plus draft creation (`POST /listings`) and submit-for-review (`POST /listings/{id}/submit`) routes that require a signed-in user.
- Phone sign-in with codes, rotating session cookies, CSRF protection, the sign-in and account screens (REQ-AUTH-001).
- Contact reveal with limits, Call and WhatsApp links (REQ-CON-001), saved rooms and contact history (REQ-FAV-001), and reports with scam auto-hide (REQ-RPT-001).
- Gazetteer (REQ-LOC-001): all 15 counties, 139 districts and the 165 Greater Monrovia communities, with local spellings as aliases, County › District › Community pickers on search and create-listing, and a map-pin check against county boundaries.
- Health endpoint, validation/error response middleware, Prisma seed script and environment template.
- Original Stitch HTML screen exports retained as design reference.

## Signing in (REQ-AUTH-001)
Open `http://localhost:5173/sign-in`, enter any Liberian number (for example `0770 123 456`), tick "I am 18 or older" and send. With `OTP_MODE=console` the 6-digit code is printed in the API terminal (`[otp] sms code for +231770123456: 123456`); no SMS is sent. A first sign-in asks for a name.

- Codes: 6 digits, 5 minutes, single use, stored only as HMAC hashes. 5 codes per number per hour and 10 per day, 30 seconds between sends, 5 wrong codes lock the number for 15 minutes. Limits are system settings (`otp.*`).
- Sessions: 15-minute access token and 30-day refresh token in httpOnly, SameSite=Lax cookies (Secure in production). Each refresh issues a new refresh token; presenting an old one ends every session from that sign-in.
- Every POST/PATCH/DELETE from the browser sends `X-CSRF-Token` (from `GET /api/v1/auth/csrf`) and must come from `WEB_ORIGIN`.
- Production refuses to start without real `JWT_SECRET` and `OTP_SECRET` values, or with `OTP_MODE=console`. The Orange SMS provider is still to be connected (`apps/api/src/modules/auth/sms.ts`).
- For curl or Postman testing only: with `NODE_ENV=development` and `AUTH_DEV_USER_HEADER=true`, protected routes also accept `X-Dev-User-Id: <user id>`. The seed prints a demo lister and a demo super admin id.

## Contact, saved rooms and reports
- `POST /api/v1/listings/{id}/contact-reveal` (signed in) returns the owner's number with `tel:` and WhatsApp links. 30 numbers an hour and 100 a day (`contact.reveal.*` settings); the same room again within a day does not count. The number is never in `GET /listings/{id}`.
- `POST /api/v1/contact-events` counts Call and WhatsApp taps; `GET /api/v1/users/me/contacts` lists the user's own contact history.
- `GET /api/v1/favorites`, `PUT` and `DELETE /api/v1/favorites/{listingId}`.
- `POST /api/v1/reports` with reason `scam`, `wrong_info`, `already_rented`, `duplicate`, `inappropriate` or `other`. One open report per user per listing; a scam report suspends the listing (out of search) until the super admin decides, while `report.scam.auto_hide` is on.
- The seed adds three sample rooms in Red Light, Duport Road South and King Gray-ELWA (one Verified, one Certified) so these screens have data.

## Posting and review (REQ-CAT-001, LST-001, MED-001, MOD-001)
- Post a room at `/create-listing`: seven steps (category, details and price, location and pin, 3–5 photos, contact, preview, submitted). The draft is kept on the phone until the location step, then saved on the server; later edits autosave.
- Each category's fields come from the database (`Category.fields`, written by the seed). Rooms need bathroom, water source and electricity; apartments and houses need bedrooms; restaurants and cook shops need opening hours. Submit names any missing field.
- Photos are shrunk on the phone to 1,600 px and re-saved as JPEG, which also removes GPS data. With `MEDIA_MODE=local` (the default in development) they are saved under `apps/api/uploads` and served by the API. In production set `MEDIA_MODE=cloudinary` with your Cloudinary keys and two signed upload presets (see `.env.example`).
- A photo that matches another account's live listing, or scam wording such as "viewing fee", flags the listing for the reviewer; it does not block it.
- Manage listings at `/my-listings`: edit, confirm still available, close (rented, sold, withdrawn) and delete. Changing price, location or photos on a live listing sends it back to review and pauses its badge until approved.
- Review at `/admin` (super admin, admin or moderator). Every approve or reject needs a reason code and writes the status history and an audit row in one transaction. Over the daily cap (`listing.new_per_day_cap`, 50) new listings wait as "In line for review" and move into review the next day, oldest first (hourly job in the API process).
- To open `/admin` with your own number: set `SUPER_ADMIN_PHONE` in `.env`, run `npm run db:seed`, then sign in with that number.

## Gazetteer (locations)
- Public: `GET /api/v1/locations/counties`, `/locations/counties/{id}/districts`, `/locations/districts/{id}/communities?q=`, and `/locations/communities?q=` to search every community by name or alias ("Redlight" finds Red Light). Responses are cached for one hour.
- Super admin only, each change written to the audit log: `PATCH /admin/locations/counties/{id}`, `POST`/`PATCH /admin/locations/districts`, `POST`/`PATCH /admin/locations/communities`.
- Listings need `countyId`, `districtId` (or a `communityId`, which implies it) and a map pin (`lat`, `lng`). A community is required when the district has communities in the gazetteer. A pin outside the county is refused with `422 location.pin_outside_county`, on create and again on submit.
- Room and house pins are shown to the public within about 200 m; hotels, guest houses and restaurants show exact pins.
- Boundaries are Natural Earth 1:10m (public domain), accurate to about 1 km, so pins within 2 km of the coast or 1 km of a border are accepted.
- Seed sources are listed at the top of `apps/api/prisma/data/gazetteer.ts`. Check district names against the 2022 census lists before launch.

## Tests
`npm test --workspace @monkpa/api` runs the gazetteer, sign-in, contact/report and listing/media/review unit tests (Node's built-in test runner).

## Important implementation boundaries
This is a development foundation, not a production-ready marketplace. Provider-backed SMS/OTP, signed Cloudinary upload, real map tiles/geocoding, complete permission matrix, immutable audit DB grants, admin TOTP, anti-fraud checks, background freshness reminders, signed availability links, OpenAPI generation, Redis/BullMQ jobs, comprehensive tests and deployment hardening remain to be implemented and tested. No real payment processing is enabled. Features specified as switched off remain off.

## Project structure
`apps/web` is the React client; `apps/api` is the Express API; `design-reference` contains Stitch source exports; `docs` contains implementation notes. API base path is `/api/v1`.
