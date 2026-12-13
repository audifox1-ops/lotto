import { NextResponse } from 'next/server';
import { fetchWinningStores, latestRoundCandidate } from '@/lib/lotto/stores.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 동행복권 서버의 해외 클라우드 IP 차단을 줄이기 위해 서울 리전(icn1)에서 실행한다. */
export const preferredRegion = 'icn1';

const TIMEOUT_MS = 6000;
/** 회차 번호 상한 (2026년 기준 1,254회 안팎이라 넉넉히 잡는다) */
const MAX_ROUND = 9999;
/** 최신 회차를 찾을 때 거슬러 확인할 최대 회차 수 */
const LATEST_LOOKBACK = 4;

const noStore = { 'Cache-Control': 'no-store' };

function fail(status: number, error: string, kind: 'input' | 'upstream' | 'server' = 'input') {
  return NextResponse.json({ ok: false, kind, error }, { status, headers: noStore });
}

/** 쿼리의 round 를 검증한다. 없으면 null, 잘못된 값이면 'invalid'. */
function readRoundParam(raw: string | null): number | null | 'invalid' {
  if (raw === null || raw.trim() === '') return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > MAX_ROUND) return 'invalid';
  return value;
}

/**
 * 최신 회차를 찾는다. 회차는 매주 토요일 하나씩 늘어나므로 기준 시각으로 후보를 계산하고,
 * 아직 결과가 없는 회차면 한 회차씩 거슬러 올라간다.
 */
async function resolveLatestRound(): Promise<
  { kind: 'ok'; round: number; stores: Awaited<ReturnType<typeof fetchWinningStores>> } | { kind: 'error'; reason: string }
> {
  let round = latestRoundCandidate(new Date());
  let lastReason = '판매점 목록이 비어 있습니다.';
  for (let i = 0; i < LATEST_LOOKBACK; i += 1) {
    const result = await fetchWinningStores(round, { timeoutMs: TIMEOUT_MS });
    if (result.kind === 'ok') return { kind: 'ok', round, stores: result };
    if (result.kind === 'error') {
      // 통신 자체가 실패하면 회차를 더 거슬러도 같은 결과라 바로 알린다.
      return { kind: 'error', reason: result.reason };
    }
    lastReason = `${round}회 판매점 목록이 아직 없습니다.`;
    round -= 1;
    if (round < 1) break;
  }
  return { kind: 'error', reason: lastReason };
}

/**
 * GET /api/lotto/stores?round=1254
 * 해당 회차의 1·2등 배출 판매점 목록을 좌표·배출 방식과 함께 돌려준다.
 * round 를 생략하면 최신 추첨 회차를 쓴다.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const parsed = readRoundParam(url.searchParams.get('round'));
    if (parsed === 'invalid') {
      return fail(400, 'round 는 1 이상의 정수여야 합니다. 예: /api/lotto/stores?round=1254');
    }

    let round: number;
    let result: Awaited<ReturnType<typeof fetchWinningStores>>;

    if (parsed === null) {
      const latest = await resolveLatestRound();
      if (latest.kind === 'error') return fail(502, latest.reason, 'upstream');
      round = latest.round;
      result = latest.stores;
    } else {
      round = parsed;
      result = await fetchWinningStores(round, { timeoutMs: TIMEOUT_MS });
    }

    if (result.kind === 'error') {
      return fail(502, `동행복권 판매점 조회 실패: ${result.reason}`, 'upstream');
    }
    if (result.kind === 'empty') {
      // 추첨 전이거나 판매점 정보가 아직 없는 회차. 앱은 이때 빈 목록을 그대로 보여 준다.
      return NextResponse.json(
        { ok: true, round, stores: [], total: 0, kind: 'empty', message: `${round}회 판매점 정보가 아직 없습니다.` },
        { headers: noStore },
      );
    }

    return NextResponse.json(
      { ok: true, round, stores: result.stores, total: result.stores.length, kind: 'ok' },
      // 한 회차의 판매점 목록은 추첨 뒤 잘 바뀌지 않는다. 여러 사용자가 같은 회차를 열어도 동행복권에는 드물게 나간다.
      { headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' } },
    );
  } catch (e) {
    // 이 바깥으로 예외가 새면 호스팅 기본 오류 페이지(HTML)가 나가서 앱이 원인을 구분하지 못한다. 항상 JSON 으로 답한다.
    console.error('[stores] unexpected error', e);
    return fail(500, '앱 서버 처리 중 예기치 않은 오류가 발생했습니다.', 'server');
  }
}
