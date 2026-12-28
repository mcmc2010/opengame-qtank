import * as THREE from 'three';
import { MOVE_SPEED, Tank } from './tank';
import { Terrain, type PathPoint, type TerrainBlock } from './terrain';
import { ARENA_HALF_DEPTH, ARENA_HALF_WIDTH } from './arena';
import { isMobileMode, isTouchDevice } from './device';
import { MatchStats } from './stats';
import { SoundManager } from './audio';
import { LOADING_BG, SOUND_FIRE } from './resources';
import {
  AIPLAYER_SETTINGS,
  COIN_CONFIG,
  COMBAT_CONFIG,
  LEVEL_CONFIG,
  PLAYER_SETTINGS,
  getKillBountyCoins,
} from './const';

const container = document.getElementById('app');
if (!container) {
  throw new Error('找不到挂载节点 #app');
}

// ---------- 渲染器 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
container.appendChild(renderer.domElement);

// ---------- 启动加载画面：等待资源与玩家初始化完成后淡出 ----------
const loadingScreenEl = document.getElementById('loading-screen');
const loadingBarEl = document.getElementById('loading-bar');
const loadingFillEl = document.getElementById('loading-bar-fill');
const loadingStatusEl = document.getElementById('loading-status');
const loadingPercentEl = document.getElementById('loading-percent');
if (loadingScreenEl) {
  loadingScreenEl.style.backgroundImage = `url("${LOADING_BG}")`;
}

interface LoadingTask {
  label: string;
  weight: number;
  done: boolean;
}
const loadingTasks: LoadingTask[] = [];
let loadingDisplayed = 0;
let loadingDone = false;

/** 登记一个初始化任务：成功或失败都计入完成进度，避免加载画面被单个资源卡死 */
function addLoadingTask(label: string, weight: number, task: Promise<unknown>): void {
  const entry: LoadingTask = { label, weight, done: false };
  loadingTasks.push(entry);
  const finish = (): void => {
    entry.done = true;
  };
  task.then(finish, finish);
}

/** 预加载启动背景图（失败也 resolve，不阻塞加载流程） */
function preloadImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => resolve();
    image.src = url;
  });
}

function completeLoadingScreen(): void {
  if (loadingDone) {
    return;
  }
  loadingDone = true;
  loadingDisplayed = 100;
  if (loadingFillEl) {
    loadingFillEl.style.width = '100%';
  }
  if (loadingPercentEl) {
    loadingPercentEl.textContent = '100%';
  }
  if (loadingStatusEl) {
    loadingStatusEl.textContent = '准备就绪';
  }
  loadingBarEl?.setAttribute('aria-valuenow', '100');
  loadingScreenEl?.classList.add('is-done');
  window.setTimeout(() => {
    if (loadingScreenEl) {
      loadingScreenEl.hidden = true;
    }
  }, 550);
}

/** 每帧更新加载进度条；初始化全部完成且进度走到 100% 后触发淡出 */
function updateLoadingScreen(dt: number): void {
  if (!loadingScreenEl) {
    loadingDone = true;
    return;
  }
  let total = 0;
  let done = 0;
  let pendingLabel = '';
  for (const task of loadingTasks) {
    total += task.weight;
    if (task.done) {
      done += task.weight;
    } else if (!pendingLabel) {
      pendingLabel = task.label;
    }
  }
  const target = total > 0 ? (done / total) * 100 : 100;
  loadingDisplayed += (target - loadingDisplayed) * Math.min(1, dt * 10);
  if (done >= total && loadingDisplayed > 99.2) {
    loadingDisplayed = 100;
  }
  const percent = Math.max(0, Math.min(100, loadingDisplayed));
  if (loadingFillEl) {
    loadingFillEl.style.width = `${percent.toFixed(1)}%`;
  }
  if (loadingPercentEl) {
    loadingPercentEl.textContent = `${Math.floor(percent)}%`;
  }
  if (loadingStatusEl) {
    loadingStatusEl.textContent = pendingLabel || '正在进入战场…';
  }
  loadingBarEl?.setAttribute('aria-valuenow', String(Math.floor(percent)));
  if (done >= total && percent >= 100) {
    completeLoadingScreen();
  }
}

addLoadingTask('正在加载画面资源…', 1, preloadImage(LOADING_BG));
// 兜底：极端情况下（如网络挂起）最多等 45 秒自动结束加载画面，使用占位模型进入游戏
window.setTimeout(() => {
  if (!loadingDone) {
    completeLoadingScreen();
  }
}, 45000);

// ---------- 声音管理：多音轨（sfx 音效 / bgm 音乐 / ui 界面音）+ 多声部叠加 ----------
// 自动化测试 / 调试可在 URL 后加 ?mute=1 静音（正常游戏不传该参数即可）
const soundMuted = new URLSearchParams(window.location.search).get('mute') === '1';
const soundManager = new SoundManager({ masterVolume: soundMuted ? 0 : 0.85 });
soundManager.register('fire', {
  url: SOUND_FIRE,
  track: 'sfx',
  volume: 0.8,
  maxVoices: 6,
});
addLoadingTask('正在加载音效资源…', 2, soundManager.preloadAll());
// 浏览器自动播放策略：首次用户交互（按键 / 点击 / 触摸）时解锁并恢复 AudioContext
window.addEventListener('keydown', () => soundManager.unlock());
window.addEventListener('pointerdown', () => soundManager.unlock());

// ---------- 场景与固定俯视相机 ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1016);
scene.fog = new THREE.Fog(0x0b1016, 70, 150);

const CAMERA_ELEVATION = THREE.MathUtils.degToRad(66); // 俯视角（与地面的夹角）
const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.1,
  280,
);

// ---------- 灯光：环境光 + 平行光（保留阴影） ----------
const ambientLight = new THREE.AmbientLight(0xcfdcf5, 1.25);
scene.add(ambientLight);

const sun = new THREE.DirectionalLight(0xffe6c2, 2.0);
sun.position.set(18, 28, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -34;
sun.shadow.camera.right = 34;
sun.shadow.camera.top = 34;
sun.shadow.camera.bottom = -34;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 90;
sun.shadow.bias = -0.0005;
scene.add(sun);

// ---------- 长方形横屏战场 ----------
const ARENA_WIDTH = ARENA_HALF_WIDTH * 2;
const ARENA_DEPTH = ARENA_HALF_DEPTH * 2;

// 外围地台
const apron = new THREE.Mesh(
  new THREE.BoxGeometry(ARENA_WIDTH + 8, 0.5, ARENA_DEPTH + 8),
  new THREE.MeshStandardMaterial({ color: 0x161d26, roughness: 0.95, metalness: 0.02 }),
);
apron.position.y = -0.27;
apron.receiveShadow = true;
scene.add(apron);

// 战场地面（蓝灰色，与绿色 AI 坦克、粉色围墙形成对比）
const floor = new THREE.Mesh(
  new THREE.BoxGeometry(ARENA_WIDTH, 0.3, ARENA_DEPTH),
  new THREE.MeshStandardMaterial({ color: 0x2b3a55, roughness: 0.92, metalness: 0.04 }),
);
floor.position.y = -0.15;
floor.receiveShadow = true;
scene.add(floor);

// 网格线
const GRID_STEP = 2;
const gridPoints: number[] = [];
for (let x = -ARENA_HALF_WIDTH; x <= ARENA_HALF_WIDTH + 1e-4; x += GRID_STEP) {
  gridPoints.push(x, 0.02, -ARENA_HALF_DEPTH, x, 0.02, ARENA_HALF_DEPTH);
}
for (let z = -ARENA_HALF_DEPTH; z <= ARENA_HALF_DEPTH + 1e-4; z += GRID_STEP) {
  gridPoints.push(-ARENA_HALF_WIDTH, 0.02, z, ARENA_HALF_WIDTH, 0.02, z);
}
const gridGeo = new THREE.BufferGeometry();
gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
const grid = new THREE.LineSegments(
  gridGeo,
  new THREE.LineBasicMaterial({
    color: 0x7890b8,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  }),
);
scene.add(grid);

// 围墙（暗色墙体 + 糖果粉色压顶，与坦克配色呼应）
const WALL_THICKNESS = 0.7;
const WALL_HEIGHT = 1.15;
const wallMat = new THREE.MeshStandardMaterial({
  color: 0x3d4b5c,
  roughness: 0.72,
  metalness: 0.25,
});
const wallCapMat = new THREE.MeshStandardMaterial({
  color: 0xff5f8f,
  emissive: 0x7a1738,
  emissiveIntensity: 0.45,
  roughness: 0.45,
  metalness: 0.15,
});

function addWall(width: number, depth: number, x: number, z: number, capDepth: number): void {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(width, WALL_HEIGHT, depth), wallMat);
  wall.position.set(x, WALL_HEIGHT / 2, z);
  wall.castShadow = true;
  wall.receiveShadow = true;
  scene.add(wall);

  const cap = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.06, 0.12, capDepth),
    wallCapMat,
  );
  cap.position.set(x, WALL_HEIGHT + 0.02, z);
  cap.castShadow = true;
  cap.receiveShadow = true;
  scene.add(cap);
}

const wallLenX = ARENA_WIDTH + WALL_THICKNESS * 2;
addWall(wallLenX, WALL_THICKNESS, 0, ARENA_HALF_DEPTH + WALL_THICKNESS / 2, WALL_THICKNESS + 0.06);
addWall(wallLenX, WALL_THICKNESS, 0, -ARENA_HALF_DEPTH - WALL_THICKNESS / 2, WALL_THICKNESS + 0.06);
addWall(WALL_THICKNESS, ARENA_DEPTH, ARENA_HALF_WIDTH + WALL_THICKNESS / 2, 0, ARENA_DEPTH + 0.04);
addWall(WALL_THICKNESS, ARENA_DEPTH, -ARENA_HALF_WIDTH - WALL_THICKNESS / 2, 0, ARENA_DEPTH + 0.04);

// ---------- 地形 ----------
// 石墙（硬掩体，不可破坏）、木箱（可破坏掩体）、草丛（可穿行/减速/隐蔽/挡视线）
const terrain = new Terrain(scene);

// ---------- 坦克：玩家出生在屏幕左下角，5 辆敌坦克出生在右上角 ----------
// 屏幕左下角对应世界 (+X, -Z)，屏幕右上角对应世界 (-X, +Z)
const playerTank = new Tank(PLAYER_SETTINGS, 'player');
{
  const x = ARENA_HALF_WIDTH - 4.5;
  const z = -(ARENA_HALF_DEPTH - 4.5);
  playerTank.setSpawnPoint(x, z, Math.atan2(-x, -z)); // 朝向战场中心
  scene.add(playerTank.group);
  const playerModelTask = playerTank.loadModel().catch((error: unknown) => {
    console.error('玩家坦克 FBX 模型加载失败，继续使用占位模型：', error);
  });
  // 玩家 FBX 模型是主要耗时项，权重最大；加载完成前保持启动画面
  addLoadingTask('正在加载玩家坦克模型…', 6, playerModelTask);
}

interface Enemy {
  tank: Tank;
  name: string;
  targetCoin: number | null;
  /** A* 寻路得到的路点（世界坐标） */
  path: PathPoint[] | null;
  pathIndex: number;
  pathCoin: number | null;
  pathTimer: number;
  fireCooldown: number;
  /** 最低级智力 AI：最近一次攻击它的敌方坦克，以及剩余还手时间（秒） */
  retaliateTarget: Tank | null;
  retaliateTimer: number;
  retargetTimer: number;
  reverseTimer: number;
  avoidTimer: number;
  avoidTurn: number;
  unstickTurn: number;
  stuckTimer: number;
  lastX: number;
  lastZ: number;
}

interface TankLabel {
  tank: Tank;
  name: string;
  isPlayer: boolean;
  el: HTMLDivElement;
  levelEl: HTMLSpanElement;
  hpFillEl: HTMLDivElement;
  /** 回血 buff 角标（没有回血 buff 的坦克为 null） */
  regenEl: HTMLSpanElement | null;
}

const ENEMY_COUNT = 5;
const enemies: Enemy[] = [];
const allTanks: Tank[] = [playerTank];

// 坦克头顶标签：名称 + 等级 + 带刻度血条
const tankLabels: TankLabel[] = [];
const labelLayer = document.getElementById('labels');

function addTankLabel(tank: Tank, name: string, isPlayer: boolean): void {
  const el = document.createElement('div');
  el.className = `tank-label ${isPlayer ? 'player' : 'enemy'}`;
  el.innerHTML = `
    <div class="tank-head">
      <span class="tank-name">${name}</span>
      <span class="tank-level">Lv.${tank.level}</span>
    </div>
    <div class="tick-bar">
      <div class="tick-fill"></div>
      <div class="tick-marks"></div>
    </div>
    ${tank.regen > 0 ? `<span class="regen-chip">+${tank.regen}/s</span>` : ''}`;
  el.addEventListener('animationend', () => el.classList.remove('level-up'));
  labelLayer?.appendChild(el);

  const levelEl = el.querySelector<HTMLSpanElement>('.tank-level');
  const hpFillEl = el.querySelector<HTMLDivElement>('.tick-fill');
  if (!levelEl || !hpFillEl) {
    throw new Error('坦克标签结构创建失败');
  }
  const regenEl = el.querySelector<HTMLSpanElement>('.regen-chip');
  tankLabels.push({ tank, name, isPlayer, el, levelEl, hpFillEl, regenEl });
}

addTankLabel(playerTank, '玩家', true);

// 从右上角 (-X, +Z) 角落向内偏移的出生位置（x 层数 / z 层数）
const ENEMY_CORNER_OFFSETS: Array<[number, number]> = [
  [4.5, 4.5],
  [9.0, 4.5],
  [4.5, 9.0],
  [9.0, 9.0],
  [6.75, 12.5],
];

for (let i = 0; i < ENEMY_COUNT; i += 1) {
  const [offsetX, offsetZ] = ENEMY_CORNER_OFFSETS[i];
  const x = -ARENA_HALF_WIDTH + offsetX;
  const z = ARENA_HALF_DEPTH - offsetZ;
  const enemyTank = new Tank(AIPLAYER_SETTINGS, 'ai');
  enemyTank.setSpawnPoint(x, z, Math.atan2(-x, -z));
  scene.add(enemyTank.group);
  allTanks.push(enemyTank);
  // AI 坦克使用方块坦克 OBJ 模型
  const enemyModelTask = enemyTank.loadObjModel().catch((error: unknown) => {
    console.error('敌方坦克 OBJ 模型加载失败，继续使用占位模型：', error);
  });
  addLoadingTask('正在加载敌方坦克模型…', 1, enemyModelTask);
  const enemy: Enemy = {
    tank: enemyTank,
    name: `AI ${i + 1}`,
    targetCoin: null,
    path: null,
    pathIndex: 0,
    pathCoin: null,
    pathTimer: 0,
    fireCooldown: 0,
    retaliateTarget: null,
    retaliateTimer: 0,
    retargetTimer: 0,
    reverseTimer: 0,
    avoidTimer: 0,
    avoidTurn: 1,
    unstickTurn: 1,
    stuckTimer: 0,
    lastX: x,
    lastZ: z,
  };
  enemies.push(enemy);
  addTankLabel(enemyTank, enemy.name, false);
}

