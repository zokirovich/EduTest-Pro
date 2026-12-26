-- =====================================================================
-- EduTest Pro — 10-bosqich, 3-band: o'qituvchi uchun audit jurnali (filtrli)
--
-- audit_logs jadvali RLS bilan faqat admin/egaga ochiq (o'zgarmaydi). O'qituvchi yozuvlarni
-- faqat shu SECURITY DEFINER funksiya orqali ko'radi va faqat o'ziga tegishlilarini:
--   • o'zi bajargan amallar (actor_id = o'zi);
--   • o'z imtihoni (entity_type = 'exam') va undagi urinishlar ('exam_attempt') bo'yicha amallar —
--     masalan, o'quvchining imtihonni boshlashi/topshirishi;
--   • o'z banki ('question_bank') bo'yicha amallar;
--   • o'z sinfidagi o'quvchi profili ('profile') bo'yicha amallar (masalan, admin parolni tiklasa).
-- Admin/ega — tashkilotning barcha yozuvlari. IP manzil faqat admin/egaga qaytariladi.
--
-- Filtrlar: q (bajaruvchi ismi/logini), category, status, from/to (YYYY-MM-DD, Asia/Tashkent),
-- page, pageSize (≤ 200). Noto'g'ri qiymatlar e'tiborsiz qoldiriladi (standart qiymat olinadi).
-- =====================================================================

create index if not exists audit_logs_org_entity_idx
  on public.audit_logs (organization_id, entity_type, entity_id);

create or replace function private.audit_category(p_action text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_action like 'auth.%' then 'auth'
    when p_action like 'attempt.%' then 'attempt'
    when p_action like 'exam.%' then 'exam'
    when p_action like 'results.%' then 'results'
    when p_action like 'bank.%' or p_action like 'question.%' or p_action like 'questions.%'
      or p_action like 'ocr.%' then 'questions'
    when p_action like 'class.%' or p_action like 'student.%' or p_action like 'students.%'
      or p_action like 'users.%' then 'roster'
    else 'other'
  end
$$;

create or replace function public.teacher_audit_log(p_params jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_uuid     constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  c_date     constant text := '^\d{4}-\d{2}-\d{2}$';
  p          jsonb := coalesce(p_params, '{}'::jsonb);
  v_uid      uuid := (select auth.uid());
  v_org      uuid;
  v_role     public.user_role;
  v_admin    boolean;
  v_q        text := nullif(left(btrim(coalesce(p ->> 'q', '')), 100), '');
  v_category text := coalesce(p ->> 'category', 'all');
  v_status   text := coalesce(p ->> 'status', 'all');
  v_from     timestamptz;
  v_to       timestamptz;
  v_page     integer := 1;
  v_size     integer := 50;
  v_out      jsonb;
begin
  if v_uid is null then
    raise exception 'Avtorizatsiya talab qilinadi' using errcode = '42501', hint = 'unauthenticated';
  end if;
  if jsonb_typeof(p) <> 'object' then
    raise exception 'Noto''g''ri so''rov' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  select pr.organization_id into v_org from public.profiles pr where pr.id = v_uid;
  v_role := private.org_role(v_org);
  if v_role is null or v_role = 'student' then
    raise exception 'Ruxsat yo''q' using errcode = '42501', hint = 'forbidden';
  end if;
  v_admin := v_role in ('owner', 'admin');

  if v_category not in ('all', 'auth', 'attempt', 'exam', 'results', 'questions', 'roster', 'other') then
    v_category := 'all';
  end if;
  if v_status not in ('all', 'success', 'denied', 'error') then v_status := 'all'; end if;
  begin
    if p ->> 'from' ~ c_date then
      v_from := ((p ->> 'from')::date)::timestamp at time zone 'Asia/Tashkent';
    end if;
    if p ->> 'to' ~ c_date then
      v_to := ((p ->> 'to')::date + 1)::timestamp at time zone 'Asia/Tashkent';
    end if;
  exception when others then
    -- 2026-02-31 kabi mavjud bo'lmagan sana — filtrsiz
    v_from := null;
    v_to := null;
  end;
  if p ->> 'page' ~ '^\d{1,6}$' then v_page := greatest(1, (p ->> 'page')::integer); end if;
  if p ->> 'pageSize' ~ '^\d{1,4}$' then v_size := least(200, greatest(1, (p ->> 'pageSize')::integer)); end if;

  with visible as (
    select a.*
      from public.audit_logs a
     where a.organization_id = v_org
       and (v_from is null or a.created_at >= v_from)
       and (v_to is null or a.created_at < v_to)
       and (v_status = 'all' or a.status = v_status)
       and (v_category = 'all' or private.audit_category(a.action) = v_category)
       and (
         v_admin
         or a.actor_id = v_uid
         or (a.entity_id ~ c_uuid and (
               (a.entity_type = 'exam' and private.can_manage_exam(a.entity_id::uuid))
            or (a.entity_type = 'exam_attempt' and exists (
                  select 1 from public.exam_attempts t
                   where t.id = a.entity_id::uuid and private.can_manage_exam(t.exam_id)))
            or (a.entity_type = 'question_bank' and private.can_manage_bank(a.entity_id::uuid))
            or (a.entity_type = 'profile' and private.can_view_student(a.entity_id::uuid))
         ))
       )
  ),
  named as (
    select v.*, pr.full_name as actor_name, pr.login as actor_login
      from visible v
      left join public.profiles pr on pr.id = v.actor_id
     where v_q is null
        or position(lower(v_q) in lower(concat_ws(' ', pr.full_name, pr.login))) > 0
  ),
  counted as (
    select n.*, count(*) over () as total_count,
           row_number() over (order by n.created_at desc, n.id desc) as rn
      from named n
  )
  select jsonb_build_object(
           'page', v_page,
           'pageSize', v_size,
           'total', coalesce(max(c.total_count), 0),
           'isAdmin', v_admin,
           'rows', coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id,
               'createdAt', c.created_at,
               'action', c.action,
               'category', private.audit_category(c.action),
               'status', c.status,
               'actorId', c.actor_id,
               'actorName', c.actor_name,
               'actorLogin', c.actor_login,
               'actorRole', c.actor_role,
               'isMe', c.actor_id = v_uid,
               'entityType', c.entity_type,
               'entityId', c.entity_id,
               'metadata', c.metadata,
               'ip', case when v_admin then c.ip end
             ) order by c.rn) filter (where c.rn > (v_page - 1) * v_size and c.rn <= v_page * v_size),
             '[]'::jsonb)
         )
    into v_out
    from counted c;

  return v_out;
end;
$$;

revoke all on function private.audit_category(text) from public, anon, authenticated;
revoke all on function public.teacher_audit_log(jsonb) from public, anon;
grant execute on function public.teacher_audit_log(jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
