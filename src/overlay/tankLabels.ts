import * as THREE from 'three';
import type { Tank } from '../game/tank';

/** 头顶标签 DOM 引用集合（供 HUD 同步血量/等级等复用） */
export interface TankLabel {
  tank: Tank;
  name: string;
  isPlayer: boolean;
  el: HTMLDivElement;
  levelEl: HTMLSpanElement;
  hpFillEl: HTMLDivElement;
  /** 回血 buff 角标（没有回血 buff 的坦克为 null） */
  regenEl: HTMLSpanElement | null;
}

/**
 * 高频原生 DOM 层：坦克头顶标签（名称 + 等级 + 带刻度血条 + 回血角标）。
 * 每帧把坦克世界坐标投影到屏幕并更新标签位置（60fps），不经过 Vue 响应式。
 */
export class TankLabelLayer {
  readonly labels: TankLabel[] = [];
  private readonly layerEl = document.getElementById('labels');
  private readonly anchor = new THREE.Vector3();

  constructor(private readonly camera: THREE.Camera) {}

  /** 创建并挂载一辆坦克的头顶标签 */
  add(tank: Tank, name: string, isPlayer: boolean): void {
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
    this.layerEl?.appendChild(el);

    const levelEl = el.querySelector<HTMLSpanElement>('.tank-level');
    const hpFillEl = el.querySelector<HTMLDivElement>('.tick-fill');
    if (!levelEl || !hpFillEl) {
      throw new Error('坦克标签结构创建失败');
    }
    const regenEl = el.querySelector<HTMLSpanElement>('.regen-chip');
    this.labels.push({ tank, name, isPlayer, el, levelEl, hpFillEl, regenEl });
  }

  /** 每帧根据相机投影更新所有头顶标签的屏幕位置（已击毁或出屏时隐藏） */
  update(): void {
    for (const label of this.labels) {
      this.anchor
        .set(
          label.tank.group.position.x,
          label.isPlayer ? 3.6 : 2.5,
          label.tank.group.position.z,
        )
        .project(this.camera);
      const visible =
        label.tank.isAlive &&
        this.anchor.z > -1 &&
        this.anchor.z < 1 &&
        Math.abs(this.anchor.x) <= 0.98 &&
        Math.abs(this.anchor.y) <= 0.98;
      label.el.style.display = visible ? 'block' : 'none';
      if (visible) {
        label.el.style.left = `${(this.anchor.x * 0.5 + 0.5) * window.innerWidth}px`;
        label.el.style.top = `${(-this.anchor.y * 0.5 + 0.5) * window.innerHeight}px`;
      }
    }
  }
}
