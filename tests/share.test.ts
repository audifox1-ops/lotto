import { describe, expect, it } from 'vitest';
import { createRng } from '../lib/lotto/rng';
import { randomCombination } from '../lib/lotto/recommender';
import {
  buildShareUrl,
  decodeSharePayload,
  encodeSharePayload,
  formatReceiptKakao,
  formatReceiptMemo,
} from '../lib/lotto/share';

const fifty = () => {
  const rng = createRng(20261210);
  return Array.from({ length: 50 }, () => randomCombination(rng));
};

describe('공유 링크', () => {
  it('50게임 링크는 2,000자 미만이고 왕복 복원된다', () => {
    const games = fifty();
    const url = buildShareUrl('https://example.com', '/', { round: 1200, mode: 'D', games });
    expect(url.length).toBeLessThan(2000);
    const decoded = decodeSharePayload(url.slice(url.indexOf('?')));
    expect(decoded).not.toBeNull();
    expect(decoded!.round).toBe(1200);
    expect(decoded!.mode).toBe('D');
    expect(decoded!.games).toEqual(games.map((g) => [...g].sort((a, b) => a - b)));
  });

  it('모드 D 와 51게임 이상은 규칙에 따라 처리된다', () => {
    const games = fifty();
    expect(decodeSharePayload(encodeSharePayload({ round: 1, mode: 'D', games: games.slice(0, 3) }))).not.toBeNull();
    const tooMany = [...games, randomCombination(createRng(1))];
    expect(decodeSharePayload(encodeSharePayload({ round: 1, mode: 'D', games: tooMany }))).toBeNull();
  });

  it('기존 A/B/C/manual 링크는 계속 복원된다 (하위 호환)', () => {
    for (const mode of ['A', 'B', 'C', 'manual']) {
      const p = { round: 10, mode, games: [[1, 2, 3, 4, 5, 6]] };
      expect(decodeSharePayload(encodeSharePayload(p))?.mode).toBe(mode);
    }
  });
});

describe('용지 단위 복사 텍스트', () => {
  const slips = [
    [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12]],
    [[13, 14, 15, 16, 17, 18]],
  ];

  it('메모 복사는 장별 머리글과 A~E 슬롯을 포함한다', () => {
    const text = formatReceiptMemo(1200, 'D', slips);
    expect(text).toContain('[1장 · 2,000원]');
    expect(text).toContain('[2장 · 1,000원]');
    expect(text).toContain('A 01 - 02 - 03 - 04 - 05 - 06');
    expect(text).toContain('B 07 - 08 - 09 - 10 - 11 - 12');
  });

  it('카카오 복사도 장 단위로 나눠 쓴다', () => {
    const text = formatReceiptKakao(1200, 'D', slips);
    expect(text).toContain('[1장 · 2,000원]');
    expect(text).toContain('A 01 · 02 · 03 · 04 · 05 · 06');
  });

  it('장이 하나뿐이면 장 머리글 없이 간단히 쓴다', () => {
    const text = formatReceiptMemo(1200, 'D', [[[1, 2, 3, 4, 5, 6]]]);
    expect(text).not.toContain('장 ·');
    expect(text).toContain('A 01 - 02 - 03 - 04 - 05 - 06');
  });
});
