import { describe, expect, it } from 'vitest';
import { COST_PER_GAME, MAX_TOTAL_GAMES, SLOT_LABELS } from '../lib/lotto/constants';
import { scoreAntiCrowd } from '../lib/lotto/deepAnalytics';
import {
  activeGameCount,
  addCustomGameAutoPlace,
  autoFillNumbers,
  buildCustomGame,
  clearAllSlips,
  clearSlot,
  comboKey,
  extractActiveGamesBySlip,
  flattenActiveGames,
  groupIntoSlips,
  removeSlip,
  setSlotGame,
  validateCustomNumbers,
  type BuildPlaced,
  type Slip,
  type SlotPlaceable,
} from '../lib/lotto/pickEditor';
import type { Draw } from '../lib/lotto/types';

interface TG extends SlotPlaceable {
  label: string;
  sum: number;
  ac: number;
  antiScore: number;
}

const build: BuildPlaced<TG> = (p) => ({
  numbers: p.numbers,
  slipIndex: p.slipIndex,
  slotLabel: p.slotLabel,
  origin: p.meta.origin,
  label: p.meta.roleLabel,
  sum: p.meta.metrics.sum,
  ac: p.meta.metrics.ac,
  antiScore: p.meta.antiCrowd.score,
});

const DRAWS: Draw[] = [
  { round: 1, date: null, numbers: [1, 2, 3, 4, 5, 6], bonus: 7, winAmounts: [], winners: [], totalSales: null },
];

/** 서로 다른 6개 조합 12개. 앞 5개는 1장, 뒤 5개는 2장에 들어간다. */
const COMBOS: number[][] = [
  [1, 2, 3, 4, 5, 6],
  [7, 8, 9, 10, 11, 12],
  [13, 14, 15, 16, 17, 18],
  [19, 20, 21, 22, 23, 24],
  [25, 26, 27, 28, 29, 30],
  [31, 32, 33, 34, 35, 36],
  [2, 9, 16, 23, 30, 37],
  [4, 8, 15, 27, 33, 44],
  [6, 11, 18, 26, 35, 43],
  [3, 14, 21, 32, 38, 45],
];

function game(slipIndex: number, slot: number, numbers: number[]): TG {
  const built = buildCustomGame(numbers, DRAWS, 'custom');
  if (!built.ok) throw new Error(built.error);
  return build({
    numbers: built.game.numbers,
    slipIndex,
    slotIndex: slot as 0 | 1 | 2 | 3 | 4,
    slotLabel: SLOT_LABELS[slot],
    meta: built.game,
  });
}

/** 1장(A~E 전부 채움) + 2장(A~E 전부 채움) */
function twoFullSlips(): Slip<TG>[] {
  const games: TG[] = [];
  for (let s = 0; s < 5; s++) games.push(game(1, s, COMBOS[s]));
  for (let s = 0; s < 5; s++) games.push(game(2, s, COMBOS[5 + s]));
  return groupIntoSlips(games);
}

/** 중복 없는 조합 n개를 결정적으로 만든다 (시드 고정). */
function distinctCombos(n: number): number[][] {
  const seen = new Set<string>();
  const out: number[][] = [];
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed;
  };
  while (out.length < n) {
    const pool = Array.from({ length: 45 }, (_, i) => i + 1);
    const pick: number[] = [];
    while (pick.length < 6) pick.push(pool.splice(rnd() % pool.length, 1)[0]);
    const sorted = pick.sort((a, b) => a - b);
    const key = comboKey(sorted);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(sorted);
    }
  }
  return out;
}

describe('validateCustomNumbers', () => {
  it('5개만 고르면 개수를 알려 준다', () => {
    expect(validateCustomNumbers([1, 2, 3, 4, 5])).toContain('6개');
  });
  it('중복 번호를 거부한다', () => {
    expect(validateCustomNumbers([1, 1, 2, 3, 4, 5])).toContain('같은 번호');
  });
  it('1~45 밖의 번호를 거부한다', () => {
    expect(validateCustomNumbers([0, 2, 3, 4, 5, 6])).toContain('1~45');
    expect(validateCustomNumbers([1, 2, 3, 4, 5, 46])).toContain('1~45');
  });
  it('정상 번호는 null 을 돌려준다', () => {
    expect(validateCustomNumbers([6, 1, 3, 2, 5, 4])).toBeNull();
  });
});

