import { createApp } from 'vue';
import App from './App.vue';

/**
 * 挂载 Vue 界面层（src/ui/）。
 * 游戏内核（Three.js 渲染、主循环、战斗、AI、经济）保持纯 TS，通过状态桥（如 gameOverState）驱动 Vue 面板。
 */
export function mountVueUi(): void {
  const root = document.getElementById('vue-ui');
  if (!root) {
    return;
  }
  createApp(App).mount(root);
}
