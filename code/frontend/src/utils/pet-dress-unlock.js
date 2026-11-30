/**
 * 装扮解锁等级表（纯前端规则层）
 *
 * 为什么放在前端：后端 pet_dress.min_level 目前除皇冠外都是 1，
 * 这里按「稀有度 / 价格」统一编排 8 档解锁节奏，加载宠物状态时覆盖后端返回值，
 * 后端接口与数据表均不改动。若以后要把规则下沉到后端，
 * 只需把 DRESS_UNLOCK_LEVEL 写进 seed 的 DRESSES 第五列即可。
 *
 * 档位设计（宠物最高 Lv.20）：
 *   Lv.1  入门 8 件（60~80 金币的日常款）
 *   Lv.2  进阶 5 件
 *   Lv.3  5 件
 *   Lv.4  5 件
 *   Lv.5  5 件
 *   Lv.6  稀有 3 件（120 金币）
 *   Lv.7  3 件（皇冠 + 饮品类）
 *   Lv.10 4 件（连体衣系列，满级前最后一档）
 */

export const DRESS_UNLOCK_LEVEL = {
    // Lv.1 入门
    d2: 1, d3: 1, d5: 1, d8: 1, d23: 1, d28: 1, d29: 1, d36: 1,
    // Lv.2
    d10: 2, d11: 2, d12: 2, d25: 2, d26: 2,
    // Lv.3
    d1: 3, d4: 3, d27: 3, d34: 3, d35: 3,
    // Lv.4
    d6: 4, d13: 4, d15: 4, d33: 4, d38: 4,
    // Lv.5
    d14: 5, d16: 5, d17: 5, d18: 5, d37: 5,
    // Lv.6 稀有
    d7: 6, d19: 6, d30: 6,
    // Lv.7
    d9: 7, d31: 7, d32: 7,
    // Lv.10 连体衣
    d20: 10, d21: 10, d22: 10, d24: 10,
};

/** 单件装扮的解锁等级（表里没有的按后端 min_level / 1 兜底） */
export function unlock_level_of(id, fallback = 1) {
    const lv = DRESS_UNLOCK_LEVEL[id];
    return Number.isFinite(lv) ? lv : (Number(fallback) || 1);
}

/**
 * 把解锁规则套到后端返回的装扮列表上
 * - min_level 用前端表覆盖（用于文案「Lv.X 解锁」）
 * - locked：未拥有且等级不足才锁定；已购买的不因掉级而失效
 * @param {Array} dresses 后端 dresses
 * @param {number} level 当前宠物等级
 * @returns {Array}
 */
export function apply_unlock_rules(dresses = [], level = 1) {
    return dresses.map((d) => {
        const min_level = unlock_level_of(d.id, d.min_level);
        return { ...d, min_level, locked: !d.owned && level < min_level };
    });
}
