# 项目排期（Project Schedule）

基于 React 19 + TypeScript + Vite + Tailwind CSS v4 构建的项目排期 To Do List，内置精确到分钟的截止时间选择、插队优先队列、本地记忆，并对外提供 **REST API**、**OpenAPI 3.1.0** 与 **CLI** 接口，便于人类与 AI Agent 协同调用。

## 核心能力

- **精确到时间的截止排期**：支持精确到分钟/秒的 RFC 3339 时间戳排序；自定义月历 + 时间选择器内置 `1 小时后`、`2 小时后`、`4 小时后`、`下班前 / 今晚`、`明早 09:30` 等快捷选项；API/CLI 同样支持 `+30m`、`+2h`、`+3d` 相对时间简写。
- **任务插队（Priority Queue）**：一体化排期卡片，支持创建时直接插队、一键置顶插队、平滑跨区拖拽（带实时意图提示）、交互式 `#1 ▾ | ×` 顺位菜单与一键恢复截止日期排序。
- **状态流转**：单一真相源三态模型 `todo`（待开始）/ `in_progress`（进行中）/ `done`（已完成）。
- **本地记忆 + 实时同步**：前端默认 `localStorage` 持久化；当本地 API 服务运行时自动同步 `/api/v1/tasks`，CLI / AI 创建或插队的任务会在浏览器聚焦时实时呈现。

## 常用命令

```bash
# 前端开发服务（默认已配置 /api 与 /openapi.json 代理到 127.0.0.1:3456）
bun run dev

# 启动本地 REST API + OpenAPI 服务（默认端口 3456）
bun run server

# 导出静态 OpenAPI 3.1.0 规范文件
bun run openapi:export

# 全链路工程校验（typecheck + biome lint + vitest + vite build）
npm run verify
```

## REST API & OpenAPI（供 AI / 自动化调用）

启动 `bun run server` 后默认监听 `http://127.0.0.1:3456`（支持 `PORT` / `HOST` / `SCHEDULE_DATA_FILE` 环境变量）：

- `GET /openapi.json` — OpenAPI 3.1.0 机器可读规范
- `GET /docs` — 简洁接口说明页
- `GET /api/v1/tasks` — 获取排期列表（支持 `filter` / `status` / `queued` / `q`）
- `POST /api/v1/tasks` — 创建任务（`deadline` 支持 ISO 时间或 `+2h` / `+30m` / `+3d`）
- `GET / PATCH / DELETE /api/v1/tasks/:id` — 查询 / 更新 / 删除（支持唯一 ID 前缀）
- `POST /api/v1/tasks/:id/status` — 变更状态（`todo` / `in_progress` / `done`）
- `POST /api/v1/tasks/:id/toggle` — 切换完成 Checkbox
- `POST /api/v1/tasks/:id/jump` — 插队到优先队列（默认首位 `0`）
- `POST /api/v1/tasks/:id/release` — 取消插队，恢复按截止时间排序
- `POST /api/v1/tasks/:id/move` — 插队队列内上移（`-1`）/ 下移（`1`）
- `GET /api/v1/stats` — 排期统计摘要

## CLI 使用示例

```bash
# 列出当前未完成排期（JSON 输出适合 AI Agent 直接解析）
node src/cli/index.ts list --filter active --json

# 创建 2 小时后截止的任务并直接置顶插队
node src/cli/index.ts add "联调支付回调" --deadline +2h --jump --json

# 标记进行中 / 取消插队 / 查看统计
node src/cli/index.ts status starter-2 in_progress --json
node src/cli/index.ts release starter-1 --json
node src/cli/index.ts stats --json

# 通过远程或本地 HTTP API 调用（也可用 SCHEDULE_API_URL）
node src/cli/index.ts list --api http://127.0.0.1:3456 --json
```
