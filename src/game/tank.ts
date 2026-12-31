import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { ARENA_HALF_DEPTH, ARENA_HALF_WIDTH } from './arena';
import {
  CHARACTER_SETTING,
  DEFAULT_PLAYER_VEHICLE,
  LEVEL_CONFIG,
  VEHICLE_SETTINGS,
  expToNextLevel,
  getLevelSettings,
} from './const';
import type { TeamId, VehicleId } from './const';
import { VEHICLE_MODEL_PATHS } from './resources';

/** 预加载指定载具的模型模板（供大厅切换载具后即时 clone；模板按 URL 缓存） */
export function preloadVehicleModel(vehicleId: VehicleId): Promise<THREE.Group> {
  const url = VEHICLE_MODEL_PATHS[vehicleId];
  return vehicleId === 'none' ? loadObjModelTemplate(url) : loadModelTemplate(url);
}

export interface TankInput {
  /** -1 后退, 0 停止, 1 前进 */
  forward: number;
  /** -1 右转, 1 左转 */
  turn: number;
  /** -1 炮塔右转, 1 炮塔左转（无瞄准目标时生效） */
  turretTurn: number;
  /** 可选：炮塔自动瞄准的世界坐标（桌面鼠标 / 手机自动瞄准 / AI 自动攻击） */
  aimX?: number;
  aimZ?: number;
  /**
   * 无瞄准目标且无手动炮塔输入时，是否让炮管自动回正到车体正前方。
   * 手机玩家（自动瞄准）与 AI 为 true；PC 玩家为 false，保留最后的炮塔角度不回正。
   */
  autoRecenterTurret?: boolean;
}

export interface Shot {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
}

export const MOVE_SPEED = 7.5;
const TURN_SPEED = 1.9;
const TURRET_SPEED = 2.2;
const TURRET_AIM_SPEED = 5.5;
/** 非战斗状态（无瞄准目标且无手动转动输入）时炮塔回正到车体正前方的角速度（弧度/秒） */
const TURRET_RETURN_SPEED = 3.2;
const WHEEL_RADIUS = 0.42;
const BOUND_MARGIN = 1.7;
/** 受击闪白持续时间（秒） */
const HIT_FLASH_DURATION = 0.16;

/** 受击闪白需要临时修改的材质及其原始自发光参数 */
interface FlashMaterial {
  material: THREE.MeshStandardMaterial | THREE.MeshPhongMaterial;
  baseEmissive: THREE.Color;
  baseIntensity: number;
}

// FBX 模型以厘米级尺寸制作，缩放到与场景/碰撞半径匹配
const MODEL_SCALE = 0.8;
const MODEL_RECOIL_DISTANCE = 0.45;
const MODEL_PITCH_KICK = 0.14;
const MODEL_MUZZLE_OFFSET = 0.2;
const MODEL_WHEEL_RADIUS = 0.38; // 模型局部单位，动画中车轮 1 秒转一圈
const WALK_TIME_SCALE =
  MOVE_SPEED / (Math.PI * 2 * MODEL_WHEEL_RADIUS * MODEL_SCALE);

// 这些控制节点由游戏逻辑（炮塔旋转/后坐/俯仰）直接驱动，行走动画不应覆盖它们
const MANUAL_CONTROL_NODES = new Set([
  'CTRL_Turret_Yaw',
  'CTRL_Cannon_Pitch',
  'CTRL_Cannon_Recoil',
]);

// 每种载具的 FBX / OBJ 模型模板只解析一次（按 URL 缓存），各坦克实例 clone 一份
const fbxTemplateCache = new Map<string, Promise<THREE.Group>>();

function loadModelTemplate(url: string): Promise<THREE.Group> {
  let promise = fbxTemplateCache.get(url);
  if (!promise) {
    promise = new FBXLoader().loadAsync(url).catch((error: unknown) => {
      fbxTemplateCache.delete(url);
      throw error;
    });
    fbxTemplateCache.set(url, promise);
  }
  return promise;
}

const objTemplateCache = new Map<string, Promise<THREE.Group>>();