// 对局统计：统一记录每辆坦克的击杀、死亡、伤害与抗伤（结算界面展示）
const matchStats = new MatchStats();
for (const tank of allTanks) {
  matchStats.register(tank);
}

// ---------- 输入 ----------
const keys = new Set<string>();
const BLOCKED_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

window.addEventListener('keydown', (event) => {
  if (BLOCKED_KEYS.has(event.code)) {
    event.preventDefault();
  }
  keys.add(event.code);
});
window.addEventListener('keyup', (event) => {
  keys.delete(event.code);
});
window.addEventListener('blur', () => {
  keys.clear();
  resetMobileControls();
});

const pressed = (...codes: string[]): number => (codes.some((code) => keys.has(code)) ? 1 : 0);

// ---------- 手机模式：大范围虚拟摇杆 + 攻击按钮 ----------
const joystickZoneEl = document.getElementById('joystick-zone');
const joystickEl = document.getElementById('joystick');
const joystickKnobEl = document.getElementById('joystick-knob');
const attackBtnEl = document.getElementById('attack-btn');

const JOYSTICK_KNOB_RADIUS = 25;
let joystickPointerId: number | null = null;
let joystickOriginX = 0;
let joystickOriginY = 0;
let joystickX = 0;
let joystickY = 0;
let mobileAttackHeld = false;

/** 自动瞄准目标选择模式：距离最近 / 血量最少 */
type AimTargetMode = 'nearest' | 'lowest-hp';
let aimTargetMode: AimTargetMode = 'nearest';

/** 手指按下：摇杆底座移动到触点位置（拖动时底座跟随起点，松手后回到左下角默认位置） */
function beginJoystick(clientX: number, clientY: number): void {
  if (!joystickEl) {
    return;
  }
  const defaultCenterX = joystickEl.offsetLeft + joystickEl.offsetWidth / 2;
  const defaultCenterY = joystickEl.offsetTop + joystickEl.offsetHeight / 2;
  joystickOriginX = clientX;
  joystickOriginY = clientY;
  joystickEl.style.transform = `translate(${(clientX - defaultCenterX).toFixed(1)}px, ${(clientY - defaultCenterY).toFixed(1)}px)`;
  joystickX = 0;
  joystickY = 0;
  if (joystickKnobEl) {
    joystickKnobEl.style.transform = 'translate(0px, 0px)';
  }
}

function updateJoystickFromPointer(clientX: number, clientY: number): void {
  if (!joystickEl || !joystickKnobEl) {
    return;
  }
  const maxRadius = Math.max(
    24,
    joystickEl.offsetWidth / 2 - JOYSTICK_KNOB_RADIUS,
  );
  let dx = clientX - joystickOriginX;
  let dy = clientY - joystickOriginY;
  const dist = Math.hypot(dx, dy);
  if (dist > maxRadius) {
    dx = (dx / dist) * maxRadius;
    dy = (dy / dist) * maxRadius;
  }
  const nx = dx / maxRadius;
  const ny = dy / maxRadius;
  if (Math.hypot(nx, ny) < 0.12) {
    joystickX = 0;
    joystickY = 0;
  } else {
    joystickX = nx;
    joystickY = ny;
  }
  joystickKnobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
}

function resetJoystick(): void {
  joystickPointerId = null;
  joystickX = 0;
  joystickY = 0;
  joystickEl?.classList.remove('active');
  if (joystickEl) {
    // 清除拖动偏移，CSS 过渡会让底座平滑回到左下角默认位置
    joystickEl.style.transform = '';
  }
  if (joystickKnobEl) {
    // 旋钮回到默认中心
    joystickKnobEl.style.transform = 'translate(0px, 0px)';
  }
}

function resetMobileControls(): void {
  resetJoystick();
  mobileAttackHeld = false;
  attackBtnEl?.classList.remove('pressed');
}

if (joystickZoneEl) {
  joystickZoneEl.addEventListener('pointerdown', (event) => {
    if (!document.documentElement.classList.contains('is-mobile')) {
      return;
    }
    event.preventDefault();
    joystickPointerId = event.pointerId;
    joystickEl?.classList.add('active');
    joystickZoneEl.setPointerCapture(event.pointerId);
    beginJoystick(event.clientX, event.clientY);
  });
  joystickZoneEl.addEventListener('pointermove', (event) => {
    if (joystickPointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    updateJoystickFromPointer(event.clientX, event.clientY);
  });
  const endJoystick = (event: PointerEvent): void => {
    if (joystickPointerId !== event.pointerId) {
      return;
    }
    if (joystickZoneEl.hasPointerCapture(event.pointerId)) {
      joystickZoneEl.releasePointerCapture(event.pointerId);
    }
    resetJoystick();
  };
  joystickZoneEl.addEventListener('pointerup', endJoystick);
  joystickZoneEl.addEventListener('pointercancel', endJoystick);
  joystickZoneEl.addEventListener('lostpointercapture', () => {
    if (joystickPointerId !== null) {
      resetJoystick();
    }
  });
}

if (attackBtnEl) {
  attackBtnEl.addEventListener('pointerdown', (event) => {
    if (!document.documentElement.classList.contains('is-mobile')) {
      return;
    }
    event.preventDefault();
    mobileAttackHeld = true;
    attackBtnEl.classList.add('pressed');
    attackBtnEl.setPointerCapture(event.pointerId);
  });
  const endAttack = (event: PointerEvent): void => {
    if (attackBtnEl.hasPointerCapture(event.pointerId)) {
      attackBtnEl.releasePointerCapture(event.pointerId);
    }
    mobileAttackHeld = false;
    attackBtnEl.classList.remove('pressed');
  };
  attackBtnEl.addEventListener('pointerup', endAttack);
  attackBtnEl.addEventListener('pointercancel', endAttack);
  attackBtnEl.addEventListener('lostpointercapture', () => {
    mobileAttackHeld = false;
    attackBtnEl.classList.remove('pressed');
  });
}

// ---------- 固定俯视相机：滚轮缩放（以光标为锚点）+ 拖动平移 ----------
const cameraTarget = new THREE.Vector3(0, 0, 0);
const fitPoints: THREE.Vector3[] = [];

// 围墙外沿（底部与压顶）
const outerHalfW = ARENA_HALF_WIDTH + WALL_THICKNESS + 0.05;
const outerHalfD = ARENA_HALF_DEPTH + WALL_THICKNESS + 0.05;
for (const x of [-outerHalfW, outerHalfW]) {
  for (const z of [-outerHalfD, outerHalfD]) {
    fitPoints.push(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, WALL_HEIGHT + 0.12, z));
  }
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
let baseDistance = 40;
let cameraZoom = 1;
let focusX = 0;
let focusZ = 0;

function updateCameraProjection(): void {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}

function placeCamera(): void {
  const distance = baseDistance / cameraZoom;
  camera.position.set(
    focusX,
    Math.sin(CAMERA_ELEVATION) * distance,
    focusZ - Math.cos(CAMERA_ELEVATION) * distance,
  );
  cameraTarget.set(focusX, 0, focusZ);
  camera.lookAt(cameraTarget);
  camera.updateMatrixWorld(true);
}

function clampFocus(): void {
  // 缩放为 1 时回到战场中心；放大后可在战场范围内平移
  const t = Math.max(0, 1 - 1 / cameraZoom);
  focusX = THREE.MathUtils.clamp(focusX, -ARENA_HALF_WIDTH * t, ARENA_HALF_WIDTH * t);
  focusZ = THREE.MathUtils.clamp(focusZ, -ARENA_HALF_DEPTH * t, ARENA_HALF_DEPTH * t);
}

// 二分求最小相机距离，使整个战场（含围墙）落在画面内
function fitCamera(): void {
  updateCameraProjection();

  let low = 10;
  let high = 400;
  for (let i = 0; i < 32; i += 1) {
    const mid = (low + high) / 2;
    camera.position.set(
      0,
      Math.sin(CAMERA_ELEVATION) * mid,
      -Math.cos(CAMERA_ELEVATION) * mid,
    );
    cameraTarget.set(0, 0, 0);
    camera.lookAt(cameraTarget);
    camera.updateMatrixWorld(true);
    let fits = true;
    for (const corner of fitPoints) {
      const ndc = corner.clone().project(camera);
      if (Math.abs(ndc.x) > 0.93 || Math.abs(ndc.y) > 0.92) {
        fits = false;
        break;
      }
    }
    if (fits) {
      high = mid;
    } else {
      low = mid;
    }
  }
  baseDistance = high;
  clampFocus();
  placeCamera();
}

fitCamera();

// ---------- 手机模式跟随相机：镜头拉近并平滑跟随玩家 ----------
const MOBILE_FOLLOW_DISTANCE = 22;
const mobileLookTarget = new THREE.Vector3();
let mobileCameraReady = false;

function isMobileLayout(): boolean {
  return document.documentElement.classList.contains('is-mobile');
}

function updateMobileCamera(dt: number, snap = false): void {
  const pos = playerTank.group.position;
  // 注视点限制在战场内缩 4 格的范围，玩家贴边时不会露出过多场外
  const limitX = Math.max(2, ARENA_HALF_WIDTH - 4);
  const limitZ = Math.max(2, ARENA_HALF_DEPTH - 4);
  const tx = THREE.MathUtils.clamp(pos.x, -limitX, limitX);
  const tz = THREE.MathUtils.clamp(pos.z, -limitZ, limitZ);

  if (!mobileCameraReady || snap) {
    mobileLookTarget.set(tx, 0.9, tz);
    mobileCameraReady = true;
  } else {
    const alpha = 1 - Math.exp(-8 * dt);
    mobileLookTarget.x += (tx - mobileLookTarget.x) * alpha;
    mobileLookTarget.z += (tz - mobileLookTarget.z) * alpha;
    mobileLookTarget.y = 0.9;
  }

  camera.position.set(
    mobileLookTarget.x,
    mobileLookTarget.y + Math.sin(CAMERA_ELEVATION) * MOBILE_FOLLOW_DISTANCE,
    mobileLookTarget.z - Math.cos(CAMERA_ELEVATION) * MOBILE_FOLLOW_DISTANCE,
  );
  camera.lookAt(mobileLookTarget);
  camera.updateMatrixWorld(true);
}

// ---------- 滚轮缩放与拖动平移（桌面模式） ----------
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const pointerNdc = new THREE.Vector2();
const groundHit = new THREE.Vector3();

function groundPointAt(clientX: number, clientY: number): THREE.Vector3 | null {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointerNdc, camera);
  return raycaster.ray.intersectPlane(groundPlane, groundHit) ? groundHit : null;
}

const canvas = renderer.domElement;
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    if (isMobileLayout()) {
      return;
    }
    const before = groundPointAt(event.clientX, event.clientY)?.clone() ?? null;
    const previousZoom = cameraZoom;
    cameraZoom = THREE.MathUtils.clamp(
      previousZoom * Math.exp(-event.deltaY * 0.0015),
      MIN_ZOOM,
      MAX_ZOOM,
    );
    if (cameraZoom === previousZoom) {
      return;
    }
    if (before) {
      // 近似保持光标下的地面点停留在屏幕同一位置
      const ratio = previousZoom / cameraZoom;
      focusX = before.x - (before.x - focusX) * ratio;
      focusZ = before.z - (before.z - focusZ) * ratio;
    }
    clampFocus();
    placeCamera();
  },
  { passive: false },
);

let panPointerId: number | null = null;
let lastPanPoint: THREE.Vector3 | null = null;

canvas.addEventListener('pointerdown', (event) => {
  if (isMobileLayout()) {
    return;
  }
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return;
  }
  panPointerId = event.pointerId;
  canvas.setPointerCapture(event.pointerId);
  lastPanPoint = groundPointAt(event.clientX, event.clientY)?.clone() ?? null;
});

canvas.addEventListener('pointermove', (event) => {
  if (isMobileLayout()) {
    return;
  }
  if (event.pointerId !== panPointerId || !lastPanPoint || cameraZoom <= MIN_ZOOM) {
    return;
  }
  const current = groundPointAt(event.clientX, event.clientY);
  if (!current) {
    return;
  }
  focusX += lastPanPoint.x - current.x;
  focusZ += lastPanPoint.z - current.z;
  clampFocus();
  placeCamera();
  lastPanPoint = groundPointAt(event.clientX, event.clientY)?.clone() ?? null;
});

function endPan(event: PointerEvent): void {
  if (event.pointerId !== panPointerId) {
    return;
  }
  if (canvas.hasPointerCapture(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId);
  }
  panPointerId = null;
  lastPanPoint = null;
}
canvas.addEventListener('pointerup', endPan);
canvas.addEventListener('pointercancel', endPan);

// 桌面鼠标瞄准：记录鼠标在画布上的位置，每帧换算成地面瞄准点
let mouseAimActive = false;
let mouseAimClientX = 0;
let mouseAimClientY = 0;

canvas.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'touch' || isMobileLayout()) {
    return;
  }
  mouseAimActive = true;
  mouseAimClientX = event.clientX;
  mouseAimClientY = event.clientY;
});
canvas.addEventListener('pointerleave', () => {
  if (!isMobileLayout()) {
    mouseAimActive = false;
  }
});

// ---------- 炮弹与爆炸特效 ----------
interface Shell {
  mesh: THREE.Mesh;
  /** 水平速度（y 分量恒为 0） */
  velocity: THREE.Vector3;
  /** 竖直速度（与重力一起形成抛物线，射程末端落地） */
  vy: number;
  gravity: number;
  startX: number;
  startZ: number;
  maxRange: number;
  /** 安全兜底时间，防止炮弹永远不落地 */
  life: number;
  owner: Tank;
  damage: number;
}

const TANK_HIT_RADIUS = 1.9;

interface Burst {
  mesh: THREE.Mesh;
  age: number;
}

const shells: Shell[] = [];
const bursts: Burst[] = [];

const shellGeo = new THREE.SphereGeometry(0.17, 12, 12);
const shellMat = new THREE.MeshStandardMaterial({
  color: 0xffd166,
  emissive: 0xff8c1a,
  emissiveIntensity: 3,
  roughness: 0.4,
});
const burstGeo = new THREE.SphereGeometry(0.5, 16, 12);
const BURST_DURATION = 0.35;

// ---------- 粒子对象池（InstancedMesh）：击毁火焰 / 烟雾 / 落点尘土 ----------
interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  gravity: number;
  drag: number;
  r: number;
  g: number;
  b: number;
}

interface ParticleSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size: number;
  gravity: number;
  drag: number;
  r: number;
  g: number;
  b: number;
}

