import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
const proxy = { '/api': { target: process.env.API_URL || 'http://127.0.0.1:4000', changeOrigin: true } };
export default defineConfig({ root: resolve(__dirname), plugins: [react()], server: { port: 5173, strictPort: true, proxy }, preview: { port: 4173, proxy } });
