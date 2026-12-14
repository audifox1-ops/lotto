import type { Draw } from './types';

/**
 * 채점 화면에서 번호 한 개가 당첨 결과와 어떤 관계인지 나타내는 표시.
 * exact: 당첨 본번호 일치 · bonus: 보너스 일치 · near: 당첨 번호 ±1 근접 · none: 불일치
 */
export type GradeMark = 'exact' | 'bonus' | 'near' | 'none';

export interface MarkedNumber {
  n: number;
  mark: GradeMark;
}

export const GRADE_MARK_LABEL: Record<GradeMark, string> = {
  exact: '당첨 번호 일치',
  bonus: '보너스 번호 일치',
  near: '당첨 번호 ±1 근접',
  none: '불일치',
};

/** 한 게임의 번호마다 채점 표시를 붙인다. near 는 분석에서 쓰는 ±1 근접 번호 목록. */
export function gradeMarks(numbers: number[], draw: Draw, near: number[] = []): MarkedNumber[] {
  const winSet = new Set(draw.numbers);
  const nearSet = new Set(near);
  return numbers.map((n) => {
    if (winSet.has(n)) return { n, mark: 'exact' as const };
    if (n === draw.bonus) return { n, mark: 'bonus' as const };
    if (nearSet.has(n)) return { n, mark: 'near' as const };
    return { n, mark: 'none' as const };
  });
}

/** 당첨 본번호와 일치한 번호만 오름차순으로 돌려준다. */
export function matchedNumbers(numbers: number[], draw: Draw): number[] {
  const winSet = new Set(draw.numbers);
  return numbers.filter((n) => winSet.has(n)).sort((a, b) => a - b);
}

/**
 * 게임 한 줄 옆에 붙일 짧은 안내. 예) "3개 일치 (18, 26, 36) + 보너스 23"
 * 맞은 번호가 하나도 없으면 null (등수 표시만으로 충분하다).
 */
export function matchHint(numbers: number[], draw: Draw): string | null {
  const matched = matchedNumbers(numbers, draw);
  const bonusHit = numbers.includes(draw.bonus);
  if (matched.length === 0 && !bonusHit) return null;
  if (matched.length === 0) return `보너스 ${draw.bonus}만 일치`;
  const base = `${matched.length}개 일치 (${matched.join(', ')})`;
  return bonusHit ? `${base} + 보너스 ${draw.bonus}` : base;
}
