# MonKpa UI and Specification Alignment
Version: 1.0
Baseline: Product & Engineering Specification v3.0 (8 Dec 2026)
Design source: `design-reference/stitch_monkpa_rental_marketplace_prototype/` (26 exported Stitch screens)
Implementation baseline: `main` at commit `099f6fafbbb878fef312c2b8a2421612cfb9511e`

## 1. Rules for implementation

1. The Product & Engineering Specification v3.0 is the functional source of truth; Stitch is the visual/layout reference.
2. A Stitch export is not proof that its screen is implemented. A screen is complete only when its route, data, permissions, error/loading/empty states, responsive behaviour and acceptance tests exist.
3. Phase 1 launch features must be implemented. Features explicitly described as later/switched-off must remain inaccessible in the UI and API until enabled in System Settings.
4. Preserve the MonKpa visual language and mobile-first intent. Do not redesign a screen without identifying a specification conflict first.
5. Do not expose owner phone numbers in public HTML or API responses. Contact reveal requires an authenticated user and server-side limits.
6. Do not publish a listing before super-admin approval. Never treat a successful build or seeded sample data as feature completion.

## 2. Stitch screen inventory and alignment

Status definitions:
- **Partial**: a route or basic UI exists, but required behaviour/data/security is incomplete.
- **Design only**: exported Stitch screen exists, but no corresponding complete application route/workflow exists.
- **Backend foundation**: related data model or API concept exists, but the complete feature is not implemented.

