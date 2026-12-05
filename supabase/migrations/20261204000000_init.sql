-- =====================================================================
-- EduTest Pro — 0-bosqich: asosiy sxema (rollar, profillar, audit log)
-- Qoidalar: barcha jadvallarda RLS yoqilgan va FORCE qilingan, default deny.
-- Yozish amallari faqat server (service role) orqali, defineAction ichida.
-- =====================================================================

-- --- Rollar --------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'app_role' and typnamespace = 'public'::regnamespace) then
    create type public.app_role as enum ('admin', 'teacher', 'student');
  end if;
end
$$;

-- --- updated_at trigger funksiyasi -------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- --- profiles ----------------------------------------------------------
create table if not exists public.profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  role                 public.app_role not null default 'student',
  full_name            text not null default '' check (char_length(full_name) <= 200),
  is_active            boolean not null default true,
  must_change_password boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

comment on table public.profiles is 'Foydalanuvchi profili va roli. Rol faqat shu jadvaldan olinadi.';

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create index if not exists profiles_role_idx on public.profiles (role);

-- --- audit_logs --------------------------------------------------------
create table if not exists public.audit_logs (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  actor_id    uuid references auth.users (id) on delete set null,
  actor_role  public.app_role,
  action      text not null check (char_length(action) between 1 and 100),
  status      text not null check (status in ('success', 'denied', 'error')),
  entity_type text check (char_length(entity_type) <= 100),
  entity_id   text check (char_length(entity_id) <= 200),
  metadata    jsonb not null default '{}'::jsonb,
  ip          text check (char_length(ip) <= 100),
  user_agent  text check (char_length(user_agent) <= 512),
  request_id  text check (char_length(request_id) <= 200)
);

comment on table public.audit_logs is 'O''zgarmas audit jurnali. Faqat service role yozadi; admin o''qiydi.';

create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);
create index if not exists audit_logs_action_idx on public.audit_logs (action, created_at desc);

-- --- Joriy foydalanuvchi roli (RLS uchun) ------------------------------
-- security definer: profiles RLS'iga rekursiv kirmaslik uchun. search_path bo'sh.
create or replace function public.auth_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = (select auth.uid()) and p.is_active
$$;

revoke all on function public.auth_role() from public, anon;
grant execute on function public.auth_role() to authenticated;

-- --- RLS: yoqish + majburlash ------------------------------------------
alter table public.profiles   enable row level security;
alter table public.profiles   force row level security;
alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;

-- Anonim foydalanuvchi hech narsani ko'rmaydi.
revoke all on public.profiles   from anon;
revoke all on public.audit_logs from anon;

-- Tizimga kirgan foydalanuvchi: faqat SELECT huquqi (yozish — server orqali).
revoke insert, update, delete, truncate on public.profiles   from authenticated;
revoke insert, update, delete, truncate on public.audit_logs from authenticated;
grant select on public.profiles   to authenticated;
grant select on public.audit_logs to authenticated;

-- profiles: o'zini ko'radi
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

-- profiles: admin hammani ko'radi
drop policy if exists profiles_select_admin on public.profiles;
create policy profiles_select_admin on public.profiles
  for select to authenticated
  using ((select public.auth_role()) = 'admin');

-- audit_logs: faqat admin o'qiydi
drop policy if exists audit_logs_select_admin on public.audit_logs;
create policy audit_logs_select_admin on public.audit_logs
  for select to authenticated
  using ((select public.auth_role()) = 'admin');

-- audit_logs o'zgarmas: hatto service role ham UPDATE/DELETE qila olmaydi (trigger).
create or replace function public.audit_logs_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs o''zgarmas: % taqiqlangan', tg_op using errcode = '42501';
end;
$$;

drop trigger if exists audit_logs_no_update on public.audit_logs;
create trigger audit_logs_no_update
  before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();