describe('buildCustomGame', () => {
  it('오름차순으로 정렬하고 직접 입력 라벨과 총합을 붙인다', () => {
    const r = buildCustomGame([6, 5, 4, 3, 2, 1], DRAWS, 'custom');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.game.numbers).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.game.roleLabel).toBe('내 번호 (직접 입력)');
    expect(r.game.rationale).toContain('사용자 직접 입력');
    expect(r.game.rationale).toContain('총합 21');
    expect(r.game.metrics.sum).toBe(21);
  });
  it('수정한 번호는 추천 + 직접 수정 라벨을 쓴다', () => {
    const r = buildCustomGame(COMBOS[0], DRAWS, 'edited');
    expect(r.ok && r.game.roleLabel).toBe('추천 + 직접 수정');
  });
  it('잘못된 번호는 ok 가 false 다', () => {
    expect(buildCustomGame([1, 2, 3], DRAWS, 'custom').ok).toBe(false);
  });
  it('Anti-Crowd 점수는 scoreAntiCrowd 와 같다', () => {
    const nums = [2, 4, 6, 8, 10, 12];
    const r = buildCustomGame(nums, DRAWS, 'custom');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.game.antiCrowd.score).toBe(scoreAntiCrowd(nums, DRAWS[0].numbers).score);
  });
});

describe('슬롯 비우기: 뒤 게임과 다음 용지를 당기지 않는다', () => {
  it('C 슬롯만 비우고 D·E 와 다음 용지는 그대로 둔다', () => {
    const before = twoFullSlips();
    const after = clearSlot(before, 1, 2);
    const slip1 = after.find((s) => s.slipIndex === 1)!;
    expect(slip1.slots[2]).toBeNull();
    expect(slip1.slots[0]?.numbers).toEqual(COMBOS[0]);
    expect(slip1.slots[1]?.numbers).toEqual(COMBOS[1]);
    expect(slip1.slots[3]?.numbers).toEqual(COMBOS[3]);
    expect(slip1.slots[4]?.numbers).toEqual(COMBOS[4]);
    expect(after.find((s) => s.slipIndex === 2)).toEqual(before.find((s) => s.slipIndex === 2));
  });

  it('첫 용지 A 를 비워도 두 번째 용지의 번호가 앞으로 오지 않는다', () => {
    const after = clearSlot(twoFullSlips(), 1, 0);
    expect(after.find((s) => s.slipIndex === 1)!.slots[0]).toBeNull();
    expect(after.find((s) => s.slipIndex === 2)!.slots[0]?.numbers).toEqual(COMBOS[5]);
  });

  it('다섯 칸을 모두 비우면 그 빈 용지만 사라지고 나머지는 유지된다', () => {
    let s = twoFullSlips();
    for (let slot = 0; slot < 5; slot++) s = clearSlot(s, 1, slot);
    expect(s.map((x) => x.slipIndex)).toEqual([2]);
    expect(flattenActiveGames(s)).toHaveLength(5);
  });

  it('용지 삭제는 남은 용지 번호와 칸 배치를 바꾸지 않는다', () => {
    const after = removeSlip(twoFullSlips(), 1);
    expect(after.map((x) => x.slipIndex)).toEqual([2]);
    expect(after[0].slots.map((g) => g?.numbers)).toEqual(COMBOS.slice(5, 10));
  });

  it('전체 삭제하면 용지가 0장이다', () => {
    expect(clearAllSlips<TG>()).toEqual([]);
    expect(activeGameCount(clearAllSlips<TG>())).toBe(0);
  });
});

describe('setSlotGame', () => {
  it('빈 C 슬롯을 채우면 합·AC·Anti-Crowd 점수가 맞다', () => {
    const base = clearSlot(twoFullSlips(), 1, 2);
    const r = setSlotGame(base, 1, 2, [2, 4, 6, 8, 10, 12], DRAWS, 'custom', build);
    expect(r.error).toBeNull();
    const c = r.slips.find((s) => s.slipIndex === 1)!.slots[2]!;
    expect(c.sum).toBe(42);
    expect(c.ac).toBe(0);
    expect(c.antiScore).toBe(scoreAntiCrowd([2, 4, 6, 8, 10, 12], DRAWS[0].numbers).score);
    expect(c.label).toBe('내 번호 (직접 입력)');
  });

  it('같은 6개 번호가 다른 슬롯에 있으면 막고 원래 용지를 그대로 돌려준다', () => {
    const before = twoFullSlips();
    const r = setSlotGame(before, 1, 2, COMBOS[0], DRAWS, 'custom', build);
    expect(r.error).toContain('1장 A줄');
    expect(r.slips).toBe(before);
  });

  it('같은 슬롯을 자기 번호로 다시 저장하는 것은 중복으로 보지 않는다', () => {
    const r = setSlotGame(twoFullSlips(), 1, 0, COMBOS[0], DRAWS, 'custom', build);
    expect(r.error).toBeNull();
  });

  it('잘못된 번호는 오류를 돌려주고 용지는 바꾸지 않는다', () => {
    const before = twoFullSlips();
    const r = setSlotGame(before, 1, 2, [1, 2, 3], DRAWS, 'custom', build);
    expect(r.error).toBeTruthy();
    expect(r.slips).toBe(before);
  });

  it('추천 번호를 고쳐 쓰면 추천 + 직접 수정 라벨이 붙는다', () => {
    const r = setSlotGame(twoFullSlips(), 1, 0, [1, 2, 3, 4, 5, 7], DRAWS, 'edited', build);
    expect(r.error).toBeNull();
    expect(r.slips[0].slots[0]?.label).toBe('추천 + 직접 수정');
  });
});

