-- =====================================================================
-- EduTest Pro — 5-bosqich: test banki va fayldan import
--
--   * questions: fan (subject), matn hash'i (takroriy savollar), bankda noyob matn.
--   * Savolni yaratish/tahrirlash — bitta tranzaksiyada (savol + variantlar + kalit) save_question RPC.
--     SECURITY INVOKER: barcha yozuvlar foydalanuvchi RLS'i ostida; tuzilma bazada QAYTA tekshiriladi.
--   * Imtihonda ishlatilgan savolning variantlari/kaliti o'zgarmaydi (baholash kalitdan foydalanadi).
--   * Import: Storage (private bucket) → import_jobs (bosqich/phase) → import_job_items (ok/warning/error)
--     → preview → commit_import_job: BITTA tranzaksiyada bankka yozish (idempotent, qulf bilan).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Matn hash'i (ilovadagi features/questions/import/normalize.ts bilan AYNAN bir xil):
--    NFC → kichik harf → apostrof turlari → ' → bo'sh joylar bitta probelga → kesish → sha256 hex
-- ---------------------------------------------------------------------
create function private.question_text_hash(p_text text)
returns text
language sql
stable
parallel safe
set search_path = ''
as $$
  select encode(sha256(convert_to(
    btrim(regexp_replace(
      translate(lower(normalize(p_text, NFC)),
                chr(8216) || chr(8217) || chr(699) || chr(700) || chr(96) || chr(180) || chr(8242),
                repeat('''', 7)),
      '[' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(32) || chr(160) || chr(8199) || chr(8239) || ']+',
      ' ', 'g'), ' '),
    'UTF8')), 'hex')
$$;

-- ---------------------------------------------------------------------
-- 2. Savollar: fan, hash, bankda noyob matn
-- ---------------------------------------------------------------------
alter table public.questions
  add column subject   text check (char_length(subject) <= 200),
  add column text_hash text;

update public.questions set text_hash = private.question_text_hash(text);
-- Qiymatni har doim trigger qo'yadi; default faqat INSERT'da ustunni ixtiyoriy qilish uchun.
alter table public.questions alter column text_hash set default '', alter column text_hash set not null;

create function private.set_question_hash()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.text_hash := private.question_text_hash(new.text);
  return new;
end;
$$;

create trigger questions_set_hash
  before insert or update of text on public.questions
  for each row execute function private.set_question_hash();

create unique index questions_bank_text_key
  on public.questions (bank_id, text_hash) where deleted_at is null;
create index questions_bank_topic_idx on public.questions (bank_id, topic) where deleted_at is null;

-- ---------------------------------------------------------------------
-- 3. Import ishlari: bosqich, fayl turi, standart qiymatlar, OCR jarayoni
-- ---------------------------------------------------------------------
alter table public.import_jobs
  add column phase text not null default 'uploaded'
    check (phase in ('uploaded', 'parsing', 'ocr_required', 'ocr_processing', 'ready',
                     'committing', 'completed', 'failed', 'cancelled')),
  add column file_kind text check (file_kind in ('txt', 'csv', 'xlsx', 'docx', 'pdf')),
  add column file_size integer check (file_size between 0 and 10485760),
  add column defaults jsonb not null default '{}'::jsonb,
  add column meta jsonb not null default '{}'::jsonb,
  add column ocr_progress smallint check (ocr_progress between 0 and 100);

alter table public.import_job_items
  add column severity text not null default 'ok' check (severity in ('ok', 'warning', 'error')),
  add column issues   jsonb not null default '[]'::jsonb,
  add column source   text check (char_length(source) <= 50),
  add column text_hash text;

create index import_job_items_job_severity_idx on public.import_job_items (job_id, severity);

-- ---------------------------------------------------------------------
-- 4. Storage: yopiq bucket. storage.objects uchun policy YO'Q — faqat server (service_role)
--    imzolangan yuklash URL'ini beradi va faylni o'qiydi.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'question-imports', 'question-imports', false, 10485760,
  array[
    'text/plain', 'text/csv', 'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------
-- 5. Fan: o'qituvchi ham bank yaratishda fan tanlay oladi (subjects'ga faqat admin yozadi)
-- ---------------------------------------------------------------------
create function public.ensure_subject(p_org uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_id   uuid;
begin
  if not private.is_org_staff(p_org) then
    raise exception 'Ruxsat yo''q' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 100 then
    raise exception 'Fan nomi 1–100 belgi' using errcode = '22023';
  end if;
  select id into v_id from public.subjects
   where organization_id = p_org and lower(name) = lower(v_name) and deleted_at is null;
  if v_id is null then
    insert into public.subjects (organization_id, name) values (p_org, v_name)
    on conflict do nothing
    returning id into v_id;
    if v_id is null then  -- parallel so'rov yaratib ulgurdi
      select id into v_id from public.subjects
       where organization_id = p_org and lower(name) = lower(v_name) and deleted_at is null;
    end if;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Savol tuzilmasini tekshirish (import va qo'lda kiritish uchun yagona qoida)
--    payload: { text, type, options[], correct, subject, topic, difficulty, points }
-- ---------------------------------------------------------------------
create function private.question_payload_error(p jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text    text := btrim(coalesce(p ->> 'text', ''));
  v_type    text := coalesce(p ->> 'type', 'mcq');
  v_opts    jsonb := p -> 'options';
  v_n       integer;
  v_correct integer;
  v_points  numeric;
  i         integer;
begin
  if v_text = '' then return 'Savol matni bo''sh'; end if;
  if char_length(v_text) > 5000 then return 'Savol matni 5000 belgidan uzun'; end if;
  if v_type not in ('mcq', 'true_false') then return 'Savol turi noto''g''ri'; end if;
  if jsonb_typeof(v_opts) is distinct from 'array' then return 'Variantlar yo''q'; end if;
  v_n := jsonb_array_length(v_opts);
  if v_n < 2 then return 'Variant yetishmaydi (kamida 2 ta)'; end if;
  if v_n > 5 then return 'Variantlar juda ko''p (ko''pi bilan 5 ta)'; end if;
  if v_type = 'true_false' and v_n <> 2 then return 'To''g''ri/Noto''g''ri savolda 2 ta variant bo''ladi'; end if;
  for i in 0 .. v_n - 1 loop
    if jsonb_typeof(v_opts -> i) is distinct from 'string' or btrim(v_opts ->> i) = '' then
      return format('%s varianti bo''sh', chr(65 + i));
    end if;
    if char_length(v_opts ->> i) > 2000 then return format('%s varianti juda uzun', chr(65 + i)); end if;
  end loop;
  if jsonb_typeof(p -> 'correct') is distinct from 'number' then return 'To''g''ri javob topilmadi'; end if;
  v_correct := (p ->> 'correct')::integer;
  if v_correct < 0 or v_correct >= v_n then return 'To''g''ri javob variantlar orasida yo''q'; end if;
  if coalesce(p ->> 'difficulty', 'medium') not in ('easy', 'medium', 'hard') then return 'Qiyinlik noto''g''ri'; end if;
  v_points := coalesce((p ->> 'points')::numeric, 1);
  if v_points <= 0 or v_points > 100 then return 'Ball 0 dan katta va 100 dan oshmasin'; end if;
  if char_length(coalesce(p ->> 'subject', '')) > 200 or char_length(coalesce(p ->> 'topic', '')) > 200 then
    return 'Fan/mavzu 200 belgidan oshmasin';
  end if;
  return null;
exception when invalid_text_representation or numeric_value_out_of_range then
  return 'Ma''lumot formati noto''g''ri';
end;
$$;

-- Savol imtihon urinishida ishlatilganmi? SECURITY DEFINER: chaqiruvchi urinishlarni RLS tufayli
-- ko'rmasa ham (masalan, savolni boshqa o'qituvchi o'z imtihonida ishlatgan) to'g'ri javob beradi.
create function private.question_in_use(p_question uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.attempt_questions aq where aq.question_id = p_question)
$$;

-- UI uchun: faqat savolni boshqara oladigan foydalanuvchiga javob beradi.
create function public.question_in_use(p_question uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_manage_question(p_question) and private.question_in_use(p_question)
$$;

-- Savolni (variantlar va kalit bilan) qo'shish. SECURITY INVOKER — RLS amal qiladi.
create function private.insert_question(p_bank uuid, p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_qid uuid;
  v_correct_id uuid;
  i integer;
  v_oid uuid;
begin
  insert into public.questions (bank_id, type, difficulty, text, subject, topic, points)
  values (
    p_bank,
    (p ->> 'type')::public.question_type,
    coalesce(p ->> 'difficulty', 'medium')::public.difficulty,
    btrim(p ->> 'text'),
    nullif(btrim(coalesce(p ->> 'subject', '')), ''),
    nullif(btrim(coalesce(p ->> 'topic', '')), ''),
    coalesce((p ->> 'points')::numeric, 1)
  )
  returning id into v_qid;

  for i in 0 .. jsonb_array_length(p -> 'options') - 1 loop
    insert into public.question_options (question_id, position, text)
    values (v_qid, i + 1, btrim(p -> 'options' ->> i))
    returning id into v_oid;
    if i = (p ->> 'correct')::integer then v_correct_id := v_oid; end if;
  end loop;

  insert into public.question_answer_keys (question_id, correct_option_id) values (v_qid, v_correct_id);
  return v_qid;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Savolni yaratish / tahrirlash (bitta tranzaksiya)
-- ---------------------------------------------------------------------
create function public.save_question(p_bank uuid, p_payload jsonb, p_question uuid default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_err     text := private.question_payload_error(p_payload);
  v_q       public.questions%rowtype;
  v_old     jsonb;
  v_new     jsonb;
  v_in_use  boolean;
  v_correct_id uuid;
  v_oid     uuid;
  i         integer;
begin
  if v_err is not null then
    raise exception '%', v_err using errcode = '22023', hint = 'invalid_question';
  end if;
  if not private.can_manage_bank(p_bank) then
    raise exception 'Bank topilmadi' using errcode = '42501', hint = 'bank_forbidden';
  end if;

  if p_question is null then
    return private.insert_question(p_bank, p_payload);
  end if;

  select * into v_q from public.questions where id = p_question and bank_id = p_bank and deleted_at is null for update;
  if not found then
    raise exception 'Savol topilmadi' using errcode = '42501', hint = 'question_forbidden';
  end if;

  -- Joriy variantlar va to'g'ri javob (solishtirish uchun)
  select jsonb_build_object(
           'type', v_q.type,
           'options', coalesce(jsonb_agg(o.text order by o.position), '[]'::jsonb),
           'correct', (select o2.position - 1 from public.question_answer_keys k
                         join public.question_options o2 on o2.id = k.correct_option_id
                        where k.question_id = v_q.id))
    into v_old
  from public.question_options o where o.question_id = v_q.id;
  v_new := jsonb_build_object(
    'type', p_payload ->> 'type',
    'options', (select jsonb_agg(btrim(x)) from jsonb_array_elements_text(p_payload -> 'options') x),
    'correct', (p_payload ->> 'correct')::integer);

  v_in_use := private.question_in_use(v_q.id);
  if v_in_use and v_old is distinct from v_new then
    raise exception 'Savol imtihonda ishlatilgan — variantlar va to''g''ri javobni o''zgartirib bo''lmaydi'
      using errcode = 'P0001', hint = 'question_in_use';
  end if;

  update public.questions
     set type = (p_payload ->> 'type')::public.question_type,
         difficulty = coalesce(p_payload ->> 'difficulty', 'medium')::public.difficulty,
         text = btrim(p_payload ->> 'text'),
         subject = nullif(btrim(coalesce(p_payload ->> 'subject', '')), ''),
         topic = nullif(btrim(coalesce(p_payload ->> 'topic', '')), ''),
         points = coalesce((p_payload ->> 'points')::numeric, 1)
   where id = v_q.id;

  if v_old is distinct from v_new then
    delete from public.question_options where question_id = v_q.id; -- kalit ham CASCADE bilan
    for i in 0 .. jsonb_array_length(p_payload -> 'options') - 1 loop
      insert into public.question_options (question_id, position, text)
      values (v_q.id, i + 1, btrim(p_payload -> 'options' ->> i))
      returning id into v_oid;
      if i = (p_payload ->> 'correct')::integer then v_correct_id := v_oid; end if;
    end loop;
    insert into public.question_answer_keys (question_id, correct_option_id) values (v_q.id, v_correct_id);
  end if;

  return v_q.id;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Ommaviy amallar: o'chirish (soft), qiyinlik, ball, mavzu, fan
-- ---------------------------------------------------------------------
create function public.bulk_update_questions(p_bank uuid, p_ids uuid[], p_action text, p_value text default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not private.can_manage_bank(p_bank) then
    raise exception 'Bank topilmadi' using errcode = '42501', hint = 'bank_forbidden';
  end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 500 then
    raise exception 'Savollar soni 1..500' using errcode = '22023';
  end if;

  case p_action
    when 'delete' then
      update public.questions set deleted_at = now()
       where bank_id = p_bank and id = any (p_ids) and deleted_at is null;
    when 'difficulty' then
      if p_value not in ('easy', 'medium', 'hard') then
        raise exception 'Qiyinlik noto''g''ri' using errcode = '22023';
      end if;
      update public.questions set difficulty = p_value::public.difficulty
       where bank_id = p_bank and id = any (p_ids) and deleted_at is null;
    when 'points' then
      if p_value !~ '^\d{1,3}(\.\d{1,2})?$' or p_value::numeric <= 0 or p_value::numeric > 100 then
        raise exception 'Ball noto''g''ri' using errcode = '22023';
      end if;
      update public.questions set points = p_value::numeric
       where bank_id = p_bank and id = any (p_ids) and deleted_at is null;
    when 'topic' then
      if char_length(coalesce(p_value, '')) > 200 then raise exception 'Mavzu juda uzun' using errcode = '22023'; end if;
      update public.questions set topic = nullif(btrim(coalesce(p_value, '')), '')
       where bank_id = p_bank and id = any (p_ids) and deleted_at is null;
    when 'subject' then
      if char_length(coalesce(p_value, '')) > 200 then raise exception 'Fan juda uzun' using errcode = '22023'; end if;
      update public.questions set subject = nullif(btrim(coalesce(p_value, '')), '')
       where bank_id = p_bank and id = any (p_ids) and deleted_at is null;
    else
      raise exception 'Noma''lum amal: %', p_action using errcode = '22023';
  end case;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Bankni soft delete (RLS orqali emas: o'chirilgan qator SELECT policy'dan o'tmaydi).
--    auth.uid() bilan tekshiriladi — foydalanuvchi o'z sessiyasi bilan chaqiradi.
-- ---------------------------------------------------------------------
create function public.soft_delete_bank(p_bank uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b public.question_banks%rowtype;
begin
  select * into v_b from public.question_banks where id = p_bank for update;
  if not found or not (
       (v_b.owner_id = (select auth.uid()) and private.is_org_staff(v_b.organization_id))
       or private.is_org_admin(v_b.organization_id)) then
    raise exception 'Bank topilmadi' using errcode = '42501', hint = 'bank_forbidden';
  end if;
  if v_b.deleted_at is not null then
    return false;
  end if;
  if exists (select 1 from public.exams e where e.bank_id = p_bank and e.deleted_at is null) then
    raise exception 'Bank imtihonda ishlatilgan' using errcode = 'P0001', hint = 'bank_in_use';
  end if;
  update public.question_banks set deleted_at = now() where id = p_bank;
  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Importni tasdiqlash: BITTA tranzaksiyada bankka yozish.
--     - ish qatori qulflanadi (FOR UPDATE): parallel ikkinchi chaqiruv kutadi va "already" oladi;
--     - xatoli (error) qatorlar o'tkazib yuboriladi, qolganlari bazada QAYTA tekshiriladi;
--     - bankda allaqachon bor savol — o'tkazib yuboriladi (butun import buzilmaydi).
-- ---------------------------------------------------------------------
create function public.commit_import_job(p_job uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job      public.import_jobs%rowtype;
  v_item     record;
  v_err      text;
  v_qid      uuid;
  v_imported integer := 0;
  v_skipped  integer := 0;
begin
  select * into v_job from public.import_jobs where id = p_job for update;
  if not found then
    raise exception 'Import topilmadi' using errcode = '42501', hint = 'job_forbidden';
  end if;
  if v_job.phase = 'completed' then
    return jsonb_build_object('imported', v_job.imported_items, 'skipped', v_job.failed_items, 'already', true);
  end if;
  if v_job.phase <> 'ready' then
    raise exception 'Import tasdiqlashga tayyor emas (%)', v_job.phase using errcode = '55000', hint = 'job_not_ready';
  end if;
  if not private.can_manage_bank(v_job.bank_id) then
    raise exception 'Bank topilmadi' using errcode = '42501', hint = 'bank_forbidden';
  end if;

  for v_item in
    select id, payload, severity from public.import_job_items
     where job_id = p_job and status = 'pending'
     order by row_no
  loop
    if v_item.severity = 'error' then
      update public.import_job_items set status = 'skipped' where id = v_item.id;
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_err := private.question_payload_error(v_item.payload);
    if v_err is null and exists (
      select 1 from public.questions q
       where q.bank_id = v_job.bank_id and q.deleted_at is null
         and q.text_hash = private.question_text_hash(v_item.payload ->> 'text')) then
      v_err := 'Takroriy savol: bankda allaqachon bor';
    end if;
    if v_err is not null then
      update public.import_job_items set status = 'failed', error = v_err where id = v_item.id;
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_qid := private.insert_question(v_job.bank_id, v_item.payload);
    update public.import_job_items set status = 'imported', question_id = v_qid where id = v_item.id;
    v_imported := v_imported + 1;
  end loop;

  update public.import_jobs
     set phase = 'completed', status = 'completed',
         imported_items = v_imported, failed_items = v_skipped,
         finished_at = now()
   where id = p_job;

  return jsonb_build_object('imported', v_imported, 'skipped', v_skipped, 'already', false);
end;
$$;

-- ---------------------------------------------------------------------
-- 11. Ro'yxatlar (SECURITY INVOKER — RLS amal qiladi)
-- ---------------------------------------------------------------------
create function public.list_banks(p_search text default null, p_limit integer default 20, p_offset integer default 0)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with base as (
    select b.id, b.title, b.description, b.updated_at, s.name as subject, p.full_name as owner_name,
           (select count(*) from public.questions q where q.bank_id = b.id and q.deleted_at is null) as questions
    from public.question_banks b
    left join public.subjects s on s.id = b.subject_id
    left join public.profiles p on p.id = b.owner_id
    where b.deleted_at is null
      and (nullif(btrim(p_search), '') is null
           or position(lower(btrim(p_search)) in lower(b.title || ' ' || coalesce(s.name, ''))) > 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'title', title, 'description', description, 'subject', subject,
        'ownerName', owner_name, 'questions', questions, 'updatedAt', updated_at
      ) order by updated_at desc, title)
      from (select * from base order by updated_at desc, title
            limit least(greatest(coalesce(p_limit, 20), 1), 100)
            offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb)
  )
$$;

create function public.list_questions(
  p_bank uuid,
  p_search text default null,
  p_type text default null,
  p_difficulty text default null,
  p_topic text default null,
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
    select q.id, q.type, q.difficulty, q.text, q.subject, q.topic, q.points, q.created_at,
           private.question_in_use(q.id) as in_use
    from public.questions q
    where q.bank_id = p_bank and q.deleted_at is null
      and (nullif(btrim(p_search), '') is null
           or position(lower(btrim(p_search)) in lower(q.text)) > 0)
      and (p_type is null or q.type::text = p_type)
      and (p_difficulty is null or q.difficulty::text = p_difficulty)
      and (p_topic is null or q.topic = p_topic)
  ),
  page as (
    select * from base order by created_at, id
    limit least(greatest(coalesce(p_limit, 20), 1), 200)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'topics', coalesce((
      select jsonb_agg(t order by t) from (
        select distinct q.topic as t from public.questions q
         where q.bank_id = p_bank and q.deleted_at is null and q.topic is not null) tt), '[]'::jsonb),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pg.id, 'type', pg.type, 'difficulty', pg.difficulty, 'text', pg.text,
        'subject', pg.subject, 'topic', pg.topic, 'points', pg.points, 'inUse', pg.in_use,
        'options', (select coalesce(jsonb_agg(o.text order by o.position), '[]'::jsonb)
                      from public.question_options o where o.question_id = pg.id),
        'correct', (select o.position - 1 from public.question_answer_keys k
                      join public.question_options o on o.id = k.correct_option_id
                     where k.question_id = pg.id)
      ) order by pg.created_at, pg.id)
      from page pg), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- 12. Huquqlar
-- ---------------------------------------------------------------------
revoke all on function private.question_text_hash(text) from public, anon;
revoke all on function private.set_question_hash() from public, anon;
revoke all on function private.question_payload_error(jsonb) from public, anon;
revoke all on function private.insert_question(uuid, jsonb) from public, anon;
revoke all on function private.question_in_use(uuid) from public, anon;
revoke all on function public.question_in_use(uuid) from public, anon;
grant execute on function private.question_in_use(uuid) to authenticated, service_role;
grant execute on function public.question_in_use(uuid) to authenticated;
grant execute on function private.question_text_hash(text) to authenticated, service_role;
grant execute on function private.question_payload_error(jsonb) to authenticated, service_role;
grant execute on function private.insert_question(uuid, jsonb) to authenticated, service_role;

revoke all on function public.ensure_subject(uuid, text) from public, anon;
revoke all on function public.save_question(uuid, jsonb, uuid) from public, anon;
revoke all on function public.bulk_update_questions(uuid, uuid[], text, text) from public, anon;
revoke all on function public.soft_delete_bank(uuid) from public, anon;
revoke all on function public.commit_import_job(uuid) from public, anon;
revoke all on function public.list_banks(text, integer, integer) from public, anon;
revoke all on function public.list_questions(uuid, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.ensure_subject(uuid, text) to authenticated;
grant execute on function public.save_question(uuid, jsonb, uuid) to authenticated;
grant execute on function public.bulk_update_questions(uuid, uuid[], text, text) to authenticated;
grant execute on function public.soft_delete_bank(uuid) to authenticated;
grant execute on function public.commit_import_job(uuid) to authenticated;
grant execute on function public.list_banks(text, integer, integer) to authenticated;
grant execute on function public.list_questions(uuid, text, text, text, text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
