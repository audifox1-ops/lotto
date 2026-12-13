import type { Draw } from './lotto/types';

/**
 * 오류 종류
 * - upstream: 동행복권 사이트가 응답하지 않았거나 차단·점검 페이지를 돌려줌 (앱 서버는 정상)
 * - server: 앱 서버(/api/lotto/sync)가 JSON 으로 답하지 못함 (HTTP 오류, 호스팅 오류 페이지 등)
 */
export type SyncErrorKind = 'upstream' | 'server';

export interface SyncResult {
  draws: Draw[];
  stopped: 'end' | 'error';
  error?: string;
  errorKind?: SyncErrorKind;
  /** 앱 서버가 돌려준 HTTP 상태 코드 */
  httpStatus?: number;
}

/** 서버 /api/lotto/sync 를 반복 호출해 after 이후 추첨된 회차를 모두 가져온다. */
export async function fetchNewDraws(afterRound: number, onProgress?: (latest: number) => void): Promise<SyncResult> {
  const all: Draw[] = [];
  let after = afterRound;
  for (let page = 0; page < 100; page++) {
    const res = await fetch(`/api/lotto/sync?after=${after}`, { cache: 'no-store' });
    const json = (await res.json().catch(() => null)) as
      | { ok: boolean; draws?: Draw[]; latest?: number; stopped?: 'end' | 'limit' | 'error'; error?: string; kind?: SyncErrorKind }
      | null;
    if (!res.ok || !json || !json.ok) {
      // JSON 이 아니거나 ok:false 면 앱 서버 쪽 문제로 본다 (동행복권 사이트 문제는 서버가 JSON 으로 알려 준다)
      return {
        draws: all,
        stopped: 'error',
        errorKind: 'server',
        httpStatus: res.status,
        error: json?.error ?? (json ? '앱 서버가 오류를 돌려줬습니다' : '앱 서버가 JSON 이 아닌 응답을 돌려줬습니다'),
      };
    }
    all.push(...(json.draws ?? []));
    if (json.stopped === 'end') return { draws: all, stopped: 'end' };
    if (json.stopped === 'error') {
      return { draws: all, stopped: 'error', error: json.error, errorKind: json.kind ?? 'upstream', httpStatus: res.status };
    }
    after = json.latest ?? after;
    onProgress?.(after);
  }
  return { draws: all, stopped: 'error', error: '한 번에 너무 많은 회차를 가져오려고 해서 중단했습니다.' };
}
