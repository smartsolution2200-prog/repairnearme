# RepairNearMe: Project Status

_Last updated: 2026-12-04 (Phase 2 step 5)_

## Current phase
**Phase 2 is in progress. Step 1 (partner registration with admin approval, PR 7) step 2 (partner business settings, PR 8) step 3 (repairs, prices and brands, with search filters, PR 8) step 4 (team members) and step 5 (public repair shop page) are built and tested. The step 4 database change waits for the owner to confirm it.** Phase 1 is complete and live, except the map view (needs a map provider account).

Phase 1 (spec section 19) is in progress. **Step 6 (location search) is built and tested (PR 6).** Steps 1 to 5 are merged and live. After step 6, Phase 1 is complete except the map view (needs a map provider account). Step 3 (auth) is merged and live. Step 1 (project setup) is done. Step 2 (database schema) is **applied to the cloud Supabase project and tested** (see Tests, 2026-12-03). The site is hosted on Vercel and connected to Supabase. Step 3 (sign up, log in, log out, password reset) is **built and checked locally and on a Vercel preview, in PR 2. The full email flow against Supabase is not tested yet** (needs the Supabase URL settings below and a test by the owner).

## Completed work
- 2026-11-29: Added `CLAUDE.md` (Claude Code rules) to the repo root.
- 2026-11-29: Added the master spec at `docs/REPAIRNEARME_MASTER_SPEC.md`.
- 2026-11-29: Started this status file.
- 2026-12-02: Phase 1 step 1, project setup:
  - Installed Node.js v26.14.0 (npm 11.21.3) and Git 2.56.1 on the dev PC.
  - Scaffolded Next.js 16.5.0 (App Router, Turbopack, Cache Components) with React 19.3, TypeScript 5.9, Tailwind CSS 4.3, ESLint 10, a `src/` folder and the `@/*` import alias.
  - Added `@supabase/supabase-js` 2.120, `@supabase/ssr` 0.12 and `next-intl` 4.16. No other dependencies.
  - Supabase helpers: a browser client (`src/lib/supabase/client.ts`) and a server client that uses Next cookies and is marked `server-only` (`src/lib/supabase/server.ts`). Neither uses the service-role key. No service-role helper exists yet.
  - next-intl: locales `da` (default) and `en`, `localePrefix: "always"`, timezone Europe/Copenhagen. Routing runs through `src/proxy.ts` (Next 16 renamed `middleware` to `proxy`). Messages live in `messages/da.json` and `messages/en.json`. `<html lang>` is set per locale.
  - Accessible language switcher: plain links, `aria-current` on the active language, `lang`/`hrefLang` on each link, 44px tap targets.
  - Brand tokens in `src/app/globals.css`: white background, deep navy text, electric blue primary, soft grey cards, rounded cards, a visible focus ring and reduced-motion support. Contrast is checked and passes WCAG AA.
  - Placeholder homepage for each locale: brand, tagline ("Find it. Fix it. Get it back." / "Find det. Fiks det. Få det tilbage."), a short intro and an "under construction" note. It has a skip link, header/main/footer landmarks and heading order. It shows no fake providers, prices, results or stats.
  - Added `.env.example` (Supabase vars, plus commented placeholders for Stripe, maps, email, SMS and site URL). `.gitignore` ignores `.env` and `.env*.local` but keeps `.env.example`.
  - Rewrote `README.md` with setup, scripts, stack, structure, security notes and a "not yet connected" list.
  - Added a `typecheck` script (`next typegen && tsc --noEmit`) and an `engines.node >= 20.9.0` field.
  - Initialized a git repo with one initial commit. No remote has been added.
- 2026-12-02: Phase 1 step 2, database schema and access rules. **Written, UNTESTED.**
  - Migration `supabase/migrations/20261203090000_core_schema.sql`:
    - PostGIS for locations (geography Point 4326 with GIST indexes).
    - Tables: `roles` (all 9 role codes), `profiles` (created by a signup trigger), `user_roles` (platform roles customer/driver/admin; every new user gets customer), `partners` (status pending/approved/rejected/suspended), `partner_employees` (owner/manager/technician per partner), `partner_locations` (private shop address, `show_exact_address` flag), `addresses` (customer, one default per user), `service_areas` (center + radius_km > 0), `service_categories`, `device_types`, `brands`, `device_models` and append-only `audit_logs`.
    - Helpers in the non-exposed `private` schema: `is_admin()`, `has_role()` and `is_partner_member()` (SECURITY DEFINER, empty search_path), plus `write_audit_log()`.
    - Triggers: signup creates the profile and customer role. A partner application is forced to pending and the applicant becomes its owner. Only admins can change status, approval, CVR or creator. Approval records approved_by and approved_at. Role grants and revokes and partner status changes are audited. audit_logs blocks update, delete and truncate.
    - `public.search_partners_near(lat, lng, radius_km, limit)`: approved partners only, public-safe fields only. The street is hidden and the location rounded to 2 decimals unless the partner allows the exact address.
    - RLS on every table, following the approved plan (see README "Access model").
  - `supabase/seed.sql`: only the spec section 11 catalogue (6 device types, 10 brands, 11 repair categories, Danish and English names). No demo partners, users or device models.
  - pgTAP tests in `supabase/tests/database/` (4 files) cover the signup trigger, role escalation, cross-customer and cross-partner access, technician vs owner rights, application and approval rules, the audit trail, anon access, catalogue access and the search function (privacy rounding, pending and out-of-range partners excluded, input validation).
  - `supabase/config.toml` is hand-written, because `supabase init` could not run without the CLI.
  - Added `db:start`, `db:stop`, `db:reset`, `db:test` and `db:types` scripts, and a Database section in the README (setup, scripts, access model, first-admin SQL).
  - Not done (needs a running local Supabase): generating `src/lib/supabase/database.types.ts` and wiring the types into the Supabase helpers.

