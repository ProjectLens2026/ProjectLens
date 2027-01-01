-- CPMreview enrollment directory and in-app plan requests.
-- Run as migration owner AFTER 20270101_starter.sql. Safe to rerun.
-- Interest is self-reported. This migration never issues access, invites,
-- subscriptions or roles. No trigger runs on Auth signups.
begin;
select pg_advisory_xact_lock(hashtextextended('cpmreview/20270102/enrollment',0));

do $$
begin
  if not exists (select 1 from cpmr_starter_private.installation where release='20270101') then
    raise exception 'Apply the CPMreview starter migration before enrollment.';
  end if;
end $$;

create table if not exists cpmr_starter_private.plan_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('pro','company')),
  company text check (length(company) between 1 and 160),
  requested_at timestamptz not null default now()
);
alter table cpmr_starter_private.plan_requests enable row level security;
revoke all on cpmr_starter_private.plan_requests from public, anon, authenticated;

-- Keep only display fields here. Identity and verification always come from Auth.
-- Legacy EntryForm used this exact metadata combination after Starter went live.
-- A saved Starter project is also independent evidence of Starter enrollment.
-- No project content, invitation, receipt or access detail is selected.
create or replace view cpmr_starter_private.enrollment as
select u.id as user_id, u.email::text as email, u.created_at,
  u.email_confirmed_at is not null as verified,
  coalesce(left(btrim(regexp_replace(u.raw_user_meta_data->>'name','[[:cntrl:]]+',' ','g')),120),'') as name,
  coalesce(r.company,nullif(left(btrim(regexp_replace(u.raw_user_meta_data->>'company','[[:cntrl:]]+',' ','g')),160),'')) as company,
  coalesce(r.plan, case when u.raw_user_meta_data->>'cpmreview_signup'='public'
      and u.raw_user_meta_data->>'cpmreview_plan' in ('pro','company')
    then u.raw_user_meta_data->>'cpmreview_plan' else 'free' end) as plan,
  coalesce(r.requested_at, case when u.raw_user_meta_data->>'cpmreview_signup'='public'
      and u.raw_user_meta_data->>'cpmreview_plan' in ('pro','company')
    then u.created_at end) as requested_at,
  (r.user_id is not null or u.raw_user_meta_data->>'cpmreview_signup'='public'
    or exists (select 1 from public.starter_projects p where p.user_id=u.id)
    or (u.created_at >= (select installed_at from cpmr_starter_private.installation where release='20270101')
      and u.raw_user_meta_data->>'account_type'='personal'
      and u.raw_user_meta_data->>'role'='Project Manager'
      and u.raw_user_meta_data->>'company'=''
      and nullif(btrim(u.raw_user_meta_data->>'name'),'') is not null)) as listed
from auth.users u left join cpmr_starter_private.plan_requests r on r.user_id=u.id
where u.deleted_at is null and nullif(btrim(u.email),'') is not null;
revoke all on cpmr_starter_private.enrollment from public, anon, authenticated;

-- Only a confirmed, active operator grant from Starter permits directory reads.
-- Organization admins, owners and arbitrary JWT metadata do not qualify.
create or replace function public.cpmreview_can_view_enrollments()
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from cpmr_starter_private.grants g join auth.users u on u.id=g.user_id
    where g.user_id=auth.uid() and g.source='operator' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  );
$$;
revoke all on function public.cpmreview_can_view_enrollments() from public, anon, authenticated;
grant execute on function public.cpmreview_can_view_enrollments() to authenticated;

create or replace function public.cpmreview_list_enrollments(
  p_search text default '', p_offset integer default 0, p_limit integer default 25, p_plan text default 'all'
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  q text := lower(btrim(coalesce(p_search,'')));
  wanted text := coalesce(nullif(lower(btrim(p_plan)),''),'all');
  result jsonb;
begin
  if public.cpmreview_can_view_enrollments() is not true then
    raise exception 'Platform operator access required.' using errcode='42501';
  end if;
  if wanted not in ('all','free','pro','company') or length(q)>320 then
    raise exception 'Invalid enrollment search or plan filter.' using errcode='22023';
  end if;
  with matching as (
    select e.user_id,e.name,e.email,e.company,e.plan,e.verified,e.created_at,e.requested_at
    from cpmr_starter_private.enrollment e
    where e.listed and (wanted='all' or e.plan=wanted)
      and (q='' or strpos(lower(e.name),q)>0 or strpos(lower(e.email),q)>0 or strpos(lower(e.company),q)>0)
  ), page as (
    select m.* from matching m
    order by m.created_at desc nulls last, m.user_id
    limit least(100,greatest(1,coalesce(p_limit,25))) offset greatest(0,coalesce(p_offset,0))
  ), entries as (
    select p.*, exists (select 1 from public.organization_members om where om.user_id=p.user_id) as member
    from page p
  )
  select jsonb_build_object('total',(select count(*) from matching),
    'rows',coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc nulls last,e.user_id),'[]'::jsonb))
  into result from entries e;
  return result;
end $$;
revoke all on function public.cpmreview_list_enrollments(text,integer,integer,text) from public, anon, authenticated;
grant execute on function public.cpmreview_list_enrollments(text,integer,integer,text) to authenticated;

-- These two functions operate exclusively on the verified caller. Plan is
-- requested interest only. It never represents the caller's entitlement.
create or replace function public.cpmreview_my_plan()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  select jsonb_build_object('plan',e.plan,'company',e.company,'requested_at',e.requested_at)
  into result from cpmr_starter_private.enrollment e join auth.users u on u.id=e.user_id
  where e.user_id=auth.uid() and e.verified and (u.banned_until is null or u.banned_until<=now());
  if not found then
    raise exception 'Sign in with a confirmed email.' using errcode='42501';
  end if;
  return result;
end $$;
revoke all on function public.cpmreview_my_plan() from public, anon, authenticated;
grant execute on function public.cpmreview_my_plan() to authenticated;

create or replace function public.cpmreview_request_plan(p_plan text,p_company text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  caller uuid := auth.uid();
  requested text := lower(btrim(p_plan));
  business text := nullif(btrim(regexp_replace(p_company,'[[:cntrl:]]+',' ','g')),'');
  saved cpmr_starter_private.plan_requests%rowtype;
  current_plan jsonb;
begin
  current_plan := public.cpmreview_my_plan();
  if requested is null or requested not in ('pro','company') or length(business)>160 then
    raise exception 'Choose Pro or Company and keep the company name within 160 characters.' using errcode='22023';
  end if;
  insert into cpmr_starter_private.plan_requests as prior(user_id,plan,company)
    values(caller,requested,coalesce(business,current_plan->>'company'))
  on conflict(user_id) do update set
    plan=excluded.plan,company=excluded.company,
    requested_at=case when prior.plan=excluded.plan and prior.company is not distinct from excluded.company
      then prior.requested_at else clock_timestamp() end
  returning * into saved;
  return jsonb_build_object('plan',saved.plan,'company',saved.company,'requested_at',saved.requested_at);
end $$;
revoke all on function public.cpmreview_request_plan(text,text) from public, anon, authenticated;
grant execute on function public.cpmreview_request_plan(text,text) to authenticated;

notify pgrst,'reload schema';
commit;
