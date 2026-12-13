import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Tailwind runs through PostCSS (postcss.config.js) with the mockups' design tokens
// (tailwind.config.js).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // REQ-SEO-001: shareable listing pages (/l/...) come from the API, which adds the WhatsApp
  // preview tags to this app's index.html. Production hosting needs the same rewrite (README).
  const apiOrigin = new URL(env.VITE_API_URL || 'http://localhost:8000/api/v1').origin;
  const proxy = { '/l/': { target: apiOrigin, changeOrigin: false } };
  return {
    plugins: [react()],
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
  };
});
