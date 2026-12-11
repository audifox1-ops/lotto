/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // exceljs 는 서버 번들에 넣지 않고 Node 가 런타임에 불러오게 한다.
  // 그렇지 않으면 unzipper 가 쓰지 않는 선택 모듈(@aws-sdk/client-s3)을 웹팩이 찾다가 빌드가 실패한다.
  // 브라우저 번들은 exceljs 의 browser 매핑을 따르므로 영향이 없다.
  serverExternalPackages: ['exceljs'],
};

export default nextConfig;
