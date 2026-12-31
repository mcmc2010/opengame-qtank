import type { Tank } from './tank';

/** 单辆坦克的对局统计 */
export interface TankMatchStats {
  /** 击杀数（击毁敌方坦克次数） */
  kills: number;
  /** 死亡数（被击毁次数，复活后继续累计） */
  deaths: number;
  /** 造成的伤害（命中敌方坦克时的实际扣血） */
  damageDealt: number;
  /** 承受的伤害 / 抗伤（被敌方炮弹命中时的实际扣血） */
  damageTaken: number;
}

export interface TankStatsEntry {
  tank: Tank;
  stats: TankMatchStats;
}

function createRecord(): TankMatchStats {
  return {
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    damageTaken: 0,
  };
}

/**
 * 对局统计管理：统一记录每辆坦克的击杀、死亡、伤害与抗伤。
 * 与 Tank 自身字段（如 kills、连续阵亡 deathStreak）分离，
 * 死亡数等统计不会被连杀清零、复活等逻辑影响。
 */
export class MatchStats {
  private readonly records = new Map<Tank, TankMatchStats>();

  /** 登记一辆参赛坦克（重复登记不会清空已有数据） */
  register(tank: Tank): void {
    if (!this.records.has(tank)) {
      this.records.set(tank, createRecord());
    }
  }

  /** 获取某辆坦克的统计记录（未登记时自动补建） */
  get(tank: Tank): TankMatchStats {
    let record = this.records.get(tank);
    if (!record) {
      record = createRecord();
      this.records.set(tank, record);
    }
    return record;
  }

  /** 记录一次有效伤害：同时计入攻击者的“伤害”与目标的“抗伤” */
  recordDamage(attacker: Tank, target: Tank, amount: number): void {
    const damage = Math.max(0, Math.round(amount));
    if (damage <= 0) {
      return;
    }
    this.get(attacker).damageDealt += damage;
    this.get(target).damageTaken += damage;
  }

  /** 记录一次死亡（被击毁） */
  recordDeath(victim: Tank): void {
    this.get(victim).deaths += 1;
  }

  /** 记录一次击杀结算：击杀者击杀 +1，被击毁者死亡 +1（不统计自毁） */
  recordKill(killer: Tank, victim: Tank): void {
    if (killer !== victim) {
      this.get(killer).kills += 1;
    }
    this.recordDeath(victim);
  }

  /** 清空全部统计（开始新对局前调用，随后重新 register 参赛坦克） */
  reset(): void {
    this.records.clear();
  }

  /** 按给定顺序返回所有坦克的统计副本，供结算界面展示 */
  getEntries(tanks: Tank[]): TankStatsEntry[] {
    return tanks.map((tank) => ({ tank, stats: { ...this.get(tank) } }));
  }
}
