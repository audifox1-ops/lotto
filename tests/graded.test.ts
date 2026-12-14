import { describe, expect, it } from 'vitest';
import { gradeMarks, GRADE_MARK_LABEL, matchHint, matchedNumbers } from '../lib/lotto/graded';
import type { Draw } from '../lib/lotto/types';

/** 1254회 (2026-12-12): 24 33 36 39 41 43 · 보너스 23 */
const DRAW_1254: Draw = {
  round: 1254,
  date: '2026-12-12',
  numbers: [24, 33, 36, 39, 41, 43],
  bonus: 23,
  winAmounts: [null, null, null, null, 5000],
  winners: [null, null, null, null, 1],
  totalSales: null,
};

describe('gradeMarks', () => {
  it('당첨 본번호·보너스·근접·불일치를 구분한다', () => {
    const marks = gradeMarks([18, 21, 26, 36, 41, 23], DRAW_1254);
    expect(marks).toEqual([
      { n: 18, mark: 'none' },
      { n: 21, mark: 'none' },
      { n: 26, mark: 'none' },
      { n: 36, mark: 'exact' },
      { n: 41, mark: 'exact' },
      { n: 23, mark: 'bonus' },
    ]);
  });

  it('±1 근접 번호는 near 로 표시하고, 당첨 번호와 겹치면 exact 를 우선한다', () => {
    const marks = gradeMarks([23, 24, 40, 42, 1, 2], DRAW_1254, [23, 24, 40, 42]);
    expect(marks.find((m) => m.n === 24)?.mark).toBe('exact');
    expect(marks.find((m) => m.n === 40)?.mark).toBe('near');
    expect(marks.find((m) => m.n === 42)?.mark).toBe('near');
    // 보너스 23 은 근접 목록에 있어도 bonus 로 남는다.
    expect(marks.find((m) => m.n === 23)?.mark).toBe('bonus');
    expect(marks.find((m) => m.n === 1)?.mark).toBe('none');
  });

  it('추첨 번호 여섯 개를 모두 맞히면 전부 exact', () => {
    const marks = gradeMarks(DRAW_1254.numbers, DRAW_1254);
    expect(marks.every((m) => m.mark === 'exact')).toBe(true);
    expect(marks).toHaveLength(6);
  });

  it('표시마다 안내 문구가 있다', () => {
    expect(Object.keys(GRADE_MARK_LABEL).sort()).toEqual(['bonus', 'exact', 'near', 'none']);
    expect(GRADE_MARK_LABEL.exact).toBe('당첨 번호 일치');
    expect(GRADE_MARK_LABEL.none).toBe('불일치');
  });
});

describe('matchedNumbers', () => {
  it('맞은 번호만 오름차순으로 돌려준다', () => {
    expect(matchedNumbers([41, 18, 36, 21, 26, 43], DRAW_1254)).toEqual([36, 41, 43]);
  });

  it('맞은 번호가 없으면 빈 배열', () => {
    expect(matchedNumbers([1, 2, 3, 4, 5, 6], DRAW_1254)).toEqual([]);
  });
});

describe('matchHint', () => {
  it('맞은 번호를 개수와 함께 보여 준다', () => {
    expect(matchHint([18, 21, 26, 36, 41, 43], DRAW_1254)).toBe('3개 일치 (36, 41, 43)');
  });

  it('보너스까지 맞으면 덧붙인다', () => {
    expect(matchHint([23, 24, 33, 36, 39, 41], DRAW_1254)).toBe('5개 일치 (24, 33, 36, 39, 41) + 보너스 23');
  });

  it('보너스만 맞은 경우를 따로 알린다', () => {
    expect(matchHint([1, 2, 3, 4, 5, 23], DRAW_1254)).toBe('보너스 23만 일치');
  });

  it('아무것도 못 맞히면 안내를 생략한다', () => {
    expect(matchHint([1, 2, 3, 4, 5, 6], DRAW_1254)).toBeNull();
  });
});
