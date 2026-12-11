import { describe, expect, it } from 'vitest';
import { drawsToXlsxBlob, drawsToRows, gamesToXlsxBlob } from '../lib/lotto/export';
import { LottoDataError, parseLottoFile } from '../lib/lotto/parser';
import type { Draw } from '../lib/lotto/types';

const DRAWS: Draw[] = [
  {
    round: 1252,
    date: '2026-11-28',
    numbers: [3, 9, 15, 27, 33, 44],
    bonus: 8,
    winAmounts: [2000000000, 50000000, 1500000, 50000, 5000],
    winners: [12, 40, 1600, 80000, 1400000],
    totalSales: 120000000000,
    autoWinners: 7,
    manualWinners: 4,
    semiAutoWinners: 1,
  },
  {
    round: 1253,
    date: '2026-12-05',
    numbers: [6, 12, 16, 20, 32, 41],
    bonus: 18,
    winAmounts: [1681434985, null, null, null, null],
    winners: [16, null, null, null, null],
    totalSales: null,
  },
];

async function roundTrip(draws: Draw[]) {
  const blob = await drawsToXlsxBlob(draws);
  return parseLottoFile('lotto-draws.xlsx', await blob.arrayBuffer());
}

describe('엑셀(.xlsx) 내보내기 → 가져오기 왕복', () => {
  it('회차·번호·당첨금·당첨자·배출 방식이 그대로 돌아온다', async () => {
    const { draws, report } = await roundTrip(DRAWS);
    expect(report.validRows).toBe(2);
    expect(draws.map((d) => d.round)).toEqual([1252, 1253]);
    expect(draws[0].numbers).toEqual([3, 9, 15, 27, 33, 44]);
    expect(draws[0].bonus).toBe(8);
    expect(draws[0].date).toBe('2026-11-28');
    expect(draws[0].winAmounts).toEqual([2000000000, 50000000, 1500000, 50000, 5000]);
    expect(draws[0].winners).toEqual([12, 40, 1600, 80000, 1400000]);
    expect(draws[0].autoWinners).toBe(7);
    expect(draws[0].manualWinners).toBe(4);
    expect(draws[0].semiAutoWinners).toBe(1);
  });

  it('빈 칸은 null 로 읽히고, 한 번도 수집하지 않은 값처럼 0 으로 바뀌지 않는다', async () => {
    const { draws } = await roundTrip(DRAWS);
    expect(draws[1].winAmounts).toEqual([1681434985, null, null, null, null]);
    expect(draws[1].totalSales).toBeNull();
    expect(draws[1].autoWinners).toBeNull();
  });

  it('내보낸 파일 자체는 xlsx(zip) 컨테이너다', async () => {
    const bytes = new Uint8Array(await (await drawsToXlsxBlob(DRAWS)).arrayBuffer());
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
  });

  it('추천 번호 xlsx 도 zip 컨테이너로 만들어진다', async () => {
    const blob = await gamesToXlsxBlob([
      { index: 1, mode: 'A', numbers: [1, 2, 3, 4, 5, 6], relaxLevel: 0, warnings: [] },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
    expect(bytes.byteLength).toBeGreaterThan(1000);
  });

  it('내보내기 표의 첫 행은 열 이름이고 회차 데이터는 한 행씩 이어진다', () => {
    const rows = drawsToRows(DRAWS);
    expect(rows[0][0]).toBe('회차');
    expect(rows).toHaveLength(DRAWS.length + 1);
  });
});

describe('엑셀 파일 가져오기 오류 처리', () => {
  it('구형 .xls 는 안내 문구와 함께 거부한다', async () => {
    await expect(parseLottoFile('old.xls', new ArrayBuffer(8))).rejects.toThrow('.xlsx 로 저장');
  });

  it('손상된 .xlsx 는 LottoDataError 로 거부한다', async () => {
    const garbage = new TextEncoder().encode('이것은 엑셀 파일이 아닙니다').buffer as ArrayBuffer;
    await expect(parseLottoFile('broken.xlsx', garbage)).rejects.toBeInstanceOf(LottoDataError);
  });
});
