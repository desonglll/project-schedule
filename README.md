# Project Schedule

> 克制、精准、面向人类与 AI Agent 的项目排期清单（Web UI + REST API + OpenAPI 3.1 + 独立 CLI）

[![CI](https://github.com/desonglll/project-schedule/actions/workflows/ci.yml/badge.svg)](https://github.com/desonglll/project-schedule/actions/workflows/ci.yml)
[![Release](https://github.com/desonglll/project-schedule/actions/workflows/release.yml/badge.svg)](https://github.com/desonglll/project-schedule/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-18181b.svg)](./LICENSE)

**Project Schedule** 是一个围绕「精确截止时间排序」与「随时插队优先」设计的现代项目排期 To Do List。前端、本地 REST API 与命令行工具共享同一套纯 TypeScript 领域规则与数据存储，既可以作为独立 Web 应用打开即用，也可以直接接入 AI Agent / 自动化工作流。

---

## 核心特性

- **精确到分钟的截止排期**：使用带时区偏移的 RFC 3339 时间戳排序；自定义双列日期时间选择器会根据当前系统时刻动态推荐接下来的刻钟 / 半点 / 整点（如 `下午 14:00`、`下午 14:30`），同时提供 `+1 小时` / `+2 小时` / `下班前` / `明早` 等一键预设。
- **插队优先队列（Priority Queue）**：一体化排期卡片，支持创建时直接插队、一键置顶、拖拽调整顺位（带实时落点意图提示）、交互式 `#1 ▾ | ×` 顺位菜单与一键恢复截止日期自动排序。
- **三态流转与撤销保护**：单一真相源状态模型 `todo`（待开始）/ `in_progress`（进行中）/ `done`（已完成）；Checkbox 勾选完成自动退出插队并记忆原状态；删除与批量清理均支持撤销（`⌘Z` / `Ctrl+Z`）。
- **本地记忆 + 跨端实时同步**：浏览器端默认 `localStorage` 持久化（Zod 校验 + JSON 备份导入导出）；当本地服务启动时自动与 `~/.project-schedule/schedule.json` 双向同步，CLI 或 AI 修改的任务切回页面即刻可见。
- **多套极简皮肤与昼夜模式**：内置 **Notion / Apple / GitHub / Google** 四套设计风格，全部支持浅色、深色与跟随系统（无刷新闪烁），并在移动端自动切换为原生感底部抽屉与全宽安全区适配。
- **AI 友好的三套对外接口**：完整 REST API、机器可读 OpenAPI 3.1.0 规范（`/openapi.json` 与仓库内置 [`openapi.json`](./openapi.json)），以及支持 `--json` 输出的独立二进制 CLI `sch`。

---

## 安装方式

### 方式一：一键脚本安装 CLI（macOS / Linux，推荐）

直接从 GitHub Releases 下载对应平台的原生单文件二进制并校验 SHA256，无需安装 Node.js 或 Bun（若当前平台已发布 ~480 KB 的原生 Jai 产物会自动优先下载，否则回退至全功能 Bun 版）：

```bash
curl -fsSL https://raw.githubusercontent.com/desonglll/project-schedule/main/scripts/install.sh | bash
# 如需显式指定版本风味：
# 仅下载 Jai 极简原生版：... | bash -s -- --jai
# 下载含 serve/openapi 的 Bun 全功能版：... | bash -s -- --bun
```

自定义安装目录或版本：

```bash
PROJECT_SCHEDULE_INSTALL_DIR=/usr/local/bin \
PROJECT_SCHEDULE_VERSION=v1.0.0 \
  curl -fsSL https://raw.githubusercontent.com/desonglll/project-schedule/main/scripts/install.sh | bash
```

Windows 用户可直接在 [GitHub Releases](https://github.com/desonglll/project-schedule/releases/latest) 下载 `sch-windows-x64.exe`。

### 方式二：通过 npm / Bun 全局安装（发布到 npm 后可用）

```bash
npm install -g project-schedule
# 安装后直接运行 sch
sch list --json
```

### 方式三：从源码构建

要求：Node.js >= 22（推荐 24）与 Bun >= 1.2。

```bash
git clone https://github.com/desonglll/project-schedule.git
cd project-schedule
bun install

# 打包 TypeScript / Bun 独立 CLI（dist-cli/sch 与 dist-cli/sch.mjs）
bun run build:cli

# 或编译超轻量 Jai 原生 CLI（仅 ~480 KB，需本地安装 Jai 编译器）
bun run build:cli:jai

# 软链到系统 PATH（二选一）
ln -sf "$(pwd)/dist-cli/sch-jai" /usr/local/bin/sch
```

---

## 运行方式

### 1. 本地开发模式（Web + API 联调）

```bash
# 终端 1：启动 REST API + OpenAPI 服务（默认 http://127.0.0.1:3456）
bun run server

# 终端 2：启动 React Web 开发服务（默认 http://localhost:5173，已自动代理 /api 与 /openapi.json）
bun run dev
```

> 仅运行 `bun run dev` 也可以完整使用 Web 端（自动降级为浏览器 `localStorage` 本地记忆模式）。

### 2. 单服务一体化运行（生产模式）

先构建前端静态资源，再启动服务即可通过单一端口同时访问 Web 界面、REST API 与 OpenAPI 文档：

```bash
bun run build
sch serve --port 3456
# Web UI:      http://127.0.0.1:3456/
# API Docs:    http://127.0.0.1:3456/docs
# OpenAPI 3.1: http://127.0.0.1:3456/openapi.json
```

### 3. CLI 命令行与 AI Agent 调用

所有命令均支持 `--json` 输出结构化结果、唯一 ID 短前缀匹配，以及相对时间简写（`+30m`、`+2h`、`+3d`、`+1w`）：

```bash
# 查看版本、检查更新与自动升级
sch --version
sch update --check
sch update

# 查看帮助
sch --help

# 查看当前未完成排期（AI 推荐加 --json）
sch list --filter active --json

# 创建 2 小时后截止的任务并直接置顶插队
sch add "完成支付回调联调" --deadline +2h --jump --json

# 变更状态（todo | in_progress | done）
sch status starter-2 in_progress --json
sch done starter-2 --json

# 插队、调整顺位、取消插队恢复自动排期
sch jump starter-3 --json
sch move starter-3 down --json
sch release starter-3 --json

# 查看排期统计摘要
sch stats --json

# 导出 OpenAPI 3.1.0 规范（可直接喂给 LLM Function Calling / MCP 封装）
sch openapi --out openapi.json

# 指定连接远程或本地 HTTP API
sch list --api http://127.0.0.1:3456 --json
```

---

## REST API 一览

完整机器可读定义见 [`openapi.json`](./openapi.json) 或服务运行后的 `GET /openapi.json`。

| Method   | Path                            | 说明                                                          |
| -------- | ------------------------------- | ------------------------------------------------------------- |
| `GET`    | `/health`                       | 服务健康检查                                                  |
| `GET`    | `/openapi.json`                 | OpenAPI 3.1.0 规范 JSON                                       |
| `GET`    | `/docs`                         | 内置接口说明页                                                |
| `GET`    | `/api/v1/stats`                 | 获取排期统计摘要（进行中 / 插队 / 逾期 / 今日到期）           |
| `GET`    | `/api/v1/tasks`                 | 列出排序后的任务（支持 `filter` / `status` / `queued` / `q`） |
| `POST`   | `/api/v1/tasks`                 | 创建任务（`deadline` 支持 ISO 时间或 `+2h` / `+30m` / `+3d`） |
| `GET`    | `/api/v1/tasks/:id`             | 获取单条任务详情（支持唯一 ID 前缀）                          |
| `PATCH`  | `/api/v1/tasks/:id`             | 局部更新 `title` / `deadline` / `status`                      |
| `DELETE` | `/api/v1/tasks/:id`             | 删除任务                                                      |
| `POST`   | `/api/v1/tasks/:id/status`      | 变更状态（`{ "status": "todo" \| "in_progress" \| "done" }`） |
| `POST`   | `/api/v1/tasks/:id/toggle`      | 切换完成 Checkbox                                             |
| `POST`   | `/api/v1/tasks/:id/jump`        | 插队到优先队列（`{ "position": 0 }`，默认首位）               |
| `POST`   | `/api/v1/tasks/:id/release`     | 取消插队，恢复按截止时间自动排期                              |
| `POST`   | `/api/v1/tasks/:id/move`        | 插队队列内调整顺位（`{ "delta": -1 \| 1 }`）                  |
| `POST`   | `/api/v1/tasks/clear-completed` | 清空所有已完成任务                                            |

---

## 环境变量

| 变量名               | 默认值                              | 说明                                      |
| -------------------- | ----------------------------------- | ----------------------------------------- |
| `PORT`               | `3456`                              | 本地 API 服务监听端口                     |
| `HOST`               | `127.0.0.1`                         | 本地 API 服务绑定地址                     |
| `SCHEDULE_DATA_FILE` | `~/.project-schedule/schedule.json` | 排期数据 JSON 文件路径（CLI 与 API 共享） |
| `SCHEDULE_API_URL`   | `http://127.0.0.1:3456`             | CLI 远程模式与 Vite 开发代理目标地址      |

---

## 项目架构与技术栈

- **技术栈**：React 19 + TypeScript 5.9（strict）+ Vite 7 + Tailwind CSS v4 + Zustand 5 + Zod 4 + `@dnd-kit` + Biome 2 + Vitest 4 + Bun 1.3。
- **单向分层目录**：

```text
spec/                # 跨语言 CLI 契约（JSON Schema、命令规范与一致性验收套件 conformance.mjs）
cli/
├── jai/             # 独立 Jai 原生 CLI（~480 KB，零运行时依赖，与 TS/Web 共享同一份数据）
└── README.md        # 多语言 CLI 扩展指南（预留 cli/rust 等未来实现接入方式）
src/
├── domain/          # 纯 TypeScript 领域规则（零框架依赖，Web / API / CLI 单一真相源）
├── storage/         # 浏览器 localStorage 版本化持久化与 JSON 导入导出
├── api/             # 前端 API 同步适配层
├── store/           # Zustand 状态管理与撤销栈
├── styles/          # Tailwind v4 @theme 设计 Token 与微动效
├── components/      # 模块化 React UI 组件
├── server/          # 零重型依赖 HTTP REST API、文件原子存储与 OpenAPI 3.1 生成器
└── cli/             # TypeScript CLI 命令实现（含 serve 与 openapi 导出）
```

---

## 开发与发布流程

```bash
# 运行全套质量门禁（Typecheck + Biome Lint + Vitest + Vite Build）
npm run verify

# 格式化并自动修复代码风格
npm run format

# 打包 CLI 产物
bun run build:cli
```

### GitHub 自动发布（CI / Release）

- **CI（[`.github/workflows/ci.yml`](./.github/workflows/ci.yml)）**：每次 push 到 `main` 或提 PR 时自动运行 `typecheck`、`lint`、`test`、`build`、`build:cli` 及打包产物冒烟测试。
- **Release（[`.github/workflows/release.yml`](./.github/workflows/release.yml)）**：推送形如 `v1.0.0` 的标签即可自动交叉编译 macOS（arm64/x64）、Linux（x64/arm64）、Windows（x64）单文件二进制、单文件 Node 包、Web 静态包、`openapi.json` 及 `checksums.txt` 并发布到 GitHub Releases：

```bash
git tag v1.0.0
git push origin main --tags

# 可选：在本机编译 ~480 KB Jai 原生二进制、跑完一致性测试并追加上传到该 Release
bun run release:jai -- v1.0.0
```

---

## License

[MIT](./LICENSE) © 2026 desonglll
