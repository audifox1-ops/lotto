/**
 * 비율 배열을 정수 퍼센트로 바꾸되 합이 정확히 100이 되게 한다 (최대 나머지 방식).
 * 예: [1/3, 1/3, 1/3] → [34, 33, 33]. 각각 반올림하면 33+33+33=99가 되어 "합 100%"와 어긋난다.
 */
export function sharesTo100(values: number[]): number[] {
  const total = values.reduce((s, v) => s + (Number.isFinite(v) && v > 0 ? v : 0), 0);
  if (values.length === 0 || total <= 0) return values.map(() => 0);
  const exact = values.map((v) => ((Number.isFinite(v) && v > 0 ? v : 0) / total) * 100);
  const floors = exact.map((x) => Math.floor(x));
  let remaining = 100 - floors.reduce((s, x) => s + x, 0);
  const order = exact
    .map((x, i) => ({ i, rest: x - Math.floor(x) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (remaining <= 0) break;
    floors[i] += 1;
    remaining -= 1;
  }
  return floors;
}
