import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // 使用仓库内置的 Three.js 引擎（engine/）与加载器（vendor/jsm/）
      { find: /^three$/, replacement: local('./engine/three.module.js') },
      { find: /^three\/addons\//, replacement: local('./vendor/jsm/') },
      { find: /^three\/examples\/jsm\//, replacement: local('./vendor/jsm/') },
    ],
  },
  server: {
    host: true,
    port: 5174,
  },
  build: {
    target: 'es2020',
    // 游戏与内置 Three.js 引擎全部本地加载，不依赖公网 CDN，
    // 因此放宽单包体积警告阈值（默认 500 kB），避免无意义的体积提示
    chunkSizeWarningLimit: 2000,
  },
});