class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly items: Particle[] = [];
  private cursor = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
    private readonly mode: 'fire' | 'puff',
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    for (let i = 0; i < capacity; i += 1) {
      this.items.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0,
        size: 0,
        gravity: 0,
        drag: 0,
        r: 0,
        g: 0,
        b: 0,
      });
      this.mesh.setColorAt(i, this.tmpColor.setRGB(0, 0, 0));
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
    scene.add(this.mesh);
  }

  spawn(opts: ParticleSpawn): void {
    const count = this.items.length;
    let target: Particle | null = null;
    for (let n = 0; n < count; n += 1) {
      const index = (this.cursor + n) % count;
      if (!this.items[index].active) {
        target = this.items[index];
        this.cursor = (index + 1) % count;
        break;
      }
    }
    // 池满时覆盖光标处最旧的粒子
    if (!target) {
      target = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % count;
    }
    target.active = true;
    target.x = opts.x;
    target.y = opts.y;
    target.z = opts.z;
    target.vx = opts.vx;
    target.vy = opts.vy;
    target.vz = opts.vz;
    target.age = 0;
    target.life = opts.life;
    target.size = opts.size;
    target.gravity = opts.gravity;
    target.drag = opts.drag;
    target.r = opts.r;
    target.g = opts.g;
    target.b = opts.b;
  }

  update(dt: number): void {
    const dummy = this.dummy;
    for (let i = 0; i < this.items.length; i += 1) {
      const p = this.items[i];
      if (!p.active) {
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        dummy.position.set(0, -100, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        this.mesh.setMatrixAt(i, dummy.matrix);
        this.mesh.setColorAt(i, this.tmpColor.setRGB(0, 0, 0));
        continue;
      }
      const t = p.age / p.life;
      // 空气阻力 + 重力
      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vz *= damping;
      p.vy = p.vy * damping - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.05) {
        p.y = 0.05;
        p.vy = Math.abs(p.vy) * 0.25;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }

      let scale: number;
      let r = p.r;
      let g = p.g;
      let b = p.b;
      if (this.mode === 'fire') {
        // 火焰：保持高饱和橙黄色，逐渐冷却变红并收缩消失（普通混合避免叠加过曝成白色）
        const cool = t;
        scale = p.size * Math.pow(1 - t, 0.6);
        r *= 1 - 0.1 * cool;
        g *= 1 - 0.55 * cool;
        b *= 1 - 0.9 * cool;
      } else {
        // 烟团/尘土：先膨胀，末段收缩消失
        const grow = Math.min(1, t / 0.35);
        const shrink = t > 0.7 ? Math.max(0, (1 - t) / 0.3) : 1;
        scale = p.size * (0.5 + 0.9 * grow) * shrink;
        const shade = 0.85 + 0.15 * (1 - t);
        r *= shade;
        g *= shade;
        b *= shade;
      }
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.age * 1.7 + i, p.age * 1.1, i * 0.7);
      dummy.scale.setScalar(Math.max(0.0001, scale));
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
      this.tmpColor.setRGB(r, g, b);
      this.mesh.setColorAt(i, this.tmpColor);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }
}

const fireParticles = new ParticlePool(
  new THREE.IcosahedronGeometry(0.5, 0),
  new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    toneMapped: false,
  }),
  360,
  'fire',
);
const smokeParticles = new ParticlePool(
  new THREE.IcosahedronGeometry(0.5, 1),
  new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    toneMapped: false,
  }),
  200,
  'puff',
);
// 火焰画在烟雾之上，避免烟团把火球盖住
smokeParticles.mesh.renderOrder = 4;
fireParticles.mesh.renderOrder = 6;

// 火焰配色（十六进制按 sRGB 解释并自动转线性空间）：亮黄 → 琥珀 → 橙 → 橙红 → 红
const FIRE_PALETTE: Array<[number, number, number]> = [
  0xfff3b0, 0xffc04d, 0xff8a1f, 0xff5a14, 0xe0300c,
].map((hex) => {
  const color = new THREE.Color(hex);
  return [color.r, color.g, color.b] as [number, number, number];
});

/** 向四周喷射火焰/火星粒子 */
function spawnFireBurst(
  x: number,
  y: number,
  z: number,
  count: number,
  speedMin: number,
  speedMax: number,
  sizeMin: number,
  sizeMax: number,
  lifeMin: number,
  lifeMax: number,
  upBias: number,
): void {
  for (let i = 0; i < count; i += 1) {
    const theta = Math.random() * Math.PI * 2;
    const vertical = Math.random() * 2 - 1;
    const ring = Math.sqrt(Math.max(0, 1 - vertical * vertical));
    const speed = THREE.MathUtils.lerp(speedMin, speedMax, Math.random());
    const color = FIRE_PALETTE[Math.floor(Math.random() * FIRE_PALETTE.length)];
    fireParticles.spawn({
      x,
      y,
      z,
      vx: Math.cos(theta) * ring * speed,
      vy: (Math.abs(vertical) * 0.7 + upBias) * speed,
      vz: Math.sin(theta) * ring * speed,
      life: THREE.MathUtils.lerp(lifeMin, lifeMax, Math.random()),
      size: THREE.MathUtils.lerp(sizeMin, sizeMax, Math.random()),
      gravity: 16,
      drag: 1.6,
      r: color[0],
      g: color[1],
      b: color[2],
    });
  }
}

/** 喷出烟团或尘土（mode='puff' 粒子池） */
function spawnSmokePuffs(
  x: number,
  y: number,
  z: number,
  count: number,
  color: [number, number, number],
  speedMin: number,
  speedMax: number,
  sizeMin: number,
  sizeMax: number,
  lifeMin: number,
  lifeMax: number,
  rise: number,
  spread: number,
): void {
  for (let i = 0; i < count; i += 1) {
    const theta = Math.random() * Math.PI * 2;
    const speed = THREE.MathUtils.lerp(speedMin, speedMax, Math.random());
    const variation = 0.85 + Math.random() * 0.25;
    smokeParticles.spawn({
      x: x + (Math.random() - 0.5) * spread,
      y: y + (Math.random() - 0.5) * spread * 0.6,
      z: z + (Math.random() - 0.5) * spread,
      vx: Math.cos(theta) * speed,
      vy: rise * (0.6 + Math.random() * 0.8),
      vz: Math.sin(theta) * speed,
      life: THREE.MathUtils.lerp(lifeMin, lifeMax, Math.random()),
      size: THREE.MathUtils.lerp(sizeMin, sizeMax, Math.random()),
      gravity: -0.6,
      drag: 1.2,
      r: color[0] * variation,
      g: color[1] * variation,
      b: color[2] * variation,
    });
  }
}

// ---------- 地面冲击波圆环 ----------
interface Shockwave {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxScale: number;
  baseOpacity: number;
}

const shockwaves: Shockwave[] = [];
const shockwaveGeo = new THREE.RingGeometry(0.86, 1, 48);

function spawnShockwave(
  x: number,
  z: number,
  maxScale: number,
  duration: number,
  color = 0xffc266,
  baseOpacity = 0.9,
): void {
  const material = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: baseOpacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(shockwaveGeo, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.09, z);
  mesh.scale.setScalar(0.5);
  scene.add(mesh);
  shockwaves.push({ mesh, age: 0, duration, maxScale, baseOpacity });
}

function updateShockwaves(dt: number): void {
  for (let i = shockwaves.length - 1; i >= 0; i -= 1) {
    const wave = shockwaves[i];
    wave.age += dt;
    const t = wave.age / wave.duration;
    if (t >= 1) {
      scene.remove(wave.mesh);
      (wave.mesh.material as THREE.Material).dispose();
      shockwaves.splice(i, 1);
      continue;
    }
    const ease = 1 - Math.pow(1 - t, 2.2);
    wave.mesh.scale.setScalar(0.5 + (wave.maxScale - 0.5) * ease);
    (wave.mesh.material as THREE.MeshBasicMaterial).opacity =
      wave.baseOpacity * Math.pow(1 - t, 1.6);
  }
}

// ---------- 炮口火光 ----------
interface MuzzleFlash {
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
  light: THREE.PointLight;
  age: number;
  life: number;
}

const muzzleFlashes: MuzzleFlash[] = [];
const MUZZLE_FLASH_DURATION = 0.09;
const muzzleConeGeo = new THREE.ConeGeometry(0.3, 1.1, 8, 1, true);
muzzleConeGeo.rotateX(Math.PI / 2);
muzzleConeGeo.translate(0, 0, 0.55);
const muzzleCoreGeo = new THREE.IcosahedronGeometry(0.24, 0);
const muzzleLookTarget = new THREE.Vector3();

function spawnMuzzleFlash(position: THREE.Vector3, direction: THREE.Vector3): void {
  const material = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const group = new THREE.Group();
  group.position.copy(position);
  muzzleLookTarget.copy(position).add(direction);
  group.lookAt(muzzleLookTarget);
  const cone = new THREE.Mesh(muzzleConeGeo, material);
  const core = new THREE.Mesh(muzzleCoreGeo, material);
  core.position.z = 0.12;
  core.scale.set(1.1, 1.1, 1.7);
  group.add(cone, core);
  const light = new THREE.PointLight(0xffb45c, 26, 7, 2);
  light.position.copy(position);
  scene.add(group, light);
  muzzleFlashes.push({ group, material, light, age: 0, life: MUZZLE_FLASH_DURATION });
}

function updateMuzzleFlashes(dt: number): void {
  for (let i = muzzleFlashes.length - 1; i >= 0; i -= 1) {
    const flash = muzzleFlashes[i];
    flash.age += dt;
    const t = flash.age / flash.life;
    if (t >= 1) {
      scene.remove(flash.group, flash.light);
      flash.material.dispose();
      muzzleFlashes.splice(i, 1);
      continue;
    }
    flash.group.scale.setScalar(0.75 + t * 0.9);
    flash.material.opacity = 0.95 * (1 - t) * (1 - t);
    flash.light.intensity = 26 * (1 - t);
  }
}

/** 坦克击毁爆炸：火球 + 二次爆点 + 黑烟 + 火星 + 地面冲击波 */
function spawnTankExplosion(position: THREE.Vector3): void {
  const x = position.x;
  const z = position.z;
  spawnShockwave(x, z, 6.6, 0.44, 0xff9a3c, 0.8);
  // 主火球
  spawnFireBurst(x, 1.1, z, 28, 3, 10, 0.5, 1.1, 0.4, 0.85, 0.25);
  // 二次爆点，让爆炸范围更饱满
  for (let i = 0; i < 3; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 0.5 + Math.random() * 0.9;
    spawnFireBurst(
      x + Math.cos(angle) * radius,
      0.8 + Math.random() * 0.7,
      z + Math.sin(angle) * radius,
      8,
      2,
      6,
      0.32,
      0.65,
      0.3,
      0.65,
      0.2,
    );
  }
  // 黑烟（比火焰升得更高、更慢消散）
  spawnSmokePuffs(x, 1.3, z, 12, [0.025, 0.025, 0.032], 0.8, 2.4, 0.7, 1.4, 0.8, 1.4, 1.6, 1.2);
  // 高速飞溅的亮色火星
  spawnFireBurst(x, 1.4, z, 20, 8, 16, 0.1, 0.22, 0.25, 0.5, 0.5);
}

/** 炮弹射程耗尽落地：扬尘 + 小冲击波，不造成伤害 */
function spawnLandingDust(position: THREE.Vector3): void {
  const x = THREE.MathUtils.clamp(
    position.x,
    -ARENA_HALF_WIDTH + 0.2,
    ARENA_HALF_WIDTH - 0.2,
  );
  const z = THREE.MathUtils.clamp(
    position.z,
    -ARENA_HALF_DEPTH + 0.2,
    ARENA_HALF_DEPTH - 0.2,
  );
  spawnShockwave(x, z, 1.8, 0.3, 0xffcf9a, 0.5);
  spawnSmokePuffs(x, 0.25, z, 10, [0.42, 0.32, 0.2], 1, 2.8, 0.35, 0.7, 0.35, 0.65, 0.6, 0.35);
  spawnFireBurst(x, 0.25, z, 4, 1.5, 3.5, 0.12, 0.24, 0.18, 0.3, 0.3);
}

/** 炮弹命中坦克/障碍/围墙时的火星 */
function spawnImpactSparks(position: THREE.Vector3, count: number): void {
  spawnFireBurst(position.x, Math.max(0.4, position.y), position.z, count, 2.5, 7, 0.16, 0.34, 0.18, 0.38, 0.35);
}

function fireShell(owner: Tank = playerTank): void {
  const shot = owner.fire();
  const mesh = new THREE.Mesh(shellGeo, shellMat);
  mesh.position.copy(shot.origin);
  mesh.castShadow = true;
  scene.add(mesh);

  // 水平方向匀速飞行；竖直方向做抛物线，使炮弹在最大射程处恰好落地
  const horizontal = shot.direction.clone();
  horizontal.y = 0;
  if (horizontal.lengthSq() < 1e-6) {
    horizontal.set(0, 0, 1);
  }
  horizontal.normalize().multiplyScalar(COMBAT_CONFIG.SHELL_SPEED);
  const maxRange = COMBAT_CONFIG.SHELL_RANGE;
  const flightTime = maxRange / COMBAT_CONFIG.SHELL_SPEED;
  const gravity = COMBAT_CONFIG.SHELL_GRAVITY;
  const startY = Math.max(0.6, shot.origin.y);
  // y(T) = y0 + vy*T - 0.5*g*T^2 = 0  =>  vy = (0.5*g*T^2 - y0) / T
  const vy = (0.5 * gravity * flightTime * flightTime - startY) / flightTime;

  shells.push({
    mesh,
    velocity: horizontal,
    vy,
    gravity,
    startX: shot.origin.x,
    startZ: shot.origin.z,
    maxRange,
    life: flightTime + 0.5,
    owner,
    damage: owner.damage,
  });

  spawnMuzzleFlash(shot.origin, shot.direction);
  // 开火音效：玩家与 AI 共用同一音效（AI 音量略低），同一音效可多声部叠加
  soundManager.play('fire', { volume: owner === playerTank ? 1 : 0.55 });
}

