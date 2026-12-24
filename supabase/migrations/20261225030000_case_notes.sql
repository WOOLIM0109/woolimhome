-- 사례 메모와 포트폴리오 후기 이미지 (2026-12-25).
--
-- 메모는 편성 칸(YYYY-MM-DD-채널)이나 포트폴리오 작업 항목(item-uuid)에 하나씩 붙는다.
-- 편성 문서와 따로 두어서, 편성을 승인한 뒤에도 메모를 적을 수 있다.
-- 글을 쓰는 순간에 읽는다. 없으면 메모 없이 쓴다.

create table public.content_case_notes (
  ref text primary key check (
    ref ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}-naver_(consulting|design)$'
    or ref ~ '^item-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  note text not null check (length(note) <= 1000),
  updated_by text not null check (length(updated_by) between 1 and 200),
  updated_at timestamptz not null default now()
);

alter table public.content_case_notes enable row level security;
revoke all on public.content_case_notes from public, anon, authenticated, service_role;
grant select, insert, update on public.content_case_notes to service_role;

-- 편성 칸 이미지 표에 포트폴리오 작업 항목의 후기 이미지도 담는다.
alter table public.content_plan_images drop constraint content_plan_images_topic_id_check;
alter table public.content_plan_images add constraint content_plan_images_topic_id_check check (
  topic_id ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}-naver_(consulting|design)$'
  or topic_id ~ '^item-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

-- AI가 이미지에서 읽은 내용. null 은 아직 안 읽음, 빈 글은 직원이 쓰지 않기로 한 것.
alter table public.content_plan_images
  add column reading text check (length(reading) <= 2000),
  add column reading_source text check (reading_source in ('ai','staff')),
  add column read_at timestamptz;
grant update (reading, reading_source, read_at) on public.content_plan_images to service_role;
