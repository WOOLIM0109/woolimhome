/**
 * 지역 이름표 (2026-12-28).
 *
 * 판정은 시·도 17개 이름만 알아서, 공고가 「부천소재 금형 기업」 · 「칠곡군 내 사업장」 · 「관내 농업인」처럼
 * 시·군·구로 적으면 어느 시·도인지 몰라 '확인 필요' 로 남겼다 (12-24 실측: 부산 회사 기준 61건).
 * 여기서는 그런 이름을 시·도로 바꿔 준다.
 *
 * 지키는 것
 *   - **헷갈리면 모른다고 한다.** 중구·동구·서구·남구·북구·강서구·고성군·광주시처럼 여러 시·도에 있는 이름은
 *     시·도가 같이 적혀 있을 때만 쓴다.
 *   - 시·군·구 이름은 **토막 단위**로만 맞댄다. '고령(高齡)'·'음성(音聲)'·'부여(附與)'·'화성' 같은 보통 말이
 *     글 속에 섞여 있어도 지역으로 읽지 않게, 공고 지역 칸의 토막이 이름과 통째로 같을 때만 본다.
 */

export const PROVINCES: Array<[string, string[]]> = [
  ["부산", ["부산", "부산시", "부산광역시"]], ["서울", ["서울", "서울시", "서울특별시"]],
  ["대구", ["대구", "대구시", "대구광역시"]], ["인천", ["인천", "인천시", "인천광역시"]],
  ["광주", ["광주광역시"]], ["대전", ["대전", "대전시", "대전광역시"]],
  ["울산", ["울산", "울산시", "울산광역시"]], ["세종", ["세종", "세종시", "세종특별자치시"]],
  ["경기", ["경기", "경기도"]], ["강원", ["강원", "강원도", "강원특별자치도"]],
  ["충북", ["충북", "충청북도"]], ["충남", ["충남", "충청남도"]],
  ["전북", ["전북", "전라북도", "전북특별자치도"]], ["전남", ["전남", "전라남도"]],
  ["경북", ["경북", "경상북도"]], ["경남", ["경남", "경상남도"]],
  ["제주", ["제주", "제주도", "제주특별자치도"]],
];