function spawnBurst(position: THREE.Vector3): void {
  const material = new THREE.MeshBasicMaterial({
    color: 0xffb347,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(burstGeo, material);
  mesh.position.copy(position);
  scene.add(mesh);
  bursts.push({ mesh, age: 0 });
}

// 点到地形障碍 AABB 的水平距离
function distanceToBoxXZ(x: number, z: number, box: THREE.Box3): number {
  const nearestX = THREE.MathUtils.clamp(x, box.min.x, box.max.x);
  const nearestZ = THREE.MathUtils.clamp(z, box.min.z, box.max.z);
  return Math.hypot(x - nearestX, z - nearestZ);
}

// 坦克与地形障碍（石墙/木箱）的 2D 圆形碰撞检测
function hitsObstacle(position: THREE.Vector3): boolean {
  return terrain.collidesTank(position.x, position.z);
}

const TANK_SEPARATION = 3.1;

// 坦克之间的圆形碰撞检测（只阻挡移动，不做攻击）
function hitsOtherTank(self: Tank, position: THREE.Vector3): boolean {
  for (const other of allTanks) {
    if (other === self || !other.isAlive) {
      continue;
    }
    const dx = position.x - other.group.position.x;
    const dz = position.z - other.group.position.z;
    if (dx * dx + dz * dz < TANK_SEPARATION * TANK_SEPARATION) {
      return true;
    }
  }
  return false;
}

// ---------- 金币 ----------
const COIN_COUNT = 8;
const COIN_PICKUP_RADIUS = 2.2;
const COIN_RESPAWN_DELAY = 1.5;

interface Coin {
  group: THREE.Group;
  active: boolean;
  respawnTimer: number;
  x: number;
  z: number;
  phase: number;
}

const coins: Coin[] = [];
const coinBodyGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.16, 24);
coinBodyGeo.rotateX(Math.PI / 2);
const coinRimGeo = new THREE.TorusGeometry(0.56, 0.07, 10, 28);
const coinBodyMat = new THREE.MeshStandardMaterial({
  color: 0xffcf3f,
  emissive: 0xcc7a00,
  emissiveIntensity: 0.55,
  metalness: 0.7,
  roughness: 0.28,
});
const coinRimMat = new THREE.MeshStandardMaterial({
  color: 0xfff2b0,
  emissive: 0xffb300,
  emissiveIntensity: 0.5,
  metalness: 0.8,
  roughness: 0.2,
});

for (let i = 0; i < COIN_COUNT; i += 1) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(coinBodyGeo, coinBodyMat);
  body.castShadow = true;
  group.add(body);
  const rim = new THREE.Mesh(coinRimGeo, coinRimMat);
  rim.castShadow = true;
  group.add(rim);
  group.visible = false;
  scene.add(group);
  coins.push({
    group,
    active: false,
    respawnTimer: 0,
    x: 0,
    z: 0,
    phase: i * 1.3,
  });
}

const leaderboardEl = document.getElementById('leaderboard');
const playerTeamCoinsEl = document.getElementById('player-team-coins');
const aiTeamCoinsEl = document.getElementById('ai-team-coins');
const timerEl = document.getElementById('game-timer');
const fpsEl = document.getElementById('fps-value');
const frameTimeEl = document.getElementById('frame-time-value');
const detailPanelEl = document.getElementById('tank-detail');
const respawnToastEl = document.getElementById('respawn-toast');
const gameOverEl = document.getElementById('game-over');
const gameOverTitleEl = document.getElementById('game-over-title');
const gameOverResultEl = document.getElementById('game-over-result');
const gameOverReasonEl = document.getElementById('game-over-reason');
const gameOverStatsEl = document.getElementById('game-over-stats');
const gameOverRestartEl = document.getElementById('game-over-restart');
const maxLevelWarningEl = document.getElementById('max-level-warning');
const defeatBannerEl = document.getElementById('defeat-banner');
const settingsToggleEl = document.getElementById('settings-toggle');
const settingsPanelEl = document.getElementById('settings-panel');
const settingsCloseEl = document.getElementById('settings-close');
const aimOptionEls = document.querySelectorAll<HTMLButtonElement>('.settings-option');
let settingsOpen = false;

let gameOver = false;

let selectedTankName: string | null = null;
let elapsedTime = 0;
let lastTimerSecond = -1;
let fpsFrames = 0;
let fpsElapsed = 0;

/** 统计并刷新 FPS 与帧时间（约每 0.4 秒更新一次） */
function updatePerformanceStats(rawDt: number): void {
  if (!Number.isFinite(rawDt) || rawDt <= 0) {
    return;
  }
  // 切后台/卡顿超过 1 秒的帧不计入平均
  if (rawDt > 1) {
    fpsFrames = 0;
    fpsElapsed = 0;
    return;
  }
  fpsFrames += 1;
  fpsElapsed += rawDt;
  if (fpsElapsed >= 0.4) {
    const fps = fpsFrames / fpsElapsed;
    const frameMs = (fpsElapsed / fpsFrames) * 1000;
    if (fpsEl) {
      fpsEl.textContent = String(Math.round(fps));
    }
    if (frameTimeEl) {
      frameTimeEl.textContent = frameMs.toFixed(1);
    }
    fpsFrames = 0;
    fpsElapsed = 0;
  }
}

function updateGameTimer(dt: number): void {
  elapsedTime += dt;
  const currentSecond = Math.floor(elapsedTime);
  if (currentSecond === lastTimerSecond) {
    return;
  }
  lastTimerSecond = currentSecond;
  if (!timerEl) {
    return;
  }
  const h = Math.floor(currentSecond / 3600);
  const m = Math.floor((currentSecond % 3600) / 60);
  const s = currentSecond % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  timerEl.textContent = h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function healthColor(ratio: number): string {
  if (ratio > 0.6) {
    return '#5ee08a';
  }
  if (ratio > 0.3) {
    return '#ffd166';
  }
  return '#ff5a6e';
}

function healthPercent(tank: Tank): number {
  if (tank.maxHp <= 0) {
    return 0;
  }
  return THREE.MathUtils.clamp(tank.hp / tank.maxHp, 0, 1) * 100;
}

function updateTankHud(): void {
  // 队伍金币合计（玩家单人一队；5 辆 AI 同属 AI 队）
  let playerTeamCoins = 0;
  let aiTeamCoins = 0;
  for (const tank of allTanks) {
    if (tank.team === 'player') {
      playerTeamCoins += tank.coins;
    } else {
      aiTeamCoins += tank.coins;
    }
  }
  if (playerTeamCoinsEl) {
    playerTeamCoinsEl.textContent = String(playerTeamCoins);
  }
  if (aiTeamCoinsEl) {
    aiTeamCoinsEl.textContent = String(aiTeamCoins);
  }

  // 敌方全员满级警示条：此时玩家一旦阵亡，对局立即结束（AI 队获胜）
  if (maxLevelWarningEl) {
    maxLevelWarningEl.hidden = !(
      !gameOver &&
      playerTank.isAlive &&
      areAllEnemiesMaxLevel()
    );
  }

  // 每辆坦克头顶：等级 + 带刻度血条（不显示金币数量，金币通过吃金币时的上浮提示反馈）
  for (const label of tankLabels) {
    const tank = label.tank;
    const percent = healthPercent(tank);
    label.levelEl.textContent = `Lv.${tank.level}`;
    if (label.regenEl) {
      label.regenEl.textContent = `+${tank.regen}/s`;
    }
    label.hpFillEl.style.width = `${percent.toFixed(1)}%`;
    label.hpFillEl.style.backgroundColor = healthColor(percent / 100);
  }

  // 右上角状态榜：按等级从高到低自动排序，同级按升级进度排序
  if (!leaderboardEl) {
    return;
  }
  const entries = tankLabels.map((label) => {
    const tank = label.tank;
    const progress = tank.isMaxLevel ? 1 : tank.exp / tank.expToNext;
    return { label, tank, progress };
  });
  entries.sort(
    (a, b) =>
      b.tank.level - a.tank.level ||
      b.progress - a.progress ||
      Number(b.label.isPlayer) - Number(a.label.isPlayer) ||
      a.label.name.localeCompare(b.label.name),
  );

  leaderboardEl.innerHTML = entries
    .map((entry, index) => {
      const { label, tank } = entry;
      const percent = healthPercent(tank);
      const expText = tank.isMaxLevel
        ? '已满级'
        : `${Math.floor(tank.exp)} / ${tank.expToNext}`;
      const alive = tank.isAlive;
      const footHtml = alive
        ? `<span>击杀 ${tank.kills} · 经验 ${expText}</span><span class="coin-wallet">金币 ${tank.coins}</span>`
        : tank.eliminated
          ? `<span>击杀 ${tank.kills} · 已淘汰</span><span class="eliminated-text">满级不再复活</span>`
          : `<span>击杀 ${tank.kills} · 已击毁</span><span class="respawn-count" data-respawn="${label.name}">${tank.respawnTimer.toFixed(1)}s 后复活</span>`;
      return `
        <li class="${label.isPlayer ? 'is-player' : ''}${label.name === selectedTankName ? ' is-selected' : ''}${alive ? '' : ' is-dead'}" data-tank="${label.name}" title="点击查看详细信息">
          <div class="row-head">
            <span class="rank">${index + 1}</span>
            <span class="name">${label.name}</span>
            <span class="level-tag">Lv.${tank.level}</span>
            <span class="hp-text">${Math.ceil(tank.hp)}/${tank.maxHp}</span>
          </div>
          <div class="tick-bar">
            <div class="tick-fill" style="width:${percent.toFixed(1)}%;background-color:${healthColor(percent / 100)}"></div>
            <div class="tick-marks"></div>
          </div>
          <div class="row-foot">
            ${footHtml}
          </div>
        </li>`;
    })
    .join('');

  // 选中坦克的属性随等级/经验/金币变化实时刷新
  renderTankDetail();
}

/**
 * 只同步生命值相关的 DOM（血条宽度/颜色、血量文字、详情面板血量），
 * 不重建列表；用于回血 buff 等每帧连续变化的血量，避免频繁重排列表影响点击。
 */
function syncTankHealthHud(): void {
  for (const label of tankLabels) {
    const tank = label.tank;
    const percent = healthPercent(tank);
    label.hpFillEl.style.width = `${percent.toFixed(1)}%`;
    label.hpFillEl.style.backgroundColor = healthColor(percent / 100);
  }
  if (leaderboardEl) {
    for (const label of tankLabels) {
      const row = leaderboardEl.querySelector<HTMLElement>(
        `li[data-tank="${label.name}"]`,
      );
      if (!row) {
        continue;
      }
      const tank = label.tank;
      const percent = healthPercent(tank);
      const hpTextEl = row.querySelector<HTMLElement>('.hp-text');
      const fillEl = row.querySelector<HTMLElement>('.tick-fill');
      if (hpTextEl) {
        hpTextEl.textContent = `${Math.ceil(tank.hp)}/${tank.maxHp}`;
      }
      if (fillEl) {
        fillEl.style.width = `${percent.toFixed(1)}%`;
        fillEl.style.backgroundColor = healthColor(percent / 100);
      }
    }
  }
  if (detailPanelEl && !detailPanelEl.hidden) {
    const label = tankLabels.find((item) => item.name === selectedTankName);
    if (label) {
      const tank = label.tank;
      const percent = healthPercent(tank);
      const hpTextEl = detailPanelEl.querySelector<HTMLElement>('.detail-hp-text');
      const fillEl = detailPanelEl.querySelector<HTMLElement>(
        '.detail-hp-bar .tick-fill',
      );
      if (hpTextEl) {
        hpTextEl.textContent = `生命 ${Math.ceil(tank.hp)} / ${tank.maxHp}`;
      }
      if (fillEl) {
        fillEl.style.width = `${percent.toFixed(1)}%`;
        fillEl.style.backgroundColor = healthColor(percent / 100);
      }
    }
  }
}

/** 复活倒计时文本刷新（只改文字，不重建列表，避免影响点击） */
function updateRespawnCountdowns(): void {
  for (const el of document.querySelectorAll<HTMLElement>('.respawn-count')) {
    const name = el.dataset.respawn;
    const label = tankLabels.find((item) => item.name === name);
    if (label) {
      el.textContent = `${Math.max(0, label.tank.respawnTimer).toFixed(1)}s 后复活`;
    }
  }
  const detailChip = document.querySelector<HTMLElement>('.detail-respawn-chip');
  if (detailChip) {
    const label = tankLabels.find((item) => item.name === selectedTankName);
    if (label) {
      detailChip.textContent = `复活中 ${Math.max(0, label.tank.respawnTimer).toFixed(1)}s`;
    }
  }
  if (respawnToastEl) {
    if (!playerTank.isAlive) {
      respawnToastEl.hidden = false;
      respawnToastEl.textContent = playerTank.eliminated
        ? '坦克已被击毁 · 已满级，不再复活'
        : `坦克已被击毁 · ${Math.max(0, playerTank.respawnTimer).toFixed(1)} 秒后复活`;
    } else {
      respawnToastEl.hidden = true;
    }
  }
}

function anyTankRespawning(): boolean {
  return allTanks.some(
    (tank) => !tank.isAlive && !tank.eliminated && tank.respawnTimer > 0,
  );
}

/**
 * 敌方（AI 队）是否所有坦克都达到满级（Lv.10）。
 * 等级不随阵亡/复活变化；已淘汰的 AI 必然是满级。
 */
function areAllEnemiesMaxLevel(): boolean {
  return enemies.length > 0 && enemies.every((enemy) => enemy.tank.isMaxLevel);
}

/** 某一方是否已被全部消灭（没有存活坦克，也没有等待复活的坦克） */
function isTeamDefeated(team: 'player' | 'ai'): boolean {
  let hasMember = false;
  for (const tank of allTanks) {
    if (tank.team !== team) {
      continue;
    }
    hasMember = true;
    if (tank.isAlive || (!tank.eliminated && tank.respawnTimer > 0)) {
      return false;
    }
  }
  return hasMember;
}

/** 渲染结算面板的汇总与每辆坦克统计列表（击杀 / 死亡 / 伤害 / 抗伤） */
function renderGameOverStats(): void {
  if (!gameOverStatsEl) {
    return;
  }
  const nameOf = (tank: Tank): string =>
    tankLabels.find((item) => item.tank === tank)?.name ??
    (tank === playerTank ? '玩家' : 'AI');

  // 排序：击杀多者在前 → 伤害高者在前 → 死亡少者在前 → 玩家优先 → 名称
  const entries = matchStats.getEntries(allTanks).sort(
    (a, b) =>
      b.stats.kills - a.stats.kills ||
      b.stats.damageDealt - a.stats.damageDealt ||
      a.stats.deaths - b.stats.deaths ||
      Number(b.tank === playerTank) - Number(a.tank === playerTank) ||
      nameOf(a.tank).localeCompare(nameOf(b.tank)),
  );

  const rows = entries
    .map(({ tank, stats }) => {
      const isPlayer = tank === playerTank;
      return `
        <tr class="game-over-row${isPlayer ? ' is-player' : ''}" data-tank="${nameOf(tank)}">
          <td class="col-name">
            <i class="stat-team-dot ${isPlayer ? 'player' : 'ai'}"></i>
            <span class="stat-name">${nameOf(tank)}</span>
            <span class="stat-level">Lv.${tank.level}</span>
          </td>
          <td class="num-kills">${stats.kills}</td>
          <td class="num-deaths">${stats.deaths}</td>
          <td class="num-dealt">${stats.damageDealt}</td>
          <td class="num-taken">${stats.damageTaken}</td>
        </tr>`;
    })
    .join('');

  const timeText = timerEl?.textContent ?? '00:00';
  const aiAlive = enemies.filter((enemy) => enemy.tank.isAlive).length;

  gameOverStatsEl.innerHTML = `
    <div class="game-over-summary">对局时间 ${timeText} · 玩家金币 ${playerTank.coins} · AI 存活 ${aiAlive}</div>
    <table class="game-over-table" aria-label="对局结算统计">
      <thead>
        <tr>
          <th class="col-name">坦克</th>
          <th>击杀</th>
          <th>死亡</th>
          <th>伤害</th>
          <th>抗伤</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="game-over-note">伤害 = 命中敌方坦克造成的实际伤害 · 抗伤 = 被敌方炮弹命中承受的实际伤害</div>`;
}

/** 弹出结算面板（胜负共用同一套面板与统计列表，仅通过 is-defeat 切换标题配色） */
function revealGameOverPanel(playerWon: boolean, reason: string): void {
  if (defeatBannerEl) {
    defeatBannerEl.hidden = true;
  }
  if (gameOverTitleEl) {
    gameOverTitleEl.textContent = playerWon ? '胜利' : '失败';
  }
  if (gameOverResultEl) {
    gameOverResultEl.textContent = playerWon ? '玩家队获胜！' : 'AI 队获胜！';
  }
  if (gameOverReasonEl) {
    gameOverReasonEl.textContent = reason;
  }
  // 先确保结算弹窗显示，再渲染统计列表：即使统计渲染出现异常也不会挡住结算界面
  if (gameOverEl) {
    gameOverEl.classList.toggle('is-defeat', !playerWon);
    gameOverEl.hidden = false;
  }
  try {
    renderGameOverStats();
  } catch (error) {
    console.error('结算统计渲染失败：', error);
  }
}

function showGameOver(team: 'player' | 'ai', reason: string): void {
  if (gameOver) {
    return;
  }
  // 立即冻结对局（主循环仍会继续播放击毁粒子、飘字等视觉特效）
  gameOver = true;
  resetMobileControls();
  aimMarker.visible = false;
  // 结束瞬间收起黄色提醒条与复活飘条
  if (maxLevelWarningEl) {
    maxLevelWarningEl.hidden = true;
  }
  if (respawnToastEl) {
    respawnToastEl.hidden = true;
  }

  const playerWon = team === 'player';
  if (playerWon) {
    // 胜利：直接弹出结算面板
    revealGameOverPanel(true, reason);
    return;
  }

  // 失败：先弹出红色阵亡提示“玩家阵亡 · 本局失败”，停留 DEFEAT_SETTLEMENT_DELAY 秒后
  // 再弹出失败结算面板（期间对局已冻结，只播放击毁特效）
  if (defeatBannerEl) {
    defeatBannerEl.hidden = true;
    // 重置弹出动画，保证每次失败都能重新播放
    void defeatBannerEl.offsetWidth;
    defeatBannerEl.hidden = false;
  }
  window.setTimeout(
    () => {
      revealGameOverPanel(false, reason);
    },
    Math.max(0, COMBAT_CONFIG.DEFEAT_SETTLEMENT_DELAY * 1000),
  );
}

function checkGameOver(): void {
  if (gameOver) {
    return;
  }
  // 1. 玩家队获胜：AI 队所有坦克均已淘汰 / 无存活且无等待复活
  if (isTeamDefeated('ai')) {
    showGameOver('player', 'AI 队 5 辆坦克全部淘汰');
    return;
  }
  // 2. AI 队获胜：玩家（单人成队）已无存活且无等待复活（满级被击毁淘汰）
  if (isTeamDefeated('player')) {
    showGameOver('ai', '玩家满级被击毁 · 不再复活');
    return;
  }
  // 3. AI 队获胜（新增规则）：敌方所有坦克都满级时，玩家一旦阵亡立即结束对局，
  //    即使玩家未满级、原本还有复活倒计时
  if (!playerTank.isAlive && areAllEnemiesMaxLevel()) {
    showGameOver('ai', '敌方全员满级 · 玩家阵亡本局结束');
  }
}

gameOverRestartEl?.addEventListener('click', () => {
  window.location.reload();
});

// ---------- 点击右侧列表查看坦克详细信息 ----------
function positionDetailPanel(): void {
  if (!detailPanelEl || !leaderboardEl || selectedTankName === null) {
    return;
  }
  const rows = leaderboardEl.querySelectorAll<HTMLElement>('li[data-tank]');
  const row = [...rows].find((item) => item.dataset.tank === selectedTankName);
  if (!row) {
    return;
  }
  const rect = row.getBoundingClientRect();
  const panelHeight = detailPanelEl.offsetHeight || 250;
  const top = THREE.MathUtils.clamp(
    rect.top - 8,
    12,
    Math.max(12, window.innerHeight - panelHeight - 12),
  );
  detailPanelEl.style.top = `${Math.round(top)}px`;
}

function renderTankDetail(): void {
  if (!detailPanelEl) {
    return;
  }
  const label = tankLabels.find((item) => item.name === selectedTankName);
  if (!label) {
    detailPanelEl.hidden = true;
    detailPanelEl.innerHTML = '';
    return;
  }

  const tank = label.tank;
  const hpPct = healthPercent(tank);
  const expPct = tank.isMaxLevel
    ? 100
    : THREE.MathUtils.clamp((tank.exp / tank.expToNext) * 100, 0, 100);
  const expText = tank.isMaxLevel
    ? '已满级'
    : `${Math.floor(tank.exp)} / ${tank.expToNext}`;
  const isPlayerTeam = tank.team === 'player';

  detailPanelEl.hidden = false;
  detailPanelEl.innerHTML = `
    <div class="detail-head">
      <div class="detail-title">
        <span class="detail-name">${label.name}</span>
        <span class="team-tag ${isPlayerTeam ? 'player' : 'ai'}">${isPlayerTeam ? '玩家队' : 'AI 队'}</span>
      </div>
      <button type="button" class="detail-close" data-close-detail aria-label="关闭详情">×</button>
    </div>
    <div class="detail-level-row">
      <span class="detail-tags">
        <span class="level-tag">Lv.${tank.level}</span>
        ${tank.regen > 0 ? `<span class="buff-chip">回血 ${tank.regen}/s</span>` : ''}
        ${tank.isAlive && tank.hidden ? '<span class="hidden-chip">隐蔽中</span>' : ''}
        ${!tank.isAlive ? (tank.eliminated ? '<span class="respawn-chip detail-eliminated-chip">已淘汰</span>' : `<span class="respawn-chip detail-respawn-chip">复活中 ${tank.respawnTimer.toFixed(1)}s</span>`) : ''}
      </span>
      <span class="detail-hp-text">生命 ${Math.ceil(tank.hp)} / ${tank.maxHp}</span>
    </div>
    <div class="tick-bar detail-hp-bar">
      <div class="tick-fill" style="width:${hpPct.toFixed(1)}%;background-color:${healthColor(hpPct / 100)}"></div>
      <div class="tick-marks"></div>
    </div>
    <div class="detail-stats">
      <div class="stat-cell attack">
        <span class="stat-label">攻击</span>
        <span class="stat-value">${tank.damage}</span>
      </div>
      <div class="stat-cell armor">
        <span class="stat-label">护甲</span>
        <span class="stat-value">${tank.armor}</span>
      </div>
      <div class="stat-cell speed">
        <span class="stat-label">移动速度</span>
        <span class="stat-value">${tank.speed.toFixed(2)}×<small>${(MOVE_SPEED * tank.speed).toFixed(1)}</small></span>
      </div>
      <div class="stat-cell wallet">
        <span class="stat-label">金币</span>
        <span class="stat-value">${tank.coins}</span>
      </div>
    </div>
    <div class="detail-exp">
      <div class="detail-exp-head"><span>升级经验</span><span>${expText}</span></div>
      <div class="exp-bar"><div class="exp-fill" style="width:${expPct.toFixed(1)}%"></div></div>
    </div>
    <div class="detail-bounty">
      <span>击杀 <b>${tank.kills}</b></span>
      <span>连续阵亡 <b>${tank.deathStreak}</b> 次</span>
      <span title="击败敌人累积的悬赏，被击毁时由击杀者额外获得">自身赏金 <b>${tank.bounty}</b> / ${COMBAT_CONFIG.KILL_BOUNTY_MAX}</span>
      <span title="基础赏金 ${getKillBountyCoins(tank.deathStreak + 1)} + 自身赏金 ${tank.bounty}">下次赏金 <b>${getKillBountyCoins(tank.deathStreak + 1) + tank.bounty}</b> 金币</span>
    </div>
    <div class="detail-team-note">${
      isPlayerTeam
        ? '玩家单人成队：吃金币的金币与经验只归自己'
        : 'AI 队 5 辆同队：任意一辆吃金币，其余 4 辆各得 +1 金币 / +10 经验'
    }</div>
  `;
  positionDetailPanel();
}

function refreshTankSelection(): void {
  if (leaderboardEl) {
    for (const row of leaderboardEl.querySelectorAll<HTMLElement>('li[data-tank]')) {
      row.classList.toggle('is-selected', row.dataset.tank === selectedTankName);
    }
  }
  renderTankDetail();
}

leaderboardEl?.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;
  const row = target?.closest<HTMLElement>('li[data-tank]');
  if (!row) {
    return;
  }
  const name = row.dataset.tank ?? null;
  // 再次点击同一行可收起详情
  selectedTankName = selectedTankName === name ? null : name;
  // 打开坦克详情时收起设置弹窗
  setSettingsOpen(false);
  refreshTankSelection();
});

