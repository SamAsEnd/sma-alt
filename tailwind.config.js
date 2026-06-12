/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './components/**/*.{vue,js,ts}',
    './layouts/**/*.vue',
    './pages/**/*.vue',
    './composables/**/*.{js,ts}',
    './plugins/**/*.{js,ts}',
    './app.vue',
    './error.vue'
  ],
  theme: {
    extend: {
      colors: {
        // Obsidian / slate monochromatic foundation
        obsidian: {
          900: '#06070a',
          800: '#0a0c11',
          700: '#0f131a',
          600: '#161b24',
          500: '#1d2430',
          400: '#2a3340'
        },
        // The single vibrant security accent: Electric Cyan
        accent: {
          DEFAULT: '#22d3ee',
          soft: '#67e8f9',
          deep: '#0891b2',
          glow: 'rgba(34, 211, 238, 0.45)'
        }
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(34,211,238,0.25), 0 0 24px -4px rgba(34,211,238,0.5)',
        'glow-lg': '0 0 0 1px rgba(34,211,238,0.35), 0 0 48px -8px rgba(34,211,238,0.65)'
      },
      keyframes: {
        'slide-in': {
          '0%': { opacity: '0', transform: 'translateY(8px) scale(0.985)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' }
        },
        'pulse-ring': {
          '0%': { boxShadow: '0 0 0 0 rgba(34,211,238,0.55)' },
          '70%': { boxShadow: '0 0 0 8px rgba(34,211,238,0)' },
          '100%': { boxShadow: '0 0 0 0 rgba(34,211,238,0)' }
        },
        flicker: {
          '0%, 100%': { opacity: '1' },
          '45%': { opacity: '0.35' },
          '55%': { opacity: '0.9' }
        }
      },
      animation: {
        'slide-in': 'slide-in 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
        'pulse-ring': 'pulse-ring 2s infinite',
        flicker: 'flicker 1.4s steps(2, end) infinite'
      }
    }
  },
  plugins: []
}
