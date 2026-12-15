import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Tailwind runs through PostCSS (postcss.config.js) with the mockups' design tokens
// (tailwind.config.js).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // REQ-SEO-001: shareable listing pages (/l/...) come from the API, which adds the WhatsApp
  // preview tags to this app's index.html. Production hosting needs the same rewrite (README).
  //
  // In development the app calls the API on its own address (/api/v1) and Vite forwards it, so
  // opening the app as http://localhost:5173, http://<this PC's IP>:5173 or from a phone on the
  // same Wi-Fi all work without CORS errors. The chat socket and local photos go the same way.
  // API_PROXY_TARGET says where the API runs (default http://localhost:8000).
  const configured = env.VITE_API_URL && /^https?:/.test(env.VITE_API_URL) ? new URL(env.VITE_API_URL).origin : '';
  const apiOrigin = process.env.API_PROXY_TARGET || configured || 'http://localhost:8000';
  const forward = { target: apiOrigin, changeOrigin: false };
  const proxy = {
    '/api': { ...forward, ws: true },
    '/media': forward,
    '/l/': forward,
  };
  return {
    plugins: [react()],
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
  };
});
