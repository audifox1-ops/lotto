import { describe, expect, it } from 'vitest';
import { makeDraw } from '../lib/lotto/parser';
import { buildMyNumberReport } from '../lib/lotto/myNumberReport';
import { randomCombination } from '../lib/lotto/recommender';
import { createRng } from '../lib/lotto/rng';
import type { Draw } from '../lib/lotto/types';

function syntheticDraws(n: number, seed = 11): Draw[] {
  const rng = createRng(seed);
  const out: Draw[] = [];
  for (let i = 0; i < n; i++) {
    const numbers = randomCombination(rng);
    let bonus = 0;
    do {
      bonus = 1 + Math.floor(rng() * 45);
    } while (numbers.includes(bonus));
    out.push(
      makeDraw({
        round: i + 1,
        numbers,
        bonus,
        winAmounts: [2_000_000_000, 50_000_000, 1_500_000, 50_000, 5_000],
        winners: [1, 20, 30, 1000, 50000],
        totalSales: 100_000_000_000,
      }),
    );
  }
  return out;
}

const DRAWS = syntheticDraws(200);

describe('내 번호 종합 진단 · 입력 검증', () => {
  it('6개가 아니면 거절한다', () => {
    expect(() => buildMyNumberReport([1, 2, 3, 4, 5], DRAWS)).toThrow('정수 6개');
  });

  it('범위(1~45) 밖이거나 정수가 아니면 거절한다', () => {
    expect(() => buildMyNumberReport([0, 2, 3, 4, 5, 6], DRAWS)).toThrow('1~45');
    expect(() => buildMyNumberReport([1, 2, 3, 4, 5, 46], DRAWS)).toThrow('1~45');
    expect(() => buildMyNumberReport([1, 2, 3, 4, 5, 2.5], DRAWS)).toThrow('1~45');
    expect(() => buildMyNumberReport([1, 2, 3, 4, 5, NaN], DRAWS)).toThrow('1~45');
  });

  it('빈 칸(0으로 바뀐 값)과 중복 번호를 거절한다', () => {
    expect(() => buildMyNumberReport([0, 0, 0, 0, 0, 0], DRAWS)).toThrow('1~45');
    expect(() => buildMyNumberReport([1, 1, 2, 3, 4, 5], DRAWS)).toThrow('서로 다른 번호 6개');
  });
});

describe('내 번호 종합 진단 · 세 가지 결과', () => {
  it('번호를 오름차순으로 정렬해 돌려준다', () => {
    const r = buildMyNumberReport([33, 4, 19, 1, 45, 12], DRAWS);
    expect(r.numbers).toEqual([1, 4, 12, 19, 33, 45]);
  });

  it('① 희석 진단: 희소 점수는 0~100이고 생일 번호 수와 연번 쌍을 특성으로 준다', () => {
    const r = buildMyNumberReport([1, 2, 3, 4, 5, 6], DRAWS);
    expect(r.anti.score).toBeGreaterThanOrEqual(0);
    expect(r.anti.score).toBeLessThanOrEqual(100);
    expect(r.features.birthday).toBe(6);
    expect(r.features.consecutive).toBe(5);
    expect(r.anti.reasons.join(' ')).toContain('생일 번호');
  });

  it('① 희석 진단: 용지 한 줄 최대 몰림(lineMax)은 0을 넘고 6 이하다', () => {
    const r = buildMyNumberReport([1, 2, 3, 4, 5, 6], DRAWS);
    expect(r.features.lineMax).toBeGreaterThanOrEqual(1);
    expect(r.features.lineMax).toBeLessThanOrEqual(6);
  });

  it('② 역대 일치 이력: 전체 회차를 모두 대조하고, 실제 당첨 번호를 넣으면 1등 이력이 잡힌다', () => {
    const winner = DRAWS[42].numbers;
    const r = buildMyNumberReport(winner, DRAWS);
    expect(r.history.totalDraws).toBe(DRAWS.length);
    expect(r.history.bestMatches).toBe(6);
    expect(r.history.rankCounts[1]).toBeGreaterThanOrEqual(1);
  });

  it('② 역대 일치 이력: 한 번도 맞지 않은 조합이면 1등 이력이 없다', () => {
    const r = buildMyNumberReport([1, 2, 3, 4, 5, 6], []);
    expect(r.history.totalDraws).toBe(0);
    expect(r.history.rankCounts[1]).toBe(0);
  });
});
