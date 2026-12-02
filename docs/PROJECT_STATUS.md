# RepairNearMe: Project Status

_Last updated: 2026-12-02_

## Current phase
Phase 1 (spec section 19) is in progress. Step 1 (project setup) is done. Step 2 (database schema) is **written but NOT tested yet**: the Supabase CLI is not installed and the Docker engine is not running, so the migration has never been applied and the database tests have never run.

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

## Files changed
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

## Outstanding problems
- **Step 2 is untested.** To finish it:
  1. Start Docker Desktop so the engine is running. Docker 29.10.1 is installed, but `docker info` could not reach the engine.
  2. Install the Supabase CLI with `npm install -D supabase`. Claude Code's permission check blocked this install from the remote session, so the owner must run it or allow it.
  3. Run `npm run db:start`, `npm run db:reset` and `npm run db:test`, then fix any failures.
  4. Run `npm run db:types` and wire the generated `Database` type into `src/lib/supabase/client.ts` and `server.ts`.
- `supabase/config.toml` is hand-written. Compare it with the output of `supabase init` once the CLI is installed.
- A partner's creator can still read the partner row after being removed from its team (needed so `insert ... returning` works). Revisit when the partner invite flow is built in Phase 2.
- Nothing yet stops a partner owner from demoting or removing the last owner. Add a guard with the employee management UI in Phase 2.
- The Supabase project is not created yet, so there are no URL or keys. The Supabase helpers exist but are not used and have not been tested against a real project.
- External accounts are still needed: Supabase, Stripe Connect, Google Maps or Mapbox, and email and SMS providers. Hosting (for example Vercel) is not set up.
- No git remote yet. The repo is local only.
- The leftover file `REPAIRNEARME_MASTER_SPEC.md.txt` (29 KB) is still in the repo root, left untouched and not committed, for the owner to decide. `docs/REPAIRNEARME_MASTER_SPEC.md` is the source of truth.
- The local git identity is set for this repo only: user.name `srar`, user.email `srar@users.noreply.local` (a placeholder). Change it with `git config user.email you@example.com` before pushing anywhere.
- `npm install` prints peer-dependency warnings, because `eslint-config-next` 16.5 plugins declare eslint `^9` while the scaffold installs eslint 10. Lint runs fine.
- npm did not run the install scripts of `@parcel/watcher` and `@swc/core` (pulled in by next-intl), because they are not in allowScripts. Nothing currently needs them. Review them if next-intl message extraction is used later.
- Browser-language detection is on, so a browser that prefers English is sent from `/` to `/en`. Danish is the fallback. Set `localeDetection: false` in `src/i18n/routing.ts` if `/` should always go to Danish.
- The homepage is a placeholder. The full homepage sections and main navigation from spec section 10 come later in Phase 1 (customer website).

## Next recommended task
Finish Phase 1 step 2. Once Docker is running and the Supabase CLI is installed: apply the migration, run the pgTAP tests, fix failures, generate and wire the database types, and commit. Then Phase 1 step 3: authentication (sign up, log in, password reset, session refresh in the proxy).
