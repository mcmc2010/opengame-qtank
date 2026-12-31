# QTank

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

一个基于 Three.js + TypeScript + Vite + Vue 3 的横屏俯视坦克对战小游戏原型。游戏内核保持纯 TS，界面层使用 Vue 3（`src/ui/`）。

## 游戏画面

桌面端：

![QTank 游戏画面：横屏战场、地形掩体、等级排行与 AI 坦克](docs/screenshot.png)

手机模式（横屏）：

![QTank 手机模式：虚拟摇杆、攻击按钮、折叠排行与跟随镜头](docs/screenshot_m00.png)

## 玩法特性

- 启动加载画面：显示 `Loading_00.png` 启动图与进度条，等待启动图 / 音效 / AI 模型 / 玩家 FBX 模型初始化完成后淡出再开始对局（加载期间对局冻结，极端情况 45 秒兜底自动结束）
- 横屏长方形战场（64×48），固定俯视相机；桌面支持滚轮缩放、拖动平移
- 玩家（默认载具为糖果坦克 `candy`，FBX 模型；`src/game/const.ts` 中已预留经典坦克 `classic`，默认载具由 `DEFAULT_PLAYER_VEHICLE` 控制）出生在左下角，5 辆 AI 方块坦克出生在右上角，1v5
- 地形掩体：石墙（不可破坏）、木箱（3 发炮弹打碎）、草丛（可穿行、减速、隐蔽、阻挡视线）
- 金币系统：金币面值 10；拾取者获得 10 金币 + 100 经验，AI 队其余队友各获得 1 金币 + 10 经验；玩家单独一队
- 等级成长：最高 10 级，HP / 攻击 / 护甲随等级提升（移动速度与攻击速度不随等级提升，保持载具基础值，后续可能与道具有关）；头顶显示等级与带刻度血条
- 玩家初始坦克专属福利：每秒自动回血（Lv.1 为 10 点/秒，每升一级 +10%，Lv.10 为 19 点/秒），仅拥有该 buff 的坦克生效，AI 坦克没有；头顶显示 `+X/s` 角标，详情面板显示“回血”标签，回血时每秒弹出绿色回复数字
- 战斗反馈：炮口火光、受击闪白、击毁时的火焰/黑烟/火星粒子与地面冲击波；开火（`fire_00.wav`）与爆炸（`explosion_00.wav`）音效由 `SoundManager` 播放（支持 sfx / bgm / ui 多音轨与同音效多声部叠加），且仅在视距范围内（镜头可见 / 屏幕内）播放，不在视距范围内不播放
- 炮弹射程：由载具自身攻击距离 `Range` 决定（经典坦克 24 / 默认糖果坦克 28 / AI 24，不随等级变化；更远射程预留给后续狙击型坦克），同时决定手机自动瞄准距离与 AI 还手开火距离；水平飞行并做抛物线，超过最大射程后落地扬尘消失，无法全地图攻击
- 攻击速度：每辆载具拥有独立 `AttackSpeed`（发/秒），开火冷却 = `1 / AttackSpeed`（玩家与 AI 还手共用该规则，不随等级成长；`src/game/const.ts` 的 `CHARACTER_SETTING.AttackSpeed` 可直接设置；大厅属性条与坦克详情面板实时显示）
- 敌方 AI：A* 网格寻路、绕开掩体、寻找金币、互相避让与脱困；默认开启 `AutoAttack`，当前为最低级智力——平时不主动开火，只有被炮弹击中后才转向并还击攻击者；AI 炮塔/炮管会真实旋转，必须对准玩家后才开火
- 炮塔回正：手机自动瞄准失去目标时、AI 脱离战斗时，炮管自动平滑回正到车体正前方；PC 玩家不自动回正（保留最后瞄准/手动角度）；AI 方块坦克的炮塔为独立旋转枢轴组，炮弹始终从对准目标的炮管方向射出
- 设置（右上角齿轮）：Vue 设置弹窗，自动瞄准目标可选 `自动`（默认，排第一：当前目标残血低于 10% 时不切换目标，否则攻击最近敌人）/ `距离最近` / `血量最少`
- 击败敌人奖励：击杀者立即回复自身生命（`KILL_HEAL = 500`），自身赏金 `+50`、上限 `250`（`KILL_BOUNTY_GAIN` / `KILL_BOUNTY_MAX`）；自身赏金是被击毁时击杀者可额外获得的悬赏，与按连续阵亡次数计算的 `KILL_COINS` 基础赏金叠加，被击毁后清零
- 大厅与载具选择：加载完成后进入大厅，用 CG 图展示并选择坦克——`candy` 糖果坦克（默认，高速高攻，射程 28）或 `classic` 经典坦克（厚重均衡，生命 1000、射程 24）；全部直接解锁，选择记入 `localStorage`；点击“开始游戏”进入 1v5 战场，大厅阶段冻结对局逻辑
- 对局结束与结算：满级（Lv.10）被击毁后不再复活（永久淘汰）；一方全部淘汰、玩家满级被击毁，或**敌方 5 辆坦克全部满级时玩家阵亡**，对局立即结束（最后一种情况 HUD 顶部会显示黄色提醒条“敌方全员满级 · 玩家阵亡即结束”）；失败时先弹出红色阵亡提示“玩家阵亡 · 本局失败”，约 1 秒后再弹出结算面板；结算界面显示结束原因并按击杀 / 伤害排序列出全部 6 辆坦克的击杀、死亡、伤害与抗伤统计（由 `src/game/stats.ts` 的 `MatchStats` 统一记录）；结算后点“返回大厅”回到大厅（不直接重开），重新选择坦克或直接再开一局
- 右侧“等级排行”实时自动排序，点击任意坦克可查看当前详细属性（攻击、攻击速度、护甲、移速、金币、经验、隐蔽状态等）
- 手机模式：隐藏 Logo 与键位提示；右侧列表默认折叠、点击展开；左下虚拟摇杆、右下攻击按钮（空闲半透明，操作时变亮）；镜头拉近并平滑跟随玩家；在 WXEngine 环境下读取 `WxEngine.device.getInfo().safeArea` 的左侧 / 底部安全边距对齐摇杆（`overlay/safeArea.ts`，`safeArea` 为 `null` 或 `0` 时不处理）
- 桌面端针对 1920×1080 等大屏做了 UI 等比放大适配

