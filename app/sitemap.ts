import type { MetadataRoute } from 'next';
import { absoluteUrl } from '@/lib/seo/site';

/**
 * /sitemap.xml — 색인 대상 공개 페이지 3개(홈·개인정보처리방침·이용약관)를 절대 URL 로 지정한다.
 * 주소 기준은 NEXT_PUBLIC_SITE_URL(없으면 기본 배포 도메인)이다.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    { url: absoluteUrl('/'), lastModified, changeFrequency: 'weekly', priority: 1 },
    { url: absoluteUrl('/privacy'), lastModified, changeFrequency: 'yearly', priority: 0.3 },
    { url: absoluteUrl('/terms'), lastModified, changeFrequency: 'yearly', priority: 0.3 },
  ];
}
