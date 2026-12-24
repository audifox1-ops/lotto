/**
 * SEO·GEO 공통 사이트 상수.
 * 서버 컴포넌트(layout, robots, sitemap, JSON-LD)가 모두 같은 브랜드명과 주소를 쓰도록 한 곳에 모은다.
 */

/** 국문 서비스 이름 (manifest short_name·appleWebApp.title 과 같다) */
export const SITE_NAME = '로또분석랩';
/** 영문 이름 (화면 헤더·공유 문구에서 쓰는 표기) */
export const SITE_NAME_EN = 'Lotto Quant Lab';
/** 두 이름을 함께 쓰는 공식 브랜드 표기 (og:site_name, Organization) */
export const SITE_BRAND = `${SITE_NAME} (${SITE_NAME_EN})`;

/** 검색 결과·공유 카드의 기본 제목 */
export const SITE_TITLE = '로또 6/45 통계 분석 & 번호 추천';
/** 홈 메타 설명 (핵심 기능 키워드 포함) */
export const SITE_DESCRIPTION =
  '역대 당첨 데이터를 분석해 조건에 맞는 로또 6/45 번호 세트를 추천하고, QR 영수증 스캔·온라인 티켓 OCR·명당 지도·월별 가계부·주간 복기까지 한곳에서 정리하는 무료 참고 도구';

/** 홈 메타 keywords */
export const SITE_KEYWORDS = [
  '로또 번호 추천',
  '로또 6/45',
  '로또 통계 분석',
  'QR 영수증 스캔',
  '온라인 티켓 OCR',
  '명당 지도',
  '월별 가계부',
  '주간 복기',
  '로또분석랩',
  'Lotto Quant Lab',
];

/** 핵심 기능 6개 (기능 카드·JSON-LD featureList·llms.txt 와 같은 순서) */
export const FEATURE_LIST = [
  '로또 번호 추천',
  'QR 영수증 스캔',
  '온라인 티켓 OCR',
  '명당 지도',
  '월별 가계부',
  '주간 복기',
];

/** 배포 도메인 기본값. 미리보기·다른 도메인은 NEXT_PUBLIC_SITE_URL 로 바꾼다. */
export const FALLBACK_SITE_URL = 'https://lotto-sigma-flame.vercel.app';

/** 운영 소스 저장소 (Organization.sameAs·피드백 링크) */
export const GITHUB_URL = 'https://github.com/audifox1-ops/lotto';

/** canonical·sitemap·robots 주소의 기준이 되는 origin */
export function siteOrigin(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL || FALLBACK_SITE_URL).origin;
  } catch {
    return new URL(FALLBACK_SITE_URL).origin;
  }
}

/** 경로를 절대 URL 로 만든다 (canonical·JSON-LD·sitemap 공용) */
export function absoluteUrl(path = '/'): string {
  return new URL(path, siteOrigin()).toString();
}

/** 공유 이미지 (public/og.png, 1200×630) */
export const OG_IMAGE = {
  url: '/og.png',
  width: 1200,
  height: 630,
  alt: `${SITE_BRAND} — 로또 6/45 통계 분석 & 번호 추천`,
};
