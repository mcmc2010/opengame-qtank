/**
 * 资源路径统一管理。
 *
 * public/ 下的文件会被 Vite 原样复制到站点根目录，开发（npm run dev）与构建预览（npm run preview）
 * 都通过 URL 访问，因此这里统一生成可直接用于加载器 / Audio 的完整路径：
 *
 *   public/GameData/Sounds/fire_00.wav  ->  /GameData/Sounds/fire_00.wav
 *
 * 注意：
 * - 不要只写文件名（如 "fire_01.wav"），Audio 会相对当前页面地址解析，结果变成 /fire_01.wav 而 404。
 * - 通过 import.meta.env.BASE_URL 拼接：默认 base 为 '/'，结果就是 /GameData/...；
 *   以后若部署到子路径（如 GitHub Pages 的 /opengame-qtank/），在 vite.config.ts 配置 base 后这里会自动适配。
 */

/** 末尾带 '/' 的站点基础路径（默认 '/'） */
const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;

/** public/GameData 资源目录 */
const GAME_DATA = `${BASE_URL}GameData`;

/** 音效目录：public/GameData/Sounds */
const SOUNDS = `${GAME_DATA}/Sounds`;

// ---------- 模型 ----------
export const MODEL_VEHICLE_CLASSIC_PATH = `${GAME_DATA}/QQTank.fbx`;
export const MODEL_VEHICLE_CANDY_PATH = `${GAME_DATA}/QQTank_CandyPop.fbx`;
export const MODEL_VEHICLE_BASE_PATH = `${GAME_DATA}/QTank_Placeholder.obj`;
// ---------- CG 图 1024x1024 ----------
export const IMAGE_VEHICLE_CLASSIC_PATH = `${GAME_DATA}/QQTank.png`;
export const IMAGE_VEHICLE_CANDY_PATH = `${GAME_DATA}/QQTank_CandyPop.png`;
export const IMAGE_VEHICLE_BASE_PATH = `${GAME_DATA}/QTank_None.png`;
// ---------- ICONS 512x512（位于 public/GameData/Resources/Icons/） ----------
export const ICON_VEHICLE_CLASSIC_PATH = `${GAME_DATA}/Resources/Icons/QQTank_512.png`;
export const ICON_VEHICLE_CANDY_PATH = `${GAME_DATA}/Resources/Icons/QQTank_Candy_512.png`;
export const ICON_VEHICLE_BASE_PATH = `${GAME_DATA}/Resources/Icons/QQTank_None_512.png`;

/** 按载具类型索引的资源路径表（与 const.ts 的 VehicleId 一一对应） */
export const VEHICLE_MODEL_PATHS = {
    classic: MODEL_VEHICLE_CLASSIC_PATH,
    candy: MODEL_VEHICLE_CANDY_PATH,
    none: MODEL_VEHICLE_BASE_PATH,
} as const;
export const VEHICLE_IMAGE_PATHS = {
    classic: IMAGE_VEHICLE_CLASSIC_PATH,
    candy: IMAGE_VEHICLE_CANDY_PATH,
    none: IMAGE_VEHICLE_BASE_PATH,
} as const;
export const VEHICLE_ICON_PATHS = {
    classic: ICON_VEHICLE_CLASSIC_PATH,
    candy: ICON_VEHICLE_CANDY_PATH,
    none: ICON_VEHICLE_BASE_PATH,
} as const;

// ---------- 音效 ----------
// 发射音效
export const SOUND_FIRE = `${SOUNDS}/fire_00.wav`;
// 车辆爆炸音效
export const SOUND_EXPLOSION = `${SOUNDS}/explosion_00.wav`;

// ---------- 图片 ----------
/** 启动加载画面背景图：public/GameData/Resources/Images/Loading_00.png */
export const LOADING_BG = `${GAME_DATA}/Resources/Images/Loading_00.png`;
