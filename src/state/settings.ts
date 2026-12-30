import { reactive } from 'vue';

/** 自动瞄准目标选择模式：距离最近 / 血量最少 / 自动 */
export type AimTargetMode = 'nearest' | 'lowest-hp' | 'auto';

export interface AimModeOption {
  value: AimTargetMode;
  label: string;
}

/** 设置弹窗中的自动瞄准选项（顺序即显示顺序：自动为默认并排在第一位） */
export const AIM_MODE_OPTIONS: readonly AimModeOption[] = [
  { value: 'auto', label: '自动' },
  { value: 'nearest', label: '距离最近' },
  { value: 'lowest-hp', label: '血量最少' },
];

export interface SettingsState {
  open: boolean;
  aimTargetMode: AimTargetMode;
  /** 设置弹窗定位（由 main.ts 按排行榜位置计算） */
  panelTop: number;
  panelRight: number;
}

/**
 * 设置状态桥：Vue 组件（SettingsPanel.vue）负责渲染与切换，
 * 游戏内核（main.ts）只读取 aimTargetMode 决定自动瞄准的目标选择逻辑。
 */
export const settingsState = reactive<SettingsState>({
  open: false,
  aimTargetMode: 'auto',
  panelTop: 18,
  panelRight: 262,
});
