import Link from 'next/link';
import { FAQ } from '@/lib/manual/content';
import { faqPageJsonLd, organizationJsonLd, serializeJsonLd, webApplicationJsonLd } from '@/lib/seo/jsonld';
import { SITE_BRAND } from '@/lib/seo/site';

/**
 * 서버 컴포넌트: 검색엔진과 JS를 실행하지 않는 AI 크롤러가 읽을 수 있도록
 * 서비스 정의·핵심 기능 6개·FAQ 11개·면책을 정적 HTML 로 내려보낸다.
 * 앱 본체(AppShell) 아래 푸터 다음에 놓여 첫 화면 UX(추천·예산)를 침범하지 않는다.
 */

interface FeatureCard {
  /** 검색 키워드와 같은 기능 이름 (H3) */
  title: string;
  icon: string;
  body: string;
}

const FEATURES: FeatureCard[] = [
  {
    title: '로또 번호 추천',
    icon: '🎱',
    body: '예산과 스마트 프리셋(고정수·제외수)을 정하면 빈도·미출현·마르코프 전이 등 통계 모델로 6개 번호 세트를 만듭니다. 희소 점수와 무결성 코드도 함께 보여 줍니다.',
  },
  {
    title: 'QR 영수증 스캔',
    icon: '📷',
    body: '복권방 종이 영수증의 QR 코드를 카메라로 연속 스캔해 구매한 게임(최대 5게임)을 구매 내역에 바로 등록합니다. 같은 영수증은 한 번만 등록됩니다.',
  },
  {
    title: '온라인 티켓 OCR',
    icon: '🧾',
    body: 'QR이 없는 동행복권 온라인 구매 티켓은 화면 캡처의 글자를 OCR로 읽거나 복사한 텍스트를 붙여넣어 등록합니다. 영상과 사진은 서버로 전송되지 않고 브라우저 안에서만 처리됩니다.',
  },
  {
    title: '명당 지도',
    icon: '🗺️',
    body: '동행복권이 회차별로 공개한 1·2등 배출 판매점을 지도와 목록으로 보고, 회차·등수·지역으로 거르거나 내 주변(GPS) 순으로 정렬합니다. 지난 배출 기록은 당첨 확률과 무관합니다.',
  },
  {
    title: '월별 가계부',
    icon: '💰',
    body: '구매 금액과 당첨금, 순손익·회수율(ROI)을 월별로 정리합니다. 월 예산 한도(기본 100,000원)의 80%를 넘으면 경고해 여유 있는 범위에서 즐기도록 돕습니다.',
  },
  {
    title: '주간 복기',
    icon: '📊',
    body: '회차별 구매 결과를 자동 채점해 주간 결과 카드로 요약하고 카카오톡 공유·PNG 저장을 지원합니다. 복기 결과는 다음 추천의 자가학습 보정에 반영됩니다.',
  },
];

export function SeoIntro() {
  // 화면 FAQ 와 같은 데이터로 FAQPage 구조화 데이터를 만든다 (문항·답변이 어긋나지 않게).
  const jsonLd = [organizationJsonLd(), webApplicationJsonLd(), faqPageJsonLd(FAQ)];

  return (
    <section aria-labelledby="seo-intro-title" className="mx-auto max-w-6xl px-3 pb-28 pt-4 sm:px-6 md:pb-16">
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-card sm:p-6">
        <h2 id="seo-intro-title" className="text-lg font-extrabold tracking-tight text-navy-900 sm:text-xl">
          로또 6/45 통계 분석 &amp; 번호 추천 — {SITE_BRAND}
        </h2>
        <p className="mt-2 break-keep text-sm leading-relaxed text-slate-600">
          로또분석랩(Lotto Quant Lab)은 동행복권이 공개한 역대 로또 6/45 당첨 데이터를 통계적으로 분석해 조건에 맞는 번호 세트를
          추천하고, 구매한 영수증 등록부터 명당 지도·월별 가계부·주간 복기까지 한곳에서 정리하는 무료 참고 도구입니다. 회원가입
          없이 쓰고 기록은 이 브라우저에만 저장됩니다.
        </p>

        <h2 className="mt-6 text-base font-bold text-navy-900 sm:text-lg">핵심 기능</h2>
        <ul className="mt-3 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <li key={feature.title} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-navy-900 sm:text-base">
                <span aria-hidden="true" className="text-lg leading-none">
                  {feature.icon}
                </span>
                {feature.title}
              </h3>
              <p className="mt-1.5 break-keep text-xs leading-relaxed text-slate-600 sm:text-sm">{feature.body}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-card sm:p-6">
        <h2 className="text-base font-bold text-navy-900 sm:text-lg">자주 묻는 질문 (FAQ)</h2>
        <div className="mt-3 space-y-2">
          {FAQ.map((item, i) => (
            <details key={item.question} className="group rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-3 text-sm font-semibold text-navy-900">
                <h3 className="text-sm font-semibold leading-relaxed sm:text-base">
                  <span className="mr-1.5 text-blue-700">Q{i + 1}.</span>
                  {item.question}
                </h3>
                <span aria-hidden="true" className="mt-0.5 shrink-0 text-slate-400 transition group-open:rotate-180">
                  ▾
                </span>
              </summary>
              <p className="mt-2 break-keep text-xs leading-relaxed text-slate-600 sm:text-sm">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-card sm:p-6">
        <h2 className="text-base font-bold text-navy-900 sm:text-lg">면책 및 데이터 출처</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 break-keep text-xs leading-relaxed text-slate-700 sm:text-sm">
          <li>
            로또분석랩은 동행복권이나 관련 기관이 운영하는 공식 서비스가 아닌 <strong>비공식 독립 참고 도구</strong>이며, 복권
            구매·결제·수령을 대행하지 않습니다.
          </li>
          <li>
            로또 6/45는 매 회차 <strong>독립시행</strong>입니다. 과거 통계와 분석 결과는 당첨 확률을 높이지 않으며 특정 조합의
            당첨을 보장하지 않습니다.
          </li>
          <li>
            회차별 당첨번호·당첨금·배출 판매점 정보는 동행복권이 공개한 결과를 이용하며, 공식 발표와 차이가 있을 때는 동행복권의
            발표가 우선합니다.
          </li>
          <li>모든 결과는 오락·참고 목적으로만 사용해 주세요. 복권 구매는 만 19세 미만은 할 수 없습니다.</li>
        </ul>
        <p className="mt-3 text-xs font-semibold text-slate-600">
          <Link href="/privacy" className="underline underline-offset-2 hover:text-navy-700">
            개인정보처리방침
          </Link>
          <span aria-hidden="true" className="mx-1.5 text-slate-300">
            ·
          </span>
          <Link href="/terms" className="underline underline-offset-2 hover:text-navy-700">
            이용약관
          </Link>
        </p>
      </div>

      {/* 구조화 데이터: JSON-LD 3종 (Organization · WebApplication · FAQPage) */}
      {jsonLd.map((data, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
        />
      ))}
    </section>
  );
}
