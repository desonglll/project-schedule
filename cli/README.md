# 多语言 CLI 实现目录（`cli/`）

本仓库通过 [`spec/`](../spec/) 定义单一真相源契约，允许不同语言提供完全兼容的 `sch` CLI 实现，共用同一份 `~/.project-schedule/schedule.json` 数据文件与 React Web / REST API 生态。

## 现有与规划中的实现

| 实现                 | 目录                      | 体积量级                                      | 特点                                                                   |
| -------------------- | ------------------------- | --------------------------------------------- | ---------------------------------------------------------------------- |
| **TypeScript / Bun** | [`src/cli/`](../src/cli/) | ~60 MB（独立二进制） / ~440 KB（Node 单文件） | 与 Web / REST API 直接共享 TS 领域代码，内置 `serve` 与 `openapi`      |
| **Jai（原生）**      | [`cli/jai/`](./jai/)      | **~400 KB**（原生单文件）                     | 零运行时依赖、毫秒级启动、内存极低，适合高频终端与 AI Agent 调用       |
| **Rust（预留）**     | `cli/rust/`（未来扩展）   | ~2–4 MB（原生单文件）                         | 按同样契约实现，跑通 `spec/conformance.mjs` 即可无痛接入 CI 与 Release |

## 接入新语言 CLI 的标准步骤（如未来的 `cli/rust/`）

1. 在 `cli/<lang>/` 下独立维护构建配置与源码，严格遵守 [`spec/schedule-data.schema.json`](../spec/schedule-data.schema.json) 与 [`spec/cli-contract.md`](../spec/cli-contract.md)。
2. 统一构建产物命名：`dist-cli/sch-<lang>`（如 `dist-cli/sch-jai`、`dist-cli/sch-rust`）。
3. 运行跨实现一致性验收套件验证 100% 达标：

```bash
node spec/conformance.mjs ./dist-cli/sch-jai
```
