/**
 * 동행복권 로또 6/45 회차 결과 JSON (lt645/selectPstLt645Info.do).
 *
 * 공개 결과 페이지(lt645/result)가 실제로 쓰는 엔드포인트이며, 한 번의 요청으로
 * 당첨번호·보너스·추첨일·등수별 당첨금과 인원·총 판매액과 1등 배출 방식을 모두 준다.
 *
 * 쓰지 않는 옛 주소(확인일 기준 모두 차단·리다이렉트):
 * - gameResult.do?method=byWin  → 302 → /errorPage (HTML 차단 페이지)
 * - common.do?method=getLottoNumber → 302 → / (홈)
 *
 * 배출 방식 필드 (result 페이지의 자바스크립트와 같은 규칙):
 *   winType0 == 0 일 때만 세부 값을 쓴다. winType1 = 자동, winType2 = 수동, winType3 = 반자동.
 *   세 값의 합은 1등 당첨 인원(rnk1WnNope)과 같아야 한다. 어긋나면 세부 값을 버린다.
 *
 * 이 모듈은 에러를 던지지 않는다. 결과는 { kind: 'ok' | 'not_drawn' | 'error', ... } 로 돌려준다.
 */

export const LT645_API_URL = 'https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchDir=center&srchLtEpsd=';
export const LT645_REFERER = 'https://www.dhlottery.co.kr/lt645/result';
export const LT645_USER_AGENT = 'lotto-analyzer/2.0';

/** 회차의 조회 주소 */
export function lt645Url(round) {
  return `${LT645_API_URL}${round}`;
}

const isCount = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** 20261205 → 2026-12-05 */
function ymd(value) {
  const s = String(value ?? '');
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
}

/**
 * 1등 배출 방식을 해석한다. 규칙에 맞지 않으면 null 과 사유를 돌려준다.
 * @returns {{ winType: { autoWinners: number, manualWinners: number, semiAutoWinners: number } | null, reason?: string }}
 */
export function readWinType(item) {
  if (item.winType0 !== 0) return { winType: null, reason: `winType0=${item.winType0} (세부 집계 없음)` };
  const values = [item.winType1, item.winType2, item.winType3];
  if (!values.every(isCount)) return { winType: null, reason: '배출 방식 값이 정수가 아님' };
  const sum = values[0] + values[1] + values[2];
  if (sum !== item.rnk1WnNope) return { winType: null, reason: `합계 ${sum} ≠ 1등 인원 ${item.rnk1WnNope}` };
  return {
    winType: { autoWinners: values[0], manualWinners: values[1], semiAutoWinners: values[2] },
  };
}

/**
 * 응답 본문(JSON 객체)을 회차 기록으로 바꾼다.
 * @returns {{ kind: 'ok', record: object } | { kind: 'not_drawn' } | { kind: 'error', reason: string }}
 */
export function parseLt645Payload(payload, round) {
  const list = payload?.data?.list;
  if (!Array.isArray(list)) return { kind: 'error', reason: '응답에 data.list 가 없습니다' };
  if (list.length === 0) return { kind: 'not_drawn' };
  const item = list[0];
  if (item.ltEpsd !== round) return { kind: 'error', reason: `회차 불일치 (요청 ${round}, 응답 ${item.ltEpsd})` };

  const numbers = [item.tm1WnNo, item.tm2WnNo, item.tm3WnNo, item.tm4WnNo, item.tm5WnNo, item.tm6WnNo];
  const valid =
    numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 45) &&
    new Set(numbers).size === 6 &&
    Number.isInteger(item.bnsWnNo) &&
    item.bnsWnNo >= 1 &&
    item.bnsWnNo <= 45 &&
    !numbers.includes(item.bnsWnNo);
  if (!valid) return { kind: 'error', reason: `회차 ${round} 당첨번호 형식 오류` };

  const { winType, reason } = readWinType(item);
  return {
    kind: 'ok',
    record: {
      round,
      date: ymd(item.ltRflYmd),
      numbers,
      bonus: item.bnsWnNo,
      winAmounts: [item.rnk1WnAmt, item.rnk2WnAmt, item.rnk3WnAmt, item.rnk4WnAmt, item.rnk5WnAmt],
      winners: [item.rnk1WnNope, item.rnk2WnNope, item.rnk3WnNope, item.rnk4WnNope, item.rnk5WnNope],
      totalSales: typeof item.wholEpsdSumNtslAmt === 'number' ? item.wholEpsdSumNtslAmt : null,
      winType,
      winTypeReason: reason ?? null,
    },
  };
}

/**
 * 회차 한 건을 가져온다. 리다이렉트는 따라가지 않고 그대로 보고한다 (차단 페이지를 성공으로 오인하지 않도록).
 * @returns {Promise<
 *   { kind: 'ok', record: object, http: object } |
 *   { kind: 'not_drawn', http: object } |
 *   { kind: 'error', reason: string, timeout: boolean, http: object }
 * >}
 */
export async function fetchLt645Round(round, { timeoutMs = 10000, fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(lt645Url(round), {
      headers: { 'User-Agent': LT645_USER_AGENT, Accept: 'application/json', Referer: LT645_REFERER },
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const timeout = e instanceof Error && e.name === 'TimeoutError';
    return {
      kind: 'error',
      reason: timeout ? `응답 시간 초과 (${Math.round(timeoutMs / 1000)}초)` : `네트워크 오류: ${e instanceof Error ? e.message : e}`,
      timeout,
      http: {},
    };
  }

  const http = {
    status: res.status,
    location: res.headers.get('location'),
    contentType: res.headers.get('content-type'),
  };
  if (res.status !== 200) {
    return { kind: 'error', reason: `HTTP ${res.status}${http.location ? ` → ${http.location}` : ''}`, timeout: false, http };
  }

  const text = await res.text();
  http.bodyLength = text.length;
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { kind: 'error', reason: 'JSON 이 아닌 응답 (차단 또는 점검 페이지로 보임)', timeout: false, http };
  }

  const parsed = parseLt645Payload(payload, round);
  if (parsed.kind === 'ok') return { kind: 'ok', record: parsed.record, http };
  if (parsed.kind === 'not_drawn') return { kind: 'not_drawn', http };
  return { kind: 'error', reason: parsed.reason, timeout: false, http };
}
