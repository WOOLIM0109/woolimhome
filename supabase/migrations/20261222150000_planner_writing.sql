-- 편성표를 글쓰기에 잇는다 (2026-12-22).
--
-- 1. 글쓰기 기준 스위치: 예전 기준(old)과 새 기준(new) 중 무엇으로 쓸지. 한 줄만 둔다.
--    시험 글을 비교해 본 뒤 대표가 켠다. 켜기 전까지 발행되는 글은 그대로다.
-- 2. 편성 칸에 붙이는 이미지: 직원이 올리고, 외주 포스팅 작업실에서 내려받는다.
--    없어도 글은 나간다.

create table public.content_writing_settings (
  id boolean primary key default true check (id),
  mode text not null default 'old' check (mode in ('old','new')),
  changed_by text,
  changed_at timestamptz not null default now()
);
insert into public.content_writing_settings (id, mode) values (true, 'old')
on conflict (id) do nothing;

create table public.content_plan_images (
  id uuid primary key default gen_random_uuid(),
  -- 편성 칸 id (YYYY-MM-DD-채널)
  topic_id text not null check (topic_id ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}-naver_(consulting|design)$'),
  path text not null unique check (length(path) between 1 and 300),
  file_name text not null check (length(file_name) between 1 and 200),
  content_type text not null check (content_type in ('image/png','image/jpeg','image/webp','image/gif')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  uploaded_by text not null check (length(uploaded_by) between 1 and 200),
  created_at timestamptz not null default now()
);
create index content_plan_images_topic_idx on public.content_plan_images (topic_id, created_at);

alter table public.content_writing_settings enable row level security;
alter table public.content_plan_images enable row level security;
revoke all on public.content_writing_settings, public.content_plan_images
  from public, anon, authenticated, service_role;
grant select, insert, update on public.content_writing_settings to service_role;
grant select, insert, delete on public.content_plan_images to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('planner-images', 'planner-images', false, 10485760,
  array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['image/png','image/jpeg','image/webp','image/gif'];
