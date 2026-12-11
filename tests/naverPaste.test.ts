import { describe, expect, it } from 'vitest';
import { naverResultToDraw, parseNaverLottoText, type NaverPasteResult } from '../lib/lotto/naverPasteParser';
import type { Draw } from '../lib/lotto/types';

/** 테스트용 가상 복사본. 실제 당첨 결과가 아니라 파서가 읽는 형식을 확인하기 위한 입력이다. */
const FULL_COPY = [
  '로또 1253회 당첨결과',
  '1253회차 (2026.12.05.)',
  '당첨번호',
  '6',
  '12',
  '16',
  '20',
  '32',
  '41',
  '보너스',
  '18',
  '',
  '1등 자동 9개, 수동 6개, 반자동 1개',
  '1등',
  '당첨게임 수 16개',
  '1개당 당첨금 1,681,434,985원',
  '2등',
  '당첨게임 수 38개',
  '1개당 당첨금 50,000,000원',
  '3등',
  '당첨게임 수 1,800개',
  '1개당 당첨금 1,500,000원',
  '4등',
  '당첨게임 수 90,000개',
  '1개당 당첨금 50,000원',
  '5등',
  '당첨게임 수 1,500,000개',
  '1개당 당첨금 5,000원',
].join('\n');

function mustParse(text: string): NaverPasteResult {
  const r = parseNaverLottoText(text);
  if (!r.ok) throw new Error(`파싱이 실패했습니다: ${r.error}`);
  return r.value;
}

function errorOf(text: string): string {
  const r = parseNaverLottoText(text);
  if (r.ok) throw new Error('오류가 나야 하는 입력이 통과했습니다.');
  return r.error;
}

describe('네이버 검색 결과 파싱 — 정상 입력', () => {
  it('전체 복사본(회차·날짜·번호·배출 방식·1~5등)을 빠짐없이 읽는다', () => {
    const v = mustParse(FULL_COPY);
    expect(v.round).toBe(1253);
    expect(v.drawDate).toBe('2026-12-05');
    expect(v.numbers).toEqual([6, 12, 16, 20, 32, 41]);
    expect(v.bonus).toBe(18);
    expect(v.autoWinners).toBe(9);
    expect(v.manualWinners).toBe(6);
    expect(v.semiAutoWinners).toBe(1);
    expect(v.winners).toEqual([16, 38, 1800, 90000, 1500000]);
    expect(v.winAmounts).toEqual([1681434985, 50000000, 1500000, 50000, 5000]);
    expect(v.missing).toEqual([]);
  });

  it('번호 7개만 줄바꿈으로 복사해도 회차와 번호가 추출되고, 나머지는 missing 으로 표시된다', () => {
    const v = mustParse('1254회\n6\n12\n16\n20\n32\n41\n18');
    expect(v.round).toBe(1254);
    expect(v.numbers).toEqual([6, 12, 16, 20, 32, 41]);
    expect(v.bonus).toBe(18);
    expect(v.winAmounts.every((x) => x === null)).toBe(true);
    expect(v.missing).toEqual(expect.arrayContaining(['추첨일', '1~5등 당첨금·당첨게임 수', '1등 배출 방식']));
  });

  it('"회차 + 날짜 + 번호 + 보너스"가 한 줄에 있는 간략 복사도 읽는다', () => {
    const v = mustParse('1254회 당첨번호 2026.12.12 6 12 16 20 32 41 + 18');
    expect(v.round).toBe(1254);
    expect(v.drawDate).toBe('2026-12-12');
    expect(v.numbers).toEqual([6, 12, 16, 20, 32, 41]);
    expect(v.bonus).toBe(18);
  });

  it('입력 순서와 관계없이 본번호를 오름차순으로 정렬한다', () => {
    const v = mustParse('1254회 41 32 20 16 12 6 + 18');
    expect(v.numbers).toEqual([6, 12, 16, 20, 32, 41]);
  });

  it('"반자동"을 "자동"으로 잘못 세지 않는다', () => {
    const v = mustParse('1254회 6 12 16 20 32 41 + 18\n반자동 1개');
    expect(v.autoWinners).toBeNull();
    expect(v.manualWinners).toBeNull();
    expect(v.semiAutoWinners).toBe(1);
  });
});

describe('네이버 검색 결과 파싱 — 잘못된 입력', () => {
  it('빈 입력은 한국어 안내 문구로 실패한다', () => {
    expect(errorOf('   ')).toContain('없습니다');
  });

  it('회차 번호가 없으면 회차 안내로 실패한다', () => {
    expect(errorOf('안녕하세요 오늘 날씨')).toContain('회차');
  });

  it('번호가 없으면 당첨번호 안내로 실패한다', () => {
    expect(errorOf('1254회 당첨번호 확인 중')).toContain('당첨번호 6개');
  });

  it('보너스가 없으면 보너스 안내로 실패한다', () => {
    expect(errorOf('1254회 당첨번호 6 12 16 20 32 41')).toContain('보너스 번호를 찾지 못했습니다');
  });

  it('보너스가 본번호와 겹치면 실패한다', () => {
    expect(errorOf('1254회 6 12 16 20 32 41 + 6')).toContain('보너스 번호가 본번호와 겹칩니다');
  });

  it('본번호가 중복되면 실패한다', () => {
    expect(errorOf('1254회 6 6 16 20 32 41 + 18')).toContain('서로 달라야');
  });

  it('범위(1~45)를 벗어난 번호는 실패한다', () => {
    expect(errorOf('1254회 6 12 16 20 32 50 + 18')).toContain('1~45');
  });
});

describe('파싱 결과를 저장용 회차로 바꾸기', () => {
  it('전체 복사본은 날짜·배출 방식·1등 당첨금까지 회차 데이터가 된다', () => {
    const draw = naverResultToDraw(mustParse(FULL_COPY));
    expect(draw.round).toBe(1253);
    expect(draw.date).toBe('2026-12-05');
    expect(draw.numbers).toEqual([6, 12, 16, 20, 32, 41]);
    expect(draw.autoWinners).toBe(9);
    expect(draw.winAmounts[0]).toBe(1681434985);
    expect(draw.totalSales).toBeNull();
  });

  it('번호만 붙여넣으면 같은 회차의 기존 날짜·당첨금·판매금을 그대로 둔다', () => {
    const existing: Draw = {
      round: 1254,
      date: '2026-12-12',
      numbers: [1, 2, 3, 4, 5, 6],
      bonus: 7,
      winAmounts: [1000, 2000, 3000, 4000, 5000],
      winners: [1, 2, 3, 4, 5],
      totalSales: 123,
    };
    const draw = naverResultToDraw(mustParse('1254회\n6\n12\n16\n20\n32\n41\n18'), existing);
    expect(draw.numbers).toEqual([6, 12, 16, 20, 32, 41]);
    expect(draw.bonus).toBe(18);
    expect(draw.date).toBe('2026-12-12');
    expect(draw.winAmounts).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(draw.winners).toEqual([1, 2, 3, 4, 5]);
    expect(draw.totalSales).toBe(123);
    expect(draw.autoWinners).toBeUndefined();
  });
});
