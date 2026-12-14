import type { GameSource, PlayType, TicketSource } from './types';
import type { ParsedReceipt } from './qr';

/**
 * 동행복권 온라인 구매 티켓(모바일·웹 "로또6/45 티켓 보기") 캡처 인식 (순수 함수 + OCR).
 *
 * 종이 영수증과 달리 온라인 티켓에는 QR 이 없다. 대신 화면을 캡처해
 *   1) 이미지에서 글자를 읽거나(tesseract.js)
 *   2) 아이폰 라이브 텍스트 등으로 복사한 글자를 붙여넣으면
 * 아래 형식의 텍스트를 파싱해 구매 내역으로 만든다.
 *
 *   로또6/45 티켓 보기
 *   1254회
 *   발행일 2026/12/08 (화) 16:33:26
 *   추첨일 2026/12/12
 *   지급기한 2027/12/13
 *   64655 60458 68750 20554 06023 59079
 *   A 수동(낙첨) 11 21 32 36 41 44
 *   B 수동(낙첨) 7 21 32 36 44 45
 *   ...
 *
 * 인식 규칙:
 *   - 회차는 "1254회"(또는 OCR 이 회 를 지운 "1254", 끝자리가 붙은 "12543")에서 찾는다.
 *   - 게임 줄은 유효한 번호가 3개 이상인 줄이다 (A~E 이름표가 있으면 더 믿는다).
 *     OCR 잡음("B45", "CE4", "E4555")이 붙어도 된다.
 *   - 줄 안의 유효한 번호 중 마지막 6개를 쓴다 (앞쪽 "수동(낙첨)" 잡음을 버린다).
 *   - 두 게임 줄이 한 줄로 붙어 12개 이상이면 뒤에서부터 6개씩 나눠 게임으로 살린다.
 *   - 번호 3~5개만 읽힌 줄은 버리지 않고 rows 에 '일부 인식' 줄로 남겨,
 *     확인 화면에서 그 줄을 미리 채워 사용자가 빈 칸만 채우도록 한다 (조용히 게임이 사라지지 않게).
 *   - 붙어 버린 짝수 자리("3641", "22243441")는 모든 두 자리가 1~45 일 때만 나눈다.
 */

export const MAX_ONLINE_ROUND = 3000;
export const ONLINE_GAME_LIMIT = 5;

/** 게임 방식별 저장소 값 */
const SOURCE_OF_PLAY_TYPE: Record<PlayType, GameSource> = {
  auto: 'auto',
  manual: 'manual',
  semi: 'semi_auto',
};

const TICKET_SOURCE_OF_PLAY_TYPE: Record<PlayType, TicketSource> = {
  auto: 'auto',
  manual: 'manual',
  semi: 'semi_auto',
};

function isValidNumber(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= 45;
}

function isValidRound(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= MAX_ONLINE_ROUND;
}

/** 한 줄에서 유효한 번호만 순서대로 뽑는다. 붙어 버린 짝수 자리(3641, 22243441)는 두 자리씩 나눈다. */
export function numbersInLine(line: string): number[] {
  const out: number[] = [];
  // "수동(5등)", "수동(낙첨)" 처럼 괄호 안의 숫자는 번호가 아니라 상태 표시다.
  const cleaned = line.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
  const runs = cleaned.match(/\d+/g) ?? [];
  for (const run of runs) {
    if (run.length <= 2) {
      const n = Number(run);
      if (isValidNumber(n)) out.push(n);
      continue;
    }
    if (run.length % 2 === 0 && run.length <= 8) {
      const pairs: number[] = [];
      let allValid = true;
      for (let i = 0; i < run.length; i += 2) {
        const n = Number(run.slice(i, i + 2));
        if (!isValidNumber(n)) {
          allValid = false;
          break;
        }
        pairs.push(n);
      }
      // 모든 짝이 1~45 일 때만 나눈다 (일련번호·날짜 같은 잡음은 걸러진다).
      if (allValid) out.push(...pairs);
    }
    // 3자리·홀수 자리·9자리 이상은 날짜·일련번호·회차 잡음으로 본다.
  }
  return out;
}

