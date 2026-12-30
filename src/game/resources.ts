/**
 * 资源路径统一管理。
 *
 * public/ 下的文件会被 Vite 原样复制到站点根目录，开发（npm run dev）与构建预览（npm run preview）
 * 都通过 URL 访问，因此这里统一生成可直接用于加载器 / Audio 的完整路径：
 *
 *   public/GameData/Sounds/fire_01.wav  ->  /GameData/Sounds/fire_01.wav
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
export const TANK_MODEL_URL = `${GAME_DATA}/QQTank_CandyPop.fbx`;
export const TANK_OBJ_URL = `${GAME_DATA}/QTank_Placeholder.obj`;

// ---------- 音效 ----------
// 发射音效
export const SOUND_FIRE = `${SOUNDS}/fire_00.wav`;
// 车辆爆炸音效
export const SOUND_EXPLOSION = `${SOUNDS}/explosion_00.wav`;

// ---------- 图片 ----------
/** 启动加载画面背景图：public/GameData/Resources/Images/Loading_00.png */
export const LOADING_BG = `${GAME_DATA}/Resources/Images/Loading_00.png`;
