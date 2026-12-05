import { defineConfig } from 'vite';

export default defineConfig({
  // The root .env configures the API server. Read by Vite, its NODE_ENV=development
  // would bundle React's development build into `npm run build`.
  envDir: 'src',
  server: {
    port: 5173,
    strictPort: true,
    open: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true
      }
    }
  }
});
