/**
 * 福宝形象状态机（宠物页与 AI 页共用）
 *
 * 只负责「根据宠物状态计算当前表情/形象」这一件事，不依赖接口与页面：
 * - 饱腹度按距上次投喂时长连续衰减；
 * - 表情只由饱腹度 + 时段决定，与金币/等级无关；
 * - 初始形象/装扮由调用方决定是否屏蔽 dress_id。
 */
import { PET_DRESS_VER } from './asset-version.js';

/** 表情对应的中文状态，供页面展示 */
export const PET_MOOD_LABELS = {
    'e-full': '吃得好饱',
    'e-happy': '好开心',
    'e-sleep': '打瞌睡中',
    base: '平静待机',
    'e-pout': '有点饿了',
    'e-angry': '饿到生气',
    'e-cry': '饿到哭了',
    'e-ghost1': '饿到飘魂',
    'e-ghost2': '饿到飘起来',
};

/**
 * 饱腹度：0h=100 → 12h=60 → 24h=25 → 48h=0；投喂动画期间满值
 * @param {object} pet /me/pet 返回的宠物状态
 * @param {number} now 当前时间戳
 * @param {boolean} feed_bump 投喂动画中
 * @returns {number} 0-100
 */
export function pet_satiety(pet, now = Date.now(), feed_bump = false) {
    if (feed_bump) return 100;
    if (!pet?.last_fed_at) return 60; // 从未投喂：待机值
    const hours = (now - new Date(pet.last_fed_at).getTime()) / 3600000;
    if (hours <= 0) return 100;
    if (hours < 12) return Math.round(100 - (hours / 12) * 40);
    if (hours < 24) return Math.round(60 - ((hours - 12) / 12) * 35);
    if (hours < 48) return Math.round(25 - ((hours - 24) / 24) * 25);
    return 0;
}

/**
 * 当前状态键：舞台表情与装扮角标共用同一套判定
 * @param {object} pet
 * @param {number} now
 * @param {boolean} feed_bump
 * @returns {string}
 */
export function pet_state_key(pet, now = Date.now(), feed_bump = false) {
    const s = pet_satiety(pet, now, feed_bump);
    const hour = new Date(now).getHours();
    if (feed_bump || s >= 90) return 'e-full';
    if (s >= 75) return 'e-happy';
    if ((hour >= 22 || hour < 8) && s >= 55) return 'e-sleep';
    if (s >= 55) return 'base';
    if (s >= 40) return 'e-pout';
    if (s >= 25) return 'e-angry';
    if (s >= 10) return 'e-cry';
    if (s > 0) return 'e-ghost1';
    return 'e-ghost2';
}

/** 基础表情图路径（未穿装扮时使用） */
export function pet_face_src(pet, now = Date.now(), feed_bump = false) {
    const key = pet_state_key(pet, now, feed_bump);
    return key === 'base' ? '/assets/pet/base.png' : `/assets/pet/${key}.png${PET_DRESS_VER}`;
}

/** 装扮时的右上角状态角标 */
export function pet_badge_src(pet, now = Date.now(), feed_bump = false) {
    return `/assets/pet/badge/${pet_state_key(pet, now, feed_bump)}.png${PET_DRESS_VER}`;
}

/** 当前状态的中文标签 */
export function pet_mood_label(pet, now = Date.now(), feed_bump = false) {
    return PET_MOOD_LABELS[pet_state_key(pet, now, feed_bump)] || '';
}

/**
 * 身份形象：穿过装扮显示装扮图，否则显示初始形象（装扮橱窗里的 base.png）。
 * 用于 AI 头像与全局悬浮入口；宠物舞台上的饥饿/困倦表情仍走 pet_face_src。
 * 是否屏蔽装扮由调用方通过 mask_dress 先处理 pet.dress_id。
 */
export function pet_look_src(pet) {
    if (pet?.dress_id) return `/assets/pet-dress/${pet.dress_id}.png${PET_DRESS_VER}`;
    return '/assets/pet/base.png';
}
