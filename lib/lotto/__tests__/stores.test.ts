import { describe, expect, it } from 'vitest';
import {
  aggregateStores,
  latestRoundCandidate,
  parseWinningStoresPayload,
  readCoordinates,
  readStoreMethod,
  wnShpUrl,
} from '../stores.mjs';
import type { WinningStore } from '../stores.mjs';
import { formatDistance, haversineKm } from '../geo';

/** 실제 응답(2026-12-13 확인)과 같은 모양의 판매점 행 */
function row(overrides: Record<string, unknown> = {}) {
  return {
    rnum: 1,
    ltPcd: 'LO40',
    draw: 1254,
    shpNm: '늘푸른복권방',
    tradNm: '늘푸른복권방',
    status: '정상',
    shpAddr: '서울 중구 을지로36길 35 572 B호 1층',
    shpTelno: '02-2232-6181',
    region: '서울',
    atmtPsvYn: 'N',
    atmtPsvYnTxt: null,
    ltShpId: '11101644',
    wnShpRnk: 2,
    shpLat: 37.565106,
    shpLot: 127.00168,
    ...overrides,
  };
}

describe('wnShpUrl: 공식 판매점 조회 주소', () => {
  it('회차를 넣어 동행복권 엔드포인트를 만든다', () => {
    const url = wnShpUrl(1254);
    expect(url.startsWith('https://www.dhlottery.co.kr/wnprchsplcsrch/selectLtWnShp.do?')).toBe(true);
    expect(url).toContain('srchLtEpsd=1254');
    expect(url).toContain('srchWnShpRnk=all');
  });
});

