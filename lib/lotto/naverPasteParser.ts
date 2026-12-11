import { makeDraw } from './parser';
import type { Draw } from './types';

/**
 * 네이버 검색 결과(당첨번호·당첨금액)를 복사해 붙여넣은 텍스트를 회차 데이터로 바꾸는 순수 함수 모음.
 * 네이버 화면 구조는 바뀔 수 있으므로, 회차·번호·보너스는 엄격히 검증하고
 * 나머지(추첨일, 당첨금, 배출 방식)는 찾은 것만 채운다.
 */

const PICK_COUNT = 6;
const NUM_MIN = 1;
const NUM_MAX = 45;
/** "당첨번호" 제목 뒤에서 번호를 찾을 최대 글자 수 */
const ANCHOR_WINDOW = 160;
/** 1~5등 제목 한 개가 설명하는 본문 최대 글자 수 */
const PRIZE_BLOCK_WINDOW = 200;

export interface NaverPasteResult {
  round: number;
  /** YYYY-MM-DD. 찾지 못하면 null */
  drawDate: string | null;
  /** 본번호 6개, 오름차순 */
  numbers: number[];
  bonus: number;
  autoWinners: number | null;
  manualWinners: number | null;
  semiAutoWinners: number | null;
  /** 1~5등 1게임당 당첨금 (index 0 = 1등). 찾지 못한 값은 null */
  winAmounts: (number | null)[];
  /** 1~5등 당첨게임 수 (index 0 = 1등). 찾지 못한 값은 null */
  winners: (number | null)[];
  /** 찾지 못한 항목 이름. 반영할 때 기존 저장값을 유지한다. */
  missing: string[];
}

export type NaverParseOutcome = { ok: true; value: NaverPasteResult } | { ok: false; error: string };

const fail = (error: string): NaverParseOutcome => ({ ok: false, error });

const toInt = (raw: string): number => Number(raw.replace(/,/g, ''));

/**
 * 앞뒤가 숫자·구분 기호가 아닌 1~2자리 수만 고른다.
 * "1,681,434,985원"의 일부, "2026.12.05"의 일부, "16개"의 16 은 번호가 아니므로 제외한다.
 */
const STANDALONE_NUMBER = /(?<![\d.,가-힣A-Za-z])\d{1,2}(?=\s|\+|$)/g;
const standaloneNumbers = (text: string): number[] => Array.from(text.matchAll(STANDALONE_NUMBER), (m) => Number(m[0]));

const splitNumbers = (text: string): number[] =>
  text
    .split(/[\s,]+/)
    .filter((s) => s !== '')
    .map(Number);

/** "6 12 16 20 32 41 + 18" 형태 (줄바꿈이 섞여도 된다) */
const PLUS_PATTERN = /(?<![\d.,])((?:\d{1,2}\s*[,\s]\s*){5}\d{1,2})(?![\d.,])\s*\+\s*(\d{1,2})(?![\d.,])/;
/** 숫자만 있는 한 줄 (한 줄에 여러 개도 허용) */
const NUMBER_LINE = /^\d{1,2}(?:[\s,]+\d{1,2})*$/;
/** 번호 묶음 사이에 끼는 보너스 표시 줄 */
const LABEL_LINE = /^(\+|보너스)/;
const RANK_HEADER = /(?<![\d,.])([1-5])\s*등/g;
const COUNT_PATTERN = /당첨\s*(?:게임|자)?\s*수\s*[:：]?\s*([\d,]+)/;
const AMOUNT_PATTERN = /당첨금\s*[:：]?\s*([\d,]+)\s*원/;

function parseRound(text: string): number | null {
  const m = /(\d{1,4})\s*회/.exec(text);
  if (!m) return null;
  const round = Number(m[1]);
  return round > 0 ? round : null;
}

