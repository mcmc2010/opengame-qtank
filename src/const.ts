/** 坦克基础属性（1 级时的数值） */
export class CHARACTER_SETTING {
    HP: number;
    Speed: number;
    Damage: number;
    /** 护甲：降低受到的伤害（每次受击减免 = 护甲值，最低造成 1 点伤害） */
    Armor: number;
    /**
     * 是否自动瞄准并开火：只对 AI 生效。
     * 玩家的攻击始终由玩家手动操作（鼠标瞄准 / 手机自动瞄准 + 开火键）。
     * 当前默认 false：关闭 AI 攻击，只有玩家可以攻击。
     */
    AutoAttack: boolean;

    constructor(
        HP: number,
        Speed: number,
        Damage: number,
        Armor = 0,
        AutoAttack = false
    ) {
        this.HP = HP;
        this.Speed = Speed;
        this.Damage = Damage;
        this.Armor = Armor;
        this.AutoAttack = AutoAttack;
    }

    clone(): CHARACTER_SETTING {
        return new CHARACTER_SETTING(
            this.HP,
            this.Speed,
            this.Damage,
            this.Armor,
            this.AutoAttack
        );
    }
}

export const PLAYER_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    1000,
    1.0,
    100,
    20,
    false
);

/** AI 基础属性；AutoAttack 当前为 false（关闭 AI 攻击），改 true 即开启 AI 自动瞄准开火 */
export const AIPLAYER_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    1000,
    1.0,
    100,
    20,
    false
);

/** 队伍：玩家的队伍只有玩家自己，AI 1~5 同属一个 AI 队 */
export type TeamId = 'player' | 'ai';

/** 金币与队伍奖励配置 */
export const COIN_CONFIG = {
    /** 金币面值 */
    FACE_VALUE: 10,
    /** 拾取者本人获得的金币（等于面值） */
    SELF_COINS: 10,
    /** 同队队友每人获得的金币 */
    TEAMMATE_COINS: 1,
} as const;

/** 等级与成长配置 */
export const LEVEL_CONFIG = {
    /** 最高等级 */
    MAX_LEVEL: 10,
    /** 每枚金币：拾取者获得的经验 */
    COIN_EXP: 100,
    /** 每枚金币：同队队友每人获得的经验 */
    TEAMMATE_COIN_EXP: 10,
    /** 1 级升 2 级所需经验；之后每升一级需求递增 */
    BASE_EXP_TO_LEVEL: 200,
    EXP_GROWTH_PER_LEVEL: 100,
    /** 每升一级，基于 1 级属性的成长比例 */
    HP_GROWTH: 0.12,
    SPEED_GROWTH: 0.04,
    DAMAGE_GROWTH: 0.1,
    ARMOR_GROWTH: 0.08,
} as const;

/** 战斗、击毁奖励与复活配置 */
export const COMBAT_CONFIG = {
    /** 被击毁后的复活时间（秒） */
    RESPAWN_TIME: 5,
    /** 击毁敌方坦克：击杀者获得的金币（按目标连续阵亡次数取：第 1~5 次及以后） */
    KILL_COINS: [100, 50, 30, 10, 1],
    KILL_EXP: 200,
    /** 击毁敌方坦克：击杀者同队队友获得的金币 / 经验 */
    KILL_TEAMMATE_COINS: 2,
    KILL_TEAMMATE_EXP: 20,
    /** AI 自动攻击（AutoAttack=true 时生效）的射程与开火间隔 */
    AI_ATTACK_RANGE: 20,
    AI_FIRE_COOLDOWN: 0.9,
    /** 手机自动瞄准最近敌人的最大距离 */
    MOBILE_AIM_RANGE: 28,
} as const;

/**
 * 按目标连续阵亡次数计算击毁赏金金币：
 * 第 1 次阵亡 100、第 2 次 50、第 3 次 30、第 4 次 10、第 5 次及以后 1
 */
export function getKillBountyCoins(deathCount: number): number {
    const list = COMBAT_CONFIG.KILL_COINS;
    const index = Math.min(Math.max(1, Math.floor(deathCount)) - 1, list.length - 1);
    return list[index];
}

/** 当前等级升到下一级所需经验（满级返回 0） */
export function expToNextLevel(level: number): number {
    if (level >= LEVEL_CONFIG.MAX_LEVEL) {
        return 0;
    }
    return (
        LEVEL_CONFIG.BASE_EXP_TO_LEVEL +
        (Math.max(1, level) - 1) * LEVEL_CONFIG.EXP_GROWTH_PER_LEVEL
    );
}

/** 按等级计算属性（等级 1 即基础属性，封顶 MAX_LEVEL） */
export function getLevelSettings(
    base: CHARACTER_SETTING,
    level: number
): CHARACTER_SETTING {
    const lv =
        Math.min(Math.max(1, Math.floor(level)), LEVEL_CONFIG.MAX_LEVEL) - 1;
    const result = new CHARACTER_SETTING(
        Math.round(base.HP * (1 + LEVEL_CONFIG.HP_GROWTH * lv)),
        Number((base.Speed * (1 + LEVEL_CONFIG.SPEED_GROWTH * lv)).toFixed(3)),
        Math.round(base.Damage * (1 + LEVEL_CONFIG.DAMAGE_GROWTH * lv)),
        Math.round(base.Armor * (1 + LEVEL_CONFIG.ARMOR_GROWTH * lv))
    );
    // 保留 AutoAttack 设置（升级/克隆不会丢失）
    result.AutoAttack = base.AutoAttack;
    return result;
}
