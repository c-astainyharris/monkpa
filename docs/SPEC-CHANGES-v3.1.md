> **Folded into the specification v3.2** (`docs/MonKpa Product and Engineering Specification v3.2.docx`, 13 December 2026). Kept as the change history.

# MonKpa specification — changes for v3.1

These changes go into "MonKpa — Product & Engineering Specification v3.0.docx". Each item names the section it changes.

## 1. Overview → Scope and phases

Replace the first paragraph with:

> Phase 1 launches as a pilot in Montserrado County only, with four category groups. Listings and new communities outside the pilot county are refused until the founder opens more counties with the setting `launch.pilot_county`. All 15 counties stay loaded in the gazetteer so that opening a county needs no new data load. Marketing concentrates on Greater Monrovia first. Every later feature in the owner's list is built into the code but stays off until switched on in System Settings.

## 2. Launch and marketing plan

- Step 1 (Prepare): "Load all 15 counties and their districts, and every Montserrado district's towns and communities (NEC 2023 voter registration centre list)."
- Step 5 (Expand): "Open the next community when the last one holds 20 confirmed rooms. Other counties open one at a time after the Montserrado pilot (Margibi, Bong and Nimba first), by changing `launch.pilot_county`."

## 3. Requirements table (Requirements tab)

Add three rows:

| ID | Requirement | Priority |
|---|---|---|
| REQ-PIL-001 | Montserrado pilot: listings only in the pilot county | P0 |
| REQ-LOC-002 | Listers add a missing community; staff review | P0 |
| REQ-FDB-001 | Feedback and suggestions from guests and users | P1 |

## 4. REQ-LOC-001 — Gazetteer (change)

Rules, add: "Montserrado districts hold the localities from NEC's 2023 voter registration centre list for Montserrado: Careysburg (Careysburg City, Bentol City, Crozierville, Harrisburg, Kingsville and White Plains townships, Louisiana Township), Todee (all Todee Administrative District localities, including Mount Coffee), St. Paul River (Electoral District 17: Arthington, Brewerville and Clay-Ashland cities; Cheesemanburg, Millsburg, Royesville and Virginia townships) and the Greater Monrovia communities. The city, township or clan is stored as an alias. Commonwealth has no published localities and starts empty."

Acceptance, add:

- Given a search for "Brewerville", when communities are queried, then the Brewerville City communities are returned through their area alias.

## 5. New: REQ-PIL-001 — Montserrado pilot (P0)

- Rules: the setting `launch.pilot_county` (default "Montserrado") names the only county that takes listings; an empty value opens all counties. `GET /config` returns the pilot county to the web app. The posting form fixes the county to the pilot county; the location picker offers only it and says other counties will open later. The server repeats the check.
- Given a listing in Bong while the pilot is Montserrado, when it is created or its place changed, then the API returns 422 location.outside_pilot.
- Given the setting is set to an empty value, when a listing is created in Bong, then it is accepted.

## 6. New: REQ-LOC-002 — Lister-added communities (P0)

- Rules: in the posting form the community is a search box (name and local spellings). When a community is missing, a signed-in lister can add the exact name in the chosen district of the pilot county. The name is tidied (spaces, capitals) and refused when it looks like a phone number, link or symbols. A name matching an existing community or alias returns that community. New entries join the list at once with source "lister", are marked "Added by a lister", and wait for review. Each lister may add 5 a day (setting `community.adds_per_day`). Additions are audited.
- Staff (super admin, admin) review additions: keep (optionally correcting the spelling), merge into an existing community (its listings move and the name becomes an alias), or remove when no listing uses it.
- Given "Moisee Town" in Todee, when a lister adds it, then the existing "Morsee Town" is returned and nothing is created.
- Given a new name, when it is added, then it appears in the district's community list immediately.
- Given an addition used by a listing, when staff try to remove it, then the API returns 409 location.in_use.
- Given a sixth addition by one lister in 24 hours, then the API returns 429.

## 7. New: REQ-FDB-001 — Feedback and suggestions (P1)

- Rules: anyone, signed in or not, can send feedback from /feedback (linked in the footer, home page and Account): kind idea, problem, praise or other; message 10–2,000 characters; the page they came from; guests may leave a phone or email for a reply. Limits: 5 an hour per address or user (setting `feedback.per_ip_per_hour`), a hidden anti-bot field, and the address stored only as a keyed hash. Staff (super admin, admin, moderator) read feedback in the admin console and mark it read or done.
- Given a guest message of 10 or more characters, when it is sent, then the API returns 201 and staff see it under New.
- Given a sixth message in one hour from the same address, then the API returns 429.
- Given the hidden field is filled, then the API returns 201 and stores nothing.