function loadObjModelTemplate(url: string): Promise<THREE.Group> {
  let promise = objTemplateCache.get(url);
  if (!promise) {
    promise = new OBJLoader()
      .loadAsync(url)
      .then((group) => {
        const palette: Record<string, THREE.MeshStandardMaterial> = {
          Hull_Olive: new THREE.MeshStandardMaterial({
            color: 0x5f6f3d,
            roughness: 0.72,
            metalness: 0.35,
          }),
          Dark_Olive: new THREE.MeshStandardMaterial({
            color: 0x3c4728,
            roughness: 0.8,
            metalness: 0.3,
          }),
          Track_Dark: new THREE.MeshStandardMaterial({
            color: 0x1b1e21,
            roughness: 0.95,
            metalness: 0.15,
          }),
          Gunmetal: new THREE.MeshStandardMaterial({
            color: 0x9aa2a8,
            roughness: 0.45,
            metalness: 0.75,
          }),
          Wheel_Hub: new THREE.MeshStandardMaterial({
            color: 0x8a9460,
            roughness: 0.6,
            metalness: 0.4,
          }),
        };
        const fallback = new THREE.MeshStandardMaterial({
          color: 0x5f6f3d,
          roughness: 0.75,
          metalness: 0.25,
        });

        group.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = true;
            object.receiveShadow = true;
            const sourceMaterials = Array.isArray(object.material)
              ? object.material
              : [object.material];
            const mapped = sourceMaterials.map(
              (material) => palette[material.name] ?? fallback,
            );
            object.material = Array.isArray(object.material) ? mapped : mapped[0];
            for (const material of sourceMaterials) {
              material.dispose();
            }
          }
        });
        return group;
      })
      .catch((error: unknown) => {
        objTemplateCache.delete(url);
        throw error;
      });
    objTemplateCache.set(url, promise);
  }
  return promise;
}

/** 占位模型（FBX 加载完成前显示）的部件引用 */
interface PlaceholderRig {
  root: THREE.Group;
  turret: THREE.Group;
  barrel: THREE.Group;
  muzzle: THREE.Object3D;
  wheels: THREE.Mesh[];
}

/**
 * FBX 模型的绑定信息。
 * 模型来自 Blender，根节点 QQ_Tank_Root 带 -90° X 旋转：
 * 其子节点处于 Z-up 局部空间（前向 -Y、上向 +Z、右向 +X）。
 */
interface FbxRig {
  mixer: THREE.AnimationMixer | null;
  walkAction: THREE.AnimationAction | null;
  turretYaw: THREE.Object3D | null;
  cannonPitch: THREE.Object3D | null;
  cannonRecoil: THREE.Object3D | null;
  muzzle: THREE.Object3D | null;
  wheels: THREE.Object3D[];
  turretBaseZ: number;
  pitchBaseX: number;
  recoilBaseY: number;
  wheelBaseX: number[];
}

/** 只保留有变化的动画轨道，并排除由游戏逻辑手动控制的节点 */
function pickAnimatedTracks(clip: THREE.AnimationClip): THREE.KeyframeTrack[] {
  return clip.tracks.filter((track) => {
    const nodeName = track.name.split('.')[0];
    if (MANUAL_CONTROL_NODES.has(nodeName)) {
      return false;
    }
    const size = track.getValueSize();
    const values = track.values;
    for (let i = size; i < values.length; i += 1) {
      if (Math.abs(values[i] - values[i % size]) > 1e-4) {
        return true;
      }
    }
    return false;
  });
}

export class Tank {
  readonly group = new THREE.Group();

  /** 当前等级与升级经验 */
  level = 1;
  exp = 0;
  /** 当前生命值（上限随等级成长） */
  hp: number;
  /** 所在队伍：玩家单人一队，5 辆 AI 同属 AI 队 */
  readonly team: TeamId;
  /** 当前持有的金币（吃金币与队友助攻获得） */
  coins = 0;
  /** 地形速度系数：草丛内 0.8，其余 1（由主循环每帧写入） */
  terrainSpeedFactor = 1;
  /** 当前是否藏在草丛中（隐蔽状态） */
  hidden = false;
  /** 被击毁后的复活倒计时（>0 表示已击毁等待复活） */
  respawnTimer = 0;
  /** 连续阵亡次数：被击毁 +1，自己完成一次击杀后清零（决定被击毁时的赏金） */
  deathStreak = 0;
  /** 累计击杀数（击毁敌方坦克 +1，复活不重置） */
  kills = 0;
  /**
   * 自身赏金：挂在自身头上的悬赏金币。
   * 每次击败敌人 +KILL_BOUNTY_GAIN（封顶 KILL_BOUNTY_MAX，由主逻辑结算）；
   * 自己被击毁时由击杀者获得并清零。
   */
  bounty = 0;
  /** 是否已永久淘汰（满级被击毁后不再复活） */
  eliminated = false;
  /** 出生点（复活时使用） */
  spawnX = 0;
  spawnZ = 0;
  spawnYaw = 0;

