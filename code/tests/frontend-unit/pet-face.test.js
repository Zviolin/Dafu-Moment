/**
 * 前端纯工具单元测试 · 宠物状态机 / 装扮解锁（UT-FE-PET）
 * pet-face.js：饱腹度衰减 → 表情状态机；pet-dress-unlock.js：等级解锁规则
 */
import { describe, it, expect } from 'vitest';
import {
    PET_MOOD_LABELS, pet_satiety, pet_state_key, pet_face_src, pet_badge_src, pet_mood_label, pet_look_src,
} from '../../frontend/src/utils/pet-face.js';
import { DRESS_UNLOCK_LEVEL, unlock_level_of, apply_unlock_rules } from '../../frontend/src/utils/pet-dress-unlock.js';

const HOUR = 3600 * 1000;
/** 构造一个「当前时间」并让本地小时固定为中午 12 点（避免夜间 e-sleep 干扰） */
function noon(ts) {
    const d = new Date(ts);
    d.setHours(12, 0, 0, 0);
    return d.getTime();
}

describe('pet_satiety 饱腹度', () => {
    const now = noon(Date.UTC(2026, 11, 18, 4, 0, 0));
    it('投喂动画期间恒为 100', () => {
        expect(pet_satiety({ last_fed_at: new Date(now - 40 * HOUR).toISOString() }, now, true)).toBe(100);
    });
    it('从未投喂 → 待机值 60', () => {
        expect(pet_satiety({}, now)).toBe(60);
        expect(pet_satiety(null, now)).toBe(60);
    });
    it('未来时间（时钟偏差）→ 100', () => {
        expect(pet_satiety({ last_fed_at: new Date(now + HOUR).toISOString() }, now)).toBe(100);
    });
    it('0h=100 → 6h=80 → 12h=60 → 24h=25 → 48h=0', () => {
        const at = (h) => pet_satiety({ last_fed_at: new Date(now - h * HOUR).toISOString() }, now);
        expect(at(0)).toBe(100);
        expect(at(6)).toBe(80);
        expect(at(12)).toBe(60);
        expect(at(24)).toBe(25);
        expect(at(48)).toBe(0);
        expect(at(100)).toBe(0);
    });
    it('分段线性：12~24h 与 24~48h 单调不增', () => {
        const at = (h) => pet_satiety({ last_fed_at: new Date(now - h * HOUR).toISOString() }, now);
        let prev = 101;
        for (const h of [0, 3, 6, 9, 12, 15, 18, 21, 24, 30, 36, 42, 48]) {
            const v = at(h);
            expect(v).toBeLessThanOrEqual(prev);
            prev = v;
        }
        expect(at(18)).toBe(43);
        expect(at(36)).toBe(13);
    });
});

describe('pet_state_key 表情状态机', () => {
    const now = noon(Date.UTC(2026, 11, 18, 4, 0, 0));
    const petAt = (h) => ({ last_fed_at: new Date(now - h * HOUR).toISOString() });
    it('白天按饱腹度分档：满/开心/平静/撇嘴/生气/哭/飘魂/飘起', () => {
        expect(pet_state_key(petAt(0), now)).toBe('e-full');
        expect(pet_state_key(petAt(6), now)).toBe('e-happy');
        expect(pet_state_key(petAt(12), now)).toBe('base');
        expect(pet_state_key(petAt(18), now)).toBe('e-pout');
        expect(pet_state_key(petAt(24), now)).toBe('e-angry');
        expect(pet_state_key(petAt(36), now)).toBe('e-cry');
        expect(pet_state_key({ last_fed_at: new Date(now - 47.5 * HOUR).toISOString() }, now)).toBe('e-ghost1');
        expect(pet_state_key(petAt(48), now)).toBe('e-ghost2');
    });
    it('夜间（22 点后）且饱腹度 55~75 → e-sleep；饱腹度 ≥90 仍 e-full；<55 不犯困', () => {
        const night = new Date(now);
        night.setHours(23, 0, 0, 0);
        const nt = night.getTime();
        const fed = (h) => ({ last_fed_at: new Date(nt - h * HOUR).toISOString() });
        expect(pet_state_key(fed(0), nt)).toBe('e-full');
        expect(pet_state_key(fed(4), nt)).toBe('e-happy');
        expect(pet_state_key(fed(12), nt)).toBe('e-sleep');
        expect(pet_state_key(fed(18), nt)).toBe('e-pout');
    });
    it('投喂动画期间直接 e-full', () => {
        expect(pet_state_key(petAt(30), now, true)).toBe('e-full');
    });
    it('每个状态都有中文标签', () => {
        for (const k of ['e-full', 'e-happy', 'e-sleep', 'base', 'e-pout', 'e-angry', 'e-cry', 'e-ghost1', 'e-ghost2']) {
            expect(PET_MOOD_LABELS[k]).toBeTruthy();
        }
        expect(pet_mood_label(petAt(0), now)).toBe('吃得好饱');
        expect(pet_mood_label(petAt(12), now)).toBe('平静待机');
    });
});

