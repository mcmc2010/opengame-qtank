import * as THREE from 'three';
import { ARENA_HALF_DEPTH, ARENA_HALF_WIDTH } from './arena';

export type BlockKind = 'stone' | 'crate';

export interface TerrainBlock {
  kind: BlockKind;
  mesh: THREE.Mesh;
  box: THREE.Box3;
  hp: number;
  maxHp: number;
  active: boolean;
  /** 木箱边长（受损缩小时用于保持贴地）；石墙为 0 */
  baseSize: number;
}

export interface BushPatch {
  x: number;
  z: number;
  radius: number;
}

export interface PathPoint {
  x: number;
  z: number;
}

const CELL = 1;
const TANK_RADIUS = 1.7;
const NAV_RADIUS = 1.75;
const BUSH_SPEED_FACTOR = 0.8;
const BUSH_PATH_COST = 1.35;
const CRATE_HP = 3;

// 以下布局按 64×48（半宽 32、半深 24）设计，再按实际 arena 尺寸等比缩放坐标，
// 并且每件地形都镜像 180°，保证玩家（左下）与 AI（右上）出生点完全对称。
const BASE_HALF_W = 32;
const BASE_HALF_D = 24;

// [x, z, 宽(X), 深(Z)] 石墙/混凝土残垣（硬掩体，不可破坏）
const STONE_DEFS: Array<[number, number, number, number]> = [
  [-9, -7, 6.0, 1.0],
  [10, -13, 1.0, 5.0],
  [-19, 9, 1.0, 5.0],
  [-20, -4, 4.5, 1.0],
  [-5, 14, 4.5, 1.0],
  [3, -6, 1.0, 4.0],
];

// [x, z, 尺寸] 可破坏木箱（3 发炮弹打碎；高度足够挡住炮弹）
const CRATE_DEFS: Array<[number, number, number]> = [
  [-15, -15, 2.0],
  [20, -16, 1.9],
  [13, -2, 1.9],
  [-24, 7.5, 2.0],
  [-2, -19, 1.9],
  [6, 11, 2.0],
  [-14, 20, 1.9],
];

// [x, z, 半径] 草丛/灌木（可穿行、轻微减速、隐藏坦克、挡视线、不挡炮弹）
const BUSH_DEFS: Array<[number, number, number]> = [
  [-14, -3, 2.8],
  [24, 12, 2.6],
  [-1.5, -9.5, 2.6],
  [-28, 4, 2.6],
  [21, 16, 2.6],
];

export function distanceToBoxXZ(x: number, z: number, box: THREE.Box3): number {
  const nearestX = THREE.MathUtils.clamp(x, box.min.x, box.max.x);
  const nearestZ = THREE.MathUtils.clamp(z, box.min.z, box.max.z);
  return Math.hypot(x - nearestX, z - nearestZ);
}

export class Terrain {
  readonly blocks: TerrainBlock[] = [];
  readonly bushes: BushPatch[] = [];

  private readonly scene: THREE.Scene;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellCount: number;

  /** 1 = 坦克中心不能进入（障碍按 NAV_RADIUS 膨胀 + 围墙边界） */
  private readonly tankBlocked: Uint8Array;
  /** 1 = 草丛格（A* 代价更高） */
  private readonly bushCells: Uint8Array;
  /** 1 = 阻挡视线（石墙、木箱、草丛） */
  private readonly sightBlocked: Uint8Array;

  // A* 复用缓冲
  private readonly gScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly closed: Uint8Array;
  private readonly crateExtras = new Map<THREE.Mesh, THREE.Mesh>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.cols = Math.round((ARENA_HALF_WIDTH * 2) / CELL);
    this.rows = Math.round((ARENA_HALF_DEPTH * 2) / CELL);
    this.cellCount = this.cols * this.rows;

    this.tankBlocked = new Uint8Array(this.cellCount);
    this.bushCells = new Uint8Array(this.cellCount);
    this.sightBlocked = new Uint8Array(this.cellCount);

    this.gScore = new Float32Array(this.cellCount);
    this.cameFrom = new Int32Array(this.cellCount);
    this.closed = new Uint8Array(this.cellCount);