## 8. System Settings table

Add:

| Key | Default | Notes |
|---|---|---|
| launch.pilot_county | Montserrado | Only county taking listings; empty opens all |
| community.adds_per_day | 5 | Communities one lister may add per day |
| feedback.per_ip_per_hour | 5 | Feedback messages per address or user per hour |

## 9. Data model

Add to Community: `source` (gazetteer or lister), `addedById`, `reviewedAt`, `createdAt`.

Add table Feedback: `id`, `userId` (nullable), `kind`, `message`, `page`, `contact`, `status` (new, read, done), `ipHash`, `handledById`, `handledAt`, `createdAt`.

## 10. API endpoints

| Method and path | Who |
|---|---|
| GET /config | Public |
| POST /locations/communities | Signed-in |
| GET /admin/locations/communities/added | Super admin, admin |
| POST /admin/locations/communities/{id}/review | Super admin, admin |
| POST /feedback | Public |
| GET /admin/feedback | Staff |
| PATCH /admin/feedback/{id} | Staff |

## 11. Open questions (Decisions tab)

Add: "Listing approval: keep super-admin review before publishing for the pilot; revisit automatic approval for low-risk listings once review data exists (see the founder's question of 11 December 2026)."

## 12. REQ-MED-001 — Media upload (change, 11 December 2026)

Rules, add: "Photos must be real. Before shrinking, the client reads the original file's metadata and refuses a photo labelled as made or edited with AI: a C2PA or IPTC digital source type of trainedAlgorithmicMedia or compositeWithTrainedAlgorithmicMedia, a known generator's name in software or creator-tool fields, or Stable Diffusion or ComfyUI settings in PNG text. The API repeats the check on any photo file it receives and returns 422 media.ai_generated. Unlabelled AI images are not detected; reviewers reject them with the reason ai_generated_photos."

Acceptance, add:
- Given a photo whose C2PA manifest gives the source type trainedAlgorithmicMedia, when a lister adds it, then it is refused and nothing is uploaded.
- Given a real phone photo, or a photo from a camera that signs with C2PA as a digital capture, when it is added, then it is accepted.

## 13. REQ-VER-001 — Badges (details settled while building, 11 December 2026)

The spec's rules, transitions and acceptance tests are kept. These details are added so the build and the document agree.

Rules, add:
- "Ownership proof is one of: lease or tenancy agreement; rent or purchase receipt; LEC or water bill for the address; signed caretaker letter from the owner; letter from the community leader. The lister sends photos or a PDF of it, 10 MB each, up to 5 files."
- "The lister picks a two-hour call window: 10:00–12:00 or 14:00–16:00 Liberia time, Monday to Saturday, over the next three working days. Each window takes half of verification.calls_per_day."
- "A listing may have one open request at a time. A new request (renewal) opens 14 days before the badge ends."
- "Proof links last 5 minutes and are issued only after the view is written to the audit log (verification.proof_viewed)."
- "Approval needs the call checklist complete: photos match, video matches, call completed, proof accepted."
- "Reason codes. Reject: proof_not_accepted, call_unreachable, media_mismatch, suspected_fraud, other. Revoke: fraud_confirmed, proof_forged, ownership_changed, other (a note is always required)."

Verification transitions, add: "needs_info → in_progress, Super admin, proof received another way (for example by WhatsApp)" and "requested or needs_info → rejected, Super admin, reason recorded".

Data model, add: Verification.requesterId, officerId, proofKind, callSlotAt, reasonCode, note, updatedAt, and a relation to Listing; VerificationEvent as specified; and a new model VerificationFile (verificationId, uploadedById, storageKey, format, bytes, originalName, deletedAt, createdAt) for the private proof files.

API endpoints, add:

| Endpoint | Who |
|---|---|
| GET /listings/{id}/verification | Owner |
| POST /verifications/{id}/files/sign, POST /verifications/{id}/files | Owner |
| GET /admin/verifications, GET /admin/verifications/{id} | Super admin |
| POST /admin/verifications/{id}/files/{fileId}/link | Super admin (logged) |
| POST /admin/verifications/{id}/start, /needs-info, /approve, /reject, /revoke | Super admin |
| POST /admin/jobs/verifications | Super admin |

Screens: the verification_request_mobile mockup shows "Expires 01 Mar 2027" for a Verified badge approved on 1 December (90 days). The spec's 60 days for Verified is used; 90 days is for MonKpa Certified.

