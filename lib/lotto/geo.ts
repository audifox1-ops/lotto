/**
 * 좌표 거리 계산 (하버사인). 판매점 정렬과 화면 표시에 쓴다.
 * 지구를 완전한 구로 보고 계산하므로 수 km 거리에서 오차는 수 m 수준이다.
 */

export interface Coordinates {
  lat: number;
  lng: number;
}

/** 지구 평균 반지름 (km) */
export const EARTH_RADIUS_KM = 6371.0088;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** 두 좌표 사이의 대권 거리 (km). 같은 점이면 0, 잘못된 값이면 NaN */
export function haversineKm(from: Coordinates, to: Coordinates): number {
  const lat1 = Number(from.lat);
  const lng1 = Number(from.lng);
  const lat2 = Number(to.lat);
  const lng2 = Number(to.lng);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return NaN;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/** 사람이 읽는 거리. 1km 미만은 m 단위(10m 단위 반올림), 그 이상은 소수 첫째 자리 km */
export function formatDistance(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) return `${Math.round((km * 1000) / 10) * 10}m`;
  if (km < 100) return `${km.toFixed(1)}km`;
  return `${Math.round(km)}km`;
}
