import * as THREE from 'three';
import type { Tank } from '../game/tank';

interface FloatingPopup {
  el: HTMLDivElement;
  world: THREE.Vector3;
  age: number;
  duration: number;
  drift: number;
}

/**
 * 高频原生 DOM 层：坦克上方的上浮提示。
 * - 金币 / 经验奖励（黄色 +N 与 +EXP，含队友 +1/+10 的小号提示）
 * - 伤害与击毁飘字（红色 / 黄色击毁）
 * - 回血 buff 的绿色 +N 数字
 * 每帧按相机投影定位并更新动画，不经过 Vue 响应式。
 */
export class PopupOverlay {
  private readonly layerEl = document.getElementById('labels');
  private readonly rewardFloats: FloatingPopup[] = [];
  private readonly damageFloats: FloatingPopup[] = [];
  private readonly healFloats: FloatingPopup[] = [];
  private readonly anchor = new THREE.Vector3();

  constructor(private readonly camera: THREE.Camera) {}

  /** 金币 / 经验奖励飘字 */
  spawnRewardFloat(tank: Tank, coins: number, exp: number, teammate: boolean): void {
    const layer = this.layerEl;
    if (!layer) {
      return;
    }
    const el = document.createElement('div');
    el.className = `reward-pop${teammate ? ' teammate' : ''}`;
    el.innerHTML = `
      <span class="reward-main"><i class="coin-ico"></i>+${coins}</span>
      <span class="reward-exp">+${exp} EXP</span>`;
    el.style.display = 'none';
    layer.appendChild(el);

    const pos = tank.group.position;
    // 队友提示稍微错开，避免多辆车同时上浮时完全重叠
    const spread = teammate ? 1.1 : 0.3;
    this.rewardFloats.push({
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

  /** 伤害 / 击毁飘字 */
  spawnDamageFloat(tank: Tank, amount: number, killed: boolean): void {
    const layer = this.layerEl;
    if (!layer) {
      return;
    }
    const el = document.createElement('div');
    el.className = killed ? 'damage-pop kill' : 'damage-pop';
    // 伤害数字统一取整，避免回血等小数血量导致飘字出现长小数
    const rounded = Math.round(amount);
    el.textContent = killed ? `-${rounded} 击毁!` : `-${rounded}`;
    el.style.display = 'none';
    layer.appendChild(el);

    const pos = tank.group.position;
    this.damageFloats.push({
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
  spawnHealFloat(tank: Tank, amount: number): void {
    const layer = this.layerEl;
    if (!layer) {
      return;
    }
    const el = document.createElement('div');
    el.className = 'heal-pop';
    el.textContent = `+${amount}`;
    el.style.display = 'none';
    layer.appendChild(el);

    const pos = tank.group.position;
    this.healFloats.push({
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

  /** 移除所有飘字 DOM（新对局 / 返回大厅时） */
  clear(): void {
    for (const list of [this.rewardFloats, this.damageFloats, this.healFloats]) {
      for (const popup of list) {
        popup.el.remove();
      }
      list.length = 0;
    }
  }

  /** 每帧更新全部飘字（奖励 / 伤害 / 回血） */
  update(dt: number): void {
    this.updateFloatingPopups(this.rewardFloats, dt);
    this.updateFloatingPopups(this.damageFloats, dt);
    this.updateFloatingPopups(this.healFloats, dt);
  }

  private updateFloatingPopups(list: FloatingPopup[], dt: number): void {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const popup = list[i];
      popup.age += dt;
      const t = popup.age / popup.duration;
      if (t >= 1) {
        popup.el.remove();
        list.splice(i, 1);
        continue;
      }

      this.anchor.copy(popup.world).project(this.camera);
      const visible =
        this.anchor.z > -1 &&
        this.anchor.z < 1 &&
        Math.abs(this.anchor.x) <= 1.05 &&
        Math.abs(this.anchor.y) <= 1.05;
      if (!visible) {
        popup.el.style.display = 'none';
        continue;
      }

      const baseX = (this.anchor.x * 0.5 + 0.5) * window.innerWidth;
      const baseY = (-this.anchor.y * 0.5 + 0.5) * window.innerHeight;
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
}
