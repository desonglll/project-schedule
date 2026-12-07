import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API_TARGET = process.env.SCHEDULE_API_URL || 'http://127.0.0.1:3456';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    proxy: {
      '/api': API_TARGET,
      '/openapi.json': API_TARGET,
      '/docs': API_TARGET,
      '/health': API_TARGET,
    },
  },
});
