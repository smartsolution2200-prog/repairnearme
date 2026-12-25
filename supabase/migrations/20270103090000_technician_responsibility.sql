-- Owner decision 2026-12-25: a private technician is responsible towards the
-- customer for their own repair work. Changes section 2 of the technician
-- agreement while it is still a draft (signed versions are never changed).

update public.contract_versions
set body_da = replace(body_da,
$o$- Kundens aftale er med det firma, som kunden fik vist ved bookingen, ikke med teknikeren personligt.
- RepairNearMe står for kundens reklamationer på teknikerens arbejde.
- Teknikeren retter egne fejl uden ekstra betaling og hjælper med at løse en reklamation, også efter at aftalen er slut.
- Har teknikeren handlet groft uforsvarligt eller med vilje gjort skade, kan RepairNearMe kræve tabet dækket.$o$,
$n$- Teknikeren er ansvarlig over for kunden for sit eget reparationsarbejde.
- Teknikeren behandler kundens reklamationer over sit arbejde, og RepairNearMe hjælper med kontakten.
- Teknikeren retter egne fejl uden ekstra betaling, også efter at aftalen er slut.
- Får RepairNearMe eller værkstedet et krav fra kunden, som skyldes teknikerens arbejde, dækker teknikeren kravet.$n$),
    body_en = replace(body_en,
$o$- The customer's agreement is with the company shown to the customer at booking, not with the technician personally.
- RepairNearMe handles the customer's complaints about the technician's work.
- The technician puts their own faults right without extra pay and helps solve a complaint, also after this agreement has ended.
- If the technician acted with gross negligence or did harm on purpose, RepairNearMe can claim the loss.$o$,
$n$- The technician is responsible towards the customer for their own repair work.
- The technician handles the customer's complaints about their work, and RepairNearMe helps with the contact.
- The technician puts their own faults right without extra pay, also after this agreement has ended.
- If RepairNearMe or the shop receives a claim from the customer that is caused by the technician's work, the technician covers the claim.$n$)
where kind = 'technician' and status = 'draft';

-- The customer must know who that technician is: the name of the approved
-- private technician on a job, for the people who may see the job.
create function public.job_private_technician(p_job_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.full_name
    from public.repair_jobs j
    join public.technician_applications a on a.user_id = j.technician_id and a.partner_id = j.partner_id and a.status = 'approved'
   where j.id = p_job_id
     and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin()));
$$;
revoke execute on function public.job_private_technician(uuid) from public, anon;
grant execute on function public.job_private_technician(uuid) to authenticated;
