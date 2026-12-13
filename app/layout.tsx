import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Analytics } from '@vercel/analytics/next';
import './globals.css';

/** 서비스 이름 (헤더·매니페스트와 같은 표기) */
const SITE_NAME = 'Lotto Quant Lab';
/** 배포 도메인 기본값. 미리보기·다른 도메인은 NEXT_PUBLIC_SITE_URL 로 바꾼다. */
const FALLBACK_SITE_URL = 'https://lotto-sigma-flame.vercel.app';

/** metadataBase 는 URL 객체를 받는다. 환경 변수가 잘못 들어와도 빌드가 멈추지 않게 기본값으로 돌아간다. */
function siteUrl(): URL {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL || FALLBACK_SITE_URL);
  } catch {
    return new URL(FALLBACK_SITE_URL);
  }
}

export const metadata: Metadata = {
  // 공유 카드·canonical 주소의 기준. 배포 도메인이 바뀌면 NEXT_PUBLIC_SITE_URL 로 덮어쓴다.
  metadataBase: siteUrl(),
  title: '로또 6/45 통계 분석 & 번호 추천',
  description: '역대 당첨 데이터를 분석하고, 조건을 맞춘 번호 세트를 만들어 저장·공유하는 로또 6/45 도구',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: '로또분석랩',
  },
  icons: {
    apple: '/icons/icon-192.png',
  },
  // 카카오톡·슬랙·X 등에 링크를 붙였을 때 보이는 미리보기 카드
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    url: '/',
    siteName: SITE_NAME,
    title: '로또 6/45 통계 분석 & 번호 추천',
    description: '역대 당첨 데이터를 분석하고, 조건을 맞춘 번호 세트를 만들어 저장·공유하는 로또 6/45 도구',
    images: [
      {
        url: '/icons/icon-512.png',
        width: 512,
        height: 512,
        alt: 'Lotto Quant Lab 앱 아이콘',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: '로또 6/45 통계 분석 & 번호 추천',
    description: '역대 당첨 데이터를 분석하고, 조건을 맞춘 번호 세트를 만들어 저장·공유하는 로또 6/45 도구',
    images: ['/icons/icon-512.png'],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f172a',
};

/** 한글 가독성이 높은 Pretendard 웹폰트 (CDN). 불러오지 못하면 시스템 산세리프로 대체된다. */
const PRETENDARD_CSS = 'https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/static/pretendard.min.css';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <head>
        <link rel="stylesheet" href={PRETENDARD_CSS} />
      </head>
      <body className="min-h-screen bg-slate-50 font-sans text-slate-800 antialiased">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