detailPanelEl?.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest('[data-close-detail]')) {
    selectedTankName = null;
    refreshTankSelection();
  }
});

window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && selectedTankName !== null) {
    selectedTankName = null;
    refreshTankSelection();
  }
});

// ---------- 手机模式：右侧等级排行默认折叠，点击标题展开/收起 ----------
const leaderboardPanelEl = document.getElementById('leaderboard-panel');
const leaderboardToggleEl = document.getElementById('leaderboard-toggle');

let mobileMode = false;
let leaderboardCollapsed = false;

function applyLeaderboardCollapse(collapsed: boolean): void {
  leaderboardCollapsed = collapsed;
  leaderboardPanelEl?.classList.toggle('collapsed', collapsed);
  leaderboardToggleEl?.setAttribute('aria-expanded', String(!collapsed));
  if (collapsed && selectedTankName !== null) {
    // 折叠列表时一并收起坦克详情
    selectedTankName = null;
    refreshTankSelection();
  }
  if (settingsOpen) {
    positionSettingsPanel();
  }
}

function syncDeviceMode(collapseIfMobile = false): void {
  const nextMobile = isMobileMode();
  document.documentElement.classList.toggle('is-mobile', nextMobile);
  document.documentElement.classList.toggle('is-touch', isTouchDevice());

  const changed = nextMobile !== mobileMode;
  mobileMode = nextMobile;
  if (changed) {
    resetMobileControls();
    if (mobileMode) {
      // 进入手机模式：下一帧直接拉近镜头并对准玩家
      mobileCameraReady = false;
    } else {
      // 回到桌面模式：恢复全景/手动缩放相机
      clampFocus();
      placeCamera();
    }
  }

  if (!mobileMode) {
    // 桌面/非手机模式：列表始终保持展开
    applyLeaderboardCollapse(false);
  } else if (changed || collapseIfMobile) {
    // 进入手机模式时默认折叠
    applyLeaderboardCollapse(true);
  }
}

syncDeviceMode(true);

// ---------- PC 端控制台测试命令 ----------
// 在浏览器开发者工具控制台输入 maxAiLevel()，即可把 5 辆 AI 全部升到 Lv.10，
// 方便快速测试“敌方全员满级 · 玩家阵亡即结束”和失败结算界面（仅 PC 模式注册）
if (!mobileMode) {
  (
    window as typeof window & { maxAiLevel?: () => string }
  ).maxAiLevel = (): string => {
    for (const enemy of enemies) {
      const tank = enemy.tank;
      let leveled = false;
      while (!tank.isMaxLevel) {
        const need = Math.max(1, tank.expToNext - tank.exp);
        if (!tank.gainExp(need)) {
          break;
        }
        leveled = true;
      }
      if (leveled) {
        pulseLevelUp(tank);
      }
    }
    updateTankHud();
    return '已将所有 AI 升到 Lv.10：敌方全员满级，玩家阵亡即结束';
  };
}

leaderboardToggleEl?.addEventListener('click', () => {
  if (!mobileMode) {
    return;
  }
  applyLeaderboardCollapse(!leaderboardCollapsed);
});

// ---------- 设置弹窗：自动瞄准目标选择（距离最近 / 血量最少） ----------
function positionSettingsPanel(): void {
  if (!settingsPanelEl || !leaderboardPanelEl) {
    return;
  }
  const rect = leaderboardPanelEl.getBoundingClientRect();
  settingsPanelEl.style.top = `${Math.max(12, Math.round(rect.top))}px`;
  settingsPanelEl.style.right = `${Math.max(12, Math.round(window.innerWidth - rect.left + 10))}px`;
}

function setSettingsOpen(open: boolean): void {
  settingsOpen = open;
  if (settingsPanelEl) {
    settingsPanelEl.hidden = !open;
    if (open) {
      positionSettingsPanel();
    }
  }
  settingsToggleEl?.classList.toggle('active', open);
  settingsToggleEl?.setAttribute('aria-expanded', String(open));
  if (open && selectedTankName !== null) {
    // 打开设置时收起坦克详情，避免两个弹窗重叠
    selectedTankName = null;
    refreshTankSelection();
  }
}

settingsToggleEl?.addEventListener('click', (event) => {
  event.stopPropagation();
  setSettingsOpen(!settingsOpen);
});

settingsCloseEl?.addEventListener('click', () => {
  setSettingsOpen(false);
});

aimOptionEls.forEach((button) => {
  button.addEventListener('click', () => {
    const mode: AimTargetMode =
      button.dataset.aimMode === 'lowest-hp' ? 'lowest-hp' : 'nearest';
    aimTargetMode = mode;
    for (const option of aimOptionEls) {
      const active = option === button;
      option.classList.toggle('active', active);
      option.setAttribute('aria-checked', String(active));
    }
  });
});

window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && settingsOpen) {
    setSettingsOpen(false);
  }
});

const labelAnchor = new THREE.Vector3();

function updateTankLabels(): void {
  for (const label of tankLabels) {
    labelAnchor
      .set(
        label.tank.group.position.x,
        label.isPlayer ? 3.6 : 2.5,
        label.tank.group.position.z,
      )
      .project(camera);
    const visible =
      label.tank.isAlive &&
      labelAnchor.z > -1 &&
      labelAnchor.z < 1 &&
      Math.abs(labelAnchor.x) <= 0.98 &&
      Math.abs(labelAnchor.y) <= 0.98;
    label.el.style.display = visible ? 'block' : 'none';
    if (visible) {
      label.el.style.left = `${(labelAnchor.x * 0.5 + 0.5) * window.innerWidth}px`;
      label.el.style.top = `${(-labelAnchor.y * 0.5 + 0.5) * window.innerHeight}px`;
    }
  }
}

