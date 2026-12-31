/**
 * 数值配置集中定义于本文件；修改规则或数值后，请同步更新 docs/RULES.md 与 README.md。
 */

/** 载具（坦克）类型标识：classic 经典坦克 / candy 糖果坦克 / none 占位与 AI 基础坦克 */
export type VehicleId = 'classic' | 'candy' | 'none';

/** 坦克基础属性（1 级时的数值） */
export class CHARACTER_SETTING {
    /** 载具类型标识（如 classic / candy / none），升级与克隆时保留 */
    Id: VehicleId;
    HP: number;
    Speed: number;
    Damage: number;
    /**
     * 攻击速度（发/秒）：每秒可开火的次数，实际开火冷却 = 1 / AttackSpeed 秒。
     * 例如 1.0 表示正常 1 秒 1 发，2.86 表示约 0.35 秒 1 发。
     * 玩家与 AI 的开火冷却都统一读取该属性；由各载具基础配置决定，不随等级成长
     * （LEVEL_CONFIG.ATTACK_SPEED_GROWTH 当前为 0），后续可能改为与道具挂钩。
     */
    AttackSpeed: number;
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
     * 属于坦克自身特性（由基础属性决定并随等级成长），目前只有玩家坦克拥有，
     * 其它/AI 坦克默认没有。
     */
    Regen: number;
    /**
     * 攻击距离（射程，世界坐标单位，水平距离）：每辆坦克可不同，不随等级成长。
     * 决定该坦克发射的炮弹最大飞行距离（到射程后落地消失），同时决定：
     * - 手机自动瞄准 / “自动”残血锁定的最大距离；
     * - AI 还手时可开火的最大距离。
     */
    Range: number;

    constructor(
        Id: VehicleId,
        HP: number,
        Speed: number,
        Damage: number,
        AttackSpeed = 2.86,
        Armor = 0,
        AutoAttack = true,
        Regen = 0,
        Range = 28
    ) {
        this.Id = Id;
        this.HP = HP;
        this.Speed = Speed;
        this.Damage = Damage;
        this.AttackSpeed = AttackSpeed;
        this.Armor = Armor;
        this.AutoAttack = AutoAttack;
        this.Regen = Regen;
        this.Range = Range;
    }

    clone(): CHARACTER_SETTING {
        return new CHARACTER_SETTING(
            this.Id,
            this.HP,
            this.Speed,
            this.Damage,
            this.AttackSpeed,
            this.Armor,
            this.AutoAttack,
            this.Regen,
            this.Range
        );
    }
}

// 1: 经典坦克（均衡标准型：射程 24；更远的射程留给后续狙击型坦克）
export const VEHICLE_CLASSIC_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    "classic",
    1000,
    1.0,
    100,
    // 攻击速度（发/秒）：1.0 = 1 秒 1 发，2.0 = 0.5 秒 1 发
    1.8,
    20,
    false,
    // 回血
    10,
    // 攻击距离，
    24
);

// 2: 糖果坦克（高速高攻型，玩家默认：射程 28）
export const VEHICLE_CANDY_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    "candy",
    900,
    1.5,
    110,
    // 攻击速度（发/秒）：1.0 = 1 秒 1 发，2.5 = 0.4 秒 1 发
    2.5,
    15,
    false,
    // 回血
    10,
    // 攻击距离
    28
);


/**
 * AI 基础属性；AutoAttack 默认开启（最低级智力 AI：只有被玩家击中后才还手，
 * 不会主动追击或开火）；没有回血 buff（Regen = 0）。
 */
// 0: 占位 AI（主要用于AI：射程 24，与旧版 AI_ATTACK_RANGE 一致）
export const VEHICLE_BASE_SETTINGS: CHARACTER_SETTING = new CHARACTER_SETTING(
    "none",
    1000,
    1.0,
    100,
    // 攻击速度（发/秒）：1.0 = 1 秒 1 发
    1.0,
    20,
    true,
    // 回血
    0,
    // 攻击距离
    24
);

/** 所有载具配置表（按 VehicleId 索引，后续载具选择界面可直接读取） */
export const VEHICLE_SETTINGS: Record<VehicleId, CHARACTER_SETTING> = {
    classic: VEHICLE_CLASSIC_SETTINGS,
    candy: VEHICLE_CANDY_SETTINGS,
    none: VEHICLE_BASE_SETTINGS,
};

/** 玩家当前默认使用的载具：糖果坦克（candy） */
export const DEFAULT_PLAYER_VEHICLE: VehicleId = 'candy';

/** 玩家默认坦克属性（= 默认载具 candy 的属性） */
export const PLAYER_SETTINGS: CHARACTER_SETTING =
    VEHICLE_SETTINGS[DEFAULT_PLAYER_VEHICLE];

/** AI 坦克使用的基础属性（= VEHICLE_BASE_SETTINGS） */
export const AIPLAYER_SETTINGS: CHARACTER_SETTING = VEHICLE_BASE_SETTINGS;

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
    /** 移动速度不随等级成长（0）；后续可能改为与道具挂钩 */
    SPEED_GROWTH: 0,
    DAMAGE_GROWTH: 0.1,
    /** 攻击速度不随等级成长（0）；后续可能改为与道具挂钩 */
    ATTACK_SPEED_GROWTH: 0,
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
    /** AI 开火时炮塔（炮管）方向与目标方向允许的最大角度误差（弧度，约 7°） */
    AI_FIRE_AIM_TOLERANCE: 0.12,
    /** 最低级智力 AI：被敌方炮弹击中后的还手持续时间（秒），期间瞄准并还击攻击者 */
    AI_RETALIATE_TIME: 6,
    /**
     * 炮弹：水平飞行速度与重力；最大射程取发射者坦克自身的 Range（见各载具配置）。
     * 手机自动瞄准最大距离、AI 还手最大开火距离也都取各自坦克的 Range。
     */
    SHELL_SPEED: 42,
    SHELL_GRAVITY: 22,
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
    // Id / AutoAttack / Regen / Range 都保留：升级/克隆不会丢失（Range 不随等级变化）
    return new CHARACTER_SETTING(
        base.Id,
        Math.round(base.HP * (1 + LEVEL_CONFIG.HP_GROWTH * lv)),
        Number((base.Speed * (1 + LEVEL_CONFIG.SPEED_GROWTH * lv)).toFixed(3)),
        Math.round(base.Damage * (1 + LEVEL_CONFIG.DAMAGE_GROWTH * lv)),
        Number(
            (base.AttackSpeed * (1 + LEVEL_CONFIG.ATTACK_SPEED_GROWTH * lv)).toFixed(3)
        ),
        Math.round(base.Armor * (1 + LEVEL_CONFIG.ARMOR_GROWTH * lv)),
        base.AutoAttack,
        regen,
        base.Range
    );
}
