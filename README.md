# MonKpa — local development scaffold

Mobile-first Liberia accommodation and local-business marketplace. This scaffold follows the uploaded **MonKpa Product & Engineering Specification v3.0** and its Stitch export. The exported 26-screen HTML designs and design system are preserved in `design-reference/`.

## Stack
- Web: React + TypeScript + Vite + Tailwind CSS v4
- API: Node.js + Express + TypeScript
- Data: MySQL 8 + Prisma ORM
- Local support services: Docker Compose (MySQL and Redis)

## Requirements
Node.js 20.19+ or 22.12+, npm, and Docker Desktop (or a local MySQL 8 instance).

## Start locally (Windows PowerShell or CMD)
1. Extract the ZIP.
2. Open a terminal in the extracted `monkpa` folder.
3. Copy `.env.example` to `.env` and review the values.
4. Start database: `docker compose up -d mysql`
5. Install packages: `npm install`
6. Generate Prisma client: `npm run db:generate`
7. Create database tables: `npm run db:migrate`
8. Add sample data: `npm run db:seed`
9. Start web and API: `npm run dev`
10. Open `http://localhost:5173`. API health: `http://localhost:8000/api/v1/health`.

## Demo access and safety
The initial frontend is a development shell with seeded sample listings. OTP mode `console` prints a development OTP to the API terminal; it is not SMS delivery and must not be used as production authentication. Set up a real SMS provider, secrets, rate limits, HTTPS, monitoring and reviewed operational controls before public launch. Never deploy the example JWT secret.

## What's scaffolded
- Responsive seeker-facing home/search/listing pages and navigable dashboard/admin areas.
- Listings, location/category, user/profile, media metadata, verification, favourites, contact events, reports, moderation, settings and audit schema foundations.
- Public listing search/read and authenticated listing creation API foundation.
- Health endpoint, validation/error response middleware, Prisma seed script and environment template.
- Original Stitch HTML screen exports retained as design reference.

## Important implementation boundaries
This is a development foundation, not a production-ready marketplace. Provider-backed SMS/OTP, signed Cloudinary upload, real map tiles/geocoding, complete permission matrix, immutable audit DB grants, admin TOTP, anti-fraud checks, background freshness reminders, signed availability links, OpenAPI generation, Redis/BullMQ jobs, comprehensive tests and deployment hardening remain to be implemented and tested. No real payment processing is enabled. Features specified as switched off remain off.

## Project structure
`apps/web` is the React client; `apps/api` is the Express API; `design-reference` contains Stitch source exports; `docs` contains implementation notes. API base path is `/api/v1`.
