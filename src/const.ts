/** 坦克基础属性（1 级时的数值） */
export class CHARACTER_SETTING {
    HP: number;
    Speed: number;
    Damage: number;
    /** 护甲：降低受到的伤害（供后续战斗系统使用） */
    Armor: number;

    constructor(HP: number, Speed: number, Damage: number, Armor = 0) {
        this.HP = HP;
        this.Speed = Speed;
        this.Damage = Damage;
        this.Armor = Armor;
    }

    clone(): CHARACTER_SETTING {
        return new CHARACTER_SETTING(this.HP, this.Speed, this.Damage, this.Armor);
    }
}

export const PLAYER_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    1000,
    1.0,
    100,
    20
);

export const AIPLAYER_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    1000,
    1.0,
    100,
    20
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
    return new CHARACTER_SETTING(
        Math.round(base.HP * (1 + LEVEL_CONFIG.HP_GROWTH * lv)),
        Number((base.Speed * (1 + LEVEL_CONFIG.SPEED_GROWTH * lv)).toFixed(3)),
        Math.round(base.Damage * (1 + LEVEL_CONFIG.DAMAGE_GROWTH * lv)),
        Math.round(base.Armor * (1 + LEVEL_CONFIG.ARMOR_GROWTH * lv))
    );
}
