import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({ baseDirectory: __dirname });

const eslintConfig = [
  {
    // 빌드 산출물과 정적 파일은 검사하지 않는다.
    ignores: ['.next/**', 'node_modules/**', 'out/**', 'public/**', 'next-env.d.ts', '**/*.tsbuildinfo'],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
];

export default eslintConfig;