## 14. REQ-SRCH-001 — Search (details settled while building, 12 December 2026)

Rules, add:
- "Ranking for 'most relevant': text match 0–40 (FULLTEXT relevance against the best match, plus 10 when the title holds the phrase; a partial-word or place-name match scores at least 15), freshness 0–25 (confirmed on time 10–25, falling toward the confirm date; not recently confirmed 0), verification 0–15 (Certified 15, Verified 10), completeness 0–10 (photos, video, description of 120+ characters, community), named place 0–25 (listings in a community named in the words 25, elsewhere in its district 10). Ties: most recently confirmed, then newest, then id."
- "Keyword search also matches partial words and community names or aliases, so 'Paynes' and 'room in Redlight' work."
- "The cursor is opaque. It carries the last result's sort key and id, the time the first page was ranked, and a hash of the search; it is refused (400 cursor.invalid) for another search or sort. A listing published between pages never causes a repeat or a skip."
- "Price filters (REQ-CUR-001): with a USD/LRD rate set, listings priced in the other currency are converted with the latest rate and returned with approxPrice, shown '≈'. With no rate, only the chosen currency matches."

Pilot note: ranking is computed in the API over all matches (up to 5,000). With about 1,100 listings the p95 for the acceptance query is about 40 ms. Move the score into SQL before listings pass a few thousand.

API endpoints, add: GET /exchange-rates/latest (public) and GET /admin/exchange-rates (super admin) beside the spec's PUT /admin/exchange-rates. GET /listings returns { data, nextCursor, hasMore, total, rate }.

## 15. REQ-ADM-001 — Settings and audit (details settled while building, 12 December 2026)

Rules, add:
- "Staff two-step sign-in uses an authenticator app (TOTP, RFC 6238: SHA-1, 30-second steps, 6 digits, one step of drift). Every staff role needs it while admin.mfa_required is on. Admin access lasts 8 hours from the check and is kept across token refresh. Five wrong codes lock the check for 15 minutes; a code is accepted once. Ten one-time recovery codes are given at setup; an operator command resets a lost app, and the reset is audited."
- "Re-auth for settings: every settings change carries a fresh authenticator code, a reason and the setting's version (409 on a stale version)."
- "admin.mfa_required cannot be changed through the API or the screen."
- "While a feature switch is off, its API paths answer 404 not_found, the same as an unknown path, and GET /config lists only switched-on features. A switch turned on for a feature not built yet answers 501 not_built."
- "The audit log refuses UPDATE and DELETE through database triggers for every user, in addition to the SELECT/INSERT-only grant for the app user."

Data model, add: User.totpSecretEnc, totpPendingEnc, totpEnabledAt, totpLastStep, totpFailedCount, totpLockedUntil; StaffRecoveryCode (userId, codeHash, usedAt); Session.mfaAt; SystemSetting.updatedBy; AuditLog.ip.

System Settings, add the eleven feature switches and free_period.ends_at to the settings table (they were already listed in the spec), with labels, groups and ranges shown in the admin.

API endpoints, add:

| Endpoint | Who |
|---|---|
| GET /auth/mfa/status, POST /auth/mfa/setup, /enable, /verify | Signed-in staff |
| GET /admin/settings, PATCH /admin/settings/{key} | Super admin (PATCH needs a fresh code) |
| GET /admin/audit-logs (actor, action, entityType, entityId, from, to, cursor) | Super admin |

## 16. REQ-NOT-001 — Notifications (details settled while building, 12 December 2026)

Rules, add:
- "The last reminder is sent 2 days before a listing would leave search (hideDays − 2), once per confirmation cycle, and not within 24 hours of another confirm link for the same listing. It is the only notification that may use SMS; it also goes by push and email."
- "Other reminders, review results, badge decisions, 'is it still free?' questions and staff sign-in alerts go by push and email only. A person with neither gets them in the app; the message is recorded as not sent."
- "Retries: after a provider error the message is tried again after 1 minute and after 5 minutes; after the 3rd failed attempt it is marked failed and logged. A push subscription the browser removed (404/410) is deleted, not retried."
- "Quiet hours (22:00–06:00 Liberia time) can be switched with notify.quiet_hours."

Integrations, confirm: SMS is Orange Liberia's SMS API (OAuth2 client credentials; outbound requests from the contract's sender number). Email is any SMTP service. Web push uses VAPID keys.

