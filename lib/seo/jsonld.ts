import type { FaqItem } from '@/lib/manual/content';
import {
  absoluteUrl,
  FEATURE_LIST,
  GITHUB_URL,
  OG_IMAGE,
  SITE_BRAND,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_NAME_EN,
  siteOrigin,
} from './site';

const SCHEMA_CONTEXT = 'https://schema.org';

/**
 * Organization: 서비스 운영 주체와 저장소를 하나의 엔티티로 묶는다.
 * 브랜드 국문·영문 이름이 같은 @id 를 가리키도록 WebApplication 과 연결한다.
 */
export function organizationJsonLd() {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'Organization',
    '@id': `${siteOrigin()}/#organization`,
    name: SITE_BRAND,
    alternateName: SITE_NAME_EN,
    url: absoluteUrl('/'),
    logo: absoluteUrl('/icons/icon-512.png'),
    sameAs: [GITHUB_URL],
  };
}

/** WebApplication: 무료 웹앱·기능 목록·한국어 서비스임을 알린다. */
export function webApplicationJsonLd() {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'WebApplication',
    '@id': `${siteOrigin()}/#webapp`,
    name: SITE_NAME,
    alternateName: SITE_NAME_EN,
    url: absoluteUrl('/'),
    description: SITE_DESCRIPTION,
    applicationCategory: 'UtilitiesApplication',
    applicationSubCategory: '로또 6/45 통계 분석',
    operatingSystem: 'Web, iOS, Android',
    browserRequirements: 'JavaScript 필요',
    inLanguage: 'ko',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' },
    image: absoluteUrl(OG_IMAGE.url),
    featureList: FEATURE_LIST,
    publisher: { '@id': `${siteOrigin()}/#organization` },
  };
}

/** FAQPage: 화면에 정적으로 보여 주는 FAQ 11문항과 같은 내용을 구조화한다. */
export function faqPageJsonLd(faq: FaqItem[]) {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'FAQPage',
    mainEntity: faq.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };
}

/**
 * JSON-LD 를 <script> 안에 안전하게 넣을 문자열로 바꾼다.
 * 데이터에 "</script>" 같은 문자가 들어와도 태그가 닫히지 않도록 < > & 와 줄 구분 문자를 이스케이프한다.
 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