describe('parseWinningStoresPayload: 응답 해석', () => {
  it('판매점 행을 정리된 기록으로 바꾼다', () => {
    const parsed = parseWinningStoresPayload({ data: { total: 1, list: [row()] } }, 1254);
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    expect(parsed.stores).toHaveLength(1);
    expect(parsed.stores[0]).toMatchObject({
      id: '11101644',
      name: '늘푸른복권방',
      address: '서울 중구 을지로36길 35 572 B호 1층',
      phone: '02-2232-6181',
      region: '서울',
      rank: 2,
      method: null,
      lat: 37.565106,
      lng: 127.00168,
      round: 1254,
      isOnline: false,
      closed: false,
    });
  });

  it('1등 배출 방식 코드를 자동·수동으로 읽는다', () => {
    const parsed = parseWinningStoresPayload(
      {
        data: {
          list: [
            row({ ltShpId: 'A', wnShpRnk: 1, atmtPsvYn: 'Q', atmtPsvYnTxt: '자동' }),
            row({ ltShpId: 'B', wnShpRnk: 1, atmtPsvYn: 'M', atmtPsvYnTxt: '수동' }),
            row({ ltShpId: 'C', wnShpRnk: 1, atmtPsvYn: 'S', atmtPsvYnTxt: null }),
            row({ ltShpId: 'D', wnShpRnk: 1, atmtPsvYn: '?', atmtPsvYnTxt: '알 수 없음' }),
          ],
        },
      },
      1254,
    );
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    const byId = new Map(parsed.stores.map((s) => [s.id, s.method]));
    expect(byId.get('A')).toBe('자동');
    expect(byId.get('B')).toBe('수동');
    expect(byId.get('C')).toBe('반자동');
    expect(byId.get('D')).toBeNull();
  });

  it('같은 판매점·같은 등수가 여러 줄이면 한 건으로 묶는다', () => {
    const parsed = parseWinningStoresPayload(
      {
        data: {
          list: [
            row({ ltShpId: '11101644', wnShpRnk: 2 }),
            row({ ltShpId: '11101644', wnShpRnk: 2 }),
            row({ ltShpId: '11101644', wnShpRnk: 2 }),
            // 같은 판매점이라도 등수가 다르면 따로 남는다.
            row({ ltShpId: '11101644', wnShpRnk: 1, atmtPsvYn: 'Q', atmtPsvYnTxt: '자동' }),
          ],
        },
      },
      1254,
    );
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    expect(parsed.stores).toHaveLength(2);
    expect(parsed.stores.map((s) => s.rank)).toEqual([1, 2]);
    expect(parsed.skipped).toBe(2);
  });

  it('1등을 2등보다 먼저, 같은 등수는 이름순으로 정렬한다', () => {
    const parsed = parseWinningStoresPayload(
      {
        data: {
          list: [
            row({ ltShpId: 'A', shpNm: '나복권', wnShpRnk: 2 }),
            row({ ltShpId: 'B', shpNm: '가복권', wnShpRnk: 2 }),
            row({ ltShpId: 'C', shpNm: '다복권', wnShpRnk: 1, atmtPsvYn: 'Q' }),
          ],
        },
      },
      1254,
    );
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    expect(parsed.stores.map((s) => s.name)).toEqual(['다복권', '가복권', '나복권']);
  });

  it('회차가 다르거나 등수가 1·2가 아닌 줄은 버린다', () => {
    const parsed = parseWinningStoresPayload(
      {
        data: {
          list: [
            row({ ltShpId: 'A', draw: 1253 }),
            row({ ltShpId: 'B', wnShpRnk: 3 }),
            row({ ltShpId: '', wnShpRnk: 1 }),
            row({ ltShpId: 'C' }),
          ],
        },
      },
      1254,
    );
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    expect(parsed.stores.map((s) => s.id)).toEqual(['C']);
    expect(parsed.skipped).toBe(3);
  });

  it('인터넷 판매와 폐점을 표시한다', () => {
    const parsed = parseWinningStoresPayload(
      {
        data: {
          list: [
            row({ ltShpId: '51100000', shpNm: '인터넷 복권판매사이트', shpAddr: '동행복권(dhlottery.co.kr)' }),
            row({ ltShpId: 'D', status: '폐점' }),
          ],
        },
      },
      1254,
    );
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    expect(parsed.stores.find((s) => s.id === '51100000')?.isOnline).toBe(true);
    expect(parsed.stores.find((s) => s.id === 'D')?.closed).toBe(true);
  });

  it('주소가 없으면 도로명·구주소로 대신한다', () => {
    const parsed = parseWinningStoresPayload(
      { data: { list: [row({ shpAddr: '', rdnm: '서울 강서구 금낭화로 91-12', phone: undefined, shpTelno: '' })] } },
      1254,
    );
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    expect(parsed.stores[0].address).toBe('서울 강서구 금낭화로 91-12');
    expect(parsed.stores[0].phone).toBeNull();
  });

  it('목록이 비면 빈 배열을 돌려준다 (추첨 전 회차)', () => {
    const parsed = parseWinningStoresPayload({ data: { total: 0, list: [] } }, 1255);
    expect(parsed).toEqual({ kind: 'ok', stores: [], rowCount: 0, skipped: 0 });
  });

  it('data.list 가 없는 응답은 오류로 알린다', () => {
    expect(parseWinningStoresPayload(null, 1254).kind).toBe('error');
    expect(parseWinningStoresPayload({ data: null }, 1254).kind).toBe('error');
    expect(parseWinningStoresPayload({ data: { list: 'nope' } }, 1254).kind).toBe('error');
  });
});

describe('readCoordinates: 지도에 찍을 수 있는 좌표만 남긴다', () => {
  it('숫자·숫자 문자열을 받아들인다', () => {
    expect(readCoordinates(37.5, 127.1)).toEqual({ lat: 37.5, lng: 127.1 });
    expect(readCoordinates('37.5', '127.1')).toEqual({ lat: 37.5, lng: 127.1 });
  });

  it('빈 값·범위 밖·(0,0) 은 null 로 둔다', () => {
    expect(readCoordinates(null, null)).toEqual({ lat: null, lng: null });
    expect(readCoordinates('', '')).toEqual({ lat: null, lng: null });
    expect(readCoordinates(91, 127)).toEqual({ lat: null, lng: null });
    expect(readCoordinates(37.5, 181)).toEqual({ lat: null, lng: null });
    expect(readCoordinates(0, 0)).toEqual({ lat: null, lng: null });
  });
});

describe('readStoreMethod: 구매 방식', () => {
  it('한글 이름을 우선하고, 없으면 코드로 읽는다', () => {
    expect(readStoreMethod('Q', '자동')).toBe('자동');
    expect(readStoreMethod('Q', null)).toBe('자동');
    expect(readStoreMethod('M', '')).toBe('수동');
    expect(readStoreMethod('S', undefined)).toBe('반자동');
    expect(readStoreMethod('N', null)).toBeNull();
    expect(readStoreMethod(undefined, '기타')).toBeNull();
  });
});

