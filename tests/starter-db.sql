-- TEST FIXTURE ONLY. Never run this script in a live database.
-- Run the blocks in an empty disposable Postgres with migration inserted at
-- each "-- MIGRATE" marker. Synthetic auth, roles and policies below.
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema storage;
create role supabase_auth_admin;
grant usage on schema auth to supabase_auth_admin;
grant usage on schema public,auth,storage to anon,authenticated;
create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as
 $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table public.profiles(id uuid primary key,email text,name text);
create table public.organizations(id uuid primary key,name text,created_by uuid);
grant usage on schema public to service_role;
grant insert on public.organizations to service_role;
-- Deliberately unrestricted legacy definer to test its creation backstop.
create function public.platform_create_company() returns void language sql security definer as
 $$ insert into public.organizations(id,name,created_by) values(gen_random_uuid(),'new',auth.uid()) $$;
create table public.organization_members(org_id uuid,user_id uuid,role text,invited_by uuid,unique(org_id,user_id));
create table public.invitations(id uuid primary key,org_id uuid,role text,email text,token text unique,expires_at timestamptz,accepted_at timestamptz,accepted_by uuid,invited_by uuid,revoked_at timestamptz);
create table public.projects(id uuid);
create table public.project_access(id uuid);
create table public.schedule_versions(id uuid);
grant insert on auth.users to supabase_auth_admin;
create function public.sync_test_profile() returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles(id,email) values(new.id,new.email);
  return new;
end $$;
create trigger profile_test after insert on auth.users for each row execute function public.sync_test_profile();
create function public.test_project_share() returns trigger language plpgsql as $$
begin
  insert into public.project_access(id) values(new.accepted_by);
  return new;
end $$;
create trigger guest_project_test after update of accepted_at on public.invitations for each row execute function public.test_project_share();
create table storage.objects(bucket_id text);
create table storage.buckets(id text,public boolean);
insert into storage.buckets values('schedule-artifacts',false);
insert into storage.objects values('schedule-artifacts'),('unrelated');
do $$ declare t text; begin
  foreach t in array array['profiles','organizations','organization_members','invitations','projects','project_access','schedule_versions','storage.objects'] loop
    execute 'alter table '||t||' enable row level security';
    -- Permissive base for stress testing restrictive policies.
    execute 'create policy test_open on '||t||' for all using (true) with check (true)';
    execute 'grant select,insert,update,delete on '||t||' to anon,authenticated';
  end loop;
end $$;
insert into auth.users values
 ('00000000-0000-0000-0000-000000000001','member@example.invalid',now()),
 ('00000000-0000-0000-0000-000000000002','pending@example.invalid',now()),
 ('00000000-0000-0000-0000-000000000006','support@nobelpm.org',now());
insert into organizations values('10000000-0000-0000-0000-000000000001','Test Company');
insert into organization_members values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','owner',null);
-- MIGRATE
set role supabase_auth_admin;
insert into auth.users values
 ('00000000-0000-0000-0000-000000000003','free@example.invalid',now()),
 ('00000000-0000-0000-0000-000000000004','invited@example.invalid',now()),
 ('00000000-0000-0000-0000-000000000005','unverified@example.invalid',null);
reset role;
insert into invitations(id,org_id,email,token,role,expires_at) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Invited@example.invalid','validinvitationtoken','viewer',now()+interval '1 day'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','free@example.invalid','oldinvitationtoken','admin',now()-interval '1 day');
-- Simulate a stray legacy row after launch. A rerun must not elevate it.
insert into organization_members values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','viewer',null);
-- MIGRATE
create function testsnap() returns jsonb language sql immutable as $$ select
 '{"version":1,"file":"test.xer","source":"XER","date":"2026-01-01","rows":[{"id":"T1","name":"A","start":"2027-01-01","finish":"","kind":"task","status":"open","critical":null}]}'::jsonb $$;
set role anon;
do $$ begin
  assert cpmreview_starter_ready();
  begin perform platform_create_company(); raise exception 'anon company RPC'; exception when insufficient_privilege then null; end;
  assert (select count(*) from invitations)=0;
  assert cpmreview_lookup_invite('validinvitationtoken')->>'org_name'='Test Company';
  assert cpmreview_lookup_invite('oldinvitationtoken') is null;
  assert (select count(*) from storage.objects)=1;
  begin perform * from starter_projects; raise exception 'anon read'; exception when insufficient_privilege then null; end;
  begin perform cpmreview_claim_invite('validinvitationtoken','x'); raise exception 'anon claim'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$ begin
  assert cpmreview_access()='member';
  assert (select count(*) from organizations)=1;
  assert (select count(*) from storage.objects)=2;
  insert into projects values(gen_random_uuid());
  perform platform_create_company();