> 完整的数值与结算规则（金币/经验、等级成长、两种赏金的设计意图与结算、击杀回血、回血 buff、AI 还手、淘汰与胜负判定等）见 [docs/RULES.md](./docs/RULES.md)。其中赏金由两部分叠加：**基础赏金**随连续阵亡递减（连败价值跌落反馈），**自身赏金**随击杀累积、上限 250（积极游玩正反馈）。

## 操作方式

| 平台 | 操作 |
| --- | --- |
| 桌面 | `WASD` / 方向键驾驶 · `Q`/`E` 旋转炮塔 · `空格` 开火 · 滚轮缩放 · 鼠标左键拖动平移 · 点击右侧列表查看详情 |
| 手机 | 左下摇杆控制移动（方向即行驶方向，坦克自动转向）· 右下攻击按钮开火（按住连发）· 点击右上“等级排行”展开/折叠列表 |

## 运行

```bash
npm install
npm run dev      # 开发服务器（默认端口 5174）
npm run build    # vue-tsc 类型检查 + Vite 构建到 dist/
npm run preview  # 预览构建产物
```

## 技术栈与架构约定

**分层结构**

| 目录 | 职责 | 技术 |
| --- | --- | --- |
| `src/game/` | 纯 TS 游戏内核：配置、坦克、地形、统计、音效、资源、战斗视觉特效 `CombatEffects`、设备检测 | Three.js + TypeScript，不依赖 Vue / DOM 面板 |
| `src/state/` | 内核 → UI 的状态桥：事件发生时把低频数据写入 Vue 响应式状态（`gameOver.ts` 结算状态、`settings.ts` 设置与自动瞄准模式、`lobby.ts` 大厅阶段与载具选择） | Vue `reactive` |
| `src/ui/` | Vue 3 界面层：加载画面、HUD、排行、详情、设置、结算、大厅等 | Vue 3 `<script setup lang="ts">` |
| `src/overlay/` | 高频原生 DOM / Canvas 层（60fps）：头顶标签、飘字、小地图 Canvas、手机摇杆与攻击按钮 | 原生 DOM / Canvas |
| `src/styles/` | 拆分后的样式：`base` / `hud` / `panels` / `overlays` / `mobile` / `responsive` / `lobby`，由 `index.css` 按顺序引入 | CSS |

**约定**

- **Vue 3**（`vue@^3.5` + `@vitejs/plugin-vue` + `vue-tsc`）只用于 `src/ui/`；不让 Vue 直接进入主循环或接触 Three.js 对象。
- **渐进迁移**：新界面直接写在 `src/ui/`；旧界面（`index.html` + `main.ts` 中的 DOM 操作）在后续修改时顺带迁移，不要求一次性重写。目前大厅 `LobbyScreen.vue`、结算面板 `GameOverPanel.vue`、设置弹窗 `SettingsPanel.vue` 已迁移完成；HUD、排行、详情、加载画面等暂留 `index.html` / `main.ts`。
- **高频内容保留原生**：坦克头顶标签每帧跟随（`overlay/tankLabels.ts`）、飘字（`overlay/popups.ts`）、小地图 Canvas（`overlay/minimap.ts`）、摇杆旋钮（`overlay/mobileControls.ts`）不经过 Vue 响应式。
- **特效独立**：爆炸粒子 / 冲击波 / 炮口火光等纯 Three.js 视觉特效集中在 `game/effects.ts` 的 `CombatEffects`，由主循环 `update(dt)` 驱动。
- 挂载入口：`index.html` 中的 `<div id="vue-ui"></div>` 由 `src/ui/index.ts` 的 `mountVueUi()` 挂载，`App.vue` 作为根组件。
- 样式入口：`index.html` 通过 `<link rel="stylesheet" href="/src/styles/index.css" />` 加载拆分后的 CSS。

