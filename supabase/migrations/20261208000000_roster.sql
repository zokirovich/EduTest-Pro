-- =====================================================================
-- EduTest Pro — 4-bosqich: sinflar va o'quvchilarni boshqarish
--
--   * profiles: ism / familiya alohida ustunlar (full_name = "Familiya Ism").
--   * Har bir o'quvchi faqat BITTA sinfda (class_students.student_id noyob).
--   * Sinf rahbari faqat shu tashkilot xodimi bo'la oladi (trigger).
--   * O'quvchi yaratish / tahrirlash / faolsizlantirish / soft delete — faqat server
--     (service_role) chaqiradigan SECURITY DEFINER RPC'lar orqali. Har bir RPC amalni
--     bajaruvchini (p_actor) bazada QAYTA tekshiradi: admin/owner — butun tashkilot,
--     o'qituvchi — faqat o'zi rahbar bo'lgan sinflar.
--   * Ro'yxatlar (qidiruv + sahifalash) — SECURITY INVOKER RPC: RLS to'liq amal qiladi.
--   * Ommaviy import idempotentligi: student_import_batches (mijoz kaliti = PK).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Profil: ism va familiya
-- ---------------------------------------------------------------------
alter table public.profiles
  add column first_name text check (first_name is null or char_length(first_name) between 1 and 100),
  add column last_name  text check (last_name  is null or char_length(last_name)  between 1 and 100);

-- ---------------------------------------------------------------------
-- 2. Bitta o'quvchi — bitta sinf
-- ---------------------------------------------------------------------
drop index if exists public.class_students_student_idx;
create unique index class_students_student_key on public.class_students (student_id);

-- ---------------------------------------------------------------------
-- 3. Sinf rahbari: shu tashkilotning faol xodimi; sinf tashkiloti o'zgarmaydi
-- ---------------------------------------------------------------------
create function private.guard_class()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.organization_id <> old.organization_id then
    raise exception 'Sinf tashkilotini o''zgartirib bo''lmaydi' using errcode = '42501';
  end if;
  if new.teacher_id is not null and not exists (
    select 1
    from public.organization_members m
    join public.profiles p on p.id = m.user_id
    where m.user_id = new.teacher_id
      and m.organization_id = new.organization_id
      and m.role in ('owner', 'admin', 'teacher')
      and m.is_active and p.is_active and p.deleted_at is null
  ) then
    raise exception 'Sinf rahbari shu tashkilotning faol xodimi bo''lishi kerak'
      using errcode = '23514', constraint = 'classes_teacher_staff', hint = 'class_teacher_invalid';
  end if;
  return new;
end;
$$;

create trigger classes_guard
  before insert or update of teacher_id, organization_id on public.classes
  for each row execute function private.guard_class();

-- ---------------------------------------------------------------------
-- 4. Amal bajaruvchi (actor) bo'yicha ruxsat yordamchilari.
--    auth.uid() emas: bu funksiyalarni server service_role bilan chaqiradi va
--    sessiyadan olingan foydalanuvchi ID sini beradi.
-- ---------------------------------------------------------------------
create function private.actor_role(p_actor uuid, p_org uuid)
returns public.user_role
language sql stable security definer
set search_path = ''
as $$
  select m.role
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  where m.organization_id = p_org
    and m.user_id = p_actor
    and m.is_active and p.is_active and p.deleted_at is null
$$;

create function private.actor_can_manage_class(p_actor uuid, p_class uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class
      and c.deleted_at is null
      and (
        private.actor_role(p_actor, c.organization_id) in ('owner', 'admin')
        or (c.teacher_id = p_actor and private.actor_role(p_actor, c.organization_id) = 'teacher')
      )
  )
$$;

