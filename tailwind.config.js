/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        tinat: {
          navy: '#0F1E36',
          navyLight: '#1B3154',
          gold: '#D9A441',
          blue: '#2563EB',
          cream: '#F7F8FC',
          surface: '#FFFFFF',
          border: '#E2E8F0',
          muted: '#64748B',
          success: '#16A34A',
          warning: '#D97706',
          danger: '#DC2626',
        },
      },
    },
  },
  plugins: [],
};
