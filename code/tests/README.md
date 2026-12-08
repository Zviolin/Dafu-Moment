# tests · 测试脚本

## 在跑的（根目录）

| 脚本 | 作用 | 依赖 | 耗时 |
|--|--|--|--|
| `api-integration.test.mjs` | 接口集成断言 | 服务已启动 | ~1 分钟 |
| `e2e-verify.test.mjs` | 端到端 + 三视口回归 | 服务 + Playwright chromium | ~5 分钟 |
| `rounds-10-acceptance.test.mjs` | 十轮全量验收 106 条用例 | 服务 + Playwright + `DEBUG=true` | ~10 分钟 |

```bash
cd code/tests
npm ci
npx playwright install chromium   # 首次
node api-integration.test.mjs
```

> 十轮验收要求后端以 `DEBUG=true` 启动（走查脚本要读验证码明文）。跑完记得改回 `false`。

## 辅助文件（根目录，被上面的脚本 import）

- `_playwright-exe.mjs` — 定位 chromium 可执行文件
- `_fixture-cleanup.mjs` — 清理测试制造的脏数据
- `build-dish-image-map.mjs`、`public-shots.mjs`、`stage-screenshots.mjs`、`stage-routes.json` — 图片资源与截图工具
- `sql/` — 测试用 SQL 片段
- `report/` — 历史验收报告

## `archive/` — 历史走查脚本

50 多个 `walkthrough-rXX-*.mjs` 是各轮迭代时写的一次性验收脚本（r39 ~ r100），已归档留痕。

**这些脚本不再维护，跑之前要注意**：

1. 它们用 `import ... from './_playwright-exe.mjs'` 这类根相对路径，归档后路径断了。真要跑某个，把它临时拷回根目录。
2. 它们对应的是当时版本的接口契约，现在的接口可能已经变了，断言会失败——失败不代表现在的代码有问题。
3. `archive-walkthroughs.ps1` 就是执行归档的那个脚本，留档备查。

**新写测试请放根目录，不要放 archive/。**
