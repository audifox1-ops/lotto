/**
 * 동행복권 1·2등 명당 판매점 JSON (wnprchsplcsrch/selectLtWnShp.do).
 *
 * 공식 판매점 찾기 페이지(wnprchsplcsrch/home)가 실제로 쓰는 엔드포인트이며,
 * 한 번의 요청으로 한 회차의 1등·2등 배출 판매점 목록을 준다.
 * (확인일 기준 응답 예: { resultCode, resultMessage, data: { total, list: [...] } })
 *
 * 응답 필드 중 우리가 쓰는 것:
 *   draw       회차
 *   ltShpId    판매점 고유 번호 (한 판매점이 1등·2등에 모두 있으면 두 줄로 온다)
 *   shpNm      판매점 이름
 *   shpAddr    도로명 주소 (없으면 rdnm·befAddr)
 *   shpTelno   전화번호
 *   region     시·도 이름 (서울, 경기, 전남광주 …)
 *   wnShpRnk   배출 등수 (1 | 2)
 *   atmtPsvYn  구매 방식 코드 — 1등 줄에서만 채워진다. Q=자동, M=수동, S=반자동, N=해당 없음
 *   atmtPsvYnTxt  구매 방식 한글 이름 (자동·수동·반자동, 없으면 null)
 *   status     판매점 상태 (정상·폐점)
 *   shpLat/shpLot  위도/경도 (지도용)
 *
 * 같은 판매점·같은 등수가 여러 줄로 오는 경우가 있다(2등 당첨 게임 수만큼). 그래서
 * 판매점 번호 + 등수로 묶어 한 건으로 만든다.
 *
 * 이 모듈은 에러를 던지지 않는다. 결과는 { kind: 'ok' | 'empty' | 'error', ... } 로 돌려준다.
 */

export const WN_SHP_API_URL = 'https://www.dhlottery.co.kr/wnprchsplcsrch/selectLtWnShp.do';
export const WN_SHP_REFERER = 'https://www.dhlottery.co.kr/wnprchsplcsrch/home';
export const WN_SHP_USER_AGENT = 'lotto-analyzer/2.0';

/** 한 회차의 판매점 목록 조회 주소 */
export function wnShpUrl(round) {
  return `${WN_SHP_API_URL}?srchWnShpRnk=all&srchLtEpsd=${encodeURIComponent(String(round))}&srchShpLctn=`;
}

const METHOD_LABELS = ['자동', '수동', '반자동'];
const METHOD_BY_CODE = { Q: '자동', M: '수동', S: '반자동' };

/**
 * 구매 방식을 자동/수동/반자동 중 하나로 정한다. 알 수 없으면 null.
 * @returns {'자동' | '수동' | '반자동' | null}
 */
export function readStoreMethod(code, label) {
  if (typeof label === 'string' && METHOD_LABELS.includes(label.trim())) return label.trim();
  if (typeof code === 'string' && METHOD_BY_CODE[code.trim()]) return METHOD_BY_CODE[code.trim()];
  return null;
}

const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** 위도·경도가 지도에 찍을 수 있는 값인지 확인한다. (0,0) 은 좌표 없음으로 본다. */
export function readCoordinates(lat, lng) {
  const la = typeof lat === 'string' && lat.trim() === '' ? NaN : Number(lat);
  const ln = typeof lng === 'string' && lng.trim() === '' ? NaN : Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return { lat: null, lng: null };
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return { lat: null, lng: null };
  if (la === 0 && ln === 0) return { lat: null, lng: null };
  return { lat: la, lng: ln };
}

/**
 * 응답 본문(JSON 객체)을 판매점 목록으로 바꾼다.
 * @returns {{ kind: 'ok', stores: object[], rowCount: number, skipped: number } | { kind: 'error', reason: string }}
 */
