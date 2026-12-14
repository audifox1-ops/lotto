import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 컴포넌트 테스트에서도 소스와 같은 '@/...' 경로를 쓸 수 있게 한다.
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  // Next 의 JSX 변환과 같게 자동 런타임을 써서, 컴포넌트 테스트에 React import 가 필요 없게 한다.
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['tests/**/*.test.ts', 'lib/**/__tests__/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