end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000006';
do $$ begin
  assert cpmreview_access()='member';
  perform platform_create_company();
  insert into organization_members select id,auth.uid(),'admin',auth.uid() from organizations where created_by=auth.uid();
  assert (select count(*) from organization_members where user_id=auth.uid())=1;
end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$ begin assert cpmreview_access()='free'; end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000005';
do $$ begin
  assert cpmreview_access() is null;
  begin insert into starter_projects(project_name,baseline) values ('x',testsnap()); raise exception 'unconfirmed user write'; exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
do $$ declare stamp timestamptz; begin
  assert cpmreview_access()='free';
  assert (select count(*) from organizations)=0;
  assert (select count(*) from storage.objects)=1;
  assert (select count(*) from projects)=0;
  begin perform platform_create_company(); raise exception 'free company RPC'; exception when insufficient_privilege then null; end;
  begin insert into organizations values(gen_random_uuid(),'fake'); raise exception 'free org'; exception when insufficient_privilege then null; end;
  begin insert into organization_members values(gen_random_uuid(),auth.uid(),'owner',null); raise exception 'free member'; exception when insufficient_privilege then null; end;
  begin insert into invitations(id) values(gen_random_uuid()); raise exception 'free invitation'; exception when insufficient_privilege then null; end;
  begin insert into projects values(gen_random_uuid()); raise exception 'free project'; exception when insufficient_privilege then null; end;
  begin insert into storage.objects values('schedule-artifacts'); raise exception 'free storage'; exception when insufficient_privilege then null; end;
  begin insert into cpmr_starter_private.grants values(auth.uid(),'managed'); raise exception 'free grant'; exception when insufficient_privilege then null; end;
  begin insert into starter_projects(user_id,project_name,baseline) values (gen_random_uuid(),'spoof',testsnap()); raise exception 'write another user'; exception when insufficient_privilege then null; end;
  insert into starter_projects(user_id,project_name,baseline) values(auth.uid(),'alpha',testsnap()) returning updated_at into stamp;
  begin insert into starter_projects(project_name,baseline) values ('beta',testsnap()); raise exception 'duplicate project'; exception when unique_violation then null; end;
  begin update starter_projects set baseline=testsnap(); raise exception 'baseline write'; exception when insufficient_privilege then null; end;
  begin update starter_projects set project_name='beta'; raise exception 'rename'; exception when insufficient_privilege then null; end;
  begin delete from starter_projects; raise exception 'free delete'; exception when insufficient_privilege then null; end;
  update starter_projects set latest=testsnap() where updated_at=stamp;
  assert (select updated_at>stamp and latest is not null from starter_projects);
  update starter_projects set latest=testsnap() where updated_at=stamp;
  assert not found;
  begin update starter_projects set latest='{}'; raise exception 'bad json accepted'; exception when raise_exception then if sqlerrm='bad json accepted' then raise; end if; end;
  begin perform cpmreview_claim_invite('validinvitationtoken','wrong'); raise exception 'wrong email accepted'; exception when raise_exception then if sqlerrm='wrong email accepted' then raise; end if; end;
  begin perform cpmreview_claim_invite('oldinvitationtoken','old'); raise exception 'expired accepted'; exception when raise_exception then if sqlerrm='expired accepted' then raise; end if; end;
end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
do $$ begin
  assert cpmreview_access()='free';
  assert (select count(*) from starter_projects)=0;
  update starter_projects set latest=testsnap(); assert not found;
  assert cpmreview_claim_invite('validinvitationtoken','Invited')='{"ok":true}'::jsonb;
  assert cpmreview_access()='member';
  assert (select role from organization_members where user_id=auth.uid())='viewer';
  assert (select count(*) from project_access where id=auth.uid())=1;
  assert cpmreview_lookup_invite('validinvitationtoken') is null;
  begin perform cpmreview_claim_invite('validinvitationtoken','replay'); raise exception 'replay accepted'; exception when raise_exception then if sqlerrm='replay accepted' then raise; end if; end;
  begin insert into organization_members values(gen_random_uuid(),auth.uid(),'owner',null); raise exception 'member self join'; exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from organization_members where user_id='00000000-0000-0000-0000-000000000004';
set role authenticated;
do $$ begin assert cpmreview_access()='free'; end $$;
reset role;
set role service_role;
insert into public.organizations(id,name) values(gen_random_uuid(),'service');
reset role;
select 'starter SQL tests passed';
