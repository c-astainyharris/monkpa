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