// 在场地内随机找一个合法金币点（避开木箱、坦克和其他金币）
function findCoinSpot(): { x: number; z: number } | null {
  const wallMargin = 3.5;
  for (let attempt = 0; attempt < 160; attempt += 1) {
    const x = THREE.MathUtils.randFloat(
      -(ARENA_HALF_WIDTH - wallMargin),
      ARENA_HALF_WIDTH - wallMargin,
    );
    const z = THREE.MathUtils.randFloat(
      -(ARENA_HALF_DEPTH - wallMargin),
      ARENA_HALF_DEPTH - wallMargin,
    );

    let ok = true;
    for (const block of terrain.blocks) {
      if (block.active && distanceToBoxXZ(x, z, block.box) < 2.9) {
        ok = false;
        break;
      }
    }
    if (!ok) {
      continue;
    }
    for (const otherTank of allTanks) {
      if (!otherTank.isAlive) {
        continue;
      }
      if (
        Math.hypot(
          x - otherTank.group.position.x,
          z - otherTank.group.position.z,
        ) < 3.4
      ) {
        ok = false;
        break;
      }
    }
    if (!ok) {
      continue;
    }
    for (const coin of coins) {
      if (coin.active && Math.hypot(x - coin.x, z - coin.z) < 4.5) {
        ok = false;
        break;
      }
    }
    if (ok) {
      return { x, z };
    }
  }
  return null;
}

function placeCoin(coin: Coin): boolean {
  const spot = findCoinSpot();
  if (!spot) {
    return false;
  }
  coin.x = spot.x;
  coin.z = spot.z;
  coin.group.position.set(spot.x, 1.12, spot.z);
  coin.group.visible = true;
  coin.active = true;
  return true;
}

for (const coin of coins) {
  if (!placeCoin(coin)) {
    coin.respawnTimer = 0.6;
  }
}

// ---------- 上浮提示（金币奖励 / 伤害数字） ----------
interface FloatingPopup {
  el: HTMLDivElement;
  world: THREE.Vector3;
  age: number;
  duration: number;
  drift: number;
}

const rewardFloats: FloatingPopup[] = [];
const damageFloats: FloatingPopup[] = [];
const healFloats: FloatingPopup[] = [];
const rewardAnchor = new THREE.Vector3();

function spawnRewardFloat(
  tank: Tank,
  coins: number,
  exp: number,
  teammate: boolean,
): void {
  if (!labelLayer) {
    return;
  }
  const el = document.createElement('div');
  el.className = `reward-pop${teammate ? ' teammate' : ''}`;
  el.innerHTML = `
    <span class="reward-main"><i class="coin-ico"></i>+${coins}</span>
    <span class="reward-exp">+${exp} EXP</span>`;
  el.style.display = 'none';
  labelLayer.appendChild(el);

  const pos = tank.group.position;
  // 队友提示稍微错开，避免多辆车同时上浮时完全重叠
  const spread = teammate ? 1.1 : 0.3;
  rewardFloats.push({
    el,
    world: new THREE.Vector3(
      pos.x + (Math.random() - 0.5) * spread,
      tank.team === 'player' ? 4.2 : 3.1,
      pos.z + (Math.random() - 0.5) * spread,
    ),
    age: 0,
    duration: teammate ? 0.95 : 1.2,
    drift: (Math.random() - 0.5) * (teammate ? 22 : 14),
  });
}

function spawnDamageFloat(tank: Tank, amount: number, killed: boolean): void {
  if (!labelLayer) {
    return;
  }
  const el = document.createElement('div');
  el.className = killed ? 'damage-pop kill' : 'damage-pop';
  // 伤害数字统一取整，避免回血等小数血量导致飘字出现长小数
  const rounded = Math.round(amount);
  el.textContent = killed ? `-${rounded} 击毁!` : `-${rounded}`;
  el.style.display = 'none';
  labelLayer.appendChild(el);

  const pos = tank.group.position;
  damageFloats.push({
    el,
    world: new THREE.Vector3(
      pos.x + (Math.random() - 0.5) * 0.4,
      tank.team === 'player' ? 3.9 : 2.9,
      pos.z + (Math.random() - 0.5) * 0.4,
    ),
    age: 0,
    duration: killed ? 1.15 : 0.9,
    drift: (Math.random() - 0.5) * 16,
  });
}

/** 绿色回复数字：拥有回血 buff 的坦克每秒恢复生命时上浮提示 */
function spawnHealFloat(tank: Tank, amount: number): void {
  if (!labelLayer) {
    return;
  }
  const el = document.createElement('div');
  el.className = 'heal-pop';
  el.textContent = `+${amount}`;
  el.style.display = 'none';
  labelLayer.appendChild(el);

  const pos = tank.group.position;
  healFloats.push({
    el,
    world: new THREE.Vector3(
      pos.x + (Math.random() - 0.5) * 0.9,
      tank.team === 'player' ? 3.4 : 2.9,
      pos.z + (Math.random() - 0.5) * 0.9,
    ),
    age: 0,
    duration: 0.85,
    drift: (Math.random() - 0.5) * 12,
  });
}

// ---------- 被动回血 buff（如玩家初始坦克：每秒 +10 起，随等级提升） ----------
interface RegenTracker {
  timer: number;
  pending: number;
}
const regenTrackers = new Map<Tank, RegenTracker>();

function updateTankRegen(dt: number): void {
  for (const tank of allTanks) {
    if (!tank.isAlive || tank.regen <= 0) {
      regenTrackers.delete(tank);
      continue;
    }
    let tracker = regenTrackers.get(tank);
    if (!tracker) {
      tracker = { timer: 0, pending: 0 };
      regenTrackers.set(tank, tracker);
    }
    const missing = tank.maxHp - tank.hp;
    if (missing <= 0) {
      // 满血时不累计，避免刚受伤就弹出包含满血期间零头的回复数字
      tracker.timer = 0;
      tracker.pending = 0;
      continue;
    }
    const heal = Math.min(missing, tank.regen * dt);
    tank.hp = Math.min(tank.maxHp, tank.hp + heal);
    tracker.pending += heal;
    tracker.timer += dt;
    if (tracker.timer >= 1) {
      const amount = Math.round(tracker.pending);
      if (amount > 0) {
        spawnHealFloat(tank, amount);
      }
      tracker.timer = 0;
      tracker.pending = 0;
    }
  }
}

function updateFloatingPopups(list: FloatingPopup[], dt: number): void {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const popup = list[i];
    popup.age += dt;
    const t = popup.age / popup.duration;
    if (t >= 1) {
      popup.el.remove();
      list.splice(i, 1);
      continue;
    }

    rewardAnchor.copy(popup.world).project(camera);
    const visible =
      rewardAnchor.z > -1 &&
      rewardAnchor.z < 1 &&
      Math.abs(rewardAnchor.x) <= 1.05 &&
      Math.abs(rewardAnchor.y) <= 1.05;
    if (!visible) {
      popup.el.style.display = 'none';
      continue;
    }

    const baseX = (rewardAnchor.x * 0.5 + 0.5) * window.innerWidth;
    const baseY = (-rewardAnchor.y * 0.5 + 0.5) * window.innerHeight;
    const px = baseX + popup.drift * t;
    // 从头顶状态卡上方起飘，避免遮挡名称/等级/血条
    const py = baseY - 34 - 46 * t;

    let scale: number;
    let opacity: number;
    if (t < 0.15) {
      const k = t / 0.15;
      scale = 0.65 + 0.45 * k;
      opacity = k;
    } else if (t < 0.65) {
      scale = 1.1 - 0.1 * ((t - 0.15) / 0.5);
      opacity = 1;
    } else {
      const k = (t - 0.65) / 0.35;
      scale = 1;
      opacity = 1 - k;
    }

    popup.el.style.display = 'flex';
    popup.el.style.left = `${px.toFixed(1)}px`;
    popup.el.style.top = `${py.toFixed(1)}px`;
    popup.el.style.opacity = opacity.toFixed(3);
    popup.el.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
  }
}

function pulseLevelUp(tank: Tank): void {
  const label = tankLabels.find((item) => item.tank === tank);
  if (label) {
    label.el.classList.remove('level-up');
    void label.el.offsetWidth; // 重启动画
    label.el.classList.add('level-up');
  }
  spawnBurst(new THREE.Vector3(tank.group.position.x, 1.3, tank.group.position.z));
}

function collectCoin(coin: Coin, collector: Tank): void {
  if (!coin.active || !collector.isAlive) {
    return;
  }
  coin.active = false;
  coin.group.visible = false;
  coin.respawnTimer = COIN_RESPAWN_DELAY;

  // 金币奖励：拾取者 +10 金币 +100 经验；
  // 同队存活队友（AI 队的另外 4 辆 AI）各 +1 金币 +10 经验；玩家队只有自己
  const leveledUpTanks: Tank[] = [];

  collector.addCoins(COIN_CONFIG.SELF_COINS);
  spawnRewardFloat(collector, COIN_CONFIG.SELF_COINS, LEVEL_CONFIG.COIN_EXP, false);
  if (collector.gainExp(LEVEL_CONFIG.COIN_EXP)) {
    leveledUpTanks.push(collector);
  }

  for (const teammate of allTanks) {
    if (teammate === collector || teammate.team !== collector.team || !teammate.isAlive) {
      continue;
    }
    teammate.addCoins(COIN_CONFIG.TEAMMATE_COINS);
    spawnRewardFloat(
      teammate,
      COIN_CONFIG.TEAMMATE_COINS,
      LEVEL_CONFIG.TEAMMATE_COIN_EXP,
      true,
    );
    if (teammate.gainExp(LEVEL_CONFIG.TEAMMATE_COIN_EXP)) {
      leveledUpTanks.push(teammate);
    }
  }

  updateTankHud();

  for (const tank of leveledUpTanks) {
    pulseLevelUp(tank);
  }
}

// ---------- 战斗结算：伤害 / 击毁 / 击杀奖励 / 复活 ----------
function grantKillRewards(killer: Tank, bountyCoins: number): void {
  const leveledUpTanks: Tank[] = [];

  killer.addCoins(bountyCoins);
  spawnRewardFloat(killer, bountyCoins, COMBAT_CONFIG.KILL_EXP, false);
  if (killer.gainExp(COMBAT_CONFIG.KILL_EXP)) {
    leveledUpTanks.push(killer);
  }
  // 完成击杀后，击杀者的连续阵亡次数清零
  killer.deathStreak = 0;

  // 击败敌人：自身回血 +KILL_HEAL（不超过生命上限），自身赏金 +KILL_BOUNTY_GAIN（封顶 KILL_BOUNTY_MAX）
  const healed = killer.heal(COMBAT_CONFIG.KILL_HEAL);
  if (healed > 0) {
    spawnHealFloat(killer, Math.round(healed));
  }
  killer.bounty = Math.min(
    COMBAT_CONFIG.KILL_BOUNTY_MAX,
    killer.bounty + COMBAT_CONFIG.KILL_BOUNTY_GAIN,
  );

  for (const teammate of allTanks) {
    if (teammate === killer || teammate.team !== killer.team || !teammate.isAlive) {
      continue;
    }
    teammate.addCoins(COMBAT_CONFIG.KILL_TEAMMATE_COINS);
    spawnRewardFloat(
      teammate,
      COMBAT_CONFIG.KILL_TEAMMATE_COINS,
      COMBAT_CONFIG.KILL_TEAMMATE_EXP,
      true,
    );
    if (teammate.gainExp(COMBAT_CONFIG.KILL_TEAMMATE_EXP)) {
      leveledUpTanks.push(teammate);
    }
  }

  for (const tank of leveledUpTanks) {
    pulseLevelUp(tank);
  }
}

function destroyTank(target: Tank, killer: Tank): void {
  if (target.respawnTimer > 0) {
    return;
  }
  target.hp = 0;
  // 连续阵亡次数 +1，并按次数从赏金数组取基础击毁奖励
  target.deathStreak += 1;
  const baseBountyCoins = getKillBountyCoins(target.deathStreak);
  // 击毁金币 = 基础赏金（按目标连续阵亡次数）+ 目标的自身赏金（其击败敌人累积的悬赏）
  const selfBountyCoins = target.bounty;
  const bountyCoins = baseBountyCoins + selfBountyCoins;
  // 自身赏金被击杀者取走后清零
  target.bounty = 0;
  // 满级坦克被击毁后不再复活（永久淘汰）；未满级 5 秒后复活
  target.eliminated = target.isMaxLevel;
  target.respawnTimer = target.eliminated ? 0 : COMBAT_CONFIG.RESPAWN_TIME;
  target.group.visible = false;

  // 击毁爆炸：火焰粒子 + 黑烟 + 地面冲击波
  spawnTankExplosion(
    new THREE.Vector3(target.group.position.x, 0, target.group.position.z),
  );

  const label = tankLabels.find((item) => item.tank === target);
  if (label) {
    label.el.style.display = 'none';
    label.el.classList.remove('hidden');
  }

  if (target === playerTank) {
    playerMarker.visible = false;
    aimMarker.visible = false;
    resetMobileControls();
    mouseAimActive = false;
  } else {
    const enemy = enemies.find((item) => item.tank === target);
    if (enemy) {
      enemy.targetCoin = null;
      enemy.path = null;
      enemy.pathCoin = null;
      enemy.pathIndex = 0;
      enemy.pathTimer = 0;
      enemy.retargetTimer = 0;
      enemy.avoidTimer = 0;
      enemy.reverseTimer = 0;
      enemy.fireCooldown = 0;
      enemy.retaliateTarget = null;
      enemy.retaliateTimer = 0;
    }
  }

  // 对局统计：击杀者击杀 +1、被击毁者死亡 +1
  matchStats.recordKill(killer, target);

  if (killer !== target) {
    killer.kills += 1;
    grantKillRewards(killer, bountyCoins);
  }

  updateTankHud();
  updateRespawnCountdowns();
  checkGameOver();
}

function applyShellHit(target: Tank, shell: Shell): void {
  const actual = target.takeHit(shell.damage);
  if (actual <= 0) {
    return;
  }
  // 对局统计：实际伤害计入攻击者“伤害”与目标“抗伤”
  matchStats.recordDamage(shell.owner, target, actual);
  const killed = target.hp <= 0;
  // 最低级智力 AI：只有被敌方炮弹击中（且未被击毁）后才会记住攻击者并还手
  if (
    !killed &&
    target.team === 'ai' &&
    shell.owner.team !== target.team &&
    shell.owner.isAlive
  ) {
    const enemy = enemies.find((item) => item.tank === target);
    if (enemy) {
      enemy.retaliateTarget = shell.owner;
      enemy.retaliateTimer = COMBAT_CONFIG.AI_RETALIATE_TIME;
    }
  }
  spawnDamageFloat(target, actual, killed);
  if (killed) {
    destroyTank(target, shell.owner);
  } else {
    updateTankHud();
  }
}

