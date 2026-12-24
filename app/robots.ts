import type { MetadataRoute } from 'next';
import { absoluteUrl, siteOrigin } from '@/lib/seo/site';

/** GEO 대상 AI 검색·학습 크롤러 — 검색·인용에 쓰는 봇은 명시적으로 허용한다. */
const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ClaudeBot',
  'Claude-SearchBot',
  'PerplexityBot',
  'Google-Extended',
  'Applebot-Extended',
];

/**
 * /robots.txt — 전체 공개 도구이므로 모든 크롤러에 열어 두고, AI 크롤러를 이름으로 허용한다.
 * Next.js 가 빌드 시 정적 /robots.txt 로 내보낸다.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/' },
      { userAgent: AI_CRAWLERS, allow: '/' },
    ],
    sitemap: absoluteUrl('/sitemap.xml'),
    host: siteOrigin(),
  };
}
