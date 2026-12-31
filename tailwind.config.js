/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        arabic: ['Cairo', 'system-ui', 'sans-serif'],
      },
      colors: {
        obsidian: '#05070A',
        surface: '#0C1118',
        card: '#111822',
      },
    },
  },
  plugins: [],
};
