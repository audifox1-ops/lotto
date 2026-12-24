import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Analytics } from '@vercel/analytics/next';
import { earlyFontScaleScript } from '@/lib/lotto/fontScale';
import {
  OG_IMAGE,
  SITE_BRAND,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_TITLE,
  siteOrigin,
} from '@/lib/seo/site';
// Pretendard Variable 을 유니코드 서브셋(92조각)으로 셀프 호스팅한다. 쓰는 글자가 든 조각만 내려받는다.
import './pretendard.css';
import './globals.css';

export const metadata: Metadata = {
  // 공유 카드·canonical 주소의 기준. 배포 도메인이 바뀌면 NEXT_PUBLIC_SITE_URL 로 덮어쓴다.
  metadataBase: new URL(siteOrigin()),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: SITE_KEYWORDS,
  // 홈·하위 페이지가 각자 자기 주소를 canonical 로 지정한다. 여기 값은 홈 기준이다.
  alternates: { canonical: '/' },
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: SITE_NAME,
  },
  // metadata.icons 를 지정하면 파일 규칙(app/icon.svg)이 가려지므로 SVG·PNG·ICO 를 직접 연결한다.
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32', type: 'image/x-icon' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/icons/icon-192.png',
  },
  // 카카오톡·슬랙·X 등에 링크를 붙였을 때 보이는 미리보기 카드 (1200×630 전용 이미지)
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    url: '/',
    siteName: SITE_BRAND,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f172a',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // 인라인 스크립트가 React 가 화면을 그리기 전에 html 에 클래스를 붙이므로, 서버 html 과 속성이 달라도 경고하지 않게 한다.
    <html lang="ko" suppressHydrationWarning>
      <head>
        {/* 저장된 큰 글씨 모드를 첫 페인트 전에 적용한다 (깜빡임 없이 바로 큰 글씨로 열린다). */}
        <script dangerouslySetInnerHTML={{ __html: earlyFontScaleScript() }} />
      </head>
      <body className="min-h-screen bg-slate-50 font-sans text-slate-800 antialiased">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
