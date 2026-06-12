// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-01-01',
  devtools: { enabled: false },

  modules: ['@nuxtjs/tailwindcss'],

  css: ['~/assets/css/main.css'],

  app: {
    head: {
      title: 'sma-alt.',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        {
          name: 'description',
          content:
            'Zero-knowledge, end-to-end encrypted, asynchronous anonymous drop-box. The server never sees your keys or your messages.'
        }
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
      htmlAttrs: { class: 'dark' }
    }
  },

  // Nitro / SQLite lives entirely server-side; better-sqlite3 is a native
  // module and must stay external (never bundled into the client).
  nitro: {
    moduleSideEffects: ['better-sqlite3'],
    externals: {
      inline: [],
      external: ['better-sqlite3']
    }
  },

  // The crypto + IndexedDB surface is client-only. We never want to
  // accidentally pull `crypto.subtle` / `indexedDB` into the SSR pass.
  vite: {
    optimizeDeps: { exclude: ['better-sqlite3'] }
  }
})
