/**
 * 数值配置集中定义于本文件；修改规则或数值后，请同步更新 docs/RULES.md 与 README.md。
 */

/** 坦克基础属性（1 级时的数值） */
export class CHARACTER_SETTING {
    HP: number;
    Speed: number;
    Damage: number;
    /** 护甲：降低受到的伤害（每次受击减免 = 护甲值，最低造成 1 点伤害） */
    Armor: number;
    /**
     * 是否开启自动攻击：只对 AI 生效。
     * 玩家的攻击始终由玩家手动操作（鼠标瞄准 / 手机自动瞄准 + 开火键）。
     * AI 默认开启；当前对应最低级智力：不主动开火，只有被敌方炮弹击中后才还手。
     */
    AutoAttack: boolean;
    /**
     * 每秒自动回血（被动回血 buff）：0 表示没有该 buff。
     * 属于坦克自身特性（由基础属性决定并随等级成长），目前只有玩家初始坦克拥有，
     * 其它/AI 坦克默认没有。
     */
    Regen: number;

    constructor(
        HP: number,
        Speed: number,
        Damage: number,
        Armor = 0,
        AutoAttack = true,
        Regen = 0
    ) {
        this.HP = HP;
        this.Speed = Speed;
        this.Damage = Damage;
        this.Armor = Armor;
        this.AutoAttack = AutoAttack;
        this.Regen = Regen;
    }

    clone(): CHARACTER_SETTING {
        return new CHARACTER_SETTING(
            this.HP,
            this.Speed,
            this.Damage,
            this.Armor,
            this.AutoAttack,
            this.Regen
        );
    }
}

/**
 * 玩家初始坦克属性：没有自动攻击，但拥有初级坦克小福利——每秒自动回血 10 点
 * （随等级成长），方便玩家上手。
 */
export const PLAYER_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    1000,
    1.0,
    100,
    20,
    false,
    10
);

/**
 * AI 基础属性；AutoAttack 默认开启（最低级智力 AI：只有被玩家击中后才还手，
 * 不会主动追击或开火）；没有回血 buff（Regen = 0）。
 */
export const AIPLAYER_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    1000,
    1.0,
    100,
    20,
    true,
    0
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
    /** 拥有回血 buff 的坦克：每升一级，每秒回血量的成长比例 */
    REGEN_GROWTH: 0.1,
} as const;

/** 战斗、击毁奖励与复活配置 */
export const COMBAT_CONFIG = {
    /** 被击毁后的复活时间（秒） */
    RESPAWN_TIME: 5,
    /** 失败时：玩家阵亡先弹出红色“玩家阵亡 · 本局失败”提示，延迟多少秒后再弹出结算界面 */
    DEFEAT_SETTLEMENT_DELAY: 1,
    /** 击毁敌方坦克：击杀者获得的金币（按目标连续阵亡次数取：第 1~5 次及以后） */
    KILL_COINS: [100, 50, 30, 10, 1],
    KILL_EXP: 200,
    /** 击毁敌方坦克：击杀者同队队友获得的金币 / 经验 */
    KILL_TEAMMATE_COINS: 2,
    KILL_TEAMMATE_EXP: 20,
    /**
     * 击败敌人的击杀者自身奖励：
     * - 立即回复生命（不超过生命上限）
     * - 自身赏金增加（自身赏金是被击毁时击杀者可额外获得的悬赏金币，有上限）
     */
    KILL_HEAL: 500,
    KILL_BOUNTY_GAIN: 50,
    KILL_BOUNTY_MAX: 250,
    /** AI 自动攻击（AutoAttack=true 时生效）的射程与开火间隔 */
    AI_ATTACK_RANGE: 24,
    AI_FIRE_COOLDOWN: 0.9,
    /** AI 开火时炮塔（炮管）方向与目标方向允许的最大角度误差（弧度，约 7°） */
    AI_FIRE_AIM_TOLERANCE: 0.12,
    /** 最低级智力 AI：被敌方炮弹击中后的还手持续时间（秒），期间瞄准并还击攻击者 */
    AI_RETALIATE_TIME: 6,
    /** 炮弹：水平飞行速度、最大射程（水平距离，到达后落地消失）、重力 */
    SHELL_SPEED: 42,
    SHELL_RANGE: 28,
    SHELL_GRAVITY: 22,
    /** 手机自动瞄准敌人的最大距离（与炮弹射程一致） */
    MOBILE_AIM_RANGE: 28,
    /**
     * 自动瞄准“自动”模式：当前锁定目标血量低于其生命上限的该比例（10%）时视为残血，
     * 不切换目标直到击毁或离开射程；否则攻击距离最近的敌人。
     */
    AUTO_AIM_EXECUTE_HP_RATIO: 0.1,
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
    const regen = Number(
        (base.Regen * (1 + LEVEL_CONFIG.REGEN_GROWTH * lv)).toFixed(1)
    );
    // AutoAttack 与 Regen（回血 buff）都保留：升级/克隆不会丢失
    return new CHARACTER_SETTING(
        Math.round(base.HP * (1 + LEVEL_CONFIG.HP_GROWTH * lv)),
        Number((base.Speed * (1 + LEVEL_CONFIG.SPEED_GROWTH * lv)).toFixed(3)),
        Math.round(base.Damage * (1 + LEVEL_CONFIG.DAMAGE_GROWTH * lv)),
        Math.round(base.Armor * (1 + LEVEL_CONFIG.ARMOR_GROWTH * lv)),
        base.AutoAttack,
        regen
    );
}