## 调试（PC 端）

- 浏览器控制台输入 `maxAiLevel()`：将 5 辆 AI 全部直接升到 Lv.10，用于快速测试“敌方全员满级 · 玩家阵亡即结束”规则与失败结算界面（仅 PC 模式注册；手机模式不可用）。
- URL 后加 `?mute=1`（如 `http://localhost:5174/?mute=1`）：静音，便于自动化测试；正常游戏不传即可。
- URL 后加 `?autostart=1`（如 `http://localhost:5174/?autostart=1&mute=1`）：跳过大厅，加载画面结束后直接用默认载具**糖果坦克**进入对局（忽略 `localStorage` 上次选择，也不写入），同时跳过其他载具模型和大厅图片的预加载，适合自动化测试；正常游戏不传即可。可选加 `&vehicle=classic` 指定用经典坦克测试。

## 目录结构

- `src/main.ts`：入口与对局编排——主循环、相机、AI 调度、战斗结算、金币与升级、旧版 DOM HUD/面板（后续按需继续拆分）
- `src/game/`：纯 TS 游戏内核
  - `const.ts`：基础属性、等级成长、金币/队伍奖励、战斗与结算配置
  - `tank.ts`：坦克逻辑、FBX / OBJ 模型加载、等级属性、炮塔旋转与回正
  - `terrain.ts`：地形生成、碰撞网格、A* 寻路、视线检测
  - `arena.ts`：战场尺寸配置
  - `effects.ts`：战斗视觉特效 `CombatEffects`（爆炸粒子、冲击波、炮口火光、扬尘）
  - `stats.ts`：对局统计 `MatchStats`（击杀 / 死亡 / 伤害 / 抗伤）
  - `audio.ts`：声音播放管理 `SoundManager`（多音轨、多声部、循环、自动解锁）
  - `resources.ts`：模型、音效、启动图等资源路径统一管理
  - `device.ts`：手机模式 / 触屏检测
- `src/overlay/`：高频原生 DOM / Canvas 层
  - `tankLabels.ts`：头顶标签每帧投影跟随
  - `popups.ts`：奖励 / 伤害 / 回血飘字
  - `minimap.ts`：小地图 Canvas 弹窗
  - `mobileControls.ts`：手机大范围摇杆与攻击按钮
- `src/state/`：内核 → UI 状态桥
  - `gameOver.ts`：结算数据快照与 `showGameOverPanel()`
  - `settings.ts`：设置状态（开合、自动瞄准模式 `auto`（默认）/ `nearest` / `lowest-hp`、弹窗定位）
- `src/ui/`：Vue 3 界面层——`index.ts`（挂载入口）、`App.vue`（根组件）、`LobbyScreen.vue`（大厅：CG 图 + 载具卡片 + 属性条 + 开始游戏）、`GameOverPanel.vue`（结算面板 + 返回大厅）、`SettingsPanel.vue`（设置弹窗：自动（默认）/ 距离最近 / 血量最少）
- `src/state/`：内核 → UI 状态桥——`lobby.ts`（大厅阶段、选中载具、`PLAYER_VEHICLE_IDS` / `PLAYER_VEHICLE_OPTIONS`）、`gameOver.ts`、`settings.ts`
- `src/styles/`：拆分后的 CSS（`index.css` 入口 + `base` / `hud` / `panels` / `overlays` / `mobile` / `responsive` / `lobby`）
- `engine/`：内置 Three.js 引擎（r186dev）
- `vendor/jsm/`：内置 FBXLoader、OBJLoader 及依赖加载器
- `public/GameData/`：模型与资源文件——`QQTank.fbx`（经典坦克）、`QQTank_CandyPop.fbx`（糖果坦克，默认）、`QTank_Placeholder.obj`（AI 方块坦克）；各载具 CG 图 `QQTank*.png`、`Resources/Icons/*_512.png` 512 图标、`Sounds/` 音效、`Resources/Images/Loading_00.png` 启动图；路径统一由 `src/game/resources.ts` 管理
- `docs/RULES.md`：完整玩法与数值规则文档
- `docs/screenshot.png` / `docs/screenshot_m00.png`：桌面端 / 手机版游戏截图

## 许可协议

本项目采用 [MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/the-shop/mitnc) 授权，详见 [LICENSE](./LICENSE)。

`engine/` 与 `vendor/` 中的 Three.js 及其官方加载器遵循其自身 MIT 许可。