/** 여러 시·도를 묶어 부르는 말. */
const AREAS: Array<[RegExp, string[]]> = [
  [/^(?:전남광주|전남광주통합특별시|광주전남)$/, ["전남", "광주"]],
  [/^대경권$/, ["대구", "경북"]],
  [/^(?:동남권|부울경)$/, ["부산", "울산", "경남"]],
  [/^영남권$/, ["부산", "대구", "울산", "경북", "경남"]],
  [/^호남권$/, ["광주", "전남", "전북"]],
  [/^충청권$/, ["대전", "세종", "충북", "충남"]],
  [/^충청호남권$/, ["대전", "세종", "충북", "충남", "광주", "전남", "전북"]],
  [/^수도권$/, ["서울", "인천", "경기"]],
  [/^경인권$/, ["인천", "경기"]],
  // 「비수도권(서울·인천·경기·해외 제외)」 — 괄호 안 설명은 지운 뒤에 맞댄다.
  [/^비수도권$/, ["부산", "대구", "광주", "대전", "울산", "세종", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"]],
];

/** 시·군 (접미사 없이). 한 시·도에만 있는 이름만. */
const CITIES: Record<string, string> = {};
const AMBIGUOUS = new Set(["중구", "동구", "서구", "남구", "북구", "강서구", "고성군", "고성", "광주시", "광주"]);
function add(province: string, names: string, suffix: string) {
  for (const name of names.split(" ")) CITIES[`${name}${suffix}`] = province;
}
add("서울", "종로 용산 성동 광진 동대문 중랑 성북 강북 도봉 노원 은평 서대문 마포 양천 구로 금천 영등포 동작 관악 서초 강남 송파 강동", "구");
add("부산", "영도 부산진 동래 해운대 사하 금정 연제 수영 사상", "구");
add("부산", "기장", "군");
add("대구", "수성 달서", "구");
add("대구", "달성 군위", "군");
add("인천", "미추홀 연수 남동 부평 계양", "구");
add("인천", "강화 옹진", "군");
add("광주", "광산", "구");
add("대전", "유성 대덕", "구");
add("울산", "울주", "군");
add("경기", "수원 성남 의정부 안양 부천 광명 평택 동두천 안산 고양 과천 구리 남양주 오산 시흥 군포 의왕 하남 용인 파주 이천 안성 김포 화성 양주 포천 여주", "시");
add("경기", "연천 가평 양평", "군");
add("강원", "춘천 원주 강릉 동해 태백 속초 삼척", "시");
add("강원", "홍천 횡성 영월 평창 정선 철원 화천 양구 인제 양양", "군");
add("충북", "청주 충주 제천", "시");
add("충북", "보은 옥천 영동 증평 진천 괴산 음성 단양", "군");
add("충남", "천안 공주 보령 아산 서산 논산 계룡 당진", "시");
add("충남", "금산 부여 서천 청양 홍성 예산 태안", "군");
add("전북", "전주 군산 익산 정읍 남원 김제", "시");
add("전북", "완주 진안 무주 장수 임실 순창 고창 부안", "군");
add("전남", "목포 여수 순천 나주 광양", "시");
add("전남", "담양 곡성 구례 고흥 보성 화순 장흥 강진 해남 영암 무안 함평 영광 장성 완도 진도 신안", "군");
add("경북", "포항 경주 김천 안동 구미 영주 영천 상주 문경 경산", "시");
add("경북", "의성 청송 영양 영덕 청도 고령 성주 칠곡 예천 봉화 울진 울릉", "군");
add("경남", "창원 진주 통영 사천 김해 밀양 거제 양산", "시");
add("경남", "의령 함안 창녕 남해 하동 산청 함양 거창 합천", "군");
add("제주", "제주 서귀포", "시");

/** 이름 + 붙는 말 ('부천소재', '칠곡군 내', '안성시에서'). 이름은 토막 앞머리에서만 찾는다. */
const TRAILING = /(?:소재|지역|관내|내|에서|에|의)$/;
/** 공고 자신의 지역을 가리키는 말. 어느 곳인지는 공고 제목으로 정한다. */
const RELATIVE = /^(?:관내|도내|道\s*내|시내|군내|구내|우리\s*(?:구|시|군|도)|당해\s*지역|해당\s*지역)$/;

export type Place = { provinces: string[]; district: string | null };

function provinceOf(token: string) {
  for (const [name, aliases] of PROVINCES) if (aliases.includes(token)) return name;
  return null;
}
/** 시·군·구 토막 하나. '부천' 처럼 접미사가 빠진 것도 받는다 (시·군만). */
function cityOf(token: string): { province: string; district: string } | null {
  const bare = token.replace(TRAILING, "");
  for (const candidate of [bare, `${bare}시`, `${bare}군`]) {
    if (AMBIGUOUS.has(candidate)) return null;
    if (CITIES[candidate]) return { province: CITIES[candidate], district: candidate };
  }
  return null;
}

/**
 * 공고 지역 칸의 값 하나를 시·도로 읽는다. 읽지 못하면 null — 부르는 쪽은 예전처럼 '확인 필요'.
 *   '부산' → 부산 / '부산광역시 기장군' → 부산·기장군 / '칠곡군' → 경북·칠곡군 / '경북 포항' → 경북·포항시
 *   '영남권' → 다섯 곳 / '관내' → relative (제목으로 정한다) / '동구' → null
 */
export function resolvePlace(value: string | null | undefined): Place | "nationwide" | "relative" | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\([^)]*\)/g, " ").replace(/[·ㆍ,]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text === "전국") return "nationwide";
  if (RELATIVE.test(text)) return "relative";
  // '칠곡군 내' · '부천 소재' — 뒤에 홀로 붙은 말은 뗀다.
  const trimmed = text.replace(/\s(?:내|소재|지역|관내|일원|일대)$/, "");
  if (trimmed !== text) return resolvePlace(trimmed);
  for (const [pattern, names] of AREAS) if (pattern.test(text)) return { provinces: names, district: null };
  const tokens = text.split(" ");
  const province = provinceOf(tokens[0]);
  const rest = province ? tokens.slice(1) : tokens;
  if (province && !rest.length) return { provinces: [province], district: null };
  if (rest.length !== 1) return null;
  // '부산광역시 동구' — 시·도가 적혀 있으면 겹치는 구 이름도 쓴다.
  if (province && /^[가-힣]{1,4}(?:시|군|구)$/.test(rest[0])) {
    const known = cityOf(rest[0]);
    if (known && known.province !== province) return null;
    return { provinces: [province], district: known?.district ?? rest[0] };
  }
  const city = cityOf(rest[0]);
  if (!city || (province && city.province !== province)) return null;
  return { provinces: [city.province], district: city.district };
}

/**
 * 공고 제목 앞의 [지역]. 기업마당은 지자체 공고 제목 앞에 「[경기] 용인시 …」처럼 낸 곳을 붙인다.
 * 괄호 안이 시·도 이름(또는 「대구ㆍ경북」·「전남광주」·「경기북부」)일 때만 쓴다.
 * 「[LH한국토지주택공사]」·「[대전창조경제혁신센터]」 같은 기관 이름은 쓰지 않는다.
 * 괄호 뒤에 시·군·구가 이어지면(「[부산] 영도구」) district 로 돌려준다 — 그 구 사업자만 받는 공고다.
 */
export function titlePlace(title: string | null | undefined): Place | null {
  if (typeof title !== "string") return null;
  const match = /^\s*\[([^\]]{1,20})\]\s*(\S*)/.exec(title);
  if (!match) return null;
  const inside = match[1].replace(/(?:북부|남부|동부|서부)$/, "");
  const provinces = new Set<string>();
  for (const part of inside.split(/[ㆍ·,/\s]+/).filter(Boolean)) {
    const area = AREAS.find(([pattern]) => pattern.test(part));
    if (area) { area[1].forEach((name) => provinces.add(name)); continue; }
    const name = provinceOf(part);
    if (!name) return null;
    provinces.add(name);
  }
  if (!provinces.size) return null;
  const next = match[2];
  let district: string | null = null;
  if (/^[가-힣]{1,4}(?:시|군|구)$/.test(next)) {
    const city = cityOf(next);
    district = city && provinces.has(city.province) ? city.district : AMBIGUOUS.has(next) || !city ? next : null;
  }
  return { provinces: [...provinces], district };
}
