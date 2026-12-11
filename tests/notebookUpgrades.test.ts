import { describe, expect, it } from 'vitest';
import { getSalesCountdownKst } from '../lib/lotto/countdown';
import { buildExtractionExplanation, explainGame } from '../lib/lotto/extractionExplain';
import {
  computeDilutionOutliers,
  computeOrderStatisticTest,
  inspectCombinationHistory,
  ORDER_STAT_CONSTANT,
  ORDER_STAT_THEORY_MEAN,
  orderStatisticFromMeans,
} from '../lib/lotto/deepAnalytics';
import { binomial, estimateFilteredSpace, spaceFiltersFrom } from '../lib/lotto/spaceEstimator';
import { calculateLotteryNetPayout } from '../lib/lotto/tax';
import { buildPickProof, sha256Hex } from '../lib/lotto/proof';
import { computeWelchTTest, studentTTwoSidedP } from '../lib/lotto/validation';
import { hasShareParams, shouldShowWelcome, WELCOME_DISMISSED_KEY } from '../lib/lotto/welcome';
import { TOTAL_COMBINATIONS } from '../lib/lotto/constants';
import type { Draw } from '../lib/lotto/types';

function makeDraw(round: number, numbers: number[], opts: Partial<Draw> = {}): Draw {
  return {
    round,
    date: null,
    numbers,
    bonus: 45,
    winAmounts: [1_000_000_000, null, null, null, null],
    winners: [5, null, null, null, null],
    totalSales: 10_000_000_000,
    ...opts,
  };
}

describe('SHA-256 · 무결성 코드', () => {
  it('표준 벡터와 일치한다', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('같은 입력이면 같은 코드, 번호 순서와 무관하다', () => {
    const at = new Date('2026-12-11T05:00:00.000Z');
    const a = buildPickProof({ round: 1254, games: [[3, 1, 2, 4, 5, 6]], createdAt: at });
    const b = buildPickProof({ round: 1254, games: [[1, 2, 3, 4, 5, 6]], createdAt: at });
    expect(a.code).toBe(b.code);
    expect(a.code).toMatch(/^#[0-9A-F]{10}$/);
  });

  it('회차·시각·조합 중 하나라도 바뀌면 코드가 달라진다', () => {
    const at = new Date('2026-12-11T05:00:00.000Z');
    const base = buildPickProof({ round: 1254, games: [[1, 2, 3, 4, 5, 6]], createdAt: at }).code;
    expect(buildPickProof({ round: 1255, games: [[1, 2, 3, 4, 5, 6]], createdAt: at }).code).not.toBe(base);
    expect(buildPickProof({ round: 1254, games: [[1, 2, 3, 4, 5, 7]], createdAt: at }).code).not.toBe(base);
    expect(buildPickProof({ round: 1254, games: [[1, 2, 3, 4, 5, 6]], createdAt: new Date(at.getTime() + 1) }).code).not.toBe(base);
  });

  it('생성 시각을 KST 로 표기한다 (UTC 20:00 → 다음 날 05:00 KST)', () => {
    const p = buildPickProof({ round: 1, games: [[1, 2, 3, 4, 5, 6]], createdAt: new Date('2026-12-11T20:00:00.000Z') });
    expect(p.createdAtKst).toBe('2026-12-12 05:00:00 KST');
  });
});

describe('순서통계량 다변량 검정', () => {
  it('이론 평균 벡터를 넣으면 M = 0, p = 1', () => {
    const r = orderStatisticFromMeans([...ORDER_STAT_THEORY_MEAN], 100);
    expect(r.statistic).toBe(0);
    expect(r.pValue).toBe(1);
  });

  it('닫힌 형식은 V⁻¹ = (28/897)·T 의 이차형식과 같다', () => {
    const d = [0.7, -1.2, 0.4, 2.0, -0.3, 0.9];
    // T: 모든 대각 2, 인접 −1 (V⁻¹ = (28/897)·T)
    let matrixForm = 0;
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        const t = i === j ? 2 : Math.abs(i - j) === 1 ? -1 : 0;
        matrixForm += d[i] * t * d[j];
      }
    }
    const closed = d[0] ** 2 + d[5] ** 2 + d.slice(0, 5).reduce((acc, _, i) => acc + (d[i + 1] - d[i]) ** 2, 0);
    expect(closed).toBeCloseTo(matrixForm, 12);
    expect(ORDER_STAT_CONSTANT).toBeCloseTo(28 / 897, 15);
  });

  it('극단적으로 편향된 회차(항상 1~6)는 p < 0.05', () => {
    const draws = Array.from({ length: 100 }, (_, i) => makeDraw(i + 1, [1, 2, 3, 4, 5, 6]));
    const r = computeOrderStatisticTest(draws);
    expect(r.n).toBe(100);
    expect(r.statistic).toBeGreaterThan(100);
    expect(r.pValue).toBeLessThan(0.05);
    expect(r.meanByPosition[0]).toBe(1);
    expect(r.deviationByPosition[5]).toBeCloseTo(6 - 46 * 6 / 7, 10);
  });

  it('회차가 없으면 M = 0, p = 1', () => {
    const r = computeOrderStatisticTest([]);
    expect(r.statistic).toBe(0);
    expect(r.pValue).toBe(1);
  });
});

