import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages serves the site at /dont-blink/; locally it stays at /
  base: process.env.PAGES_BASE ?? '/',
  plugins: [react()],
  server: { port: 5173 },
  build: { target: 'es2022' },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
  },
});
