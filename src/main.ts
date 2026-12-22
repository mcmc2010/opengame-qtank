import * as THREE from 'three';
import { MOVE_SPEED, Tank } from './tank';
import { Terrain, type PathPoint, type TerrainBlock } from './terrain';
import { ARENA_HALF_DEPTH, ARENA_HALF_WIDTH } from './arena';
import { isMobileMode, isTouchDevice } from './device';
import {
  AIPLAYER_SETTINGS,
  COIN_CONFIG,
  LEVEL_CONFIG,
  PLAYER_SETTINGS,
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
  playerTank.group.position.set(x, 0, z);
  playerTank.group.rotation.y = Math.atan2(-x, -z); // 朝向战场中心
  scene.add(playerTank.group);
  playerTank.loadModel().catch((error: unknown) => {
    console.error('玩家坦克 FBX 模型加载失败，继续使用占位模型：', error);
  });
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
    </div>`;
  el.addEventListener('animationend', () => el.classList.remove('level-up'));
  labelLayer?.appendChild(el);

  const levelEl = el.querySelector<HTMLSpanElement>('.tank-level');
  const hpFillEl = el.querySelector<HTMLDivElement>('.tick-fill');
  if (!levelEl || !hpFillEl) {
    throw new Error('坦克标签结构创建失败');
  }
  tankLabels.push({ tank, name, isPlayer, el, levelEl, hpFillEl });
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
  enemyTank.group.position.set(x, 0, z);
  enemyTank.group.rotation.y = Math.atan2(-x, -z);
  scene.add(enemyTank.group);
  allTanks.push(enemyTank);
  // AI 坦克使用方块坦克 OBJ 模型
  enemyTank.loadObjModel().catch((error: unknown) => {
    console.error('敌方坦克 OBJ 模型加载失败，继续使用占位模型：', error);
  });
  const enemy: Enemy = {
    tank: enemyTank,
    name: `AI ${i + 1}`,
    targetCoin: null,
    path: null,
    pathIndex: 0,
    pathCoin: null,
    pathTimer: 0,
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

// ---------- 手机模式：虚拟摇杆 + 攻击按钮 ----------
const joystickEl = document.getElementById('joystick');
const joystickKnobEl = document.getElementById('joystick-knob');
const attackBtnEl = document.getElementById('attack-btn');

let joystickPointerId: number | null = null;
let joystickX = 0;
let joystickY = 0;
let mobileAttackHeld = false;

function setJoystickFromPointer(clientX: number, clientY: number): void {
  if (!joystickEl || !joystickKnobEl) {
    return;
  }
  const rect = joystickEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxRadius = rect.width * 0.3;
  let dx = clientX - cx;
  let dy = clientY - cy;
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
  if (joystickKnobEl) {
    joystickKnobEl.style.transform = 'translate(0px, 0px)';
  }
}

function resetMobileControls(): void {
  resetJoystick();
  mobileAttackHeld = false;
  attackBtnEl?.classList.remove('pressed');
}

if (joystickEl) {
  joystickEl.addEventListener('pointerdown', (event) => {
    if (!document.documentElement.classList.contains('is-mobile')) {
      return;
    }
    event.preventDefault();
    joystickPointerId = event.pointerId;
    joystickEl.classList.add('active');
    joystickEl.setPointerCapture(event.pointerId);
    setJoystickFromPointer(event.clientX, event.clientY);
  });
  joystickEl.addEventListener('pointermove', (event) => {
    if (joystickPointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    setJoystickFromPointer(event.clientX, event.clientY);
  });
  const endJoystick = (event: PointerEvent): void => {
    if (joystickPointerId !== event.pointerId) {
      return;
    }
    if (joystickEl.hasPointerCapture(event.pointerId)) {
      joystickEl.releasePointerCapture(event.pointerId);
    }
    resetJoystick();
  };
  joystickEl.addEventListener('pointerup', endJoystick);
  joystickEl.addEventListener('pointercancel', endJoystick);
  joystickEl.addEventListener('lostpointercapture', () => {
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

// ---------- 炮弹与爆炸特效 ----------
interface Shell {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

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

function fireShell(): void {
  const shot = playerTank.fire();
  const mesh = new THREE.Mesh(shellGeo, shellMat);
  mesh.position.copy(shot.origin);
  mesh.castShadow = true;
  scene.add(mesh);
  shells.push({ mesh, velocity: shot.direction.multiplyScalar(42), life: 1.8 });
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
    if (other === self) {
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
const detailPanelEl = document.getElementById('tank-detail');

let selectedTankName: string | null = null;
let elapsedTime = 0;
let lastTimerSecond = -1;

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

  // 每辆坦克头顶：等级 + 带刻度血条（不显示金币数量，金币通过吃金币时的上浮提示反馈）
  for (const label of tankLabels) {
    const tank = label.tank;
    const percent = healthPercent(tank);
    label.levelEl.textContent = `Lv.${tank.level}`;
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
      return `
        <li class="${label.isPlayer ? 'is-player' : ''}${label.name === selectedTankName ? ' is-selected' : ''}" data-tank="${label.name}" title="点击查看详细信息">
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
            <span>经验 ${expText}</span>
            <span class="coin-wallet">金币 ${tank.coins}</span>
          </div>
        </li>`;
    })
    .join('');

  // 选中坦克的属性随等级/经验/金币变化实时刷新
  renderTankDetail();
}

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
        ${tank.hidden ? '<span class="hidden-chip">隐蔽中</span>' : ''}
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

leaderboardToggleEl?.addEventListener('click', () => {
  if (!mobileMode) {
    return;
  }
  applyLeaderboardCollapse(!leaderboardCollapsed);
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

// ---------- 吃金币奖励上浮提示（金币图标 + 黄字；队友显示较小的助攻提示） ----------
interface RewardFloat {
  el: HTMLDivElement;
  world: THREE.Vector3;
  age: number;
  duration: number;
  drift: number;
}

const rewardFloats: RewardFloat[] = [];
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

function updateRewardFloats(dt: number): void {
  for (let i = rewardFloats.length - 1; i >= 0; i -= 1) {
    const popup = rewardFloats[i];
    popup.age += dt;
    const t = popup.age / popup.duration;
    if (t >= 1) {
      popup.el.remove();
      rewardFloats.splice(i, 1);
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

function collectCoin(coin: Coin, collector: Tank): void {
  if (!coin.active) {
    return;
  }
  coin.active = false;
  coin.group.visible = false;
  coin.respawnTimer = COIN_RESPAWN_DELAY;

  // 金币奖励：拾取者 +10 金币 +100 经验；
  // 同队队友（AI 队的另外 4 辆 AI）各 +1 金币 +10 经验；玩家队只有自己
  const leveledUpTanks: Tank[] = [];

  collector.addCoins(COIN_CONFIG.SELF_COINS);
  spawnRewardFloat(collector, COIN_CONFIG.SELF_COINS, LEVEL_CONFIG.COIN_EXP, false);
  if (collector.gainExp(LEVEL_CONFIG.COIN_EXP)) {
    leveledUpTanks.push(collector);
  }

  for (const teammate of allTanks) {
    if (teammate === collector || teammate.team !== collector.team) {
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
    const label = tankLabels.find((item) => item.tank === tank);
    if (label) {
      label.el.classList.remove('level-up');
      void label.el.offsetWidth; // 重启动画
      label.el.classList.add('level-up');
    }
    spawnBurst(new THREE.Vector3(tank.group.position.x, 1.3, tank.group.position.z));
  }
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

    // 玩家拾取
    if (
      Math.hypot(playerTank.group.position.x - coin.x, playerTank.group.position.z - coin.z) <
      COIN_PICKUP_RADIUS
    ) {
      collectCoin(coin, playerTank);
      continue;
    }

    // 敌方坦克拾取
    for (const enemy of enemies) {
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

  enemyTank.terrainSpeedFactor = terrain.speedFactorAt(pos.x, pos.z);
  const prevX = pos.x;
  const prevZ = pos.z;
  enemyTank.update(dt, { forward, turn, turretTurn: 0 });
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

// ---------- 自适应窗口 ----------
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  fitCamera();
  syncDeviceMode(false);
  if (mobileMode) {
    updateMobileCamera(0, true);
  }
  if (selectedTankName !== null) {
    renderTankDetail();
  }
});

// ---------- 主循环 ----------
const clock = new THREE.Clock();
let fireCooldown = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);

  // 左上角游戏计时
  updateGameTimer(dt);

  // 地形速度系数（草丛内 0.8 倍速）
  for (const t of allTanks) {
    t.terrainSpeedFactor = terrain.speedFactorAt(
      t.group.position.x,
      t.group.position.z,
    );
  }

  // 玩家输入：键盘（桌面）+ 摇杆（手机，方向即前进方向，坦克自动转向并前进）
  let forward = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
  let turn = pressed('KeyA', 'ArrowLeft') - pressed('KeyD', 'ArrowRight');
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

  // 玩家坦克移动（带地形和其他坦克阻挡）
  const prevX = playerTank.group.position.x;
  const prevZ = playerTank.group.position.z;
  playerTank.update(dt, {
    forward,
    turn,
    turretTurn: pressed('KeyQ') - pressed('KeyE'),
  });
  if (
    hitsObstacle(playerTank.group.position) ||
    hitsOtherTank(playerTank, playerTank.group.position)
  ) {
    playerTank.group.position.x = prevX;
    playerTank.group.position.z = prevZ;
  }
  playerMarker.position.set(
    playerTank.group.position.x,
    0.06,
    playerTank.group.position.z,
  );

  // 敌方坦克自由活动并寻找金币
  for (const enemy of enemies) {
    updateEnemy(enemy, dt);
  }

  // 草丛隐蔽状态（头顶标签与详情面板同步）
  for (const label of tankLabels) {
    const tank = label.tank;
    const inBush = terrain.isInBush(tank.group.position.x, tank.group.position.z);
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

  // 手机模式：拉近镜头并平滑跟随玩家（桌面模式保持固定俯视 + 手动缩放/平移）
  if (mobileMode) {
    updateMobileCamera(dt);
  }

  // 头顶血条与等级标签跟随坦克
  updateTankLabels();
  // 吃金币奖励上浮提示
  updateRewardFloats(dt);

  // 开火（暂时只保留玩家开火的视觉效果，不结算坦克间伤害）
  fireCooldown = Math.max(0, fireCooldown - dt);
  if ((keys.has('Space') || mobileAttackHeld) && fireCooldown === 0) {
    fireShell();
    fireCooldown = 0.35;
  }

  // 炮弹
  for (let i = shells.length - 1; i >= 0; i -= 1) {
    const shell = shells[i];
    shell.life -= dt;
    shell.mesh.position.addScaledVector(shell.velocity, dt);

    const position = shell.mesh.position;
    let hit = shell.life <= 0 || position.y < 0.1;
    let hitBlock: TerrainBlock | null = null;

    // 石墙/木箱挡炮弹；草丛不挡
    if (!hit) {
      hitBlock = terrain.findShellBlock(position);
      if (hitBlock) {
        hit = true;
      }
    }

    // 撞到四周墙体
    if (
      !hit &&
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
      hit = true;
    }

    if (hit) {
      if (hitBlock && hitBlock.kind === 'crate') {
        // 木箱：每发掉 1 点耐久（共 3 发），打碎后移除并重新计算寻路网格
        terrain.hitBlock(hitBlock);
      }
      spawnBurst(position.clone());
      scene.remove(shell.mesh);
      shells.splice(i, 1);
    }
  }

  // 爆炸特效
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

  renderer.render(scene, camera);
});
