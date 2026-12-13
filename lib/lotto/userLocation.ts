/**
 * 지도에서 쓰는 '내 위치' 기준점에 대한 순수 헬퍼.
 *
 * 브라우저 Geolocation 은 정밀 GPS(enableHighAccuracy: true)와
 * Wi-Fi·기지국 기반 대략 위치(enableHighAccuracy: false)를 모두 돌려주고,
 * 어느 쪽이든 coords.accuracy(오차 반경 m)를 함께 준다.
 * 화면에는 어느 쪽으로 잡았는지와 오차를 같이 보여 줘야 사용자가
 * "가까운 순서"를 얼마나 믿을지 판단할 수 있다.
 */

import type { Coordinates } from './geo';

/** 위치를 어떻게 얻었는지 */
export type LocationSource = 'gps' | 'approximate' | 'manual';

/** 지도에 오차 원을 그릴 최대 반경(m). 이보다 큰 값은 원이 화면을 덮어 오히려 방해가 된다. */
export const ACCURACY_CIRCLE_MAX_M = 5000;

/** 정밀 GPS 로 받았더라도 오차가 이보다 크면(실내 등) 사실상 대략 위치로 본다. */
export const PRECISE_ACCURACY_MAX_M = 500;

/** 사람이 읽는 오차 표기. 값이 없거나 0 이하이면 null */
export function formatAccuracyMeters(accuracyMeters: number | null): string | null {
  if (accuracyMeters === null || !Number.isFinite(accuracyMeters) || accuracyMeters <= 0) return null;
  const meters = Math.round(accuracyMeters);
  if (meters < 1000) return `±${meters}m`;
  if (meters < 10_000) return `±${(meters / 1000).toFixed(1)}km`;
  return `±${Math.round(meters / 1000)}km`;
}

/** 지도에 그릴 오차 원 반경(m). 그리지 않을 때는 null */
export function accuracyCircleRadius(accuracyMeters: number | null): number | null {
  if (accuracyMeters === null || !Number.isFinite(accuracyMeters) || accuracyMeters <= 0) return null;
  if (accuracyMeters > ACCURACY_CIRCLE_MAX_M) return null;
  return accuracyMeters;
}

/** 정밀한 위치인지(정밀 GPS 로 받았고 오차도 작은지) */
export function isPreciseLocation(source: LocationSource, accuracyMeters: number | null): boolean {
  if (source !== 'gps') return false;
  if (accuracyMeters === null || !Number.isFinite(accuracyMeters)) return true;
  return accuracyMeters <= PRECISE_ACCURACY_MAX_M;
}

/** GPS 상태 메시지. 어느 쪽으로 잡았는지와 오차 범위를 함께 알려 준다. */
export function locationStatusText(source: LocationSource, accuracyMeters: number | null): string {
  if (source === 'manual') return '지도에서 직접 지정한 위치 기준으로 정렬했습니다.';
  const accuracy = formatAccuracyMeters(accuracyMeters);
  const head = isPreciseLocation(source, accuracyMeters) ? '정밀 위치 기준' : '대략 위치 기준';
  const tail = accuracy ? `${head} · 오차 약 ${accuracy} · 가까운 순서로 정렬했습니다.` : `${head} · 가까운 순서로 정렬했습니다.`;
  return isPreciseLocation(source, accuracyMeters)
    ? tail
    : `${tail} 실내·지하에서는 오차가 클 수 있습니다.`;
}

/** 같은 기준점인지 비교하는 키. 좌표를 소수점 5자리(약 1m)까지 본다. */
export function originKey(origin: Coordinates | null): string | null {
  if (!origin) return null;
  const { lat, lng } = origin;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `${lat.toFixed(5)},${lng.toFixed(5)}`;
}
