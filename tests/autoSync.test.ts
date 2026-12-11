import { describe, expect, it } from 'vitest';
import { nextDrawCheckAt, shouldAutoSync } from '../lib/autoSync';

const kst = (iso: string) => Date.parse(`${iso}+09:00`);

describe('자동 동기화 시점 판단 (KST 기준)', () => {
  it('마지막 추첨일 7일 뒤 21:00 KST 가 확인 시점이다', () => {
    expect(nextDrawCheckAt('2026-12-05')).toBe(kst('2026-12-12T21:00:00'));
  });

  it('확인 시점 직전에는 자동 동기화하지 않는다', () => {
    expect(shouldAutoSync('2026-12-05', kst('2026-12-12T20:59:59'))).toBe(false);
    expect(shouldAutoSync('2026-12-05', kst('2026-12-11T10:00:00'))).toBe(false);
  });

  it('확인 시점부터는 자동 동기화한다', () => {
    expect(shouldAutoSync('2026-12-05', kst('2026-12-12T21:00:00'))).toBe(true);
    expect(shouldAutoSync('2026-12-05', kst('2026-12-13T09:00:00'))).toBe(true);
  });

  it('연말을 넘어도 날짜를 올바르게 계산한다', () => {
    expect(nextDrawCheckAt('2026-12-26')).toBe(kst('2027-01-02T21:00:00'));
  });

  it('추첨일이 없거나 형식이 맞지 않으면 동기화하지 않는다', () => {
    expect(shouldAutoSync(null, kst('2030-01-01T00:00:00'))).toBe(false);
    expect(shouldAutoSync('2026/12/05', kst('2030-01-01T00:00:00'))).toBe(false);
  });
});