- 2026-12-03: Cloud setup (no local Docker or CLI needed):
  - Supabase project `repairnearme` created on the free plan in Frankfurt (eu-central-1). Project ref `qdcjmgdfnyrwzpquvphb`, URL `https://qdcjmgdfnyrwzpquvphb.supabase.co`.
  - Applied the core schema migration (recorded in Supabase as `core_schema`, same SQL as `supabase/migrations/20261203090000_core_schema.sql`) and ran `supabase/seed.sql` (6 device types, 10 brands, 11 categories).
  - Vercel project `repairnearme` (Hobby team) created and linked to the GitHub repo, production branch `main`.
  - Vercel env vars set for production, preview and development: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. `SUPABASE_SERVICE_ROLE_KEY` is deliberately **not** set: no code uses it yet. Add it in Vercel settings only when a server feature needs it.
  - Domain `repairnearme.dk` (Simply.com) is not connected yet.

- 2026-12-03: Phase 1 step 3, authentication (PR 2, branch `claude/project-thread-2ps49o`):
  - Email + password with Supabase Auth. Pages (Danish and English): `/[locale]/signup`, `/login`, `/forgot-password`, `/reset-password`, `/account` (signed-in only).
  - Forms post to Server Actions (`src/lib/auth/actions.ts`) with server-side validation; they work without JavaScript. Errors are shown in an announced alert box and the field is marked `aria-invalid`.
  - `src/proxy.ts` now refreshes the Supabase session on every page request, then runs next-intl routing.
  - `src/app/api/auth/confirm/route.ts` handles email links (`?code=` from the default templates, `?token_hash=` from custom templates) and only redirects to same-site, locale-prefixed paths.
  - `/account` checks the user on the server; visitors are redirected to log in. It shows name and email from the user's own profile (RLS) and a Log out button.
  - Header shows "Log ind / Min konto" ("Log in / My account").
  - Sign-up and forgot-password never reveal whether an email has an account. Log out signs out the current browser only.
  - Password minimum length is one constant (`src/lib/auth/config.ts`, 8), mirrored in `supabase/config.toml`.
  - No new dependencies.

- 2026-12-03: Phase 1 step 4, role permissions (PR 4, branch `claude/project-thread-98cgk6`):
  - Three site areas, each checked on the server: customer (`/[locale]/account`, every signed-in user), partner (`/[locale]/partner`, active members of a partner team), admin (`/[locale]/admin`, `admin` platform role only).
  - `src/lib/auth/roles.ts`: the role rules as pure functions (parse roles and memberships, `canAccess`). Unknown roles or statuses are dropped, so bad data never grants access.
  - `src/lib/auth/access.ts`: `getUserAccess()` reads `user_roles` and active `partner_employees` (with partner name and status) using the user's own session, so RLS applies. Cached per request. If a lookup fails, no extra access (fail closed). `requireArea()` sends visitors to log in and back, gives non-admins a 404 on the admin area, and lets the partner page explain "not a partner".
  - Partner area: lists the user's partner businesses with their role and approval status. Admin area: the admin navigation from spec 2.C, every section marked "Not available yet". Account page: "Your areas" links when the user has partner or admin access.
  - Layout now sends only the client-side texts (`Auth`, `LanguageSwitcher`) to the browser. Before, every page shipped all translations, including admin texts.
  - Unit tests with Node's built-in runner (`npm test`), no new dependency. New pgTAP file `05_role_access.test.sql`.
  - Driver area waits for Phase 4; business roles for Phase 6.

- 2026-12-04: Phase 1 step 5, customer website (PR 5):
  - Main navigation from spec 10 (Home, Find a repair, How it works, Business repairs, Become a partner, Track my repair, Log in) with `aria-current`. On small screens it folds into a "Menu" disclosure built on `<details>` (works without JavaScript, closes after navigating).
  - Homepage with the spec 10 sections: hero with address/postcode search (goes to `/find-repair?q=`), repair categories and popular brands read from the catalogue tables, the four service options, featured partners from `search_partners_near` (approved partners only; honest empty state today), how it works, pickup and delivery (marked "opens later"), business repairs, reviews (empty state: only real reviews will be shown), become a partner, and a new footer with contact and legal links.
  - New pages: how it works, business repairs, become a partner, track my repair, find a repair (placeholder until step 6), privacy policy, cookie policy, terms. Business and partner pages offer contact by email until their portals exist.
  - The privacy and cookie policies describe what the site does today (Supabase in Frankfurt, Vercel hosting, only necessary cookies). They are marked for review before bookings open. Terms only cover the marketplace role and accounts; booking, payment, refund and warranty terms come before bookings open.
  - Public catalogue data uses a cookie-less anon client (`src/lib/supabase/public.ts`) and `"use cache"`, so it can be shared between visitors. Site settings (contact email, launch city, featured radius and count) are in `src/lib/site.ts`.
  - Admin promotion: `info@repairnearme.dk` was given the admin role on 2026-12-04 after the owner approved it (audit log `role.granted`).

