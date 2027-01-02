/**
 * 지금 보는 장과 바로 앞뒤 장의 번호를 돌려줍니다.
 *
 * 포트폴리오 뷰어는 보고 있는 한 장만 그려 두어서, 화살표를 누른 뒤에야
 * 다음 사진을 받기 시작했습니다. 옆 장을 미리 받아 두면 누르는 즉시 보입니다.
 * 한 프로젝트에 사진이 열 장까지 있어 전부 받지는 않고, 앞뒤 한 장씩만 준비합니다.
 */
export function slidesToKeepLoaded(activeIndex: number, total: number): number[] {
  if (!Number.isFinite(total) || total <= 0) return [];
  const active = ((Math.trunc(activeIndex) % total) + total) % total;
  return [...new Set([active, (active + 1) % total, (active - 1 + total) % total])];
}
