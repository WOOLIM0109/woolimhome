-- 1단계 규칙 6개. 판정 규칙 판 5 → 6 (2026-12-08).
--
-- 기획 쪽 작업지시서 §3 ① 이다. 전부 2026-12-07 운영 데이터를 전수로 확인한
-- 뒤에 고쳤다.
--   ① 인증으로는 떨어뜨리지 않는다 (제출서류를 자격으로 읽던 231짝)
--   ② 인증 빈 목록 [] 는 '없음' 이 아니라 '모름'
--   ③ 전국 단위 기관 공고에 지역 문장이 없으면 '전국' (2,042짝의 헛 호출)
--   ④ 수요조사·설명회 같은 공고를 고객사 전달에서 뺀다
--   ⑤ 정책자금 상품을 매일 목록에서 뺀다 (407짝 전부가 후보였다)
--   ⑥ 점수 폐지 — 지어낸 숫자가 '확인된 칸 수' 였다
--
-- 이 파일이 하는 일은 **판을 올리는 것 하나뿐**이다. 새 칸은 없다.
-- 판단은 전부 코드(lib/program-review/matching.ts, daily-scope.ts)에 있다.
--
-- 판을 올리면 이미 추출해 둔 공고를 **추출 없이 매칭만** 다시 한다
-- (유료 호출 없음 — AI 를 다시 부르지 않으므로 비용이 늘지 않는다).
--
-- 코드만 올리고 이 파일을 올리지 않으면 아무것도 다시 판정되지 않는다.
-- 작업목록 함수가 '판 5 미만' 만 집어 오고, 저장 함수가 5 로 다시 적기
-- 때문이다. 둘은 **같이** 올라가야 한다.

-- 아래 세 함수는 지금 살아 있는 정의(저장 함수는 20261106090000, 작업목록과
-- 대기 현황은 20261107030000)를 그대로 옮기고 **판 숫자만** 5 → 6 으로 바꾼 것이다.
-- 다른 줄은 한 글자도 바꾸지 않았다.

-- ── 하루 정독 8칸 고르기 ────────────────────────────────────────────
-- 지금 살아 있는 정의(20261102120000)를 그대로 옮기고 두 곳만 바꾼다.
--   · 정책자금 상품을 고르는 자리에서 뺀다 (규칙 ⑤)
--   · 동률을 점수가 아니라 '확인된 근거 줄 수' 로 가른다 (규칙 ⑥)
-- 다른 줄은 한 글자도 바꾸지 않았다.

