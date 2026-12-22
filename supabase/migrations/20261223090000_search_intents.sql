-- 검색 의도 (2026-12-23).
--
-- 검색어마다 「찾는 사람이 실제로 궁금한 것」을 하나씩 둔다. 편성 단계에서 AI가 정하고
-- 직원이 보고 고친다. 글은 이것에 답하도록 쓴다. 같은 검색어는 다음 달에도 다시 쓴다.

create table public.content_search_intents (
  keyword text primary key check (keyword ~ '^\S{1,60}$'),
  intent jsonb not null check (jsonb_typeof(intent) = 'object'),
  source text not null check (source in ('ai','staff')),
  updated_by text check (updated_by is null or length(updated_by) between 1 and 200),
  updated_at timestamptz not null default now()
);

alter table public.content_search_intents enable row level security;
revoke all on public.content_search_intents from public, anon, authenticated, service_role;
grant select, insert, update on public.content_search_intents to service_role;
