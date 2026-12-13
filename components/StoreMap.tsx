'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayerGroup, LeafletMouseEvent, Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { formatDistance, haversineKm, type Coordinates } from '@/lib/lotto/geo';
import {
  accuracyCircleRadius,
  locationStatusText,
  originKey,
  type LocationSource,
} from '@/lib/lotto/userLocation';
import type { WinningStore } from '@/lib/lotto/stores.mjs';
import { useData } from './DataProvider';
import { Badge, Button, Card, ErrorText, SectionHeader } from './ui';

type RankFilter = 'all' | 1 | 2;

/** 회차 선택: 'recent' = 최근 10회 누적, 숫자 = 그 회차 하나 */
type RoundSelection = 'recent' | number;

/**
 * 목록 한 줄. 누적 모드 응답에는 판매점별 집계(1등·2등 배출 횟수, 배출 회차)가 더 붙는다.
 * 단일 회차 응답에는 없으므로 rank 로부터 0/1 을 채워 같은 화면 로직을 쓴다.
 */
type StoreRow = WinningStore & {
  rank1Count?: number;
  rank2Count?: number;
  totalWins?: number;
  winningRounds?: number[];
};

type StoresState =
  | { status: 'loading' }
  | { status: 'ready'; stores: StoreRow[]; empty: boolean; mode: 'recent' | 'round'; rounds: number[] }
  | { status: 'error'; message: string };

type GpsState =
  | { status: 'idle'; origin: null; message: string }
  | { status: 'locating'; origin: null; message: string }
  | {
      status: 'ok';
      origin: Coordinates;
      /** GPS 가 알려 준 오차 반경(m). 지도에서 직접 지정했으면 null */
      accuracyMeters: number | null;
      /** gps = 정밀 GPS, approximate = 대략 위치로 대체, manual = 지도에서 직접 지정 */
      source: LocationSource;
      message: string;
    }
  | { status: 'denied' | 'unavailable' | 'unsupported'; origin: null; message: string };

/** GeolocationPositionError.code 값 (브라우저마다 상수 객체가 달라 숫자로 비교한다) */
const GEO_PERMISSION_DENIED = 1;
const GEO_POSITION_UNAVAILABLE = 2;
const GEO_TIMEOUT = 3;

/** 요청한 지도 중심이 이미 자리 잡았을 때 반복해서 다시 잡지 않기 위한 확대 수준 */
const FOCUS_ZOOM = 13;
/** '최근 10회 누적'이 합치는 회차 수 */
const RECENT_COUNT = 10;

interface StoreWithDistance {
  store: StoreRow;
  /** GPS 위치를 받았을 때만 채워진다 (km) */
  distanceKm: number | null;
}

/** Leaflet 은 window 를 쓰므로 브라우저에서만, 화면이 뜬 뒤에 불러온다. */
async function loadLeaflet(): Promise<typeof import('leaflet')> {
  const mod = await import('leaflet');
  // CommonJS 로 배포되는 패키지라 번들러에 따라 default 로 감싸여 온다.
  const wrapped = mod as unknown as { default?: typeof import('leaflet') };
  return wrapped.default ?? mod;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);

const kakaoMapUrl = (store: WinningStore) =>
  store.lat !== null && store.lng !== null
    ? `https://map.kakao.com/link/map/${encodeURIComponent(store.name)},${store.lat},${store.lng}`
    : null;
const naverMapUrl = (store: WinningStore) => `https://map.naver.com/v5/search/${encodeURIComponent(store.address || store.name)}`;

const rankLabel = (store: WinningStore) => (store.rank === 1 ? `1등${store.method ? ` ${store.method}` : ''}` : '2등');

/** 1등 배출 횟수. 단일 회차 응답에는 집계 필드가 없으므로 rank 로 채운다. */
const rank1CountOf = (store: StoreRow) => store.rank1Count ?? (store.rank === 1 ? 1 : 0);
/** 2등 배출 횟수. 단일 회차 응답에서는 0 또는 1. */
const rank2CountOf = (store: StoreRow) => store.rank2Count ?? (store.rank === 2 ? 1 : 0);

