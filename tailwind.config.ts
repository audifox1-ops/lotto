import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Pretendard Variable', 'Pretendard', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Segoe UI', 'system-ui', 'sans-serif'],
      },
      colors: {
        /** 주조색: 딥 네이비 계열 (헤더·활성 탭·핵심 지표) */
        navy: {
          50: '#eff4ff',
          100: '#dbe6fe',
          600: '#1e40af',
          700: '#1e3a8a',
          800: '#172e6b',
          900: '#0f1f4d',
        },
        ball: {
          y: '#fbc400',
          b: '#69c8f2',
          r: '#ff7272',
          g: '#aaaaaa',
          n: '#b0d840',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgb(15 23 42 / 0.04), 0 1px 3px rgb(15 23 42 / 0.06)',
      },
    },
  },
  plugins: [],
};

export default config;