function findFreeRespawnPoint(tank: Tank): { x: number; z: number } {
  const offsets: Array<[number, number]> = [
    [0, 0],
    [3, 0],
    [-3, 0],
    [0, 3],
    [0, -3],
    [3, 3],
    [-3, 3],
    [3, -3],
    [-3, -3],
    [6, 0],
    [-6, 0],
    [0, 6],
    [0, -6],
  ];
  const probe = new THREE.Vector3();
  for (const [dx, dz] of offsets) {
    const x = tank.spawnX + dx;
    const z = tank.spawnZ + dz;
    if (
      Math.abs(x) > ARENA_HALF_WIDTH - 1.9 ||
      Math.abs(z) > ARENA_HALF_DEPTH - 1.9 ||
      terrain.collidesTank(x, z)
    ) {
      continue;
    }
    probe.set(x, 0, z);
    if (hitsOtherTank(tank, probe)) {
      continue;
    }
    return { x, z };
  }
  return { x: tank.spawnX, z: tank.spawnZ };
}

function updateRespawns(dt: number): void {
  for (const tank of allTanks) {
    if (tank.isAlive || tank.respawnTimer <= 0) {
      continue;
    }
    tank.respawnTimer -= dt;
    if (tank.respawnTimer > 0) {
      continue;
    }

    const spot = findFreeRespawnPoint(tank);
    tank.group.position.set(spot.x, 0, spot.z);
    tank.group.rotation.y = tank.spawnYaw;
    tank.respawn();
    tank.group.visible = true;

    if (tank === playerTank) {
      playerMarker.visible = true;
      if (mobileMode) {
        mobileCameraReady = false; // 手机镜头直接切回玩家
      }
    } else {
      const enemy = enemies.find((item) => item.tank === tank);
      if (enemy) {
        enemy.fireCooldown = 0;
        enemy.retaliateTarget = null;
        enemy.retaliateTimer = 0;
      }
    }

    spawnBurst(new THREE.Vector3(spot.x, 1.3, spot.z));
    updateTankHud();
    updateRespawnCountdowns();
  }
}

/** 手机模式自动瞄准：优先最近且视线可见的存活敌方坦克 */
function findMobileAimTarget(): Tank | null {
  if (!playerTank.isAlive) {
    return null;
  }
  const px = playerTank.group.position.x;
  const pz = playerTank.group.position.z;
  let best: Tank | null = null;
  let bestScore = Infinity;
  for (const tank of allTanks) {
    if (tank.team === playerTank.team || !tank.isAlive) {
      continue;
    }
    const dist = Math.hypot(tank.group.position.x - px, tank.group.position.z - pz);
    if (dist > COMBAT_CONFIG.MOBILE_AIM_RANGE) {
      continue;
    }
    const visible = terrain.hasLineOfSight(
      px,
      pz,
      tank.group.position.x,
      tank.group.position.z,
    );
    // 两种模式：距离最近（有视线优先）/ 血量最少（有视线优先，血量相近时选更近的）
    const score =
      aimTargetMode === 'lowest-hp'
        ? tank.hp + (visible ? 0 : 120) + dist * 0.01
        : dist + (visible ? 0 : 12);
    if (score < bestScore) {
      bestScore = score;
      best = tank;
    }
  }
  return best;
}

function updateCoins(dt: number): void {
  for (const coin of coins) {
    if (!coin.active) {
      coin.respawnTimer -= dt;
      if (coin.respawnTimer <= 0) {
        if (!placeCoin(coin)) {
          coin.respawnTimer = 0.5;
        }
      }
      continue;
    }

    // 旋转 + 上下浮动
    coin.phase += dt;
    coin.group.rotation.y += dt * 2.6;
    coin.group.position.y = 1.12 + Math.sin(coin.phase * 2.4) * 0.16;

    // 玩家拾取（存活时）
    if (
      playerTank.isAlive &&
      Math.hypot(playerTank.group.position.x - coin.x, playerTank.group.position.z - coin.z) <
        COIN_PICKUP_RADIUS
    ) {
      collectCoin(coin, playerTank);
      continue;
    }

    // 敌方坦克拾取（存活时）
    for (const enemy of enemies) {
      if (!enemy.tank.isAlive) {
        continue;
      }
      if (
        Math.hypot(
          enemy.tank.group.position.x - coin.x,
          enemy.tank.group.position.z - coin.z,
        ) < COIN_PICKUP_RADIUS
      ) {
        collectCoin(coin, enemy.tank);
        break;
      }
    }
  }
}

updateTankHud();

// ---------- 左上角小地图弹窗 ----------
const minimapToggleEl = document.getElementById('minimap-toggle');
const minimapPanelEl = document.getElementById('minimap-panel');
const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
const minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
let minimapOpen = false;

