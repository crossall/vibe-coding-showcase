-- =====================================================================
--  VIBE CODING SHOWCASE · Supabase 설정 스크립트
--  사용법: Supabase 대시보드 → SQL Editor → 이 파일 전체를 붙여넣고 Run.
--  실행 전에 맨 아래 "진행자 코드" 한 줄을 반드시 바꿔 주세요.
--  다시 실행해도 기존 평가 데이터는 지워지지 않습니다.
--
--  설계: 테이블은 RLS로 완전히 잠그고, 브라우저는 아래 vc_* 함수(RPC)로만
--  데이터를 읽고 씁니다. 예상 가능한 오류는 예외 대신 {"error":"코드"}로
--  돌려줍니다(예외를 던지면 실패 횟수 기록까지 롤백되기 때문).
--
--  공개 범위: 받은 점수·한줄평은 발표자 본인(익명)과 진행자만, 순위·평균은
--  진행자가 결과를 공개한 뒤 상위권과 전체 평균(소수 1자리)만 공개합니다.
--  처음 입장(이름 선점)과 게스트 등록에는 무대 화면에 표시되는 입장 코드가 필요합니다.
-- =====================================================================

-- ---------- 테이블 ----------------------------------------------------
create table if not exists vc_participants (
  id              integer primary key,
  name            text not null unique,
  role            text not null check (role in ('presenter', 'guest')),
  pin_salt        text,
  pin_hash        text,
  token           text unique,
  failed_attempts integer not null default 0,
  locked_until    timestamptz,
  rx_window_start timestamptz,
  rx_window_count integer not null default 0,
  joined_at       timestamptz
);

create sequence if not exists vc_guest_id_seq start 1001;

create table if not exists vc_evaluations (
  evaluator_id integer not null references vc_participants (id) on delete cascade,
  project_id   integer not null references vc_participants (id) on delete cascade,
  s1 smallint not null check (s1 between 1 and 5),
  s2 smallint not null check (s2 between 1 and 5),
  s3 smallint not null check (s3 between 1 and 5),
  s4 smallint not null check (s4 between 1 and 5),
  s5 smallint not null check (s5 between 1 and 5),
  comment    text not null default '' check (char_length(comment) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (evaluator_id, project_id),
  check (evaluator_id <> project_id)
);

create index if not exists vc_evaluations_project_idx on vc_evaluations (project_id);

create table if not exists vc_reactions (
  project_id integer not null references vc_participants (id) on delete cascade,
  emoji      text not null,
  count      integer not null default 0,
  primary key (project_id, emoji)
);

create table if not exists vc_app_state (
  id                 boolean primary key default true check (id),
  current_project_id integer references vc_participants (id) on delete set null,
  last_project_id    integer references vc_participants (id) on delete set null,
  timer_ends_at      timestamptz,
  timer_seconds      integer,
  results_open       boolean not null default false,
  join_code          text,
  admin_salt         text,
  admin_hash         text
);

alter table vc_app_state add column if not exists join_code text;
alter table vc_app_state add column if not exists last_project_id integer references vc_participants (id) on delete set null;

insert into vc_app_state (id) values (true) on conflict (id) do nothing;

alter table vc_participants enable row level security;
alter table vc_evaluations  enable row level security;
alter table vc_reactions    enable row level security;
alter table vc_app_state    enable row level security;

revoke all on vc_participants, vc_evaluations, vc_reactions, vc_app_state from anon, authenticated;
revoke all on sequence vc_guest_id_seq from anon, authenticated;

-- ---------- 내부 도우미 (브라우저에서 호출 불가) ------------------------
create or replace function vc_hash(p_secret text, p_salt text)
returns text language sql immutable as $$
  select encode(sha256(convert_to(p_salt || ':' || p_secret, 'UTF8')), 'hex')
$$;

create or replace function vc_err(p_code text)
returns json language sql immutable as $$
  select json_build_object('error', p_code)
$$;

-- 아주 긴 입력은 정규식에 넣기 전에 잘라 둔다(길이 검사는 호출한 쪽에서 한다).
create or replace function vc_clean(p_text text)
returns text language sql immutable as $$
  select btrim(regexp_replace(left(coalesce(p_text, ''), 1000), '\s+', ' ', 'g'))
$$;

-- 진행자 코드 확인. 잠금을 두지 않는다: 잠금을 두면 누구나 일부러 틀려서 진행자를
-- 막아 버릴 수 있기 때문. 대신 vc_set_admin_code가 10자 이상의 코드를 요구한다.
create or replace function vc_admin_ok(p_code text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select s.admin_hash is not null and p_code is not null and s.admin_hash = vc_hash(p_code, s.admin_salt)
      from vc_app_state s where s.id
  ), false)