describe('latestRoundCandidate: 기준 시각의 최신 회차', () => {
  it('일요일에는 전날 추첨 회차를 가리킨다', () => {
    // 2026-12-13(일) 12:00 KST → 2026-12-12(토) 추첨분 1,254회
    expect(latestRoundCandidate(new Date('2026-12-13T03:00:00Z'))).toBe(1254);
  });

  it('토요일 추첨 시각 전이면 한 회차 전을 가리킨다', () => {
    // 2026-12-12(토) 20:00 KST
    expect(latestRoundCandidate(new Date('2026-12-12T11:00:00Z'))).toBe(1253);
    // 2026-12-12(토) 21:00 KST (추첨 뒤)
    expect(latestRoundCandidate(new Date('2026-12-12T12:00:00Z'))).toBe(1254);
    // 2026-12-19(토) 12:00 KST → 직전 추첨분
    expect(latestRoundCandidate(new Date('2026-12-19T03:00:00Z'))).toBe(1254);
  });
});

/** aggregateStores 테스트용 판매점 한 건 */
function aggregated(overrides: Partial<WinningStore> = {}): WinningStore {
  return {
    id: 'S1',
    name: '명당복권',
    address: '서울 중구 을지로 1',
    phone: '02-000-0000',
    region: '서울',
    rank: 1,
    method: '자동',
    lat: 37.5,
    lng: 127,
    round: 1254,
    isOnline: false,
    closed: false,
    ...overrides,
  };
}

