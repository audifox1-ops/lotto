import type { GameSource, PlayType, PurchaseTicket, TicketSource } from './types';

/**
 * 동행복권 로또 6/45 종이 영수증 QR 파서 (순수 함수).
 *
 * 입력 예:
 *   http://m.dhlottery.co.kr/?v=1254q010203040506m070809101112s1314151617181234567890
 *   https://m.dhlottery.co.kr/qr.do?method=winQr&v=0987q0512182433450000000000
 *   1254q010203040506m070809101112 (v 값만 붙여넣은 경우)
 *
 * 규칙:
 *   - 앞 4자리 숫자는 회차 (0987 -> 987)
 *   - 이후 [q|m|s] + 12자리 숫자 블록이 게임 1개 (q: 자동, m: 수동, s: 반자동), 최대 5게임
 *   - 마지막 게임 뒤에 붙는 TR 검증 코드는 무시
 */

export const QR_GAME_LIMIT = 5;
const GAME_BLOCK = /([qms])(\d{12})/gi;

const SOURCE_OF_MARK: Record<string, GameSource> = {
  q: 'auto',
  m: 'manual',
  s: 'semi_auto',
};

/** 저장소의 GameSource(semi_auto)와 화면·백업에서 쓰는 PlayType(semi) 의 대응 */
export const PLAY_TYPE_OF_SOURCE: Record<GameSource, PlayType> = {
  auto: 'auto',
  manual: 'manual',
  semi_auto: 'semi',
};

export const PLAY_TYPE_LABEL: Record<PlayType, string> = {
  auto: '자동',
  manual: '수동',
  semi: '반자동',
};

export interface ParsedReceipt {
  round: number;
  games: number[][];
  /** 모든 게임이 같은 방식이면 그 방식, 섞여 있으면 'mixed' */
  source: TicketSource;
  /** 게임별 구매 방식 (출처 보존용) */
  gameSources: GameSource[];
  /** 게임별 구매 방식 (화면 배지용). gameSources 와 항상 같은 길이·순서이다. */
  playTypes: PlayType[];
  /** 일부만 읽힌 줄 등 사용자가 확인해야 할 안내 (온라인 캡처 인식에서만 채워진다) */
  warnings?: string[];
}

export type ParseResult = { ok: true; receipt: ParsedReceipt } | { ok: false; error: string };

