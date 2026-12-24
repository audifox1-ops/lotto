import { gameMetrics } from './analytics';
import type { Draw } from './types';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** 엑셀 파일 생성은 실제로 내보내기를 누를 때만 exceljs(약 930KB)를 내려받는다. */
async function workbookBlob(rows: (string | number | null)[][], sheetName: string): Promise<Blob> {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.addRows(rows);
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: XLSX_MIME });
}

export function drawsToRows(draws: Draw[]): (string | number | null)[][] {
  const header = [
    '회차',
    '추첨일',
    'n1',
    'n2',
    'n3',
    'n4',
    'n5',
    'n6',
    '보너스',
    '1등 당첨금',
    '1등 당첨자',
    '2등 당첨금',
    '2등 당첨자',
    '3등 당첨금',
    '3등 당첨자',
    '4등 당첨금',
    '4등 당첨자',
    '5등 당첨금',
    '5등 당첨자',
    '총판매금액',
    '1등 자동 당첨자',
    '1등 수동 당첨자',
    '1등 반자동 당첨자',
  ];
  const body = draws.map((d) => [
    d.round,
    d.date,
    ...d.numbers,
    d.bonus,
    ...d.winAmounts.flatMap((amount, i) => [amount, d.winners[i]]),
    d.totalSales,
    d.autoWinners ?? null,
    d.manualWinners ?? null,
    d.semiAutoWinners ?? null,
  ]);
  return [header, ...body];
}

export async function drawsToXlsxBlob(draws: Draw[]): Promise<Blob> {
  return workbookBlob(drawsToRows(draws), '로또 회차');
}

export function drawsToCsv(draws: Draw[]): string {
  return drawsToRows(draws)
    .map((row) => row.map((v) => (v === null ? '' : String(v))).join(','))
    .join('\n');
}

export interface ExportGameRow {
  index: number;
  mode: string;
  numbers: number[];
  relaxLevel: number;
  warnings: string[];
}

export function gamesToRows(games: ExportGameRow[]): (string | number | null)[][] {
  const header = [
    '게임',
    '모드',
    '번호1',
    '번호2',
    '번호3',
    '번호4',
    '번호5',
    '번호6',
    '합계',
    '홀수',
    '짝수',
    '저번호',
    '고번호',
    'AC',
    '연번쌍',
    '완화단계',
    '경고',
  ];
  const body = games.map((g) => {
    const m = gameMetrics(g.numbers);
    return [
      g.index,
      g.mode,
      ...g.numbers,
      m.sum,
      m.odd,
      m.even,
      m.low,
      m.high,
      m.ac,
      m.consecutive,
      g.relaxLevel,
      g.warnings.join(', '),
    ];
  });
  return [header, ...body];
}

export async function gamesToXlsxBlob(games: ExportGameRow[]): Promise<Blob> {
  return workbookBlob(gamesToRows(games), '추천번호');
}

export function gamesToText(round: number | null, games: ExportGameRow[]): string {
  const title = round ? `로또 ${round}회 추천 번호` : '로또 추천 번호';
  const lines = [`${title} (통계 참고용, 당첨을 보장하지 않습니다)`, ''];
  for (const g of games) {
    const m = gameMetrics(g.numbers);
    const nums = g.numbers.map((n) => String(n).padStart(2, '0')).join(', ');
    lines.push(
      `게임 ${g.index} [${g.mode}]: ${nums} | 합계 ${m.sum} | 홀${m.odd}:짝${m.even} | 저${m.low}:고${m.high} | AC ${m.ac} | 연번 ${m.consecutive}쌍`,
    );
  }
  return lines.join('\n') + '\n';
}

export function textBlob(text: string): Blob {
  return new Blob([text], { type: 'text/plain;charset=utf-8' });
}