Data model: the spec's Notification table is used as both the log and the send queue (no separate Outbox until Redis/BullMQ arrives), with extra columns destination, subject, body, url, sendAfter, lastError and sentAt. Add PushSubscription, and on Profile email, notifyEmail and notifyPush.

API endpoints, add:

| Endpoint | Who |
|---|---|
| GET /notifications/push-key | Public |
| GET and PATCH /users/me/notifications, POST /users/me/notifications/test | Signed in |
| POST and DELETE /users/me/push-subscriptions | Signed in |
| GET /admin/notifications, POST /admin/notifications/{id}/retry, POST /admin/jobs/outbox | Super admin |

## 17. REQ-CUR-001 — USD/LRD rate (details settled while building, 12 December 2026)

Rules, add:
- "The rate is stale when the newest one in effect is 7 or more days old, or none exists. The admin overview response carries rate { rate, source, effectiveAt, stale, ageDays }, and the super admin sees a warning with a link to set today's rate."
- "The listing form shows the price converted at the current rate as a hint ('≈ L$5,700 at MonKpa's rate'). The price is stored as typed, in the chosen currency."

## 18. REQ-DASH-001 — Lister dashboard (details settled while building, 12 December 2026)

Rules, add:
- "A view is reported by the listing page after it opens (POST /listings/{id}/views) and counted once per viewer per UTC day. The viewer is the signed-in user or, for guests, a random httpOnly visitor cookie (mk_vid, one year); only an HMAC of it is stored. Known bots, link-preview fetchers, scripts, headless browsers, missing user agents and the owner's own views are not counted. Only live listings count."
- "Leads are the number of different signed-in people who revealed the number or tapped Call or WhatsApp."
- "The dashboard lists what needs attention: confirmations due within 2 days or overdue, badge requests waiting for proof, and listings that need changes (with the reason)."

Data model, add: ListingView (listingId, day, viewerHash; primary key on all three).

API endpoints, as in the spec's "Dashboard" row: GET /dashboard/overview, GET /dashboard/listings/{id}/stats?days=7|30 (owner only); add POST /listings/{id}/views (anyone, 204).

## 19. REQ-SEO-001 — Shareable listing pages (details settled while building, 12 December 2026)

Rules, add:
- "Only the listing ID at the end of /l/{county}/{community}/{slug}-{id} finds the listing. The county, community and slug are made from the current names and title (lower-case ASCII, words joined by dashes; the district when there is no community). Any other words before the ID, or /l/{id} alone, redirect with 301 to the current address."
- "The page is the web app's index.html with the preview tags added by the server: title (with price and community), description (price, place, badge, the start of the description), canonical URL, og:image (first photo; 1200 × 630 JPEG on Cloudinary) and twitter:card. The badge appears only while its verification is approved and unexpired."
- "Text written into the page is cleaned of phone numbers and links again, and escaped. The owner's name and number are not in the page."
- "A listing hidden for missed confirmation still opens with noindex. Closed, expired, rejected, suspended, pending, draft and deleted listings answer 404 with noindex and no preview."
- "Opening the page counts no view (REQ-DASH-001 counts the view from the app after it starts)."

Hosting, add: "The web host sends /l/* to the API. WEB_INDEX_FILE points the API at the built index.html; without it the API fetches index.html from WEB_ORIGIN and keeps it for five minutes."

API: the listing detail response gains sharePath.

## 20. Admin console: reports and cases, users, appeals (details settled while building, 12 December 2026)

Rules, add:
- "A reviewer claims a case for 30 minutes before acting; another reviewer gets 409 case_claimed until then. Acting on an unclaimed case claims it."
- "Case actions, each with a reason code (a note when the reason is other): dismiss (not upheld; a listing held by the report returns to its previous status), warn (listing stays; the owner is told what to fix), hold (any live status → suspended; the case stays open), remove (live or suspended → closed, closedReason removed, badge off; the owner may appeal within 14 days). Reports record the outcome (upheld, not_upheld, lister_warned) and reporters are notified by push or email."
- "Case due time: scam cases by the end of the same day (UTC, Liberia time), others 24 hours after the first report."
- "Restricted accounts can sign in, browse, save, confirm, close and delete their own listings, but cannot create, edit or submit listings, upload media, reveal contacts, report, ask about availability, request verification or add communities (403 account_restricted)."
- "Suspended accounts: all sessions revoked; active, needs_confirmation, hidden, pending and queued listings → suspended (reason account_suspended); restoring the account returns those listings to their previous status."
- "Staff accounts and the acting admin's own account cannot be restricted or suspended."
- "Appeals: one open appeal per account or listing, within 14 days of the decision. A suspended person gets a 30-minute appeal token after proving their number at sign-in. Accepting an account appeal restores the account; accepting a listing appeal returns the listing to active with fresh confirmation dates. The person is notified of the decision, even while suspended."