describe('당첨금 희석 이상치 (Y_proxy)', () => {
  it('1등 당첨자가 유난히 많은 회차를 Z 이상치로 잡는다', () => {
    const normal = Array.from({ length: 40 }, (_, i) => makeDraw(200 + i, [1, 2, 3, 4, 5, 6], { winners: [5, null, null, null, null] }));
    const crowded = makeDraw(300, [7, 8, 9, 10, 11, 12], { winners: [60, null, null, null, null] });
    const r = computeDilutionOutliers([...normal, crowded]);
    expect(r.eligible).toBe(41);
    expect(r.outliers.map((o) => o.round)).toEqual([300]);
    expect(r.outliers[0].z).toBeGreaterThan(r.threshold);
    expect(r.groups.outlier.count).toBe(1);
    expect(r.groups.rest.count).toBe(40);
  });

  it('1등 1명 회차는 독식 집단으로 모은다', () => {
    const draws = [makeDraw(200, [1, 2, 3, 4, 5, 6], { winners: [1, null, null, null, null] }), makeDraw(201, [7, 8, 9, 10, 11, 12])];
    const r = computeDilutionOutliers(draws);
    expect(r.solo.map((s) => s.round)).toEqual([200]);
    expect(r.groups.solo.count).toBe(1);
  });

  it('판매 금액이 없거나 0이면 계산에서 뺀다', () => {
    const draws = [makeDraw(200, [1, 2, 3, 4, 5, 6], { totalSales: null }), makeDraw(201, [1, 2, 3, 4, 5, 7], { totalSales: 0 })];
    const r = computeDilutionOutliers(draws);
    expect(r.eligible).toBe(0);
    expect(r.outliers).toEqual([]);
  });

  it('1~87회차는 2,000원 기준으로 판매 장수를 센다 (Y 가 1000원 기준의 절반)', () => {
    const early = computeDilutionOutliers([makeDraw(50, [1, 2, 3, 4, 5, 6], { winners: [4, null, null, null, null], totalSales: 2_000_000 })]);
    const late = computeDilutionOutliers([makeDraw(200, [1, 2, 3, 4, 5, 6], { winners: [4, null, null, null, null], totalSales: 1_000_000 })]);
    expect(early.eligible).toBe(1);
    expect(late.eligible).toBe(1);
    // 같은 판매 장수(1,000장)이므로 Y 는 같아야 한다.
    expect(early.mean).toBeCloseTo(late.mean, 12);
  });
});