create or replace function public.save_openchat_program_matches(p_program_id uuid, p_review_date date, p_input_hash text, p_matches jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare selected_program_ids uuid[];
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('requirements:' || p_program_id::text, 0));
  if not exists (select 1 from public.openchat_program_requirements where program_id=p_program_id
      and input_hash=p_input_hash and status='extracted') then raise exception 'Stale requirements'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_review_date::text, 0));
  insert into public.openchat_program_matches as existing
    (program_id,target_kind,target_id,target_name,verdict,reasons,score,review_date)
    select p_program_id,m->>'targetKind',m->>'targetId',m->>'targetName',m->>'verdict',
      m->'reasons',(m->>'score')::numeric,p_review_date
    from pg_catalog.jsonb_array_elements(p_matches) m
    on conflict(program_id,target_kind,target_id,review_date) do update set
      target_name=excluded.target_name,verdict=excluded.verdict,reasons=excluded.reasons,
      score=excluded.score
    where (existing.target_name,existing.verdict,existing.reasons,existing.score)
      is distinct from (excluded.target_name,excluded.verdict,excluded.reasons,excluded.score);
  -- Shred the full payload once, instead of once for each of the program's target rows.
  with expected_targets as materialized (
    select x."targetKind" as target_kind,x."targetId" as target_id
    from pg_catalog.jsonb_to_recordset(p_matches) as x("targetKind" text,"targetId" text)
  )
  delete from public.openchat_program_matches m where m.program_id=p_program_id
    and m.review_date=p_review_date and not exists (
      select 1 from expected_targets expected
      where expected.target_kind=m.target_kind and expected.target_id=m.target_id
    );
  select coalesce(array_agg(chosen.program_id),'{}'::uuid[]) into selected_program_ids
  from (
    select x.program_id from public.openchat_program_matches x
    join public.openchat_programs p on p.id=x.program_id
    -- 짝마다 '원문에서 확인된 근거' 줄 수를 센다. 집계 안에 하위 조회를 넣지
    -- 않으려고 옆붙임으로 미리 센다.
    join lateral(select count(*) as confirmed
      from pg_catalog.jsonb_array_elements_text(x.reasons) as r(reason)
      where r.reason like '확인된 %') c on true
    where x.review_date=p_review_date and x.verdict <> 'mismatch' and p.status <> 'excluded'
      and (p.deadline_at is null or p.deadline_at >= now())
      -- ★ 규칙 ⑤ (2026-12-08). 정책자금 상품은 **상시 상품**이라 '오늘 올라온
      --   것' 이 아니다. 2026-12-07 에 상품 37개가 407짝 **전부 후보**로 올라와
      --   하루 8칸을 그날 공고 525건과 두고 다퉜다. 화면에서만 빼면 그 칸이
      --   빈 칸이 되므로 **고르는 자리에서** 뺀다. 판정은 그대로 남는다.
      and coalesce(p.external_id,'') not like 'funds:%'
    -- 요건이 확인된 공고가 먼저다. 점수만 보고 고르면, 요건이 하나도 확인되지
    -- 않은 공고가 여러 고객사의 요건이 확정된 공고를 8칸에서 밀어낸다.
    -- '조건부 후보:' 머리말은 matchVerdictLabel() 과 같은 규칙이다.
    group by x.program_id
    -- ★ 규칙 ⑥ (2026-12-08). 점수로 가리던 자리다. 점수는 이제 늘 0 이라
    --   가름이 되지 않고, 그대로 두면 8칸이 사실상 **공고 id 순 추첨**이 되어
    --   공고가 살아 있는 동안 날마다 같은 8건이 칸을 차지한다.
    --   대신 **원문에서 확인된 근거가 몇 줄인가**로 가린다. '확인된 ' 으로
    --   시작하는 줄은 matching.ts 의 isConfirmed() 와 같은 규칙이다.
    --
    -- ★★ 2026-12-08 2차 검수 1번. 이 두 줄의 **순서가 뒤바뀌어 있었다.**
    --   '조건부 아닌 후보 수' 를 먼저 보면, 규칙 ③ 이 근거 한 줄을 주어
    --   unknowns 가 사라진 **빈 공고**가 1점을 얻고, 요건이 잘 추출된 공고는
    --   '분야 일치 여부는 정독 확인 필요' 가 붙어 거의 늘 '조건부 후보' 라 0점이
    --   된다. 실제로 돌려 보니 **근거 1줄짜리가 근거 4줄짜리를 8칸에서 밀어냈다.**
    --   20261102120000 이 고치려던 바로 그 증상이 다른 길로 돌아온 것이다.
    --   그래서 **확인된 근거 줄 수를 먼저** 본다.
    order by max(c.confirmed) desc,
      count(*) filter(where x.verdict='candidate' and not exists(
        select 1 from pg_catalog.jsonb_array_elements_text(x.reasons) as r(reason)
        where r.reason like '조건부 후보:%')) desc,
      x.program_id
    limit 8
  ) chosen;
  -- Touch only old selected rows that leave the set, and new selected rows.
  -- No full-day expected-selection self join or all-row flag rewrite is needed.
  update public.openchat_program_matches m set selected_for_reading=false
    where m.review_date=p_review_date and m.selected_for_reading
      and (m.verdict='mismatch' or not(m.program_id=any(selected_program_ids)));
  update public.openchat_program_matches m set selected_for_reading=true
    where m.review_date=p_review_date and m.program_id=any(selected_program_ids)
      and m.verdict <> 'mismatch' and not m.selected_for_reading;
  -- Commit the completion marker only after target rows and selection both succeed.
  -- A timed-out transaction leaves the old marker due even when old matches exist.
  update public.openchat_program_requirements
    set matched_normalization_version=normalization_version,matched_review_date=p_review_date,
      matched_source_checked_at=source_checked_at
    where program_id=p_program_id and input_hash=p_input_hash and status='extracted';
end;
$$;

-- 판이 올라간 공고는 **추출을 다시 하지 않고 매칭만** 다시 한다.
create or replace function public.save_openchat_program_matches(p_program_id uuid,p_review_date date,p_input_hash text,p_matches jsonb,p_profile_revision bigint)
returns void language plpgsql security invoker set search_path='' as $$
declare current_revision bigint;
begin
  select revision into current_revision from public.openchat_program_match_context where id='current' for share;
  if p_profile_revision is null or current_revision is distinct from p_profile_revision then
    raise exception 'Profile snapshot changed' using errcode='40001';
  end if;
  perform public.save_openchat_program_matches(p_program_id,p_review_date,p_input_hash,p_matches);
  update public.openchat_program_requirements set matched_profile_revision=p_profile_revision,matched_rule_version=6
    where program_id=p_program_id and input_hash=p_input_hash and status='extracted';
end;
$$;