/** 줄에서 구매 방식을 읽는다. 한국어가 사라진 OCR 결과는 수동으로 본다. */
function playTypeOfLine(line: string): PlayType {
  if (line.includes('반자동') || line.includes('반自動')) return 'semi';
  if (line.includes('자동')) return 'auto';
  return 'manual';
}

/** 텍스트에서 회차를 찾는다. 못 찾으면 null. */
export function extractOnlineRound(text: string): number | null {
  const explicit = /(\d{2,5})\s*회/.exec(text);
  if (explicit) {
    const n = Number(explicit[1]);
    if (isValidRound(n)) return n;
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  const fourDigit: number[] = [];
  const threeDigit: number[] = [];
  for (const line of lines) {
    // OCR 이 한글을 A~E 로 바꾼 잡음 줄("EE645 E2 E")은 회차 줄이 아니다.
    if (/[A-Ea-e]/.test(line)) continue;
    const runs = line.match(/\d+/g) ?? [];
    // 회차 줄은 숫자가 하나(가끔 뒤에 잡음 하나)뿐이다. 일련번호 줄이나 게임 줄은 후보에서 뺀다.
    if (runs.length > 2) continue;
    for (const run of runs) {
      if (run.length === 4) {
        const n = Number(run);
        if (n >= 1900 && n <= 2100) continue; // 연도
        if (isValidRound(n)) fourDigit.push(n);
      } else if (run.length === 5 || run.length === 6) {
        // OCR 이 '회'나 잡음을 숫자로 붙인 경우 (125473 -> 1254)
        const n = Number(run.slice(0, 4));
        if (isValidRound(n)) fourDigit.push(n);
      } else if (run.length === 3) {
        const n = Number(run);
        if (isValidRound(n)) threeDigit.push(n);
      }
    }
  }
  // 자리수가 맞는(4자리) 후보를 먼저 믿고, 없을 때만 3자리 후보를 쓴다.
  if (fourDigit.length > 0) return fourDigit[0];
  if (threeDigit.length > 0) return threeDigit[0];
  return null;
}

function uniqueNumbers(numbers: number[]): number[] {
  const unique: number[] = [];
  for (const n of numbers) if (!unique.includes(n)) unique.push(n);
  return unique;
}

/** 티켓의 게임 번호는 왼쪽부터 커진다. 순서가 깨진 줄은 로고·날짜 잡음으로 본다. */
function isAscending(numbers: number[]): boolean {
  for (let i = 1; i < numbers.length; i++) if (numbers[i] < numbers[i - 1]) return false;
  return true;
}

/**
 * 한 줄에서 게임을 최대한 뽑는다.
 * OCR 이 두 게임 줄을 한 줄로 붙여 읽는 경우("… 44 B 7 21 32 36 44 45")가 있어,
 * 6개가 넘는 번호는 **뒤에서부터** 6개씩 잘라 여러 게임으로 만든다. 앞쪽은 이름표 잡음이 붙기 쉽다.
 * 6개로 못 채운 나머지(3~5개)는 rest 로 돌려줘 일부 인식 줄로 남긴다.
 */
export function gamesInLine(numbers: number[]): { games: number[][]; rest: number[] } {
  const games: number[][] = [];
  let rest = [...numbers];
  // 12개 이상이면 두 게임 줄이 붙은 것으로 보고, 뒤쪽 6개를 한 게임씩 떼어 낸다.
  while (rest.length >= 12) {
    const tail = uniqueNumbers(rest.slice(-6));
    if (tail.length < 6) break;
    games.unshift(tail.sort((a, b) => a - b));
    rest = rest.slice(0, -6);
  }
  const unique = uniqueNumbers(rest);
  if (unique.length >= 6) {
    const game = unique.slice(-6).sort((a, b) => a - b);
    games.unshift(game);
    const used = new Set(game);
    rest = unique.filter((n) => !used.has(n));
  } else {
    rest = unique;
  }
  return { games, rest };
}

/** OCR 이 읽은 한 줄 (일부만 읽힌 줄도 남긴다) */
export interface OnlineTicketRow {
  /** 줄 앞의 게임 이름표(A~E). OCR 이 지웠으면 '' */
  letter: string;
  /** 줄에서 읽은 유효 번호 (중복 제거, 원문 순서) */
  numbers: number[];
  /** 6개를 다 읽었으면 정렬된 게임, 아니면 null */
  game: number[] | null;
  playType: PlayType;
}

export type OnlineTicketParseResult =
  | { ok: true; receipt: ParsedReceipt; rows: OnlineTicketRow[] }
  | { ok: false; error: string };

/** 텍스트(라이브 텍스트 복사본·OCR 결과)를 구매 내역으로 파싱한다. */
export function parseOnlineTicketText(text: string): OnlineTicketParseResult {
  const normalized = text.replace(/\u00a0/g, ' ').replace(/[·•]/g, ' ');
  if (normalized.trim().length === 0) {
    return { ok: false, error: '읽을 내용이 없습니다. 온라인 티켓 캡처를 올리거나 티켓 화면 글자를 붙여넣어 주세요.' };
  }
  const round = extractOnlineRound(normalized);
  if (round === null) {
    return { ok: false, error: '회차 번호를 찾지 못했습니다. 온라인 티켓의 "1254회" 부분이 잘 보이게 다시 캡처해 주세요.' };
  }

  const games: number[][] = [];
  const playTypes: PlayType[] = [];
  const warnings: string[] = [];
  const rows: OnlineTicketRow[] = [];
  const lines = normalized.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);

  // 게임 줄은 번호가 있는 줄이다. OCR 이 A~E 이름표를 날려도 찾을 수 있게 글자 유무와 상관없이 고르고,
  // 3~5개만 읽힌 줄도 확인 화면에서 고칠 수 있게 후보로 남긴다. 날짜·시간 줄은 4자리 연도나 8자리 날짜가 있어 제외한다.
  const looksLikeDate = (line: string) => /\d{4}[./-]\d{1,2}[./-]\d{1,2}/.test(line) || /\b20\d{6}\b/.test(line);
  const candidates = lines
    .filter((line) => !looksLikeDate(line))
    .map((line) => ({ letter: /^([A-Ea-e])/.exec(line)?.[1]?.toUpperCase() ?? '', line }))
    .filter((c) => numbersInLine(c.line).length >= 3);

  for (const c of candidates) {
    const numbers = numbersInLine(c.line);
    const playType = playTypeOfLine(c.line);
    const found = gamesInLine(numbers);
    if (found.games.length === 0) {
      // 번호 3~5개만 읽힌 줄: 버리지 않고 일부 인식 줄로 남겨 확인 화면에 미리 채운다.
      // 다만 티켓의 게임 번호는 왼쪽부터 커지므로, 순서가 뒤죽박죽인 줄은 로고·날짜 잡음으로 본다.
      if (found.rest.length >= 3 && isAscending(found.rest) && rows.length < ONLINE_GAME_LIMIT) {
        rows.push({ letter: c.letter, numbers: found.rest, playType, game: null });
      }
      continue;
    }
    for (const game of found.games) {
      if (games.length >= ONLINE_GAME_LIMIT) break;
      games.push(game);
      playTypes.push(playType);
      rows.push({ letter: c.letter, numbers: game, playType, game });
    }
  }

  if (games.length === 0) {
    return { ok: false, error: '티켓에서 게임 번호를 읽지 못했습니다. 캡처를 더 크고 선명하게 다시 올려 주세요.' };
  }

  // 일부만 읽힌 줄은 경고로 알리고, 확인 화면에서 그 줄을 미리 채워 고칠 수 있게 한다.
  // 줄은 최대 5개까지만 보여 준다 (5게임 한도). 넘치는 일부 인식 줄은 뒤에서부터 버린다.
  for (let i = rows.length - 1; i >= 0 && rows.length > ONLINE_GAME_LIMIT; i--) {
    if (!rows[i].game) rows.splice(i, 1);
  }
  for (const row of rows) {
    if (row.game || row.numbers.length < 3) continue;
    warnings.push(
      `${row.letter ? `${row.letter}게임` : '한 줄'}에서 번호 ${row.numbers.length}개만 읽었습니다 (${row.numbers
        .map((n) => String(n).padStart(2, '0'))
        .join(' ')}). 확인 화면에서 빈 칸을 채워 주세요.`,
    );
  }

  const uniquePlay = new Set(playTypes);
  const source: TicketSource = uniquePlay.size === 1 ? TICKET_SOURCE_OF_PLAY_TYPE[playTypes[0]] : 'mixed';
  const receipt: ParsedReceipt = {
    round,
    games,
    source,
    gameSources: playTypes.map((p) => SOURCE_OF_PLAY_TYPE[p]),
    playTypes,
  };
  if (warnings.length > 0) receipt.warnings = warnings;
  return { ok: true, receipt, rows };
}

