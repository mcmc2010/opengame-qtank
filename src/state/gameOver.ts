import { reactive } from 'vue';

/** 结算列表中的一行（每辆坦克的统计快照） */
export interface GameOverRow {
  name: string;
  isPlayer: boolean;
  level: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  damageTaken: number;
}

export interface GameOverState {
  visible: boolean;
  playerWon: boolean;
  reason: string;
  summary: string;
  rows: GameOverRow[];
}

/**
 * 界面层状态桥：游戏内核（main.ts）只负责把一局结束时的“统计快照”写入这里，
 * 具体 DOM 渲染交给 Vue 组件（src/ui/GameOverPanel.vue）。
 */
export const gameOverState = reactive<GameOverState>({
  visible: false,
  playerWon: true,
  reason: '',
  summary: '',
  rows: [],
});

/** 显示结算面板 */
export function showGameOverPanel(payload: Omit<GameOverState, 'visible'>): void {
  gameOverState.playerWon = payload.playerWon;
  gameOverState.reason = payload.reason;
  gameOverState.summary = payload.summary;
  gameOverState.rows = payload.rows;
  gameOverState.visible = true;
}

/** 隐藏结算面板（返回大厅 / 开始新对局） */
export function hideGameOverPanel(): void {
  gameOverState.visible = false;
}
