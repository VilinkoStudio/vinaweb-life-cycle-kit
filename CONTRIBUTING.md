# Contributing

感谢参与 `lifecycle-kit`。

## 开发环境

- Node.js >= 18
- `npm install`

## 常用命令

| 命令 | 说明 |
|---|---|
| `npm run build` | 生成 `dist/*` 与根目录 `auto.js` |
| `npm test` | 运行 `node:test` 测试套件 |
| `npm run dev` | Rollup 监听模式 |

## 修改约束

1. `src/` 是唯一事实来源。`auto.js` 与 `dist/` 都是构建产物，**禁止手工编辑**。
2. 新增模块需以 `// 职责：` 开头，并同步更新 `README.md` §3 目录树。
3. 提交前必须保证 `npm run build && npm test` 全绿，且构建产物无差异。
4. 提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)：
   `feat:`、`fix:`、`docs:`、`chore:`、`refactor:`、`test:`。
5. 新增行为需补充测试；修复缺陷需先添加可复现的失败用例。

## 拉取请求

- 描述问题、根因与修复方式。
- 如涉及公开 API，同步更新 `README.md` / `docs.md` 与 `types/index.d.ts`。
- 如引入破坏性变更，更新 `CHANGELOG.md`。
