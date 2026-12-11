import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import manifest from '../app/manifest';
import { calculateLottoLedger, currentKstMonth, evaluateMonthlyBudget, kstMonthKey, parseStoredBudget } from '../lib/lotto/ledger';
import { canAccessFeature, getActivePlanStatus, PLAN_POLICIES, resolvePlanMode } from '../lib/plan';
import type { Draw, PurchaseTicket } from '../lib/lotto/types';

/* ------------------------------------------------------------ 요금제 */

describe('plan: 등급 정책', () => {
  it('free 는 5,000원·1장 한도이고 확장 기능이 모두 잠겨 있다', () => {
    expect(PLAN_POLICIES.free.maxBudgetKrw).toBe(5000);
    expect(PLAN_POLICIES.free.maxSlips).toBe(1);
    expect(PLAN_POLICIES.free.features).toEqual([]);
  });

  it('pro 는 50,000원·10장 한도이고 모든 확장 기능을 연다', () => {
    expect(PLAN_POLICIES.pro.maxBudgetKrw).toBe(50000);
    expect(PLAN_POLICIES.pro.maxSlips).toBe(10);
    for (const f of ['multi_slip_budget', 'adaptive_feedback', 'deep_analytics', 'receipt_batch_split', 'store_marking_mode'] as const) {
      expect(canAccessFeature(f, 'pro')).toBe(true);
    }
  });
});

describe('plan: 모드 해석', () => {
  it('값이 없거나 알 수 없으면 베타로 본다', () => {
    expect(resolvePlanMode(undefined)).toBe('beta');
    expect(resolvePlanMode('')).toBe('beta');
    expect(resolvePlanMode('whatever')).toBe('beta');
  });

  it('live 만 live 로 본다', () => {
    expect(resolvePlanMode('live')).toBe('live');
    expect(resolvePlanMode('beta')).toBe('beta');
  });
});

describe('plan: 베타 개방과 live 제한', () => {
  it('beta 모드에서는 모든 사용자에게 pro 권한을 열고 isBetaFreeOpen 을 true 로 둔다', () => {
    const status = getActivePlanStatus({ mode: 'beta', userTier: 'free' });
    expect(status.isBetaFreeOpen).toBe(true);
    expect(status.tier).toBe('pro');
    expect(status.policy.maxBudgetKrw).toBe(50000);
    expect(canAccessFeature('store_marking_mode', status.tier)).toBe(true);
  });

  it('live 모드의 무료 사용자는 free 한도와 잠금을 그대로 따른다', () => {
    const status = getActivePlanStatus({ mode: 'live' });
    expect(status.isBetaFreeOpen).toBe(false);
    expect(status.tier).toBe('free');
    expect(status.policy.maxBudgetKrw).toBe(5000);
    expect(canAccessFeature('multi_slip_budget', status.tier)).toBe(false);
    expect(canAccessFeature('adaptive_feedback', status.tier)).toBe(false);
  });

  it('live 모드에서도 결제로 확인된 pro 등급이면 확장 기능을 연다', () => {
    const status = getActivePlanStatus({ mode: 'live', userTier: 'pro' });
    expect(status.tier).toBe('pro');
    expect(canAccessFeature('multi_slip_budget', status.tier)).toBe(true);
  });
});

/* ------------------------------------------------------------ 가계부 */

function draw(round: number, numbers: number[], bonus: number): Draw {
  return {
    round,
    date: null,
    numbers,
    bonus,
    winAmounts: [2_000_000_000, 50_000_000, 1_500_000, 50_000, 5_000],
    winners: [null, null, null, null, null],
    totalSales: null,
  };
}

function ticket(id: string, round: number, games: number[][], createdAt: string): PurchaseTicket {
  return { id, round, source: 'manual', games, gameSources: null, cost: games.length * 1000, memo: '', createdAt };
}

