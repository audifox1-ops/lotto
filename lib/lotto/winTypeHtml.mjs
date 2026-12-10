/**
 * 동행복권 회차별 당첨 상세(byWin) 페이지에서 1등 배출 방식(자동·수동·반자동) 당첨자 수를 뽑는 순수 함수 모음.
 * - 서버 API 라우트(app/api/lotto/sync)와 로컬 CLI(scripts/enrich-win-types.mjs)가 함께 쓴다.
 * - 이 모듈은 에러를 던지지 않는다. 구조가 바뀌었거나 차단되어 값을 찾지 못하면 해당 필드만 undefined 가 된다.
 */

export const WIN_TYPE_URL = 'https://www.dhlottery.co.kr/gameResult.do?method=byWin&drwNo=';

/** 회차 상세 페이지 주소 */
export function winTypeUrl(round) {
  return `${WIN_TYPE_URL}${round}`;
}

/** 응답 바이트를 문자열로 바꾼다. UTF-8 을 먼저 시도하고 실패하면 EUC-KR(CP949 포함)로 읽는다. */
export function decodeWinTypeHtml(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('euc-kr').decode(bytes);
  }
}

/** 태그를 걷어 낸 텍스트에서 "라벨 + 숫자" 한 쌍을 찾는다. 숫자가 없으면 undefined. */
function pickCount(text, pattern) {
  const match = text.match(pattern);
  if (!match) return undefined;
  const value = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(value) ? value : undefined;
}

/**
 * 상세 페이지 HTML 에서 자동·수동·반자동 당첨자 수를 추출한다.
 * - 태그는 공백으로 바꿔 `<td>자동</td><td>8</td>` 같은 표 구조도 인식한다.
 * - "반자동" 안의 "자동" 을 "자동" 으로 잘못 세지 않도록 앞에 "반" 이 오면 제외한다.
 * - 표기 변형: "자동8", "자동 8명", "자동: 8", "자동 8 수동 3 반자동 1" (순서 무관).
 * @param {string} html
 * @returns {{ autoWinners?: number, manualWinners?: number, semiAutoWinners?: number }}
 */
export function parseWinTypeFromHtml(html) {
  if (typeof html !== 'string' || html.length === 0) return {};
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');

  const out = {};
  const auto = pickCount(text, /(?<!반)자동\s*[:：]?\s*(\d[\d,]*)/);
  const manual = pickCount(text, /수동\s*[:：]?\s*(\d[\d,]*)/);
  const semi = pickCount(text, /반자동\s*[:：]?\s*(\d[\d,]*)/);
  if (auto !== undefined) out.autoWinners = auto;
  if (manual !== undefined) out.manualWinners = manual;
  if (semi !== undefined) out.semiAutoWinners = semi;
  return out;
}

/**
 * 한 회차의 배출 방식을 가져온다. 실패(네트워크, 타임아웃, 차단, 구조 변경)는 모두 빈 객체로 돌려준다.
 * @param {number} round
 * @param {{ timeoutMs?: number, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ autoWinners?: number, manualWinners?: number, semiAutoWinners?: number }>}
 */
export async function fetchWinTypeSafe(round, options = {}) {
  const { timeoutMs = 3500, fetchImpl = fetch } = options;
  try {
    const res = await fetchImpl(winTypeUrl(round), {
      headers: { 'User-Agent': 'lotto-analyzer/2.0', Accept: 'text/html' },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return {};
    const html = decodeWinTypeHtml(new Uint8Array(await res.arrayBuffer()));
    return parseWinTypeFromHtml(html);
  } catch {
    return {};
  }
}
