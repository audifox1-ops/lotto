import { describe, expect, it } from 'vitest';
import {
  buildReceiptInputs,
  receiptMemo,
  RECEIPT_GAME_LIMIT,
  splitGamesIntoReceipts,
} from '../lib/lotto/feedback';
import type { PurchaseTicket } from '../lib/lotto/types';

const game = (seed: number) => {
  // 서로 다른 6개 번호를 결정론적으로 만든다.
  const out = new Set<number>();
  let x = seed * 2654435761;
  while (out.size < 6) {
    x = (x * 1103515245 + 12345) >>> 0;
    out.add((x % 45) + 1);
  }
  return [...out].sort((a, b) => a - b);
};

const ticket = (round: number, games: number[][]): PurchaseTicket => ({
  id: `t-${round}-${games.length}`,
  round,
  source: 'manual',
  games,
  gameSources: null,
  cost: games.length * 1000,
  memo: '',
  createdAt: new Date(0).toISOString(),
});

describe('용지(영수증) 분할', () => {
  it('50게임은 10장으로 나뉘고 각 장은 5게임이다', () => {
    const games = Array.from({ length: 50 }, (_, i) => ({ numbers: game(i + 1), slipIndex: Math.floor(i / 5) + 1 }));
    const drafts = splitGamesIntoReceipts(games);
    expect(drafts).toHaveLength(10);
    for (const d of drafts) expect(d.games).toHaveLength(RECEIPT_GAME_LIMIT);
  });

  it('용지 번호가 없으면 입력 순서대로 5게임씩 나눈다', () => {
    const games = Array.from({ length: 12 }, (_, i) => ({ numbers: game(i + 1) }));
    expect(splitGamesIntoReceipts(games).map((d) => d.games.length)).toEqual([5, 5, 2]);
  });

  it('선택 3게임 + 2게임(다른 장)은 3,000원 · 2,000원 두 영수증으로 저장된다', () => {
    const selected = [
      ...Array.from({ length: 3 }, (_, i) => ({ numbers: game(i + 1), slipIndex: 1 })),
      ...Array.from({ length: 2 }, (_, i) => ({ numbers: game(i + 10), slipIndex: 2 })),
    ];
    const r = buildReceiptInputs({
      round: 900,
      source: 'mode_D',
      selected,
      existing: [],
      userMemo: '',
      autoLabel: '자율분석',
    });
    expect(r.inputs).toHaveLength(2);
    expect(r.inputs.map((x) => x.cost)).toEqual([3000, 2000]);
    expect(r.addedGames).toBe(5);
    expect(r.totalCost).toBe(5000);
    expect(r.skippedGames).toBe(0);
  });

  it('50게임 저장은 10장 영수증이고 메모에 1/10장 … 10/10장이 붙는다', () => {
    const selected = Array.from({ length: 50 }, (_, i) => ({ numbers: game(i + 1), slipIndex: Math.floor(i / 5) + 1 }));
    const r = buildReceiptInputs({ round: 900, source: 'mode_D', selected, existing: [], userMemo: '', autoLabel: '자율분석' });
    expect(r.inputs).toHaveLength(10);
    expect(r.inputs[0].memo).toContain('1/10장');
    expect(r.inputs[9].memo).toContain('10/10장');
    expect(r.totalCost).toBe(50000);
  });

  it('사용자 메모가 있으면 "메모 (n/N장)" 형식을 쓴다', () => {
    expect(receiptMemo('집 앞 판매점', 3, 10, '자율분석')).toBe('집 앞 판매점 (3/10장)');
    expect(receiptMemo('', 3, 10, '자율분석')).toBe('자율분석 3/10장');
    expect(receiptMemo('  ', 1, 1, '추천')).toBe('추천 1장');
    expect(receiptMemo('메모', 1, 1, '추천')).toBe('메모');
  });
});

describe('중복 처리', () => {
  it('기존 구매 내역과 같은 회차의 중복 조합은 제외하고 개수만 알려준다', () => {
    const existing = [ticket(900, [game(1), game(2)])];
    const selected = [
      { numbers: game(1), slipIndex: 1 },
      { numbers: game(2), slipIndex: 1 },
      { numbers: game(3), slipIndex: 1 },
    ];
    const r = buildReceiptInputs({ round: 900, source: 'mode_D', selected, existing, userMemo: '', autoLabel: '자율분석' });
    expect(r.skippedGames).toBe(2);
    expect(r.addedGames).toBe(1);
    expect(r.inputs).toHaveLength(1);
    expect(r.inputs[0].games).toEqual([game(3)]);
  });

  it('다른 회차에 같은 조합이 있으면 중복으로 보지 않는다', () => {
    const existing = [ticket(899, [game(1)])];
    const r = buildReceiptInputs({
      round: 900,
      source: 'mode_D',
      selected: [{ numbers: game(1), slipIndex: 1 }],
      existing,
      userMemo: '',
      autoLabel: '자율분석',
    });
    expect(r.addedGames).toBe(1);
  });

  it('입력 안의 중복도 한 번만 남기고, 모두 중복이면 빈 영수증을 만들지 않는다', () => {
    const dup = [{ numbers: game(5), slipIndex: 1 }, { numbers: game(5), slipIndex: 1 }];
    const once = buildReceiptInputs({ round: 900, source: 'mode_D', selected: dup, existing: [], userMemo: '', autoLabel: '추천' });
    expect(once.addedGames).toBe(1);
    expect(once.skippedGames).toBe(1);

    const allDup = buildReceiptInputs({
      round: 900,
      source: 'mode_D',
      selected: [{ numbers: game(7), slipIndex: 1 }],
      existing: [ticket(900, [game(7)])],
      userMemo: '',
      autoLabel: '추천',
    });
    expect(allDup.inputs).toEqual([]);
    expect(allDup.addedGames).toBe(0);
    expect(allDup.totalCost).toBe(0);
    expect(allDup.skippedGames).toBe(1);
  });
});
