import { describe, expect, it } from 'vitest';
import { nextDrawAt, previousDrawAt, syncFailureHint } from '../lib/lotto/drawTiming';

const kst = (iso: string) => new Date(`${iso}+09:00`);

describe('추첨 시각 (토요일 20:35 KST)', () => {
  it('토요일 추첨 전이면 같은 날 20:35 가 다음 추첨이다', () => {
    expect(nextDrawAt(kst('2026-12-12T10:00:00')).getTime()).toBe(kst('2026-12-12T20:35:00').getTime());
  });

  it('추첨 시각 정각이면 다음 주로 넘어간다', () => {
    expect(nextDrawAt(kst('2026-12-12T20:35:00')).getTime()).toBe(kst('2026-12-19T20:35:00').getTime());
  });

  it('일요일이면 다음 토요일 추첨을 가리킨다', () => {
    expect(nextDrawAt(kst('2026-12-13T10:00:00')).getTime()).toBe(kst('2026-12-19T20:35:00').getTime());
  });

  it('직전 추첨 시각은 다음 추첨에서 일주일 뺀 값이다', () => {
    expect(previousDrawAt(kst('2026-12-12T10:00:00')).getTime()).toBe(kst('2026-12-05T20:35:00').getTime());
  });
});

describe('동기화 실패 안내', () => {
  it('추첨 전에 실패하면 추첨 전이라고 알려 준다 (최신 회차는 지난 추첨일 때)', () => {
    const hint = syncFailureHint(kst('2026-12-12T10:00:00'), '2026-12-05');
    expect(hint).toContain('아직 추첨 전');
    expect(hint).toContain('20:35');
  });

  it('추첨 직후 30분 안이면 결과 반영을 기다리라고 알려 준다', () => {
    const hint = syncFailureHint(kst('2026-12-12T20:40:00'), '2026-12-12');
    expect(hint).toContain('추첨 직후');
  });

  it('이미 반영된 회차가 있고 다음 추첨 전이면 다음 추첨 기준으로 안내한다', () => {
    const hint = syncFailureHint(kst('2026-12-12T22:00:00'), '2026-12-12');
    expect(hint).toContain('아직 추첨 전');
    expect(hint).toContain('12. 19.');
  });

  it('추첨이 지났는데 회차가 빠져 있으면 일반 오류로 둔다 (데이터 누락은 추첨 전 문제가 아님)', () => {
    expect(syncFailureHint(kst('2026-12-12T22:00:00'), '2026-12-05')).toBeNull();
  });

  it('최신 회차 날짜를 모르면 일반 오류로 둔다', () => {
    expect(syncFailureHint(kst('2026-12-12T10:00:00'), null)).toBeNull();
  });
});