  private baseSettings: CHARACTER_SETTING;
  private settings: CHARACTER_SETTING;

  /** 当前挂载的模型根节点（FBX / OBJ），切换载具时用于移除旧模型 */
  private modelRoot: THREE.Object3D | null = null;
  private placeholder: PlaceholderRig | null = null;
  private rig: FbxRig | null = null;
  /** OBJ 坦克的炮塔枢轴组（炮塔本体 / 舱盖 / 炮管 / 炮口制退器），随 turretYaw 旋转 */
  private objTurret: THREE.Object3D | null = null;

  private turretYaw = 0;
  private recoil = 0;
  private wheelSpin = 0;

  /** 受击闪白进度（1 → 0）与当前闪白材质列表 */
  private hitFlash = 0;
  private hitFlashApplied = false;
  private flashMaterials: FlashMaterial[] = [];

  constructor(
    baseSettings: CHARACTER_SETTING = VEHICLE_SETTINGS[DEFAULT_PLAYER_VEHICLE],
    team: TeamId = 'player',
  ) {
    this.baseSettings = baseSettings;
    this.team = team;
    this.settings = getLevelSettings(baseSettings, 1);
    this.hp = this.settings.HP;

    this.placeholder = this.buildPlaceholder();
    this.group.add(this.placeholder.root);
    this.collectFlashMaterials(this.placeholder.root);
  }