| # | Stitch export | Specification mapping | Current implementation status | Required work |
|---:|---|---|---|---|
| 1 | `homepage_desktop` | Guest discovery; empty-room-first; search entry; trust/freshness; safety | Partial | Align content and ranking with enabled categories, fresh listings, real badges and desktop responsive criteria. |
| 2 | `homepage_mobile` | Same as desktop; 360px mobile-first; bottom navigation; low-data | Partial | Mobile layout/navigation, data saver, payload budget and real category/location discovery. |
| 3 | `search_results_desktop` | REQ-SRCH-001; County > District > Community > Category > Price; filters and sort | Partial | Add hierarchical location, price range, bedrooms, bathroom type, water, current, furnished, verified-only, sort and map-on-tap. |
| 4 | `search_results_mobile` | Same search requirements; mobile filter interaction | Partial | Mobile filter drawer/sheet, persistent applied filters, empty/error states and 360px tests. |
| 5 | `listing_details_mobile` | REQ-CON-001, REQ-VER-001, REQ-RPT-001, REQ-SEO-001 | Partial | Full media gallery, freshness wording, badge evidence/date, fixed scam warning, report action, contact reveal and share metadata. |
| 6 | `location_selection_mobile` | REQ-LOC-001; county/district/community hierarchy and aliases | Design only | Build searchable cascading selectors and alias matching; load all 15 counties and verified gazetteer data. |
| 7 | `sign_in_otp_mobile` | REQ-AUTH-001; OTP request/verify and secure sessions | Partial | Implement 6-digit OTP lifecycle, HMAC hash, throttles, lockout, resend wait, rotating refresh sessions, cookies and CSRF. |
| 8 | `safety_centre_mobile` | Safety principles; report and scam-prevention guidance | Partial | Complete safety content, reporting entry points and accessible two-tap report flow. |
| 9 | `create_listing_wizard_mobile` | REQ-LST-001; dynamic category fields; draft and submit | Partial | Multi-step form, category-driven fields, autosave, validation, consent and submission state. |
| 10 | `my_listings_mobile` | REQ-LST-001; owner-only listing management and status flow | Design only | Own-listing list, status history, edit/pause/close/delete, resubmit and availability actions. |
| 11 | `lister_dashboard_desktop` | REQ-DASH-001; views, call taps, WhatsApp taps and leads | Partial | Replace hardcoded preview figures with authenticated, session-deduplicated analytics. |
| 12 | `availability_management_mobile` | REQ-AVL-001; confirmation, rank drop, hide and expiry | Design only | Owner confirmation and seeker request flows, signed one-use tokens, scheduled freshness transitions. |
| 13 | `favourites_mobile` | REQ-FAV-001 | Design only | Authenticated idempotent add/remove, list and empty states. |
| 14 | `contact_history_mobile` | REQ-FAV-001; user's own contact history | Design only | Record reveal/call/WhatsApp taps and display only the signed-in user's history. |
| 15 | `lister_analytics_mobile` | REQ-DASH-001 | Design only | Real metrics and clear labels distinguishing call taps from completed calls. |
| 16 | `lister_profile_settings_mobile` | User profile and account settings | Design only | Profile editing, phone verification state, WhatsApp contact and privacy controls. |
| 17 | `verification_info_mobile` | REQ-VER-001; Verified vs MonKpa Certified explanation | Design only | Explain evidence and checks; explicitly state badges are not a safety guarantee. |
| 18 | `verification_request_mobile` | REQ-VER-001; verification request rules | Design only | Request only for eligible active listing with required photos/video; evidence upload and status tracking. |
| 19 | `admin_overview_queue_desktop` | REQ-MOD-001; super-admin review queue | Partial | Risk-ranked queue, daily cap, approve/reject with reason, transactional status history and audit. |
| 20 | `admin_review_verification_desktop` | REQ-MOD-001 and REQ-VER-001 | Design only | Review detail, private evidence, call checklist, decisions, expiry and badge revocation. |
| 21 | `admin_reports_users_desktop` | REQ-RPT-001; admin user management | Design only | Report/case workflow, auto-hide scam reports, user search, restrict/suspend and reasons. |
| 22 | `admin_settings_audit_logs_desktop` | REQ-ADM-001; feature switches and immutable audit | Design only | Super-admin-only settings, MFA, reasoned changes, audit filtering and database-enforced append-only logs. |
| 23 | `lister_pricing_sponsored_rules_mobile` | Free first 12 months; future pay-to-post and promotions switches | Design only | Show free-period rules; keep payment/promotions controls hidden or disabled while switches are off. Never sell verification. |
| 24 | `mobile_money_payment_flow_mobile` | Future payments; `feature.payments` / `feature.paid_listings` off | Design only; switched off | Do not connect or expose payment collection in launch. Keep provider/pass-through design behind switches. |
| 25 | `business_owner_dashboard_mobile` | Lister dashboard applied to business categories | Design only | Reuse lister permissions and analytics with category-specific fields/hours/menu only where enabled. |
| 26 | `agent_dashboard_mobile` | Field-agent consent listing workflow; agent portal is later/off | Design only; gated | Field-agent role and consent-based listing may be built for staff; public agent/agency portal remains off until enabled. |

## 3. Specification requirements mapped to screens and implementation

| Requirement | Priority | Primary screens | Current status |
|---|---|---|---|
| REQ-AUTH-001 Phone OTP | P0 | Sign-in OTP; all protected actions | UI only; no complete OTP/session implementation |
| REQ-LOC-001 Gazetteer | P0 | Location selection; search; create listing; admin locations | Partial schema/API; full 15-county hierarchy, aliases and admin editing absent |
| REQ-CAT-001 Category registry | P0 | Home; search; create listing; admin categories | Partial category table/API; dynamic fields and admin enable switch absent |
| REQ-LST-001 Listing lifecycle | P0 | Create wizard; My listings; admin queue | Partial; secure owner identity, edits, autosave, submit and history absent |
| REQ-MED-001 Cloudinary media | P0 | Create wizard; verification | Not implemented |
| REQ-MOD-001 Review before publish | P0 | Admin queue and review detail | Not implemented end-to-end |
| REQ-AVL-001 Freshness | P0 | Cards; details; availability screen; reminder links | Not implemented |
| REQ-VER-001 Badges | P0 | Cards; details; verification screens; admin review | Basic enum only; workflow/evidence/expiry absent |
| REQ-SRCH-001 Search/filter/sort | P0 | Home; desktop/mobile search | Basic keyword/category search only |
| REQ-CON-001 Contact | P0 | Listing details; contact history | Placeholder alerts; no secure reveal, rate limits or contact event workflow |
| REQ-RPT-001 Reports | P0 | Listing details; safety; admin reports | Schema foundation only; no complete workflow/auto-hide |
| REQ-ADM-001 Settings/audit | P0 | Admin settings/audit | Schema foundation only; no protected implementation |
| REQ-NOT-001 Notifications | P1 | Availability; lister dashboard; admin | Not implemented |
| REQ-CUR-001 USD/LRD rate | P1 | Listing cards/details; lister form; admin | Currency fields exist; reference-rate history absent |
| REQ-FAV-001 Favourites/history | P1 | Favourites; contact history; listing cards | Schema foundation only |
| REQ-DASH-001 Lister dashboard | P1 | Lister dashboard; analytics; business dashboard | Hardcoded preview only |
| REQ-SEO-001 Shareable listing pages | P1 | Listing details | Stable SEO URL/Open Graph not implemented |