describe('내 번호 이력 조회', () => {
  const draws = [
    makeDraw(10, [1, 2, 3, 4, 5, 6], { bonus: 40 }),
    makeDraw(11, [1, 2, 3, 4, 5, 40], { bonus: 9 }),
    makeDraw(12, [1, 2, 3, 30, 31, 32], { bonus: 9 }),
  ];

  it('1등·2등·3등을 구분하고 최고 일치 회차를 찾는다', () => {
    const h = inspectCombinationHistory([6, 5, 4, 3, 2, 1], draws);
    expect(h.numbers).toEqual([1, 2, 3, 4, 5, 6]);
    expect(h.rankCounts[1]).toBe(1);
    expect(h.bestMatches).toBe(6);
    expect(h.bestRounds.map((r) => r.round)).toEqual([10]);
    // 1등(10회), 3등(11회: 5개 일치·보너스 불일치), 5등(12회: 3개 일치)
    expect(h.hits.map((x) => [x.round, x.rank])).toEqual([[12, 5], [11, 3], [10, 1]]);
  });

  it('2등(5개 + 보너스)과 낙첨 최고 일치 회차를 구분한다', () => {
    // 10회 보너스는 40 → 1~5 + 40 은 2등, 11회 본번호와 완전 일치는 1등
    const h = inspectCombinationHistory([1, 2, 3, 4, 5, 40], draws);
    expect(h.rankCounts[1]).toBe(1);
    expect(h.rankCounts[2]).toBe(1);
    expect(h.bestMatches).toBe(6);
    const h2 = inspectCombinationHistory([1, 2, 3, 4, 5, 39], draws);
    // 10회(1~5 일치)와 11회(1~5 일치) 모두 최고 일치 5개
    expect(h2.bestMatches).toBe(5);
    expect(h2.bestRounds.map((r) => r.round)).toEqual([11, 10]);
  });

  it('최고 일치가 2개인 회차는 낙첨이지만 최고 일치 목록에 든다', () => {
    const h = inspectCombinationHistory([1, 2, 20, 21, 22, 23], draws);
    expect(h.bestMatches).toBe(2);
    expect(h.hits).toEqual([]);
    expect(h.bestRounds.every((r) => r.rank === 0)).toBe(true);
    expect(h.bestRounds.length).toBe(3);
  });

  it('잘못된 번호는 예외를 던진다', () => {
    expect(() => inspectCombinationHistory([1, 2, 3, 4, 5], draws)).toThrow();
    expect(() => inspectCombinationHistory([1, 1, 2, 3, 4, 5], draws)).toThrow();
    expect(() => inspectCombinationHistory([0, 2, 3, 4, 5, 6], draws)).toThrow();
  });
});

describe('세후 실수령액', () => {
  it('200만 원 이하는 비과세', () => {
    expect(calculateLotteryNetPayout(2_000_000)).toMatchObject({ tax: 0, net: 2_000_000, taxable: false });
    expect(calculateLotteryNetPayout(0).net).toBe(0);
    expect(calculateLotteryNetPayout(Number.NaN).gross).toBe(0);
  });

  it('200만 원 초과는 (당첨금 − 1,000원)에 22% 를 적용한다', () => {
    const r = calculateLotteryNetPayout(2_000_001);
    expect(r.taxBase).toBe(1_999_001);
    expect(r.tax).toBe(439_780);
    expect(r.taxable).toBe(true);
  });

  it('1억 원은 22% (과세표준 99,999,000원의 22%)', () => {
    const r = calculateLotteryNetPayout(100_000_000);
    expect(r.tax).toBe(21_999_780);
    expect(r.net).toBe(78_000_220);
    expect(r.effectiveTaxRate).toBeCloseTo(0.2199978, 6);
  });

  it('10억 원은 3억 이하 22% + 초과분 33% (누진)', () => {
    const r = calculateLotteryNetPayout(1_000_000_000);
    // 과세표준 999,999,000 = 3억(22%) + 699,999,000(33%)
    expect(r.tax).toBe(66_000_000 + 230_999_670);
    expect(r.net).toBe(1_000_000_000 - 296_999_670);
  });
});

describe('조합 공간 추정기', () => {
  it('이항계수 C(45,6) 은 전체 조합 수와 같다', () => {
    expect(binomial(45, 6)).toBe(TOTAL_COMBINATIONS);
    expect(binomial(5, 6)).toBe(0);
  });

  it('고정수·제외수만 있으면 정확한 값 C(45−f−e, 6−f)', () => {
    const none = estimateFilteredSpace([], []);
    expect(none.exact).toBe(true);
    expect(none.afterFixedExcluded).toBe(TOTAL_COMBINATIONS);
    expect(none.sharePercent).toBeCloseTo(100, 10);

    const fixed3 = estimateFilteredSpace([1, 2, 3], []);
    expect(fixed3.afterFixedExcluded).toBe(binomial(42, 3));

    const excluded38 = estimateFilteredSpace([], Array.from({ length: 38 }, (_, i) => i + 8));
    expect(excluded38.afterFixedExcluded).toBe(binomial(7, 6));
  });

  it('추가 조건은 결정론적으로 추정하고 표준오차를 낸다', () => {
    const f = { sumRange: [100, 170] as [number, number] };
    const a = estimateFilteredSpace([], [], f);
    const b = estimateFilteredSpace([], [], f);
    expect(a.exact).toBe(false);
    expect(a.sampleSize).toBe(4000);
    expect(a.passRate).toBe(b.passRate);
    expect(a.passRate).toBeGreaterThan(0);
    expect(a.passRate).toBeLessThan(1);
    expect(a.standardErrorPercent).toBeGreaterThan(0);
    expect(a.estimatedPass).toBeLessThan(TOTAL_COMBINATIONS);
  });

  it('겹치는 고정수·제외수나 범위 밖 번호는 거부한다', () => {
    expect(() => estimateFilteredSpace([1], [1])).toThrow();
    expect(() => estimateFilteredSpace([46], [])).toThrow();
    expect(() => estimateFilteredSpace([1, 2, 3, 4, 5, 6, 7], [])).toThrow();
  });

  it('필터 설정을 추정기 입력으로 옮긴다', () => {
    expect(spaceFiltersFrom(null, 70)).toEqual({ sumRange: null, minAc: null, maxConsecutive: null, minHigh: null, minAntiCrowd: 70 });
  });
});

