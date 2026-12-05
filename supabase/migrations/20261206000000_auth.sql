-- =====================================================================
-- EduTest Pro — 2-bosqich: autentifikatsiya yordamchilari
--
--   * auth_throttle: brute-force himoyasi (login va IP bo'yicha), Postgres-asosli.
--   * resolve_login_email: (tashkilot kodi + login) → auth email (faqat server).
--   * register_organization: o'qituvchi ro'yxatdan o'tganda tashkilot + profil + owner a'zolik.
--   * audit_logs: FK'lar olib tashlanadi (o'zgarmas jurnal bilan to'qnashmasligi uchun).
-- Barcha funksiyalar faqat service_role uchun (anon/authenticated chaqira olmaydi).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. audit_logs: tashqi kalitlarni olib tashlash
--    Sabab: ON DELETE SET NULL — bu UPDATE, o'zgarmaslik triggeri esa uni taqiqlaydi,
--    natijada audit yozuvi bor foydalanuvchi/tashkilotni o'chirib bo'lmas edi.
--    Audit jurnali tarixiy ID'larni o'zgartirmasdan saqlashi kerak — FK shart emas.
-- ---------------------------------------------------------------------
alter table public.audit_logs drop constraint if exists audit_logs_organization_id_fkey;
alter table public.audit_logs drop constraint if exists audit_logs_actor_id_fkey;

-- ---------------------------------------------------------------------
-- 2. Brute-force hisoblagichi
-- ---------------------------------------------------------------------
create table public.auth_throttle (
  id               uuid primary key default gen_random_uuid(),
  key              text not null unique check (char_length(key) between 3 and 300),
  failures         integer not null default 0 check (failures >= 0),
  window_started_at timestamptz not null default now(),
  locked_until     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index auth_throttle_locked_idx on public.auth_throttle (locked_until) where locked_until is not null;

create trigger auth_throttle_set_updated_at
  before update on public.auth_throttle
  for each row execute function private.set_updated_at();

alter table public.auth_throttle enable row level security;
revoke all on public.auth_throttle from anon, authenticated;
grant all on public.auth_throttle to service_role;
comment on table public.auth_throttle is
  'Login urinishlari hisoblagichi. Kalitlar: id:<email>, ip:<manzil>. Faqat server (service_role).';

-- Berilgan kalitlardan birortasi bloklanganmi? Eng uzoq blok tugash vaqtini qaytaradi (yoki null).
create function public.auth_throttle_status(p_keys text[])
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(t.locked_until)
  from public.auth_throttle t
  where t.key = any (p_keys)
    and t.locked_until > now()
$$;

-- Muvaffaqiyatsiz urinishni qayd etadi. Oyna ichida p_max ta xatodan keyin p_lock muddatga bloklaydi.
-- Qaytaradi: blok tugash vaqti (bloklangan bo'lsa) yoki null.
create function public.auth_throttle_hit(
  p_key text,
  p_max integer,
  p_window_seconds integer,
  p_lock_seconds integer
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.auth_throttle%rowtype;
begin
  if p_max < 1 or p_window_seconds < 1 or p_lock_seconds < 1 then
    raise exception 'auth_throttle_hit: noto''g''ri parametr' using errcode = '22023';
  end if;

  insert into public.auth_throttle as t (key, failures, window_started_at)
  values (p_key, 1, now())
  on conflict (key) do update
    set failures = case
          -- oyna tugagan yoki blok muddati o'tgan — hisob qaytadan boshlanadi
          when t.window_started_at < now() - make_interval(secs => p_window_seconds)
            or (t.locked_until is not null and t.locked_until <= now())
          then 1
          else t.failures + 1
        end,
        window_started_at = case
          when t.window_started_at < now() - make_interval(secs => p_window_seconds)
            or (t.locked_until is not null and t.locked_until <= now())
          then now()
          else t.window_started_at
        end,
        locked_until = case
          when t.locked_until is not null and t.locked_until <= now() then null
          else t.locked_until
        end
  returning * into v_row;

  if v_row.failures >= p_max and (v_row.locked_until is null or v_row.locked_until <= now()) then
    update public.auth_throttle
      set locked_until = now() + make_interval(secs => p_lock_seconds)
      where id = v_row.id
      returning * into v_row;
  end if;

  return case when v_row.locked_until > now() then v_row.locked_until else null end;
end;
$$;

-- Muvaffaqiyatli kirishdan keyin login hisoblagichini tozalaydi.
create function public.auth_throttle_reset(p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.auth_throttle where key = p_key
$$;

-- ---------------------------------------------------------------------
-- 3. Login → auth email (o'quvchi va o'qituvchi login bilan kirganda)
-- ---------------------------------------------------------------------
create function public.resolve_login_email(p_org_slug text, p_login text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text
  from public.organizations o
  join public.profiles p on p.organization_id = o.id
  join auth.users u on u.id = p.id
  where o.slug = lower(p_org_slug)
    and o.deleted_at is null
    and p.login = lower(p_login)
    and p.deleted_at is null
  limit 1
$$;

-- ---------------------------------------------------------------------
-- 4. O'qituvchi ro'yxatdan o'tishi: tashkilot + profil + owner (atomar)
--    Auth foydalanuvchisi server tomonida (Admin API) oldindan yaratiladi.
-- ---------------------------------------------------------------------
create function public.register_organization(
  p_user_id   uuid,
  p_org_name  text,
  p_org_slug  text,
  p_full_name text,
  p_login     text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'Auth foydalanuvchisi topilmadi' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Bu foydalanuvchi allaqachon tashkilotga biriktirilgan' using errcode = '23505';
  end if;
  if exists (select 1 from public.organizations where slug = lower(p_org_slug)) then
    raise exception 'Bu tashkilot kodi band' using errcode = '23505';
  end if;

  insert into public.organizations (name, slug)
  values (trim(p_org_name), lower(p_org_slug))
  returning id into v_org;

  insert into public.profiles (id, organization_id, login, full_name, must_change_password)
  values (p_user_id, v_org, lower(p_login), trim(p_full_name), false);

  insert into public.organization_members (organization_id, user_id, role)
  values (v_org, p_user_id, 'owner');

  return v_org;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Huquqlar: faqat service_role
-- ---------------------------------------------------------------------
revoke all on function public.auth_throttle_status(text[]) from public, anon, authenticated;
revoke all on function public.auth_throttle_hit(text, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.auth_throttle_reset(text) from public, anon, authenticated;
revoke all on function public.resolve_login_email(text, text) from public, anon, authenticated;
revoke all on function public.register_organization(uuid, text, text, text, text) from public, anon, authenticated;

grant execute on function public.auth_throttle_status(text[]) to service_role;
grant execute on function public.auth_throttle_hit(text, integer, integer, integer) to service_role;
grant execute on function public.auth_throttle_reset(text) to service_role;
grant execute on function public.resolve_login_email(text, text) to service_role;
grant execute on function public.register_organization(uuid, text, text, text, text) to service_role;