-- p_include_deleted: soft delete'ni idempotent qilish uchun (o'chirilganini qayta "o'chirish").
create function private.actor_can_manage_student(p_actor uuid, p_student uuid, p_include_deleted boolean default false)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles s
    join public.organization_members m
      on m.user_id = s.id and m.organization_id = s.organization_id and m.role = 'student'
    where s.id = p_student
      and (p_include_deleted or s.deleted_at is null)
      and (
        private.actor_role(p_actor, s.organization_id) in ('owner', 'admin')
        or exists (
          select 1 from public.class_students cs
          where cs.student_id = s.id and private.actor_can_manage_class(p_actor, cs.class_id)
        )
      )
  )
$$;

revoke all on function private.guard_class() from public, anon;
revoke all on function private.actor_role(uuid, uuid) from public, anon, authenticated;
revoke all on function private.actor_can_manage_class(uuid, uuid) from public, anon, authenticated;
revoke all on function private.actor_can_manage_student(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function private.actor_role(uuid, uuid) to service_role;
grant execute on function private.actor_can_manage_class(uuid, uuid) to service_role;
grant execute on function private.actor_can_manage_student(uuid, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------
-- 5. Ommaviy import partiyalari (idempotentlik kaliti)
-- ---------------------------------------------------------------------
create table public.student_import_batches (
  id              uuid primary key,  -- mijoz yaratgan kalit: bir xil kalit ikkinchi marta bajarilmaydi
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by      uuid not null references public.profiles (id) on delete cascade,
  status          text not null default 'processing'
                  check (status in ('processing', 'completed', 'failed')),
  total           integer not null default 0 check (total between 0 and 500),
  created         integer not null default 0 check (created >= 0 and created <= total),
  error           text check (char_length(error) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index student_import_batches_org_idx on public.student_import_batches (organization_id, created_at desc);
create index student_import_batches_created_by_idx on public.student_import_batches (created_by);

alter table public.student_import_batches enable row level security;
revoke all on public.student_import_batches from anon, authenticated;
grant all on public.student_import_batches to service_role;
-- policy yo'q: faqat service_role (server) o'qiydi va yozadi.

create trigger student_import_batches_set_updated_at
  before update on public.student_import_batches
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- 6. O'quvchilarni yaratish (1 ta yoki import — bitta tranzaksiyada)
--    p_rows: [{ "user_id", "login", "first_name", "last_name", "class_id" }, ...]
--    Auth foydalanuvchilari oldindan server tomonidan yaratilgan bo'ladi; bu funksiya
--    xato bersa (masalan, login band), server ularni o'chirib tashlaydi.
-- ---------------------------------------------------------------------
create function public.create_students(p_actor uuid, p_org uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   jsonb;
  v_uid   uuid;
  v_class uuid;
  v_first text;
  v_last  text;
  v_n     integer := 0;
begin
  if coalesce(private.actor_role(p_actor, p_org) in ('owner', 'admin', 'teacher'), false) is false then
    raise exception 'Ruxsat yo''q' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array'
     or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500 then
    raise exception 'Qatorlar soni 1..500 bo''lishi kerak' using errcode = '22023';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_uid   := (v_row ->> 'user_id')::uuid;
    v_class := (v_row ->> 'class_id')::uuid;
    v_first := btrim(v_row ->> 'first_name');
    v_last  := btrim(v_row ->> 'last_name');

    if not exists (select 1 from public.classes c where c.id = v_class and c.organization_id = p_org)
       or not private.actor_can_manage_class(p_actor, v_class) then
      raise exception 'Sinfga ruxsat yo''q: %', v_row ->> 'login'
        using errcode = '42501', hint = 'class_forbidden';
    end if;

    insert into public.profiles (id, organization_id, login, first_name, last_name, full_name, must_change_password)
    values (v_uid, p_org, lower(btrim(v_row ->> 'login')), v_first, v_last, v_last || ' ' || v_first, true);

    insert into public.organization_members (organization_id, user_id, role)
    values (p_org, v_uid, 'student');

    insert into public.class_students (class_id, student_id) values (v_class, v_uid);
    v_n := v_n + 1;
  end loop;

  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. O'quvchini tahrirlash (ism, familiya, sinf). Eski/yangi qiymatlar audit uchun qaytadi.
-- ---------------------------------------------------------------------
create function public.update_student(
  p_actor uuid, p_student uuid, p_first_name text, p_last_name text, p_class uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid;
  v_old_class uuid;
  v_old       jsonb;
begin
  if not private.actor_can_manage_student(p_actor, p_student) then
    raise exception 'O''quvchi topilmadi' using errcode = '42501', hint = 'student_forbidden';
  end if;

  select s.organization_id, cs.class_id,
         jsonb_build_object('firstName', s.first_name, 'lastName', s.last_name, 'classId', cs.class_id)
    into v_org, v_old_class, v_old
  from public.profiles s
  left join public.class_students cs on cs.student_id = s.id
  where s.id = p_student;

  if v_old_class is distinct from p_class then
    if not exists (select 1 from public.classes c where c.id = p_class and c.organization_id = v_org)
       or not private.actor_can_manage_class(p_actor, p_class) then
      raise exception 'Sinfga ruxsat yo''q' using errcode = '42501', hint = 'class_forbidden';
    end if;
    insert into public.class_students (class_id, student_id) values (p_class, p_student)
    on conflict (student_id) do update set class_id = excluded.class_id;
  end if;

  update public.profiles
     set first_name = btrim(p_first_name),
         last_name  = btrim(p_last_name),
         full_name  = btrim(p_last_name) || ' ' || btrim(p_first_name)
   where id = p_student;

  return jsonb_build_object(
    'before', v_old,
    'after', jsonb_build_object('firstName', btrim(p_first_name), 'lastName', btrim(p_last_name), 'classId', p_class)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Faollashtirish / faolsizlantirish (idempotent: holat o'zgarmasa false)
-- ---------------------------------------------------------------------
create function public.set_student_active(p_actor uuid, p_student uuid, p_active boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed boolean;
begin
  if not private.actor_can_manage_student(p_actor, p_student) then
    raise exception 'O''quvchi topilmadi' using errcode = '42501', hint = 'student_forbidden';
  end if;

  update public.profiles set is_active = p_active
   where id = p_student and is_active is distinct from p_active;
  v_changed := found;

  update public.organization_members set is_active = p_active
   where user_id = p_student and role = 'student' and is_active is distinct from p_active;

  return v_changed or found;
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Soft delete (idempotent). Natijalar va tarix saqlanadi; login band bo'lib qoladi.
-- ---------------------------------------------------------------------
create function public.soft_delete_student(p_actor uuid, p_student uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.actor_can_manage_student(p_actor, p_student, true) then
    raise exception 'O''quvchi topilmadi' using errcode = '42501', hint = 'student_forbidden';
  end if;

  update public.profiles
     set deleted_at = now(), is_active = false
   where id = p_student and deleted_at is null;
  if not found then
    return false;  -- allaqachon o'chirilgan
  end if;

  update public.organization_members set is_active = false
   where user_id = p_student and role = 'student';
  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 9b. Sinfni soft delete (faqat admin/owner; ichida o'quvchi bo'lsa — rad etiladi; idempotent).
--     RLS orqali emas: PostgREST UPDATE ... RETURNING qiladi, o'chirilgan qator esa SELECT
--     policy'dan o'tmaydi va so'rov xato beradi.
-- ---------------------------------------------------------------------
create function public.soft_delete_class(p_actor uuid, p_class uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid;
  v_deleted  timestamptz;
  v_students integer;
begin
  select organization_id, deleted_at into v_org, v_deleted
  from public.classes where id = p_class
  for update;

  if not found
     or coalesce(private.actor_role(p_actor, v_org) in ('owner', 'admin'), false) is false then
    raise exception 'Sinf topilmadi' using errcode = '42501', hint = 'class_forbidden';
  end if;
  if v_deleted is not null then
    return false;  -- allaqachon o'chirilgan
  end if;

  select count(*) into v_students
  from public.class_students cs
  join public.profiles s on s.id = cs.student_id
  where cs.class_id = p_class and s.deleted_at is null;
  if v_students > 0 then
    raise exception 'Sinfda % ta o''quvchi bor', v_students
      using errcode = 'P0001', hint = 'class_not_empty', detail = v_students::text;
  end if;

  update public.classes set deleted_at = now() where id = p_class;
  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Band loginlar (o'chirilganlar ham — login noyobligi butun tashkilotda)
-- ---------------------------------------------------------------------
create function public.taken_logins(p_org uuid, p_logins text[])
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(p.login order by p.login), '{}')
  from public.profiles p
  where p.organization_id = p_org
    and p.login = any (select lower(btrim(x)) from unnest(p_logins) x)
$$;

revoke all on function public.create_students(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.update_student(uuid, uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.set_student_active(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.soft_delete_student(uuid, uuid) from public, anon, authenticated;
revoke all on function public.taken_logins(uuid, text[]) from public, anon, authenticated;
revoke all on function public.soft_delete_class(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_students(uuid, uuid, jsonb) to service_role;
grant execute on function public.update_student(uuid, uuid, text, text, uuid) to service_role;
grant execute on function public.set_student_active(uuid, uuid, boolean) to service_role;
grant execute on function public.soft_delete_student(uuid, uuid) to service_role;
grant execute on function public.taken_logins(uuid, text[]) to service_role;
grant execute on function public.soft_delete_class(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 11. Ro'yxatlar: qidiruv + server-side sahifalash (SECURITY INVOKER — RLS amal qiladi)
-- ---------------------------------------------------------------------
create function public.list_classes(p_search text default null, p_limit integer default 20, p_offset integer default 0)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with base as (
    select c.id, c.name, c.grade, c.academic_year, c.teacher_id, t.full_name as teacher_name,
           (select count(*)
              from public.class_students cs
              join public.profiles s on s.id = cs.student_id
             where cs.class_id = c.id and s.deleted_at is null) as students
    from public.classes c
    left join public.profiles t on t.id = c.teacher_id
    where c.deleted_at is null
      and (nullif(btrim(p_search), '') is null
           or position(lower(btrim(p_search)) in lower(c.name || ' ' || c.academic_year)) > 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'grade', grade, 'academicYear', academic_year,
        'teacherId', teacher_id, 'teacherName', teacher_name, 'students', students
      ) order by grade nulls last, name, academic_year desc)
      from (
        select * from base
        order by grade nulls last, name, academic_year desc
        limit least(greatest(coalesce(p_limit, 20), 1), 100)
        offset greatest(coalesce(p_offset, 0), 0)
      ) x), '[]'::jsonb)
  )
$$;

create function public.list_students(
  p_search text default null,
  p_class uuid default null,
  p_status text default 'all',
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with base as (
    select s.id, s.login, s.first_name, s.last_name, s.full_name, s.is_active,
           s.must_change_password, s.created_at, c.id as class_id, c.name as class_name
    from public.profiles s
    join public.organization_members m
      on m.user_id = s.id and m.organization_id = s.organization_id and m.role = 'student'
    left join public.class_students cs on cs.student_id = s.id
    left join public.classes c on c.id = cs.class_id and c.deleted_at is null
    where s.deleted_at is null
      and s.id <> (select auth.uid())
      and (p_class is null or c.id = p_class)
      and (coalesce(p_status, 'all') = 'all'
           or (p_status = 'active' and s.is_active)
           or (p_status = 'inactive' and not s.is_active))
      and (nullif(btrim(p_search), '') is null
           or position(lower(btrim(p_search)) in lower(s.full_name || ' ' || s.login)) > 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'login', login, 'firstName', first_name, 'lastName', last_name,
        'fullName', full_name, 'isActive', is_active, 'mustChangePassword', must_change_password,
        'classId', class_id, 'className', class_name
      ) order by full_name, login)
      from (
        select * from base
        order by full_name, login
        limit least(greatest(coalesce(p_limit, 20), 1), 1000)
        offset greatest(coalesce(p_offset, 0), 0)
      ) x), '[]'::jsonb)
  )
$$;

revoke all on function public.list_classes(text, integer, integer) from public, anon;
revoke all on function public.list_students(text, uuid, text, integer, integer) from public, anon;
grant execute on function public.list_classes(text, integer, integer) to authenticated, service_role;
grant execute on function public.list_students(text, uuid, text, integer, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 12. Dashboard: o'chirilgan o'quvchilar hisobga olinmaydi
-- ---------------------------------------------------------------------
create or replace function public.dashboard_teacher()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with
  my_classes as (
    select c.id, c.name from public.classes c where c.deleted_at is null
  ),
  my_students as (
    select distinct cs.student_id
    from public.class_students cs
    join my_classes mc on mc.id = cs.class_id
    join public.profiles s on s.id = cs.student_id and s.deleted_at is null
  ),
  my_exams as (
    select e.id, e.title, e.status, e.start_at, e.end_at, e.created_at
    from public.exams e where e.deleted_at is null
  ),
  my_results as (
    select r.exam_id, r.student_id, r.percent, r.graded_at
    from public.exam_results r join my_exams me on me.id = r.exam_id
  ),
  exam_avgs as (
    select me.id, me.title, coalesce(me.end_at, me.start_at, me.created_at) as at,
           round(avg(r.percent), 1) as avg_percent, count(*) as results
    from my_exams me join my_results r on r.exam_id = me.id
    group by me.id, me.title, at
  ),
  class_avgs as (
    select mc.name, round(avg(r.percent), 1) as avg_percent, count(*) as results
    from my_classes mc
    join public.class_students cs on cs.class_id = mc.id
    join my_results r on r.student_id = cs.student_id
    group by mc.id, mc.name
  ),
  top as (
    select p.full_name, round(avg(r.percent), 1) as avg_percent, count(*) as exams
    from my_results r join public.profiles p on p.id = r.student_id
    group by p.id, p.full_name
    order by avg_percent desc, exams desc, p.full_name
    limit 5
  )
  select jsonb_build_object(
    'stats', jsonb_build_object(
      'students',        (select count(*) from my_students),
      'classes',         (select count(*) from my_classes),
      'banks',           (select count(*) from public.question_banks b where b.deleted_at is null),
      'exams',           (select count(*) from my_exams),
      'activeExams',     (select count(*) from my_exams where status = 'active'),
      'completedExams',  (select count(*) from my_exams where status = 'completed'),
      'averagePercent',  (select round(avg(percent), 1) from my_results),
      'results',         (select count(*) from my_results)
    ),
    'examAverages', coalesce((
      select jsonb_agg(jsonb_build_object('title', title, 'avgPercent', avg_percent, 'results', results) order by at desc)
      from (select * from exam_avgs order by at desc limit 8) x), '[]'::jsonb),
    'classAverages', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'avgPercent', avg_percent, 'results', results) order by name)
      from class_avgs), '[]'::jsonb),
    'topStudents', coalesce((
      select jsonb_agg(jsonb_build_object('fullName', full_name, 'avgPercent', avg_percent, 'exams', exams)
                       order by avg_percent desc, exams desc, full_name)
      from top), '[]'::jsonb),
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object('title', title, 'date', at, 'avgPercent', avg_percent) order by at)
      from (select * from exam_avgs order by at desc limit 10) x), '[]'::jsonb)
  )
$$;

-- PostgREST yangi funksiyalarni darhol ko'rsin
notify pgrst, 'reload schema';
