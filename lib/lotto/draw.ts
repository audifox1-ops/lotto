import type { Draw } from './types';

/**
 * 로또 회차(Draw) 생성을 위한 순수 모듈.
 * exceljs·papaparse 같은 파일 파서 의존성이 없어 서버 라우트에서도 가볍게 가져올 수 있다.
 */

/** 번호 6개와 보너스로 Draw 를 만든다. 번호는 오름차순으로 정렬한다. */
export function makeDraw(input: {
  round: number;
  date?: string | null;
  numbers: number[];
  bonus: number;
  winAmounts?: (number | null)[];
  winners?: (number | null)[];
  totalSales?: number | null;
  autoWinners?: number | null;
  manualWinners?: number | null;
  semiAutoWinners?: number | null;
}): Draw {
  const draw: Draw = {
    round: input.round,
    date: input.date ?? null,
    numbers: [...input.numbers].sort((a, b) => a - b),
    bonus: input.bonus,
    winAmounts: input.winAmounts ?? [null, null, null, null, null],
    winners: input.winners ?? [null, null, null, null, null],
    totalSales: input.totalSales ?? null,
  };
  // 배출 방식은 수집된 회차에만 필드를 둔다 (수집 전 회차는 필드가 없어야 기존 데이터와 동일하다).
  if (input.autoWinners !== undefined) draw.autoWinners = input.autoWinners;
  if (input.manualWinners !== undefined) draw.manualWinners = input.manualWinners;
  if (input.semiAutoWinners !== undefined) draw.semiAutoWinners = input.semiAutoWinners;
  return draw;
}