/** URL 에서 v 파라미터를 꺼낸다. URL 이 아니면 원문에서 v= 뒤 토큰을 찾는다. 둘 다 실패하면 원문을 v 값으로 본다. */
export function extractVParam(input: string): string | null {
  const text = input.trim();
  if (text.length === 0) return null;
  try {
    const url = new URL(text);
    const v = url.searchParams.get('v');
    if (v) return v.trim();
  } catch {
    // URL 형식이 아니면 아래 정규식으로 계속 찾는다.
  }
  const match = /[?&]?v=([^&\s#]+)/i.exec(text);
  if (match) return match[1].trim();
  // v= 없이 값만 붙여넣은 경우 (예: 1254q0102...)
  if (/^\d{4}[qms]/i.test(text)) return text;
  return null;
}

/** 12자리 숫자를 2자리씩 6개 번호로 나눈다. 범위·중복을 검사하고 오름차순으로 정렬한다. */
export function decodeGameDigits(digits: string): { numbers: number[] } | { error: string } {
  const numbers: number[] = [];
  for (let i = 0; i < 12; i += 2) {
    numbers.push(Number(digits.slice(i, i + 2)));
  }
  if (numbers.some((n) => !Number.isInteger(n) || n < 1 || n > 45)) {
    return { error: `번호가 1~45 범위를 벗어났습니다 (${numbers.map((n) => String(n).padStart(2, '0')).join(' ')})` };
  }
  if (new Set(numbers).size !== numbers.length) {
    return { error: `중복된 번호가 있습니다 (${numbers.map((n) => String(n).padStart(2, '0')).join(' ')})` };
  }
  return { numbers: [...numbers].sort((a, b) => a - b) };
}

/** QR 원문(URL 또는 v 값)을 회차·게임·구매 방식으로 파싱한다. 실패하면 한국어 오류 메시지를 돌려준다. */
export function parseLottoQr(input: string): ParseResult {
  const v = extractVParam(input);
  if (!v) {
    return { ok: false, error: '동행복권 QR 주소가 아닙니다. 영수증 QR을 다시 스캔하거나 주소를 붙여넣어 주세요.' };
  }
  const head = /^(\d{4})/.exec(v);
  if (!head) {
    return { ok: false, error: '회차 번호(앞 4자리)를 찾을 수 없습니다.' };
  }
  const round = Number(head[1]);
  if (round < 1) {
    return { ok: false, error: `회차 번호가 올바르지 않습니다 (${head[1]}).` };
  }

  const body = v.slice(4);
  const games: number[][] = [];
  const gameSources: GameSource[] = [];
  const re = new RegExp(GAME_BLOCK.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(body)) !== null && games.length < QR_GAME_LIMIT) {
    const mark = match[1].toLowerCase();
    const decoded = decodeGameDigits(match[2]);
    if ('error' in decoded) {
      return { ok: false, error: `${games.length + 1}번째 게임 오류: ${decoded.error}` };
    }
    games.push(decoded.numbers);
    gameSources.push(SOURCE_OF_MARK[mark]);
  }

  if (games.length === 0) {
    return { ok: false, error: '인식된 게임이 없습니다. 영수증 QR 주소가 맞는지 확인해 주세요.' };
  }

  const unique = new Set(gameSources);
  const source: TicketSource = unique.size === 1 ? gameSources[0] : 'mixed';
  const playTypes = gameSources.map((s) => PLAY_TYPE_OF_SOURCE[s]);
  return { ok: true, receipt: { round, games, source, gameSources, playTypes } };
}

/**
 * 구매 한 게임의 자동·수동·반자동 구분. 명시된 playTypes 를 먼저 쓰고, 없으면 gameSources 에서 만든다.
 * 둘 다 없으면 null (수동 입력 등 구분이 없는 게임).
 */
export function playTypeOfGame(
  ticket: Pick<PurchaseTicket, 'playTypes' | 'gameSources'>,
  index: number,
): PlayType | null {
  const explicit = ticket.playTypes?.[index];
  if (explicit) return explicit;
  const source = ticket.gameSources?.[index];
  return source ? PLAY_TYPE_OF_SOURCE[source] : null;
}

/**
 * 영수증의 동일성 키. 같은 회차에 같은 게임 조합이면 같은 키다.
 * 파싱에 실패한 원문은 원문 자체를 키로 쓴다.
 */
export function receiptKey(raw: string): string {
  const text = raw.trim();
  const parsed = parseLottoQr(text);
  if (!parsed.ok) return `raw:${text}`;
  const games = parsed.receipt.games.map((g) => g.join('-')).sort();
  return `${parsed.receipt.round}|${games.join(';')}`;
}

export const CONTINUOUS_SCAN_COOLDOWN_MS = 2500;

export interface ScanGate {
  /**
   * 이 원문을 지금 처리해도 되면 true 를 돌려준다.
   * 같은 원문은 쿨다운(기본 2.5초) 동안 다시 받지 않고, 이미 등록이 끝난 영수증은 세션 안에서 막는다.
   */
  accept(raw: string, nowMs: number): boolean;
  /** 영수증 등록이 성공한 뒤 호출한다. 같은 영수증은 세션이 끝날 때까지 다시 받지 않는다. */
  markDone(raw: string): void;
}

/** 연속 스캔 중복 차단기. 시각은 호출자가 넘긴다 (테스트 가능하도록). */
export function createScanGate(cooldownMs: number = CONTINUOUS_SCAN_COOLDOWN_MS): ScanGate {
  const lastAccepted = new Map<string, number>();
  const done = new Set<string>();
  return {
    accept(raw, nowMs) {
      const text = raw.trim();
      if (text.length === 0) return false;
      if (done.has(receiptKey(text))) return false;
      const last = lastAccepted.get(text);
      if (last !== undefined && nowMs - last < cooldownMs) return false;
      lastAccepted.set(text, nowMs);
      return true;
    },
    markDone(raw) {
      done.add(receiptKey(raw));
    },
  };
}
