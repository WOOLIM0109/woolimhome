-- 연말 편성 (2026-12-25 ~ 2027-01-01).
--
-- 2026-12-25 에 새 글쓰기 기준으로 바꿨는데 첫 편성은 1월 4일부터라, 그 사이 7편이
-- 검색어 없이 쓰일 뻔했다. 12월 편성과 1월 1일 칸을 넣는다. 승인은 하지 않는다.
-- 12월 편성은 대표 승인 대기로, 1월 1일은 고치는 중인 1월 편성에 더한다.

insert into public.content_keywords(channel,category,keyword,monthly_search,checked_on) values
  ('naver_consulting','지원사업·사업계획서','2027정부지원사업',940,'2026-12-22'),
  ('naver_consulting','서류 발급·시스템','공장등록증',2630,'2026-12-21'),
  ('naver_consulting','정책자금','중소기업정책자금',3180,'2026-12-21'),
  ('naver_design','업체 찾는 키워드','브로슈어제작',930,'2026-12-21'),
  ('naver_design','만드는 법·양식','사업계획서PPT',230,'2026-12-21')
on conflict (channel,keyword) do nothing;

insert into public.content_plans(month,draft,approved,stage) values ('2026-12', $json$[
  {"id":"2026-12-25-naver_consulting","date":"2026-12-25","channel":"naver_consulting","category":"공고 소식","keyword":"초기창업패키지","monthlySearch":3460,"title":"초기창업패키지 2027, 1월 공고 전에 준비할 것","reason":"2027년 창업 통합공고에 1월 공고 예정으로 실렸습니다. 공고 직전에 찾는 사람이 많습니다.","materials":[],"reuse":["threads"],"similarPost":null},
  {"id":"2026-12-28-naver_consulting","date":"2026-12-28","channel":"naver_consulting","category":"지원사업·사업계획서","keyword":"2027정부지원사업","monthlySearch":940,"title":"2027 정부지원사업, 공고 전에 사업계획서부터 준비하는 순서","reason":"새해 공고를 앞두고 찾는 검색어입니다. 사업 목록이 아니라 준비 순서로 답합니다.","materials":["준비 사례 한두 줄"],"reuse":["homepage"],"similarPost":null},
  {"id":"2026-12-29-naver_design","date":"2026-12-29","channel":"naver_design","category":"포트폴리오","keyword":null,"monthlySearch":null,"title":"실제 작업물에서 자동으로 고릅니다","reason":"완성된 작업물 중에서 겹치지 않는 것을 고릅니다.","materials":[],"reuse":["instagram"],"similarPost":null},
  {"id":"2026-12-30-naver_consulting","date":"2026-12-30","channel":"naver_consulting","category":"서류 발급·시스템","keyword":"공장등록증","monthlySearch":2630,"title":"공장등록증 발급 경로와 신청이 막힐 때 확인할 것","reason":"제조 회사가 정책자금과 직접생산확인을 준비할 때 찾는 서류입니다.","materials":["오류 화면 캡처"],"reuse":[],"similarPost":null},
  {"id":"2026-12-30-naver_design","date":"2026-12-30","channel":"naver_design","category":"업체 찾는 키워드","keyword":"브로슈어제작","monthlySearch":930,"title":"브로슈어 제작, 맡기기 전에 쪽수와 용도부터 정하기","reason":"울림이 하는 일과 맞고 아직 제목에 쓰지 않은 검색어입니다.","materials":["완성본 사진"],"reuse":["instagram"],"similarPost":null},
  {"id":"2026-12-31-naver_consulting","date":"2026-12-31","channel":"naver_consulting","category":"정책자금","keyword":"중소기업정책자금","monthlySearch":3180,"title":"중소기업 정책자금 2027, 1월 4일 신청 전에 확인할 것","reason":"2027년 융자계획이 확정되어 1월 4일부터 신청합니다. 신청 직전에 읽을 글입니다.","materials":["막혔던 이유 한 줄"],"reuse":["homepage","threads"],"similarPost":null},
  {"id":"2026-12-31-naver_design","date":"2026-12-31","channel":"naver_design","category":"만드는 법·양식","keyword":"사업계획서PPT","monthlySearch":230,"title":"사업계획서 PPT, 발표용으로 줄일 때 남길 장표","reason":"연초 발표 평가를 앞두고 찾는 검색어입니다.","materials":["전후 한 쪽씩"],"reuse":["instagram"],"similarPost":null}
]$json$::jsonb, '[]'::jsonb, 'owner')
on conflict (month) do nothing;

update public.content_plans
set draft = $json$[
  {"id":"2027-01-01-naver_consulting","date":"2027-01-01","channel":"naver_consulting","category":"공고 소식","keyword":"모두의창업","monthlySearch":74400,"title":"모두의 창업 2027, 공고 전에 준비할 것","reason":"창업 분야에서 가장 많이 찾는 검색어이고 2027년 창업 통합공고에 실렸습니다.","materials":[],"reuse":["threads"],"similarPost":null}
]$json$::jsonb || draft, version = version + 1, updated_at = now()
where month = '2027-01' and not draft @> '[{"id":"2027-01-01-naver_consulting"}]'::jsonb;

insert into public.content_planner_events(actor,action,month) values ('automation@woolimcompany.kr','year_end_plan','2026-12');
