/**
 * 무엇을 **매일 정독·전달 목록에 올릴지**, 그리고 **어느 기관 공고를 전국으로 볼지**
 * 한 곳에서 정합니다. (1단계 규칙 ③④⑤ · 2026-12-08)
 *
 * 왜 한 파일로 모으나. 같은 판단을 판정(`matching.ts`)·정독 목록(`agent-api.ts`)·
 * 고객사 전달(`customer-delivery.ts`) 세 곳이 따로 적어 두면, 한 곳만 고쳐 놓고
 * 고쳤다고 믿게 됩니다. 실제로 그 사고가 한 번 있었습니다 — 전달 쪽은 교육·행사
 * 공고를 빼는데 정독 목록은 빼지 않아, 같은 공고가 한쪽에만 보였습니다.
 */

/**
 * ③ **전국 단위 기관**. 이 기관의 공고에 지역 제한 문장이 없으면 '전국' 으로 봅니다.
 *
 * 왜 필요한가 (실측 2026-12-07): '공고 지역 요건의 확정 근거 정보 부족' 으로
 * '확인 필요' 가 된 짝 2,298건 중 **2,042건(89%)이 이 기관들의 공고**였습니다.
 * 중기부·기업마당·K-Startup 공고는 지역 제한이 없는 것이 정상인데, 우리는
 * **없는 조건을 못 찾았다고 사람을 부르고** 있었습니다.
 *
 * 기관 이름을 여기 적지 않고 `openchat_sources.category` 를 씁니다 — 게시판을
 * 더할 때 이 파일을 고치는 것을 잊어도 분류만 맞으면 따라옵니다.
 *
 * ★ 이것은 **'전국' 이라는 긍정 근거를 하나 주는 것뿐**입니다. 어떤 경우에도
 *   이것 때문에 탈락하지 않습니다. 그리고 공고에 지역 문장이 **있으면** 그
 *   문장이 먼저입니다 — 예: 'IP지역지식재산센터'(전문기관)의 대구 공고는
 *   원문에 '대구' 가 적혀 있어 여기 해당하지 않습니다.
 */
const NATIONWIDE_CATEGORIES = new Set(["중앙부처", "전문기관", "소상공인"]);

export function isNationwideSource(category: string | null | undefined) {
  return typeof category === "string" && NATIONWIDE_CATEGORIES.has(category.trim());
}

/**
 * ⑤ **정책자금 상품**. 우리가 상품표에서 만들어 공고처럼 올린 줄입니다.
 *
 * `external_id` 가 `funds:중진공키` · `funds:소진공키` 꼴입니다
 * (수집기 `gonggo/funds/programs.py` 의 `external_id`).
 *
 * 왜 매일 목록에서 빼나 (실측 2026-12-07): 37개 상품이 고객사 11곳에 대해
 * **407짝 전부 '후보'** 로 올라왔습니다. 떨어진 짝이 하나도 없습니다. 우리가
 * '지역: 전국' 을 근거와 함께 보내므로 확인된 일치가 항상 하나 생기고, 그러면
 * 모르는 것이 있어도 '조건부 후보' 가 되기 때문입니다. 이 407짝이 하루 정독
 * 8칸을 두고 그날 올라온 공고 525건과 경쟁했습니다.
 *
 * 정책자금은 **상시 상품**이라 '오늘 올라온 것' 과 성격이 다릅니다. 판정은
 * 그대로 두고(화면에서 상품별로 볼 수 있습니다) 매일 목록에서만 뺍니다.
 */
export function isPolicyFundProduct(externalId: string | null | undefined) {
  return typeof externalId === "string" && externalId.startsWith("funds:");
}

/**
 * ④ **돈을 주는 공고가 아닌 것**. 수요조사·설문·설명회·공모전·교육 따위입니다.
 *
 * 왜 필요한가 (실측 2026-12-07): 이엘그룹에게 미리 골라 둔 2건 중 하나가
 * **「부산광역시 신규 규제자유특구 사업발굴 수요조사 공고」** 였습니다.
 * 수요조사는 돈이 나오지 않습니다. 이런 것이 '맞는 지원사업' 으로 한 번 나가면
 * 그 한 번으로 믿음이 깨집니다.
 *
 * ★ **두 묶음으로 나눕니다.** 제목만 보고 거르면 돈이 함께 나오는 공고를 놓칩니다.
 *   수집기 DB 의 살아 있는 공고 1,513건에 한 묶음으로 돌려 보았더니, 실제로
 *   **「울주군 소상공인 직원 신규채용 인건비 지원사업」·「경남 채용연계 청년일자리
 *   지원사업」** 이 '채용' 때문에 걸렸습니다. 둘 다 돈이 나오는 공고입니다.
 *
 *   - `확실` — 돈이 나오지 않는 것이 분명한 말. 고객사에게 보내는 길에서 **뺍니다.**
 *   - `아마` — 돈이 함께 나올 수 있는 말. 빼지 않고, **뒤로 밀고 미리 고르지만
 *     않습니다.** 직원이 목록에서 보고 직접 고를 수 있습니다.
 */
const NON_GRANT_SURE = new RegExp([
  "수요\\s*조사", "실태\\s*조사", "설문", "의견\\s*수렴", "의견\\s*조회",
  "설명회", "간담회", "공청회", "박람회\\s*참관",
  "포상", "시상식", "세미나", "컨퍼런스",
].join("|"));
const NON_GRANT_MAYBE = new RegExp([
  "공모전", "경진\\s*대회", "경연\\s*대회",
  "교육생\\s*모집", "아카데미", "워크\\s*숍", "워크숍",
  "채용", "인턴\\s*모집",
].join("|"));

/** 돈이 나오지 않는 것이 **분명한** 공고인가. 전달에서 빼는 기준이다. */
export function isSurelyNonGrant(title: string | null | undefined) {
  return typeof title === "string" && NON_GRANT_SURE.test(title);
}

/**
 * 지원사업이 아닐 **가능성이 있는** 공고인가. 뒤로 밀고 미리 고르지 않는 기준이다.
 * 여기 걸려도 목록에서 사라지지는 않는다.
 */
export function isNonGrantNotice(title: string | null | undefined) {
  return typeof title === "string" && (NON_GRANT_SURE.test(title) || NON_GRANT_MAYBE.test(title));
}

/** 매일 정독 목록에서 아예 빼는 것. 지금은 정책자금 상품뿐입니다. */
export function outsideDailyReading(program: { external_id?: string | null }) {
  return isPolicyFundProduct(program.external_id);
}

/**
 * 고객사에게 보내는 길에서 **빼는** 것. 정책자금 상품과, 돈이 아닌 것이 분명한 공고.
 * '아마' 묶음은 여기서 빼지 않는다 — 목록에는 두고 미리 고르지만 않는다.
 */
export function outsideCustomerDelivery(program: { external_id?: string | null; title?: string | null }) {
  return isPolicyFundProduct(program.external_id) || isSurelyNonGrant(program.title);
}
