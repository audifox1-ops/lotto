import type { Metadata } from 'next';
import { LegalList, LegalPage, LegalSection } from '@/components/LegalPage';
import { OG_IMAGE, SITE_BRAND } from '@/lib/seo/site';

const EFFECTIVE_DATE = '2026년 12월 13일';
const TERMS_TITLE = '이용약관 · 로또 6/45 통계 분석';
const TERMS_DESCRIPTION = '로또분석랩(Lotto Quant Lab)의 이용 조건과 서비스의 성격, 책임의 범위를 안내합니다.';

export const metadata: Metadata = {
  title: TERMS_TITLE,
  description: TERMS_DESCRIPTION,
  alternates: { canonical: '/terms' },
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    url: '/terms',
    siteName: SITE_BRAND,
    title: TERMS_TITLE,
    description: TERMS_DESCRIPTION,
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: TERMS_TITLE,
    description: TERMS_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="이용약관"
      subtitle="Lotto Quant Lab(이하 “앱”)을 쓰기 전에 서비스의 성격과 책임의 범위를 확인해 주세요."
      effectiveDate={EFFECTIVE_DATE}
      related={{ href: '/privacy', label: '개인정보처리방침' }}
    >
      <LegalSection title="제1조 (목적)">
        <p>
          이 약관은 앱의 이용 조건과 절차, 이용자와 운영자의 권리·의무를 정하는 것을 목적으로 합니다. 앱을 사용하면 이 약관에 동의한
          것으로 봅니다.
        </p>
      </LegalSection>

      <LegalSection title="제2조 (서비스의 성격)">
        <p>
          앱은 역대 당첨 데이터를 통계적으로 분석하고, 번호 조합과 구매 기록을 정리·보관하는 <strong>참고 도구</strong>입니다.
          다음 사항을 분명히 알려 드립니다.
        </p>
        <LegalList
          items={[
            <>
              앱은 복권의 <strong>구매·결제·수령을 대행하지 않습니다.</strong> 이용자가 고른 번호로 실제 구매하는 일은 이용자가
              판매점이나 공식 판매처에서 직접 합니다.
            </>,
            <>
              추천·분석 결과는 통계적 참고 자료이며 <strong>당첨을 보장하지 않습니다.</strong> 로또 6/45는 매 회차 독립적으로
              추첨되므로 과거의 출현 패턴이 다음 회차의 당첨 확률을 높이지 않습니다.
            </>,
            <>
              앱이 보여 주는 당첨금, 수익률, 회수율 같은 수치는 공개된 결과를 바탕으로 계산한 참고 값이며, 실제 지급액이나 세금 처리와
              다를 수 있습니다.
            </>,
            <>
              앱은 오락과 기록 관리 목적으로 제공되며, 금전적 이익을 얻기 위한 투자·재무 자문이 아닙니다.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection title="제3조 (동행복권과의 관계)">
        <p>
          앱은 동행복권이나 관련 기관이 운영하는 <strong>공식 서비스가 아닌 독립 도구</strong>입니다. 회차 정보는 동행복권이 공개한
          당첨 결과를 이용하며, 공식 발표와 차이가 있을 때는 동행복권의 발표가 우선합니다. 동행복권 등 관련 명칭과 상표는 각 권리자에게
          있으며, 앱은 어떤 후원이나 제휴 관계도 주장하지 않습니다.
        </p>
      </LegalSection>

      <LegalSection title="제4조 (데이터 보관과 백업)">
        <LegalList
          items={[
            <>
              이용자가 입력한 기록은 회원가입 없이 <strong>이 기기의 브라우저</strong>에 저장됩니다. 운영자는 그 내용을 보관하지
              않습니다.
            </>,
            <>
              브라우저 데이터를 지우거나, 기기를 바꾸거나, 앱을 삭제하면 기록이 초기화될 수 있습니다. 중요한 기록은{' '}
              <strong>데이터 관리 탭의 전체 백업</strong> 기능으로 내려받아 두시길 권합니다.
            </>,
            <>
              백업 파일의 보관과 복원은 이용자의 책임입니다. 백업 파일에는 구매 내역이 담길 수 있으므로 공유하거나 공개된 곳에 두지
              마세요.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection title="제5조 (이용자의 책임)">
        <LegalList
          items={[
            <>
              구매 여부와 구매 금액은 이용자가 정합니다. 앱은 여유 있는 범위에서 구매하도록 돕는 가계부·월 예산 가드 기능을 제공하지만,
              이는 참고용이며 구매를 제한하거나 손실을 막아 주지 않습니다.
            </>,
            <>
              복권 구매는 관련 법령에 따라 <strong>만 19세 미만은 할 수 없습니다.</strong> 앱은 구매를 대행하지 않으며, 연령 요건을
              갖춘 이용자가 참고용으로 사용하는 것을 전제로 합니다.
            </>,
            <>
              이용자는 앱의 결과를 맹신하지 않고 자신의 판단과 책임 아래 사용해야 합니다.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection title="제6조 (서비스의 변경과 중단)">
        <p>
          앱은 무료로 제공되는 베타 버전이며, 기능이 추가·변경되거나 일부 기능이 중단될 수 있습니다. 서버 점검, 배포 환경의 변경,
          천재지변처럼 운영자가 통제하기 어려운 사유로 잠시 쓸 수 없을 수 있습니다. 중요한 변경은 앱 화면이나 이 페이지에 알립니다.
        </p>
      </LegalSection>

      <LegalSection title="제7조 (지적재산권)">
        <p>
          앱의 코드, 화면 구성, 문서, 이미지에 대한 권리는 운영자 또는 정당한 권리자에게 있습니다. 이용자는 앱을 개인적으로 사용할 수
          있으며, 운영자의 허락 없이 복제·배포·판매하거나 앱의 이름으로 다른 서비스를 제공할 수 없습니다.
        </p>
      </LegalSection>

      <LegalSection title="제8조 (보증의 부인과 책임의 한계)">
        <p>
          앱은 있는 그대로 제공되며, 계산 결과의 정확성·완전성·특정 목적 적합성을 보증하지 않습니다. 운영자는 법이 허용하는 범위에서
          앱의 이용이나 이용 불가로 생긴 손해, 기록의 손실, 복권 구매로 생긴 손실에 대해 책임지지 않습니다. 다만 운영자의 고의나
          중대한 과실이 있는 경우는 그러하지 않습니다.
        </p>
      </LegalSection>

      <LegalSection title="제9조 (약관의 변경)">
        <p>
          운영자는 필요하면 약관을 바꿀 수 있습니다. 바뀐 약관은 시행일과 함께 이 페이지에 올리며, 시행일 이후 앱을 계속 사용하면
          변경된 약관에 동의한 것으로 봅니다.
        </p>
      </LegalSection>

      <LegalSection title="제10조 (준거법과 분쟁)">
        <p>
          이 약관은 대한민국 법에 따릅니다. 앱 이용과 관련해 분쟁이 생기면 서로 성실히 협의하고, 협의가 어려우면 민사소송법이 정한
          관할 법원에 제기합니다.
        </p>
      </LegalSection>

      <LegalSection title="부칙">
        <p>이 약관은 {EFFECTIVE_DATE}부터 시행합니다.</p>
      </LegalSection>
    </LegalPage>
  );
}
