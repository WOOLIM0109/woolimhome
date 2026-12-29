/**
 * 오후 콘텐츠(카카오톡 비즈니스 팁) 주제 보관함과 고르는 규칙.
 *
 * 2026-08 비용 보호 모드부터 오후 초안은 Gemini를 부르지 않고 이 보관함에서
 * 만듭니다. 그때 요일마다 주제가 하나뿐이어서 「다른 주제」를 눌러도 같은 글이
 * 다시 나왔습니다. 요일별로 주제를 여러 개 두고, 최근에 쓰지 않은 것부터
 * 고르며, 방금 버린 주제는 건너뜁니다.
 */

export type AfternoonTopic = {
  id: string;
  title: string;
  useCase: string;
  reason: string;
  steps: string[];
  caution: string;
  tip: string;
  referenceUrls: string[];
  keywords: string[];
};

/** 요일(0=일요일)마다 주제 묶음. 앞에 둔 것부터 씁니다. */
export const AFTERNOON_TOPICS: Record<number, AfternoonTopic[]> = {
  0: [
    {
      id: "sun-weekly-top3",
      title: "다음 주 업무를 가볍게 만드는 3대 우선순위",
      useCase: "새로운 한 주를 앞두고 해야 할 일이 많을 때, 매출·고객·운영 과제를 구분하는 데 활용합니다.",
      reason: "할 일의 개수보다 이번 주에 반드시 끝낼 결과를 먼저 정하면 돌발 업무가 생겨도 중심을 잃지 않습니다.",
      steps: ["매출과 직접 연결되는 일 1개를 고릅니다.", "고객 불편을 줄이는 일 1개를 고릅니다.", "반복 업무를 줄이는 개선 과제 1개를 고릅니다."],
      caution: "하루 단위 할 일까지 한꺼번에 적기보다, 주간 결과를 정한 뒤 일정표에 나누어 배치하세요.",
      tip: "세 가지 과제마다 완료 기준을 숫자나 산출물로 적으면 실행 여부를 금요일에 바로 판단할 수 있습니다.",
      referenceUrls: ["https://www.work24.go.kr/"],
      keywords: ["주간계획", "우선순위", "업무관리"],
    },
    {
      id: "sun-bottleneck",
      title: "다음 주 일정을 막는 병목 하나 찾기",
      useCase: "지난주에 끝내지 못하고 넘어온 일이 쌓였을 때, 무엇부터 풀지 정하는 데 활용합니다.",
      reason: "밀린 일은 대부분 양이 많아서가 아니라 한 군데에서 멈춰 있기 때문에 생깁니다.",
      steps: ["지난주에 넘어온 일을 전부 적습니다.", "각각 멈춘 이유를 한 줄로 씁니다.", "가장 많이 나온 이유 한 가지를 이번 주 과제로 올립니다."],
      caution: "멈춘 이유를 사람 탓으로 적으면 다음 주에도 같은 자리에서 막힙니다. 절차와 자료 기준으로 적으세요.",
      tip: "외부 답변을 기다리느라 멈춘 일은 월요일 오전에 한꺼번에 재촉하면 한 주가 통째로 빨라집니다.",
      referenceUrls: ["https://www.sbiz24.kr/"],
      keywords: ["병목", "업무개선", "주간계획"],
    },
    {
      id: "sun-weekly-sales-check",
      title: "주간 매출 점검을 15분으로 줄이는 표",
      useCase: "한 주의 매출을 돌아보되 회계 자료를 따로 정리할 시간이 없을 때 활용합니다.",
      reason: "금액만 보면 좋아졌는지 나빠졌는지는 알아도 무엇을 바꿔야 할지는 보이지 않습니다.",
      steps: ["매출, 건수, 건당 금액 세 칸만 적습니다.", "지난주와 같은 기준으로 비교합니다.", "숫자가 움직인 이유를 한 줄로 덧붙입니다."],
      caution: "세금계산서 발행 기준과 입금 기준을 섞으면 비교가 어긋납니다. 한 가지 기준으로 통일하세요.",
      tip: "건수와 건당 금액을 나눠 보면 손님이 줄었는지 단가가 내렸는지 바로 구분됩니다.",
      referenceUrls: ["https://www.hometax.go.kr/"],
      keywords: ["매출점검", "주간보고", "경영기록"],
    },
    {
      id: "sun-stop-doing",
      title: "다음 주에 멈출 일을 정하는 기준",
      useCase: "새 과제를 추가해야 하는데 이미 일정이 가득 찼을 때 활용합니다.",
      reason: "새 일을 더하기만 하면 기존 업무의 질이 먼저 떨어집니다. 멈출 일을 같이 정해야 실행됩니다.",
      steps: ["이번 주에 한 일을 결과가 남은 일과 남지 않은 일로 나눕니다.", "결과가 남지 않은 일 중 가장 시간을 많이 쓴 것을 고릅니다.", "다음 주에는 멈추거나 횟수를 줄여 봅니다."],
      caution: "고객 응대와 법적 의무가 있는 업무는 멈출 대상이 아닙니다. 방식만 바꾸세요.",
      tip: "멈춘 일을 2주 뒤에 다시 보면, 정말 필요 없던 일인지 잠시 미룬 일인지 구분됩니다.",
      referenceUrls: ["https://www.sbiz24.kr/"],
      keywords: ["업무정리", "시간관리", "우선순위"],
    },
  ],
  1: [
    {
      id: "mon-screen-program",
      title: "지원사업 공고를 10분 안에 거르는 순서",
      useCase: "새 공고를 발견했을 때 우리 회사가 실제로 신청할 수 있는지 빠르게 판단하는 데 활용합니다.",
      reason: "지원금액만 먼저 보면 지역, 업력, 업종 제한을 뒤늦게 발견해 준비 시간을 낭비하기 쉽습니다.",
      steps: ["신청 지역과 업력 기준을 먼저 확인합니다.", "지원 제외 대상과 중복수혜 제한을 확인합니다.", "자부담, 제출서류, 마감 시각을 한 줄로 정리합니다."],
      caution: "요약 게시물은 탐색용입니다. 최종 신청 판단은 반드시 원문 공고문과 첨부파일을 기준으로 하세요.",
      tip: "조건 충족, 보완 필요, 신청 제외 세 칸으로 나누면 여러 공고를 비교하기 쉬워집니다.",
      referenceUrls: ["https://www.bizinfo.go.kr/", "https://www.k-startup.go.kr/"],
      keywords: ["지원사업", "공고검토", "체크리스트"],
    },
    {
      id: "mon-plan-first-page",
      title: "사업계획서 첫 장에서 평가위원이 보는 것",
      useCase: "지원사업 사업계획서를 처음 쓰거나 분량을 줄여야 할 때 활용합니다.",
      reason: "평가위원은 짧은 시간에 여러 건을 봅니다. 첫 장에서 무엇을 하는 회사인지 걸리면 뒤 내용이 잘 읽히지 않습니다.",
      steps: ["누구의 어떤 문제를 푸는지 한 문장으로 적습니다.", "지금까지의 실적이나 준비 상태를 숫자로 적습니다.", "지원금을 어디에 쓰고 무엇이 달라지는지 적습니다."],
      caution: "아직 하지 않은 일을 완료한 것처럼 적으면 현장평가에서 확인됩니다. 계획은 계획으로 구분해 쓰세요.",
      tip: "전문용어를 줄이고 숫자를 늘리면 같은 분량에서 설득력이 올라갑니다.",
      referenceUrls: ["https://www.k-startup.go.kr/"],
      keywords: ["사업계획서", "평가", "지원사업"],
    },
    {
      id: "mon-after-selection",
      title: "선정된 뒤에 더 중요한 정산 준비",
      useCase: "지원사업에 선정된 직후, 집행과 증빙 방식을 정할 때 활용합니다.",
      reason: "집행 규정을 모른 채 먼저 쓰면 인정받지 못해 자부담으로 떠안는 경우가 생깁니다.",
      steps: ["협약서와 운영지침에서 인정 비목을 먼저 확인합니다.", "집행 전에 견적·계약·검수 순서를 정합니다.", "증빙 파일을 비목별 폴더로 나눠 그때그때 모읍니다."],
      caution: "비목 변경과 사전 승인 절차는 사업마다 다릅니다. 임의로 바꾸지 말고 주관기관에 먼저 확인하세요.",
      tip: "정산 담당자를 한 명 정해 두면 자료 요청이 왔을 때 하루 만에 회신할 수 있습니다.",
      referenceUrls: ["https://www.bizinfo.go.kr/"],
      keywords: ["정산", "증빙", "협약", "지원사업"],
    },
    {
      id: "mon-duplicate-support",
      title: "중복지원 제한을 미리 확인하는 방법",
      useCase: "여러 지원사업을 같은 기간에 신청하려고 할 때 활용합니다.",
      reason: "같은 내용으로 두 곳의 지원을 받으면 환수 대상이 될 수 있어, 신청 전에 범위를 갈라 둬야 합니다.",
      steps: ["진행 중인 지원사업의 과제명과 지원 내용을 적어 둡니다.", "새 공고의 중복지원 제한 조항을 찾아 읽습니다.", "겹치는 부분이 있으면 신청 범위를 나누거나 순서를 미룹니다."],
      caution: "같은 기관의 다른 사업이라도 지원 성격이 겹치면 제한될 수 있습니다. 판단이 서지 않으면 담당자에게 문의하세요.",
      tip: "회사의 지원 이력을 한 장으로 관리하면 공고를 볼 때마다 확인 시간이 크게 줄어듭니다.",
      referenceUrls: ["https://www.bizinfo.go.kr/"],
      keywords: ["중복지원", "지원이력", "신청관리"],
    },
  ],
  2: [
    {
      id: "tue-ai-check4",
      title: "AI 답변을 업무에 쓰기 전 확인할 4가지",
      useCase: "시장조사 요약, 제안서 초안, 고객 안내문처럼 AI가 만든 내용을 실제 업무에 반영하기 전에 활용합니다.",
      reason: "AI는 그럴듯한 문장을 빠르게 만들지만 출처, 최신성, 숫자, 개인정보까지 자동으로 보증하지는 않습니다.",
      steps: ["숫자와 날짜는 원문 출처에서 다시 확인합니다.", "법률·세무·지원제도는 공식 사이트의 최신 공고와 대조합니다.", "회사명, 고객정보, 계약내용 같은 민감정보가 포함됐는지 점검합니다.", "최종 문장을 우리 고객이 이해할 표현으로 다시 다듬습니다."],
      caution: "출처가 표시되지 않은 통계나 지원조건은 그대로 전달하지 말고 ‘공식 확인 필요’라고 구분하세요.",
      tip: "AI에게 답을 다시 묻기보다 ‘확인이 필요한 사실만 표로 분리해 줘’라고 요청하면 검수 시간이 줄어듭니다.",
      referenceUrls: ["https://www.privacy.go.kr/", "https://www.law.go.kr/"],
      keywords: ["AI검수", "팩트체크", "개인정보", "업무자동화"],
    },
    {
      id: "tue-meeting-notes",
      title: "회의록 정리를 5분으로 줄이는 순서",
      useCase: "미팅이 끝난 뒤 내용을 정리해 관련자에게 공유할 때 활용합니다.",
      reason: "회의록은 길이보다 다음 행동이 정해졌는지가 중요합니다. 형식을 고정하면 정리 시간이 줄어듭니다.",
      steps: ["결정된 것만 먼저 적습니다.", "담당과 기한이 정해진 일을 한 줄씩 적습니다.", "결정하지 못한 것은 다음 확인 시점과 함께 남깁니다."],
      caution: "녹음과 자동 기록은 참석자에게 미리 알리고 동의를 받으세요.",
      tip: "회의가 끝나기 5분 전에 ‘결정된 것’만 소리 내어 확인하면 정리할 내용이 거의 남지 않습니다.",
      referenceUrls: ["https://www.privacy.go.kr/"],
      keywords: ["회의록", "업무공유", "생산성"],
    },
    {
      id: "tue-template-first",
      title: "반복 문서는 글이 아니라 양식부터 고칩니다",
      useCase: "견적서, 안내문, 보고서처럼 매번 비슷한 문서를 만드는 업무에 활용합니다.",
      reason: "같은 문서를 매번 새로 쓰면 시간도 들고 내용도 사람마다 달라집니다.",
      steps: ["최근에 만든 같은 종류의 문서 3건을 나란히 봅니다.", "항상 같은 부분과 매번 달라지는 부분을 표시합니다.", "같은 부분만 남긴 빈 양식을 만들어 공용 폴더에 둡니다."],
      caution: "양식에 고객사명이나 금액 같은 지난 건의 내용이 남지 않았는지 확인하고 공유하세요.",
      tip: "달라지는 자리에 ‘[고객사명]’처럼 눈에 띄는 표시를 넣으면 수정 누락이 줄어듭니다.",
      referenceUrls: ["https://www.sbiz24.kr/"],
      keywords: ["문서양식", "표준화", "업무효율"],
    },
    {
      id: "tue-ai-house-rule",
      title: "업무에 AI를 쓰기 전 정해 둘 사내 기준 세 줄",
      useCase: "직원이 각자 AI 도구를 쓰기 시작했을 때, 회사 차원의 기준을 정하는 데 활용합니다.",
      reason: "기준이 없으면 고객 자료가 외부 서비스에 그대로 올라가거나 확인 없이 문서에 반영됩니다.",
      steps: ["올려도 되는 자료와 안 되는 자료를 구분해 적습니다.", "결과물은 담당자가 확인한 뒤 사용한다고 정합니다.", "고객에게 나가는 문서는 사람 이름으로 책임진다고 정합니다."],
      caution: "고객사와 비밀유지 약정이 있는 자료는 사전 동의 없이 외부 도구에 입력하지 마세요.",
      tip: "긴 규정 대신 세 줄짜리 기준을 먼저 붙여 두고, 사례가 쌓이면 보완하는 편이 지켜집니다.",
      referenceUrls: ["https://www.privacy.go.kr/"],
      keywords: ["AI운영기준", "보안", "내부규정"],
    },
  ],
  3: [
    {
      id: "wed-inquiry-classify",
      title: "고객 문의를 매출 자료로 바꾸는 분류법",
      useCase: "전화, 채팅, 댓글로 반복되는 고객 질문을 상품 개선과 콘텐츠 기획에 활용합니다.",
      reason: "반복 질문은 고객이 구매 전에 느끼는 불안과 정보 부족을 보여주는 가장 가까운 자료입니다.",
      steps: ["문의 내용을 가격·기능·배송·신뢰·사용법으로 분류합니다.", "일주일 동안 반복 횟수를 기록합니다.", "가장 많은 질문부터 상세페이지와 안내문에 반영합니다."],
      caution: "고객 이름과 연락처는 분석표에서 제외하고 문의 내용만 익명으로 정리하세요.",
      tip: "답변 시간을 줄이는 것보다 질문 자체가 생기지 않도록 판매 페이지를 고치는 것이 먼저입니다.",
      referenceUrls: ["https://www.privacy.go.kr/"],
      keywords: ["고객문의", "VOC", "매출", "상세페이지"],
    },
    {
      id: "wed-first-screen",
      title: "고객이 가장 먼저 읽는 자리에 무엇을 둘까",
      useCase: "홈페이지 첫 화면이나 상세페이지 맨 위를 정리할 때 활용합니다.",
      reason: "방문자는 몇 초 안에 머물지 떠날지 정합니다. 첫 화면이 회사 소개로 가득하면 판단할 근거가 없습니다.",
      steps: ["무엇을 해 주는 곳인지 한 줄로 적습니다.", "누구를 위한 것인지 덧붙입니다.", "다음에 할 행동(문의·상담·구매) 버튼을 한 개만 둡니다."],
      caution: "실적과 수상 이력은 근거 자료가 있는 범위에서만 표기하세요.",
      tip: "버튼이 여러 개면 아무것도 누르지 않습니다. 첫 화면에서는 한 가지만 권하세요.",
      referenceUrls: ["https://www.kca.go.kr/"],
      keywords: ["홈페이지", "첫화면", "전환", "상세페이지"],
    },
    {
      id: "wed-review-to-proof",
      title: "후기 한 줄을 다음 고객의 결정 근거로 쓰는 법",
      useCase: "받아 둔 고객 후기를 홍보물이나 제안서에 활용할 때 참고합니다.",
      reason: "칭찬만 담긴 후기보다, 어떤 상황에서 무엇이 좋아졌는지 적힌 한 줄이 설득에 쓰입니다.",
      steps: ["후기에서 상황·문제·결과가 드러난 문장을 고릅니다.", "같은 고민을 가진 고객이 볼 자리에 배치합니다.", "사용 전에 고객에게 공개 범위를 확인합니다."],
      caution: "회사명과 담당자명을 쓰려면 반드시 사전 동의를 받고, 내용은 고치지 말고 그대로 인용하세요.",
      tip: "후기를 받을 때 ‘무엇이 달라졌는지’를 물으면 그대로 쓸 수 있는 문장이 돌아옵니다.",
      referenceUrls: ["https://www.ftc.go.kr/"],
      keywords: ["후기", "사례", "브랜딩", "신뢰"],
    },
    {
      id: "wed-one-sentence",
      title: "우리 회사를 한 문장으로 설명하는 연습",
      useCase: "박람회, 미팅, 전화 응대처럼 짧은 시간에 회사를 소개해야 할 때 활용합니다.",
      reason: "설명이 길어지면 듣는 사람이 기억하는 내용이 오히려 줄어듭니다.",
      steps: ["‘누구의 어떤 문제를 어떻게 해결한다’ 형태로 적습니다.", "업계 사람만 아는 용어를 일상어로 바꿉니다.", "직원 모두가 같은 문장을 쓰도록 공유합니다."],
      caution: "사업 범위를 실제보다 넓게 말하면 이후 상담에서 기대와 어긋납니다.",
      tip: "처음 만난 사람에게 말해 보고 되묻는 질문이 없으면 문장이 정리된 것입니다.",
      referenceUrls: ["https://www.sbiz24.kr/"],
      keywords: ["브랜딩", "소개문", "영업"],
    },
  ],
  4: [
    {
      id: "thu-evidence-15min",
      title: "사업용 증빙을 매주 15분으로 끝내는 방법",
      useCase: "대표자가 카드전표, 세금계산서, 계좌이체 내역을 월말에 한꺼번에 찾는 상황을 줄이는 데 활용합니다.",
      reason: "증빙을 거래 직후 분류하면 누락을 줄이고 세무대리인에게 전달할 자료도 선명해집니다.",
      steps: ["사업용 계좌와 카드를 개인 용도와 분리합니다.", "매주 같은 요일에 미확인 거래만 점검합니다.", "거래 목적을 한 줄 메모하고 증빙 파일명을 날짜와 거래처로 통일합니다."],
      caution: "비용 인정 여부와 증빙 기준은 거래 성격에 따라 달라질 수 있으므로 국세청 또는 세무전문가에게 확인하세요.",
      tip: "파일을 많이 모으는 것보다 ‘누가, 왜, 어떤 사업을 위해 썼는지’를 설명할 수 있게 만드는 것이 중요합니다.",
      referenceUrls: ["https://www.hometax.go.kr/"],
      keywords: ["증빙", "세무", "사업용계좌", "경비관리"],
    },
    {
      id: "thu-contract-four-lines",
      title: "계약서에서 먼저 확인할 네 줄",
      useCase: "용역·납품 계약서를 받았을 때 서명 전에 빠르게 확인하는 데 활용합니다.",
      reason: "분쟁은 대부분 금액이 아니라 범위와 기한, 책임 범위가 흐릿해서 생깁니다.",
      steps: ["업무 범위와 산출물을 확인합니다.", "대금 지급 시점과 조건을 확인합니다.", "변경·추가 요청을 처리하는 방법을 확인합니다.", "해지와 손해배상 조항을 확인합니다."],
      caution: "금액이 크거나 기간이 긴 계약은 서명 전에 법률 전문가의 검토를 받으세요.",
      tip: "구두로 합의한 내용은 계약서나 회신 메일에 남겨야 나중에 근거가 됩니다.",
      referenceUrls: ["https://www.law.go.kr/"],
      keywords: ["계약서", "리스크", "실무"],
    },
    {
      id: "thu-first-hire",
      title: "직원을 처음 뽑을 때 준비할 것",
      useCase: "대표 혼자 일하다가 첫 직원을 채용하려 할 때 활용합니다.",
      reason: "채용은 면접보다 그 뒤의 서류와 절차에서 실수가 생깁니다.",
      steps: ["맡길 업무와 근무 조건을 문서로 정리합니다.", "근로계약서를 작성해 서면으로 교부합니다.", "4대보험 취득 신고와 급여 지급 일정을 정합니다."],
      caution: "근로조건 명시와 계약서 교부는 법에 정해진 의무입니다. 구두 합의로 대신하지 마세요.",
      tip: "첫 두 주에 할 일을 미리 적어 두면 새 직원이 묻는 시간이 크게 줄어듭니다.",
      referenceUrls: ["https://www.moel.go.kr/", "https://www.work24.go.kr/"],
      keywords: ["채용", "근로계약", "4대보험"],
    },
    {
      id: "thu-cash-calendar",
      title: "자금 흐름을 달력으로 보는 법",
      useCase: "매출은 있는데 자금이 부족하다고 느껴질 때 활용합니다.",
      reason: "들어오는 날과 나가는 날이 어긋나면 이익이 나도 자금이 비는 시점이 생깁니다.",
      steps: ["이번 달 입금 예정일을 달력에 적습니다.", "급여·임대료·세금 등 고정 지출일을 같은 달력에 적습니다.", "잔액이 가장 낮아지는 날을 찾아 미리 대비합니다."],
      caution: "예상 입금일은 계약서나 거래처 확인을 기준으로 적고, 희망 일정으로 적지 마세요.",
      tip: "부가가치세와 법인세처럼 분기·연 단위 지출은 매달 나눠 적어 두면 갑작스럽지 않습니다.",
      referenceUrls: ["https://www.hometax.go.kr/", "https://www.kosmes.or.kr/"],
      keywords: ["자금계획", "현금흐름", "경영관리"],
    },
  ],
  5: [
    {
      id: "fri-after-sale-7days",
      title: "재구매를 부르는 판매 후 7일 관리",
      useCase: "상품이나 서비스를 판매한 뒤 고객 경험을 확인하고 후기와 재구매로 연결할 때 활용합니다.",
      reason: "판매 직후의 작은 불편을 먼저 발견하면 불만이 커지는 것을 막고 다음 상품 개선 자료도 얻을 수 있습니다.",
      steps: ["이용 시작에 필요한 안내를 판매 직후 전달합니다.", "3일 안에 사용 중 불편 여부를 묻습니다.", "7일째에는 만족한 지점과 개선 의견을 짧게 요청합니다."],
      caution: "반복적인 광고 메시지나 수신 동의 없는 홍보 발송은 피하고 필요한 안내 중심으로 운영하세요.",
      tip: "후기를 부탁하기 전에 고객이 결과를 얻었는지 먼저 확인하면 응답의 질이 달라집니다.",
      referenceUrls: ["https://www.kca.go.kr/"],
      keywords: ["재구매", "고객관리", "후기", "사후관리"],
    },
    {
      id: "fri-price-raise",
      title: "가격을 올리기 전에 확인할 세 가지",
      useCase: "원가가 오르거나 일정이 꽉 찼을 때 가격 조정을 검토하며 활용합니다.",
      reason: "가격은 숫자만의 문제가 아니라 제공 범위와 함께 설명돼야 받아들여집니다.",
      steps: ["현재 가격에 포함된 범위를 적어 봅니다.", "최근 늘어난 작업과 비용을 확인합니다.", "기존 고객에게 적용할 시점과 안내 방법을 정합니다."],
      caution: "이미 계약한 건의 금액을 소급해 바꾸지 말고, 적용 시점을 명확히 구분해 안내하세요.",
      tip: "가격을 올리기 어렵다면 포함 범위를 줄여 선택지를 나누는 방법도 있습니다.",
      referenceUrls: ["https://www.ftc.go.kr/"],
      keywords: ["가격정책", "수익성", "고객안내"],
    },
    {
      id: "fri-single-product-risk",
      title: "잘 팔리는 하나에 기대고 있지는 않은지",
      useCase: "특정 상품이나 특정 고객사 비중이 커졌을 때 점검하며 활용합니다.",
      reason: "한 곳의 사정이 바뀌면 매출 전체가 흔들리는 구조는 평소에 잘 보이지 않습니다.",
      steps: ["최근 1년 매출을 고객사별·상품별로 나눠 봅니다.", "가장 큰 한 곳의 비중을 계산합니다.", "그 비중이 줄어들 경우의 대안을 한 가지 적어 둡니다."],
      caution: "비중이 높다는 사실 자체가 문제는 아닙니다. 대안이 없는 상태가 위험합니다.",
      tip: "새 고객을 늘리기 어렵다면, 기존 고객에게 제공할 두 번째 상품을 먼저 만드는 편이 빠릅니다.",
      referenceUrls: ["https://www.kosmes.or.kr/"],
      keywords: ["매출구조", "리스크", "경영전략"],
    },
    {
      id: "fri-owner-delegate",
      title: "대표가 직접 해야 할 일과 넘길 일",
      useCase: "대표의 시간이 부족하고 직원이 기다리는 일이 생길 때 활용합니다.",
      reason: "결정이 한 사람에게 몰리면 조직 전체의 속도가 그 사람의 일정에 묶입니다.",
      steps: ["이번 주에 대표가 한 일을 결정·확인·실무로 나눕니다.", "실무에 해당하는 일을 먼저 넘깁니다.", "확인에 해당하는 일은 판단 기준을 글로 적어 함께 넘깁니다."],
      caution: "기준 없이 넘기면 결국 되돌아옵니다. 어디까지 스스로 정해도 되는지 범위를 같이 정하세요.",
      tip: "되돌아오는 질문을 모아 보면 다음에 넘길 기준이 저절로 정리됩니다.",
      referenceUrls: ["https://www.work24.go.kr/"],
      keywords: ["위임", "조직운영", "의사결정"],
    },
  ],
  6: [
    {
      id: "sat-weekly-retro",
      title: "대표의 주간 회고를 남기는 세 문장",
      useCase: "한 주의 매출과 업무를 돌아보되 긴 보고서를 쓸 시간이 없을 때 활용합니다.",
      reason: "짧은 기록이 쌓이면 감으로 내린 결정과 실제 결과의 차이를 확인할 수 있습니다.",
      steps: ["이번 주 가장 잘한 선택을 한 문장으로 씁니다.", "예상과 달랐던 결과를 한 문장으로 씁니다.", "다음 주에 멈추거나 바꿀 행동을 한 문장으로 씁니다."],
      caution: "성과를 평가하는 데 그치지 말고 다음 행동이 달라지도록 구체적으로 적으세요.",
      tip: "매출 숫자 하나와 고객 반응 하나를 함께 기록하면 다음 달 의사결정 자료로 쓰기 좋습니다.",
      referenceUrls: ["https://www.sbiz24.kr/"],
      keywords: ["주간회고", "의사결정", "경영기록"],
    },
    {
      id: "sat-before-registration",
      title: "사업자등록 전에 정하고 가는 네 가지",
      useCase: "창업을 준비하며 사업자등록을 앞두고 있을 때 활용합니다.",
      reason: "등록 후에 바꾸려면 거래처 안내와 서류 정정이 함께 따라옵니다.",
      steps: ["상호와 사업장 주소를 정합니다.", "업태와 종목을 실제 할 일에 맞춰 정합니다.", "개업일과 과세 유형을 확인합니다.", "사업용 계좌를 따로 만듭니다."],
      caution: "업종에 따라 인허가나 신고가 먼저 필요한 경우가 있습니다. 등록 전에 확인하세요.",
      tip: "앞으로 할 일까지 업종에 미리 넣어 두면 나중에 추가 신청하는 수고를 덜 수 있습니다.",
      referenceUrls: ["https://www.hometax.go.kr/", "https://www.sbiz24.kr/"],
      keywords: ["창업준비", "사업자등록", "업종"],
    },
    {
      id: "sat-sole-or-corp",
      title: "개인사업자와 법인, 지금 무엇으로 시작할까",
      useCase: "창업 형태를 정하지 못했을 때 판단 기준을 잡는 데 활용합니다.",
      reason: "세금만 보고 정하면 거래 형태와 투자 계획에서 다시 바꿔야 하는 경우가 생깁니다.",
      steps: ["예상 매출 규모와 이익 수준을 적어 봅니다.", "거래처가 법인을 요구하는지 확인합니다.", "투자 유치나 동업 계획이 있는지 확인합니다."],
      caution: "세율 비교만으로 결정하기 어렵습니다. 설립·유지 비용과 의무까지 포함해 세무전문가와 상담하세요.",
      tip: "법인 전환은 나중에도 가능합니다. 지금 확실한 조건부터 맞추는 편이 안전합니다.",
      referenceUrls: ["https://www.hometax.go.kr/", "https://www.iros.go.kr/"],
      keywords: ["창업형태", "개인사업자", "법인"],
    },
    {
      id: "sat-first-customers",
      title: "첫 고객 열 명을 만나는 가장 빠른 길",
      useCase: "상품은 준비됐는데 어디서 고객을 만나야 할지 모를 때 활용합니다.",
      reason: "광고를 먼저 돌리면 돈은 쓰지만 누가 왜 샀는지는 남지 않습니다.",
      steps: ["이미 같은 고민을 말하던 사람을 먼저 적어 봅니다.", "직접 설명하고 반응을 듣습니다.", "구매하지 않은 이유를 그대로 기록합니다."],
      caution: "지인 구매는 시장 반응과 다를 수 있습니다. 모르는 고객의 반응을 따로 구분해 기록하세요.",
      tip: "열 명의 거절 이유가 모이면 상세페이지에 써야 할 문장이 보입니다.",
      referenceUrls: ["https://www.k-startup.go.kr/", "https://www.sbiz24.kr/"],
      keywords: ["초기고객", "검증", "창업"],
    },
  ],
};

