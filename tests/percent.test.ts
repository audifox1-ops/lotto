import { describe, expect, it } from 'vitest';
import { sharesTo100 } from '../lib/lotto/percent';

describe('비율을 정수 퍼센트로 (합 100 보장)', () => {
  it('1/3 세 개는 99 가 아니라 34·33·33 으로 합 100 이 된다', () => {
    const shares = sharesTo100([1 / 3, 1 / 3, 1 / 3]);
    expect(shares).toEqual([34, 33, 33]);
    expect(shares.reduce((s, v) => s + v, 0)).toBe(100);
  });

  it('이미 딱 떨어지는 비율은 그대로 둔다', () => {
    expect(sharesTo100([0.5, 0.3, 0.2])).toEqual([50, 30, 20]);
  });

  it('값이 모두 0 이면 0 을 돌려준다', () => {
    expect(sharesTo100([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('항상 합이 100 이다 (무작위 입력 몇 개로 확인)', () => {
    const samples = [
      [0.2, 0.5, 0.3],
      [0.15, 0.15, 0.7],
      [0.7, 0.2, 0.1],
      [1 / 7, 2 / 7, 4 / 7],
    ];
    for (const s of samples) {
      expect(sharesTo100(s).reduce((a, b) => a + b, 0)).toBe(100);
    }
  });
});
