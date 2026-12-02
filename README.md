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

## Project structure

```
messages/            Translations (da.json, en.json). No user-visible text is hardcoded in components.
src/app/[locale]/    Locale-aware pages and the root layout (sets <html lang>)
src/components/      Shared UI components
src/i18n/            next-intl routing, request config and navigation helpers
src/lib/supabase/    Supabase clients: client.ts (browser), server.ts (server-only)
src/proxy.ts         Locale detection and redirects (Next.js 16 "proxy", formerly middleware)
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