/*
 * 회차 100: 1~6 + 보너스 7 / 회차 101: 10~15 + 보너스 16 / 회차 102 는 아직 추첨 전.
 * T1 (KST 2026-11, 회차 100): [1..6] 1등, [1,2,3,4,5,40] 3등 → 2,000원 구매
 * T2 (KST 2026-12, 회차 101): [10,11,12,13,20,21] 4등 → 1,000원
 * T3 (KST 2026-12, 회차 102): 추첨 대기 → 1,000원
 * T4 (UTC 2026-11-30 20:00 = KST 2026-12-01, 회차 100): 낙첨 → 1,000원
 */
const DRAWS = [draw(100, [1, 2, 3, 4, 5, 6], 7), draw(101, [10, 11, 12, 13, 14, 15], 16)];
const TICKETS = [
  ticket('t1', 100, [[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 40]], '2026-11-30T10:00:00+09:00'),
  ticket('t2', 101, [[10, 11, 12, 13, 20, 21]], '2026-12-05T10:00:00+09:00'),
  ticket('t3', 102, [[1, 2, 3, 4, 5, 6]], '2026-12-06T10:00:00+09:00'),
  ticket('t4', 100, [[7, 8, 9, 10, 11, 12]], '2026-11-30T20:00:00Z'),
];

describe('ledger: 누적 집계', () => {
  const ledger = calculateLottoLedger(TICKETS, DRAWS);

  it('구매액은 추첨 대기 포함 전체, 당첨금은 추첨 완료분만 합산한다', () => {
    expect(ledger.totalSpent).toBe(5000);
    expect(ledger.pendingSpent).toBe(1000);
    expect(ledger.totalWon).toBe(2_000_000_000 + 1_500_000 + 50_000);
  });

  it('순손익 = 당첨금 − 구매액, 회수율(ROI) = 순손익 ÷ 구매액 × 100', () => {
    expect(ledger.netProfit).toBe(ledger.totalWon - ledger.totalSpent);
    expect(ledger.roiPercent).toBeCloseTo((ledger.netProfit / 5000) * 100, 6);
  });

  it('등수별 당첨 게임 수 (1~5등)와 게임·회차·티켓 집계를 맞춘다', () => {
    expect(ledger.wins).toEqual({ 1: 1, 2: 0, 3: 1, 4: 1, 5: 0 });
    expect(ledger.gamesTotal).toBe(5);
    expect(ledger.gamesGraded).toBe(4);
    expect(ledger.gamesPending).toBe(1);
    expect(ledger.ticketCount).toBe(4);
    expect(ledger.gradedTicketCount).toBe(3);
    expect(ledger.pendingTicketCount).toBe(1);
    expect(ledger.roundsParticipated).toBe(3);
  });

  it('월별 집계는 KST 기준이며 오래된 달부터 정렬된다', () => {
    expect(ledger.monthly.map((r) => r.month)).toEqual(['2026-11', '2026-12']);
    const nov = ledger.monthly[0];
    const dec = ledger.monthly[1];
    expect(nov).toMatchObject({ tickets: 1, spent: 2000, won: 2_000_000_000 + 1_500_000 });
    expect(nov.net).toBe(nov.won - nov.spent);
    // UTC 11-30 20:00 은 KST 12-01 05:00 이므로 12월에 들어간다.
    expect(dec).toMatchObject({ tickets: 3, spent: 3000, won: 50_000 });
    expect(dec.net).toBe(47_000);
  });

  it('구매 기록이 없으면 모든 값이 0 이다', () => {
    const empty = calculateLottoLedger([], DRAWS);
    expect(empty.totalSpent).toBe(0);
    expect(empty.roiPercent).toBe(0);
    expect(empty.monthly).toEqual([]);
  });
});

describe('ledger: 날짜 변환', () => {
  it('KST 월 경계를 정확히 나눈다', () => {
    expect(kstMonthKey('2026-11-30T14:59:59Z')).toBe('2026-11');
    expect(kstMonthKey('2026-11-30T15:00:00Z')).toBe('2026-12');
    expect(kstMonthKey('not-a-date')).toBeNull();
  });

  it('currentKstMonth 는 YYYY-MM 형식이다', () => {
    expect(currentKstMonth(Date.parse('2026-12-11T03:00:00Z'))).toBe('2026-12');
  });
});

