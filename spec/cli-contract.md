# `sch` 多语言 CLI 行为契约

所有 CLI 实现（当前 TypeScript `src/cli/`、原生 Jai `cli/jai/`，以及未来的 Rust `cli/rust/` 等）必须严格遵守本契约，并通过 `node spec/conformance.mjs <cli-binary>` 全量验收。

## 1. 数据文件与配置契约

- **标准数据路径（Canonical Path）**：
  - macOS / Linux：`~/.project-schedule/schedule.json`
  - Windows：`%USERPROFILE%\.project-schedule\schedule.json`
- **覆盖优先级**：`--data <path>` > `SCHEDULE_DATA_FILE` 环境变量 > `~/.project-schedule/config.json`（用户自定义路径，可通过 `sch path set <path>` 或 Web UI 设置） > 默认标准路径
- **历史路径自动迁移**：仅当使用默认标准路径且 `~/.project-schedule/schedule.json` 尚不存在时，若当前工作目录存在合法的 `./data/schedule.json`，自动迁移至标准路径。
- **防误覆写保护**：若目标文件已存在但 JSON 损坏或 schema 不匹配，必须报错退出（错误码 `CORRUPT_DATA_FILE`），禁止静默用示例数据覆盖用户文件。
- 落盘必须原子写（同目录临时文件 + rename），严格符合 [schedule-data.schema.json](./schedule-data.schema.json)
- 排序规则（单一真相源）：
  1. 未完成且 `queueOrder != null` 的插队任务排最前，按 `queueOrder` 升序；
  2. 未完成且 `queueOrder == null` 的常规任务紧随其后，按 `deadline` 时刻升序（纯日期 `YYYY-MM-DD` 视为当日 `23:59:59.999`；同截止时间按 `createdAt` 升序，再按 `id` 升序）；
  3. 已完成任务（`status == "done"`）排最后，按 `completedAt` 降序。
- 插队顺位必须归一化为连续 `0, 1, 2, ...`；已完成任务 `queueOrder` 恒为 `null`。

## 2. 截止日期时间输入契约

- 纯日期（不设时间）：`YYYY-MM-DD` -> 原样保存为 `YYYY-MM-DD`
- 相对天数/周数：`+3d` / `+1w` -> 计算为纯日期 `YYYY-MM-DD`
- 相对分钟/小时：`+30m` / `+2h` / `+1.5h` -> 计算为本地带时区 RFC 3339 时间戳 `YYYY-MM-DDTHH:mm:00+HH:MM`
- 精确时间：`YYYY-MM-DDTHH:mm` / `YYYY-MM-DD HH:mm` / 完整 RFC 3339 -> 规范化为本地带时区 RFC 3339 时间戳

## 3. 命令与 `--json` 输出契约

所有错误必须退出非零状态码；带 `--json` 时向 stderr 输出 `{"error":{"code":"...","message":"..."}}`。

| 命令                                                                     | 说明                     | `--json` 返回结构                                                                                                                 |
| ------------------------------------------------------------------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `sch --version`                                                          | 输出版本                 | `{"name":"sch","package":"project-schedule","version":"1.0.0"}`                                                                   |
| `sch list [--filter ...] [--status ...] [--queued] [--q ...]`            | 列出排期                 | `{"tasks":[...],"count":N}`                                                                                                       |
| `sch add <title> --deadline <str> [--status todo\|in_progress] [--jump]` | 新建任务                 | `{"task":{...}}`                                                                                                                  |
| `sch get <id-or-prefix>`                                                 | 查看详情（支持唯一前缀） | `{"task":{...}}`                                                                                                                  |
| `sch edit <id> [--title ...] [--deadline ...] [--status ...]`            | 编辑任务                 | `{"task":{...}}`                                                                                                                  |
| `sch status <id> <todo\|in_progress\|done>`                              | 变更状态                 | `{"task":{...}}`                                                                                                                  |
| `sch done <id>` / `sch reopen <id>` / `sch toggle <id>`                  | 勾选/取消完成            | `{"task":{...}}`                                                                                                                  |
| `sch jump <id> [--position N]`                                           | 任务插队（默认 `0`）     | `{"task":{...}}`                                                                                                                  |
| `sch release <id>`                                                       | 取消插队恢复排期         | `{"task":{...}}`                                                                                                                  |
| `sch move <id> <up\|down>`                                               | 插队顺位微调             | `{"task":{...}}`                                                                                                                  |
| `sch delete <id>`                                                        | 删除任务                 | `{"deleted":{...}}`                                                                                                               |
| `sch clear-completed`                                                    | 清空已完成               | `{"removedCount":N,"tasks":[...]}`                                                                                                |
| `sch stats`                                                              | 统计摘要                 | `{"stats":{"total":...,"active":...,"inProgress":...,"todo":...,"done":...,"queued":...,"overdue":...,"dueToday":...}}`           |
| `sch path` (`info` / `where`)                                            | 查看数据文件路径（只读） | `{"dataFile":"...","defaultDataFile":"...","configFile":"...","source":"flag\|env\|config\|default","exists":true,"taskCount":N}` |
| `sch path set <path>` / `sch path reset`                                 | 设置或重置用户数据路径   | `{"dataFile":"...","configFile":"...","source":"config\|default","migrated":true,"exists":true,"taskCount":N}`                    |
| `sch update [--check] [--force] [vX.Y.Z]`                                | 自更新 CLI               | `{"currentVersion":...,"latestVersion":...,"upToDate":...,"updated":...}`                                                         |
