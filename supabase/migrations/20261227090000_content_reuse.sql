-- 블로그 글을 인스타그램·스레드·홈페이지 칼럼으로 다시 쓴 초안 (2026-12-27).
--
-- 블로그 글(content_work_items) 하나에 채널마다 하나씩 붙는다. 자동으로 게시하지 않는다.
-- 칼럼은 column_posts 에 비공개로 저장하고 여기에는 어느 칼럼인지만 적는다.
-- 원래 글을 지우면 초안도 함께 지운다. 칼럼은 따로 남는다.

create table public.content_reuse_drafts (
  work_item_id uuid not null references public.content_work_items(id) on delete cascade,
  channel text not null check (channel in ('homepage','instagram','threads')),
  body jsonb not null default '{}'::jsonb check (jsonb_typeof(body) = 'object'),
  warnings jsonb not null default '[]'::jsonb check (jsonb_typeof(warnings) = 'array'),
  column_id uuid references public.column_posts(id) on delete set null,
  updated_by text not null check (length(updated_by) between 1 and 200),
  updated_at timestamptz not null default now(),
  primary key (work_item_id, channel)
);

alter table public.content_reuse_drafts enable row level security;
revoke all on public.content_reuse_drafts from public, anon, authenticated, service_role;
grant select, insert, update on public.content_reuse_drafts to service_role;
