# RepairNearMe

A location-based marketplace that connects customers with electronics repair partners. Launching first in Copenhagen, Denmark.

- Requirements: [`docs/REPAIRNEARME_MASTER_SPEC.md`](docs/REPAIRNEARME_MASTER_SPEC.md) (source of truth)
- Progress: [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)
- Rules for Claude Code: [`CLAUDE.md`](CLAUDE.md)

## Stack

- **Next.js 16** (App Router, Turbopack, Cache Components) with **React 19** and **TypeScript**
- **Tailwind CSS 4**, with brand tokens in `src/app/globals.css`
- **next-intl** for Danish (`da`, default) and English (`en`), with locale-prefixed URLs (`/da`, `/en`)
- **Supabase** (`@supabase/supabase-js`, `@supabase/ssr`) for database, auth, realtime and storage
- **ESLint** with the Next.js config

## Setup

1. Install **Node.js 20.9 or newer** (LTS recommended) and npm.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create your local environment file and fill in the values:
   ```bash
   cp .env.example .env.local
   ```
   On Windows PowerShell, use `Copy-Item .env.example .env.local`.
   The homepage runs without Supabase values. Any code that creates a Supabase client throws a clear error until they are set.
4. Start the dev server:
   ```bash
   npm run dev
   ```
   Open http://localhost:3000. It redirects to `/da`, or to `/en` when the browser prefers English.

## Scripts

| Script              | What it does                                          |
| ------------------- | ----------------------------------------------------- |
| `npm run dev`       | Start the development server                          |
| `npm run build`     | Production build                                      |
| `npm run start`     | Serve the production build                            |
| `npm run lint`      | Run ESLint                                            |
| `npm run typecheck` | Generate Next.js route types, then run `tsc --noEmit` |
| `npm test`          | Unit tests (Node's built-in test runner, Node 22.18+) |

## Database (Supabase)

The schema lives in `supabase/migrations`, and database tests (pgTAP) live in `supabase/tests/database`. `supabase/seed.sql` holds only the real catalogue from spec section 11 (device types, brands, repair categories). It contains no demo partners or users.

### Local database setup (one time)

1. Install **Docker Desktop** and start it: `winget install Docker.DockerDesktop` (needs admin rights and a restart).
2. Install the Supabase CLI as a dev dependency: `npm install -D supabase`.

### Database scripts

| Script             | What it does                                                         |
| ------------------ | -------------------------------------------------------------------- |
| `npm run db:start` | Start local Supabase in Docker (prints the local URL and keys)       |
| `npm run db:reset` | Recreate the local database from migrations and `seed.sql`           |
| `npm run db:test`  | Run the pgTAP access-rule tests                                      |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` from the local schema |
| `npm run db:stop`  | Stop local Supabase                                                  |

After `db:start`, put the printed API URL and anon key into `.env.local`.

### Access model

- Row Level Security is on for every table.
- Customers see only their own profile, roles and addresses.
- Partner staff see only their own partner. Owners and managers edit business details, locations and service areas. Only owners manage employees.
- Anyone signed in can submit a partner application. It always starts as `pending`, and only an admin can approve, reject or suspend it, or change the CVR.
- The public never reads partner tables directly. `search_partners_near(lat, lng, radius_km)` returns approved partners only, and hides the street (and rounds the location to about 1 km) unless the partner allows the exact address.
- Only admins grant platform roles (`customer`, `driver`, `admin`) and edit the catalogue.
- `audit_logs` is append-only. Admins can read it.

### Site areas (role permissions)

The server decides who may open each area (`src/lib/auth/access.ts`, rules in `src/lib/auth/roles.ts`). It reads the user's roles with their own session, so RLS applies.

| Area       | Path          | Who                                         | Others                          |
| ---------- | ------------- | ------------------------------------------- | ------------------------------- |
| Customer   | `/[locale]/account` | Every signed-in user                  | Visitors go to log in           |
| Partner    | `/[locale]/partner` | Active members of a partner team      | Signed-in users see "not a partner"; visitors go to log in |
| Admin      | `/[locale]/admin`   | Users with the `admin` platform role  | Signed-in users get a 404; visitors go to log in |

Partner applications: any signed-in user can apply at `/[locale]/partner/apply`. The application is saved as pending by `submit_partner_application()`, and admins approve, reject or suspend it at `/[locale]/admin/partners`. Only approved partners appear in the public search.

If a role lookup fails, the user gets no extra access (fail closed). Only the texts that client components need are sent to the browser, so admin texts never reach other users.

### Creating the first admin

Grant the first admin once with SQL (Supabase Studio SQL editor, or `psql` against the database), never through the app:

```sql
insert into public.user_roles (user_id, role_code)
select id, 'admin' from auth.users where email = 'owner@example.com';
```

## Project structure

```
messages/            Translations (da.json, en.json). No user-visible text is hardcoded in components.
src/app/[locale]/    Locale-aware pages and the root layout (sets <html lang>)
src/components/      Shared UI components
src/i18n/            next-intl routing, request config and navigation helpers
src/lib/supabase/    Supabase clients: client.ts (browser), server.ts (server-only)
src/proxy.ts         Locale detection and redirects (Next.js 16 "proxy", formerly middleware)
supabase/            Supabase config, migrations, seed and pgTAP tests
```

## Security notes

- Secrets go in `.env.local`, which git ignores. Only `NEXT_PUBLIC_*` variables reach the browser.
- `SUPABASE_SERVICE_ROLE_KEY` bypasses Row Level Security. Use it only in files that start with `import "server-only"`, and never in client code.
- Authorization is enforced on the backend (Row Level Security and server checks), never by hiding data in the UI.

## Not yet connected

None of these external integrations are connected yet. The app must show a clear "not available yet" state instead of faking them.

- **Supabase project**: not created yet, so there is no database schema, auth or storage
- **Stripe Connect** (payments, commission, payouts): needs an account and keys
- **Maps** (Google Maps or Mapbox): provider not chosen, no key
- **Email provider**: not chosen, no key
- **SMS provider**: not chosen, no key
- **Web push**: not configured
- **Hosting** (for example Vercel): not set up