describe('aggregateStores: 최근 N회 누적 명당', () => {
  it('같은 판매점이 여러 회차에 나오면 한 줄로 묶고 1등·2등 횟수를 센다', () => {
    const rows = aggregateStores([
      aggregated({ id: 'A', round: 1254, rank: 1 }),
      aggregated({ id: 'A', round: 1253, rank: 1 }),
      aggregated({ id: 'A', round: 1252, rank: 2, method: null }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'A', rank1Count: 2, rank2Count: 1, totalWins: 3 });
    expect(rows[0].winningRounds).toEqual([1254, 1253, 1252]);
    // 1등이 한 번이라도 있으면 대표 등수는 1등
    expect(rows[0].rank).toBe(1);
  });

  it('한 회차 안의 같은 판매점·같은 등수 중복은 한 번만 센다', () => {
    const rows = aggregateStores([
      aggregated({ id: 'A', round: 1254, rank: 2, method: null }),
      aggregated({ id: 'A', round: 1254, rank: 2, method: null }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ rank1Count: 0, rank2Count: 1, totalWins: 1, rank: 2 });
    expect(rows[0].winningRounds).toEqual([1254]);
  });

  it('판매점 번호가 없으면 이름+주소로 묶고, 주소가 다르면 따로 남긴다', () => {
    const rows = aggregateStores([
      aggregated({ id: '', name: '같은이름', address: '서울 강남구 1', round: 1254 }),
      aggregated({ id: '', name: '같은이름', address: '서울 강남구 1', round: 1253 }),
      aggregated({ id: '', name: '같은이름', address: '부산 해운대구 2', round: 1252 }),
    ]);
    expect(rows).toHaveLength(2);
    const seoul = rows.find((row) => row.address === '서울 강남구 1');
    expect(seoul).toMatchObject({ rank1Count: 2, totalWins: 2 });
    expect(rows.find((row) => row.address === '부산 해운대구 2')?.rank1Count).toBe(1);
  });

  it('기본 정렬은 1등 배출 많은 순 → 총 배출 많은 순 → 이름순', () => {
    const rows = aggregateStores([
      aggregated({ id: 'C', name: '다복권', round: 1254, rank: 2, method: null }),
      aggregated({ id: 'C', name: '다복권', round: 1253, rank: 2, method: null }),
      aggregated({ id: 'B', name: '나복권', round: 1254, rank: 1 }),
      aggregated({ id: 'B', name: '나복권', round: 1253, rank: 2, method: null }),
      aggregated({ id: 'A', name: '가복권', round: 1254, rank: 1 }),
      aggregated({ id: 'E', name: '마복권', round: 1254, rank: 1 }),
      aggregated({ id: 'D', name: '라복권', round: 1254, rank: 2, method: null }),
    ]);
    // 나복권(1등 1·2등 1 = 2회)이 가복권(1등 1 = 1회)보다 먼저, 1등 배출이 같으면 총 배출이 많은 순.
    expect(rows.map((row) => row.name)).toEqual(['나복권', '가복권', '마복권', '다복권', '라복권']);
  });

  it('한 회차만 넣으면 예전 단일 회차 화면과 같은 값이 나온다', () => {
    const rows = aggregateStores([
      aggregated({ id: 'A', name: '가복권', rank: 1, method: '수동' }),
      aggregated({ id: 'B', name: '나복권', rank: 2, method: null }),
    ]);
    expect(rows).toHaveLength(2);
    const first = rows.find((row) => row.id === 'A');
    const second = rows.find((row) => row.id === 'B');
    expect(first).toMatchObject({ rank: 1, rank1Count: 1, rank2Count: 0, totalWins: 1, method: '수동' });
    expect(second).toMatchObject({ rank: 2, rank1Count: 0, rank2Count: 1, totalWins: 1 });
  });

  it('가장 최근 회차의 좌표·전화·주소를 남기고, 없으면 쓰던 값을 유지한다', () => {
    const rows = aggregateStores([
      aggregated({ id: 'A', round: 1254, address: '서울 중구 새주소', phone: '02-111-1111', lat: 37.6, lng: 127.1 }),
      // 최신 회차에 좌표가 비어 있어도 예전 좌표를 버리지 않는다.
      aggregated({ id: 'A', round: 1253, address: '서울 중구 옛주소', phone: null, lat: null, lng: null }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      address: '서울 중구 새주소',
      phone: '02-111-1111',
      lat: 37.6,
      lng: 127.1,
      round: 1254,
    });
  });

  it('최신 회차에 주소·지역이 비어 있으면 이전 회차 값을 유지한다', () => {
    const rows = aggregateStores([
      aggregated({ id: 'A', round: 1254, address: '', region: '', phone: '' }),
      aggregated({ id: 'A', round: 1253, address: '부산 해운대구 센텀로 1', region: '부산' }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ address: '부산 해운대구 센텀로 1', region: '부산' });
  });

  it('폐점 여부는 가장 최근 회차 기록을 따른다', () => {
    const rows = aggregateStores([
      aggregated({ id: 'A', round: 1254, closed: true }),
      aggregated({ id: 'A', round: 1253, closed: false }),
    ]);
    expect(rows[0].closed).toBe(true);
  });

  it('빈 목록·잘못된 항목은 조용히 건너뛴다', () => {
    expect(aggregateStores([])).toEqual([]);
    expect(aggregateStores([null, undefined, {}, { id: '', name: '' }] as unknown as WinningStore[])).toEqual([]);
  });
});

describe('haversineKm: 두 좌표 사이 거리', () => {
  it('같은 좌표는 0km', () => {
    expect(haversineKm({ lat: 35.2176, lng: 129.079 }, { lat: 35.2176, lng: 129.079 })).toBeCloseTo(0, 6);
  });

  it('서울시청 – 부산역은 약 325km', () => {
    const km = haversineKm({ lat: 37.5665, lng: 126.978 }, { lat: 35.1796, lng: 129.0756 });
    expect(km).toBeGreaterThan(320);
    expect(km).toBeLessThan(332);
  });

  it('위도 1도(약 111km)를 맞게 계산한다', () => {
    expect(haversineKm({ lat: 37, lng: 127 }, { lat: 38, lng: 127 })).toBeCloseTo(111.19, 1);
  });

  it('잘못된 좌표는 NaN', () => {
    expect(Number.isNaN(haversineKm({ lat: Number.NaN, lng: 127 }, { lat: 37, lng: 127 }))).toBe(true);
  });
});

describe('formatDistance: 화면 표시', () => {
  it('1km 미만은 m, 그 이상은 km 로 보여 준다', () => {
    expect(formatDistance(0)).toBe('0m');
    expect(formatDistance(0.854)).toBe('850m');
    expect(formatDistance(1.234)).toBe('1.2km');
    expect(formatDistance(12.34)).toBe('12.3km');
    expect(formatDistance(320.4)).toBe('320km');
    expect(formatDistance(Number.NaN)).toBe('');
  });
});
