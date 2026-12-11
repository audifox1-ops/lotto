import { describe, expect, it } from 'vitest';
import {
  buildSlipShareData,
  formatKstStamp,
  formatSlipCopyText,
  omrCellOf,
  SLIP_CANVAS_HEIGHT,
  SLIP_CANVAS_WIDTH,
  slipShareFileName,
} from '../lib/lotto/slipShare';
import { SLOT_LABELS } from '../lib/lotto/constants';

const game = (numbers: number[]) => numbers;
const slot = (i: number, numbers: number[] | null, roleLabel?: string) => ({
  slotLabel: SLOT_LABELS[i],
  numbers,
  roleLabel,
});

describe('buildSlipShareData: 다섯 슬롯 정규화', () => {
  it('5게임이 모두 찬 용지는 슬롯 5개, 게임 5개, 5,000원', () => {
    const data = buildSlipShareData({
      round: 1254,
      slipNumber: 1,
      slots: [
        slot(0, game([3, 11, 19, 24, 35, 42])),
        slot(1, game([1, 2, 3, 4, 5, 6])),
        slot(2, game([7, 14, 21, 28, 35, 42])),
        slot(3, game([8, 9, 10, 11, 12, 13])),
        slot(4, game([40, 41, 42, 43, 44, 45])),
      ],
    });
    expect(data.slots).toHaveLength(5);
    expect(data.slots.map((s) => s.slotLabel)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(data.activeCount).toBe(5);
    expect(data.amountKrw).toBe(5000);
    expect(data.slots.every((s) => s.numbers !== null)).toBe(true);
  });

  it('3게임 + 빈 슬롯 2개: C·E 위치가 비고 길이는 5로 유지된다, 금액 3,000원', () => {
    const data = buildSlipShareData({
      round: 1254,
      slipNumber: 2,
      slots: [
        slot(0, game([1, 2, 3, 4, 5, 6])),
        slot(1, game([7, 8, 9, 10, 11, 12])),
        null,
        slot(3, game([13, 14, 15, 16, 17, 18])),
        null,
      ],
    });
    expect(data.slots).toHaveLength(5);
    expect(data.slots[2]).toEqual({ slotLabel: 'C', numbers: null, roleLabel: null });
    expect(data.slots[4]).toEqual({ slotLabel: 'E', numbers: null, roleLabel: null });
    expect(data.activeCount).toBe(3);
    expect(data.amountKrw).toBe(3000);
  });

  it('0게임(모두 빈 슬롯)은 길이 5, 0원', () => {
    const data = buildSlipShareData({ round: 1, slipNumber: 1, slots: [] });
    expect(data.slots).toHaveLength(5);
    expect(data.slots.every((s) => s.numbers === null)).toBe(true);
    expect(data.activeCount).toBe(0);
    expect(data.amountKrw).toBe(0);
  });

  it('번호는 오름차순으로 정규화하고 역할 이름은 다듬어 저장한다', () => {
    const data = buildSlipShareData({
      round: 1254,
      slipNumber: 1,
      slots: [{ slotLabel: 'A', numbers: [42, 3, 35, 11, 24, 19], roleLabel: '  자동 추천  ' }],
    });
    expect(data.slots[0].numbers).toEqual([3, 11, 19, 24, 35, 42]);
    expect(data.slots[0].roleLabel).toBe('자동 추천');
  });

  it('전체 용지 수는 기본값이 용지 번호이고, 용지 번호보다 작으면 예외', () => {
    expect(buildSlipShareData({ round: 1, slipNumber: 3, slots: [] }).totalSlips).toBe(3);
    expect(() => buildSlipShareData({ round: 1, slipNumber: 3, totalSlips: 2, slots: [] })).toThrow();
  });

  it('슬롯 라벨이 위치(A~E)와 다르면 예외 (순서 뒤바뀜 방지)', () => {
    expect(() => buildSlipShareData({ round: 1, slipNumber: 1, slots: [slot(1, game([1, 2, 3, 4, 5, 6]))] })).toThrow(
      /A/,
    );
  });

  it('잘못된 번호(7개, 중복, 범위 밖)는 예외로 막는다 (용지에 잘못 찍히지 않도록)', () => {
    const run = (numbers: number[]) =>
      buildSlipShareData({ round: 1, slipNumber: 1, slots: [{ slotLabel: 'A', numbers }] });
    expect(() => run([1, 2, 3, 4, 5])).toThrow();
    expect(() => run([1, 1, 3, 4, 5, 6])).toThrow();
    expect(() => run([0, 2, 3, 4, 5, 6])).toThrow();
    expect(() => run([1, 2, 3, 4, 5, 46])).toThrow();
  });

  it('슬롯이 5개를 넘으면 예외, 회차와 용지 번호가 잘못되어도 예외', () => {
    const six = Array.from({ length: 6 }, () => null);
    expect(() => buildSlipShareData({ round: 1, slipNumber: 1, slots: six })).toThrow();
    expect(() => buildSlipShareData({ round: 0, slipNumber: 1, slots: [] })).toThrow();
    expect(() => buildSlipShareData({ round: 1, slipNumber: 0, slots: [] })).toThrow();
  });

  it('증명 코드와 생성 시각은 공백을 떼고, 비어 있으면 null', () => {
    const data = buildSlipShareData({ round: 1, slipNumber: 1, slots: [], proofCode: '  ab12  ', generatedAtKst: '' });
    expect(data.proofCode).toBe('ab12');
    expect(data.generatedAtKst).toBeNull();
  });
});

describe('OMR 7×7 격자 좌표', () => {
  it('1 → (0,0), 7 → (0,6), 8 → (1,0), 45 → (6,2)', () => {
    expect(omrCellOf(1)).toEqual({ row: 0, col: 0 });
    expect(omrCellOf(7)).toEqual({ row: 0, col: 6 });
    expect(omrCellOf(8)).toEqual({ row: 1, col: 0 });
    expect(omrCellOf(45)).toEqual({ row: 6, col: 2 });
  });

  it('1~45 전체가 서로 다른 칸에 한 번씩 들어간다', () => {
    const seen = new Set<string>();
    for (let n = 1; n <= 45; n++) {
      const { row, col } = omrCellOf(n);
      expect(row).toBeGreaterThanOrEqual(0);
      expect(row).toBeLessThan(7);
      expect(col).toBeGreaterThanOrEqual(0);
      expect(col).toBeLessThan(7);
      seen.add(`${row}-${col}`);
    }
    expect(seen.size).toBe(45);
  });

  it('범위 밖이나 정수가 아닌 값은 예외', () => {
    expect(() => omrCellOf(0)).toThrow();
    expect(() => omrCellOf(46)).toThrow();
    expect(() => omrCellOf(1.5)).toThrow();
  });
});

describe('파일명과 텍스트 복사', () => {
  it('파일명은 lotto-r{회차}-slip{용지}.png', () => {
    expect(slipShareFileName(1254, 1)).toBe('lotto-r1254-slip1.png');
    expect(slipShareFileName(1254, 12)).toBe('lotto-r1254-slip12.png');
  });

  it('복사 텍스트: 빈 슬롯은 "건너뛰기", 번호는 두 자리 · 구분', () => {
    const data = buildSlipShareData({
      round: 1254,
      slipNumber: 1,
      slots: [slot(0, game([3, 11, 19, 24, 35, 42])), null, slot(2, game([1, 2, 3, 4, 5, 6]), '수동')],
    });
    const text = formatSlipCopyText(data);
    const lines = text.split('\n');
    expect(lines[0]).toContain('제1254회');
    expect(lines[0]).toContain('2게임');
    expect(lines[0]).toContain('2,000원');
    expect(lines).toContain('A 03 · 11 · 19 · 24 · 35 · 42');
    expect(lines).toContain('B 건너뛰기');
    expect(lines).toContain('C 01 · 02 · 03 · 04 · 05 · 06 (수동)');
    expect(lines).toContain('D 건너뛰기');
    expect(lines).toContain('E 건너뛰기');
  });
});

describe('KST 시각 표기', () => {
  it('UTC 05:00 은 한국 14:00 으로 표기된다', () => {
    const text = formatKstStamp(new Date('2026-12-11T05:00:00Z'));
    expect(text).toContain('14:00');
    expect(text).toContain('12');
  });
});

describe('캔버스 크기 상수', () => {
  it('OMR 용지 한 페이지는 1600×1040 이다', () => {
    expect(SLIP_CANVAS_WIDTH).toBe(1600);
    expect(SLIP_CANVAS_HEIGHT).toBe(1040);
  });
});