export function parseWinningStoresPayload(payload, round) {
  if (!payload || typeof payload !== 'object') return { kind: 'error', reason: '응답이 JSON 객체가 아닙니다' };
  const data = payload.data;
  if (!data || typeof data !== 'object' || !Array.isArray(data.list)) {
    const reason = text(payload.resultMessage) || '응답에 data.list 가 없습니다';
    return { kind: 'error', reason };
  }

  const byKey = new Map();
  let skipped = 0;

  for (const row of data.list) {
    if (!row || typeof row !== 'object') {
      skipped += 1;
      continue;
    }
    // 회차가 다른 줄은 버린다 (엉뚱한 회차가 섞여 오는 경우 방지).
    if (row.draw !== undefined && row.draw !== null && Number(row.draw) !== Number(round)) {
      skipped += 1;
      continue;
    }
    const rank = Number(row.wnShpRnk);
    if (rank !== 1 && rank !== 2) {
      skipped += 1;
      continue;
    }
    const id = text(row.ltShpId);
    const name = text(row.shpNm) || text(row.tradNm);
    if (!id || !name) {
      skipped += 1;
      continue;
    }

    const address = text(row.shpAddr) || text(row.rdnm) || text(row.befAddr);
    const coords = readCoordinates(row.shpLat, row.shpLot);
    const key = `${id}#${rank}`;
    const prev = byKey.get(key);
    const store = {
      id,
      name,
      address,
      phone: text(row.shpTelno) || null,
      region: text(row.region),
      rank,
      method: readStoreMethod(row.atmtPsvYn, row.atmtPsvYnTxt),
      lat: coords.lat,
      lng: coords.lng,
      round: Number(round),
      isOnline: /인터넷/.test(name) || /dhlottery\.co\.kr/i.test(address),
      closed: text(row.status) === '폐점',
    };

    if (!prev) {
      byKey.set(key, store);
      continue;
    }
    // 같은 판매점·같은 등수가 여러 줄이면 좌표·전화·방식이 있는 값을 남긴다.
    skipped += 1;
    byKey.set(key, {
      ...prev,
      address: prev.address || store.address,
      phone: prev.phone ?? store.phone,
      region: prev.region || store.region,
      method: prev.method ?? store.method,
      lat: prev.lat ?? store.lat,
      lng: prev.lng ?? store.lng,
      isOnline: prev.isOnline || store.isOnline,
      closed: prev.closed && store.closed,
    });
  }

  const stores = [...byKey.values()].sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.name.localeCompare(b.name, 'ko');
  });

  return { kind: 'ok', stores, rowCount: data.list.length, skipped };
}

/**
 * 판매점을 같은 곳으로 묶는 열쇠. 판매점 번호가 있으면 그것으로, 없으면 이름+주소로 묶는다.
 */
export function storeAggregateKey(store) {
  const id = text(store?.id);
  if (id) return `id:${id}`;
  return `name:${text(store?.name)}|${text(store?.address)}`;
}

/**
 * 여러 회차의 판매점 목록을 하나로 합친다 (최근 N회 누적 명당).
 *
 * 같은 판매점이 여러 회차에 나오면 한 줄로 묶고, 1등·2등 배출 횟수와 배출 회차를 함께 남긴다.
 * 한 회차만 넣으면 rank1Count/rank2Count 가 0 또는 1 이 되어 단일 회차 화면과 그대로 호환된다.
 *
 * 정렬은 GPS 없이 보는 기본 순서다: 1등 배출 횟수 ↓, 총 배출 횟수 ↓, 이름 ↑.
 *
 * @param {object[]} stores 여러 회차의 WinningStore 를 이어 붙인 목록
 * @returns {object[]} 누적 판매점 목록 (rank1Count·rank2Count·totalWins·winningRounds 추가)
 */
export function aggregateStores(stores) {
  const byKey = new Map();
  let unknownRound = 0;

  for (const store of Array.isArray(stores) ? stores : []) {
    if (!store || typeof store !== 'object') continue;
    const name = text(store.name);
    const id = text(store.id);
    if (!id && !name) continue;

    const roundValue = Number(store.round);
    const round = Number.isFinite(roundValue) && roundValue > 0 ? Math.trunc(roundValue) : 0;
    // 회차를 모르는 항목도 한 번은 세도록 회차 대신 겹치지 않는 표식을 쓴다.
    const roundKey = round || `unknown:${(unknownRound += 1)}`;
    const rank = Number(store.rank) === 1 ? 1 : 2;
    const key = storeAggregateKey(store);

    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        base: {
          id,
          name,
          address: text(store.address),
          phone: store.phone ?? null,
          region: text(store.region),
          method: store.method ?? null,
          lat: store.lat ?? null,
          lng: store.lng ?? null,
          round,
          isOnline: Boolean(store.isOnline),
          closed: Boolean(store.closed),
        },
        latestRound: round,
        rounds1: new Set(),
        rounds2: new Set(),
      };
      byKey.set(key, entry);
    } else {
      // 더 최신 회차의 값이 있으면 그 값으로 바꾸고, 없으면 쓰던 값을 그대로 둔다.
      // 빈 문자열은 '값이 없음'으로 보고, 먼저 들어온 항목이 비어 있으면 나중에 오는 회차 값으로 채운다.
      const base = entry.base;
      const newer = round >= entry.latestRound;
      const pickText = (next, prev) => {
        const incoming = text(next) || null;
        const current = text(prev) || null;
        return newer ? (incoming ?? current) : (current ?? incoming);
      };
      const pickValue = (next, prev) => {
        const incoming = next ?? null;
        const current = prev ?? null;
        return newer ? (incoming ?? current) : (current ?? incoming);
      };
      entry.base = {
        ...base,
        address: pickText(store.address, base.address),
        phone: pickText(store.phone, base.phone),
        region: pickText(store.region, base.region),
        method: pickText(store.method, base.method),
        lat: pickValue(store.lat, base.lat),
        lng: pickValue(store.lng, base.lng),
        round: Math.max(base.round, round),
        isOnline: base.isOnline || Boolean(store.isOnline),
        // 폐점 여부는 가장 최근 회차 기록을 따른다.
        closed: newer ? Boolean(store.closed) : base.closed,
      };
      entry.latestRound = Math.max(entry.latestRound, round);
    }

    if (rank === 1) entry.rounds1.add(roundKey);
    else entry.rounds2.add(roundKey);
  }

  const aggregated = [];
  for (const { base, rounds1, rounds2 } of byKey.values()) {
    const rank1Count = rounds1.size;
    const rank2Count = rounds2.size;
    const winningRounds = [...new Set([...rounds1, ...rounds2])]
      .filter((value) => typeof value === 'number')
      .sort((a, b) => b - a);
    aggregated.push({
      ...base,
      rank: rank1Count > 0 ? 1 : 2,
      rank1Count,
      rank2Count,
      totalWins: rank1Count + rank2Count,
      winningRounds,
    });
  }

  return aggregated.sort(compareAggregatedStores);
}

