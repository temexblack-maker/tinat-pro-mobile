/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      fontFamily: {
        sans: ['PlusJakartaSans_400Regular'],
        'jakarta': ['PlusJakartaSans_400Regular'],
        'jakarta-medium': ['PlusJakartaSans_500Medium'],
        'jakarta-semibold': ['PlusJakartaSans_600SemiBold'],
        'jakarta-bold': ['PlusJakartaSans_700Bold'],
      },
      colors: {
        tinat: {
          navy: '#0F1E36',
          navyLight: '#1B3154',
          gold: '#D9A441',
          blue: '#2563EB',
          indigo: '#3730A3',
          canvas: '#F4F6FB',
          cream: '#F4F6FB',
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
