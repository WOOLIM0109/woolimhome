-- 문의가 어디서 왔는지, 그리고 검색어 조사 기록 (2026-12-25).
--
-- 문의 표에는 이름·연락처·문의 내용을 담지 않는다. 그것은 접수 메일과 구글 폼에만 있다.
-- 여기는 「어느 글에서 왔나」를 세는 자리다.

create table public.content_inquiries (
  id uuid primary key default gen_random_uuid(),
  received_at timestamptz not null default now(),
  route text not null check (route in ('request_form','homepage','kakao','phone','other')),
  -- 고객이 고른 「어떻게 알고 오셨나요?」. 안 고르면 비운다.
  heard text check (length(heard) between 1 and 40),
  -- 글 끝 상담 링크에 붙은 표시. 작업 항목의 schedule_key 이거나 item-작업항목id.
  source_key text check (source_key ~ '^[a-z0-9-]{1,80}$'),
  category text check (length(category) between 1 and 60),
  referrer_host text check (length(referrer_host) between 1 and 120),
  landing_path text check (length(landing_path) between 1 and 200),
  -- 직원이 직접 적은 것만 채운다. 비어 있으면 폼에서 저절로 들어온 것이다.
  created_by text check (length(created_by) between 1 and 200)
);
create index content_inquiries_received_idx on public.content_inquiries (received_at desc);

-- 매달 조회한 검색량. content_keywords 는 지금 값만 갖고 있어 늘고 준 것을 볼 수 없다.
create table public.content_keyword_checks (
  channel text not null check (channel in ('naver_consulting','naver_design')),
  keyword text not null check (length(keyword) between 1 and 60),
  checked_on date not null,
  monthly_search integer not null check (monthly_search >= 0),
  primary key (channel, keyword, checked_on)
);
insert into public.content_keyword_checks (channel, keyword, checked_on, monthly_search)
  select channel, keyword, checked_on, monthly_search from public.content_keywords
  on conflict do nothing;

-- 같이 찾는 검색어 중 새로 다룰 만한 것. 직원이 넣거나 뺀다. 뺀 것은 다음 달에 다시 묻지 않는다.
create table public.content_keyword_candidates (
  channel text not null check (channel in ('naver_consulting','naver_design')),
  keyword text not null check (length(keyword) between 1 and 60),
  category text not null check (length(category) between 1 and 40),
  monthly_search integer not null check (monthly_search >= 0),
  reason text not null default '' check (length(reason) <= 200),
  found_on date not null,
  status text not null default 'new' check (status in ('new','added','skipped')),
  decided_by text check (length(decided_by) between 1 and 200),
  primary key (channel, keyword)
);

alter table public.content_inquiries enable row level security;
alter table public.content_keyword_checks enable row level security;
alter table public.content_keyword_candidates enable row level security;
revoke all on public.content_inquiries, public.content_keyword_checks, public.content_keyword_candidates
  from public, anon, authenticated, service_role;
grant select, insert, delete on public.content_inquiries to service_role;
grant select, insert, update on public.content_keyword_checks, public.content_keyword_candidates to service_role;