/**
 * 카드·지도 팝업에 붙는 배출 배지.
 * 누적 모드는 '1등 2회 · 2등 1회', 단일 회차는 예전처럼 '1등 자동' / '2등'.
 */
function winBadges(store: StoreRow, mode: 'recent' | 'round'): { key: string; text: string; tone: 'amber' | 'blue' }[] {
  if (mode === 'round') {
    return [{ key: 'rank', text: rankLabel(store), tone: store.rank === 1 ? 'amber' : 'blue' }];
  }
  const badges: { key: string; text: string; tone: 'amber' | 'blue' }[] = [];
  const rank1Count = rank1CountOf(store);
  const rank2Count = rank2CountOf(store);
  if (rank1Count > 0) badges.push({ key: 'rank1', text: `1등 ${rank1Count}회`, tone: 'amber' });
  if (rank2Count > 0) badges.push({ key: 'rank2', text: `2등 ${rank2Count}회`, tone: 'blue' });
  return badges;
}

/**
 * 1·2등 배출 판매점 지도와 목록. 회차·등수·지역으로 걸러 보고, 정밀 GPS(안 되면 대략 위치)나 지도에서 직접 찍은
 * 기준 위치로 가까운 순서를 볼 수 있다.
 * 지도는 OpenStreetMap 타일을 쓰는 Leaflet 이며 API 키가 필요 없다.
 */
