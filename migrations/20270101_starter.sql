-- CPMreview • Starter, one independent project per confirmed user.
-- Deploy the matching app with enrollment OFF first. Run as the Supabase
-- migration owner. Any error rolls the whole change back. Safe to run twice.
begin;
select pg_advisory_xact_lock(hashtextextended('cpmreview/20270101/starter',0));

-- Preserve existing privileges, including the platform operators in db.ts.
-- Never decide entitlement from a profile, signup form, JWT user metadata,
-- mutable project count, trial expiry or an email domain.
create schema if not exists cpmr_starter_private;
revoke all on schema cpmr_starter_private from public, anon, authenticated;
create table if not exists cpmr_starter_private.grants (
    user_id uuid primary key references auth.users(id) on delete cascade,
    source text not null check (source in ('existing','operator','invitation','managed')),
    issued_at timestamptz not null default now()
);
create table if not exists cpmr_starter_private.installation (
    release text primary key,
    installed_at timestamptz not null default now()
);
revoke all on all tables in schema cpmr_starter_private from public, anon, authenticated;
alter table cpmr_starter_private.grants enable row level security;
alter table cpmr_starter_private.installation enable row level security;

-- Snapshot ONCE. Re-running this migration cannot turn new signups into members.
do $$
begin
  insert into cpmr_starter_private.installation(release)
    values ('20270101') on conflict do nothing;
  if found then
    insert into cpmr_starter_private.grants(user_id,source)
      select u.id, 'operator' from auth.users u
      where lower(u.email) in ('support@nobelpm.org','support@control-lens.com')
        and u.email_confirmed_at is not null
      on conflict do nothing;
    insert into cpmr_starter_private.grants(user_id,source)
      select distinct m.user_id, 'existing'
      from public.organization_members m join auth.users u on u.id=m.user_id
      on conflict do nothing;
  end if;
end $$;

-- No public setter. SQL operators may explicitly admit a user AFTER granting
-- legitimate membership. Removing the final membership stops member access.
create or replace function public.cpmreview_access()
returns text language sql stable security definer set search_path=''
as $$
  select case when g.source='operator' or
    (g.user_id is not null and exists (
      select 1 from public.organization_members m where m.user_id=u.id
    )) then 'member' else 'free' end
  from auth.users u left join cpmr_starter_private.grants g on g.user_id=u.id
  where u.id=auth.uid() and u.email_confirmed_at is not null;
$$;
revoke all on function public.cpmreview_access() from public, anon, authenticated;
grant execute on function public.cpmreview_access() to authenticated;

