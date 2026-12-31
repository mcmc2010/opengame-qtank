import { reactive } from 'vue';
import {
  DEFAULT_PLAYER_VEHICLE,
  VEHICLE_SETTINGS,
  type VehicleId,
} from '../game/const';
import { VEHICLE_ICON_PATHS, VEHICLE_IMAGE_PATHS } from '../game/resources';

/** 玩家可选载具（none 为 AI 占位，不列入；后续新载具加入这里即可） */
export const PLAYER_VEHICLE_IDS: readonly VehicleId[] = ['candy', 'classic'];

export interface PlayerVehicleOption {
  id: VehicleId;
  name: string;
  tagline: string;
  description: string;
  image: string;
  icon: string;
}

/** 大厅载具展示信息（CG 图 1024 + 图标 512） */
export const PLAYER_VEHICLE_OPTIONS: readonly PlayerVehicleOption[] = [
  {
    id: 'candy',
    name: '糖果坦克',
    tagline: '高速高攻',
    description: '速度与火力出色，射程 28，适合灵活走位、边打边跑。',
    image: VEHICLE_IMAGE_PATHS.candy,
    icon: VEHICLE_ICON_PATHS.candy,
  },
  {
    id: 'classic',
    name: '经典坦克',
    tagline: '厚重均衡',
    description: '生命与装甲更高，射程 24，稳扎稳打、正面硬扛。',
    image: VEHICLE_IMAGE_PATHS.classic,
    icon: VEHICLE_ICON_PATHS.classic,
  },
];

const STORAGE_KEY = 'qtank.selectedVehicle';

// 自动化测试 / 调试捷径：URL 加 ?autostart=1 时跳过大厅，加载完成后直接用默认载具（糖果坦克）进入对局；
// 可选加 &vehicle=classic 指定其他玩家载具（不读取也不写入 localStorage 的“上次选择”）。
const query = new URLSearchParams(window.location.search);
const AUTO_START = query.get('autostart') === '1';
const requestedVehicle = query.get('vehicle');

function loadSelectedVehicle(): VehicleId {
  if (AUTO_START) {
    if (requestedVehicle && PLAYER_VEHICLE_IDS.includes(requestedVehicle as VehicleId)) {
      return requestedVehicle as VehicleId;
    }
    return DEFAULT_PLAYER_VEHICLE;
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && PLAYER_VEHICLE_IDS.includes(saved as VehicleId)) {
      return saved as VehicleId;
    }
  } catch {
    /* localStorage 不可用时使用默认载具 */
  }
  return DEFAULT_PLAYER_VEHICLE;
}

/** 是否处于“跳过大厅直接开局”的测试模式（?autostart=1） */
export const isAutoStartMode = AUTO_START;

/** 对局阶段：lobby = 大厅（大厅界面显示，对局冻结）；playing = 对局进行中（含结算冻结） */
export type GamePhase = 'lobby' | 'playing';

export interface LobbyState {
  phase: GamePhase;
  selectedVehicle: VehicleId;
  /** 正在切换载具模型 / 准备进入对局（按钮显示“进入战场…”并禁用） */
  starting: boolean;
  /** 每次点击“开始游戏”自增；main.ts 监听后重置并开始对局 */
  startRequestId: number;
}

export const lobbyState = reactive<LobbyState>({
  // 测试模式直接进入 playing，加载画面结束后主循环立即开始对局
  phase: AUTO_START ? 'playing' : 'lobby',
  selectedVehicle: loadSelectedVehicle(),
  starting: false,
  startRequestId: 0,
});

/** 选择载具（仅在大厅且未开始加载时允许；记住选择） */
export function selectVehicle(id: VehicleId): void {
  if (lobbyState.starting || !PLAYER_VEHICLE_IDS.includes(id)) {
    return;
  }
  lobbyState.selectedVehicle = id;
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* 忽略持久化失败 */
  }
}

/** 大厅点击“开始游戏”：通知 main.ts 开始对局（对局过程中不会重复触发） */
export function requestStartGame(): void {
  if (lobbyState.phase !== 'lobby' || lobbyState.starting) {
    return;
  }
  lobbyState.starting = true;
  lobbyState.startRequestId += 1;
}

/** 供界面读取某辆载具的 Lv.1 属性（载具配置来自 game/const.ts） */
export function getVehicleSettings(id: VehicleId) {
  return VEHICLE_SETTINGS[id];
}
