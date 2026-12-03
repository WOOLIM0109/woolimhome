/** URL에서 받은 칼럼 slug를 DB에 저장된 원문 형태로 되돌린다. */
export function normalizeColumnSlug(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