-- Restrictive policies are ANDed with existing per-project/company policies.
-- They grant NO role, membership or permission to existing accounts. The new
-- app uses the narrow RPCs below to read/accept valid invitation tokens.
do $$
declare t text; tbl regclass;
begin
  foreach t in array array[
    'profiles','organizations','invitations','organization_members','projects',
    'project_access','schedule_versions',
    'review_comments','review_comment_events','schedule_narratives','schedule_review_results',
    'cpmr_version_reviews','cpmr_control_references','cpmr_control_events',
    'cpmr_portfolio_groups','cpmr_schedule_folders','cpmr_schedule_library_meta',
    'cpmr_schedule_filing','cpmr_schedule_library_events','cpmr_scheduler_reports',
    'cpmr_scheduler_report_history'
  ] loop
    tbl := to_regclass(format('public.%I',t));
    if tbl is null and t not in
      ('profiles','organizations','invitations','organization_members','projects','project_access','schedule_versions')
      then continue;
    end if;
    if not exists (select 1 from pg_class where oid=tbl and relrowsecurity) then
      raise exception 'Expected existing public.% with RLS. Check the company schema before enabling registration.',t;
    end if;
    execute format('drop policy if exists cpmr_starter_restrict on public.%I',t);
    execute format('create policy cpmr_starter_restrict on public.%I as restrictive for all to authenticated
      using ((select public.cpmreview_access()) = ''member'')
      with check ((select public.cpmreview_access()) = ''member'')',t);
    execute format('drop policy if exists cpmr_starter_no_anon on public.%I',t);
    execute format('create policy cpmr_starter_no_anon on public.%I as restrictive for all to anon
      using (false) with check (false)',t);
  end loop;
end $$;

-- A user cannot invite themselves into another company by inserting a
-- membership. The invitation RPC inserts the exact approved role as definer.
drop policy if exists cpmr_no_self_join on public.organization_members;
create policy cpmr_no_self_join on public.organization_members as restrictive
  for insert to authenticated with check (
    user_id <> (select auth.uid()) or exists (
      select 1 from public.organizations o
      where o.id=organization_members.org_id and o.created_by=(select auth.uid())
    )
  );

-- The old platform_create_company RPC runs as its owner, bypassing RLS.
-- Add only a creation guard when this legacy entry point actually exists.
-- Direct SQL, service roles, Auth triggers and normal invite joins are separate.
create or replace function cpmr_starter_private.guard_company_create()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if current_setting('role',true) in ('authenticated','anon') and
     public.cpmreview_access() is distinct from 'member' then
    raise exception 'Company creation requires authorized workspace access.' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function cpmr_starter_private.guard_company_create() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_proc where pronamespace='public'::regnamespace
             and proname='platform_create_company' and prosecdef) then
    drop trigger if exists cpmr_starter_company_create on public.organizations;
    create trigger cpmr_starter_company_create before insert on public.organizations
      for each row execute function cpmr_starter_private.guard_company_create();
  end if;
end $$;

-- Protect only the schedule bucket. Never widen another bucket's policy.
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  if not exists (select 1 from pg_class where oid='storage.objects'::regclass and relrowsecurity)
     or exists (select 1 from storage.buckets where id='schedule-artifacts' and public) then
    raise exception 'Check that schedule-artifacts is private and Storage RLS is enabled before opening registration.';
  end if;
  drop policy if exists cpmr_starter_storage on storage.objects;
  create policy cpmr_starter_storage on storage.objects as restrictive for all to authenticated
    using (bucket_id <> 'schedule-artifacts' or (select public.cpmreview_access())='member')
    with check (bucket_id <> 'schedule-artifacts' or (select public.cpmreview_access())='member');
  drop policy if exists cpmr_starter_storage_anon on storage.objects;
  create policy cpmr_starter_storage_anon on storage.objects as restrictive for all to anon
    using (bucket_id <> 'schedule-artifacts') with check (bucket_id <> 'schedule-artifacts');
end $$;

-- Token-only invitation lookup. No direct list of outstanding invitations.
create or replace function public.cpmreview_lookup_invite(p_token text)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('id',i.id,'org_id',i.org_id,'email',i.email,
    'role',i.role,'org_name',o.name)
  from public.invitations i join public.organizations o on o.id=i.org_id
  where length(p_token) between 16 and 256 and i.token::text=p_token
    and i.accepted_at is null and i.revoked_at is null and i.expires_at>now();
$$;
revoke all on function public.cpmreview_lookup_invite(text) from public, anon, authenticated;
grant execute on function public.cpmreview_lookup_invite(text) to anon, authenticated;

-- Claim atomically. Role, invitation, organization and caller all come from
-- trusted database records. Replays, revoked, expired and mismatched invites fail.
create or replace function public.cpmreview_claim_invite(p_token text,p_name text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  uid uuid := auth.uid();
  mail text;
  inv public.invitations%rowtype;
  approved_role public.organization_members.role%type;
begin
  select u.email into mail from auth.users u
    where u.id=uid and u.email_confirmed_at is not null;
  if mail is null or length(coalesce(p_token,'')) not between 16 and 256 then
    raise exception 'Sign in with the verified email on this invitation.';
  end if;
  select * into inv from public.invitations i
    where i.token::text=p_token and lower(trim(i.email))=lower(trim(mail))
      and i.accepted_at is null and i.revoked_at is null
    for update;
  if not found or inv.expires_at is null or inv.expires_at<=clock_timestamp()
     or inv.role::text not in ('owner','admin','pm','viewer') or inv.role is null then
    raise exception 'This invitation is unavailable or belongs to another email.';
  end if;
  approved_role := inv.role::text;
  insert into public.profiles(id,email,name)
    values(uid,mail,left(coalesce(nullif(trim(p_name),''),split_part(mail,'@',1)),120))
    on conflict (id) do nothing;
  insert into public.organization_members(org_id,user_id,role,invited_by)
    values(inv.org_id,uid,approved_role,inv.invited_by)
    on conflict do nothing;
  if not exists (select 1 from public.organization_members m where m.user_id=uid and m.org_id=inv.org_id) then
    raise exception 'Could not verify membership. Ask the company administrator for help.';
  end if;
  insert into cpmr_starter_private.grants(user_id,source) values(uid,'invitation')
    on conflict do nothing;
  -- Preserves the existing project-access trigger on invitation acceptance.
  update public.invitations set accepted_at=clock_timestamp(),accepted_by=uid where id=inv.id;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.cpmreview_claim_invite(text,text) from public, anon, authenticated;
grant execute on function public.cpmreview_claim_invite(text,text) to authenticated;

-- One compact baseline and one replaceable update. No raw files or version
-- history. PostgreSQL's jsonb text includes whitespace unlike JSON.stringify.
create table if not exists public.starter_projects (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  project_name text not null check(length(trim(project_name)) between 1 and 120),
  baseline jsonb not null,
  latest jsonb,
  updated_at timestamptz not null default now()
);
alter table public.starter_projects enable row level security;
revoke all on public.starter_projects from public, anon, authenticated;
grant select, insert(user_id,project_name,baseline), update(latest)
  on public.starter_projects to authenticated;
drop policy if exists cpmr_starter_read on public.starter_projects;
create policy cpmr_starter_read on public.starter_projects
  for select to authenticated using
    (user_id=(select auth.uid()) and (select public.cpmreview_access()) is not null);
drop policy if exists cpmr_starter_create on public.starter_projects;
create policy cpmr_starter_create on public.starter_projects
  for insert to authenticated with check
    (user_id=(select auth.uid()) and (select public.cpmreview_access())='free' and latest is null);
drop policy if exists cpmr_starter_replace on public.starter_projects;
create policy cpmr_starter_replace on public.starter_projects
  for update to authenticated using
    (user_id=(select auth.uid()) and (select public.cpmreview_access())='free')
  with check (user_id=(select auth.uid()) and latest is not null);

create or replace function cpmr_starter_private.validate_snapshot()
returns trigger language plpgsql set search_path='' as $$
declare s jsonb;
begin
  if tg_op='UPDATE' then
    if (old.user_id,old.project_name,old.baseline) is distinct from
       (new.user_id,new.project_name,new.baseline) then
      raise exception 'Starter supports a single fixed project and baseline.';
    end if;
    s:=new.latest;
    if s->>'source' is distinct from old.baseline->>'source'
       or (s->>'date'<>'' and s->>'date' < coalesce(nullif(old.latest->>'date',''),old.baseline->>'date')) then
      raise exception 'Use the same schedule format and a current data date.';
    end if;
    new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 microsecond');
  else
    s:=new.baseline;
  end if;
  if s is null or jsonb_typeof(s)<>'object' or octet_length(s::text)>12582912
     or not (s ?& array['version','file','source','date','rows'])
     or s-array['version','file','source','date','rows']<>'{}'::jsonb
     or s->'version'<>'1'::jsonb or jsonb_typeof(s->'file')<>'string'
     or s->>'source' not in ('XER','XML') or jsonb_typeof(s->'source')<>'string'
     or jsonb_typeof(s->'date')<>'string' or jsonb_typeof(s->'rows')<>'array'
     or s->>'date' !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$' then
    raise exception 'Unsupported schedule snapshot or size.';
  end if;
  if jsonb_array_length(s->'rows') not between 1 and 50000 or exists (
      select 1 from jsonb_array_elements(s->'rows') as r(item)
      where jsonb_typeof(item)<>'object'
         or not (item ?& array['id','name','start','finish','kind','status','critical'])
         or item-array['id','name','start','finish','kind','status','critical']<>'{}'::jsonb
         or jsonb_typeof(item->'id')<>'string' or jsonb_typeof(item->'name')<>'string'
         or jsonb_typeof(item->'start')<>'string' or jsonb_typeof(item->'finish')<>'string'
         or jsonb_typeof(item->'kind')<>'string' or item->>'kind' not in ('start','finish','task')
         or jsonb_typeof(item->'status')<>'string' or item->>'status' not in ('done','open','active','unknown')
         or jsonb_typeof(item->'critical') not in ('boolean','null')
    ) then raise exception 'Invalid activity data or activity count.';
  end if;
  return new;
end $$;
revoke all on function cpmr_starter_private.validate_snapshot() from public, anon, authenticated;
drop trigger if exists cpmr_starter_snapshot on public.starter_projects;
create trigger cpmr_starter_snapshot before insert or update on public.starter_projects
  for each row execute function cpmr_starter_private.validate_snapshot();

create or replace function public.cpmreview_starter_ready()
returns boolean language sql stable security invoker set search_path='' as $$
  select true;
$$;
revoke all on function public.cpmreview_starter_ready() from public, anon, authenticated;
grant execute on function public.cpmreview_starter_ready() to anon, authenticated;
notify pgrst,'reload schema';
commit;