create or replace function public.list_openchat_requirement_work(p_review_date date,p_limit integer,p_program_ids uuid[],p_include_excluded boolean)
returns table(id uuid,deadline_at timestamptz,created_at timestamptz)
language sql security invoker set search_path='' as $$
  select p.id,p.deadline_at,p.created_at from public.openchat_programs p
  left join public.openchat_program_requirements r on r.program_id=p.id
  left join public.openchat_program_attachment_discovery d on d.program_id=p.id
  join lateral(select max(greatest(a.created_at,a.extracted_at,a.processing_started_at)) as touched,
    count(*) filter(where a.text_status='extracted' and length(a.text_content)>0) as extracted
    from public.openchat_program_attachments a where a.program_id=p.id) a on a.extracted>0
  where (p_include_excluded or p.status<>'excluded') and (p.deadline_at is null or p.deadline_at>=now())
    and p.created_at>=now()-interval '60 days' and (p_program_ids is null or p.id=any(p_program_ids))
    and (r.program_id is null or coalesce(r.source_checked_at,r.updated_at)<greatest(d.checked_at,a.touched)
      or(r.status='extracted' and r.normalization_version<3)
      or(r.status='extracted' and (r.matched_normalization_version is distinct from r.normalization_version
        or r.matched_review_date is distinct from p_review_date
        or r.matched_source_checked_at is distinct from r.source_checked_at
        or r.matched_profile_revision is distinct from (select revision from public.openchat_program_match_context where id='current')
        or r.matched_rule_version<6
        or not exists(select 1 from public.openchat_program_matches m where m.program_id=p.id and m.review_date=p_review_date)))
      or(r.status='processing' and r.attempted_at<now()-interval '10 minutes')
      or(r.status='failed' and not exists(select 1 from public.openchat_program_requirement_recoveries v
        where v.program_id=p.id and v.input_hash=r.input_hash and v.kind='auto')))
  order by case when r.status='extracted' then 0 when r.status='failed' then 2 else 1 end,
    p.deadline_at asc nulls last,(r.program_id is null) desc,r.updated_at nulls first,p.created_at desc,p.id
  limit greatest(1,least(coalesce(p_limit,80),100));
$$;

-- 대기 현황의 due 도 같은 조건으로 맞춘다. 두 함수의 조건이 어긋나면 'ready 0'
-- 인데 실제로는 67건이 줄에 서 있는 상태가 되어, 다음에 읽는 사람이 속는다.
create or replace function public.openchat_review_queue_status(p_review_date date,p_include_excluded boolean)
returns jsonb language sql security invoker set search_path='' as $$
  with facts as (
    select p.id,d.status as discovery_status,r.status as requirement_status,r.updated_at,r.source_checked_at,r.attempted_at,
      d.checked_at,a.touched,coalesce(a.extracted,0) as extracted,
      coalesce(a.chars,0)+coalesce(length(d.detail_text),0) as chars,
      (r.program_id is null or coalesce(r.source_checked_at,r.updated_at)<greatest(d.checked_at,a.touched)
        or(r.status='extracted' and r.normalization_version<3)
      or(r.status='extracted' and (r.matched_normalization_version is distinct from r.normalization_version
        or r.matched_review_date is distinct from p_review_date
        or r.matched_source_checked_at is distinct from r.source_checked_at
        or r.matched_profile_revision is distinct from (select revision from public.openchat_program_match_context where id='current')
        or r.matched_rule_version<6
        or not exists(select 1 from public.openchat_program_matches m where m.program_id=p.id and m.review_date=p_review_date)))
        or(r.status='processing' and r.attempted_at<now()-interval '10 minutes')
        or(r.status='failed' and not exists(select 1 from public.openchat_program_requirement_recoveries v
          where v.program_id=p.id and v.input_hash=r.input_hash and v.kind='auto'))) as due
    from public.openchat_programs p
    left join public.openchat_program_attachment_discovery d on d.program_id=p.id
    left join public.openchat_program_requirements r on r.program_id=p.id
    left join lateral(select max(greatest(a.created_at,a.extracted_at,a.processing_started_at)) as touched,
      count(*) filter(where a.text_status='extracted' and length(a.text_content)>0) as extracted,
      sum(length(a.text_content)) filter(where a.text_status='extracted') as chars
      from public.openchat_program_attachments a where a.program_id=p.id) a on true
    where p.created_at>=now()-interval '60 days' and (p_include_excluded or p.status<>'excluded')
      and (p.deadline_at is null or p.deadline_at>=now())
  ) select jsonb_build_object('eligible',count(*),'withText',count(*) filter(where extracted>0),
    'waitingAttachments',count(*) filter(where extracted=0),
    'requirementsExtracted',count(*) filter(where requirement_status='extracted'),
    'requirementsFailed',count(*) filter(where requirement_status='failed'),
    'ready',count(*) filter(where extracted>0 and due),
    'remaining',count(*) filter(where requirement_status is distinct from 'extracted' or due),
    'pendingInputChars',coalesce(sum(least(60000,chars)) filter(where extracted>0 and due),0)) from facts;
$$;
