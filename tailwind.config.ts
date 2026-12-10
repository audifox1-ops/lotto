import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ball: {
          y: '#fbc400',
          b: '#69c8f2',
          r: '#ff7272',
          g: '#aaaaaa',
          n: '#b0d840',
        },
      },
    },
  },
  plugins: [],
};

export default config;