/* ─────────────────────────── 이미지 전처리 + OCR ─────────────────────────── */

/** 공(당첨 번호 원) 배경으로 볼 픽셀의 밝기 상한 */
const BALL_GRAY_MAX = 230;
/** 공 안의 흰 글씨로 볼 밝기 하한 */
const TEXT_GRAY_MIN = 220;
/** 공으로 볼 연결 요소의 크기 범위 (이미지 면적 대비) */
const BALL_MIN_AREA_RATIO = 0.0001;
const BALL_MAX_AREA_RATIO = 0.01;

/**
 * 공(색·진회색 원) 연결 요소를 찾아 테두리를 지운다.
 * 공 테두리끼리 붙어 있으면 OCR 이 옆 공의 숫자를 한 단어로 붙쳐 읽기 때문에,
 * 공마다 테두리를 하얀색으로 없애 숫자 사이를 띄운다.
 */
function eraseBallRings(data: Uint8ClampedArray, width: number, height: number, isBall: Uint8Array): void {
  const count = width * height;
  const seen = new Uint8Array(count);
  const minArea = Math.max(120, Math.round(count * BALL_MIN_AREA_RATIO));
  const maxArea = Math.round(count * BALL_MAX_AREA_RATIO);
  const stack = new Int32Array(count);

  for (let start = 0; start < count; start++) {
    if (seen[start] || !isBall[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    const pixels: number[] = [];
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    while (top > 0) {
      const i = stack[--top];
      pixels.push(i);
      const x = i % width;
      const y = (i - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && isBall[i - 1] && !seen[i - 1]) {
        seen[i - 1] = 1;
        stack[top++] = i - 1;
      }
      if (x < width - 1 && isBall[i + 1] && !seen[i + 1]) {
        seen[i + 1] = 1;
        stack[top++] = i + 1;
      }
      if (y > 0 && isBall[i - width] && !seen[i - width]) {
        seen[i - width] = 1;
        stack[top++] = i - width;
      }
      if (y < height - 1 && isBall[i + width] && !seen[i + width]) {
        seen[i + width] = 1;
        stack[top++] = i + width;
      }
    }
    const area = pixels.length;
    if (area < minArea || area > maxArea) continue;
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    const ratio = w / h;
    if (ratio < 0.6 || ratio > 1.6) continue; // 원형이 아님
    if (area / (w * h) < 0.45) continue; // 링 모양 등
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const radius = Math.max(w, h) / 2;
    const inner = radius * 0.82;
    const outer = radius + 2;
    for (let y = Math.max(0, Math.floor(cy - outer)); y <= Math.min(height - 1, Math.ceil(cy + outer)); y++) {
      for (let x = Math.max(0, Math.floor(cx - outer)); x <= Math.min(width - 1, Math.ceil(cx + outer)); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < inner || d > outer) continue;
        const p = (y * width + x) * 4;
        data[p] = 255;
        data[p + 1] = 255;
        data[p + 2] = 255;
      }
    }
  }
}

/** 공 픽셀 판정: 채도가 높거나(초록·분홍), 회색 원처럼 중간 회색 */
const BALL_SAT_MIN = 30;
const BALL_GRAY_LOW = 40;
const BALL_GRAY_HIGH = 150;
/** 흰 글씨 판정 창에서 공 픽셀이 차지해야 하는 비율 */
const BALL_WINDOW_DENSITY = 0.3;
/** 최종 이진화 기준: 이보다 어두운 픽셀만 글씨로 남긴다 */
const BINARIZE_GRAY = 170;
/** OCR 에 넘기는 이미지 최대 변 */
const MAX_OCR_SIDE = 3200;
/** OCR 전 확대 배율 (작은 글씨 인식률) */
const OCR_SCALE = 2;
/** 티켓 패널로 보고 잘라낼 흰 영역 판정 기준 */
const PANEL_WHITE = 235;
const PANEL_ROW_WHITE_RATIO = 0.35;
const PANEL_COL_WHITE_RATIO = 0.3;

/**
 * 온라인 티켓 캡처 전처리 (canvas 픽셀을 직접 고친다).
 *
 * 동행복권 온라인 티켓은 당첨 번호(및 보너스)를 **색 원 안의 흰 글씨**로 그린다.
 * 그대로 OCR 하면 "36" 이 "@0", "EE" 처럼 읽힌다. 그래서
 *   1) 색·진회색 원 픽셀은 흰색으로 지우고
 *   2) 원 안쪽의 흰 픽셀은 검정 글씨로 바꾸고
 *   3) 붙어 있는 원들의 테두리를 없애 숫자 사이를 띄우고
 *   4) 마지막에 흑백으로 이진화한다
 * (흰 배경의 검은 글씨는 그대로 둔다.)
 */
export function preprocessOnlineTicketPixels(data: Uint8ClampedArray, width: number, height: number): void {
  const count = width * height;
  const gray = new Uint8Array(count);
  const isBall = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max - min;
    const y = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    gray[i] = y;
    if (y < BALL_GRAY_MAX && (sat > BALL_SAT_MIN || (y > BALL_GRAY_LOW && y < BALL_GRAY_HIGH))) isBall[i] = 1;
  }

  // 공 픽셀 누적합: 창(반경 radius) 안의 공 픽셀 수를 O(1) 로 센다.
  eraseBallRings(data, width, height, isBall);
  const stride = width + 1;
  const integral = new Int32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += isBall[y * width + x];
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
    }
  }
  const radius = Math.max(2, Math.round(width / 200));

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p = i * 4;
      if (isBall[i]) {
        data[p] = 255;
        data[p + 1] = 255;
        data[p + 2] = 255;
        data[p + 3] = 255;
        continue;
      }
      if (gray[i] < TEXT_GRAY_MIN) continue;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const area = (x1 - x0) * (y1 - y0);
      const sum =
        integral[y1 * stride + x1] - integral[y0 * stride + x1] - integral[y1 * stride + x0] + integral[y0 * stride + x0];
      if (sum / area >= BALL_WINDOW_DENSITY) {
        data[p] = 0;
        data[p + 1] = 0;
        data[p + 2] = 0;
        data[p + 3] = 255;
      }
    }
  }

  // 마지막으로 이진화: 남은 회색 원 테두리·반투명 배경을 지워 글씨만 남긴다.
  // (앞 단계에서 바꿔 넣은 픽셀 값을 기준으로 계산해야 한다.)
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const value = (data[p] + data[p + 1] + data[p + 2]) / 3 < BINARIZE_GRAY ? 0 : 255;
    data[p] = value;
    data[p + 1] = value;
    data[p + 2] = value;
    data[p + 3] = 255;
  }
}

