import { NextResponse } from 'next/server';
import { makeDraw } from '@/lib/lotto/parser';
import { fetchWinTypeSafe } from '@/lib/lotto/winTypeHtml.mjs';
import type { Draw } from '@/lib/lotto/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 동행복권 서버의 해외 클라우드 IP 차단을 줄이기 위해 서울 리전(icn1)에서 실행한다. */
export const preferredRegion = 'icn1';

const UPSTREAM = 'https://www.dhlottery.co.kr/common.do?method=getLottoNumber&drwNo=';
const TIMEOUT_MS = 5000;
/** 배출 방식(자동·수동·반자동) 상세 페이지 요청 제한 시간. 실패해도 회차 동기화는 계속된다. */
const WIN_TYPE_TIMEOUT_MS = 3500;
/** 서버리스 실행 시간을 넘지 않도록 한 번의 요청에서 가져올 최대 회차 수 */
const MAX_PER_CALL = 15;

interface UpstreamRound {
  returnValue: string;
  drwNo: number;
  drwNoDate: string;
  drwtNo1: number;
  drwtNo2: number;
  drwtNo3: number;
  drwtNo4: number;
  drwtNo5: number;
  drwtNo6: number;
  bnusNo: number;
  firstWinamnt: number;
  firstPrzwnerCo: number;
  secondWinamnt: number;
  secondPrzwnerCo: number;
  thirdWinamnt: number;
  thirdPrzwnerCo: number;
  fourthWinamnt: number;
  fourthPrzwnerCo: number;
  fifthWinamnt: number;
  fifthPrzwnerCo: number;
  totSellamnt: number;
}

/** 한 회차를 조회한다. 아직 추첨되지 않은 회차면 null. */
async function fetchRound(round: number): Promise<Draw | null> {
  // 배출 방식 조회는 기본 당첨번호 조회와 병렬로 시작하고, 실패해도 예외를 던지지 않는다.
  const winTypePromise = fetchWinTypeSafe(round, { timeoutMs: WIN_TYPE_TIMEOUT_MS });
  const res = await fetch(`${UPSTREAM}${round}`, {
    headers: { 'User-Agent': 'lotto-analyzer/2.0', Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`동행복권 응답 오류 (HTTP ${res.status})`);
  let data: UpstreamRound;
  try {
    data = (await res.json()) as UpstreamRound;
  } catch {
    // 점검 페이지나 차단 페이지(HTML)가 오는 경우
    throw new Error('동행복권 응답을 해석할 수 없습니다. 사이트 점검 중이거나 접근이 제한되었을 수 있습니다.');
  }
  if (data.returnValue !== 'success') {
    void winTypePromise;
    return null;
  }

  const winType = await winTypePromise;
  const numbers = [data.drwtNo1, data.drwtNo2, data.drwtNo3, data.drwtNo4, data.drwtNo5, data.drwtNo6];
  const valid =
    numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 45) &&
    new Set(numbers).size === 6 &&
    Number.isInteger(data.bnusNo) &&
    data.bnusNo >= 1 &&
    data.bnusNo <= 45 &&
    !numbers.includes(data.bnusNo);
  if (!valid || data.drwNo !== round) throw new Error(`회차 ${round} 응답 형식이 올바르지 않습니다.`);

  return makeDraw({
    round: data.drwNo,
    date: data.drwNoDate ?? null,
    numbers,
    bonus: data.bnusNo,
    winAmounts: [data.firstWinamnt, data.secondWinamnt, data.thirdWinamnt, data.fourthWinamnt, data.fifthWinamnt],
    winners: [
      data.firstPrzwnerCo,
      data.secondPrzwnerCo,
      data.thirdPrzwnerCo,
      data.fourthPrzwnerCo,
      data.fifthPrzwnerCo,
    ],
    totalSales: data.totSellamnt ?? null,
    autoWinners: winType.autoWinners,
    manualWinners: winType.manualWinners,
    semiAutoWinners: winType.semiAutoWinners,
  });
}

/**
 * GET /api/lotto/sync?after=N
 * N 다음 회차부터 순서대로 조회해 추첨된 회차를 돌려준다.
 * stopped: 'end' = 더 이상 추첨된 회차가 없음, 'limit' = 한 번에 가져올 상한에 도달 (다시 호출하면 이어서),
 *          'error' = 동행복권 조회 실패 (그때까지 가져온 회차는 포함)
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const after = Number(url.searchParams.get('after') ?? '0');
  if (!Number.isInteger(after) || after < 0) {
    return NextResponse.json({ ok: false, error: 'after 는 0 이상의 정수여야 합니다.' }, { status: 400 });
  }

  const draws: Draw[] = [];
  let round = after + 1;
  let stopped: 'end' | 'limit' | 'error' = 'limit';
  let error: string | undefined;

  for (let i = 0; i < MAX_PER_CALL; i++) {
    try {
      const draw = await fetchRound(round);
      if (!draw) {
        stopped = 'end';
        break;
      }
      draws.push(draw);
      round += 1;
    } catch (e) {
      stopped = 'error';
      if (e instanceof Error && e.name === 'TimeoutError') {
        error = `동행복권 응답 시간 초과 (${TIMEOUT_MS / 1000}초)`;
      } else {
        error = e instanceof Error ? e.message : '알 수 없는 오류가 발생했습니다.';
      }
      break;
    }
  }

  const latest = draws.length > 0 ? draws[draws.length - 1].round : after;
  // 같은 요청이 여러 베타 테스터에게서 동시에 들어와도 동행복권 서버에는 5분에 한 번만 나가도록 CDN 에 캐시한다.
  // 실패 응답은 캐시하지 않아, 점검이 끝나면 바로 다시 조회되게 한다.
  const headers: Record<string, string> =
    stopped === 'error'
      ? { 'Cache-Control': 'no-store' }
      : { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' };
  return NextResponse.json({ ok: true, draws, latest, stopped, error }, { headers });
}
