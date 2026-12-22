-- 칼럼 분류 꼬리표를 아홉 개로 정리합니다.
--
-- 왜: category 는 글을 만들 때 AI 가 자유롭게 지어내는 값이라 51건에 22가지가 쌓였습니다.
-- 「경영전략」·「경영 전략」·「경영전략·사업기획」이 따로 세어지고, 13건은 값이 비어
-- 화면에 기본 글자 「Column」이 그대로 나왔습니다(app/columns/page.tsx 의 `item.category || "Column"`).
--
-- 무엇을: 발행된 51건의 분류만 아래 아홉 가지 중 하나로 바꿉니다.
--   정부지원사업·정책자금 / 경영전략·조직 / 기업인증·기술사업화 / 영업·수출 /
--   사업계획서·IR / 조달·입찰·공공시장 / 제조·현장 / 재무·자금운용 / 창업·법인설립
-- 제목·본문·주소(slug)·발행 상태는 건드리지 않습니다.
--
-- 남는 것: 앞으로 쓰는 글은 여전히 AI 가 분류를 지어냅니다. 생성 쪽에서 이 아홉 개
-- 중에서만 고르도록 막아야 같은 일이 되풀이되지 않습니다.

UPDATE column_posts AS p
SET category = v.category
FROM (
  VALUES
    -- 정부지원사업·정책자금 (12)
    ('pre-startup-to-early-stage-funding-strategy', '정부지원사업·정책자금'),
    ('ecommerce-settlement-delay-emergency-funds-manufacturing-restructuring', '정부지원사업·정책자금'),
    ('pre-startup-checklist-and-policy-funds', '정부지원사업·정책자금'),
    ('pre-startup-strategic-timing-and-government-funding-guide', '정부지원사업·정책자금'),
    ('strategic-startup-registration-timing-and-government-funding-strategy', '정부지원사업·정책자금'),
    ('timing-of-business-registration-for-pre-entrepreneurs', '정부지원사업·정책자금'),
    ('startup-registration-timing-strategy', '정부지원사업·정책자금'),
    ('2026-sme-policy-fund-change-checklist', '정부지원사업·정책자금'),
    ('government-support-business-plan-bm-strategy', '정부지원사업·정책자금'),
    ('government-support-business-plan-bm-design', '정부지원사업·정책자금'),
    ('government-grant-announcement-screening-criteria', '정부지원사업·정책자금'),
    ('rd-business-plan-pivoting-success', '정부지원사업·정책자금'),

    -- 경영전략·조직 (9)
    ('raw-material-supply-chain-crisis-3steps', '경영전략·조직'),
    ('delegation-approval-system-for-growing-it-firm', '경영전략·조직'),
    ('b2b-startup-tech-internalization-ip-ownership', '경영전략·조직'),
    ('subcontracting-factual-survey-improvement-notice-response', '경영전략·조직'),
    ('sop-manual-3-steps-for-startups', '경영전략·조직'),
    ('startup-stock-option-vesting-and-shareholders-agreement', '경영전략·조직'),
    ('food-manufacturer-d2c-strategy-3steps', '경영전략·조직'),
    ('eu-cbam-sme-carbon-emission-guide', '경영전략·조직'),
    ('startup-open-innovation-nda-strategy', '경영전략·조직'),

    -- 기업인증·기술사업화 (6)
    ('patent-infringement-warning-letter-response-design-around', '기업인증·기술사업화'),
    ('tech-gap-poc-strategy-deeptech', '기업인증·기술사업화'),
    ('venture-certification-reapplication-strategy', '기업인증·기술사업화'),
    ('bio-startup-joint-patent-defense', '기업인증·기술사업화'),
    ('univ-patent-startup-bm-pivot-death-valley', '기업인증·기술사업화'),
    ('enterprise-certification-comparison-guide', '기업인증·기술사업화'),

    -- 영업·수출 (6)
    ('export-3pl-logistics-negotiation-strategy', '영업·수출'),
    ('전시회-명함-500장-쌓아두고-후속-영업-막혔다면-72시간-내-미팅-성사율-30-로-올리는-b2b-리드-전환-3단계', '영업·수출'),
    ('b2b-startup-poc-negotiation-strategy', '영업·수출'),
    ('b2b-cold-outbound-3steps', '영업·수출'),
    ('b2b-sales-pipeline-strategy-for-startup', '영업·수출'),
    ('overseas-certification-export-contract-fix-guide', '영업·수출'),

    -- 사업계획서·IR (5)
    ('pre-startup-package-business-plan-form-and-outline', '사업계획서·IR'),
    ('series-a-ir-deck-unit-economics-redesign', '사업계획서·IR'),
    ('government-support-to-vc-ir-deck-makeover', '사업계획서·IR'),
    ('ir-proposal-ppt-structuring-principles', '사업계획서·IR'),
    ('winning-business-plan-and-ppt-strategy', '사업계획서·IR'),

    -- 조달·입찰·공공시장 (4)
    ('mas-price-adjustment-guide', '조달·입찰·공공시장'),
    ('technology-development-product-trial-purchase-private-contract-sales-strategy', '조달·입찰·공공시장'),
    ('public-procurement-priority-strategy-and-nara-jangteo-guide', '조달·입찰·공공시장'),
    ('government-support-financial-diagnosis-public-procurement-strategy', '조달·입찰·공공시장'),

    -- 제조·현장 (4)
    ('metal-factory-robot-automation-3-steps', '제조·현장'),
    ('metal-manufacturing-smart-factory-utilization-3steps', '제조·현장'),
    ('smart-service-onboarding-strategy-for-manufacturing', '제조·현장'),
    ('cto-guide-hardware-test-report-failure-mitigation', '제조·현장'),

    -- 재무·자금운용 (3)
    ('energy-cost-delivery-price-indexing-negotiation-guide', '재무·자금운용'),
    ('working-capital-optimization-and-inventory-liquidation', '재무·자금운용'),
    ('raw-material-price-hike-margin-protection-strategy', '재무·자금운용'),

    -- 창업·법인설립 (2)
    ('personal-to-corporate-conversion-comprehensive-transfer-guide', '창업·법인설립'),
    ('same-industry-re-establishment-startup-status-guide', '창업·법인설립')
) AS v(slug, category)
WHERE p.slug = v.slug
  AND p.category IS DISTINCT FROM v.category;