describe('Welch 검정 · 기준선', () => {
  it('같은 표본이면 t = 0, p = 1', () => {
    const r = computeWelchTTest([1, 2, 3, 4, 5], [1, 2, 3, 4, 5]);
    expect(r.t).toBe(0);
    expect(r.pValue).toBeCloseTo(1, 10);
    expect(r.significant).toBe(false);
  });

  it('참고값과 일치한다 (t = −2, df = 8 → 양측 p ≈ 0.0805)', () => {
    const r = computeWelchTTest([1, 2, 3, 4, 5], [3, 4, 5, 6, 7]);
    expect(r.t).toBeCloseTo(-2, 10);
    expect(r.df).toBeCloseTo(8, 10);
    expect(r.pValue).toBeCloseTo(0.0805, 3);
  });

  it('평균이 뚜렷이 다르면 유의하다', () => {
    const a = Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? 1 : 2));
    const b = Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? 0 : 1));
    const r = computeWelchTTest(a, b);
    expect(r.pValue).toBeLessThan(0.001);
    expect(r.significant).toBe(true);
  });

  it('표본이 2개 미만이면 거부한다', () => {
    expect(() => computeWelchTTest([1], [1, 2, 3])).toThrow();
  });

  it('t 분포 p-value 는 경계에서 1 또는 0 으로 수렴한다', () => {
    expect(studentTTwoSidedP(0, 10)).toBeCloseTo(1, 10);
    expect(studentTTwoSidedP(Number.POSITIVE_INFINITY, 10)).toBe(0);
  });
});

describe('판매 마감 카운트다운 (KST)', () => {
  // 2026-12-12 은 토요일 (KST). UTC 시각 = KST − 9시간.
  const kst = (y: number, m: number, d: number, h: number, min: number) => new Date(Date.UTC(y, m - 1, d, h - 9, min));

  it('토요일 19:59 KST 는 판매 중이고 마감까지 1분', () => {
    const c = getSalesCountdownKst(kst(2026, 12, 12, 19, 59));
    expect(c.status).toBe('open');
    expect(c.days).toBe(0);
    expect(c.hours).toBe(0);
    expect(c.minutes).toBe(1);
  });

  it('20:00 ~ 20:44 KST 는 추첨 대기', () => {
    expect(getSalesCountdownKst(kst(2026, 12, 12, 20, 0)).status).toBe('drawing');
    expect(getSalesCountdownKst(kst(2026, 12, 12, 20, 44)).status).toBe('drawing');
  });

  it('20:45 ~ 21:14 KST 는 결과 반영 중', () => {
    expect(getSalesCountdownKst(kst(2026, 12, 12, 20, 45)).status).toBe('result_pending');
    expect(getSalesCountdownKst(kst(2026, 12, 12, 21, 14)).status).toBe('result_pending');
  });

  it('21:15 KST 이후에는 다음 토요일 마감까지 6일 22시간 45분', () => {
    const c = getSalesCountdownKst(kst(2026, 12, 12, 21, 15));
    expect(c.status).toBe('open');
    expect(c.days).toBe(6);
    expect(c.hours).toBe(22);
    expect(c.minutes).toBe(45);
  });

  it('금요일 낮에는 다음 토요일 20:00 까지 남은 시간을 보여 준다', () => {
    const c = getSalesCountdownKst(kst(2026, 12, 11, 12, 0));
    expect(c.status).toBe('open');
    expect(c.days).toBe(1);
    expect(c.hours).toBe(8);
    expect(c.minutes).toBe(0);
    expect(c.label).toBe('판매 마감까지 1일 08시간 00분');
  });
});