- 2026-12-04: Phase 1 step 6, location search on `/find-repair` (PR 6):
  - Search by address or postcode, or "Use my current location" (browser permission asked only when the button is pressed; position rounded to about 1 m, used for that search only, never stored). Radius choice (2, 5, 10, 25 km; list in `src/lib/site.ts`) and service filters (shop drop-off, pickup and delivery, home visit).
  - Results come from `search_partners_near` (approved partners only, public-safe fields), nearest first, with city, distance in local number format and service badges. Clear states for: no search yet, address not found in Denmark, address lookup down, search down, and no partners in the area.
  - Address lookup runs on the server through OpenStreetMap Nominatim (free, no key, Denmark only, cached for a day per text, failures cached for seconds). Provider URL and user agent are in `src/lib/site.ts`. The old Danish DAWA API closed on 1 October 2026, so it was not an option.
  - Category and brand links from the homepage are kept, and the page says honestly that partners cannot be filtered by repair type or brand yet (partner services come in Phase 2). Rating, price, next appointment and repair time are not shown because no such data exists yet.
  - All query parameters are validated in `src/lib/search/params.ts` (length limits, Denmark-only coordinates, allowed radii and filters, slugs only).
  - Privacy policy updated to explain the address lookup and location use.

- 2026-12-04: Phase 2 step 1, partner registration and admin approval (PR 7):
  - `/partner/apply`: signed-in users apply with company name, shop name, CVR, website, description, contact person, email, phone, shop address and the services they offer. Visitors are sent to log in first. A user with an application waiting for review sees that instead of the form.
  - The shop address is turned into a map position on the server (same Nominatim lookup as search). Partners never type coordinates, and customers only see the street after booking.
  - The application is saved by one database function, `submit_partner_application()` (migration `20261204090000_partner_applications.sql`, applied to the cloud). It runs with the user's own rights, so RLS and the `partners_guard` trigger still apply: the application is always "pending", the applicant becomes owner, one open application per user, CVR unique.
  - `/admin/partners` (admins only, linked from the admin area as "Partner shops"): applications by status with counts, all details, a link to check the CVR in the public CVR register, and Approve / Reject / Suspend / Reactivate with an optional reason. The database records who approved and writes the status change to the audit log. Approved partners appear in the public search.
  - The partner area links to the application and confirms when it has been sent. The "Become a partner" page now links to the form instead of an email.

- 2026-12-04: Phase 2 step 2, partner business settings (PR 8):
  - `/partner/settings?id=<partner>`, linked from each business in the partner area. Owners and managers edit; technicians see the settings read-only; anyone outside the team gets a 404 (and RLS hides the rows anyway).
  - Business profile: shop name, email, phone, website, description and the services offered (drop-off, pickup and delivery, home visit).
  - Shop address (looked up again on the server to update the map position) and the pickup and home-visit radius, saved as a service area centred on the shop. Radius choices are in `src/lib/site.ts` (`partnerServiceRadiiKm`).
  - Weekly opening hours, one row per weekday in the new table `partner_opening_hours` (migration `20261204120000_partner_opening_hours.sql`, applied to the cloud). Until a partner saves, the form shows a suggestion (weekdays 9 to 17) and says clearly that it is not saved.
  - Each section saves on its own and shows "Saved" or the fields to fix, with focus moved to the first problem.

- 2026-12-04: Phase 2 step 3, repairs, prices and brands:
  - `/partner/services?id=<partner>`, linked from each business in the partner area: partners tick the repair categories they offer, give an optional starting price per repair (Danish kroner incl. VAT, typed as 499, 499,50 or 1.299; empty means price on quote) and tick the brands they repair. Owners and managers edit, technicians read only. Pending partners can prepare this before approval.
  - New tables `partner_services` (price in øre, switched-off services keep their price) and `partner_brands`, and the public function `partner_offers()` that returns only approved partners' active repairs, brands and prices (migration `20261204150000_partner_services.sql`, applied to the cloud).
  - Search (`/find-repair`): new Repair and Brand choices. Results show only partners who listed that repair and brand, with a "showing only" note, a "from" price (for the chosen repair, or the lowest listed) and the brands each partner repairs. The homepage category and brand links now really filter.

