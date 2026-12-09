import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tailwind runs through PostCSS (postcss.config.js) with the mockups' design tokens
// (tailwind.config.js).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
});
