import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasWinTypeBreakdown, makeDraw, mergeDraws, parseDelimitedText, winTypeHealTargets } from '../lib/lotto/parser';
import type { Draw } from '../lib/lotto/types';

const TSV = readFileSync(new URL('../public/data/lotto_initial.tsv', import.meta.url), 'utf8');

const find = (draws: Draw[], round: number) => {
  const d = draws.find((x) => x.round === round);
  if (!d) throw new Error(`round ${round} missing`);
  return d;
};

/** 배출 방식 열(마지막 3개)을 떼어 낸, 구버전 TSV 와 같은 모양 */
const stripWinTypeColumns = (text: string) =>
  text
    .split('\n')
    .map((line) => {
      const cells = line.replace(/\r$/, '').split('\t');
      return cells.slice(0, -3).join('\t');
    })
    .join('\n');

describe('lotto_initial.tsv 배출 방식 열 파싱', () => {
  it('1253회차는 자동 9 · 수동 6 · 반자동 1 로 읽힌다', () => {
    const { draws } = parseDelimitedText(TSV, 'lotto_initial.tsv');
    const d = find(draws, 1253);
    expect(d.autoWinners).toBe(9);
    expect(d.manualWinners).toBe(6);
    expect(d.semiAutoWinners).toBe(1);
    expect(hasWinTypeBreakdown(d)).toBe(true);
  });

  it('1회차는 0·0·0 (1등 없음)으로 읽히고, 빈 칸 회차는 null 이다', () => {
    const { draws } = parseDelimitedText(TSV, 'lotto_initial.tsv');
    expect(find(draws, 1)).toMatchObject({ autoWinners: 0, manualWinners: 0, semiAutoWinners: 0 });
    const blank = find(draws, 2);
    expect(blank.autoWinners).toBeNull();
    expect(hasWinTypeBreakdown(blank)).toBe(false);
  });

  it('CRLF 줄바꿈 파일도 같은 값으로 읽힌다', () => {
    const { draws } = parseDelimitedText(TSV.replace(/\n/g, '\r\n'), 'crlf.tsv');
    expect(find(draws, 1253)).toMatchObject({ autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
  });

  it('배출 방식 열이 없는 구버전 파일은 undefined 로 읽혀 "미수집"으로 취급된다', () => {
    const { draws } = parseDelimitedText(stripWinTypeColumns(TSV), 'old.tsv');
    const d = find(draws, 1253);
    expect(d.autoWinners).toBeUndefined();
    expect(hasWinTypeBreakdown(d)).toBe(false);
  });
});

describe('mergeDraws: 저장된 회차가 배출 방식을 지우지 않는다', () => {
  const bundled = makeDraw({
    round: 1253,
    numbers: [6, 12, 16, 20, 32, 41],
    bonus: 18,
    autoWinners: 9,
    manualWinners: 6,
    semiAutoWinners: 1,
  });

  it('저장본에 배출 방식 필드가 없으면 기본 데이터 값을 유지한다 (구버전 캐시)', () => {
    const stale = makeDraw({ round: 1253, numbers: [6, 12, 16, 20, 32, 41], bonus: 18 });
    const merged = find(mergeDraws([bundled], [stale]), 1253);
    expect(merged).toMatchObject({ autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
  });

  it('저장본이 null 이면 기존 값을 유지한다', () => {
    const cleared = makeDraw({ round: 1253, numbers: [6, 12, 16, 20, 32, 41], bonus: 18, autoWinners: null, manualWinners: null });
    expect(find(mergeDraws([bundled], [cleared]), 1253).autoWinners).toBe(9);
  });

  it('저장본에 새 값이 있으면 그 값을 쓴다', () => {
    const fresh = makeDraw({ round: 1253, numbers: [6, 12, 16, 20, 32, 41], bonus: 18, autoWinners: 10, manualWinners: 5 });
    expect(find(mergeDraws([bundled], [fresh]), 1253)).toMatchObject({ autoWinners: 10, manualWinners: 5 });
  });

  it('번호 같은 다른 필드는 저장본을 그대로 따른다', () => {
    const edited = makeDraw({ round: 1253, numbers: [1, 2, 3, 4, 5, 6], bonus: 7 });
    const merged = find(mergeDraws([bundled], [edited]), 1253);
    expect(merged.numbers).toEqual([1, 2, 3, 4, 5, 6]);
    expect(merged.autoWinners).toBe(9);
  });

  it('둘 다 배출 방식이 없으면 여전히 미수집이다', () => {
    const a = makeDraw({ round: 5, numbers: [1, 2, 3, 4, 5, 6], bonus: 7 });
    const b = makeDraw({ round: 5, numbers: [1, 2, 3, 4, 5, 6], bonus: 7 });
    expect(find(mergeDraws([a], [b]), 5).autoWinners).toBeUndefined();
  });
});

describe('winTypeHealTargets: 구버전 저장본만 다시 쓴다', () => {
  const bundled = makeDraw({ round: 1253, numbers: [6, 12, 16, 20, 32, 41], bonus: 18, autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
  const other = makeDraw({ round: 1252, numbers: [9, 19, 23, 28, 33, 44], bonus: 43, autoWinners: 7, manualWinners: 8, semiAutoWinners: 1 });

  it('저장본에 배출 방식이 없는 회차만 대상이다', () => {
    const stale = makeDraw({ round: 1253, numbers: [6, 12, 16, 20, 32, 41], bonus: 18 });
    const overrides = [stale];
    const merged = mergeDraws([bundled, other], overrides);
    const targets = winTypeHealTargets(overrides, merged);
    expect(targets.map((d) => d.round)).toEqual([1253]);
    expect(targets[0]).toMatchObject({ autoWinners: 9, manualWinners: 6 });
  });

  it('이미 값이 같은 저장본이나 저장본 밖의 회차는 대상이 아니다', () => {
    const current = makeDraw({ round: 1253, numbers: [6, 12, 16, 20, 32, 41], bonus: 18, autoWinners: 9, manualWinners: 6, semiAutoWinners: 1 });
    const merged = mergeDraws([bundled, other], [current]);
    expect(winTypeHealTargets([current], merged)).toEqual([]);
  });
});

describe('hasWinTypeBreakdown', () => {
  it('자동과 수동이 모두 숫자일 때만 true, 반자동은 없어도 된다', () => {
    expect(hasWinTypeBreakdown({ autoWinners: 9, manualWinners: 6 })).toBe(true);
    expect(hasWinTypeBreakdown({ autoWinners: 0, manualWinners: 0 })).toBe(true);
    expect(hasWinTypeBreakdown({ autoWinners: null, manualWinners: 6 })).toBe(false);
    expect(hasWinTypeBreakdown({ autoWinners: 9 })).toBe(false);
    expect(hasWinTypeBreakdown(undefined)).toBe(false);
  });
});