export function StoreMap() {
  const { draws, latestRound } = useData();
  const roundOptions = useMemo(
    () => draws.slice(-10).map((d) => d.round).sort((a, b) => b - a),
    [draws],
  );
  const [round, setRound] = useState<RoundSelection>('recent');
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<StoresState>({ status: 'loading' });
  const [rankFilter, setRankFilter] = useState<RankFilter>('all');
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [gps, setGps] = useState<GpsState>({ status: 'idle', origin: null, message: '' });

  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const userLayerRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<typeof import('leaflet') | null>(null);
  const [mapReady, setMapReady] = useState(false);
  /** '지도 직접 찍기' 모드 — 켜져 있을 때만 지도 클릭이 기준점을 옮긴다 */
  const [pinMode, setPinMode] = useState(false);
  const pinModeRef = useRef(false);
  /** 위치 요청 세대. 새 요청·초기화 뒤에 도착한 옛 응답은 버린다 */
  const gpsRequestRef = useRef(0);
  /** 마지막으로 지도 중심을 맞춘 기준점(originKey). 필터가 바뀌어도 같은 자리면 다시 잡지 않는다 */
  const centeredOriginRef = useRef<string | null>(null);

  // 모드에 맞춰 지도 커서를 바꾸고, 지도 클릭 핸들러가 읽는 ref 를 맞춘다.
  useEffect(() => {
    pinModeRef.current = pinMode;
    const map = mapRef.current;
    if (map) map.getContainer().style.cursor = pinMode ? 'crosshair' : '';
  }, [pinMode, mapReady]);

  // 회차 목록을 받은 뒤에도 선택 회차가 비어 있으면 최신 회차로 맞춘다.
  const singleRound =
    typeof round === 'number' ? (roundOptions.includes(round) || roundOptions.length === 0 ? round : latestRound) : latestRound;

  // 판매점 목록 조회 — 기본은 최근 10회 누적, 회차를 고르면 그 회차만.
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setState({ status: 'loading' });
    const query =
      round === 'recent'
        ? `/api/lotto/stores?mode=recent&count=${RECENT_COUNT}${latestRound > 0 ? `&latest=${latestRound}` : ''}`
        : `/api/lotto/stores?round=${singleRound}`;
    void (async () => {
      try {
        const res = await fetch(query, { signal: controller.signal, cache: 'no-store' });
        const json = (await res.json().catch(() => null)) as
          | { ok: boolean; mode?: string; rounds?: number[]; round?: number; stores?: StoreRow[]; kind?: string; error?: string }
          | null;
        if (!alive) return;
        if (!res.ok || !json || !json.ok) {
          setState({
            status: 'error',
            message: json?.error ?? `앱 서버가 판매점 정보를 돌려주지 못했습니다 (HTTP ${res.status}).`,
          });
          return;
        }
        const stores = Array.isArray(json.stores) ? json.stores : [];
        const rounds = Array.isArray(json.rounds)
          ? json.rounds.filter((value): value is number => typeof value === 'number')
          : typeof json.round === 'number'
            ? [json.round]
            : [];
        setState({
          status: 'ready',
          stores,
          empty: json.kind === 'empty' || stores.length === 0,
          mode: json.mode === 'recent' ? 'recent' : 'round',
          rounds,
        });
      } catch (e) {
        if (!alive || (e instanceof DOMException && e.name === 'AbortError')) return;
        setState({ status: 'error', message: '판매점 정보를 불러오지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.' });
      }
    })();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [round, singleRound, latestRound, reloadToken]);

  // 지도 초기화 (브라우저에서 한 번)
  useEffect(() => {
    const el = mapElRef.current;
    if (!el) return;
    let disposed = false;
    void (async () => {
      const L = await loadLeaflet();
      if (disposed) return;
      leafletRef.current = L;
      const map = L.map(el, { center: [36.4, 127.8], zoom: 7, scrollWheelZoom: false, minZoom: 5 });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      userLayerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;

      // '지도 직접 찍기' 모드에서만 클릭한 지점을 기준 위치로 삼는다.
      // (모드가 꺼져 있으면 평소처럼 지도를 움직이거나 팝업을 열 수 있다.)
      const onMapClick = (event: LeafletMouseEvent) => {
        if (!pinModeRef.current) return;
        const { lat, lng } = event.latlng;
        gpsRequestRef.current += 1;
        centeredOriginRef.current = null;
        setGps({
          status: 'ok',
          origin: { lat, lng },
          accuracyMeters: null,
          source: 'manual',
          message: locationStatusText('manual', null),
        });
        setPinMode(false);
      };
      map.on('click', onMapClick);

      setMapReady(true);
    })();
    return () => {
      disposed = true;
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
      userLayerRef.current = null;
      leafletRef.current = null;
      setMapReady(false);
    };
  }, []);

  const regions = useMemo(() => {
    if (state.status !== 'ready') return [];
    const unique = [...new Set(state.stores.map((s) => s.region).filter((r) => r.length > 0))];
    return unique.sort((a, b) => a.localeCompare(b, 'ko'));
  }, [state]);

  const visible = useMemo<StoreWithDistance[]>(() => {
    if (state.status !== 'ready') return [];
    const origin = gps.status === 'ok' ? gps.origin : null;
    const rows = state.stores
      .filter((s) => rankFilter === 'all' || (rankFilter === 1 ? rank1CountOf(s) > 0 : rank2CountOf(s) > 0))
      .filter((s) => regionFilter === 'all' || s.region === regionFilter)
      .map((store) => ({
        store,
        distanceKm:
          origin && store.lat !== null && store.lng !== null
            ? haversineKm(origin, { lat: store.lat, lng: store.lng })
            : null,
      }));
    if (origin) rows.sort((a, b) => (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY));
    return rows;
  }, [state, gps, rankFilter, regionFilter]);

  const counts = useMemo(() => {
    if (state.status !== 'ready') return { total: 0, rank1: 0, rank2: 0 };
    return {
      total: state.stores.length,
      rank1: state.stores.filter((s) => rank1CountOf(s) > 0).length,
      rank2: state.stores.filter((s) => rank2CountOf(s) > 0).length,
    };
  }, [state]);

  /** 누적 모드의 회차 범위 (최근 10회면 1245~1254회) */
  const roundRange = useMemo(() => {
    if (state.status !== 'ready' || state.rounds.length === 0) return null;
    return { min: Math.min(...state.rounds), max: Math.max(...state.rounds), count: state.rounds.length };
  }, [state]);

  const mode = state.status === 'ready' ? state.mode : 'round';

  const sectionTitle =
    mode === 'recent'
      ? `최근 ${roundRange?.count ?? RECENT_COUNT}회 누적 명당`
      : `${singleRound}회 배출 판매점`;

  const sectionDescription = useMemo(() => {
    if (state.status !== 'ready') return '동행복권이 공개한 1·2등 배출 판매점 목록을 불러오는 중입니다.';
    if (state.mode === 'recent' && roundRange) {
      return `최근 ${roundRange.count}회(${roundRange.min}~${roundRange.max}회) 누적 · 총 ${counts.total}곳 (1등 배출 ${counts.rank1}곳)`;
    }
    if (state.mode === 'recent') return `최근 ${RECENT_COUNT}회 누적 · 아직 판매점 정보가 없습니다.`;
    return `1등 ${counts.rank1}곳 · 2등 ${counts.rank2}곳 · 합계 ${counts.total}곳`;
  }, [state, roundRange, counts]);

  // 지도 위 마커 (1등 금색 · 2등 파랑 · 내 위치 초록) — 기본 PNG 아이콘을 쓰지 않아 Next.js 에서 깨지지 않는다.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = layerRef.current;
    const userLayer = userLayerRef.current;
    if (!L || !map || !layer || !userLayer) return;

    layer.clearLayers();
    userLayer.clearLayers();

    const points: [number, number][] = [];
    for (const { store, distanceKm } of visible) {
      if (store.lat === null || store.lng === null) continue;
      const isFirst = rank1CountOf(store) > 0;
      const marker = L.circleMarker([store.lat, store.lng], {
        radius: isFirst ? 8 : 5,
        color: isFirst ? '#b45309' : '#1d4ed8',
        weight: isFirst ? 2 : 1.5,
        fillColor: isFirst ? '#f59e0b' : '#3b82f6',
        fillOpacity: 0.85,
      });
      const badges = winBadges(store, mode)
        .map((badge) => escapeHtml(badge.text))
        .join(' · ');
      const latestWon = mode === 'recent' && store.winningRounds && store.winningRounds.length > 0 ? store.winningRounds[0] : null;
      const parts = [
        `<strong>${escapeHtml(store.name)}</strong>`,
        `<span>${badges}${distanceKm !== null ? ` · ${escapeHtml(formatDistance(distanceKm))}` : ''}</span>`,
      ];
      if (latestWon !== null) parts.push(`<span>최근 ${latestWon}회 배출</span>`);
      parts.push(`<span>${escapeHtml(store.address || '주소 정보 없음')}</span>`);
      if (store.phone) parts.push(`<span>${escapeHtml(store.phone)}</span>`);
      const kakao = kakaoMapUrl(store);
      if (kakao) {
        parts.push(
          `<a href="${escapeHtml(kakao)}" target="_blank" rel="noopener noreferrer">카카오맵에서 열기</a>`,
        );
      }
      marker.bindPopup(parts.join('<br />'), { maxWidth: 240 });
      marker.addTo(layer);
      points.push([store.lat, store.lng]);
    }

    if (gps.status === 'ok' && gps.origin) {
      const { lat, lng } = gps.origin;
      const radius = accuracyCircleRadius(gps.accuracyMeters);
      if (radius !== null) {
        // 오차 범위를 옅게 깔아서 "이 근처 어디쯤"인지 눈으로 보이게 한다.
        L.circle([lat, lng], {
          radius,
          color: '#059669',
          weight: 1,
          opacity: 0.45,
          fillColor: '#10b981',
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(userLayer);
      }
      L.circleMarker([lat, lng], {
        radius: 9,
        color: '#065f46',
        weight: 3,
        fillColor: '#10b981',
        fillOpacity: 1,
      })
        .bindPopup(gps.source === 'manual' ? '지도에서 지정한 위치' : '내 위치')
        .addTo(userLayer);

      // 기준점이 바뀌었거나 사용자가 '내 위치로 이동'을 눌렀을 때만 중심을 다시 잡는다.
      // 필터만 바뀌는 경우에는 사용자가 보고 있던 지도 위치를 건드리지 않는다.
      const key = originKey(gps.origin);
      if (key !== null && key !== centeredOriginRef.current) {
        map.setView([lat, lng], FOCUS_ZOOM);
        centeredOriginRef.current = key;
      }
      return;
    }
    centeredOriginRef.current = null;
    if (points.length > 0) {
      map.fitBounds(L.latLngBounds(points).pad(0.2), { maxZoom: 13 });
    }
  }, [visible, gps, mapReady, mode]);

  const applyPosition = useCallback((position: GeolocationPosition, source: LocationSource) => {
    const raw = position.coords.accuracy;
    const accuracyMeters = Number.isFinite(raw) ? raw : null;
    setGps({
      status: 'ok',
      origin: { lat: position.coords.latitude, lng: position.coords.longitude },
      accuracyMeters,
      source,
      message: locationStatusText(source, accuracyMeters),
    });
  }, []);

  const gpsFailure = useCallback((code: number | null | undefined): GpsState => {
    if (code === GEO_PERMISSION_DENIED) {
      return {
        status: 'denied',
        origin: null,
        message: '위치 권한이 거부되었습니다. 브라우저의 사이트 설정에서 위치 접근을 허용하면 내 주변 판매점을 찾을 수 있습니다.',
      };
    }
    if (code === GEO_POSITION_UNAVAILABLE) {
      return {
        status: 'unavailable',
        origin: null,
        message: '현재 위치를 확인할 수 없습니다. 잠시 뒤 다시 시도하거나 지도에서 위치를 직접 찍어 보세요.',
      };
    }
    return {
      status: 'unavailable',
      origin: null,
      message: '위치 확인 시간이 초과되었습니다. 잠시 뒤 다시 시도하거나 지도에서 위치를 직접 찍어 보세요.',
    };
  }, []);

  /**
   * 정밀 GPS 를 먼저 시도하고, 실내처럼 신호를 못 잡으면 대략 위치로 한 번만 물러난다.
   * (예전에는 처음부터 대략 위치를 써서 동네가 아니라 도시 단위 즈음으로 잡히곤 했다.)
   */
  const findNearby = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGps({
        status: 'unsupported',
        origin: null,
        message: '이 브라우저에서는 위치 기능을 쓸 수 없습니다. 등수·지역 필터로 판매점을 찾아보세요.',
      });
      return;
    }
    const geo = navigator.geolocation;
    const request = (options: PositionOptions) =>
      new Promise<GeolocationPosition>((resolve, reject) => {
        geo.getCurrentPosition(resolve, reject, options);
      });
    gpsRequestRef.current += 1;
    const requestId = gpsRequestRef.current;
    const current = () => gpsRequestRef.current === requestId;

    setPinMode(false);
    setGps({ status: 'locating', origin: null, message: '정밀 GPS 로 현재 위치를 확인하는 중입니다…' });

    void (async () => {
      try {
        const position = await request({ enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
        if (current()) applyPosition(position, 'gps');
        return;
      } catch (error) {
        if (!current()) return;
        const code = (error as GeolocationPositionError | null)?.code;
        if (code === GEO_PERMISSION_DENIED) {
          setGps(gpsFailure(GEO_PERMISSION_DENIED));
          return;
        }
        if (code !== GEO_TIMEOUT && code !== GEO_POSITION_UNAVAILABLE) {
          setGps(gpsFailure(code));
          return;
        }
        // 고정밀 요청이 실패했을 때만, 딱 한 번 대략 위치로 다시 시도한다.
        setGps({
          status: 'locating',
          origin: null,
          message: '정밀 GPS 신호가 약해 대략 위치로 한 번 더 확인하는 중입니다…',
        });
        try {
          const position = await request({ enableHighAccuracy: false, timeout: 10_000, maximumAge: 0 });
          if (current()) applyPosition(position, 'approximate');
        } catch (fallbackError) {
          if (!current()) return;
          setGps(gpsFailure((fallbackError as GeolocationPositionError | null)?.code));
        }
      }
    })();
  }, [applyPosition, gpsFailure]);

  /** GPS·직접 지정 위치를 모두 지운다. */
  const clearGps = useCallback(() => {
    gpsRequestRef.current += 1; // 진행 중인 위치 요청 결과는 버린다.
    centeredOriginRef.current = null;
    setPinMode(false);
    setGps({ status: 'idle', origin: null, message: '' });
  }, []);

  /** 현재 기준점을 화면 가운데로 다시 잡는다. */
  const recenterOrigin = useCallback(() => {
    const map = mapRef.current;
    if (!map || gps.status !== 'ok') return;
    map.setView([gps.origin.lat, gps.origin.lng], FOCUS_ZOOM);
    centeredOriginRef.current = originKey(gps.origin);
  }, [gps]);

  return (
    <div className="space-y-4">
      <Card
        title="1·2등 명당 판매점 & 내 주변 지도"
        action={
          roundOptions.length > 0 ? (
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              회차
              <select
                value={round === 'recent' ? 'recent' : singleRound}
                onChange={(e) => setRound(e.target.value === 'recent' ? 'recent' : Number(e.target.value))}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-base"
              >
                <option value="recent">최근 {RECENT_COUNT}회 누적</option>
                {roundOptions.map((r) => (
                  <option key={r} value={r}>
                    {r}회
                  </option>
                ))}
              </select>
            </label>
          ) : null
        }
      >
        <div className="space-y-4">
          <SectionHeader title={sectionTitle} description={sectionDescription} />

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="등수 필터">
              {(
                [
                  { key: 'all' as RankFilter, label: '전체' },
                  { key: 1 as RankFilter, label: '1등' },
                  { key: 2 as RankFilter, label: '2등' },
                ] as const
              ).map((option) => (
                <button
                  key={String(option.key)}
                  type="button"
                  aria-pressed={rankFilter === option.key}
                  onClick={() => setRankFilter(option.key)}
                  className={`min-h-[40px] rounded-lg px-3 text-sm font-semibold transition ${
                    rankFilter === option.key ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              지역
              <select
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-base"
              >
                <option value="all">전체</option>
                {regions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={findNearby} disabled={gps.status === 'locating'}>
                {gps.status === 'locating' ? '위치 확인 중…' : '📍 내 주변 찾기 (GPS)'}
              </Button>
              <Button
                onClick={() => setPinMode((value) => !value)}
                aria-pressed={pinMode}
                aria-label="지도에서 위치를 직접 찍기"
                className={pinMode ? 'border-blue-500 text-blue-700 ring-2 ring-blue-200' : ''}
              >
                {pinMode ? '지도 누르기 취소' : '🎯 지도 직접 찍기'}
              </Button>
              {gps.status === 'ok' && (
                <>
                  <Button onClick={recenterOrigin}>
                    {gps.source === 'manual' ? '📍 지정 위치로 이동' : '📍 내 위치로 이동'}
                  </Button>
                  <Button onClick={clearGps}>위치 초기화</Button>
                </>
              )}
            </div>
          </div>

          {(pinMode || gps.message) && (
            <p
              role="status"
              className={`rounded-lg px-3 py-2 text-sm ${
                pinMode
                  ? 'bg-blue-50 text-blue-900'
                  : gps.status === 'ok'
                    ? gps.source === 'gps'
                      ? 'bg-emerald-50 text-emerald-800'
                      : gps.source === 'manual'
                        ? 'bg-sky-50 text-sky-900'
                        : 'bg-amber-50 text-amber-900'
                    : gps.status === 'locating'
                      ? 'bg-slate-50 text-slate-700'
                      : 'bg-amber-50 text-amber-900'
              }`}
            >
              {pinMode
                ? '지도에서 기준으로 삼을 지점을 눌러 주세요. 누른 지점에서 가까운 순서로 정렬합니다.'
                : gps.message}
            </p>
          )}

          <div className="relative z-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            <div ref={mapElRef} className="h-[320px] w-full sm:h-[420px]" aria-label="1·2등 배출 판매점 지도" />
          </div>
          <p className="text-xs text-slate-500">
            금색 큰 점 = 1등 배출, 파랑 작은 점 = 2등 배출, 초록 점 = 내 위치(옅은 초록 원 = 오차 범위). 회차를 &lsquo;최근{' '}
            {RECENT_COUNT}회 누적&rsquo;으로 두면 여러 회차에 나온 판매점이 한 곳으로 합산됩니다. GPS 가 흔들리거나 실내일 때는
            &lsquo;지도 직접 찍기&rsquo;를 켜고 지도를 눌러 기준 위치를 잡을 수 있습니다. 지도는 OpenStreetMap 을 씁니다.
          </p>

          {state.status === 'loading' && <p className="py-6 text-center text-sm text-slate-500">판매점 목록을 불러오는 중입니다…</p>}
          {state.status === 'error' && (
            <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3">
              <ErrorText>{state.message}</ErrorText>
              <Button onClick={() => setReloadToken((n) => n + 1)}>다시 시도</Button>
            </div>
          )}
        </div>
      </Card>

      {state.status === 'ready' && (
        <Card
          title={`판매점 ${visible.length}곳`}
          action={
            <span className="text-xs font-semibold text-slate-500">
              {gps.status === 'ok'
                ? gps.source === 'manual'
                  ? '지정 위치에서 가까운 순'
                  : '가까운 순'
                : mode === 'recent'
                  ? '1등 배출 많은 순'
                  : '1등 → 2등 순'}
            </span>
          }
        >
          {state.empty ? (
            <p className="text-sm text-slate-600">
              {mode === 'recent'
                ? `최근 ${RECENT_COUNT}회 1·2등 배출 판매점 정보가 아직 없습니다. 잠시 뒤 다시 시도하거나 회차를 골라 보세요.`
                : `${singleRound}회 1·2등 배출 판매점 정보가 아직 없습니다. 추첨 전이거나 아직 공개되지 않았습니다. 다른 회차를 골라 보세요.`}
            </p>
          ) : visible.length === 0 ? (
            <p className="text-sm text-slate-600">선택한 조건에 맞는 판매점이 없습니다. 등수나 지역 필터를 바꿔 보세요.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {visible.map(({ store, distanceKm }) => {
                const kakao = kakaoMapUrl(store);
                const latestWon = mode === 'recent' && store.winningRounds && store.winningRounds.length > 0 ? store.winningRounds[0] : null;
                return (
                  <li key={`${store.id}-${store.rank}`} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                          <span className="break-keep">{store.name}</span>
                          {store.isOnline && <Badge tone="blue">인터넷</Badge>}
                          {store.closed && <Badge tone="red">폐점</Badge>}
                        </p>
                        <p className="mt-1 break-keep text-xs text-slate-600">{store.address || '주소 정보 없음'}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{store.phone ?? '전화번호 없음'}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {winBadges(store, mode).map((badge) => (
                          <Badge key={badge.key} tone={badge.tone}>
                            {badge.text}
                          </Badge>
                        ))}
                        {latestWon !== null && (
                          <span className="text-[11px] font-semibold text-slate-500">최근 {latestWon}회</span>
                        )}
                        {distanceKm !== null && Number.isFinite(distanceKm) && (
                          <p className="text-xs font-bold text-emerald-700">{formatDistance(distanceKm)}</p>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {store.isOnline ? (
                        <a
                          href="https://www.dhlottery.co.kr"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 px-2 text-xs font-semibold text-slate-700 hover:border-blue-500 hover:text-blue-700"
                        >
                          동행복권 바로가기
                        </a>
                      ) : (
                        <>
                          {kakao && (
                            <a
                              href={kakao}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 px-2 text-xs font-semibold text-slate-700 hover:border-blue-500 hover:text-blue-700"
                            >
                              카카오맵
                            </a>
                          )}
                          <a
                            href={naverMapUrl(store)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 px-2 text-xs font-semibold text-slate-700 hover:border-blue-500 hover:text-blue-700"
                          >
                            네이버지도
                          </a>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            지난 회차의 1·2등 배출 기록을 모아 보여 줄 뿐 다음 회차를 예고하지는 않습니다. 로또는 매 회차 독립 추첨이라 어느
            판매점에서 사도 1게임의 1등 확률은 1/8,145,060 으로 같습니다. 명당 기록은 참고용으로만 봐 주세요.
          </p>
        </Card>
      )}
    </div>
  );
}
