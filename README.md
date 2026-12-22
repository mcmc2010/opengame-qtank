# QTank

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

一个基于 Three.js + TypeScript + Vite 的横屏俯视坦克对战小游戏原型。

## 游戏画面

![QTank 游戏画面：横屏战场、地形掩体、等级排行与 AI 坦克](docs/screenshot.png)

## 玩法特性

- 横屏长方形战场（64×48），固定俯视相机；桌面支持滚轮缩放、拖动平移
- 玩家（FBX 糖果坦克）出生在左下角，5 辆 AI 方块坦克出生在右上角，1v5
- 地形掩体：石墙（不可破坏）、木箱（3 发炮弹打碎）、草丛（可穿行、减速、隐蔽、阻挡视线）
- 金币系统：金币面值 10；拾取者获得 10 金币 + 100 经验，AI 队其余队友各获得 1 金币 + 10 经验；玩家单独一队
- 等级成长：最高 10 级，HP / 速度 / 攻击 / 护甲随等级提升；头顶显示等级与带刻度血条
- 敌方 AI：A* 网格寻路、绕开掩体、寻找金币、互相避让与脱困
- 右侧“等级排行”实时自动排序，点击任意坦克可查看当前详细属性（攻击、护甲、移速、金币、经验、隐蔽状态等）
- 手机模式：隐藏 Logo 与键位提示；右侧列表默认折叠、点击展开；左下虚拟摇杆、右下攻击按钮（空闲半透明，操作时变亮）；镜头拉近并平滑跟随玩家
- 桌面端针对 1920×1080 等大屏做了 UI 等比放大适配

## 操作方式

| 平台 | 操作 |
| --- | --- |
| 桌面 | `WASD` / 方向键驾驶 · `Q`/`E` 旋转炮塔 · `空格` 开火 · 滚轮缩放 · 鼠标左键拖动平移 · 点击右侧列表查看详情 |
| 手机 | 左下摇杆控制移动（方向即行驶方向，坦克自动转向）· 右下攻击按钮开火（按住连发）· 点击右上“等级排行”展开/折叠列表 |

## 运行

```bash
npm install
npm run dev      # 开发服务器（默认端口 5174）
npm run build    # TypeScript 类型检查 + Vite 构建到 dist/
npm run preview  # 预览构建产物
```

## 目录结构

- `src/main.ts`：游戏主循环、相机、HUD、AI 调度、金币与升级结算
- `src/tank.ts`：坦克逻辑、FBX / OBJ 模型加载、等级与属性
- `src/terrain.ts`：地形生成、碰撞网格、A* 寻路、视线检测
- `src/const.ts`：基础属性、等级成长、金币与队伍奖励配置
- `src/device.ts`：手机模式 / 触屏检测
- `src/arena.ts`：战场尺寸配置
- `engine/`：内置 Three.js 引擎（r186dev）
- `vendor/jsm/`：内置 FBXLoader、OBJLoader 及依赖加载器
- `public/GameData/`：模型与资源文件

## 许可协议

本项目采用 [MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/the-shop/mitnc) 授权，详见 [LICENSE](./LICENSE)。

`engine/` 与 `vendor/` 中的 Three.js 及其官方加载器遵循其自身 MIT 许可。