describe('pet_face_src / pet_badge_src / pet_look_src', () => {
    const now = noon(Date.UTC(2026, 11, 18, 4, 0, 0));
    it('base 状态用初始形象 /assets/pet/base.png，无版本串', () => {
        expect(pet_face_src({ last_fed_at: new Date(now - 12 * HOUR).toISOString() }, now)).toBe('/assets/pet/base.png');
    });
    it('其他表情图带缓存版本串', () => {
        const src = pet_face_src({ last_fed_at: new Date(now).toISOString() }, now);
        expect(src.startsWith('/assets/pet/e-full.png?v=')).toBe(true);
    });
    it('角标图路径按状态生成', () => {
        const src = pet_badge_src({ last_fed_at: new Date(now).toISOString() }, now);
        expect(src).toMatch(/^\/assets\/pet\/badge\/e-full\.png\?v=/);
    });
    it('身份形象：有装扮显示装扮图，否则初始形象', () => {
        expect(pet_look_src({ dress_id: 'd2' })).toMatch(/^\/assets\/pet-dress\/d2\.png\?v=/);
        expect(pet_look_src({ dress_id: null })).toBe('/assets/pet/base.png');
        expect(pet_look_src({})).toBe('/assets/pet/base.png');
    });
});

describe('装扮解锁规则', () => {
    it('等级表覆盖 d1~d38 共 38 件', () => {
        expect(Object.keys(DRESS_UNLOCK_LEVEL).length).toBe(38);
    });
    it('unlock_level_of：表中优先，否则回落后端 min_level / 1', () => {
        expect(unlock_level_of('d9')).toBe(7);
        expect(unlock_level_of('d20')).toBe(10);
        expect(unlock_level_of('d2')).toBe(1);
        expect(unlock_level_of('unknown', 5)).toBe(5);
        expect(unlock_level_of('unknown')).toBe(1);
        expect(unlock_level_of('unknown', 0)).toBe(1);
    });
    it('apply_unlock_rules：未拥有且等级不足才锁定；已拥有的不因掉级失效', () => {
        const dresses = [
            { id: 'd2', owned: false, min_level: 1 },
            { id: 'd9', owned: false, min_level: 1 },
            { id: 'd20', owned: true, min_level: 1 },
            { id: 'd20', owned: false, min_level: 1 },
            { id: 'dx', owned: false, min_level: 3 },
        ];
        const out = apply_unlock_rules(dresses, 2);
        expect(out[0]).toMatchObject({ id: 'd2', min_level: 1, locked: false });
        expect(out[1]).toMatchObject({ id: 'd9', min_level: 7, locked: true });
        expect(out[2]).toMatchObject({ id: 'd20', min_level: 10, locked: false });
        expect(out[3]).toMatchObject({ id: 'd20', min_level: 10, locked: true });
        expect(out[4]).toMatchObject({ id: 'dx', min_level: 3, locked: true });
    });
    it('默认参数不报错', () => {
        expect(apply_unlock_rules()).toEqual([]);
    });
});