    this.buildLayout();
    this.rebuildGrids();
  }

  // ---------- 地形搭建 ----------
  private buildLayout(): void {
    const sx = ARENA_HALF_WIDTH / BASE_HALF_W;
    const sz = ARENA_HALF_DEPTH / BASE_HALF_D;

    // 石墙
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x5f6b7c,
      roughness: 0.88,
      metalness: 0.08,
    });
    const stoneCapMat = new THREE.MeshStandardMaterial({
      color: 0x8090a3,
      roughness: 0.76,
      metalness: 0.12,
    });
    for (const [bx, bz, width, depth] of STONE_DEFS) {
      for (const sign of [1, -1]) {
        this.addStone(sign * bx * sx, sign * bz * sz, width, depth, stoneMat, stoneCapMat);
      }
    }

    // 木箱
    let crateIndex = 0;
    for (const [bx, bz, size] of CRATE_DEFS) {
      for (const sign of [1, -1]) {
        this.addCrate(sign * bx * sx, sign * bz * sz, size, crateIndex);
        crateIndex += 1;
      }
    }

    // 草丛
    const leafGeo = new THREE.IcosahedronGeometry(1, 1);
    const leafMats = [
      new THREE.MeshStandardMaterial({
        color: 0x2e6a45,
        roughness: 0.92,
        metalness: 0,
        flatShading: true,
        transparent: true,
        opacity: 0.82,
      }),
      new THREE.MeshStandardMaterial({
        color: 0x3f8757,
        roughness: 0.9,
        metalness: 0,
        flatShading: true,
        transparent: true,
        opacity: 0.78,
      }),
    ];
    for (const [bx, bz, radius] of BUSH_DEFS) {
      for (const sign of [1, -1]) {
        this.addBush(sign * bx * sx, sign * bz * sz, radius, leafGeo, leafMats);
      }
    }
  }

  private addStone(
    cx: number,
    cz: number,
    width: number,
    depth: number,
    mat: THREE.MeshStandardMaterial,
    capMat: THREE.MeshStandardMaterial,
  ): void {
    const height = 1.9;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    wall.position.set(cx, height / 2, cz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    this.scene.add(wall);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.12, 0.16, depth + 0.12),
      capMat,
    );
    cap.position.set(cx, height + 0.02, cz);
    cap.castShadow = true;
    cap.receiveShadow = true;
    this.scene.add(cap);

    const box = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(cx, height / 2, cz),
      new THREE.Vector3(width, height, depth),
    );
    this.blocks.push({
      kind: 'stone',
      mesh: wall,
      box,
      hp: Number.POSITIVE_INFINITY,
      maxHp: Number.POSITIVE_INFINITY,
      active: true,
      baseSize: 0,
    });
  }

  private addCrate(cx: number, cz: number, size: number, index: number): void {
    const material = new THREE.MeshStandardMaterial({
      color: index % 3 === 0 ? 0x5c421f : 0x6b4f2a,
      roughness: 0.85,
      metalness: 0.05,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), material);
    mesh.position.set(cx, size / 2, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    // 顶部深色包边：中心与箱体顶面齐平并上下各凸出 0.06，避免与箱体顶面共面产生 z-fighting
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(size + 0.06, 0.12, size + 0.06),
      new THREE.MeshStandardMaterial({ color: 0x3f2d17, roughness: 0.9 }),
    );
    trim.position.set(cx, size, cz);
    trim.castShadow = true;
    trim.receiveShadow = true;
    this.scene.add(trim);
    this.crateExtras.set(mesh, trim);

    const box = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(cx, size / 2, cz),
      new THREE.Vector3(size, size, size),
    );
    this.blocks.push({
      kind: 'crate',
      mesh,
      box,
      hp: CRATE_HP,
      maxHp: CRATE_HP,
      active: true,
      baseSize: size,
    });
  }

  private addBush(
    cx: number,
    cz: number,
    radius: number,
    leafGeo: THREE.BufferGeometry,
    leafMats: THREE.MeshStandardMaterial[],
  ): void {
    this.bushes.push({ x: cx, z: cz, radius });

    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    const count = 8;
    for (let i = 0; i < count; i += 1) {
      const angle = i === 0 ? 0 : ((i - 1) / (count - 1)) * Math.PI * 2 + 0.4;
      const dist = i === 0 ? 0 : radius * (i % 2 === 0 ? 0.55 : 0.42);
      const blobRadius = radius * (i === 0 ? 0.62 : i % 2 === 0 ? 0.48 : 0.4);
      const blob = new THREE.Mesh(leafGeo, leafMats[i % 2]);
      blob.position.set(
        Math.sin(angle) * dist,
        0.72 + (i % 3) * 0.24,
        Math.cos(angle) * dist,
      );
      blob.scale.set(blobRadius, blobRadius * 0.68, blobRadius);
      blob.rotation.y = angle * 1.7 + i;
      group.add(blob);
    }
    this.scene.add(group);
  }

  // ---------- 网格与查询 ----------
  private cellX(x: number): number {
    return THREE.MathUtils.clamp(
      Math.floor((x + ARENA_HALF_WIDTH) / CELL),
      0,
      this.cols - 1,
    );
  }

  private cellY(z: number): number {
    return THREE.MathUtils.clamp(
      Math.floor((z + ARENA_HALF_DEPTH) / CELL),
      0,
      this.rows - 1,
    );
  }

  private cellCenterX(cx: number): number {
    return -ARENA_HALF_WIDTH + (cx + 0.5) * CELL;
  }

  private cellCenterZ(cy: number): number {
    return -ARENA_HALF_DEPTH + (cy + 0.5) * CELL;
  }

  private cellIndexOf(x: number, z: number): number {
    return this.cellY(z) * this.cols + this.cellX(x);
  }

  private rebuildGrids(): void {
    this.tankBlocked.fill(0);
    this.bushCells.fill(0);
    this.sightBlocked.fill(0);

    // 围墙边界
    for (let cy = 0; cy < this.rows; cy += 1) {
      for (let cx = 0; cx < this.cols; cx += 1) {
        const x = this.cellCenterX(cx);
        const z = this.cellCenterZ(cy);
        if (
          Math.abs(x) > ARENA_HALF_WIDTH - TANK_RADIUS ||
          Math.abs(z) > ARENA_HALF_DEPTH - TANK_RADIUS
        ) {
          this.tankBlocked[cy * this.cols + cx] = 1;
        }
      }
    }

    // 石墙与木箱：膨胀后标记不可通行格；投影相交格标记挡视线
    for (const block of this.blocks) {
      if (!block.active) {
        continue;
      }
      const { min, max } = block.box;
      const cx0 = this.cellX(min.x - NAV_RADIUS);
      const cx1 = this.cellX(max.x + NAV_RADIUS);
      const cy0 = this.cellY(min.z - NAV_RADIUS);
      const cy1 = this.cellY(max.z + NAV_RADIUS);
      for (let cy = cy0; cy <= cy1; cy += 1) {
        for (let cx = cx0; cx <= cx1; cx += 1) {
          const px = this.cellCenterX(cx);
          const pz = this.cellCenterZ(cy);
          if (distanceToBoxXZ(px, pz, block.box) < NAV_RADIUS) {
            this.tankBlocked[cy * this.cols + cx] = 1;
          }
        }
      }

      const sx0 = this.cellX(min.x);
      const sx1 = this.cellX(max.x);
      const sz0 = this.cellY(min.z);
      const sz1 = this.cellY(max.z);
      for (let cy = sz0; cy <= sz1; cy += 1) {
        for (let cx = sx0; cx <= sx1; cx += 1) {
          const px = this.cellCenterX(cx);
          const pz = this.cellCenterZ(cy);
          if (
            px + CELL / 2 > min.x &&
            px - CELL / 2 < max.x &&
            pz + CELL / 2 > min.z &&
            pz - CELL / 2 < max.z
          ) {
            this.sightBlocked[cy * this.cols + cx] = 1;
          }
        }
      }
    }

    // 草丛：可通行但代价更高；同时挡视线
    for (const bush of this.bushes) {
      const cx0 = this.cellX(bush.x - bush.radius);
      const cx1 = this.cellX(bush.x + bush.radius);
      const cy0 = this.cellY(bush.z - bush.radius);
      const cy1 = this.cellY(bush.z + bush.radius);
      for (let cy = cy0; cy <= cy1; cy += 1) {
        for (let cx = cx0; cx <= cx1; cx += 1) {
          const px = this.cellCenterX(cx);
          const pz = this.cellCenterZ(cy);
          if (Math.hypot(px - bush.x, pz - bush.z) <= bush.radius) {
            const idx = cy * this.cols + cx;
            this.bushCells[idx] = 1;
            this.sightBlocked[idx] = 1;
          }
        }
      }
    }
  }

  /** 坦克圆形碰撞：是否碰到石墙或未破坏的木箱 */
  collidesTank(x: number, z: number, radius = TANK_RADIUS): boolean {
    for (const block of this.blocks) {
      if (block.active && distanceToBoxXZ(x, z, block.box) < radius) {
        return true;
      }
    }
    return false;
  }

  /** 炮弹命中的第一个障碍（石墙或木箱），草丛不阻挡炮弹 */
  findShellBlock(position: THREE.Vector3): TerrainBlock | null {
    for (const block of this.blocks) {
      if (block.active && block.box.containsPoint(position)) {
        return block;
      }
    }
    return null;
  }

  /** 炮弹命中木箱：掉 1 点耐久并表现受损；返回是否被摧毁 */
  hitBlock(block: TerrainBlock, damage = 1): boolean {
    if (!block.active || block.kind !== 'crate') {
      return false;
    }
    block.hp -= damage;
    if (block.hp <= 0) {
      block.active = false;
      this.scene.remove(block.mesh);
      this.removeCrateExtras(block.mesh);
      block.mesh.geometry.dispose();
      (block.mesh.material as THREE.Material).dispose();
      this.rebuildGrids();
      return true;
    }

    const ratio = block.hp / block.maxHp;
    const scale = 0.82 + 0.18 * ratio;
    block.mesh.scale.setScalar(scale);
    block.mesh.position.y = (block.baseSize * scale) / 2;
    const material = block.mesh.material as THREE.MeshStandardMaterial;
    material.color.multiplyScalar(0.86);

    const trim = this.crateExtras.get(block.mesh);
    if (trim) {
      trim.scale.setScalar(scale);
      trim.position.y = block.baseSize * scale;
    }
    return false;
  }

  private removeCrateExtras(mesh: THREE.Mesh): void {
    const trim = this.crateExtras.get(mesh);
    if (trim) {
      this.scene.remove(trim);
      trim.geometry.dispose();
      (trim.material as THREE.Material).dispose();
      this.crateExtras.delete(mesh);
    }
  }

  /** 坦克中心是否位于草丛内 */
  isInBush(x: number, z: number): boolean {
    for (const bush of this.bushes) {
      if (Math.hypot(x - bush.x, z - bush.z) < bush.radius * 0.88) {
        return true;
      }
    }
    return false;
  }

  /** 草丛内减速，其余地形为 1 */
  speedFactorAt(x: number, z: number): number {
    return this.isInBush(x, z) ? BUSH_SPEED_FACTOR : 1;
  }

  /** 视线检测（石墙/木箱/草丛都会阻挡；起点自身所在草丛不挡自己） */
  hasLineOfSight(x0: number, z0: number, x1: number, z1: number): boolean {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) {
      return !this.sightBlocked[this.cellIndexOf(x1, z1)];
    }
    const startCx = this.cellX(x0);
    const startCy = this.cellY(z0);
    const steps = Math.max(1, Math.ceil(dist / 0.2));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const px = x0 + dx * t;
      const pz = z0 + dz * t;
      const cx = this.cellX(px);
      const cy = this.cellY(pz);
      if (cx === startCx && cy === startCy) {
        continue;
      }
      if (this.sightBlocked[cy * this.cols + cx]) {
        return false;
      }
    }
    return true;
  }

  // ---------- A* 寻路 ----------
  private isWalkablePoint(x: number, z: number, margin: number): boolean {
    if (
      Math.abs(x) > ARENA_HALF_WIDTH - margin ||
      Math.abs(z) > ARENA_HALF_DEPTH - margin
    ) {
      return false;
    }
    for (const block of this.blocks) {
      if (block.active && distanceToBoxXZ(x, z, block.box) < margin) {
        return false;
      }
    }
    return true;
  }

  private canWalkStraight(x0: number, z0: number, x1: number, z1: number): boolean {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dz);
    // 采样稍密 + 留 0.35 余量，避免直线平滑切到墙/箱角
    const steps = Math.max(1, Math.ceil(dist / 0.18));
    const margin = TANK_RADIUS + 0.35;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      if (!this.isWalkablePoint(x0 + dx * t, z0 + dz * t, margin)) {
        return false;
      }
    }
    return true;
  }

  private nearestOpenCell(index: number): number {
    if (!this.tankBlocked[index]) {
      return index;
    }
    const sx = index % this.cols;
    const sy = Math.floor(index / this.cols);
    for (let radius = 1; radius <= 4; radius += 1) {
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) {
            continue;
          }
          const nx = sx + dx;
          const ny = sy + dy;
          if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) {
            continue;
          }
          const idx = ny * this.cols + nx;
          if (!this.tankBlocked[idx]) {
            return idx;
          }
        }
      }
    }
    return -1;
  }

  /** 从起点到目标的 A* 路径（世界坐标路点，已做直线平滑）；无路可走返回 null */
  findPath(startX: number, startZ: number, goalX: number, goalZ: number): PathPoint[] | null {
    let start = this.cellIndexOf(startX, startZ);
    let goal = this.cellIndexOf(goalX, goalZ);
    start = this.nearestOpenCell(start);
    goal = this.nearestOpenCell(goal);
    if (start < 0 || goal < 0) {
      return null;
    }
    if (start === goal) {
      return [{ x: goalX, z: goalZ }];
    }

    const total = this.cellCount;
    for (let i = 0; i < total; i += 1) {
      this.gScore[i] = Infinity;
      this.cameFrom[i] = -1;
      this.closed[i] = 0;
    }

    const goalCx = goal % this.cols;
    const goalCy = Math.floor(goal / this.cols);
    const heuristic = (cx: number, cy: number): number => {
      const dx = Math.abs(cx - goalCx);
      const dy = Math.abs(cy - goalCy);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    };

    const openIdx: number[] = [];
    const openF: number[] = [];
    const pushOpen = (idx: number, f: number): void => {
      openIdx.push(idx);
      openF.push(f);
      let i = openIdx.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (openF[parent] <= openF[i]) {
          break;
        }
        [openIdx[parent], openIdx[i]] = [openIdx[i], openIdx[parent]];
        [openF[parent], openF[i]] = [openF[i], openF[parent]];
        i = parent;
      }
    };
    const popOpen = (): number => {
      const top = openIdx[0];
      const lastIdx = openIdx.pop() as number;
      const lastF = openF.pop() as number;
      if (openIdx.length > 0) {
        openIdx[0] = lastIdx;
        openF[0] = lastF;
        let i = 0;
        for (;;) {
          const left = i * 2 + 1;
          const right = left + 1;
          let smallest = i;
          if (left < openIdx.length && openF[left] < openF[smallest]) {
            smallest = left;
          }
          if (right < openIdx.length && openF[right] < openF[smallest]) {
            smallest = right;
          }
          if (smallest === i) {
            break;
          }
          [openIdx[smallest], openIdx[i]] = [openIdx[i], openIdx[smallest]];
          [openF[smallest], openF[i]] = [openF[i], openF[smallest]];
          i = smallest;
        }
      }
      return top;
    };

    const startCx = start % this.cols;
    const startCy = Math.floor(start / this.cols);
    this.gScore[start] = 0;
    pushOpen(start, heuristic(startCx, startCy));

    const neighbors: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ];

    let found = false;
    while (openIdx.length > 0) {
      const current = popOpen();
      if (this.closed[current]) {
        continue;
      }
      if (current === goal) {
        found = true;
        break;
      }
      this.closed[current] = 1;
      const cx = current % this.cols;
      const cy = Math.floor(current / this.cols);

      for (const [dx, dy] of neighbors) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) {
          continue;
        }
        const nidx = ny * this.cols + nx;
        if (this.closed[nidx] || this.tankBlocked[nidx]) {
          continue;
        }
        // 禁止斜穿墙角
        if (dx !== 0 && dy !== 0) {
          if (
            this.tankBlocked[cy * this.cols + nx] ||
            this.tankBlocked[ny * this.cols + cx]
          ) {
            continue;
          }
        }
        const stepCost =
          (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1) *
          (this.bushCells[nidx] ? BUSH_PATH_COST : 1);
        const tentative = this.gScore[current] + stepCost;
        if (tentative < this.gScore[nidx]) {
          this.gScore[nidx] = tentative;
          this.cameFrom[nidx] = current;
          pushOpen(nidx, tentative + heuristic(nx, ny));
        }
      }
    }

    if (!found) {
      return null;
    }

    // 回溯格子路径
    const cells: number[] = [];
    for (let cur = goal; cur !== -1; cur = this.cameFrom[cur]) {
      cells.push(cur);
      if (cur === start) {
        break;
      }
    }
    cells.reverse();

    // 直线平滑：从当前锚点尽量连到更远的路点
    const points: PathPoint[] = [];
    let anchorX = startX;
    let anchorZ = startZ;
    let index = 0;
    while (index < cells.length) {
      let far = index;
      for (let j = cells.length - 1; j > index; j -= 1) {
        const cell = cells[j];
        const px = this.cellCenterX(cell % this.cols);
        const pz = this.cellCenterZ(Math.floor(cell / this.cols));
        if (this.canWalkStraight(anchorX, anchorZ, px, pz)) {
          far = j;
          break;
        }
      }
      const chosen = cells[far];
      const wx = this.cellCenterX(chosen % this.cols);
      const wz = this.cellCenterZ(Math.floor(chosen / this.cols));
      points.push({ x: wx, z: wz });
      anchorX = wx;
      anchorZ = wz;
      index = far + 1;
    }

    // 最后一段直接收到实际目标点
    const last = points[points.length - 1];
    if (last && this.canWalkStraight(last.x, last.z, goalX, goalZ)) {
      points[points.length - 1] = { x: goalX, z: goalZ };
    }
    return points;
  }
}
