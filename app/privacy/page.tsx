import type { Metadata } from 'next';
import { LegalList, LegalPage, LegalSection } from '@/components/LegalPage';
import { OG_IMAGE, SITE_BRAND } from '@/lib/seo/site';

const EFFECTIVE_DATE = '2026년 12월 13일';
const PRIVACY_TITLE = '개인정보처리방침 · 로또 6/45 통계 분석';
const PRIVACY_DESCRIPTION = '로또분석랩(Lotto Quant Lab)이 어떤 정보를 다루고 무엇을 수집하지 않는지 안내합니다.';

export const metadata: Metadata = {
  title: PRIVACY_TITLE,
  description: PRIVACY_DESCRIPTION,
  alternates: { canonical: '/privacy' },
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    url: '/privacy',
    siteName: SITE_BRAND,
    title: PRIVACY_TITLE,
    description: PRIVACY_DESCRIPTION,
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: PRIVACY_TITLE,
    description: PRIVACY_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

const ISSUES_URL = 'https://github.com/audifox1-ops/lotto/issues';

export default function PrivacyPage() {
  return (
    <LegalPage
      title="개인정보처리방침"
      subtitle="Lotto Quant Lab(이하 “앱”)이 이용자의 정보를 어떻게 다루는지 알려 드립니다."
      effectiveDate={EFFECTIVE_DATE}
      related={{ href: '/terms', label: '이용약관' }}
    >
      <p>
        앱은 회원가입 없이 쓰는 도구입니다. 이름·전화번호·이메일처럼 이용자를 알아볼 수 있는 정보를 입력받지 않으며, 앱에서 만든
        기록은 이용자의 브라우저 안에만 남습니다. 아래에서 항목별로 자세히 설명합니다.
      </p>

      <LegalSection title="1. 수집하는 개인정보">
        <LegalList
          items={[
            <>
              <strong>회원가입·로그인 정보 없음.</strong> 앱은 계정을 만들지 않으며, 이름·전화번호·이메일·주소 등 개인을 식별할
              수 있는 정보를 요구하거나 서버로 전송하지 않습니다.
            </>,
            <>
              <strong>앱 안에서 만든 기록은 기기에만 저장.</strong> 저장한 번호 조합, 구매 내역, 복기 메모, 학습 설정 등은
              이용자의 브라우저 저장소(localStorage)에만 저장되고 외부로 전송되지 않습니다. 운영자는 그 내용을 볼 수 없습니다.
            </>,
            <>
              <strong>기록은 그 브라우저에만 남습니다.</strong> 기기를 바꾸거나 브라우저 데이터를 지우면 기록이 사라질 수
              있습니다. 중요한 기록은 <strong>데이터 관리 탭의 전체 백업</strong>으로 내려받아 두시길 권합니다.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection title="2. 카메라 권한 (영수증 QR 스캔)">
        <LegalList
          items={[
            <>
              복권방 영수증의 QR 코드를 읽기 위해 카메라 접근 권한을 요청할 수 있습니다. 권한은 이용자가 직접 스캔 화면을 열 때만
              요청하며, 다른 화면에서는 카메라를 켜지 않습니다.
            </>,
            <>
              카메라 영상과 이용자가 고른 영수증 사진은 <strong>기기 브라우저 안에서만</strong> QR 인식에 쓰입니다. 영상과 사진은
              서버로 전송되거나 저장되지 않으며, 고른 사진 파일도 업로드되지 않습니다. 연속 스캔을 켜 둔 동안에는 스캔 화면을 닫을
              때까지 카메라가 켜져 있고, 화면을 닫으면 바로 꺼집니다.
            </>,
            <>
              권한을 허용하지 않아도 QR 주소 붙여넣기나 번호 직접 입력으로 구매 내역을 등록할 수 있습니다.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection title="3. 접속 통계">
        <p>
          앱은 방문 추세를 파악하기 위해 Vercel Analytics를 사용합니다. 이 통계는 페이지 방문 수, 유입 경로, 기기 종류(운영체제·브라우저),
          대략적인 지역 수준의 <strong>비식별 집계 값</strong>이며, 개인을 식별하거나 다른 사이트의 활동과 연결하는 데 쓰이지 않습니다.
          쿠키를 사용하지 않고, 방문을 구분하는 임의의 해시도 24시간 뒤 폐기됩니다.
        </p>
      </LegalSection>

      <LegalSection title="4. 외부 서비스와 링크">
        <LegalList
          items={[
            <>
              앱의 최신 회차 동기화는 동행복권이 공개한 당첨 결과만 가져오며, 이때 이용자의 개인정보는 함께 전송되지 않습니다.
            </>,
            <>
              문의·피드백을 위해 GitHub 이슈 페이지처럼 외부 사이트로 이동하는 링크가 있습니다. 이동한 사이트에서는 그 사이트의
              개인정보처리방침이 적용됩니다.
            </>,
            <>
              공유 기능으로 만든 링크·이미지에는 앱이 가진 정보가 아니라 이용자가 공유하기로 고른 번호 조합만 담깁니다.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection title="5. 보관 기간과 파기">
        <p>
          이용자가 입력한 기록은 서버에 보관되지 않으므로 운영자가 따로 파기할 대상이 없습니다. 브라우저에 저장된 기록은 데이터 관리
          탭에서 직접 지우거나, 브라우저의 사이트 데이터 삭제 기능으로 언제든 없앨 수 있습니다.
        </p>
      </LegalSection>

      <LegalSection title="6. 아동의 개인정보">
        <p>
          앱은 만 14세 미만 아동을 대상으로 하지 않으며, 아동의 개인정보를 알면서 수집하지 않습니다. 앱은 개인정보를 수집하지 않으므로
          보호자의 별도 동의 절차도 두지 않습니다.
        </p>
      </LegalSection>

      <LegalSection title="7. 이용자의 권리">
        <p>
          앱이 보관하는 개인정보가 없어 열람·정정을 요청할 대상이 따로 없습니다. 다만 기기에 저장된 기록은 위 5항의 방법으로 언제든
          직접 확인하고 삭제할 수 있습니다. 문의나 삭제 요청은 아래 문의처로 보내 주세요.
        </p>
      </LegalSection>

      <LegalSection title="8. 방침의 변경">
        <p>
          앱의 기능이나 관련 법령이 바뀌면 이 페이지의 내용을 고칠 수 있습니다. 중요한 변경이 있을 때는 시행일과 함께 이 페이지에
          알립니다.
        </p>
      </LegalSection>

      <LegalSection title="9. 문의처">
        <p>
          개인정보 처리에 관한 문의는{' '}
          <a
            href={ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-navy-700 underline decoration-navy-700/30 underline-offset-2 hover:decoration-navy-700"
          >
            GitHub 이슈 페이지
          </a>
          에 남겨 주세요. 확인하는 대로 답변드리겠습니다.
        </p>
      </LegalSection>

      <p className="border-t border-slate-200 pt-4 text-xs text-slate-500">시행일: {EFFECTIVE_DATE}</p>
    </LegalPage>
  );
}