- 2026-12-04: Phase 2 step 4, team members (spec 2.B "Employees"):
  - `/partner/team?id=<partner>`, linked from each business in the partner area. Owners invite a person by email as manager or technician, see and withdraw open invites, change any member's role (including making someone a co-owner) and remove or give back access. Managers and technicians see the team read-only.
  - No email is sent yet (no email provider). The page says so: the owner tells the person to sign up or log in with that email, and the invite then waits in their partner area with an "Accept and join" button.
  - Database (migration `20261204180000_partner_team.sql`): new table `partner_invites` (one open invite per email, never as owner, owners can only withdraw an invite, not change it), `accept_partner_invite()` (only for the signed-in user's own email; keeps an owner an owner; writes the audit log), `my_partner_invites()` and `partner_team()` (names and emails for team members only). Owners can no longer add users to their team directly: members join only by invite or through an admin. A guard keeps at least one active owner per partner and stops a member row being moved to another user or partner.

- 2026-12-04: Phase 2 step 5, public repair shop page (spec "Provider listings"):
  - `/repair-shop?id=<partner>`, linked from each shop name in search results and on the homepage. Shows the shop name, area (postcode and city; the street only if the shop chose to show its exact address), description, service options with the pickup/home-visit radius, each listed repair with its "from" price or "price on quote", brands, weekly opening hours, and a clear "online booking is not available yet" note. Non-approved or unknown shops give a 404.
  - Contact details (email, phone, website), CVR and company name are not public: customers book through the platform.
  - New public function `partner_public_profile()` (migration `20261204200000_partner_public_profile.sql`, applied to the cloud).
  - Prices with øre (e.g. 1.299,50 kr.) are no longer rounded on search cards and the shop page (`formatKr`).

- 2026-12-04: Admin "Confirm email" (owner request; Supabase's built-in emails were not arriving):
  - `/admin/users`, linked from the admin area as "Customers": lists accounts (unconfirmed first, or all), searchable by email or name, with sign-up and confirmation times. Each unconfirmed account has a "Confirm email" button. A note tells admins to confirm only when they know the account belongs to that person.
  - Database functions `admin_list_users()` and `admin_confirm_email()` (migration `20261204220000_admin_users.sql`, applied to the cloud). Both check that the caller is an admin; confirming writes `user.email_confirmed_by_admin` to the audit log, and confirming an already confirmed account changes nothing. No service-role key is used.

## Files changed
- Admin confirm email (2026-12-04): `supabase/migrations/20261204220000_admin_users.sql` (new), `supabase/tests/database/11_admin_users.test.sql` (new), `src/lib/admin/users-actions.ts` (new), `src/app/[locale]/admin/users/page.tsx` (new), `src/app/[locale]/admin/page.tsx`, `messages/da.json`, `messages/en.json`, `docs/PROJECT_STATUS.md`
- Phase 2 step 5 (2026-12-04): `supabase/migrations/20261204200000_partner_public_profile.sql` (new), `supabase/tests/database/10_partner_public_profile.test.sql` (new), `src/app/[locale]/repair-shop/page.tsx` (new), `src/lib/catalogue.ts`, `src/lib/partners/services.ts`, `src/app/[locale]/find-repair/page.tsx`, `src/app/[locale]/page.tsx`, `messages/da.json`, `messages/en.json`, `tests/unit/partner-services.test.mjs`, `docs/PROJECT_STATUS.md`
- Phase 2 step 4 (2026-12-04): `supabase/migrations/20261204180000_partner_team.sql` (new), `supabase/tests/database/09_partner_team.test.sql` (new), `src/lib/partners/team.ts` (new), `src/lib/partners/team-actions.ts` (new), `src/lib/partners/manage.ts`, `src/components/partners/TeamForms.tsx` (new), `src/app/[locale]/partner/team/page.tsx` (new), `src/app/[locale]/partner/page.tsx`, `src/app/[locale]/layout.tsx`, `messages/da.json`, `messages/en.json`, `tests/unit/partner-team.test.mjs` (new), `docs/PROJECT_STATUS.md`
- Phase 2 step 3 (2026-12-04): `supabase/migrations/20261204150000_partner_services.sql` (new), `supabase/tests/database/08_partner_services.test.sql` (new), `src/lib/partners/services.ts` (new), `src/lib/partners/services-actions.ts` (new), `src/lib/partners/manage.ts` (new, shared owner/manager check), `src/lib/partners/settings-actions.ts`, `src/components/partners/ServicesForm.tsx` (new), `src/app/[locale]/partner/services/page.tsx` (new), `src/app/[locale]/partner/page.tsx`, `src/app/[locale]/find-repair/page.tsx`, `src/lib/catalogue.ts`, `src/app/[locale]/layout.tsx`, `messages/da.json`, `messages/en.json`, `tests/unit/partner-services.test.mjs` (new), `docs/PROJECT_STATUS.md`- Phase 2 step 2 (2026-12-04): `supabase/migrations/20261204120000_partner_opening_hours.sql` (new), `supabase/tests/database/07_partner_settings.test.sql` (new), `src/lib/partners/settings.ts` (new), `src/lib/partners/settings-actions.ts` (new), `src/components/partners/SettingsForms.tsx` (new), `src/app/[locale]/partner/settings/page.tsx` (new), `src/app/[locale]/partner/page.tsx`, `src/app/[locale]/layout.tsx`, `src/lib/site.ts`, `messages/da.json`, `messages/en.json`, `tests/unit/partner-settings.test.mjs` (new), `docs/PROJECT_STATUS.md`- Phase 2 step 1 (2026-12-04): `supabase/migrations/20261204090000_partner_applications.sql` (new), `supabase/tests/database/06_partner_applications.test.sql` (new), `src/lib/partners/{validation,actions}.ts` (new), `src/components/partners/ApplicationForm.tsx` (new), `src/app/[locale]/partner/apply/page.tsx` (new), `src/app/[locale]/admin/partners/page.tsx` (new), `src/app/[locale]/partner/page.tsx`, `src/app/[locale]/admin/page.tsx`, `src/app/[locale]/become-partner/page.tsx`, `src/components/site/InfoPage.tsx`, `src/app/[locale]/layout.tsx`, `messages/da.json`, `messages/en.json`, `tests/unit/partner-application.test.mjs` (new), `README.md`, `docs/PROJECT_STATUS.md`
- Step 6 (2026-12-04): `src/app/[locale]/find-repair/page.tsx`, `src/components/search/LocateButton.tsx` (new), `src/lib/search/params.ts` (new), `src/lib/search/geocode.ts` (new), `src/lib/catalogue.ts`, `src/lib/site.ts`, `src/components/site/InfoPage.tsx`, `src/app/[locale]/layout.tsx`, `messages/da.json`, `messages/en.json`, `tests/unit/search-params.test.mjs` (new), `docs/PROJECT_STATUS.md`
- Step 5 (2026-12-04): `src/app/[locale]/layout.tsx`, `src/app/[locale]/page.tsx`, `src/app/[locale]/{find-repair,how-it-works,business,become-partner,track,privacy,cookies,terms}/page.tsx` (new), `src/components/site/{Icon,MainNav,nav,SiteFooter,ServiceOptions,HowItWorksSteps,InfoPage}.tsx|ts` (new), `src/lib/catalogue.ts` (new), `src/lib/site.ts` (new), `src/lib/supabase/public.ts` (new), `messages/da.json`, `messages/en.json`, `docs/PROJECT_STATUS.md`
- Step 4 (2026-12-03): `src/lib/auth/roles.ts` (new), `src/lib/auth/access.ts` (new), `src/lib/auth/page.ts`, `src/components/auth/AreaLinks.tsx` (new), `src/app/[locale]/partner/page.tsx` (new), `src/app/[locale]/admin/page.tsx` (new), `src/app/[locale]/account/page.tsx`, `src/app/[locale]/layout.tsx`, `messages/da.json`, `messages/en.json`, `tests/unit/roles.test.mjs` (new), `supabase/tests/database/05_role_access.test.sql` (new), `package.json` (`test` script), `README.md`, `docs/PROJECT_STATUS.md`
- Step 3 (2026-12-03): `src/proxy.ts`, `src/lib/supabase/env.ts` (new), `src/lib/supabase/proxy.ts` (new), `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/auth/{actions,config,page,redirects,user,validation}.ts` (new), `src/components/auth/{AuthForms,FormParts,AuthNav,LogoutButton}.tsx` (new), `src/app/[locale]/{login,signup,forgot-password,reset-password,account}/page.tsx` (new), `src/app/api/auth/confirm/route.ts` (new), `src/app/[locale]/layout.tsx`, `src/app/globals.css` (error/success colours), `messages/da.json`, `messages/en.json`, `supabase/config.toml`, `docs/PROJECT_STATUS.md`
- `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `.gitignore`, `.env.example`, `README.md`, `AGENTS.md` (generated by create-next-app/`next dev`)
- `src/proxy.ts`
- `src/i18n/routing.ts`, `src/i18n/request.ts`, `src/i18n/navigation.ts`
- `src/app/[locale]/layout.tsx`, `src/app/[locale]/page.tsx`, `src/app/globals.css`, `src/app/favicon.ico`
- `src/components/LanguageSwitcher.tsx`
- `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`
- `messages/da.json`, `messages/en.json`
- `docs/PROJECT_STATUS.md`
- Step 2 (2026-12-02): `supabase/config.toml`, `supabase/migrations/20261203090000_core_schema.sql`, `supabase/seed.sql`, `supabase/tests/database/01_profiles_roles.test.sql`, `02_partners.test.sql`, `03_addresses.test.sql`, `04_catalogue_search.test.sql`, `package.json` (db scripts), `README.md` (Database section), `docs/PROJECT_STATUS.md`

## Tests
- 2026-12-02 `npm run lint`: pass, 0 problems.
- 2026-12-02 `npm run typecheck`: pass, 0 errors.
- 2026-12-02 `npm run build`: pass. `/da` and `/en` are prerendered and the proxy is active.
- 2026-12-02 dev server smoke test (`npm run dev`, checked with HTTP requests):
  - `/` returns 307 and redirects to `/da` when no `Accept-Language` header is sent.
  - `/da` returns 200 with `<html lang="da">`, the Danish tagline and the Danish status text.
  - `/en` returns 200 with `<html lang="en">`, the English tagline and the English status text.
  - `/da/xx` returns 404.
  - The language switcher links to `/da` and `/en`, and `aria-current` is on the active language.
- Not tested yet: a manual keyboard and screen-reader pass in a real browser, and a Lighthouse run.
- 2026-12-02, after step 2: `npm run lint` pass, `npm run typecheck` pass, `npm run build` pass. The app is unaffected.
- **Step 2 database: NOT RUN.** The migration has never been applied, and the pgTAP tests (`npm run db:test`) have never been executed. The SQL has only been reviewed by hand, so expect fixes on the first run.

- 2026-12-03 pgTAP tests run against the cloud database. Each file ran inside one transaction that is always rolled back, so no test users or partners were left behind:
  - `01_profiles_roles.test.sql`: 24/24 pass.
  - `02_partners.test.sql`: 36/36 pass.
  - `04_catalogue_search.test.sql`: 15/15 pass.
  - `03_addresses.test.sql`: not run yet. Supabase asks the owner to approve SQL that contains `delete`, and the approval timed out. Re-run it.
- 2026-12-03 Supabase security advisor: only warning is that `public.search_partners_near` (SECURITY DEFINER) is callable by anon and signed-in users. This is intentional: it is the public partner search and returns only approved partners and public-safe fields.
- 2026-12-03 Vercel production deploy of `main` (commit 3c71c48): build READY. `https://repairnearme.vercel.app/` serves the Danish page, `/da` returns 200 with `lang="da"`, `/en` returns 200 with `lang="en"`.
- 2026-12-03 step 3: `npm run lint` pass, `npm run typecheck` pass, `npm run build` pass.
- 2026-12-03 step 3, local Playwright checks on `next start` (Supabase not reachable from the test machine, so only checks that stop before Supabase): `/da/account` without a session redirects to `/da/login?next=%2Fda%2Faccount`; invalid email, short password and mismatched passwords show the right message and mark the field invalid; email is kept after an error; keyboard Tab order is skip link > logo > Log in > languages > fields > button > links; no horizontal scroll at 320, 360 and 1280 px; `/api/auth/confirm` sends `https://evil.com`, `//evil.com`, `/\evil.com` and unknown locales to the login page, not off-site.
- 2026-12-03 step 3, Vercel preview (`repairnearme-git-claude-project-thread-2ps49o-hobby-ea33.vercel.app`): build READY, `/da/login` returns 200 with the real Supabase settings and the proxy running.
- 2026-12-03 step 3, live test by the owner on the Vercel preview, checked in Supabase auth logs and `auth.users`: sign-up created the user, profile (locale `da`) and `customer` role; the confirmation email was delivered to info@repairnearme.dk and the account was confirmed; log in with password succeeded; log out succeeded; a repeated sign-up with the same email sent no email and showed the neutral message (as designed).
- Supabase Auth URL settings set by the owner 2026-12-03: Site URL `https://repairnearme.dk`; redirect URLs `https://repairnearme.dk`, `https://repairnearme.dk/**`, `https://repairnearme.vercel.app/**`, `https://*-hobby-ea33.vercel.app/**`, `http://localhost:3000/**`.
- **Not tested end to end:** password reset (needs the owner's inbox), and the `/api/auth/confirm` landing after a link click (the first confirmation link was sent before the URL settings were fixed, so it pointed at localhost; the confirmation itself still succeeded at Supabase).

- 2026-12-03 step 4: `npm run lint` pass, `npm run typecheck` pass, `npm run build` pass, `npm test` 6/6 pass.
- 2026-12-03 step 4, `05_role_access.test.sql` on the cloud database (one transaction, rolled back): 14/14 pass. Covers own roles only, no self-promotion to admin, no joining a partner team, partner membership with name and status, inactive members excluded, admin sees admin role, visitors read nothing.
- 2026-12-03 step 4, Playwright on `next start` with a local stand-in for the Supabase API (the container cannot reach Supabase): visitors on `/da/admin`, `/en/partner`, `/da/account` go to log in with the right `next`; customer: account yes, partner shows "not a partner", admin 404; partner owner: partner area lists the business, role and "Waiting for approval", admin 404; admin: admin area shows; a user whose role lookups fail gets no extra access. Admin texts are absent from public pages and from the 404 page. No horizontal scroll at 320 px; Tab order on the account page reaches the area link and Log out. No console errors.

- 2026-12-04 step 5: `npm run lint` pass, `npm run typecheck` pass, `npm run build` pass, `npm test` 6/6.
- 2026-12-04 step 5, Playwright on `next start` with a local stand-in for Supabase: 10 pages in both languages return 200 at 320 px and 1280 px with one `h1`, a page title, no unlabeled inputs, no untranslated keys and no horizontal scroll; the active menu item has `aria-current`; the hero search goes to `/en/find-repair?q=...`; the mobile menu opens, navigates and closes, and works with JavaScript off; keyboard Tab order runs skip link > logo > menu > Log in > languages > search; featured partners show name, city, distance in Danish number format and service badges when the database returns partners, and the empty state when it returns none. No console errors.

- 2026-12-04 step 6: lint pass, typecheck pass, build pass, `npm test` 13/13 (7 new tests for search input validation and service filters).
- 2026-12-04 step 6, Playwright on `next start` with local stand-ins for Supabase and the address service: empty page prompt; postcode search lists partners nearest first; pickup filter keeps only matching partners (Danish plural "1 reparationspartner"); unknown text and a London result both give "not found in Denmark"; a failing address service shows "not available" (and no longer sticks in the cache); category and brand show the honest "cannot filter yet" note; coordinates outside Denmark are ignored; homepage search lands on results; "Use my current location" with permission searches with rounded coordinates and keeps radius and filters; denied permission shows a clear message. No horizontal scroll at 360 px, no console errors. Step 5 pages re-checked.

- 2026-12-04 Phase 2 step 1: lint pass, typecheck pass, build pass, `npm test` 20/20 (7 new tests for application validation and normalising).
- 2026-12-04 Phase 2 step 1, `06_partner_applications.test.sql` on the cloud database together with the migration (one transaction, rolled back): 17/17 pass. Covers: visitors cannot apply; application saved as pending with the applicant as owner and the location; second open application refused; applicant cannot approve themselves; other users cannot see it or reuse the CVR; invalid CVR and missing coordinates refused; pending partner not in public search; admin sees and approves it, approval records the admin and is audited; approved partner is public without the street; the user may apply again after approval. The migration was then applied.
- 2026-12-04 Phase 2 step 1, Playwright on `next start` with local stand-ins for Supabase and the address service: visitor sent to log in; "Become a partner" button goes to the form; owner with a pending application sees the waiting message; non-partner sees the apply link; empty send shows every field error and moves focus to the first field; unknown address shows "not found" and keeps the typed values; a taken CVR shows a clear message; a valid application lands on the partner area with a confirmation and the business as "Waiting for approval"; the data sent is normalised (CVR digits only, email lower case, https:// added); admin area links to Partner shops; the admin list shows counts and all details, and Approve updates the status and shows the result. No unlabeled inputs, no horizontal scroll at 320 px.

- 2026-12-04 Phase 2 step 2: lint pass, typecheck pass, build pass, `npm test` 25/25 (5 new tests for profile, address, radius and opening hours validation).
- 2026-12-04 Phase 2 step 2, `07_partner_settings.test.sql` on the cloud database with the new table (one transaction, rolled back): 19/19 pass. Covers: owner edits profile (partner stays approved) but not the CVR; owner moves the shop with an EWKT point and sets a service area; seven days of hours saved and updated in place; closing before opening and unknown weekdays refused; technician reads but cannot change profile, hours or service area; other users read and change nothing; visitors have no access. The migration was then applied.
- 2026-12-04 Phase 2 step 2, Playwright on `next start` with local stand-ins for Supabase and the address service: visitor sent to log in and back; non-member gets 404; partner area links to the settings; bad email shows the error and focuses the field; profile, address with 10 km radius and opening hours save and are shown again after reload; unknown address shows "not found"; reversed hours show a clear error on that day; the "not saved yet" note disappears after saving; technician (Danish, 320 px) sees a read-only page with no Save buttons; no unlabeled inputs, no horizontal scroll, no console errors.

- 2026-12-04 Phase 2 step 3: lint pass, typecheck pass, build pass, `npm test` 30/30 (5 new tests for price parsing, services form, brands and search matching).
- 2026-12-04 Phase 2 step 3, `08_partner_services.test.sql` on the cloud database with the new tables (one transaction, rolled back): 12/12 pass. Covers: owner adds services with and without price and chooses brands; a pending partner can prepare services; negative price refused; switching a service off; technician reads but cannot change prices or brands; other users read and add nothing; visitors cannot read the tables but `partner_offers()` gives them the active repairs, brands and prices of approved partners only. The migration was then applied.
- 2026-12-04 Phase 2 step 3, Playwright on `next start` with local stand-ins: partner area links to Repairs and prices; saving with nothing ticked asks for one repair; a bad price ("4,999") is flagged and focused, other choices kept; "1.299,50" saves as 129950 øre; unticking a brand removes it; everything shows again after reload; technician (Danish, 320 px) sees it read-only; search lists "Fra 499 kr." and brands, brand Samsung and repair Battery filter correctly with the note, an unlisted repair shows no partners; no horizontal scroll at 360 px, no unlabeled inputs, no console errors.

- 2026-12-04 Phase 2 step 4: lint pass, typecheck pass, build pass, `npm test` 33/33 (3 new tests for the invite form, roles and the last-owner rule).
- 2026-12-04 Phase 2 step 4, `09_partner_team.test.sql` on the cloud database with the new table and functions (one transaction, rolled back): 22/22 pass, run without the line that removes the owners' direct-insert rule (that one case is covered once the migration is applied). Covers: owner invites; one open invite per email; nobody invited as owner; an invite can only be withdrawn; other users cannot see, read or accept it, or see the team; the invited person sees and accepts it once and appears in the team with name and email; a technician cannot promote themselves; owner changes roles; the last owner cannot be demoted or deactivated; a member row cannot be given to another user; owner deactivates a member and withdraws an invite; a deactivated member loses access.
- 2026-12-04 Phase 2 step 4, Playwright on `next start` with local stand-ins: partner area links to Team; empty and bad emails show errors with focus; "F@Test.Local" is saved as f@test.local and listed as an open invite; a second invite to the same email and an invite to an existing member are refused with clear messages; withdrawing an invite removes it; the only owner has no "Remove access" button and demoting them shows the last-owner message with the role reset; removing a technician's access shows "no access"; the invited user (Danish, 320 px) sees the invite, accepts it and then sees the business with its links; on the team page they are read-only; non-members get 404; no horizontal scroll at 320 px, no unlabeled inputs, no console errors.

- 2026-12-04 Phase 2 step 5: lint pass, typecheck pass, build pass, `npm test` 34/34 (new test: prices are never rounded).
- 2026-12-04 Phase 2 step 5, `10_partner_public_profile.test.sql` on the cloud database (one transaction, rolled back): 6/6 pass. Covers: a visitor sees an approved shop with its street only when shown and only the active radius; hours in weekday order; hidden street stays hidden and missing hours/areas give empty values; pending and unknown shops have no profile; no contact or company details in the result. The migration was then applied.
- 2026-12-04 Phase 2 step 5, Playwright on `next start` with local stand-ins: shop names in search link to the shop page; the page (Danish, 320 px) shows area, "address shared when you book", description, services and radius, "Fra 1.299,50 kr." and "Pris efter aftale", brands, hours with closed and not-given days, and the booking-not-yet note; a shop with nothing listed shows clear empty notes; unknown and malformed ids give 404; search filters still work; no horizontal scroll, no console errors.

- 2026-12-04 Admin confirm email: lint, typecheck, build pass; `npm test` 34/34. `11_admin_users.test.sql` on the cloud database (one transaction, rolled back): 12/12 pass (customers and visitors refused; admin lists unconfirmed accounts, search ignores case and treats % and _ as text; admin confirms, account is confirmed, audit log has the admin; confirming again changes nothing and logs nothing; unknown account reported). Migration then applied. Playwright with local stand-ins: admin area links to the page; unconfirmed account shown and confirmed with one click; search finds it as confirmed; partner owner and customer get 404; 320 px no horizontal scroll, no unlabeled inputs, no console errors.

## Outstanding problems
- Shop page: no logo yet (needs file storage rules), no ratings or reviews (come with bookings), no map (needs a map provider key), no "open now" or next available time (come with booking slots).
- Team invites: no email is sent yet (needs the email provider); the owner tells the person to log in with the invited email. Invites do not expire yet.
- Search filters by repair and brand use what partners listed. Partners who have not listed any repairs or brands yet only appear when no repair or brand is chosen. Device models (spec 11) are not used yet: models are added by admins once verified, and there is no admin catalogue screen yet.
- Partner settings: changing the shop name or description takes effect at once, without a new admin review. Opening hours, service area and services are not shown to customers yet; they come with the partner profile page and booking. Logo upload comes later (needs file storage rules).
- Partner applications: no email is sent to the applicant or to admins yet (needs the email provider). Admins check `/admin/partners`. The CVR number is checked for format and uniqueness, and admins check it by hand in the CVR register (an automatic CVR lookup needs a CVR API account).
- Spec registration items not in the application form yet: logo, service categories, brands, device models, repair services and prices, working hours, service radius and payment onboarding. They come with the partner dashboard steps (services, prices and hours) and with Stripe Connect (payment onboarding), where an approved partner fills them in.
- No map yet on the search page (spec 3 asks for Google Maps or Mapbox, a movable pin and a map view). Needs a Mapbox or Google Maps account and key. The list works without it.
- Address lookup uses the free OpenStreetMap Nominatim service, which allows only light use (about 1 request per second, no autocomplete). Before real launch traffic, switch to a paid geocoder (Mapbox or Google, same account as the map) by changing `src/lib/site.ts` and `src/lib/search/geocode.ts`.
- Legal texts (privacy, cookies, terms) need review by a Danish lawyer before launch, plus the company's legal name, CVR and address as data controller. Booking, payment, cancellation, refund and warranty terms are still to be written (spec 14).
- Non-admins get the 404 page, but the HTTP status is 200 and the tab title says "Admin" (the page streams). The admin content itself is never sent.
- Password reset and the email-link landing page are not tested end to end yet (see Tests). Test them the next time someone uses "Forgot password".
- Supabase's built-in email only sends to the Supabase team's own addresses, a few per hour. Real customers need a custom SMTP email provider (not chosen yet). Optional later: switch the email templates to `{{ .SiteURL }}/api/auth/confirm?token_hash={{ .TokenHash }}&type=...` so links work when opened on another device.
- Set Supabase "Minimum password length" to 8 to match the app.
- Not built yet (spec 2.A.1): phone sign-up (needs SMS provider) and social login (Google/Apple apps needed). Terms/privacy consent on sign-up waits for the legal pages (spec 14).
- Vercel functions run in `iad1` (US East) while Supabase is in Frankfurt. Consider setting the Vercel function region to `fra1` for speed and data locality.
- **Superseded 2026-12-03** (schema now applied and tested in the cloud; local Docker/CLI is optional). Old local steps kept for reference:
  1. Start Docker Desktop so the engine is running. Docker 29.10.1 is installed, but `docker info` could not reach the engine.
  2. Install the Supabase CLI with `npm install -D supabase`. Claude Code's permission check blocked this install from the remote session, so the owner must run it or allow it.
  3. Run `npm run db:start`, `npm run db:reset` and `npm run db:test`, then fix any failures.
  4. Run `npm run db:types` and wire the generated `Database` type into `src/lib/supabase/client.ts` and `server.ts`.
- `supabase/config.toml` is hand-written. Compare it with the output of `supabase init` once the CLI is installed.
- A partner's creator can still read the partner row after being removed from its team (needed so `insert ... returning` works). Revisit when the partner invite flow is built in Phase 2.
- The Supabase helpers are configured on Vercel but no page uses them yet, so the app-to-database connection is not exercised until authentication (step 3).
- Database types (`src/lib/supabase/database.types.ts`) are not generated yet. They can now be generated from the cloud project.
- `03_addresses.test.sql` still needs a run against the cloud database (see Tests).
- External accounts are still needed: Stripe Connect, Google Maps or Mapbox, and email and SMS providers. Supabase and Vercel are set up (2026-12-03).
- Git remote: GitHub `smartsolution2200-prog/repairnearme` (private). Vercel deploys `main` automatically on every push.
- The leftover file `REPAIRNEARME_MASTER_SPEC.md.txt` (29 KB) is still in the repo root, left untouched and not committed, for the owner to decide. `docs/REPAIRNEARME_MASTER_SPEC.md` is the source of truth.
- The local git identity is set for this repo only: user.name `srar`, user.email `srar@users.noreply.local` (a placeholder). Change it with `git config user.email you@example.com` before pushing anywhere.
- `npm install` prints peer-dependency warnings, because `eslint-config-next` 16.5 plugins declare eslint `^9` while the scaffold installs eslint 10. Lint runs fine.
- npm did not run the install scripts of `@parcel/watcher` and `@swc/core` (pulled in by next-intl), because they are not in allowScripts. Nothing currently needs them. Review them if next-intl message extraction is used later.
- Browser-language detection is on, so a browser that prefers English is sent from `/` to `/en`. Danish is the fallback. Set `localeDetection: false` in `src/i18n/routing.ts` if `/` should always go to Danish.
- The homepage is a placeholder. The full homepage sections and main navigation from spec section 10 come later in Phase 1 (customer website).

## Next recommended task
Phase 2 step 6: job allocation, built together with Phase 3 step 1 (booking system): customers send a repair request to a shop from its page, the shop accepts or declines, and the customer sees the status. Payment stays "not available yet" until Stripe Connect is set up. First, apply the step 4 database change when the owner is at the PC. The map view waits for a map provider key. Still open: run `03_addresses.test.sql` in the cloud and generate the database types.

_Previous (done):_ Phase 2 step 5, public repair shop page.
