import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { existsSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';

// 本地 mock 插件（frontend/mock/index.js）是开发期可选项：
//   - 有 mock/index.js + 设了 USE_MOCK=1  → 启用，无后端也能看界面
//   - 没有文件或没设开关                → 跳过，正常连真实后端
// 交付包不含 mock/（生产不需要），因此不能用静态 import 硬引用，
// 否则 vite build 会因找不到模块而整个失败。
const MOCK_FILE = new URL('./mock/index.js', import.meta.url);
const USE_MOCK = process.env.USE_MOCK === '1' && existsSync(MOCK_FILE);
// 用变量承载路径：esbuild 只对字面量 import() 做静态解析，
// 写字面量会在 mock/ 不存在时直接构建失败（交付包不含 mock/）。
const MOCK_SPECIFIER = './mock/index.js';
const dafuMockPlugin = USE_MOCK
    ? (await import(MOCK_SPECIFIER)).default
    : null;

// 开发代理：/api 与 /img → 本地后端 3000（生产由 Nginx 反代）
export default defineConfig({
    plugins: [vue(), ...(dafuMockPlugin ? [dafuMockPlugin()] : [])],
    resolve: {
        alias: [
            // 只精确匹配 `element-plus` 根包（不匹配 element-plus/es/... 子路径）：
            // 把根包指到只导出 ElMessage / ElMessageBox / ElLoading 的 shim，
            // 否则 47 个文件里的 `from 'element-plus'` 会把整包 1 MB 拉进产物。
            {
                find: /^element-plus$/,
                replacement: fileURLToPath(new NodeURL('./src/plugins/ep-shim.js', import.meta.url)),
            },
        ],
    },
    server: {
        port: 5175,
        proxy: {
            '/api': { target: 'http://localhost:3000', changeOrigin: true },
            '/img': { target: 'http://localhost:3000', changeOrigin: true },
        },
    },
    build: {
        rollupOptions: {
            output: {
                manualChunks: {
                    echarts: ['echarts'],
                },
            },
        },
    },
});
