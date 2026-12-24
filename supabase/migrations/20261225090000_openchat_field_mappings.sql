-- 분야 트리로 옮긴 결과 (2026-12-25, 1단계: 저장만).
--
-- 공고의 분야·업종 문구와 회사(자사·고객사 사업자)의 업종·아이템 문구를 트리 코드로 옮겨 둔다.
-- 판정(matching.ts)은 아직 이 표를 읽지 않는다. 결과를 사람이 확인한 뒤에 판정에 반영한다.
--
-- 대상 하나에 한 줄. input_hash 는 트리 판·지시문 판·제목·문구로 만든 값이라,
-- 어느 하나라도 바뀌면 다시 옮긴다. 같은 값이면 다시 부르지 않는다.
-- subject_id 는 공고면 openchat_programs.id, 회사면 판정 대상 id(target_id)다.
create table public.openchat_field_mappings (
  subject_kind text not null check (subject_kind in ('program', 'self', 'customer')),
  subject_id text not null check (length(subject_id) between 1 and 200),
  input_hash text not null check (input_hash ~ '^[0-9a-f]{64}$'),
  status text not null check (status in ('mapped', 'failed')),
  mapping jsonb,
  tree_version text not null,
  prompt_version text not null,
  model text,
  error text,
  attempts integer not null default 1 check (attempts >= 1),
  mapped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (subject_kind, subject_id),
  -- 옮긴 줄에는 결과가 있고, 실패한 줄에는 없다. 둘이 섞이면 '옮겼는데 비었다' 와 '못 옮겼다' 를 못 가린다.
  check ((status = 'mapped' and mapping is not null and jsonb_typeof(mapping) = 'object' and mapped_at is not null)
    or (status = 'failed' and mapping is null))
);

alter table public.openchat_field_mappings enable row level security;
revoke all on public.openchat_field_mappings from public, anon, authenticated;
grant all on public.openchat_field_mappings to service_role;