/** 요일 순서대로 늘어놓은 전체 주제. 요일 묶음을 다 쓴 날에 씁니다. */
function allTopics(weekday: number) {
  const order = [0, 1, 2, 3, 4, 5, 6].map((day) => (weekday + day) % 7);
  return order.flatMap((day) => AFTERNOON_TOPICS[day] || []);
}

export type TopicUsage = { title: string; usedOn?: string | null };

function normalize(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * 오늘 쓸 주제를 고릅니다.
 *
 * - 방금 버린 주제(excludeTitles)는 건너뜁니다.
 * - 한 번도 쓰지 않은 주제를 먼저 씁니다.
 * - 모두 써 봤다면 가장 오래전에 쓴 것부터 다시 씁니다.
 * - 요일 묶음이 모두 걸러지면 다른 요일 주제까지 넓혀서 찾습니다.
 */
export function pickAfternoonTopic({
  weekday,
  usage = [],
  excludeTitles = [],
}: {
  weekday: number;
  usage?: TopicUsage[];
  excludeTitles?: string[];
}) {
  const weekdayPool = AFTERNOON_TOPICS[weekday] || AFTERNOON_TOPICS[4] || [];
  const excluded = new Set(excludeTitles.map(normalize));
  const lastUsed = new Map<string, string>();
  for (const item of usage) {
    if (!item?.title) continue;
    const key = normalize(item.title);
    const when = item.usedOn || "0000-00-00";
    const previous = lastUsed.get(key);
    if (!previous || when > previous) lastUsed.set(key, when);
  }

  function choose(pool: AfternoonTopic[], honorExclusions: boolean) {
    const candidates = honorExclusions
      ? pool.filter((topic) => !excluded.has(normalize(topic.title)))
      : pool;
    if (!candidates.length) return null;
    return candidates
      .map((topic, index) => ({ topic, index, usedOn: lastUsed.get(normalize(topic.title)) || "" }))
      .sort((left, right) => (left.usedOn === right.usedOn
        ? left.index - right.index
        : left.usedOn.localeCompare(right.usedOn)))[0];
  }

  const fromWeekday = choose(weekdayPool, true);
  if (fromWeekday) {
    return {
      topic: fromWeekday.topic,
      scope: "weekday" as const,
      reused: Boolean(fromWeekday.usedOn),
      poolSize: weekdayPool.length,
    };
  }
  const fromAll = choose(allTopics(weekday), true);
  if (fromAll) {
    return { topic: fromAll.topic, scope: "all" as const, reused: Boolean(fromAll.usedOn), poolSize: allTopics(weekday).length };
  }
  const forced = choose(weekdayPool, false);
  if (!forced) throw new Error("오후 콘텐츠 주제 보관함이 비어 있습니다.");
  return { topic: forced.topic, scope: "forced" as const, reused: true, poolSize: weekdayPool.length };
}

/** 카카오톡에 그대로 붙일 수 있는 본문. 상담 문구는 게시 단계에서 붙입니다. */
export function renderAfternoonBody(topic: AfternoonTopic) {
  return `📌 오늘의 울림 비즈니스 팁

[${topic.title}]

어디에 쓰이나요?
${topic.useCase}

왜 필요한가요?
${topic.reason}

실무 적용 순서
${topic.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")}

주의할 점
${topic.caution}

💡 울림컴퍼니 팁
${topic.tip}`;
}
