import { defineConfig } from 'vite';

export default defineConfig({
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    lib: {
      entry: 'src/main.js',
      formats: ['es'],
      fileName: () => 'assets/app.js',
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});