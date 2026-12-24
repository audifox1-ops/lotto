import { describe, expect, it } from 'vitest';
import robots from '../app/robots';
import sitemap from '../app/sitemap';
import { FAQ } from '../lib/manual/content';
import { faqPageJsonLd, organizationJsonLd, serializeJsonLd, webApplicationJsonLd } from '../lib/seo/jsonld';
import { FEATURE_LIST, siteOrigin } from '../lib/seo/site';

describe('robots.txt', () => {
  it('전체 크롤러와 AI 크롤러 7종을 명시 허용하고 sitemap 을 지정한다', () => {
    const r = robots();
    const rules = Array.isArray(r.rules) ? r.rules : [r.rules];
    const agents = rules.flatMap((rule) => (Array.isArray(rule.userAgent) ? rule.userAgent : [rule.userAgent]));
    for (const bot of ['*', 'GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended']) {
      expect(agents).toContain(bot);
    }
    for (const rule of rules) expect(rule.allow).toBe('/');
    expect(r.sitemap).toBe(`${siteOrigin()}/sitemap.xml`);
  });
});

describe('sitemap.xml', () => {
  it('홈·개인정보처리방침·이용약관 3개 절대 URL 을 담는다', () => {
    const urls = sitemap().map((entry) => entry.url);
    expect(urls).toEqual([`${siteOrigin()}/`, `${siteOrigin()}/privacy`, `${siteOrigin()}/terms`]);
  });
});

describe('JSON-LD 구조화 데이터', () => {
  it('Organization·WebApplication 이 같은 @id 로 연결되고 기능 6개를 나열한다', () => {
    const org = organizationJsonLd();
    const app = webApplicationJsonLd();
    expect(org['@type']).toBe('Organization');
    expect(app['@type']).toBe('WebApplication');
    expect(app.publisher['@id']).toBe(org['@id']);
    expect(app.featureList).toEqual(FEATURE_LIST);
    expect(app.featureList).toHaveLength(6);
    expect(app.inLanguage).toBe('ko');
  });

  it('FAQPage 가 매뉴얼 FAQ 11문항과 같은 질문·답변을 쓴다', () => {
    const faq = faqPageJsonLd(FAQ);
    expect(FAQ).toHaveLength(11);
    expect(faq.mainEntity).toHaveLength(11);
    expect(faq.mainEntity[0].name).toBe(FAQ[0].question);
    expect(faq.mainEntity[10].acceptedAnswer.text).toBe(FAQ[10].answer);
  });

  it('직렬화는 </script> 를 태그로 닫지 못하게 이스케이프한다', () => {
    const out = serializeJsonLd({ text: '</script><script>alert(1)</script> & \u2028' });
    expect(out).not.toContain('</script>');
    expect(out).toContain('\\u003c/script\\u003e');
    expect(out).toContain('\\u0026');
  });
});
