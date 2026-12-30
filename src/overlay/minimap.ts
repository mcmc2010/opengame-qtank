import { ARENA_HALF_DEPTH, ARENA_HALF_WIDTH } from '../game/arena';
import type { Tank } from '../game/tank';
import type { Terrain } from '../game/terrain';

/** 小地图只读取金币的位置与激活状态 */
export interface MinimapCoin {
  x: number;
  z: number;
  active: boolean;
}

export interface MinimapDeps {
  terrain: Terrain;
  coins: MinimapCoin[];
  allTanks: Tank[];
  playerTank: Tank;
}

/**
 * 左上角小地图弹窗（高频原生 Canvas 层，保持独立于 Vue）：
 * 点击 HUD 上的“地图”按钮展开 / 收起；打开时每帧重绘网格、草丛、石墙/木箱、金币与敌我坦克。
 */
export class MinimapOverlay {
  private readonly toggleEl = document.getElementById('minimap-toggle');
  private readonly panelEl = document.getElementById('minimap-panel');
  private readonly canvas = document.getElementById(
    'minimap-canvas',
  ) as HTMLCanvasElement | null;
  private readonly ctx = this.canvas ? this.canvas.getContext('2d') : null;
  private open = false;

  constructor(private readonly deps: MinimapDeps) {
    this.toggleEl?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.setOpen(!this.open);
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  setOpen(open: boolean): void {
    this.open = open;
    if (this.panelEl) {
      this.panelEl.hidden = !open;
    }
    this.toggleEl?.setAttribute('aria-expanded', String(open));
    if (open) {
      this.draw();
    }
  }

  /** 每帧刷新小地图（仅在展开时绘制） */
  update(): void {
    if (this.open) {
      this.draw();
    }
  }

  private draw(): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!this.open || !ctx || !canvas) {
      return;
    }
    const { terrain, coins, allTanks, playerTank } = this.deps;
    const W = canvas.width;
    const H = canvas.height;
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
}