export interface OnlineTicketOcrResult {
  /** OCR 이 읽은 원문 (실패해도 사용자가 확인할 수 있게 돌려준다) */
  text: string;
  result: OnlineTicketParseResult;
}

export interface RecognizeOptions {
  /** 진행 상태 문구를 받는다 (모달의 "읽는 중…" 표시용) */
  onStatus?: (message: string) => void;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 읽을 수 없습니다. 다른 사진으로 다시 시도해 주세요.'));
    img.src = url;
  });
}

/**
 * 캡처에서 흰 티켓 패널의 경계를 찾는다 (배경이 어둡게 깔린 팝업 캡처용).
 * 찾지 못하면 null 을 돌려주고, 그러면 전체 화면을 그대로 쓴다.
 */
export function findTicketPanel(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } | null {
  const rowWhite = new Int32Array(height);
  const colWhite = new Int32Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (data[p] >= PANEL_WHITE && data[p + 1] >= PANEL_WHITE && data[p + 2] >= PANEL_WHITE) {
        rowWhite[y] += 1;
        colWhite[x] += 1;
      }
    }
  }

  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    if (rowWhite[y] < width * PANEL_ROW_WHITE_RATIO) continue;
    if (top < 0) top = y;
    bottom = y;
  }
  if (top < 0 || bottom - top < height * 0.2) return null;

  let left = -1;
  let right = -1;
  for (let x = 0; x < width; x++) {
    if (colWhite[x] < height * PANEL_COL_WHITE_RATIO) continue;
    if (left < 0) left = x;
    right = x;
  }
  if (left < 0 || right - left < width * 0.25) return null;

  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** 캡처를 전처리한 canvas 로 만든다 (티켓 영역만 잘라 확대, 최대 변 제한). */
