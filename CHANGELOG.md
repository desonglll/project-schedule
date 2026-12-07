# Changelog

All notable changes to `project-schedule` will be documented in this file.

## [1.0.0] - 2026-12-07

### Added

- **Web 排期应用**：基于 React 19 + TypeScript 5.9 + Vite 7 + Tailwind CSS v4 + Zustand 5 + Zod 4，支持截止时间自动升序排序、任务状态流转（待开始 / 进行中 / 已完成）、本地持久化与撤销操作。
- **精确到时间的截止选择器**：支持 RFC 3339 时间戳与相对时间简写（`+30m`、`+2h`、`+3d`），内置按当前系统时间动态生成的刻钟 / 半点 / 整点推荐选项与左右双列月历时间弹层。
- **插队优先队列**：一体化排期卡片、交互式 `#顺位 ▾ | ×` 徽章菜单、零布局抖动跨区拖拽与实时意图浮卡。
- **REST API & OpenAPI 3.1.0**：零框架依赖本地 HTTP 服务（`/api/v1/*`、`/openapi.json`、`/docs`、`/health`），支持托管构建后的 Web UI 并与本地数据文件实时同步。
- **独立 CLI 与跨平台发布**：提供 `project-schedule` 命令行工具（全命令支持 `--json`），内置 GitHub Actions CI、多平台单文件二进制 Release 流水线与一键安装脚本 `scripts/install.sh`。
