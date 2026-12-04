-- =============================================================================
-- Live updates (spec section 19 Phase 3 "Real-time updates"; section 15 "Update
-- the customer tracker / partner dashboard / admin dashboard").
--
-- Adds the booking and support tables to Supabase Realtime. Supabase checks
-- each table's Row Level Security for every subscriber, so a change reaches
-- only people who can already read the row. The app uses the events only as a
-- signal to reload the page from the server.
-- =============================================================================

alter publication supabase_realtime add table
  public.repair_jobs,
  public.repair_job_messages,
  public.repair_job_quotes,
  public.support_tickets,
  public.support_ticket_messages;
