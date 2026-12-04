-- =============================================================================
-- Hardening: the app never needs TRUNCATE, TRIGGER or REFERENCES on public
-- tables as a visitor or signed-in user. Supabase grants them by default.
-- TRUNCATE in particular ignores Row Level Security, so take these rights away
-- from anon and authenticated on all current tables and on future tables.
-- Normal reads and writes (still limited by RLS) are not changed.
-- =============================================================================

revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, trigger, references on tables from anon, authenticated;
