/**
 * 战斗视觉特效系统（纯 Three.js，不依赖 Vue / DOM）。
 * 负责：击毁爆炸粒子（火焰 / 黑烟 / 火星）、地面冲击波、炮口火光、落点扬尘与命中火星。
 * 由 main.ts 在初始化时创建一次（CombatEffects(scene)），每帧调用 update(dt) 更新。
 */
import * as THREE from 'three';
import { ARENA_HALF_DEPTH, ARENA_HALF_WIDTH } from './arena';

// ---------- 对象池（粒子） ----------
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
    private readonly scene: THREE.Scene,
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
    this.scene.add(this.mesh);
  }

  /** 立即停用并隐藏全部粒子（新对局 / 返回大厅时） */
  reset(): void {
    for (let i = 0; i < this.items.length; i += 1) {
      this.items[i].active = false;
      this.dummy.position.set(0, -100, 0);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.tmpColor.setRGB(0, 0, 0));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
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


// 火焰配色（十六进制按 sRGB 解释并自动转线性空间）：亮黄 → 琥珀 → 橙 → 橙红 → 红
const FIRE_PALETTE: Array<[number, number, number]> = [
  0xfff3b0, 0xffc04d, 0xff8a1f, 0xff5a14, 0xe0300c,
].map((hex) => {
  const color = new THREE.Color(hex);
  return [color.r, color.g, color.b] as [number, number, number];
});


interface Shockwave {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxScale: number;
  baseOpacity: number;
}

const shockwaveGeo = new THREE.RingGeometry(0.86, 1, 48);

interface MuzzleFlash {
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
  light: THREE.PointLight;
  age: number;
  life: number;
}

const MUZZLE_FLASH_DURATION = 0.09;
const muzzleConeGeo = new THREE.ConeGeometry(0.3, 1.1, 8, 1, true);
muzzleConeGeo.rotateX(Math.PI / 2);
muzzleConeGeo.translate(0, 0, 0.55);
const muzzleCoreGeo = new THREE.IcosahedronGeometry(0.24, 0);
const muzzleLookTarget = new THREE.Vector3();

// ---------- 爆炸球 ----------
interface Burst {
  mesh: THREE.Mesh;
  age: number;
}
const burstGeo = new THREE.SphereGeometry(0.5, 16, 12);
const BURST_DURATION = 0.35;
export class CombatEffects {
  private readonly scene: THREE.Scene;
  private readonly fireParticles: ParticlePool;
  private readonly smokeParticles: ParticlePool;
  private readonly bursts: Burst[] = [];
  private readonly shockwaves: Shockwave[] = [];
  private readonly muzzleFlashes: MuzzleFlash[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.fireParticles = new ParticlePool(
      scene,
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
    this.smokeParticles = new ParticlePool(
      scene,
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
    this.smokeParticles.mesh.renderOrder = 4;
    this.fireParticles.mesh.renderOrder = 6;
  }

  /** 清空全部正在播放的特效（返回大厅 / 开始新对局前） */
  reset(): void {
    for (const burst of this.bursts) {
      this.scene.remove(burst.mesh);
      (burst.mesh.material as THREE.Material).dispose();
    }
    this.bursts.length = 0;
    for (const wave of this.shockwaves) {
      this.scene.remove(wave.mesh);
      (wave.mesh.material as THREE.Material).dispose();
    }
    this.shockwaves.length = 0;
    for (const flash of this.muzzleFlashes) {
      this.scene.remove(flash.group, flash.light);
      flash.material.dispose();
    }
    this.muzzleFlashes.length = 0;
    this.fireParticles.reset();
    this.smokeParticles.reset();
  }

  /** 每帧更新所有战斗视觉特效（爆炸球、粒子、冲击波、炮口火光） */
  update(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i -= 1) {
      const burst = this.bursts[i];
      burst.age += dt;
      const progress = burst.age / BURST_DURATION;
      if (progress >= 1) {
        this.scene.remove(burst.mesh);
        (burst.mesh.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
        continue;
      }
      burst.mesh.scale.setScalar(0.4 + progress * 4);
      (burst.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - progress);
    }
    this.fireParticles.update(dt);
    this.smokeParticles.update(dt);
    this.updateShockwaves(dt);
    this.updateMuzzleFlashes(dt);
  }

  /** 向四周喷射火焰/火星粒子 */
  spawnFireBurst(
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
      this.fireParticles.spawn({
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
  spawnSmokePuffs(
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
      this.smokeParticles.spawn({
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


  spawnShockwave(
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
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, age: 0, duration, maxScale, baseOpacity });
  }

  updateShockwaves(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const wave = this.shockwaves[i];
      wave.age += dt;
      const t = wave.age / wave.duration;
      if (t >= 1) {
        this.scene.remove(wave.mesh);
        (wave.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 2.2);
      wave.mesh.scale.setScalar(0.5 + (wave.maxScale - 0.5) * ease);
      (wave.mesh.material as THREE.MeshBasicMaterial).opacity =
        wave.baseOpacity * Math.pow(1 - t, 1.6);
    }
  }


  spawnMuzzleFlash(position: THREE.Vector3, direction: THREE.Vector3): void {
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
    this.scene.add(group, light);
    this.muzzleFlashes.push({ group, material, light, age: 0, life: MUZZLE_FLASH_DURATION });
  }

  updateMuzzleFlashes(dt: number): void {
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i -= 1) {
      const flash = this.muzzleFlashes[i];
      flash.age += dt;
      const t = flash.age / flash.life;
      if (t >= 1) {
        this.scene.remove(flash.group, flash.light);
        flash.material.dispose();
        this.muzzleFlashes.splice(i, 1);
        continue;
      }
      flash.group.scale.setScalar(0.75 + t * 0.9);
      flash.material.opacity = 0.95 * (1 - t) * (1 - t);
      flash.light.intensity = 26 * (1 - t);
    }
  }

  /** 坦克击毁爆炸：火球 + 二次爆点 + 黑烟 + 火星 + 地面冲击波 */
  spawnTankExplosion(position: THREE.Vector3): void {
    const x = position.x;
    const z = position.z;
    this.spawnShockwave(x, z, 6.6, 0.44, 0xff9a3c, 0.8);
    // 主火球
    this.spawnFireBurst(x, 1.1, z, 28, 3, 10, 0.5, 1.1, 0.4, 0.85, 0.25);
    // 二次爆点，让爆炸范围更饱满
    for (let i = 0; i < 3; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 0.5 + Math.random() * 0.9;
      this.spawnFireBurst(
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
    this.spawnSmokePuffs(x, 1.3, z, 12, [0.025, 0.025, 0.032], 0.8, 2.4, 0.7, 1.4, 0.8, 1.4, 1.6, 1.2);
    // 高速飞溅的亮色火星
    this.spawnFireBurst(x, 1.4, z, 20, 8, 16, 0.1, 0.22, 0.25, 0.5, 0.5);
  }

  /** 炮弹射程耗尽落地：扬尘 + 小冲击波，不造成伤害 */
  spawnLandingDust(position: THREE.Vector3): void {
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
    this.spawnShockwave(x, z, 1.8, 0.3, 0xffcf9a, 0.5);
    this.spawnSmokePuffs(x, 0.25, z, 10, [0.42, 0.32, 0.2], 1, 2.8, 0.35, 0.7, 0.35, 0.65, 0.6, 0.35);
    this.spawnFireBurst(x, 0.25, z, 4, 1.5, 3.5, 0.12, 0.24, 0.18, 0.3, 0.3);
  }

  /** 炮弹命中坦克/障碍/围墙时的火星 */
  spawnImpactSparks(position: THREE.Vector3, count: number): void {
    this.spawnFireBurst(position.x, Math.max(0.4, position.y), position.z, count, 2.5, 7, 0.16, 0.34, 0.18, 0.38, 0.35);
  }

  spawnBurst(position: THREE.Vector3): void {
    const material = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(burstGeo, material);
    mesh.position.copy(position);
    this.scene.add(mesh);
    this.bursts.push({ mesh, age: 0 });
  }
}
