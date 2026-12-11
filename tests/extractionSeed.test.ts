import { describe, expect, it } from 'vitest';
import { analyzeAndBuildPlan, extractionSeed, generateAutoPilotRecommendations } from '../lib/lotto/autopilot';
import { makeDraw } from '../lib/lotto/parser';
import { buildPickProof } from '../lib/lotto/proof';
import { randomCombination } from '../lib/lotto/recommender';
import { createRng } from '../lib/lotto/rng';
import type { Draw } from '../lib/lotto/types';

function syntheticDraws(n: number, seed = 7): Draw[] {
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

const DRAWS = syntheticDraws(300);
const PLAN = analyzeAndBuildPlan(DRAWS);
const keyOf = (games: { numbers: number[] }[]) => games.map((g) => [...g.numbers].sort((a, b) => a - b).join('-')).join('|');

describe('추출 회차 시드 (재추천 변주)', () => {
  it('같은 회차 번호는 항상 같은 시드를 준다', () => {
    expect(extractionSeed(1254, 3)).toBe(extractionSeed(1254, 3));
  });

  it('추출 번호가 달라지면 시드도 모두 달라진다 (1~200회)', () => {
    const seeds = new Set<number>();
    for (let n = 1; n <= 200; n++) seeds.add(extractionSeed(1254, n));
    expect(seeds.size).toBe(200);
  });

  it('같은 조건에서 추출 번호만 바꾸면 추천 5게임이 달라진다', () => {
    const first = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 5000, seed: extractionSeed(PLAN.targetRound, 1) });
    const second = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 5000, seed: extractionSeed(PLAN.targetRound, 2) });
    expect(first).toHaveLength(5);
    expect(second).toHaveLength(5);
    expect(keyOf(second)).not.toBe(keyOf(first));
  });

  it('같은 추출 번호로 다시 만들면 같은 조합이 나온다 (재현성)', () => {
    const a = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 5000, seed: extractionSeed(PLAN.targetRound, 4) });
    const b = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 5000, seed: extractionSeed(PLAN.targetRound, 4) });
    expect(keyOf(b)).toBe(keyOf(a));
  });
});

describe('추출 회차별 무결성 코드 (v2)', () => {
  const games = [[3, 11, 19, 24, 35, 42]];
  const at = new Date('2026-12-12T03:10:05.000Z');

  it('같은 조합·같은 시각이어도 추출 번호가 다르면 코드가 다르다', () => {
    const first = buildPickProof({ round: 1254, games, createdAt: at, extraction: 1 }).code;
    const second = buildPickProof({ round: 1254, games, createdAt: at, extraction: 2 }).code;
    expect(second).not.toBe(first);
  });

  it('같은 입력이면 같은 코드가 나온다 (검증 가능)', () => {
    const a = buildPickProof({ round: 1254, games, createdAt: at, extraction: 3 });
    const b = buildPickProof({ round: 1254, games, createdAt: at, extraction: 3 });
    expect(a.code).toBe(b.code);
    expect(a.code).toMatch(/^#[0-9A-F]{10}$/);
  });

  it('조합이 바뀌면 같은 추출 번호여도 코드가 다르다', () => {
    const a = buildPickProof({ round: 1254, games, createdAt: at, extraction: 3 }).code;
    const b = buildPickProof({ round: 1254, games: [[3, 11, 19, 24, 35, 43]], createdAt: at, extraction: 3 }).code;
    expect(b).not.toBe(a);
  });

  it('추출 번호를 생략하면 기존 v1 코드를 그대로 쓴다', () => {
    const v1 = buildPickProof({ round: 1254, games, createdAt: at });
    expect(v1.canonical.startsWith('lotto-quant|v1|')).toBe(true);
  });
});