describe('addCustomGameAutoPlace', () => {
  it('가장 앞선 빈 슬롯부터 채운다', () => {
    const base = clearSlot(twoFullSlips(), 1, 2);
    const r = addCustomGameAutoPlace(base, [2, 4, 6, 8, 10, 12], DRAWS, build);
    expect(r.error).toBeNull();
    expect(r.placed).toEqual({ slipIndex: 1, slotIndex: 2 });
  });

  it('빈 슬롯이 없으면 새 용지를 만들어 A 슬롯에 넣는다', () => {
    const r = addCustomGameAutoPlace(twoFullSlips(), [2, 4, 6, 8, 10, 12], DRAWS, build);
    expect(r.error).toBeNull();
    expect(r.placed).toEqual({ slipIndex: 3, slotIndex: 0 });
    expect(r.slips.map((s) => s.slipIndex)).toEqual([1, 2, 3]);
  });

  it('같은 조합이 이미 있으면 추가하지 않는다', () => {
    const before = twoFullSlips();
    const r = addCustomGameAutoPlace(before, COMBOS[7], DRAWS, build);
    expect(r.error).toContain('같은 6개');
    expect(r.placed).toBeNull();
    expect(r.slips).toBe(before);
  });

  it('활성 게임이 50개면 더 추가할 수 없다', () => {
    const combos = distinctCombos(MAX_TOTAL_GAMES + 1);
    let slips: Slip<TG>[] = [];
    for (let i = 0; i < MAX_TOTAL_GAMES; i++) {
      const r = addCustomGameAutoPlace(slips, combos[i], DRAWS, build);
      expect(r.error).toBeNull();
      slips = r.slips;
    }
    expect(activeGameCount(slips)).toBe(MAX_TOTAL_GAMES);
    const over = addCustomGameAutoPlace(slips, combos[MAX_TOTAL_GAMES], DRAWS, build);
    expect(over.error).toContain(String(MAX_TOTAL_GAMES));
    expect(over.placed).toBeNull();
  });
});

describe('extractActiveGamesBySlip', () => {
  it('빈 슬롯을 뺀 게임 수와 금액을 센다', () => {
    const base = clearSlot(clearSlot(twoFullSlips(), 1, 0), 1, 1);
    const out = extractActiveGamesBySlip(base);
    expect(out.totalGames).toBe(8);
    expect(out.totalCost).toBe(8 * COST_PER_GAME);
    expect(out.slips[0].slipIndex).toBe(1);
    expect(out.slips[0].games.map((g) => g.slotLabel)).toEqual(['C', 'D', 'E']);
  });

  it('용지가 모두 비면 0게임 · 0원', () => {
    expect(extractActiveGamesBySlip(clearAllSlips<TG>())).toEqual({ slips: [], totalGames: 0, totalCost: 0 });
  });
});

describe('groupIntoSlips', () => {
  it('슬롯 라벨 위치에 맞춰 두고 빈 칸은 null 로 둔다', () => {
    const slips = groupIntoSlips([game(1, 4, COMBOS[4])]);
    expect(slips[0].slots.map((s) => s === null)).toEqual([true, true, true, true, false]);
  });
});

describe('autoFillNumbers', () => {
  it('고정수를 유지하고 6개를 채운다', () => {
    const r = autoFillNumbers([7, 14], () => 0.5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.numbers).toHaveLength(6);
    expect(r.numbers).toContain(7);
    expect(r.numbers).toContain(14);
    expect(new Set(r.numbers).size).toBe(6);
    expect(validateCustomNumbers(r.numbers)).toBeNull();
  });
  it('고정수가 0개 또는 6개면 거부한다', () => {
    expect(autoFillNumbers([]).ok).toBe(false);
    expect(autoFillNumbers([1, 2, 3, 4, 5, 6]).ok).toBe(false);
  });
  it('중복 고정수는 거부한다', () => {
    expect(autoFillNumbers([7, 7]).ok).toBe(false);
  });
});
