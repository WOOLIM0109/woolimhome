-- 봇 기록에 이름을 붙입니다 (지나간 기록 보정).
--
-- 왜: 30일 6,388건 가운데 3,381건(52.9%)이 `unknown-bot` 과 「Automated tool」
-- 두 덩어리에 묶여 있었습니다. 누가 오는지 화면에서 볼 수 없었습니다.
--
-- 무엇을: `lib/bot-detection.ts` 에 새로 넣은 이름과 같은 기준으로, 이미 쌓인
-- 기록의 `bot_name`·`bot_category`·`bot_operator` 세 칸만 고칩니다. 방문 자체나
-- 다른 칸은 건드리지 않습니다. 기간 제한은 두지 않습니다.
--
-- 분류 원칙: 봇이 user-agent 와 그 안의 주소에서 **스스로 밝힌 것만** 따릅니다.
-- 용도를 모르는 것은 이름만 붙이고 `unknown` 으로 둡니다. 이름만 보고 `ai` 로
-- 올리면 「AI가 우리를 읽었다」는 숫자가 부풀기 때문입니다.
--
-- `curl` 은 우리 점검과 남의 요청을 이름으로 가를 수 없어 `tool` 에 둡니다.
-- 앞으로 하는 점검은 `Woolim-Check` 이름을 달고 보내 저절로 갈립니다.

-- 한 덩어리였던 「Automated tool」 쪼개기
UPDATE bot_traffic_logs SET bot_name = 'HeadlessChrome', bot_category = 'tool', bot_operator = 'Headless'
WHERE bot_name = 'Automated tool' AND (user_agent ILIKE '%HeadlessChrome%' OR user_agent ILIKE '%PhantomJS%');

UPDATE bot_traffic_logs SET bot_name = 'curl', bot_category = 'tool', bot_operator = 'curl'
WHERE bot_name = 'Automated tool' AND user_agent ILIKE '%curl/%';

UPDATE bot_traffic_logs SET bot_name = 'Scrapy', bot_category = 'tool', bot_operator = 'Scrapy'
WHERE bot_name = 'Automated tool' AND user_agent ILIKE '%Scrapy%';

UPDATE bot_traffic_logs SET bot_name = 'Wget', bot_category = 'tool', bot_operator = 'Wget'
WHERE bot_name = 'Automated tool' AND user_agent ILIKE '%Wget%';

-- 영업·분석 목적을 스스로 밝힌 것들
UPDATE bot_traffic_logs SET bot_name = 'LeadFinderBot', bot_category = 'seo', bot_operator = 'FitSoft(영업 리드 수집)'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%LeadFinderBot%';

UPDATE bot_traffic_logs SET bot_name = 'TechLeadsBot', bot_category = 'seo', bot_operator = 'TechLeads(영업 리드 수집)'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%TechLeadsBot%';

UPDATE bot_traffic_logs SET bot_name = 'BizDirectBot', bot_category = 'seo', bot_operator = '미확인(업체 정보 수집)'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%BizDirectBot%';

UPDATE bot_traffic_logs SET bot_name = 'Pandalytics', bot_category = 'seo', bot_operator = 'DomainsBot'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%Pandalytics%';

UPDATE bot_traffic_logs SET bot_name = 'TrustedByPeople Bot', bot_category = 'seo', bot_operator = 'TrustedByPeople'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%TrustedByPeople%';

-- 로닛이 이미 확인해 둔 AI 봇
UPDATE bot_traffic_logs SET bot_name = 'KeenableBot', bot_category = 'ai', bot_operator = 'Keenable'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%KeenableBot%';

UPDATE bot_traffic_logs SET bot_name = 'SofyaBot', bot_category = 'ai', bot_operator = 'Sofya'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%SofyaBot%';

-- 이름만 확인한 것들. 용도를 밝히지 않아 `unknown` 그대로 둡니다.
UPDATE bot_traffic_logs SET bot_name = 'dulenobot'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%dulenobot%';

UPDATE bot_traffic_logs SET bot_name = 'AzureAI-SearchBot'
WHERE bot_name = 'unknown-bot' AND user_agent ILIKE '%AzureAI-SearchBot%';