function drawMinimap(): void {
  if (!minimapOpen || !minimapCtx || !minimapCanvas) {
    return;
  }
  const ctx = minimapCtx;
  const W = minimapCanvas.width;
  const H = minimapCanvas.height;
  // 世界坐标映射：+X 对应画面左侧、+Z 对应画面上方（与游戏俯视镜头一致）
  const toU = (x: number): number =>
    ((ARENA_HALF_WIDTH - x) / (ARENA_HALF_WIDTH * 2)) * W;
  const toV = (z: number): number =>
    ((ARENA_HALF_DEPTH - z) / (ARENA_HALF_DEPTH * 2)) * H;
  const scaleX = W / (ARENA_HALF_WIDTH * 2);

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#1c2636';
  ctx.fillRect(0, 0, W, H);

  // 网格
  ctx.strokeStyle = 'rgba(120, 144, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = -ARENA_HALF_WIDTH + 8; gx < ARENA_HALF_WIDTH; gx += 8) {
    const u = toU(gx);
    ctx.moveTo(u, 0);
    ctx.lineTo(u, H);
  }
  for (let gz = -ARENA_HALF_DEPTH + 8; gz < ARENA_HALF_DEPTH; gz += 8) {
    const v = toV(gz);
    ctx.moveTo(0, v);
    ctx.lineTo(W, v);
  }
  ctx.stroke();

  // 草丛
  for (const bush of terrain.bushes) {
    ctx.beginPath();
    ctx.arc(toU(bush.x), toV(bush.z), bush.radius * scaleX, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(63, 135, 87, 0.55)';
    ctx.fill();
  }

  // 石墙 / 未破坏木箱
  for (const block of terrain.blocks) {
    if (!block.active) {
      continue;
    }
    const u0 = toU(block.box.max.x);
    const u1 = toU(block.box.min.x);
    const v0 = toV(block.box.max.z);
    const v1 = toV(block.box.min.z);
    ctx.fillStyle = block.kind === 'stone' ? '#7d8a9c' : '#8a5a2c';
    ctx.fillRect(u0, v0, Math.max(2, u1 - u0), Math.max(2, v1 - v0));
  }

  // 金币
  ctx.fillStyle = '#ffd166';
  for (const coin of coins) {
    if (!coin.active) {
      continue;
    }
    ctx.beginPath();
    ctx.arc(toU(coin.x), toV(coin.z), 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 坦克：我方（玩家/队友）青色三角，敌人红粉色三角，尖端为朝向
  for (const tank of allTanks) {
    if (!tank.isAlive) {
      continue;
    }
    const u = toU(tank.group.position.x);
    const v = toV(tank.group.position.z);
    const yaw = tank.group.rotation.y;
    const fx = -Math.sin(yaw);
    const fy = -Math.cos(yaw);
    const px = -fy;
    const py = fx;
    const isAlly = tank.team === playerTank.team;
    const isPlayer = tank === playerTank;
    const size = isPlayer ? 10 : 8;

    ctx.beginPath();
    ctx.moveTo(u + fx * size, v + fy * size);
    ctx.lineTo(
      u - fx * size * 0.65 + px * size * 0.65,
      v - fy * size * 0.65 + py * size * 0.65,
    );
    ctx.lineTo(
      u - fx * size * 0.65 - px * size * 0.65,
      v - fy * size * 0.65 - py * size * 0.65,
    );
    ctx.closePath();
    ctx.fillStyle = isAlly ? '#4de3ff' : '#ff5f8f';
    ctx.fill();
    ctx.lineWidth = isPlayer ? 2.4 : 1.6;
    ctx.strokeStyle = isAlly ? '#e6fbff' : '#ffd6e4';
    ctx.stroke();

    if (isPlayer) {
      ctx.beginPath();
      ctx.arc(u, v, size + 5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(77, 227, 255, 0.75)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function setMinimapOpen(open: boolean): void {
  minimapOpen = open;
  if (minimapPanelEl) {
    minimapPanelEl.hidden = !open;
  }
  minimapToggleEl?.setAttribute('aria-expanded', String(open));
  if (open) {
    drawMinimap();
  }
}

minimapToggleEl?.addEventListener('click', (event) => {
  event.stopPropagation();
  setMinimapOpen(!minimapOpen);
});

// ---------- 敌方 AI：自由活动并寻找金币 ----------
const aiProbe = new THREE.Vector3();

function isBlockedFor(self: Tank, x: number, z: number): boolean {
  aiProbe.set(x, 0, z);
  return hitsObstacle(aiProbe) || hitsOtherTank(self, aiProbe);
}

function pickEnemyTarget(enemy: Enemy): void {
  const claimed = new Set<number>();
  for (const other of enemies) {
    if (other !== enemy && other.targetCoin !== null) {
      claimed.add(other.targetCoin);
    }
  }
  const ex = enemy.tank.group.position.x;
  const ez = enemy.tank.group.position.z;
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < coins.length; i += 1) {
    const coin = coins[i];
    if (!coin.active) {
      continue;
    }
    const distance = Math.hypot(coin.x - ex, coin.z - ez);
    const score = distance + (claimed.has(i) ? 35 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  const nextTarget = best >= 0 ? best : null;
  if (nextTarget !== enemy.targetCoin) {
    enemy.path = null;
    enemy.pathCoin = null;
    enemy.pathIndex = 0;
  }
  enemy.targetCoin = nextTarget;
}

function chooseEscapeTurn(enemy: Enemy): number {
  const pos = enemy.tank.group.position;
  const yaw = enemy.tank.group.rotation.y;
  for (const delta of [1.0, -1.0, 1.7, -1.7]) {
    const x = pos.x + Math.sin(yaw + delta) * 2.4;
    const z = pos.z + Math.cos(yaw + delta) * 2.4;
    if (!isBlockedFor(enemy.tank, x, z)) {
      return delta > 0 ? 1 : -1;
    }
  }
  return Math.random() < 0.5 ? -1 : 1;
}

function updateEnemy(enemy: Enemy, dt: number): void {
  const enemyTank = enemy.tank;
  const pos = enemyTank.group.position;

  enemy.retargetTimer -= dt;
  let target = enemy.targetCoin !== null ? coins[enemy.targetCoin] : null;
  if (!target || !target.active || enemy.retargetTimer <= 0) {
    pickEnemyTarget(enemy);
    enemy.retargetTimer = 0.8;
    target = enemy.targetCoin !== null ? coins[enemy.targetCoin] : null;
  }

  // A* 寻路：目标变化或定时重算（木箱被炮弹打掉后也会通过定时重算走新路线）
  enemy.pathTimer -= dt;
  if (
    target &&
    target.active &&
    (enemy.pathCoin !== enemy.targetCoin || enemy.pathTimer <= 0)
  ) {
    enemy.path = terrain.findPath(pos.x, pos.z, target.x, target.z);
    enemy.pathIndex = 0;
    enemy.pathCoin = enemy.targetCoin;
    enemy.pathTimer = enemy.path ? 1.4 : 0.4;
  }

  let forward = 0;
  let turn = 0;

  if (enemy.reverseTimer > 0) {
    // 倒车脱困
    enemy.reverseTimer -= dt;
    forward = -1;
    turn = enemy.unstickTurn;
  } else if (enemy.avoidTimer > 0) {
    // 绕过前方障碍：先原地转向避开
    enemy.avoidTimer -= dt;
    turn = enemy.avoidTurn;
  } else if (target && target.active) {
    // 沿 A* 路点前进，到最后一个路点附近时直接瞄准金币
    let aimX = target.x;
    let aimZ = target.z;
    let finalApproach = true;

    if (enemy.path && enemy.path.length > 0) {
      while (enemy.pathIndex < enemy.path.length - 1) {
        const wp = enemy.path[enemy.pathIndex];
        if (Math.hypot(wp.x - pos.x, wp.z - pos.z) < 0.85) {
          enemy.pathIndex += 1;
        } else {
          break;
        }
      }
      const wp = enemy.path[Math.min(enemy.pathIndex, enemy.path.length - 1)];
      const wpDist = Math.hypot(wp.x - pos.x, wp.z - pos.z);
      if (wpDist >= 0.8) {
        aimX = wp.x;
        aimZ = wp.z;
        finalApproach = enemy.pathIndex === enemy.path.length - 1;
      }
    }

    const dx = aimX - pos.x;
    const dz = aimZ - pos.z;
    const targetYaw = Math.atan2(dx, dz);
    let diff = targetYaw - enemyTank.group.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    turn = THREE.MathUtils.clamp(diff * 2.8, -1, 1);
    // 沿路点行驶时转向要求更严格，避免切弯撞上石墙/木箱
    const forwardThreshold = finalApproach ? 0.95 : 0.65;
    forward = Math.abs(diff) < forwardThreshold ? 1 : 0;

    // 前进前探测前方是否有地形/其他坦克
    if (forward > 0) {
      const yaw = enemyTank.group.rotation.y;
      const probeDist = 2.2;
      const probeX = pos.x + Math.sin(yaw) * probeDist;
      const probeZ = pos.z + Math.cos(yaw) * probeDist;
      if (isBlockedFor(enemyTank, probeX, probeZ)) {
        const side = chooseEscapeTurn(enemy);
        enemy.avoidTimer = 0.5;
        enemy.avoidTurn = side;
        enemy.pathTimer = 0; // 脱困后重新寻路
        forward = 0;
        turn = side;
      }
    }
  } else {
    // 场上暂时没有金币时原地巡视等待刷新
    turn = 0.5;
  }

  // AI 自动攻击（AutoAttack=true 时生效）：最低级智力 AI 只有被敌方击中后才还手
  enemy.fireCooldown = Math.max(0, enemy.fireCooldown - dt);
  enemy.retaliateTimer = Math.max(0, enemy.retaliateTimer - dt);
  if (enemy.retaliateTimer <= 0) {
    enemy.retaliateTarget = null;
  }
  let attackAimX: number | undefined;
  let attackAimZ: number | undefined;
  const attacker = enemy.retaliateTarget;
  if (
    enemyTank.autoAttack &&
    enemy.retaliateTimer > 0 &&
    attacker &&
    attacker.isAlive &&
    !attacker.hidden
  ) {
    const adx = attacker.group.position.x - pos.x;
    const adz = attacker.group.position.z - pos.z;
    const adist = Math.hypot(adx, adz);
    if (adist > 0.01) {
      // 超出射程或被掩体挡住时只把炮塔转向攻击者；射程内且有视线才开火还击
      attackAimX = attacker.group.position.x;
      attackAimZ = attacker.group.position.z;
      const canFire =
        adist <= COMBAT_CONFIG.AI_ATTACK_RANGE &&
        terrain.hasLineOfSight(
          pos.x,
          pos.z,
          attacker.group.position.x,
          attacker.group.position.z,
        );
      if (canFire) {
        // AI 必须让炮塔（炮管）真正对准玩家后才开火，误差超过阈值时继续转向、
        // 避免炮管还没转过来、炮弹就从侧面或车体后方射出
        const desiredYaw = Math.atan2(adx, adz);
        let yawDiff = desiredYaw - enemyTank.turretYawWorld;
        yawDiff = Math.atan2(Math.sin(yawDiff), Math.cos(yawDiff));
        if (
          Math.abs(yawDiff) < COMBAT_CONFIG.AI_FIRE_AIM_TOLERANCE &&
          enemy.fireCooldown === 0
        ) {
          fireShell(enemyTank);
          enemy.fireCooldown = COMBAT_CONFIG.AI_FIRE_COOLDOWN;
        }
      }
    }
  }

  enemyTank.terrainSpeedFactor = terrain.speedFactorAt(pos.x, pos.z);
  const prevX = pos.x;
  const prevZ = pos.z;
  enemyTank.update(dt, {
    forward,
    turn,
    turretTurn: 0,
    aimX: attackAimX,
    aimZ: attackAimZ,
    autoRecenterTurret: true,
  });
  if (hitsObstacle(pos) || hitsOtherTank(enemyTank, pos)) {
    pos.x = prevX;
    pos.z = prevZ;
    if (forward > 0 && enemy.reverseTimer <= 0 && enemy.avoidTimer <= 0) {
      enemy.avoidTimer = 0.55;
      enemy.avoidTurn = chooseEscapeTurn(enemy);
      enemy.pathTimer = 0;
    }
  }

  // 长时间没有有效位移则换目标并倒车脱困
  const moved = Math.hypot(pos.x - enemy.lastX, pos.z - enemy.lastZ);
  if (moved > 0.15) {
    enemy.lastX = pos.x;
    enemy.lastZ = pos.z;
    enemy.stuckTimer = 0;
  } else {
    enemy.stuckTimer += dt;
    if (enemy.stuckTimer > 1.1) {
      enemy.stuckTimer = 0;
      enemy.retargetTimer = 0;
      enemy.avoidTimer = 0;
      enemy.reverseTimer = 0.55;
      enemy.unstickTurn = chooseEscapeTurn(enemy);
      enemy.path = null;
      enemy.pathCoin = null;
      enemy.pathTimer = 0;
      enemy.lastX = pos.x;
      enemy.lastZ = pos.z;
    }
  }
}

// 玩家脚下的青色光环，方便在 5 辆同款敌坦克中辨认自己
const playerMarker = new THREE.Mesh(
  new THREE.RingGeometry(2.15, 2.55, 48),
  new THREE.MeshBasicMaterial({
    color: 0x4de3ff,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
);
playerMarker.rotation.x = -Math.PI / 2;
playerMarker.position.set(playerTank.group.position.x, 0.06, playerTank.group.position.z);
scene.add(playerMarker);

// 瞄准标记：桌面跟随鼠标瞄准点，手机跟随自动瞄准的敌方坦克
const aimMarker = new THREE.Mesh(
  new THREE.RingGeometry(0.55, 0.78, 28),
  new THREE.MeshBasicMaterial({
    color: 0xff6b6b,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
);
aimMarker.rotation.x = -Math.PI / 2;
aimMarker.visible = false;
scene.add(aimMarker);
let mobileAimTarget: Tank | null = null;

// ---------- 自适应窗口 ----------
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  fitCamera();
  syncDeviceMode(false);
  if (mobileMode) {
    updateMobileCamera(0, true);
  }
  if (settingsOpen) {
    positionSettingsPanel();
  }
  if (selectedTankName !== null) {
    renderTankDetail();
  }
});

/** 仅更新视觉特效（爆炸球、粒子、冲击波、炮口火光与飘字）；失败结算前的短暂停顿期间也继续播放 */
function updateEffects(dt: number): void {
  for (let i = bursts.length - 1; i >= 0; i -= 1) {
    const burst = bursts[i];
    burst.age += dt;
    const progress = burst.age / BURST_DURATION;
    if (progress >= 1) {
      scene.remove(burst.mesh);
      (burst.mesh.material as THREE.Material).dispose();
      bursts.splice(i, 1);
      continue;
    }
    burst.mesh.scale.setScalar(0.4 + progress * 4);
    (burst.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - progress);
  }
  fireParticles.update(dt);
  smokeParticles.update(dt);
  updateShockwaves(dt);
  updateMuzzleFlashes(dt);
  updateFloatingPopups(rewardFloats, dt);
  updateFloatingPopups(damageFloats, dt);
  updateFloatingPopups(healFloats, dt);
}

// ---------- 主循环 ----------
const clock = new THREE.Clock();
let fireCooldown = 0;

renderer.setAnimationLoop(() => {
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);

  // 启动加载画面淡出前冻结对局：只更新进度条并渲染场景，玩家初始化完成后再开始游戏
  if (!loadingDone) {
    updateLoadingScreen(dt);
    renderer.render(scene, camera);
    return;
  }

  // 每帧兜底检查胜负条件：即使事件结算时遗漏（例如玩家阵亡等待复活期间敌方升到全员满级），
  // 只要满足失败/胜利条件也立即弹出结算界面；结束后冻结对局，只保留渲染
  checkGameOver();
  if (gameOver) {
    // 对局已冻结：仍继续播放击毁爆炸粒子、冲击波、伤害飘字等视觉特效
    // （失败时先显示“玩家阵亡 · 本局失败”约 1 秒，再弹出失败结算面板）
    updateEffects(dt);
    renderer.render(scene, camera);
    return;
  }

  // 左上角游戏计时 + FPS / 帧时间
  updateGameTimer(dt);
  updatePerformanceStats(rawDt);

  // 地形速度系数（草丛内 0.8 倍速）
  for (const t of allTanks) {
    t.terrainSpeedFactor = terrain.speedFactorAt(
      t.group.position.x,
      t.group.position.z,
    );
  }

  // 玩家输入：键盘（桌面）+ 摇杆（手机，方向即前进方向，坦克自动转向并前进）
  let forward = 0;
  let turn = 0;
  let turretTurn = 0;
  let playerAimX: number | undefined;
  let playerAimZ: number | undefined;
  mobileAimTarget = null;

  if (playerTank.isAlive) {
    forward = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
    turn = pressed('KeyA', 'ArrowLeft') - pressed('KeyD', 'ArrowRight');
    turretTurn = pressed('KeyQ') - pressed('KeyE');

    const joyMagnitude = Math.hypot(joystickX, joystickY);
    if (mobileMode && joyMagnitude > 0.12) {
      const magnitude = Math.min(1, joyMagnitude);
      // 摇杆向上 = 屏幕上方（世界 +Z），向右 = 屏幕右侧（世界 -X）
      const targetYaw = Math.atan2(-joystickX, -joystickY);
      let diff = targetYaw - playerTank.group.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      turn = THREE.MathUtils.clamp(diff * 2.6, -1, 1);
      forward =
        Math.abs(diff) < Math.PI / 2 ? magnitude * Math.max(0, Math.cos(diff)) : 0;
    }

    // 瞄准：手机自动锁定最近敌人；桌面跟随鼠标位置（无鼠标操作时仍可用 Q/E 手动转炮塔）
    if (mobileMode) {
      mobileAimTarget = findMobileAimTarget();
      if (mobileAimTarget) {
        playerAimX = mobileAimTarget.group.position.x;
        playerAimZ = mobileAimTarget.group.position.z;
      }
    } else if (mouseAimActive) {
      const aimPoint = groundPointAt(mouseAimClientX, mouseAimClientY);
      if (aimPoint) {
        playerAimX = aimPoint.x;
        playerAimZ = aimPoint.z;
      }
    }
  }

  // 玩家坦克移动（带地形和其他坦克阻挡；被击毁时忽略输入）
  const prevX = playerTank.group.position.x;
  const prevZ = playerTank.group.position.z;
  playerTank.update(dt, {
    forward,
    turn,
    turretTurn,
    aimX: playerAimX,
    aimZ: playerAimZ,
    // 仅手机自动瞄准在失去目标时回正；PC 玩家保留最后的炮塔角度不回正
    autoRecenterTurret: mobileMode,
  });
  if (
    playerTank.isAlive &&
    (hitsObstacle(playerTank.group.position) ||
      hitsOtherTank(playerTank, playerTank.group.position))
  ) {
    playerTank.group.position.x = prevX;
    playerTank.group.position.z = prevZ;
  }
  playerMarker.position.set(
    playerTank.group.position.x,
    0.06,
    playerTank.group.position.z,
  );
  playerMarker.visible = playerTank.isAlive;

  // 瞄准标记：桌面在鼠标地面点，手机在自动锁定的敌方坦克脚下
  if (playerTank.isAlive && playerAimX !== undefined && playerAimZ !== undefined) {
    aimMarker.position.set(playerAimX, 0.07, playerAimZ);
    aimMarker.visible = true;
  } else {
    aimMarker.visible = false;
  }

  // 敌方坦克自由活动并寻找金币（被击毁的跳过）
  for (const enemy of enemies) {
    if (enemy.tank.isAlive) {
      updateEnemy(enemy, dt);
    }
  }

  // 复活倒计时与重生
  updateRespawns(dt);

  // 草丛隐蔽状态（头顶标签与详情面板同步）
  for (const label of tankLabels) {
    const tank = label.tank;
    const inBush = tank.isAlive && terrain.isInBush(tank.group.position.x, tank.group.position.z);
    if (inBush !== tank.hidden) {
      tank.hidden = inBush;
      label.el.classList.toggle('hidden', inBush);
      if (label.name === selectedTankName) {
        renderTankDetail();
      }
    }
  }

  // 金币旋转、拾取与刷新
  updateCoins(dt);

  // 被动回血 buff（玩家初始坦克每秒回血，随等级提升）
  updateTankRegen(dt);
  // 同步连续变化的生命值到血条/排行/详情（不重建列表）
  syncTankHealthHud();

  // 手机模式：拉近镜头并平滑跟随玩家（桌面模式保持固定俯视 + 手动缩放/平移）
  if (mobileMode) {
    updateMobileCamera(dt);
  }

  // 头顶血条与等级标签跟随坦克
  updateTankLabels();
  // 小地图打开时实时刷新
  if (minimapOpen) {
    drawMinimap();
  }
  // 有坦克等待复活时刷新倒计时文字
  if (anyTankRespawning()) {
    updateRespawnCountdowns();
  }

  // 玩家开火（AI 默认开启 AutoAttack，最低级智力：被击中后才还手）
  fireCooldown = Math.max(0, fireCooldown - dt);
  if (
    playerTank.isAlive &&
    (keys.has('Space') || mobileAttackHeld) &&
    fireCooldown === 0
  ) {
    fireShell(playerTank);
    fireCooldown = 0.35;
  }

  // 炮弹：水平飞行 + 抛物线，超过最大射程后落地消失（不再能打穿全地图）
  for (let i = shells.length - 1; i >= 0; i -= 1) {
    const shell = shells[i];
    shell.life -= dt;
    shell.vy -= shell.gravity * dt;
    const position = shell.mesh.position;
    position.x += shell.velocity.x * dt;
    position.y += shell.vy * dt;
    position.z += shell.velocity.z * dt;

    const traveled = Math.hypot(position.x - shell.startX, position.z - shell.startZ);
    const outOfRange = traveled >= shell.maxRange;
    const grounded = shell.vy < 0 && position.y <= 0.04;
    let landing = outOfRange || grounded || shell.life <= 0 || position.y < -0.5;
    let hitBlock: TerrainBlock | null = null;
    let hitWall = false;
    let hitTank: Tank | null = null;

    // 石墙/木箱挡炮弹；草丛不挡
    if (!landing) {
      hitBlock = terrain.findShellBlock(position);
      if (hitBlock) {
        landing = true;
      }
    }

    // 命中敌方坦克（同队不误伤，已击毁的跳过）
    if (!landing) {
      for (const tank of allTanks) {
        if (tank === shell.owner || !tank.isAlive || tank.team === shell.owner.team) {
          continue;
        }
        const tdx = position.x - tank.group.position.x;
        const tdz = position.z - tank.group.position.z;
        if (tdx * tdx + tdz * tdz < TANK_HIT_RADIUS * TANK_HIT_RADIUS) {
          hitTank = tank;
          landing = true;
          break;
        }
      }
    }

    // 撞到四周墙体
    if (
      !landing &&
      (Math.abs(position.x) > ARENA_HALF_WIDTH || Math.abs(position.z) > ARENA_HALF_DEPTH)
    ) {
      position.x = THREE.MathUtils.clamp(
        position.x,
        -(ARENA_HALF_WIDTH - 0.15),
        ARENA_HALF_WIDTH - 0.15,
      );
      position.z = THREE.MathUtils.clamp(
        position.z,
        -(ARENA_HALF_DEPTH - 0.15),
        ARENA_HALF_DEPTH - 0.15,
      );
      hitWall = true;
      landing = true;
    }

    if (landing) {
      const impactPos = position.clone();
      if (hitTank) {
        spawnBurst(impactPos);
        spawnImpactSparks(impactPos, 10);
        applyShellHit(hitTank, shell);
      } else if (hitBlock) {
        if (hitBlock.kind === 'crate') {
          // 木箱：每发掉 1 点耐久（共 3 发），打碎后移除并重新计算寻路网格
          terrain.hitBlock(hitBlock);
        }
        spawnBurst(impactPos);
        spawnImpactSparks(impactPos, 7);
      } else if (hitWall) {
        spawnBurst(impactPos);
        spawnImpactSparks(impactPos, 6);
      } else {
        // 射程耗尽 / 落到地面：把落点收到最大射程处，扬尘并消失，不造成伤害
        if (outOfRange) {
          const speed = Math.hypot(shell.velocity.x, shell.velocity.z);
          if (speed > 1e-4) {
            const k = shell.maxRange / speed;
            position.x = shell.startX + shell.velocity.x * k;
            position.z = shell.startZ + shell.velocity.z * k;
          }
        }
        position.y = 0.05;
        spawnLandingDust(position);
      }
      scene.remove(shell.mesh);
      shells.splice(i, 1);
      if (gameOver) {
        break;
      }
    }
  }

  // 爆炸球 / 粒子 / 冲击波 / 炮口火光 / 飘字
  updateEffects(dt);

  renderer.render(scene, camera);
});
