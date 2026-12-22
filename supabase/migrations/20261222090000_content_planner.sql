-- 콘텐츠 편성: 매달 발행 일정, 이번 주 제안, 키워드, 소식지 자료.
--
-- 편성과 제안은 한 덩어리 문서로 둔다. 화면이 언제나 한 달치를 통째로 읽고,
-- 「승인된 편성」과 「고치는 중인 편성」이 어긋나지 않아야 하기 때문이다.
-- 직원과 대표가 동시에 눌러 서로 덮어쓰는 일은 version 으로 막는다.
--
-- 이 표들은 아직 글쓰기와 이어져 있지 않다. 승인해도 발행되는 글은 그대로다.

create table public.content_plans (
  month text primary key check (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  draft jsonb not null check (jsonb_typeof(draft) = 'array'),
  approved jsonb not null check (jsonb_typeof(approved) = 'array'),
  stage text not null check (stage in ('staff','owner')),
  owner_note text not null default '' check (length(owner_note) <= 2000),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create table public.content_weekly_boards (
  week_start date primary key check (extract(isodow from week_start) = 1),
  -- 이 제안이 고치는 편성의 달
  month text not null references public.content_plans(month),
  headline text not null check (length(headline) between 1 and 300),
  policy_changes jsonb not null default '[]' check (jsonb_typeof(policy_changes) = 'array'),
  proposals jsonb not null check (jsonb_typeof(proposals) = 'array'),
  stage text not null check (stage in ('staff','owner','approved')),
  picked_ids jsonb not null default '[]' check (jsonb_typeof(picked_ids) = 'array'),
  approved_ids jsonb not null default '[]' check (jsonb_typeof(approved_ids) = 'array'),
  opinion text not null default '' check (length(opinion) <= 2000),
  owner_note text not null default '' check (length(owner_note) <= 2000),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create table public.content_keywords (
  channel text not null check (channel in ('naver_consulting','naver_design')),
  keyword text not null check (length(keyword) between 1 and 60),
  category text not null check (length(category) between 1 and 40),
  monthly_search integer not null check (monthly_search >= 0),
  checked_on date not null,
  primary key (channel, keyword)
);

-- 소식지에서 넘어오는 자료. 종류마다 최신 것 하나만 둔다. 지난 호는 원본 폴더에 있다.
create table public.content_knowledge_documents (
  kind text primary key check (kind in ('policy_facts','policy_flow','policy_changes')),
  as_of date not null,
  body text not null check (length(body) between 1 and 60000),
  uploaded_at timestamptz not null default now()
);

-- 누가 언제 올리고 승인했는지. 고치지도 지우지도 않는다.
create table public.content_planner_events (
  id bigint generated always as identity primary key,
  actor text not null check (length(actor) between 1 and 200),
  action text not null check (length(action) between 1 and 60),
  month text,
  week_start date,
  created_at timestamptz not null default now()
);

alter table public.content_plans enable row level security;
alter table public.content_weekly_boards enable row level security;
alter table public.content_keywords enable row level security;
alter table public.content_knowledge_documents enable row level security;
alter table public.content_planner_events enable row level security;

revoke all on public.content_plans, public.content_weekly_boards, public.content_keywords,
  public.content_knowledge_documents, public.content_planner_events
  from public, anon, authenticated, service_role;
grant select, insert, update on public.content_plans, public.content_weekly_boards,
  public.content_keywords, public.content_knowledge_documents to service_role;
grant select, insert on public.content_planner_events to service_role;

-- 편성과 제안을 한 번에 저장한다. 제안을 승인하면 둘이 같이 바뀌는데, 따로 저장하다
-- 하나만 실패하면 「승인됨」인데 일정은 그대로인 상태가 남는다.
create function public.save_content_planner(
  p_actor text, p_action text,
  p_plan jsonb, p_plan_version integer,
  p_board jsonb, p_board_version integer
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_plan is not null then
    if p_plan_version = 0 then
      insert into public.content_plans(month,draft,approved,stage,owner_note)
        values(p_plan->>'month',p_plan->'draft',p_plan->'approved',p_plan->>'stage',p_plan->>'ownerNote')
        on conflict (month) do nothing;
    else
      update public.content_plans set draft=p_plan->'draft',approved=p_plan->'approved',
        stage=p_plan->>'stage',owner_note=p_plan->>'ownerNote',version=version+1,updated_at=now()
        where month=p_plan->>'month' and version=p_plan_version;
    end if;
    if not found then raise exception 'PLANNER_CONFLICT'; end if;
  end if;

  if p_board is not null then
    if p_board_version = 0 then
      insert into public.content_weekly_boards(week_start,month,headline,policy_changes,proposals,
          stage,picked_ids,approved_ids,opinion,owner_note)
        values((p_board->>'weekStart')::date,p_board->>'month',p_board->>'headline',p_board->'policyChanges',
          p_board->'proposals',p_board->>'stage',p_board->'pickedIds',p_board->'approvedIds',
          p_board->>'opinion',p_board->>'ownerNote')
        on conflict (week_start) do nothing;
    else
      -- 제안 내용은 만들 때 정해진다. 고르고 승인하는 동안에는 바뀌지 않는다.
      update public.content_weekly_boards set stage=p_board->>'stage',picked_ids=p_board->'pickedIds',
        approved_ids=p_board->'approvedIds',opinion=p_board->>'opinion',owner_note=p_board->>'ownerNote',
        version=version+1,updated_at=now()
        where week_start=(p_board->>'weekStart')::date and version=p_board_version;
    end if;
    if not found then raise exception 'PLANNER_CONFLICT'; end if;
  end if;

  insert into public.content_planner_events(actor,action,month,week_start)
    values(p_actor,p_action,coalesce(p_plan->>'month',p_board->>'month'),(p_board->>'weekStart')::date);
end $$;

revoke all on function public.save_content_planner(text,text,jsonb,integer,jsonb,integer)
  from public, anon, authenticated;
grant execute on function public.save_content_planner(text,text,jsonb,integer,jsonb,integer) to service_role;

-- 2026-12-21~22 네이버 키워드도구에서 조회한 값 (PC + 모바일).
insert into public.content_keywords(channel,category,keyword,monthly_search,checked_on) values
  ('naver_consulting','공고 소식','모두의창업',74400,'2026-12-22'),
  ('naver_consulting','공고 소식','희망리턴패키지',15850,'2026-12-22'),
  ('naver_consulting','공고 소식','예비창업패키지',4500,'2026-12-22'),
  ('naver_consulting','공고 소식','청년창업사관학교',4440,'2026-12-22'),
  ('naver_consulting','공고 소식','초기창업패키지',3460,'2026-12-22'),
  ('naver_consulting','공고 소식','혁신바우처',1180,'2026-12-22'),
  ('naver_consulting','공고 소식','창업도약패키지',1110,'2026-12-22'),
  ('naver_consulting','지원사업·사업계획서','사업계획서작성법',740,'2026-12-21'),
  ('naver_consulting','지원사업·사업계획서','경영컨설팅',550,'2026-12-21'),
  ('naver_consulting','지원사업·사업계획서','사업계획서예시',450,'2026-12-21'),
  ('naver_consulting','지원사업·사업계획서','정부지원사업컨설팅',110,'2026-12-21'),
  ('naver_consulting','정책자금','정책자금컨설팅',480,'2026-12-21'),
  ('naver_consulting','정책자금','부산정책자금',160,'2026-12-21'),
  ('naver_consulting','기업인증','메인비즈',3580,'2026-12-21'),
  ('naver_consulting','기업인증','여성기업',2130,'2026-12-21'),
  ('naver_consulting','서류 발급·시스템','중소기업확인서',13040,'2026-12-21'),
  ('naver_consulting','서류 발급·시스템','소상공인확인서',4860,'2026-12-21'),
  ('naver_consulting','서류 발급·시스템','벤처기업확인서',1330,'2026-12-21'),
  ('naver_consulting','서류 발급·시스템','직접생산확인서',640,'2026-12-21'),
  ('naver_design','업체 찾는 키워드','PPT제작',2170,'2026-12-21'),
  ('naver_design','업체 찾는 키워드','카탈로그제작',860,'2026-12-21'),
  ('naver_design','업체 찾는 키워드','PPT제작업체',780,'2026-12-21'),
  ('naver_design','업체 찾는 키워드','제안서디자인',250,'2026-12-21'),
  ('naver_design','만드는 법·양식','IR자료',630,'2026-12-21'),
  ('naver_design','만드는 법·양식','피치덱',330,'2026-12-21'),
  ('naver_design','만드는 법·양식','회사소개서양식',250,'2026-12-21'),
  ('naver_design','만드는 법·양식','입찰제안서',190,'2026-12-21');