describe('ledger: 월간 예산 상한', () => {
  const ledger = calculateLottoLedger(TICKETS, DRAWS);

  it('사용률과 남은 금액을 계산한다', () => {
    const s = evaluateMonthlyBudget(ledger, '2026-12', 4000);
    expect(s.spent).toBe(3000);
    expect(s.usagePercent).toBeCloseTo(75, 6);
    expect(s.remaining).toBe(1000);
    expect(s.isWarning).toBe(false);
    expect(s.isExceeded).toBe(false);
  });

  it('80% 이상이면 경고, 상한을 넘으면 초과로 판별한다', () => {
    // 3,000 / 3,750 = 80% 정확히 → 경고 포함
    expect(evaluateMonthlyBudget(ledger, '2026-12', 3750).isWarning).toBe(true);
    expect(evaluateMonthlyBudget(ledger, '2026-12', 3750).isExceeded).toBe(false);
    // 3,000 / 2,500 = 120% → 초과 (경고도 함께 true)
    const over = evaluateMonthlyBudget(ledger, '2026-12', 2500);
    expect(over.isExceeded).toBe(true);
    expect(over.isWarning).toBe(true);
    expect(over.remaining).toBe(0);
  });

  it('구매가 없는 달은 0% 로 보고 경고하지 않는다', () => {
    const s = evaluateMonthlyBudget(ledger, '2026-10', 100000);
    expect(s).toMatchObject({ spent: 0, usagePercent: 0, isWarning: false, isExceeded: false });
  });

  it('상한이 0 이하이거나 숫자가 아니면 제한 없음으로 보고 경고하지 않는다', () => {
    expect(evaluateMonthlyBudget(ledger, '2026-12', 0)).toMatchObject({ isWarning: false, isExceeded: false });
    expect(evaluateMonthlyBudget(ledger, '2026-12', Number.NaN)).toMatchObject({ isWarning: false, isExceeded: false });
  });
});

describe('ledger: 저장된 상한 해석', () => {
  it('값이 없거나 잘못되면 undefined (기본값 사용)', () => {
    expect(parseStoredBudget(null)).toBeUndefined();
    expect(parseStoredBudget('not json')).toBeUndefined();
    expect(parseStoredBudget('null')).toBeUndefined();
    expect(parseStoredBudget(JSON.stringify({ limit: 5000 }))).toBeUndefined(); // 최소치 미만
  });

  it('null 은 해제, 숫자는 상한으로 읽는다', () => {
    expect(parseStoredBudget(JSON.stringify({ limit: null }))).toBeNull();
    expect(parseStoredBudget(JSON.stringify({ limit: 120000 }))).toBe(120000);
  });
});

/* ------------------------------------------------------------ PWA 매니페스트 */

describe('app/manifest.ts', () => {
  const m = manifest();

  it('이름·짧은 이름·설명·시작 경로·표시 방식을 지정한다', () => {
    expect(m.name).toBe('Lotto Quant Lab · 로또 데이터 분석 & 자율 추천');
    expect(m.short_name).toBe('로또분석랩');
    expect(m.description).toBe('역대 당첨 데이터 기반 통계 검증 및 편향 교정 엔진');
    expect(m.start_url).toBe('/');
    expect(m.display).toBe('standalone');
    expect(m.background_color).toBe('#f8fafc');
    expect(m.theme_color).toBe('#0f172a');
  });

  it('192·512 크기 아이콘을 포함하고, 모든 아이콘 파일이 public 에 실제로 있다', () => {
    const sizes = (m.icons ?? []).map((i) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    for (const icon of m.icons ?? []) {
      const file = path.join(process.cwd(), 'public', icon.src);
      expect(fs.existsSync(file), `${icon.src} 파일이 있어야 합니다`).toBe(true);
    }
  });
});
