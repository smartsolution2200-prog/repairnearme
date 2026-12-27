# Self-hosting RepairNearMe

Runs the whole site on one computer that you own: the database, logins, file storage and realtime updates
(self-hosted Supabase), plus the website, all in Docker. The public reaches it through a Cloudflare tunnel,
so no router ports need to be opened.

## Layout on the server

```
C:\RepairNearMe\            (or any folder; RNM_HOME)
  repo\                      this repository
  supabase\                  official Supabase docker files + .env with this server's secrets
  data\                      exported data (*.sql) to import once
  backups\                   nightly backups (14 days)
```

## Install (Windows 10/11 with Docker Desktop and Git for Windows, or Linux with Docker)

1. Turn on CPU virtualization in the BIOS (Intel VT-x / AMD-V) and install Docker Desktop (WSL 2 backend).
2. In Git Bash: `C:/RepairNearMe/repo/selfhost/scripts/install.sh --data C:/RepairNearMe/data`
3. In PowerShell as Administrator: `powershell -ExecutionPolicy Bypass -File C:\RepairNearMe\repo\selfhost\windows\setup-windows.ps1`

`install.sh` is safe to run again. It skips finished steps, and it never imports data into a database
that already has users.

## Going public

1. Add `repairnearme.dk` to a free Cloudflare account and switch the domain's nameservers at Simply.com to
   Cloudflare. Check first that the MX (email) records were copied, so `info@repairnearme.dk` keeps working.
2. Cloudflare > Zero Trust > Networks > Tunnels: create a tunnel and add these public hostnames:
   - `repairnearme.dk` and `www.repairnearme.dk` -> `http://repairnearme-web:3000`
   - `api.repairnearme.dk` -> `http://supabase-envoy:8000`
3. Put the tunnel token in `selfhost/.env` (`CLOUDFLARE_TUNNEL_TOKEN=`) and run `install.sh` again.

## Settings

- `selfhost/.env`: website settings (public URLs, SMS). Template: `selfhost/.env.example`.
- `supabase/.env`: database and login secrets, created on the first install. Login emails need SMTP settings
  there (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL`), for example the Simply.com
  mailbox `info@repairnearme.dk` (`smtp.simply.com`, port 587). Restart with `scripts/start.sh` after changes.
- Neither file is committed to git.

## Everyday commands (Git Bash)

| Command | What it does |
| --- | --- |
| `selfhost/scripts/start.sh` | Start everything |
| `selfhost/scripts/update.sh` | Backup, pull new code, apply new migrations, rebuild the site |
| `selfhost/scripts/backup.sh` | Backup now (database dump + uploaded pictures); second copy on another disk if `BACKUP_COPY_DIR` is set in `selfhost/.env` |
| `selfhost/scripts/apply-migrations.sh` | Apply new files from `supabase/migrations` |

Restore one table from a backup, for example the prices:
`docker exec -i supabase-db pg_restore -U supabase_admin -d postgres --data-only -n public -t partner_model_prices --disable-triggers < backups/db_<date>.dump`

## What is left out

The connection pooler and edge functions are not started (the site uses neither). Start them with
`docker compose --profile pooler --profile edge-functions up -d` in the `supabase` folder if ever needed.
