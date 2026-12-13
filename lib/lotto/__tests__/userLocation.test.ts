import { describe, expect, it } from 'vitest';
import {
  ACCURACY_CIRCLE_MAX_M,
  accuracyCircleRadius,
  formatAccuracyMeters,
  isPreciseLocation,
  locationStatusText,
  originKey,
} from '../userLocation';

describe('formatAccuracyMeters', () => {
  it('1km 미만은 m 로 반올림해 표기한다', () => {
    expect(formatAccuracyMeters(18.4)).toBe('±18m');
    expect(formatAccuracyMeters(350)).toBe('±350m');
    expect(formatAccuracyMeters(999.6)).toBe('±1.0km');
  });

  it('1km 이상은 km 로 표기한다', () => {
    expect(formatAccuracyMeters(1000)).toBe('±1.0km');
    expect(formatAccuracyMeters(1500)).toBe('±1.5km');
    expect(formatAccuracyMeters(12_400)).toBe('±12km');
  });

  it('값이 없거나 0 이하이면 null', () => {
    expect(formatAccuracyMeters(null)).toBeNull();
    expect(formatAccuracyMeters(0)).toBeNull();
    expect(formatAccuracyMeters(-5)).toBeNull();
    expect(formatAccuracyMeters(Number.NaN)).toBeNull();
  });
});

describe('accuracyCircleRadius', () => {
  it('0 보다 크고 상한 이하일 때만 원을 그린다', () => {
    expect(accuracyCircleRadius(18)).toBe(18);
    expect(accuracyCircleRadius(ACCURACY_CIRCLE_MAX_M)).toBe(ACCURACY_CIRCLE_MAX_M);
  });

  it('너무 넓거나 없는 값은 그리지 않는다', () => {
    expect(accuracyCircleRadius(ACCURACY_CIRCLE_MAX_M + 1)).toBeNull();
    expect(accuracyCircleRadius(0)).toBeNull();
    expect(accuracyCircleRadius(null)).toBeNull();
    expect(accuracyCircleRadius(Number.NaN)).toBeNull();
  });
});

describe('isPreciseLocation', () => {
  it('정밀 GPS 이고 오차가 작을 때만 정밀', () => {
    expect(isPreciseLocation('gps', 12)).toBe(true);
    expect(isPreciseLocation('gps', 500)).toBe(true);
    expect(isPreciseLocation('gps', 1200)).toBe(false);
  });

  it('대략 위치와 직접 지정은 정밀이 아니다', () => {
    expect(isPreciseLocation('approximate', 30)).toBe(false);
    expect(isPreciseLocation('manual', null)).toBe(false);
  });
});

describe('locationStatusText', () => {
  it('정밀 위치는 정밀·오차 문구를 붙인다', () => {
    const text = locationStatusText('gps', 18.2);
    expect(text).toContain('정밀 위치 기준');
    expect(text).toContain('오차 약 ±18m');
    expect(text).not.toContain('대략');
  });

  it('대략 위치는 대략·오차 문구와 안내를 붙인다', () => {
    const text = locationStatusText('approximate', 350);
    expect(text).toContain('대략 위치 기준');
    expect(text).toContain('오차 약 ±350m');
    expect(text).toContain('실내·지하');
  });

  it('직접 지정한 위치는 지정 문구만 쓴다', () => {
    expect(locationStatusText('manual', null)).toBe('지도에서 직접 지정한 위치 기준으로 정렬했습니다.');
  });

  it('오차 값을 모르면 오차 문구를 빼고 알린다', () => {
    const text = locationStatusText('gps', null);
    expect(text).toContain('정밀 위치 기준');
    expect(text).not.toContain('오차 약');
  });
});

describe('originKey', () => {
  it('같은 지점은 같은 키, 1m 넘게 다르면 다른 키', () => {
    expect(originKey({ lat: 35.2177, lng: 129.079 })).toBe(originKey({ lat: 35.2177001, lng: 129.079 }));
    expect(originKey({ lat: 35.2177, lng: 129.079 })).not.toBe(originKey({ lat: 35.2182, lng: 129.079 }));
  });

  it('없거나 잘못된 좌표는 null', () => {
    expect(originKey(null)).toBeNull();
    expect(originKey({ lat: Number.NaN, lng: 129 })).toBeNull();
  });
});
