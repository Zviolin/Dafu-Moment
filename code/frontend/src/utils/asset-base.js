/**
 * 资源根与站点根：
 * - Web 部署时同源，留空即可，行为与原来完全一致；
 * - 打包进 App（Capacitor，页面源为 https://localhost）时，由构建变量
 *   VITE_ASSET_BASE / VITE_SITE_ORIGIN 指向线上站点，避免 /img/* 这类
 *   站点绝对路径在 App 内 404。
 */
export const ASSET_BASE = import.meta.env.VITE_ASSET_BASE || '';
export const SITE_ORIGIN = import.meta.env.VITE_SITE_ORIGIN || '';

/**
 * 站点绝对路径 → 补全为线上资源地址（Web 端留空不处理）
 *
 * 与 install_asset_rewrite 不同：用于「不经过 <img src> / setAttribute」的路径，
 * 例如：canvas 绘图（new Image().src 走原型 setter 能改写，但内联样式背景 url()、
 * 由 JS 拼出来的分享链接不走 setter）。
 *
 * @param {string} u - 以 / 开头的站内路径（如 /img/xxx.jpg、/assets/pet/base.png）
 * @returns {string} 补全后的 URL；非站内路径原样返回
 */
export function abs_url(u) {
    if (typeof u !== 'string' || !ASSET_BASE || !u.startsWith('/')) return u;
    if (u.startsWith('//')) return u;
    return ASSET_BASE + u;
}

/** 站内绝对路径补资源根 */
export function asset_url(u) {
    if (typeof u !== 'string' || !ASSET_BASE) return u;
    return u.startsWith('/img/') || u.startsWith('/preset-cover/') ? ASSET_BASE + u : u;
}

/**
 * 站内路径（路由）→ 线上站点完整 URL：App 内 location.origin 是 https://localhost，
 * 复制/分享给同学时必须指向线上站点，不能把 https://localhost/xxx 发给别人。
 * @param {string} path - 站内路径（以 / 开头）
 * @returns {string}
 */
export function site_url(path) {
    const p = String(path || '/');
    const base = SITE_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : '');
    return base + (p.startsWith('/') ? p : `/${p}`);
}

/** 分享链接用的站点根：Web 端取当前源，App 内取构建时注入的线上站点 */
export function site_origin() {
    if (SITE_ORIGIN) return SITE_ORIGIN;
    return typeof window !== 'undefined' ? window.location.origin : '';
}

/**
 * 安装一次全局改写：模板里的 `:src="`/img/${k}`"` 无法逐个改造，
 * 这里统一拦截 <img> 的 src 赋值与 setAttribute，补上资源根。
 */
export function install_asset_rewrite() {
    if (!ASSET_BASE || typeof document === 'undefined') return;

    const proto = HTMLImageElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'src');
    if (desc && desc.set) {
        Object.defineProperty(proto, 'src', {
            configurable: true,
            enumerable: desc.enumerable,
            get: desc.get,
            set(v) {
                desc.set.call(this, asset_url(v));
            },
        });
    }

    const orig_set_attribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
        if (name === 'src' && typeof value === 'string') value = asset_url(value);
        return orig_set_attribute.call(this, name, value);
    };
}
