'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayerGroup, Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { formatDistance, haversineKm, type Coordinates } from '@/lib/lotto/geo';
import type { WinningStore } from '@/lib/lotto/stores.mjs';
import { useData } from './DataProvider';
import { Badge, Button, Card, ErrorText, SectionHeader } from './ui';

type RankFilter = 'all' | 1 | 2;

type StoresState =
  | { status: 'loading' }
  | { status: 'ready'; stores: WinningStore[]; empty: boolean }
  | { status: 'error'; message: string };

type GpsState =
  | { status: 'idle'; origin: null; message: string }
  | { status: 'locating'; origin: null; message: string }
  | { status: 'ok'; origin: Coordinates; message: string }
  | { status: 'denied' | 'unavailable' | 'unsupported'; origin: null; message: string };

interface StoreWithDistance {
  store: WinningStore;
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

/**
 * 1·2등 배출 판매점 지도와 목록. 회차·등수·지역으로 걸러 보고, 현재 위치로 가까운 순서를 볼 수 있다.
 * 지도는 OpenStreetMap 타일을 쓰는 Leaflet 이며 API 키가 필요 없다.
 */
export function StoreMap() {
  const { draws, latestRound } = useData();
  const roundOptions = useMemo(
    () => draws.slice(-10).map((d) => d.round).sort((a, b) => b - a),
    [draws],
  );
  const [round, setRound] = useState<number>(latestRound);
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

  // 회차 목록을 받은 뒤에도 선택 회차가 비어 있으면 최신 회차로 맞춘다.
  const activeRound = roundOptions.includes(round) || roundOptions.length === 0 ? round : latestRound;

  // 회차별 판매점 목록 조회
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setState({ status: 'loading' });
    void (async () => {
      try {
        const res = await fetch(`/api/lotto/stores?round=${activeRound}`, { signal: controller.signal, cache: 'no-store' });
        const json = (await res.json().catch(() => null)) as
          | { ok: boolean; stores?: WinningStore[]; kind?: string; error?: string }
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
        setState({ status: 'ready', stores, empty: json.kind === 'empty' || stores.length === 0 });
      } catch (e) {
        if (!alive || (e instanceof DOMException && e.name === 'AbortError')) return;
        setState({ status: 'error', message: '판매점 정보를 불러오지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.' });
      }
    })();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [activeRound, reloadToken]);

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
      .filter((s) => rankFilter === 'all' || s.rank === rankFilter)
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
      rank1: state.stores.filter((s) => s.rank === 1).length,
      rank2: state.stores.filter((s) => s.rank === 2).length,
    };
  }, [state]);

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
      const isFirst = store.rank === 1;
      const marker = L.circleMarker([store.lat, store.lng], {
        radius: isFirst ? 8 : 5,
        color: isFirst ? '#b45309' : '#1d4ed8',
        weight: isFirst ? 2 : 1.5,
        fillColor: isFirst ? '#f59e0b' : '#3b82f6',
        fillOpacity: 0.85,
      });
      const parts = [
        `<strong>${escapeHtml(store.name)}</strong>`,
        `<span>${escapeHtml(rankLabel(store))}${distanceKm !== null ? ` · ${escapeHtml(formatDistance(distanceKm))}` : ''}</span>`,
        `<span>${escapeHtml(store.address || '주소 정보 없음')}</span>`,
      ];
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
      L.circleMarker([gps.origin.lat, gps.origin.lng], {
        radius: 9,
        color: '#065f46',
        weight: 3,
        fillColor: '#10b981',
        fillOpacity: 1,
      })
        .bindPopup('내 위치')
        .addTo(userLayer);
      map.setView([gps.origin.lat, gps.origin.lng], 11);
      return;
    }
    if (points.length > 0) {
      map.fitBounds(L.latLngBounds(points).pad(0.2), { maxZoom: 13 });
    }
  }, [visible, gps, mapReady]);

  const findNearby = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGps({
        status: 'unsupported',
        origin: null,
        message: '이 브라우저에서는 위치 기능을 쓸 수 없습니다. 등수·지역 필터로 판매점을 찾아보세요.',
      });
      return;
    }
    setGps({ status: 'locating', origin: null, message: '현재 위치를 확인하는 중입니다…' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({
          status: 'ok',
          origin: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          message: '현재 위치에서 가까운 순서로 정렬했습니다.',
        });
      },
      (err) => {
        const denied = err.code === err.PERMISSION_DENIED;
        setGps({
          status: denied ? 'denied' : 'unavailable',
          origin: null,
          message: denied
            ? '위치 권한이 거부되었습니다. 브라우저의 사이트 설정에서 위치 접근을 허용하면 내 주변 판매점을 찾을 수 있습니다.'
            : err.code === err.POSITION_UNAVAILABLE
              ? '현재 위치를 확인할 수 없습니다. 잠시 뒤 다시 시도해 주세요.'
              : '위치 확인 시간이 초과되었습니다. 잠시 뒤 다시 시도해 주세요.',
        });
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 60_000 },
    );
  }, []);

  const clearGps = useCallback(() => setGps({ status: 'idle', origin: null, message: '' }), []);

  return (
    <div className="space-y-4">
      <Card
        title="1·2등 명당 판매점 & 내 주변 지도"
        action={
          roundOptions.length > 1 ? (
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              회차
              <select
                value={activeRound}
                onChange={(e) => setRound(Number(e.target.value))}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-base"
              >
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
          <SectionHeader
            title={`${activeRound}회 배출 판매점`}
            description={
              state.status === 'ready'
                ? `1등 ${counts.rank1}곳 · 2등 ${counts.rank2}곳 · 합계 ${counts.total}곳`
                : '동행복권이 공개한 1·2등 배출 판매점 목록을 불러오는 중입니다.'
            }
          />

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

            <div className="flex items-center gap-2">
              <Button variant="primary" onClick={findNearby} disabled={gps.status === 'locating'}>
                {gps.status === 'locating' ? '위치 확인 중…' : '📍 내 주변 찾기 (GPS)'}
              </Button>
              {gps.status === 'ok' && <Button onClick={clearGps}>거리 정렬 끄기</Button>}
            </div>
          </div>

          {gps.message && (
            <p
              role="status"
              className={`rounded-lg px-3 py-2 text-sm ${
                gps.status === 'ok'
                  ? 'bg-emerald-50 text-emerald-800'
                  : gps.status === 'locating'
                    ? 'bg-slate-50 text-slate-700'
                    : 'bg-amber-50 text-amber-900'
              }`}
            >
              {gps.message}
            </p>
          )}

          <div className="relative z-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            <div ref={mapElRef} className="h-[320px] w-full sm:h-[420px]" aria-label="1·2등 배출 판매점 지도" />
          </div>
          <p className="text-xs text-slate-500">
            금색 큰 점 = 1등 배출, 파랑 작은 점 = 2등 배출, 초록 점 = 내 위치. 지도를 움직인 뒤에는 목록의 거리도 같은 기준으로
            정렬됩니다. 지도는 OpenStreetMap 을 씁니다.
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
              {gps.status === 'ok' ? '가까운 순' : '1등 → 2등 순'}
            </span>
          }
        >
          {state.empty ? (
            <p className="text-sm text-slate-600">
              {activeRound}회 1·2등 배출 판매점 정보가 아직 없습니다. 추첨 전이거나 아직 공개되지 않았습니다. 다른 회차를
              골라 보세요.
            </p>
          ) : visible.length === 0 ? (
            <p className="text-sm text-slate-600">선택한 조건에 맞는 판매점이 없습니다. 등수나 지역 필터를 바꿔 보세요.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {visible.map(({ store, distanceKm }) => {
                const kakao = kakaoMapUrl(store);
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
                      <div className="shrink-0 text-right">
                        <Badge tone={store.rank === 1 ? 'amber' : 'blue'}>{rankLabel(store)}</Badge>
                        {distanceKm !== null && Number.isFinite(distanceKm) && (
                          <p className="mt-1 text-xs font-bold text-emerald-700">{formatDistance(distanceKm)}</p>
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
            지난 회차의 1·2등 배출 판매점은 그 회차에 1·2등이 나온 곳을 알려 줄 뿐입니다. 로또는 매 회차 독립 추첨이라
            어느 판매점에서 사도 1게임의 1등 확률은 1/8,145,060 으로 같습니다. 명당 기록은 참고용으로만 봐 주세요.
          </p>
        </Card>
      )}
    </div>
  );
}
