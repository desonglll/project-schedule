# Project Schedule

[English](./README.md) | **简体中文**

> 克制、精准、面向人类与 AI Agent 的项目排期清单（Web UI + REST API + OpenAPI 3.1 + 独立 CLI）

[![CI](https://github.com/desonglll/project-schedule/actions/workflows/ci.yml/badge.svg)](https://github.com/desonglll/project-schedule/actions/workflows/ci.yml)
[![Release](https://github.com/desonglll/project-schedule/actions/workflows/release.yml/badge.svg)](https://github.com/desonglll/project-schedule/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-18181b.svg)](./LICENSE)

**Project Schedule** 是一个围绕「精确截止时间排序」与「随时插队优先」设计的现代项目排期 To Do List。前端、本地 REST API 与多语言 CLI 共享同一套数据契约，既可以作为独立 Web 应用打开即用，也可以直接接入 AI Agent / 自动化工作流。

---

## 核心特性

- **精确到分钟（且可选不设时间）的截止排期**：支持纯日期（`YYYY-MM-DD`）与带时区 RFC 3339 时间戳排序；自定义双列日期时间选择器会根据当前系统时刻动态推荐接下来的刻钟 / 半点 / 整点，并提供 `+1 小时` / `+2 小时` / `下班前` / `今天(全天)` 等一键预设。
- **插队优先队列（Priority Queue）**：一体化排期卡片，支持创建时直接插队、一键置顶、跨区拖拽调整顺位（带实时落点意图提示）、交互式 `#1 ▾ | ×` 顺位菜单与一键恢复截止日期自动排序。
- **多语言国际化（i18n）**：默认英文（`en`），内置简体中文（`zh-CN`）与日语（`ja`），采用编译期类型安全词库 + 原生 `Intl` 格式化。
- **四套极简皮肤与昼夜模式**：内置 **Notion / Apple / GitHub / Google** 四套风格，全支持浅色 / 深色 / 跟随系统（无刷新闪烁），移动端自动切换为原生感底部抽屉与全宽安全区适配。
- **本地记忆 + 跨端实时同步**：浏览器端默认 `localStorage` 持久化；启动本地服务后自动与 `~/.project-schedule/schedule.json` 双向同步。
- **AI 友好的三套对外接口**：完整 REST API、OpenAPI 3.1.0 规范（`/openapi.json`）与支持 `--json` 及 `sch update` 自更新的独立 CLI `sch`（提供 ~480 KB 原生 Jai 版与 Bun/Node 版）。

---

## 安装方式

### 方式一：一键脚本安装 CLI（macOS / Linux，推荐）

```bash
curl -fsSL https://raw.githubusercontent.com/desonglll/project-schedule/main/scripts/install.sh | bash
# 显式指定风味：
# 仅下载 ~480 KB 原生 Jai 版：... | bash -s -- --jai
# 下载含 serve/openapi 的 Bun 全功能版：... | bash -s -- --bun
```

### 方式二：npm / Bun 全局安装

```bash
npm install -g project-schedule
sch list --json
```

### 方式三：从源码构建

```bash
git clone https://github.com/desonglll/project-schedule.git
cd project-schedule
bun install
bun run build:cli       # 打包 TypeScript/Bun 版（dist-cli/sch & dist-cli/sch.mjs）
bun run build:cli:jai   # 编译 ~480 KB Jai 原生版（dist-cli/sch-jai）
```

---

## 运行方式

```bash
# 本地开发模式（Web + API 联调）
bun run server   # http://127.0.0.1:3456
bun run dev      # http://localhost:5173

# 生产单服务一体化（支持 --daemon 后台常驻，打开浏览器即可访问）
bun run build
sch serve --daemon --open   # 启动后台常驻服务并打开 http://127.0.0.1:3456/
sch serve status            # 查看运行状态、PID 与日志路径
sch serve stop              # 停止后台服务

# 导出 Markdown（自动复制附件到 attachments/）与导入 Markdown
sch export md --out ./export-dir
sch import md ./notes.md

# CLI 常用命令
sch --version
sch update --check
sch add "完成支付回调联调" --deadline +2h --jump --json
sch add "整理周报" --deadline +3d --json
sch list --filter active --json
sch status starter-2 in_progress --json
sch stats --json
# 查看当前生效的数据文件路径（只读）
sch path
sch path --json
```

---

## 数据存储位置与同步规范

Project Schedule 为 Web UI、REST API 与所有语言版本的 `sch` CLI 规定了统一的标准存储位置：

| 使用场景                      | 存储位置                                                                                          | 说明                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **标准共享文件（CLI / API）** | `~/.project-schedule/schedule.json`（Windows 为 `%USERPROFILE%\.project-schedule\schedule.json`） | 原子写入 JSON（`version: 1`），`sch`、`bun run server` 与 `sch serve` 默认共用此文件。          |
| **Web UI（启动服务端时）**    | 自动同步至上述标准共享文件                                                                        | 点击页面顶部的存储状态徽章可直接查看并复制当前文件路径。                                        |
| **Web UI（仅跑前端开发时）**  | 浏览器 `localStorage`（键名 `project-schedule:state:v1`）                                         | 受浏览器同源策略隔离（`localhost:5173` 与 `127.0.0.1:3456` 独立）；启动服务端后会自动迁移保留。 |

**路径解析优先级**（TS CLI / Jai CLI / API 严格一致）：

1. `--data <path>` 命令行参数
2. `SCHEDULE_DATA_FILE` 环境变量
3. 用户自定义路径 `~/.project-schedule/config.json`（可通过 `sch path set <path>` 或 Web 顶栏存储弹窗设置）
4. 标准默认路径：`~/.project-schedule/schedule.json`

**查看、自定义与防丢失保护**：

- 随时运行 `sch path` 查看当前路径与任务数；运行 `sch path set ~/Documents/schedule.json` 切换自定义路径（自动迁移现有任务），`sch path reset` 恢复默认路径。
- 在 Web 端点击顶部存储徽章：连接本地服务时可直接修改共享文件路径；纯浏览器模式下也可通过系统文件选择器直接关联本机任意 `.json` 文件实时写入。
- 浏览器中已有自建任务时，首次连上刚初始化的本地服务会自动将浏览器任务**迁移写入**标准文件，绝不会用示例数据覆盖。
- 若磁盘已有 `schedule.json` 但内容损坏，拒绝静默覆盖；浏览器 `localStorage` 异常时自动备份原文至 `project-schedule:state:v1:backup`。

---

完整 REST API 与发布流水线说明见英文主文档 [README.md](./README.md) 与 [openapi.json](./openapi.json)。