  /** 收集模型上可做受击闪白的材质（每个坦克持有独立材质副本） */
  private collectFlashMaterials(root: THREE.Object3D): void {
    this.flashMaterials = [];
    const seen = new Set<THREE.Material>();
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) {
        return;
      }
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const material of materials) {
        if (
          seen.has(material) ||
          !(
            material instanceof THREE.MeshStandardMaterial ||
            material instanceof THREE.MeshPhongMaterial
          )
        ) {
          continue;
        }
        seen.add(material);
        this.flashMaterials.push({
          material,
          baseEmissive: material.emissive.clone(),
          baseIntensity: material.emissiveIntensity,
        });
      }
    });
  }

  /** 应用/恢复受击闪白（自发光临时变为白色，随后平滑淡出） */
  private applyHitFlash(): void {
    const flashing = this.hitFlash > 0;
    if (!flashing && !this.hitFlashApplied) {
      return;
    }
    for (const entry of this.flashMaterials) {
      if (flashing) {
        entry.material.emissive.setRGB(1, 1, 1);
        entry.material.emissiveIntensity = 0.3 + this.hitFlash * 2.4;
      } else {
        entry.material.emissive.copy(entry.baseEmissive);
        entry.material.emissiveIntensity = entry.baseIntensity;
      }
    }
    this.hitFlashApplied = flashing;
  }

  /** 增加持有金币 */
  addCoins(amount: number): void {
    this.coins += Math.max(0, Math.floor(amount));
  }

  /** 当前等级的生命上限 */
  get maxHp(): number {
    return this.settings.HP;
  }

  /** 当前等级的速度倍率 */
  get speed(): number {
    return this.settings.Speed;
  }

  /** 当前等级的攻击力（供后续战斗系统使用） */
  get damage(): number {
    return this.settings.Damage;
  }

  /** 当前等级的攻击速度（发/秒） */
  get attackSpeed(): number {
    return this.settings.AttackSpeed;
  }

  /** 两次开火之间的冷却时间（秒）：1 / 攻击速度，最低保底 0.01 秒 */
  get fireInterval(): number {
    return 1 / Math.max(0.01, this.settings.AttackSpeed);
  }

  /** 当前等级的护甲 */
  get armor(): number {
    return this.settings.Armor;
  }

  /** 当前等级升到下一级所需经验（满级为 0） */
  get expToNext(): number {
    return expToNextLevel(this.level);
  }

  get isMaxLevel(): boolean {
    return this.level >= LEVEL_CONFIG.MAX_LEVEL;
  }

  /** 是否存活 */
  get isAlive(): boolean {
    return this.hp > 0;
  }

  /** 是否开启自动攻击（AI 设置项；玩家始终手动攻击） */
  get autoAttack(): boolean {
    return this.settings.AutoAttack;
  }

  /** 每秒自动回血（被动回血 buff，0 表示没有） */
  get regen(): number {
    return this.settings.Regen;
  }

  /** 攻击距离（射程，世界单位）：由载具基础属性决定，不随等级成长 */
  get attackRange(): number {
    return this.settings.Range;
  }

  /** 载具类型标识（classic / candy / none） */
  get vehicleId(): string {
    return this.settings.Id;
  }

  /** 炮塔当前世界朝向（弧度，+Z 为 0，向 +X 为正） */
  get turretYawWorld(): number {
    return this.group.rotation.y + this.turretYaw;
  }

  /** 设置出生点并摆放到该位置 */
  setSpawnPoint(x: number, z: number, yaw: number): void {
    this.spawnX = x;
    this.spawnZ = z;
    this.spawnYaw = yaw;
    this.group.position.set(x, 0, z);
    this.group.rotation.y = yaw;
  }

  /** 受到炮弹攻击：按护甲减伤（最低 1 点）后扣血，返回实际造成的伤害 */
  takeHit(rawDamage: number): number {
    if (this.hp <= 0) {
      return 0;
    }
    const actual = Math.max(1, Math.round(rawDamage - this.armor));
    const before = this.hp;
    this.hp = Math.max(0, before - actual);
    // 受击闪白
    this.hitFlash = 1;
    this.applyHitFlash();
    // 回血会让当前生命值带小数，致命一击时按剩余生命计算伤害，返回前取整避免飘字出现长小数
    return Math.round(before - this.hp);
  }

  /** 复活：回满生命并重置炮塔/隐蔽/后坐/受击闪白状态（保留等级、金币与经验） */
  respawn(): void {
    this.hp = this.maxHp;
    this.turretYaw = 0;
    this.recoil = 0;
    this.hidden = false;
    this.terrainSpeedFactor = 1;
    this.respawnTimer = 0;
    this.eliminated = false;
    this.hitFlash = 0;
    this.applyHitFlash();
  }

  /** 获得经验；返回本次是否发生了升级 */
  gainExp(amount: number): boolean {
    if (this.isMaxLevel || amount <= 0) {
      return false;
    }
    this.exp += amount;

    let leveledUp = false;
    while (!this.isMaxLevel && this.exp >= expToNextLevel(this.level)) {
      this.exp -= expToNextLevel(this.level);
      this.level += 1;

      const previousMaxHp = this.settings.HP;
      this.settings = getLevelSettings(this.baseSettings, this.level);
      // 升级时把新增的生命上限补进当前生命值
      this.hp = Math.min(
        this.settings.HP,
        this.hp + (this.settings.HP - previousMaxHp),
      );
      leveledUp = true;
    }

    if (this.isMaxLevel) {
      this.exp = 0;
    }
    return leveledUp;
  }

  /** 受到伤害（当前版本暂未启用互相攻击，供后续战斗使用） */
  takeDamage(amount: number): void {
    this.hp = Math.max(0, this.hp - Math.max(0, amount));
  }

  /** 回复生命值（不超过生命上限），返回实际回复量 */
  heal(amount: number): number {
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + Math.max(0, amount));
    return this.hp - before;
  }

  /** 异步加载 FBX 模型替换占位模型，失败时保留占位模型 */
  async loadModel(url: string = VEHICLE_MODEL_PATHS[this.settings.Id]): Promise<void> {
    const template = await loadModelTemplate(url);
    const fbx = template.clone(true);

    fbx.scale.setScalar(MODEL_SCALE);

    // 让模型底部贴合地面
    fbx.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(fbx);
    fbx.position.y -= bounds.min.y;

    fbx.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
        // 材质按坦克独立克隆，避免受击闪白等效果影响其他坦克
        if (Array.isArray(object.material)) {
          object.material = object.material.map((material) => material.clone());
        } else if (object.material) {
          object.material = object.material.clone();
        }
      }
    });

    const turretYaw = fbx.getObjectByName('CTRL_Turret_Yaw') ?? null;
    const cannonPitch = fbx.getObjectByName('CTRL_Cannon_Pitch') ?? null;
    const cannonRecoil = fbx.getObjectByName('CTRL_Cannon_Recoil') ?? null;
    const muzzle =
      fbx.getObjectByName('Cannon_Muzzle_Donut') ??
      fbx.getObjectByName('Cannon_Bore_Dark') ??
      null;

    const wheels: THREE.Object3D[] = [];
    for (const side of ['L', 'R']) {
      for (let i = 1; i <= 5; i += 1) {
        const wheel = fbx.getObjectByName(`WHEEL_${side}_0${i}`);
        if (wheel) {
          wheels.push(wheel);
        }
      }
    }

    // 内置动画（行走：履带板循环、车轮滚动、车体轻微起伏）
    let mixer: THREE.AnimationMixer | null = null;
    let walkAction: THREE.AnimationAction | null = null;
    const walkSource = template.animations[0];
    if (walkSource) {
      const tracks = pickAnimatedTracks(walkSource);
      if (tracks.length > 0) {
        const walkClip = new THREE.AnimationClip(walkSource.name, walkSource.duration, tracks);
        mixer = new THREE.AnimationMixer(fbx);
        walkAction = mixer.clipAction(walkClip);
        walkAction.setLoop(THREE.LoopRepeat, Infinity);
        walkAction.timeScale = 0; // 静止时暂停
        walkAction.play();
      }
    }

    this.rig = {
      mixer,
      walkAction,
      turretYaw,
      cannonPitch,
      cannonRecoil,
      muzzle,
      wheels,
      turretBaseZ: turretYaw ? turretYaw.rotation.z : 0,
      pitchBaseX: cannonPitch ? cannonPitch.rotation.x : 0,
      recoilBaseY: cannonRecoil ? cannonRecoil.position.y : 0,
      wheelBaseX: wheels.map((wheel) => wheel.rotation.x),
    };

    // 移除占位模型并释放其资源
    this.removePlaceholder();
    this.group.add(fbx);
    this.modelRoot = fbx;
    this.objTurret = null;
    this.collectFlashMaterials(fbx);
    this.applyHitFlash();

    // 同步加载期间已经累积的炮塔朝向
    if (turretYaw) {
      turretYaw.rotation.z = this.rig.turretBaseZ + this.turretYaw;
    }
  }

  /** 异步加载 OBJ 模型替换占位模型（用于 AI 坦克，无骨骼动画） */
  async loadObjModel(url: string = VEHICLE_MODEL_PATHS.none): Promise<void> {
    const template = await loadObjModelTemplate(url);
    const model = template.clone(true);
    // 模板材质被所有 AI 共享，这里为每辆坦克克隆独立材质（受击闪白互不影响）
    model.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        if (Array.isArray(object.material)) {
          object.material = object.material.map((material) => material.clone());
        } else if (object.material) {
          object.material = object.material.clone();
        }
      }
    });
    // 把 OBJ 中的炮塔部件归到一个枢轴组，让 AI 坦克的炮管能真正随炮塔逻辑方向转动，
    // 避免出现“炮管视觉上仍朝前、炮弹却从车体后方/屁股射出”的错位
    const turretPivot = new THREE.Group();
    turretPivot.name = 'QTank_Turret_Pivot';
    const turretPivotPosition = new THREE.Vector3(0, 1.43, -0.15);
    turretPivot.position.copy(turretPivotPosition);
    let turretPartCount = 0;
    for (const partName of ['turret_body', 'hatch', 'barrel', 'barrel_brake']) {
      const part = model.getObjectByName(partName);
      if (!part) {
        continue;
      }
      // OBJ 顶点使用模型坐标（部件自身位置为 0），移到枢轴原点以绕炮塔中心旋转
      part.position.sub(turretPivotPosition);
      turretPivot.add(part);
      turretPartCount += 1;
    }
    if (turretPartCount > 0) {
      model.add(turretPivot);
      this.objTurret = turretPivot;
    } else {
      this.objTurret = null;
    }
    model.updateMatrixWorld(true);

    // 让模型底部贴地
    const bounds = new THREE.Box3().setFromObject(model);
    model.position.y -= bounds.min.y;

    this.rig = null;
    this.removePlaceholder();
    this.group.add(model);
    this.modelRoot = model;
    this.collectFlashMaterials(model);
    this.applyHitFlash();
  }

  /** 重置为初始（Lv.1）对局状态：保留当前载具与模型，用于返回大厅 / 开始新对局 */
  resetForNewMatch(): void {
    this.level = 1;
    this.exp = 0;
    this.settings = getLevelSettings(this.baseSettings, 1);
    this.hp = this.settings.HP;
    this.coins = 0;
    this.kills = 0;
    this.bounty = 0;
    this.deathStreak = 0;
    this.eliminated = false;
    this.respawnTimer = 0;
    this.hidden = false;
    this.terrainSpeedFactor = 1;
    this.turretYaw = 0;
    this.recoil = 0;
    this.wheelSpin = 0;
    this.hitFlash = 0;
    this.applyHitFlash();
    this.group.visible = true;
    this.group.position.set(this.spawnX, 0, this.spawnZ);
    this.group.rotation.y = this.spawnYaw;
  }

  /** 切换载具（大厅选择后进入对局前调用）：更新基础属性、重置状态并加载对应模型 */
  async setVehicle(baseSettings: CHARACTER_SETTING): Promise<void> {
    this.baseSettings = baseSettings;
    this.resetForNewMatch();
    this.clearModelForSwitch();
    // 先放一个占位模型：模型加载期间/失败时仍可显示与操作
    this.placeholder = this.buildPlaceholder();
    this.group.add(this.placeholder.root);
    this.collectFlashMaterials(this.placeholder.root);
    await this.loadModel();
  }

  /** 切换载具时移除旧模型（几何体与模板共享，不释放；只释放本实例克隆的材质） */
  private clearModelForSwitch(): void {
    if (this.modelRoot) {
      this.group.remove(this.modelRoot);
      this.modelRoot.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];
          for (const material of materials) {
            material.dispose();
          }
        }
      });
      this.modelRoot = null;
    }
    this.removePlaceholder();
    this.rig = null;
    this.objTurret = null;
    this.flashMaterials = [];
    this.hitFlashApplied = false;
  }

  private removePlaceholder(): void {
    if (!this.placeholder) {
      return;
    }
    this.group.remove(this.placeholder.root);
    this.placeholder.root.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
    this.placeholder = null;
  }

  update(dt: number, input: TankInput): void {
    // 受击闪白衰减
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt / HIT_FLASH_DURATION);
      this.applyHitFlash();
    }

    this.group.rotation.y += input.turn * TURN_SPEED * dt;

    if (input.forward !== 0) {
      const yaw = this.group.rotation.y;
      const step =
        input.forward * MOVE_SPEED * this.settings.Speed * this.terrainSpeedFactor * dt;
      const limitX = ARENA_HALF_WIDTH - BOUND_MARGIN;
      const limitZ = ARENA_HALF_DEPTH - BOUND_MARGIN;

      // 限制在长方形竞技场边界内，贴墙时可沿墙滑动
      this.group.position.x = THREE.MathUtils.clamp(
        this.group.position.x + Math.sin(yaw) * step,
        -limitX,
        limitX,
      );
      this.group.position.z = THREE.MathUtils.clamp(
        this.group.position.z + Math.cos(yaw) * step,
        -limitZ,
        limitZ,
      );
      this.wheelSpin += step / WHEEL_RADIUS;
    }

    const aimDx =
      input.aimX !== undefined ? input.aimX - this.group.position.x : 0;
    const aimDz =
      input.aimZ !== undefined ? input.aimZ - this.group.position.z : 0;
    const hasAimTarget =
      input.aimX !== undefined &&
      input.aimZ !== undefined &&
      aimDx * aimDx + aimDz * aimDz > 1e-6;

    if (hasAimTarget) {
      // 战斗瞄准：炮塔平滑转向世界坐标目标（鼠标瞄准 / 手机自动瞄准 / AI 还手）
      const targetWorldYaw = Math.atan2(aimDx, aimDz);
      let targetLocal = targetWorldYaw - this.group.rotation.y;
      targetLocal = Math.atan2(Math.sin(targetLocal), Math.cos(targetLocal));
      let diff = targetLocal - this.turretYaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const maxStep = TURRET_AIM_SPEED * dt;
      this.turretYaw += THREE.MathUtils.clamp(diff, -maxStep, maxStep);
    } else if (input.turretTurn !== 0) {
      // 手动转动炮塔
      this.turretYaw += input.turretTurn * TURRET_SPEED * dt;
    } else if (input.autoRecenterTurret) {
      // 非战斗状态且允许自动回正（手机自动瞄准失去目标 / AI 脱离战斗）：
      // 炮管平滑回正到车体正前方
      const returnStep = TURRET_RETURN_SPEED * dt;
      if (Math.abs(this.turretYaw) <= returnStep) {
        this.turretYaw = 0;
      } else {
        this.turretYaw -= Math.sign(this.turretYaw) * returnStep;
      }
    }
    // 否则（PC 玩家）保持当前炮塔角度，不自动回正
    this.turretYaw = Math.atan2(Math.sin(this.turretYaw), Math.cos(this.turretYaw));

    // 开火后炮管回弹
    this.recoil = Math.max(0, this.recoil - dt * 5);
    const kick = this.recoil * this.recoil;

    if (this.rig) {
      const rig = this.rig;
      if (rig.turretYaw) {
        rig.turretYaw.rotation.z = rig.turretBaseZ + this.turretYaw;
      }
      if (rig.cannonRecoil) {
        rig.cannonRecoil.position.y =
          rig.recoilBaseY + kick * MODEL_RECOIL_DISTANCE;
      }
      if (rig.cannonPitch) {
        // 开火瞬间炮管轻微上抬
        rig.cannonPitch.rotation.x = rig.pitchBaseX - kick * MODEL_PITCH_KICK;
      }
      if (rig.mixer && rig.walkAction) {
        // 行走动画速度与履带线速度、前进/后退方向同步
        const action = rig.walkAction;
        const targetScale =
          input.forward * WALK_TIME_SCALE * this.settings.Speed * this.terrainSpeedFactor;
        const currentScale = action.timeScale;
        if (targetScale !== 0 || currentScale !== 0) {
          const nextScale = THREE.MathUtils.damp(currentScale, targetScale, 10, dt);
          action.timeScale =
            targetScale === 0 && Math.abs(nextScale) < 0.02 ? 0 : nextScale;
          rig.mixer.update(dt);
        }
      } else {
        rig.wheels.forEach((wheel, index) => {
          wheel.rotation.x = rig.wheelBaseX[index] + this.wheelSpin;
        });
      }
    } else if (this.placeholder) {
      const placeholder = this.placeholder;
      placeholder.turret.rotation.y = this.turretYaw;
      placeholder.barrel.position.z = 0.62 - kick * 0.45;
      for (const wheel of placeholder.wheels) {
        wheel.rotation.x = this.wheelSpin;
      }
    } else if (this.objTurret) {
      // OBJ 方块坦克：旋转炮塔枢轴组，让炮管视觉朝向与逻辑炮塔方向一致
      this.objTurret.rotation.y = this.turretYaw;
    }
  }

  fire(): Shot {
    this.recoil = 1;
    this.group.updateWorldMatrix(true, true);

    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3();

    if (this.rig?.muzzle && this.rig.cannonRecoil) {
      this.rig.muzzle.getWorldPosition(origin);
      // 模型局部空间前向为 -Y
      direction
        .set(0, -1, 0)
        .transformDirection(this.rig.cannonRecoil.matrixWorld)
        .normalize();
      origin.addScaledVector(direction, MODEL_MUZZLE_OFFSET * MODEL_SCALE);
    } else if (this.placeholder) {
      this.placeholder.muzzle.getWorldPosition(origin);
      direction
        .set(0, 0, 1)
        .transformDirection(this.placeholder.muzzle.matrixWorld)
        .normalize();
    } else {
      // OBJ/无骨骼模型：按车体朝向 + 炮塔相对转角计算炮口与方向（与视觉炮塔旋转一致）
      const worldYaw = this.group.rotation.y + this.turretYaw;
      direction.set(Math.sin(worldYaw), 0, Math.cos(worldYaw)).normalize();
      origin.set(
        this.group.position.x + direction.x * 2.2,
        1.8,
        this.group.position.z + direction.z * 2.2,
      );
    }

    return { origin, direction };
  }

  /** 用基础几何体拼装占位坦克 */
  private buildPlaceholder(): PlaceholderRig {
    const root = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x5f6f3d,
      roughness: 0.72,
      metalness: 0.35,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x3c4728,
      roughness: 0.8,
      metalness: 0.3,
    });
    const trackMat = new THREE.MeshStandardMaterial({
      color: 0x1b1e21,
      roughness: 0.95,
      metalness: 0.15,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x9aa2a8,
      roughness: 0.45,
      metalness: 0.75,
    });
    const hubMat = new THREE.MeshStandardMaterial({
      color: 0x8a9460,
      roughness: 0.6,
      metalness: 0.4,
    });
    hullMat.name = 'Hull_Olive';
    darkMat.name = 'Dark_Olive';
    trackMat.name = 'Track_Dark';
    metalMat.name = 'Gunmetal';
    hubMat.name = 'Wheel_Hub';

    // 车体
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.85, 3.3), hullMat);
    hull.name = 'hull';
    hull.position.y = 1.0;
    root.add(hull);

    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 0.5), darkMat);
    frontPlate.name = 'front_plate';
    frontPlate.position.set(0, 1.28, 1.35);
    frontPlate.rotation.x = -0.5;
    root.add(frontPlate);

    const engineDeck = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, 1.0), darkMat);
    engineDeck.name = 'engine_deck';
    engineDeck.position.set(0, 1.48, -1.0);
    root.add(engineDeck);

    // 履带与挡泥板
    const trackGeo = new THREE.BoxGeometry(0.55, 0.85, 3.7);
    const fenderGeo = new THREE.BoxGeometry(0.78, 0.1, 3.85);
    const wheels: THREE.Mesh[] = [];
    for (const side of [-1, 1]) {
      const sideName = side < 0 ? 'L' : 'R';

      const track = new THREE.Mesh(trackGeo, trackMat);
      track.name = `track_${sideName}`;
      track.position.set(side * 1.32, 0.6, 0);
      root.add(track);

      const fender = new THREE.Mesh(fenderGeo, darkMat);
      fender.name = `fender_${sideName}`;
      fender.position.set(side * 1.32, 1.06, 0);
      root.add(fender);

      [-1.3, -0.45, 0.4, 1.25].forEach((z, index) => {
        const wheelGeo = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.5, 18);
        wheelGeo.rotateZ(Math.PI / 2);
        const wheel = new THREE.Mesh(wheelGeo, metalMat);
        wheel.name = `wheel_${sideName}_0${index + 1}`;
        wheel.position.set(side * 1.32, 0.48, z);

        const hub = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.62), hubMat);
        hub.name = `wheel_${sideName}_0${index + 1}_hub`;
        wheel.add(hub);

        wheels.push(wheel);
        root.add(wheel);
      });
    }

    // 炮塔
    const turret = new THREE.Group();
    turret.name = 'turret';
    turret.position.set(0, 1.43, -0.15);
    root.add(turret);

    const turretBodyGeo = new THREE.CylinderGeometry(0.82, 1.0, 0.62, 20);
    const turretBody = new THREE.Mesh(turretBodyGeo, hullMat);
    turretBody.name = 'turret_body';
    turretBody.position.y = 0.31;
    turret.add(turretBody);

    const hatchGeo = new THREE.CylinderGeometry(0.32, 0.34, 0.14, 16);
    const hatch = new THREE.Mesh(hatchGeo, darkMat);
    hatch.name = 'hatch';
    hatch.position.set(0.28, 0.69, -0.28);
    turret.add(hatch);

    // 炮管
    const barrel = new THREE.Group();
    barrel.name = 'barrel_pivot';
    barrel.position.set(0, 0.34, 0.62);
    barrel.rotation.x = -0.05;
    turret.add(barrel);

    const barrelGeo = new THREE.CylinderGeometry(0.11, 0.15, 2.6, 14);
    barrelGeo.rotateX(Math.PI / 2);
    const barrelMesh = new THREE.Mesh(barrelGeo, metalMat);
    barrelMesh.name = 'barrel';
    barrelMesh.position.z = 1.3;
    barrel.add(barrelMesh);

    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.45), darkMat);
    brake.name = 'barrel_brake';
    brake.position.z = 2.5;
    barrel.add(brake);

    const muzzle = new THREE.Object3D();
    muzzle.name = 'muzzle';
    muzzle.position.set(0, 0, 2.8);
    barrel.add(muzzle);

    root.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });

    return { root, turret, barrel, muzzle, wheels };
  }
}
