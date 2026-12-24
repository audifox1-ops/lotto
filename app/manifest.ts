import type { MetadataRoute } from 'next';

/**
 * 홈 화면 설치(PWA) 매니페스트. Next.js 가 /manifest.webmanifest 로 제공한다.
 * 아이콘은 public/icons 의 PNG(설치 기준 크기)와 SVG 원본을 쓴다.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Lotto Quant Lab · 로또 데이터 분석 & 자율 추천',
    short_name: '로또분석랩',
    description: '역대 당첨 데이터 기반 통계 검증 및 편향 교정 엔진',
    start_url: '/',
    display: 'standalone',
    background_color: '#f8fafc',
    theme_color: '#0f172a',
    lang: 'ko',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // maskable: 안드로이드가 원형·둥근 사각형으로 잘라도 공(노란 원)이 안전 영역 안에 들어오도록 여백을 둔 아이콘
      { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-512.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}