function parseDrawDate(text: string): string | null {
  const m = /(20\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/.exec(text);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

interface FoundNumbers {
  numbers: number[];
  bonus: number | null;
}

/** 본번호와 보너스를 찾는다. 찾은 순서대로 세 가지 방식을 시도한다. */
function findNumbers(text: string): FoundNumbers | null {
  // 1) "6 12 16 20 32 41 + 18"
  const plus = PLUS_PATTERN.exec(text);
  if (plus) return { numbers: splitNumbers(plus[1]), bonus: Number(plus[2]) };

  // 2) "당첨번호" 제목 뒤에 나열된 번호. "보너스" 라벨이 있으면 그 뒤 번호를 보너스로 본다.
  const anchor = /당첨\s*번호/.exec(text);
  if (anchor) {
    const start = anchor.index + anchor[0].length;
    const segment = text.slice(start, start + ANCHOR_WINDOW);
    const bonusAt = segment.search(/보너스/);
    const main = standaloneNumbers(bonusAt >= 0 ? segment.slice(0, bonusAt) : segment);
    if (main.length >= PICK_COUNT) {
      const bonus =
        bonusAt >= 0 ? (standaloneNumbers(segment.slice(bonusAt))[0] ?? null) : (main[PICK_COUNT] ?? null);
      return { numbers: main.slice(0, PICK_COUNT), bonus };
    }
  }

  // 3) 한 줄에 하나씩(또는 여러 개씩) 이어지는 숫자 묶음. 일곱 번째 숫자는 보너스로 본다.
  const main: number[] = [];
  let bonus: number | null = null;
  for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
    if (line === '') continue;
    if (LABEL_LINE.test(line)) {
      const n = standaloneNumbers(line)[0];
      if (n !== undefined && bonus === null) bonus = n;
      continue;
    }
    if (NUMBER_LINE.test(line)) {
      const nums = splitNumbers(line);
      if (main.length < PICK_COUNT) main.push(...nums);
      else if (bonus === null) bonus = nums[0];
      continue;
    }
    // 번호 묶음이 시작된 뒤 숫자가 아닌 줄을 만나면 묶음이 끝난 것이다.
    if (main.length > 0) break;
  }
  if (main.length >= PICK_COUNT) {
    return { numbers: main.slice(0, PICK_COUNT), bonus: bonus ?? main[PICK_COUNT] ?? null };
  }
  return null;
}

function validateNumbers(numbers: number[], bonus: number): string | null {
  if (numbers.length !== PICK_COUNT) return '당첨번호는 본번호 6개여야 합니다.';
  if (numbers.some((n) => !Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX)) {
    return `당첨번호는 ${NUM_MIN}~${NUM_MAX} 사이의 숫자여야 합니다.`;
  }
  if (new Set(numbers).size !== PICK_COUNT) return '당첨번호 6개는 서로 달라야 합니다.';
  if (!Number.isInteger(bonus) || bonus < NUM_MIN || bonus > NUM_MAX) {
    return `보너스 번호는 ${NUM_MIN}~${NUM_MAX} 사이의 숫자여야 합니다.`;
  }
  if (numbers.includes(bonus)) return '보너스 번호가 본번호와 겹칩니다.';
  return null;
}

/** 1등 배출 방식. "반자동"의 "자동"을 자동으로 세지 않도록 앞 글자를 확인한다. */
function parseWinTypes(text: string): Pick<NaverPasteResult, 'autoWinners' | 'manualWinners' | 'semiAutoWinners'> {
  const pick = (re: RegExp): number | null => {
    const m = re.exec(text);
    return m ? toInt(m[1]) : null;
  };
  return {
    autoWinners: pick(/(?<!반\s*)자동\s*[:：]?\s*([\d,]+)\s*개/),
    manualWinners: pick(/수동\s*[:：]?\s*([\d,]+)\s*개/),
    semiAutoWinners: pick(/반\s*자동\s*[:：]?\s*([\d,]+)\s*개/),
  };
}

/** "1등", "2등" … 제목마다 본문을 나눠서 당첨게임 수와 1게임당 당첨금을 찾는다. */
function parsePrizes(text: string): { winners: (number | null)[]; winAmounts: (number | null)[] } {
  const winners: (number | null)[] = [null, null, null, null, null];
  const winAmounts: (number | null)[] = [null, null, null, null, null];
  const headers = Array.from(text.matchAll(RANK_HEADER));
  headers.forEach((header, i) => {
    const start = header.index ?? 0;
    const next = headers[i + 1]?.index ?? text.length;
    const block = text.slice(start, Math.min(next, start + PRIZE_BLOCK_WINDOW));
    const idx = Number(header[1]) - 1;
    if (winners[idx] === null) {
      const count = COUNT_PATTERN.exec(block);
      if (count) winners[idx] = toInt(count[1]);
    }
    if (winAmounts[idx] === null) {
      const amount = AMOUNT_PATTERN.exec(block);
      if (amount) winAmounts[idx] = toInt(amount[1]);
    }
  });
  return { winners, winAmounts };
}

/**
 * 네이버 검색 결과 텍스트를 해석한다.
 * 회차·본번호 6개·보너스는 필수이고, 나머지는 있는 만큼만 채운다.
 */
export function parseNaverLottoText(rawText: string): NaverParseOutcome {
  const text = String(rawText ?? '')
    .replace(/ /g, ' ')
    .trim();
  if (text === '') return fail('붙여넣을 내용이 없습니다. 네이버 검색 결과의 텍스트를 복사해 붙여넣어 주세요.');

  const round = parseRound(text);
  if (round === null) {
    return fail('회차 번호(예: 1254회)를 찾지 못했습니다. "로또 회차"를 검색한 결과를 복사했는지 확인해 주세요.');
  }

  const found = findNumbers(text);
  if (!found || found.numbers.length < PICK_COUNT) {
    return fail('당첨번호 6개를 찾지 못했습니다. 번호가 함께 복사되었는지 확인해 주세요.');
  }
  if (found.bonus === null) {
    return fail('보너스 번호를 찾지 못했습니다. 번호 7개(본번호 6개 + 보너스)가 함께 복사되었는지 확인해 주세요.');
  }
  const problem = validateNumbers(found.numbers, found.bonus);
  if (problem) return fail(problem);

  const numbers = [...found.numbers].sort((a, b) => a - b);
  const drawDate = parseDrawDate(text);
  const { winners, winAmounts } = parsePrizes(text);
  const winTypes = parseWinTypes(text);

  const missing: string[] = [];
  if (drawDate === null) missing.push('추첨일');
  if (winAmounts.every((v) => v === null) || winners.every((v) => v === null)) {
    missing.push('1~5등 당첨금·당첨게임 수');
  }
  if (winTypes.autoWinners === null && winTypes.manualWinners === null && winTypes.semiAutoWinners === null) {
    missing.push('1등 배출 방식');
  }

  return {
    ok: true,
    value: {
      round,
      drawDate,
      numbers,
      bonus: found.bonus,
      ...winTypes,
      winAmounts,
      winners,
      missing,
    },
  };
}

/**
 * 파싱 결과를 저장할 Draw 로 바꾼다.
 * 이번 텍스트에 없는 항목은 같은 회차의 기존 저장값을 그대로 둔다 (예: 번호만 붙여넣은 경우).
 */
export function naverResultToDraw(result: NaverPasteResult, existing?: Draw): Draw {
  return makeDraw({
    round: result.round,
    date: result.drawDate ?? existing?.date ?? null,
    numbers: result.numbers,
    bonus: result.bonus,
    winAmounts: result.winAmounts.map((v, i) => v ?? existing?.winAmounts[i] ?? null),
    winners: result.winners.map((v, i) => v ?? existing?.winners[i] ?? null),
    totalSales: existing?.totalSales ?? null,
    autoWinners: result.autoWinners ?? existing?.autoWinners ?? undefined,
    manualWinners: result.manualWinners ?? existing?.manualWinners ?? undefined,
    semiAutoWinners: result.semiAutoWinners ?? existing?.semiAutoWinners ?? undefined,
  });
}