/** 누적 목록의 기본 정렬: 1등 배출 많은 곳 → 총 배출 많은 곳 → 이름순 */
export function compareAggregatedStores(a, b) {
  if (a.rank1Count !== b.rank1Count) return b.rank1Count - a.rank1Count;
  if (a.totalWins !== b.totalWins) return b.totalWins - a.totalWins;
  const byName = text(a.name).localeCompare(text(b.name), 'ko');
  if (byName !== 0) return byName;
  return text(a.address).localeCompare(text(b.address), 'ko');
}

/**
 * 한 회차의 판매점 목록을 가져온다. 리다이렉트는 따라가지 않고 그대로 보고한다.
 * @returns {Promise<
 *   { kind: 'ok', stores: object[], rowCount: number, skipped: number, http: object } |
 *   { kind: 'empty', http: object } |
 *   { kind: 'error', reason: string, timeout: boolean, http: object }
 * >}
 */
export async function fetchWinningStores(round, { timeoutMs = 8000, fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(wnShpUrl(round), {
      headers: { 'User-Agent': WN_SHP_USER_AGENT, Accept: 'application/json', Referer: WN_SHP_REFERER },
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const timeout = e instanceof Error && e.name === 'TimeoutError';
    return {
      kind: 'error',
      reason: timeout
        ? `응답 시간 초과 (${Math.round(timeoutMs / 1000)}초)`
        : `네트워크 오류: ${e instanceof Error ? e.message : e}`,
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

  const body = await res.text();
  http.bodyLength = body.length;
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return { kind: 'error', reason: 'JSON 이 아닌 응답 (차단 또는 점검 페이지로 보임)', timeout: false, http };
  }

  const parsed = parseWinningStoresPayload(payload, round);
  if (parsed.kind === 'error') return { kind: 'error', reason: parsed.reason, timeout: false, http };
  if (parsed.stores.length === 0) return { kind: 'empty', http };
  return { kind: 'ok', stores: parsed.stores, rowCount: parsed.rowCount, skipped: parsed.skipped, http };
}

const FIRST_DRAW_UTC = Date.UTC(2002, 11, 7); // 1회차 추첨일 2002-12-07 (토)
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
/** 추첨 시각 (한국 시간 20:35) */
const DRAW_MINUTES = 20 * 60 + 35;

/**
 * 기준 시각에 이미 추첨되었을 것으로 보이는 최신 회차. 회차는 매주 토요일 하나씩 늘어난다.
 * 실제 반영 여부는 호출하는 쪽이 한두 회차 거슬러 확인한다.
 */
export function latestRoundCandidate(now = new Date()) {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const kstMidnight = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  let round = Math.floor((kstMidnight - FIRST_DRAW_UTC) / WEEK_MS) + 1;
  const minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  // 토요일 추첨 시각 전이면 그날 회차는 아직 추첨 전이다.
  if (kst.getUTCDay() === 6 && minutes < DRAW_MINUTES) round -= 1;
  return Math.max(1, round);
}