describe('첫 방문 소개 화면 노출 분기', () => {
  it('첫 방문(저장 없음, 공유 링크 없음)에는 보여 준다', () => {
    expect(WELCOME_DISMISSED_KEY).toBe('lotto_welcome_dismissed');
    expect(shouldShowWelcome({ dismissed: false, search: '' })).toBe(true);
  });

  it('다시 열지 않기를 저장한 재방문은 건너뛴다', () => {
    expect(shouldShowWelcome({ dismissed: true, search: '' })).toBe(false);
  });

  it('공유 링크(r 과 g 가 함께 있는 진입)는 소개 화면을 건너뛴다', () => {
    expect(hasShareParams('?r=1254&m=A&g=4-12-19-27-35-42')).toBe(true);
    expect(hasShareParams('?r=1254')).toBe(false);
    expect(shouldShowWelcome({ dismissed: false, search: '?r=1254&m=A&g=4-12-19-27-35-42' })).toBe(false);
  });
});

function buildExplanationFor(opts: { mode: 'auto' | 'manual'; games: number[][]; withProof?: boolean }) {
  const proof = opts.withProof ? buildPickProof({ round: 1254, games: opts.games, createdAt: new Date('2026-12-11T05:00:00.000Z') }) : null;
  return buildExtractionExplanation({
    mode: opts.mode,
    plan: null,
    draws: [makeDraw(1, [1, 2, 3, 4, 5, 6])],
    games: opts.games.map((g) => ({ numbers: g, slotLabel: 'A', roleLabel: null, origin: 'recommended' as const })),
    fixed: [],
    excluded: [],
    minAntiCrowd: null,
    proof,
    targetRound: 2,
  });
}

describe('추천 추출 설명 데이터', () => {
  it('4단계를 항상 같은 순서로 돌려준다', () => {
    const stages = buildExplanationFor({ mode: 'manual', games: [[1, 2, 3, 4, 5, 6]] });
    expect(stages.map((s) => s.id)).toEqual([1, 2, 3, 4]);
    for (const s of stages) expect(s.lines.length).toBeGreaterThan(0);
  });

  it('직접 설정 모드는 자동 국면 진단을 쓰지 않았다고 밝힌다', () => {
    const stages = buildExplanationFor({ mode: 'manual', games: [[1, 2, 3, 4, 5, 6]] });
    expect(stages[0].lines.join(' ')).toContain('직접 설정 모드');
    expect(stages[1].lines.join(' ')).toContain('수동 설정 조합');
  });

  it('무결성 코드가 있으면 4단계에 코드와 시각을 넣는다', () => {
    const stages = buildExplanationFor({ mode: 'manual', games: [[1, 2, 3, 4, 5, 6]], withProof: true });
    expect(stages[3].lines[0]).toMatch(/무결성 코드 #[0-9A-F]{10}/);
    expect(stages[3].lines.join(' ')).toContain('1/8,145,060');
  });

  it('게임 근거 3줄은 역할·구조·희소 점수를 담는다', () => {
    const e = explainGame({ numbers: [2, 4, 6, 8, 10, 12], slotLabel: 'A', roleLabel: null, origin: 'custom' }, null);
    expect(e.role).toBe('A줄 · 내 번호 (직접 입력)');
    expect(e.structure).toContain('합 42');
    expect(e.rarity).toMatch(/Anti-Crowd (희소 우수|보통|희석 주의) \d+점/);
  });

  it('Anti-Crowd 하한이 있으면 그 사실을 적고, 없으면 점수만 보여 준다고 적는다', () => {
    const draws = [makeDraw(1, [1, 2, 3, 4, 5, 6])];
    const base = { mode: 'manual' as const, plan: null, draws, games: [{ numbers: [7, 14, 21, 28, 35, 42], slotLabel: 'A', roleLabel: null, origin: 'custom' as const }], fixed: [], excluded: [], proof: null, targetRound: 2 };
    const withMin = buildExtractionExplanation({ ...base, minAntiCrowd: 70 });
    const without = buildExtractionExplanation({ ...base, minAntiCrowd: null });
    expect(withMin[2].lines.join(' ')).toContain('70점 이상');
    expect(without[2].lines.join(' ')).toContain('하한은 설정하지 않았고');
  });
});