## 4. Critical design/specification corrections to preserve

- **Listing publication:** every listing waits for super-admin review while `moderation.review_all` is enabled. Draft, queued, pending, active, needs_confirmation, hidden, closed, expired, rejected and suspended are distinct states.
- **Freshness:** room listings require confirmation every 14 days; after 15 days they lose freshness/rank; after 21 days they are hidden from search; after 45 days they expire. Category-specific values come from settings.
- **Media:** 3–5 photos are required to publish. A Verified badge additionally requires a walkthrough video and admin call. Certified requires the specified site visit/check.
- **Safety:** every listing page must show “Never pay before you see the room and meet the owner.” A badge describes what was checked; it must never claim a place is safe.
- **Contact privacy:** phone numbers are never rendered in public page source. Reveal requires phone sign-in and configured per-hour/per-day limits. Call/WhatsApp events are recorded as taps.
- **Search:** empty single room is the lead category. Search is by county, district, community, category and price, with the specification's filters and sorting.
- **Low-data:** no video autoplay; video and maps load only on tap; small thumbnails; 360px layouts; respect data saver and reduced motion.
- **Switches:** chat, pay-to-post, payments, booking, reviews, AI search, agent portal, promotions, bulk upload, offline cache and disputes remain off until their readiness gates are met.
- **Payments:** MonKpa does not collect or hold renter deposits or rent. No payment workflow is active at launch.

## 5. Current route coverage (from the application entry point)

Existing routes: `/`, `/search`, `/listing/:id`, `/sign-in`, `/lister`, `/admin`, `/create-listing`, `/safety`, `/how-it-works`.

Missing dedicated routes include: location selection, favourites, contact history, availability management, My listings, profile settings, lister analytics, verification information/request/status, admin review/verification, reports/cases, users, settings/audit, and business/agent workspaces.

## 6. Stage 1 exit criteria

Stage 1 is complete when:
- Every one of the 26 Stitch exports is mapped to specification requirements and a route/workflow.
- Conflicts between the design and specification are recorded; the specification wins for behaviour.
- Every Phase 1 requirement has a screen owner, API dependency, permission rule and testable acceptance criteria.
- Launch features are distinguished from built-but-disabled later features.
- The approved screen map is used to guide Stage 2 schema/API work and later frontend integration.

## 7. Stage 2 dependencies identified before further UI wiring

The current schema/API is not yet aligned with the specification's full data model. Before connecting more UI, Stage 2 must assess and plan migrations for: permissions and role-permission relations; OTP challenges and rotating sessions; aliases and geospatial location data; category field schemas and freshness settings; listing county/district/slug/attributes and full status history; confirmation tokens and availability requests; verification events; listing views; moderation actions/case priority; exchange rates; immutable audit metadata/hash; idempotency keys; outbox and notifications; and required indexes/hand-written MySQL SQL.

Do not replace the current database schema wholesale. Reconcile it against existing migrations and seeded data, then add reviewed, forward-only migrations.
