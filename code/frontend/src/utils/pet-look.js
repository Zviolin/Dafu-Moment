/**
 * 初始形象（裸装）前端偏好
 * 后端当前不支持「脱下装扮」（POST /me/pet/dress 只接受存在的装扮 id），
 * 因此「初始形象」做成纯前端偏好：记住用户想以基础包子示人，读取宠物状态时把 dress_id 屏蔽掉。
 * 说明：仅影响本机本账号的展示；一旦换上任何装扮，该偏好自动清除。
 */
const KEY = 'dafu_initial_look';

/** 装扮/初始形象变化事件：宠物页换装后，AI 头像与悬浮入口即时刷新 */
export const PET_LOOK_EVENT = 'dafu:pet-look-changed';

/** 广播形象变化（宠物页在穿戴/脱下成功后调用） */
export function notify_pet_look() {
    window.dispatchEvent(new CustomEvent(PET_LOOK_EVENT));
}

/** 用户是否选择了「初始形象」 */
export function is_initial_look() {
    return localStorage.getItem(KEY) === '1';
}

/** 设置/清除「初始形象」偏好 */
export function set_initial_look(on) {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
}

/** 按偏好屏蔽装扮 id：选了初始形象则返回 null，否则原样返回 */
export function mask_dress(dress_id) {
    return is_initial_look() ? null : dress_id;
}
