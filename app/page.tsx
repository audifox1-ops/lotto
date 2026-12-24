import { AppShell } from '@/components/AppShell';
import { DataProvider } from '@/components/DataProvider';
import { SeoIntro } from '@/components/SeoIntro';

/**
 * 홈(서버 컴포넌트). 앱 본체는 클라이언트 컴포넌트(DataProvider + AppShell)로 두고,
 * 그 아래에 정적 소개·기능·FAQ 섹션(SeoIntro)을 서버에서 그려 HTML 소스에 그대로 싣는다.
 */
export default function Page() {
  return (
    <>
      <DataProvider>
        <AppShell />
      </DataProvider>
      <SeoIntro />
    </>
  );
}