export async function prepareOnlineTicketCanvas(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const naturalW = img.naturalWidth;
    const naturalH = img.naturalHeight;

    // 1) 원본 해상도에서 티켓 패널 위치 찾기 (배경이 어둡게 깔린 팝업 캡처)
    const probe = document.createElement('canvas');
    probe.width = naturalW;
    probe.height = naturalH;
    const probeCtx = probe.getContext('2d', { willReadFrequently: true });
    if (!probeCtx) throw new Error('이미지 처리를 시작할 수 없습니다.');
    probeCtx.drawImage(img, 0, 0);
    const probeImage = probeCtx.getImageData(0, 0, naturalW, naturalH);
    const panel = findTicketPanel(probeImage.data, naturalW, naturalH);

    // 2) 패널만 잘라 확대한다 (확대해도 작은 글씨 인식률이 올라간다)
    const sourceW = panel ? panel.width : naturalW;
    const sourceH = panel ? panel.height : naturalH;
    const scale = Math.min(OCR_SCALE, MAX_OCR_SIDE / Math.max(sourceW, sourceH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sourceW * scale));
    canvas.height = Math.max(1, Math.round(sourceH * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('이미지 처리를 시작할 수 없습니다.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(probe, panel ? panel.left : 0, panel ? panel.top : 0, sourceW, sourceH, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    preprocessOnlineTicketPixels(image.data, image.width, image.height);
    ctx.putImageData(image, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 온라인 티켓 캡처를 OCR 해 구매 내역으로 파싱한다.
 * QR 이 없는 캡처에서만 부르고, tesseract.js 는 필요할 때만 동적으로 불러온다(초기 번들 크기 유지).
 */
export async function recognizeOnlineTicketImage(file: File, options: RecognizeOptions = {}): Promise<OnlineTicketOcrResult> {
  const onStatus = options.onStatus ?? (() => {});
  onStatus('이미지를 준비하는 중…');
  const canvas = await prepareOnlineTicketCanvas(file);

  onStatus('온라인 티켓 번호를 읽는 중…');
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    await worker.setParameters({
      tessedit_char_whitelist: '0123456789ABCDE ',
      preserve_interword_spaces: '1',
      user_defined_dpi: '300',
      // tesseract.js 기본값(6: 한 덩어리)은 줄 구분을 잃는다. 3(자동)으로 줄 단위를 살린다.
      tessedit_pageseg_mode: PSM.AUTO,
    });
    const { data } = await worker.recognize(canvas);
    const text = data.text ?? '';
    return { text, result: parseOnlineTicketText(text) };
  } finally {
    await worker.terminate();
  }
}