$$;

-- 무작위 6자리 숫자 입장 코드
create or replace function vc_new_join_code()
returns text language sql volatile as $$
  select lpad(((('x' || substr(md5(gen_random_uuid()::text), 1, 12))::bit(48)::bigint) % 1000000)::text, 6, '0')
$$;

-- 입장 코드가 꺼져 있거나(null) 맞으면 true
create or replace function vc_join_code_ok(p_join_code text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select s.join_code is null or s.join_code = btrim(coalesce(p_join_code, ''))
                     from vc_app_state s where s.id), false)
$$;

update vc_app_state set join_code = vc_new_join_code() where id and join_code is null;

-- SQL Editor에서만 실행: 진행자 코드를 정한다.
create or replace function vc_set_admin_code(p_code text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_salt text := gen_random_uuid()::text;
begin
  if p_code is null or char_length(p_code) < 10 or p_code like '%여기에%' then
    raise exception '진행자 코드를 10자 이상으로 직접 정해 주세요 (스크립트 맨 아래 줄).';
  end if;
  update vc_app_state set admin_salt = v_salt, admin_hash = vc_hash(p_code, v_salt) where id;
  return '진행자 코드가 설정되었습니다.';
end $$;

-- ---------- 입장 -------------------------------------------------------
-- 명단에 있는 이름은 처음 입장할 때 입장 코드와 함께 PIN을 정하고, 이후에는 PIN으로 확인한다.
-- 명단에 없는 이름은 p_guest = true 이고 입장 코드가 맞을 때만 게스트로 새로 만든다.
drop function if exists vc_join(text, text, boolean);

create or replace function vc_join(p_name text, p_pin text, p_guest boolean default false, p_join_code text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := vc_clean(p_name);
  v_p    vc_participants%rowtype;
  v_salt text := gen_random_uuid()::text;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 20 then return vc_err('VC_INVALID_NAME'); end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then return vc_err('VC_INVALID_PIN_FORMAT'); end if;

  select * into v_p from vc_participants where name = v_name for update;

  if not found then
    if not coalesce(p_guest, false) then return vc_err('VC_UNKNOWN_NAME'); end if;
    if not vc_join_code_ok(p_join_code) then return vc_err('VC_JOIN_CODE'); end if;
    if (select count(*) from vc_participants where role = 'guest') >= 60 then return vc_err('VC_GUEST_LIMIT'); end if;
    begin
      insert into vc_participants (id, name, role, pin_salt, pin_hash, token, joined_at)
      values (nextval('vc_guest_id_seq'), v_name, 'guest', v_salt, vc_hash(p_pin, v_salt), gen_random_uuid()::text, now())
      returning * into v_p;
    exception when unique_violation then
      return vc_err('VC_NAME_TAKEN'); -- 같은 이름의 게스트가 동시에 만들어진 경우
    end;
  elsif v_p.pin_hash is null then
    if not vc_join_code_ok(p_join_code) then return vc_err('VC_JOIN_CODE'); end if;
    update vc_participants
       set pin_salt = v_salt, pin_hash = vc_hash(p_pin, v_salt), token = gen_random_uuid()::text,
           joined_at = now(), failed_attempts = 0, locked_until = null
     where id = v_p.id
    returning * into v_p;
  else
    if v_p.locked_until is not null and v_p.locked_until > now() then return vc_err('VC_LOCKED'); end if;
    if v_p.pin_hash <> vc_hash(p_pin, v_p.pin_salt) then
      update vc_participants
         set failed_attempts = case when failed_attempts + 1 >= 5 then 0 else failed_attempts + 1 end,
             locked_until = case when failed_attempts + 1 >= 5 then now() + interval '1 minute' else null end
       where id = v_p.id;
      return vc_err('VC_WRONG_PIN');
    end if;
    update vc_participants set failed_attempts = 0, locked_until = null where id = v_p.id;
  end if;

  return json_build_object(
    'token', v_p.token,
    'participant', json_build_object('id', v_p.id, 'name', v_p.name, 'role', v_p.role)
  );
end $$;

create or replace function vc_me(p_token text)
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_me vc_participants%rowtype;
begin
  select * into v_me from vc_participants where token = p_token and p_token is not null;
  if not found then return vc_err('VC_AUTH'); end if;
  return json_build_object('id', v_me.id, 'name', v_me.name, 'role', v_me.role);
end $$;

-- ---------- 현장 상태 (누구나, 3초마다 호출) ----------------------------
create or replace function vc_get_state()
returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'currentProjectId', s.current_project_id,
    'lastProjectId', s.last_project_id,
    'timerEndsAt', s.timer_ends_at,
    'timerSeconds', s.timer_seconds,
    'resultsOpen', s.results_open,
    'serverNow', now(),
    'evalCounts', coalesce((
      select json_object_agg(t.project_id, t.n)
        from (select project_id, count(*) as n from vc_evaluations group by project_id) t
    ), '{}'::json),
    'reactions', coalesce((
      select json_object_agg(r.emoji, r.count) from vc_reactions r where r.project_id = s.current_project_id
    ), '{}'::json),
    'joinedCount', (select count(*) from vc_participants where pin_hash is not null),
    'evaluationCount', (select count(*) from vc_evaluations)
  )
  from vc_app_state s
$$;

-- ---------- 평가 -------------------------------------------------------
create or replace function vc_submit_evaluation(p_token text, p_project_id integer, p_scores integer[], p_comment text default '')
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me      vc_participants%rowtype;
  v_comment text := vc_clean(p_comment);
  v_updated boolean;
begin
  select * into v_me from vc_participants where token = p_token and p_token is not null;
  if not found then return vc_err('VC_AUTH'); end if;
  if not exists (select 1 from vc_participants where id = p_project_id and role = 'presenter') then
    return vc_err('VC_UNKNOWN_PROJECT');
  end if;
  if v_me.id = p_project_id then return vc_err('VC_SELF_EVALUATION'); end if;
  if p_scores is null or array_ndims(p_scores) <> 1 or cardinality(p_scores) <> 5
     or exists (select 1 from unnest(p_scores) s where s is null or s < 1 or s > 5) then
    return vc_err('VC_INVALID_SCORES');
  end if;
  if char_length(v_comment) > 100 then return vc_err('VC_COMMENT_TOO_LONG'); end if;

  insert into vc_evaluations (evaluator_id, project_id, s1, s2, s3, s4, s5, comment)
  values (v_me.id, p_project_id, p_scores[1], p_scores[2], p_scores[3], p_scores[4], p_scores[5], v_comment)
  on conflict (evaluator_id, project_id) do update
     set s1 = excluded.s1, s2 = excluded.s2, s3 = excluded.s3, s4 = excluded.s4, s5 = excluded.s5,
         comment = excluded.comment, updated_at = now()
  returning (xmax <> 0) into v_updated;

  return json_build_object('ok', true, 'updated', v_updated);
end $$;

create or replace function vc_my_evaluations(p_token text)
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_me vc_participants%rowtype;
begin
  select * into v_me from vc_participants where token = p_token and p_token is not null;
  if not found then return vc_err('VC_AUTH'); end if;
  return coalesce((
    select json_agg(json_build_object(
      'projectId', e.project_id,
      'scores', json_build_array(e.s1, e.s2, e.s3, e.s4, e.s5),
      'comment', e.comment,
      'updatedAt', e.updated_at
    ) order by e.project_id)
    from vc_evaluations e where e.evaluator_id = v_me.id
  ), '[]'::json);
end $$;

-- ---------- 리액션 (10초에 40번까지) ------------------------------------
create or replace function vc_send_reaction(p_token text, p_project_id integer, p_emoji text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me vc_participants%rowtype;
begin
  select * into v_me from vc_participants where token = p_token and p_token is not null for update;
  if not found then return vc_err('VC_AUTH'); end if;
  if p_emoji is null or p_emoji not in ('👏', '🔥', '😍', '💡', '🤯') then return vc_err('VC_INVALID_REACTION'); end if;
  if not exists (select 1 from vc_participants where id = p_project_id and role = 'presenter') then
    return vc_err('VC_UNKNOWN_PROJECT');
  end if;

  if v_me.rx_window_start is null or v_me.rx_window_start < now() - interval '10 seconds' then
    update vc_participants set rx_window_start = now(), rx_window_count = 1 where id = v_me.id;
  elsif v_me.rx_window_count >= 40 then
    return vc_err('VC_RATE_LIMITED');
  else
    update vc_participants set rx_window_count = rx_window_count + 1 where id = v_me.id;
  end if;

  insert into vc_reactions (project_id, emoji, count) values (p_project_id, p_emoji, 1)
  on conflict (project_id, emoji) do update set count = vc_reactions.count + 1;
  return json_build_object('ok', true);
end $$;

-- ---------- 내 리포트 (본인만, 평가자는 익명) ----------------------------
create or replace function vc_my_report(p_token text)
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_me vc_participants%rowtype;
begin
  select * into v_me from vc_participants where token = p_token and p_token is not null;
  if not found then return vc_err('VC_AUTH'); end if;
  if v_me.role <> 'presenter' then return vc_err('VC_NO_PROJECT'); end if;
  -- 평가자를 추측할 수 없도록 내용 기준으로 정렬한다.
  -- 전체 평균은 결과 공개 뒤에만, 소수 1자리로 준다(공개 전 개별 점수 역산 방지).
  return json_build_object(
    'projectId', v_me.id,
    'received', coalesce((
      select json_agg(json_build_object(
        'scores', json_build_array(e.s1, e.s2, e.s3, e.s4, e.s5), 'comment', e.comment
      ) order by e.comment, e.s1, e.s2, e.s3, e.s4, e.s5)
      from vc_evaluations e where e.project_id = v_me.id
    ), '[]'::json),
    'classAvg', case when (select results_open from vc_app_state where id) then (
      select json_build_array(round(avg(s1), 1), round(avg(s2), 1), round(avg(s3), 1), round(avg(s4), 1), round(avg(s5), 1))
        from vc_evaluations
    ) end
  );
end $$;

-- ---------- 대시보드 (누구나; 점수는 결과 공개 후에만, 상위권만) ----------
-- 평가를 3건 이상 받은 발표만 순위에 넣는다(한 사람의 점수가 그대로 드러나지 않도록).
create or replace function vc_dashboard()
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_open   boolean;
  v_min    constant integer := 3;
  v_base   json;
  v_result json;
begin
  select results_open into v_open from vc_app_state where id;
  select json_build_object(
    'resultsOpen', v_open,
    'evaluationCount', (select count(*) from vc_evaluations),
    'evaluatorCount', (select count(distinct evaluator_id) from vc_evaluations),
    'joinedCount', (select count(*) from vc_participants where pin_hash is not null),
    'projectCount', (select count(*) from vc_participants where role = 'presenter')
  ) into v_base;
  if not v_open then return v_base; end if;

  with per as (
    select project_id, count(*) as n,
           avg(s1) as a1, avg(s2) as a2, avg(s3) as a3, avg(s4) as a4, avg(s5) as a5,
           avg((s1 + s2 + s3 + s4 + s5) / 5.0) as overall
      from vc_evaluations group by project_id having count(*) >= v_min
  ), overall_ranked as (
    select project_id, n, overall, rank() over (order by overall desc) as rnk,
           row_number() over (order by overall desc, n desc, project_id) as pos
      from per
  ), unpivot as (
    select p.project_id, p.n, c.k, c.v from per p
     cross join lateral (values (1, p.a1), (2, p.a2), (3, p.a3), (4, p.a4), (5, p.a5)) as c (k, v)
  ), crit_ranked as (
    select project_id, n, k, v, rank() over (partition by k order by v desc) as rnk,
           row_number() over (partition by k order by v desc, n desc, project_id) as pos
      from unpivot
  )
  select json_build_object(
    'minCount', v_min,
    'classAvg', (select json_build_array(round(avg(s1), 1), round(avg(s2), 1), round(avg(s3), 1), round(avg(s4), 1), round(avg(s5), 1))
                   from vc_evaluations),
    'topOverall', coalesce((
      select json_agg(json_build_object('projectId', project_id, 'value', overall, 'count', n, 'rank', rnk) order by pos)
        from overall_ranked where pos <= 5
    ), '[]'::json),
    'topByCriterion', (
      select json_agg(coalesce(tops.list, '[]'::json) order by k.k)
        from generate_series(1, 5) as k (k)
        left join lateral (
          select json_agg(json_build_object('projectId', project_id, 'value', v, 'count', n, 'rank', rnk) order by pos) as list
            from crit_ranked c where c.k = k.k and c.pos <= 3
        ) tops on true
    )
  ) into v_result;

  return (v_base::jsonb || v_result::jsonb)::json;
end $$;

-- ---------- 진행자 기능 (진행자 코드 필요) -------------------------------
create or replace function vc_admin_verify(p_code text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  return json_build_object('ok', true, 'joinCode', (select join_code from vc_app_state where id));
end $$;

-- 입장 코드를 새로 만들거나(p_enabled = true) 끈다(false: 누구나 이름만으로 처음 입장 가능).
create or replace function vc_admin_set_join_code(p_code text, p_enabled boolean)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_join text := case when coalesce(p_enabled, true) then vc_new_join_code() end;
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  update vc_app_state set join_code = v_join where id;
  return json_build_object('ok', true, 'joinCode', v_join);
end $$;

create or replace function vc_admin_set_current(p_code text, p_project_id integer)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  if p_project_id is not null
     and not exists (select 1 from vc_participants where id = p_project_id and role = 'presenter') then
    return vc_err('VC_UNKNOWN_PROJECT');
  end if;
  -- last_project_id: 대기 화면으로 돌려도 어디까지 발표했는지 기억한다.
  update vc_app_state
     set current_project_id = p_project_id, last_project_id = coalesce(p_project_id, last_project_id),
         timer_ends_at = null, timer_seconds = null
   where id;
  return json_build_object('ok', true);
end $$;

create or replace function vc_admin_set_timer(p_code text, p_seconds integer)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  if p_seconds is null or p_seconds <= 0 then
    update vc_app_state set timer_ends_at = null, timer_seconds = null where id;
  elsif p_seconds > 3600 then
    return vc_err('VC_INVALID_TIMER');
  else
    update vc_app_state
       set timer_ends_at = now() + make_interval(secs => p_seconds), timer_seconds = p_seconds
     where id;
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function vc_admin_set_results_open(p_code text, p_open boolean)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  update vc_app_state set results_open = coalesce(p_open, false) where id;
  return json_build_object('ok', true);
end $$;

create or replace function vc_admin_get_all(p_code text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  return json_build_object(
    'participants', coalesce((
      select json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'role', p.role, 'joined', p.pin_hash is not null
      ) order by p.id) from vc_participants p
    ), '[]'::json),
    'evaluations', coalesce((
      select json_agg(json_build_object(
        'evaluatorId', e.evaluator_id, 'projectId', e.project_id,
        'scores', json_build_array(e.s1, e.s2, e.s3, e.s4, e.s5),
        'comment', e.comment, 'updatedAt', e.updated_at
      ) order by e.project_id, e.evaluator_id) from vc_evaluations e
    ), '[]'::json)
  );
end $$;

-- PIN을 잊었거나 다른 사람이 먼저 이름을 써 버린 경우: PIN과 로그인 상태를 초기화한다.
create or replace function vc_admin_reset_pin(p_code text, p_participant_id integer)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  update vc_participants
     set pin_salt = null, pin_hash = null, token = null, failed_attempts = 0, locked_until = null, joined_at = null
   where id = p_participant_id;
  if not found then return vc_err('VC_UNKNOWN_PARTICIPANT'); end if;
  return json_build_object('ok', true);
end $$;

-- 게스트 한 명을 지운다(그 사람이 남긴 평가도 함께 지워진다).
create or replace function vc_admin_remove_guest(p_code text, p_participant_id integer)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  delete from vc_participants where id = p_participant_id and role = 'guest';
  if not found then return vc_err('VC_UNKNOWN_PARTICIPANT'); end if;
  return json_build_object('ok', true);
end $$;

-- 리허설 뒤 초기화. 'evaluations' = 평가·리액션·진행 상태만, 'all' = 입장 정보와 게스트까지.
create or replace function vc_admin_reset_data(p_code text, p_scope text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not vc_admin_ok(p_code) then return vc_err('VC_ADMIN_DENIED'); end if;
  if p_scope is null or p_scope not in ('evaluations', 'all') then return vc_err('VC_INVALID_SCOPE'); end if;
  delete from vc_evaluations where true;
  delete from vc_reactions where true;
  update vc_app_state
     set current_project_id = null, last_project_id = null, timer_ends_at = null, timer_seconds = null, results_open = false
   where id;
  if p_scope = 'all' then
    delete from vc_participants where role = 'guest';
    update vc_participants
       set pin_salt = null, pin_hash = null, token = null, failed_attempts = 0, locked_until = null,
           joined_at = null, rx_window_start = null, rx_window_count = 0
     where true;
  end if;
  return json_build_object('ok', true);
end $$;

-- ---------- 권한 -------------------------------------------------------
revoke execute on function
  vc_hash(text, text), vc_err(text), vc_clean(text), vc_admin_ok(text), vc_set_admin_code(text),
  vc_new_join_code(), vc_join_code_ok(text),
  vc_join(text, text, boolean, text), vc_me(text), vc_get_state(),
  vc_submit_evaluation(text, integer, integer[], text), vc_my_evaluations(text),
  vc_send_reaction(text, integer, text), vc_my_report(text), vc_dashboard(),
  vc_admin_verify(text), vc_admin_set_join_code(text, boolean), vc_admin_set_current(text, integer),
  vc_admin_set_timer(text, integer), vc_admin_set_results_open(text, boolean), vc_admin_get_all(text),
  vc_admin_reset_pin(text, integer), vc_admin_remove_guest(text, integer), vc_admin_reset_data(text, text)
from public, anon, authenticated;

grant execute on function
  vc_join(text, text, boolean, text), vc_me(text), vc_get_state(),
  vc_submit_evaluation(text, integer, integer[], text), vc_my_evaluations(text),
  vc_send_reaction(text, integer, text), vc_my_report(text), vc_dashboard(),
  vc_admin_verify(text), vc_admin_set_join_code(text, boolean), vc_admin_set_current(text, integer),
  vc_admin_set_timer(text, integer), vc_admin_set_results_open(text, boolean), vc_admin_get_all(text),
  vc_admin_reset_pin(text, integer), vc_admin_remove_guest(text, integer), vc_admin_reset_data(text, text)
to anon, authenticated;

-- ---------- 발표자 명단 (data/projects.csv에서 자동 생성) ----------------
insert into vc_participants (id, name, role) values
  (1, '장기영', 'presenter'),
  (2, '박미리', 'presenter'),
  (3, '이승주', 'presenter'),
  (4, '김하영', 'presenter'),
  (5, '오수진', 'presenter'),
  (6, '김동건', 'presenter'),
  (7, '배지영', 'presenter'),
  (8, '류은영', 'presenter'),
  (9, '신아람', 'presenter'),
  (10, '김현', 'presenter'),
  (11, '곽세연', 'presenter'),
  (12, '박영미', 'presenter'),
  (13, '이현경', 'presenter'),
  (14, '정영진', 'presenter'),
  (15, '채자현', 'presenter'),
  (16, '김수연', 'presenter'),
  (17, '정정순', 'presenter'),
  (18, '심윤희', 'presenter'),
  (19, '이준희', 'presenter'),
  (20, '유찬숙', 'presenter'),
  (21, '변도윤', 'presenter'),
  (22, '오유지', 'presenter'),
  (23, '박경희', 'presenter'),
  (24, '이수홍', 'presenter'),
  (25, '현혜순', 'presenter'),
  (26, '이다혜', 'presenter')
on conflict (id) do update set name = excluded.name, role = excluded.role;

-- 명단에서 빠진 발표자는 지운다 (그 사람이 주고받은 평가도 함께 지워진다).
delete from vc_participants where role = 'presenter' and id not in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26);

notify pgrst, 'reload schema';

-- ---------- 진행자 코드 -------------------------------------------------
-- ★ 아래 따옴표 안을 10자 이상의 나만 아는 코드로 바꾼 뒤 실행하세요 (예: 단어 두세 개 + 숫자).
select vc_set_admin_code('여기에-진행자-코드');