Permissions: reports and cases for super_admin, admin and moderator; users and appeals for super_admin and admin.

Data model, add: ModerationAction (caseId, actorId, action, reasonCode, note); Appeal (userId, kind, listingId, message, status, openKey, decision); User.statusReason, statusNote, statusChangedAt, statusChangedBy, appealUntil; Report.outcome, resolvedAt; ModerationCase.outcome, resolvedAt, resolvedBy.

API endpoints, add: GET /admin/cases, GET /admin/cases/{id}, GET /admin/cases/reasons, POST /admin/cases/{id}/claim and /release, POST /admin/moderation/cases/{id}/actions; GET /admin/users?q=, GET /admin/users/{id}, GET /admin/users/reasons, PATCH /admin/users/{id}; GET /admin/appeals, POST /admin/appeals/{id}/decision; GET /me/appeals, POST /appeals.

## 21. Field agents (details settled while building, 13 December 2026)

Rules, add:
- "Staff roles (field agent, moderator, admin) are given and removed by the super admin on the Users screen; never one's own, never super_admin, only to an active account that has signed in once. Removing the field-agent role removes its communities. Every change is audited."
- "The super admin and admins assign communities to each field agent. A field agent lists for owners and records site visits only in those communities; the super admin and admins are not limited."
- "Listing for an owner: the agent fills in a draft, then hands it over with the owner's number, name, how the owner agreed (in person, phone call, written) and a ticked consent. The same submit checks apply; the owner's per-lister cap counts. The listing's owner becomes the owner's account (made for their number if needed). The status history records submitted_for_owner; the audit log records the hand-over."
- "The owner gets a link (7 days) by SMS, push or email to confirm or say no, without signing in. Confirming also confirms their number. Saying no withdraws the listing (closed, withdrawn, history owner.declined). The agent may send the link again once an hour, at most 5 times."
- "A listing made for an owner is not approved until the owner confirms (409 owner.unconfirmed)."
- "Site visit: the agent's phone position, accuracy, distance from the pin, whether the photos match, and a note, for listings in review or live. The badge review shows visits from the last 90 days for MonKpa Certified (within 50 m)."

SMS budget: the owner's confirmation link is a second SMS template (with availability.last_reminder), because the spec's agent journey says "the owner gets an SMS to confirm" and these owners often have no smartphone. It counts toward the 5-a-day cap and is held in quiet hours.

Data model, add: AgentCommunity (agentId, communityId, assignedBy); ListingConsent (listingId, agentId, ownerId, method, note, consentAt, tokenHash, tokenExpiresAt, sends, lastSentAt, answer, answeredAt); SiteVisit (listingId, agentId, lat, lng, accuracyM, distanceM, photosMatch, note, visitedAt).

API endpoints, add: POST /listings/{id}/submit-for-owner; GET /agent/overview; POST /agent/listings/{id}/resend; POST /agent/visits; GET and POST /owner-confirm/{token}; GET /admin/agents; GET /admin/agents/{id}/listings; PUT and DELETE /admin/agents/{id}/communities/{communityId}; PUT and DELETE /admin/users/{id}/roles/{role}.

## 22. Locations and categories (admin console; details settled while building, 13 December 2026)

Rules, add:
- "The super admin switches categories on and off, renames them, orders them and sets their freshness days, which must run confirm < hide < expire (at most 730 days). Admins can view. Every change is audited."
- "A category can be switched on only when it has a field list ('when its fields and verification rules are ready'): at launch Land can be, School, Park and Event centre cannot (422 category.not_ready). The main room category cannot be switched off (422 category.required). Switching a category off leaves its live listings up until they expire."
- "New freshness days apply from each listing's next confirmation; hiding from search uses the new hide days at once."
- "The seed refreshes only the category field lists (code); names, order, days and enabled stay as the super admin set them."
- "Communities can be merged into another in the same county (any source): listings and field-agent assignments move, and the old name and spellings become the target's spellings. A community with no listings and no field agent can be deleted (409 location.in_use otherwise)."

API endpoints, add: GET /admin/categories, PATCH /admin/categories/{key}; GET /admin/locations/counties, GET /admin/locations/counties/{id}/districts, GET /admin/locations/districts/{id}/communities (with live listing and agent counts); POST /admin/locations/communities/{id}/merge; DELETE /admin/locations/communities/{id}.

