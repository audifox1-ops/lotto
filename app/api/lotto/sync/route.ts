import { NextResponse } from 'next/server';
import { makeDraw } from '@/lib/lotto/parser';
import { fetchLt645Round } from '@/lib/lotto/lt645.mjs';
import type { Draw } from '@/lib/lotto/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 동행복권 서버의 해외 클라우드 IP 차단을 줄이기 위해 서울 리전(icn1)에서 실행한다. */
export const preferredRegion = 'icn1';

const TIMEOUT_MS = 5000;
/** 서버리스 실행 시간을 넘지 않도록 한 번의 요청에서 가져올 최대 회차 수 */
const MAX_PER_CALL = 15;

/**
 * 한 회차를 조회한다. 아직 추첨되지 않은 회차면 null.
 * 당첨번호·당첨금·판매액과 1등 배출 방식(자동·수동·반자동)을 같은 응답(lt645 JSON)에서 읽는다.
 * 배출 방식이 규칙에 맞지 않으면 그 필드만 비워 두고, 회차 동기화는 계속된다.
 */
async function fetchRound(round: number): Promise<Draw | null> {
  const result = await fetchLt645Round(round, { timeoutMs: TIMEOUT_MS });
  if (result.kind === 'not_drawn') return null;
  if (result.kind === 'error') {
    throw new Error(result.timeout ? `동행복권 응답 시간 초과 (${TIMEOUT_MS / 1000}초)` : `동행복권 조회 실패: ${result.reason}`);
  }
  const r = result.record;
  return makeDraw({
    round: r.round,
    date: r.date,
    numbers: r.numbers,
    bonus: r.bonus,
    winAmounts: r.winAmounts,
    winners: r.winners,
    totalSales: r.totalSales,
    autoWinners: r.winType?.autoWinners,
    manualWinners: r.winType?.manualWinners,
    semiAutoWinners: r.winType?.semiAutoWinners,
  });
}

/**
 * GET /api/lotto/sync?after=N
 * N 다음 회차부터 순서대로 조회해 추첨된 회차를 돌려준다.
 * stopped: 'end' = 더 이상 추첨된 회차가 없음, 'limit' = 한 번에 가져올 상한에 도달 (다시 호출하면 이어서),
 *          'error' = 동행복권 조회 실패 (그때까지 가져온 회차는 포함)
 */
export async function GET(request: Request) {
  try {
    return await handleSync(request);
  } catch (e) {
    // 이 바깥으로 예외가 새면 호스팅 기본 오류 페이지(HTML)가 나가서 앱이 원인을 구분하지 못한다. 항상 JSON 으로 답한다.
    console.error('[sync] unexpected error', e);
    return NextResponse.json(
      { ok: false, kind: 'server', error: '앱 서버 처리 중 예기치 않은 오류가 발생했습니다.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

async function handleSync(request: Request) {
  const url = new URL(request.url);
  const after = Number(url.searchParams.get('after') ?? '0');
  if (!Number.isInteger(after) || after < 0) {
    return NextResponse.json({ ok: false, kind: 'server', error: 'after 는 0 이상의 정수여야 합니다.' }, { status: 400 });
  }

  const draws: Draw[] = [];
  let round = after + 1;
  let stopped: 'end' | 'limit' | 'error' = 'limit';
  let error: string | undefined;
  let kind: 'upstream' | undefined;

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
      kind = 'upstream';
      error = e instanceof Error ? e.message : '알 수 없는 오류가 발생했습니다.';
      break;
    }
  }

  const latest = draws.length > 0 ? draws[draws.length - 1].round : after;
  // 같은 요청이 여러 베타 테스터에게서 동시에 들어와도 동행복권 서버에는 5분에 한 번만 나가도록 CDN 에 캐시한다.
  // 실패 응답과 "새 회차 없음" 응답은 캐시하지 않는다. 추첨 전에 받은 빈 응답이 추첨 직후까지 남아 있으면 안 되기 때문이다.
  const headers: Record<string, string> =
    stopped === 'error' || draws.length === 0
      ? { 'Cache-Control': 'no-store' }
      : { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' };
  return NextResponse.json({ ok: true, draws, latest, stopped, error, kind }, { headers });
}
