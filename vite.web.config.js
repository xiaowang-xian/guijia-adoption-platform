import { defineConfig } from 'vite';

// 独立 Web 部署构建：把 index.html 构建成可由 FastAPI/Nginx 托管的静态站点。
// Tiana 组件库发布仍使用默认 vite.config.js 和 npm run build。
export default defineConfig({
  publicDir: 'public',
  build: {
    outDir: 'web-dist',
    emptyOutDir: true,
    target: 'es2020',
    rollupOptions: {
      input: 'index.html',
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
