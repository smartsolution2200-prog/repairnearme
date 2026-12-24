-- Repair tracker: admin-set "late" limits for open repairs.
-- job_reply_hours: hours a shop has to answer a new booking.
-- job_step_hours: hours any later open step may take before it is shown as late.
-- Unset keys mean no late warnings (nothing is hardcoded).

alter table public.site_settings drop constraint if exists site_settings_key_check;
alter table public.site_settings add constraint site_settings_key_check check (key in (
  'support_email', 'support_phone', 'bookings_paused',
  'announcement_da', 'announcement_en',
  'hero_title_da', 'hero_title_en', 'hero_subtitle_da', 'hero_subtitle_en',
  'job_reply_hours', 'job_step_hours'));

alter table public.site_settings add constraint site_settings_hours_check check (
  key not in ('job_reply_hours', 'job_step_hours')
  or case when value ~ '^[0-9]{1,4}$' then value::int between 1 and 2000 else false end);
