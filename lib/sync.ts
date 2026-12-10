import type { Draw } from './lotto/types';

export interface SyncResult {
  draws: Draw[];
  stopped: 'end' | 'error';
  error?: string;
}

/** 서버 /api/lotto/sync 를 반복 호출해 after 이후 추첨된 회차를 모두 가져온다. */
export async function fetchNewDraws(afterRound: number, onProgress?: (latest: number) => void): Promise<SyncResult> {
  const all: Draw[] = [];
  let after = afterRound;
  for (let page = 0; page < 100; page++) {
    const res = await fetch(`/api/lotto/sync?after=${after}`, { cache: 'no-store' });
    const json = (await res.json().catch(() => null)) as
      | { ok: boolean; draws?: Draw[]; latest?: number; stopped?: 'end' | 'limit' | 'error'; error?: string }
      | null;
    if (!res.ok || !json || !json.ok) {
      return { draws: all, stopped: 'error', error: json?.error ?? `동기화 실패 (HTTP ${res.status})` };
    }
    all.push(...(json.draws ?? []));
    if (json.stopped === 'end') return { draws: all, stopped: 'end' };
    if (json.stopped === 'error') return { draws: all, stopped: 'error', error: json.error };
    after = json.latest ?? after;
    onProgress?.(after);
  }
  return { draws: all, stopped: 'error', error: '한 번에 너무 많은 회차를 가져오려고 해서 중단했습니다.' };
}
