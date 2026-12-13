import { describe, expect, it } from 'vitest';
import {
  generatedBeforeTargetDraw,
  isAwaitingDrawResult,
  nextDrawAt,
  previousDrawAt,
  syncErrorGuidance,
  syncFailureHint,
} from '../lib/lotto/drawTiming';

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

  it('추첨 직후 30분 안인데 회차가 아직 지난 추첨 전 것이면 결과 대기로 안내한다 (지난 회차 기준 누락)', () => {
    const hint = syncFailureHint(kst('2026-12-12T20:44:00'), '2026-12-05');
    expect(hint).toContain('추첨 직후');
  });
});

describe('동기화 오류 종류별 안내', () => {
  it('앱 서버 HTTP 500 이면 결과 미게시와 다른 문제라고 분명히 적는다', () => {
    const g = syncErrorGuidance({ errorKind: 'server', httpStatus: 500, now: kst('2026-12-12T20:44:00'), latestDrawDate: '2026-12-05' });
    expect(g.message).toContain('앱 서버');
    expect(g.message).toContain('결과');
    expect(g.detail).toContain('HTTP 500');
  });

  it('동행복권 응답 실패이고 추첨 직후면 결과 미게시일 수 있다고 알리고 기다리라고 한다', () => {
    const g = syncErrorGuidance({ errorKind: 'upstream', error: '응답 시간 초과 (5초)', now: kst('2026-12-12T20:44:00'), latestDrawDate: '2026-12-05' });
    expect(g.message).toContain('5~10분');
    expect(g.detail).toContain('응답 시간 초과');
  });

  it('동행복권 응답 실패이고 추첨 직후가 아니면 잠시 뒤 다시 누르라고 한다', () => {
    const g = syncErrorGuidance({ errorKind: 'upstream', now: kst('2026-12-12T10:00:00'), latestDrawDate: '2026-12-05' });
    expect(g.message).toContain('잠시 뒤');
    expect(g.message).not.toContain('5~10분');
  });
});

describe('추천 생성 시각의 추첨 전·후 판정 (목표 회차 기준)', () => {
  it('토요일 20:34 생성은 추첨 전이다 (최신 회차 1,253회)', () => {
    expect(generatedBeforeTargetDraw(kst('2026-12-12T20:34:49'), '2026-12-05')).toBe(true);
  });

  it('토요일 20:44 생성은 추첨 뒤다 (1,254회가 아직 없음)', () => {
    expect(generatedBeforeTargetDraw(kst('2026-12-12T20:44:00'), '2026-12-05')).toBe(false);
  });

  it('1,254회 반영 뒤 같은 토요일 저녁 생성은 다음 회차 기준으로 추첨 전이다', () => {
    expect(generatedBeforeTargetDraw(kst('2026-12-12T21:30:00'), '2026-12-12')).toBe(true);
  });
});

describe('추첨 직후 결과 대기 판정', () => {
  it('추첨 직후 30분 안에 지난 추첨 회차만 있으면 결과 대기 중이다', () => {
    expect(isAwaitingDrawResult(kst('2026-12-12T20:44:00'), '2026-12-05')).toBe(true);
    expect(isAwaitingDrawResult(kst('2026-12-12T20:45:00'), '2026-12-05')).toBe(true);
  });

  it('추첨 직후라도 이번 회차가 이미 있으면 대기 상태가 아니다', () => {
    expect(isAwaitingDrawResult(kst('2026-12-12T20:44:00'), '2026-12-12')).toBe(false);
  });

  it('추첨 전에는 대기 상태가 아니다', () => {
    expect(isAwaitingDrawResult(kst('2026-12-12T20:34:00'), '2026-12-05')).toBe(false);
  });

  it('30분이 지나면 대기 상태가 아니다 (그 뒤에는 일반 안내)', () => {
    expect(isAwaitingDrawResult(kst('2026-12-12T21:10:00'), '2026-12-05')).toBe(false);
  });
});
