# 项目排期（Project Schedule）

基于 React 19 + TypeScript + Vite + Tailwind CSS v4 构建的项目排期 To Do List。

## 核心能力

- **截止日期自动排序**：所有常规未完成任务严格按 `deadline` 升序排列，结合逾期/今日/即将到期提示。
- **任务插队（Priority Queue）**：支持一键置顶插队、创建时直接插队、插队队列内拖拽或按钮微调顺位，以及一键恢复截止日期自动排期。
- **状态流转**：支持 `待开始` / `进行中` / `已完成` 三态流转；Checkbox 勾选完成自动联动状态并退出插队，取消勾选时恢复原活跃状态。
- **本地记忆**：基于 `localStorage` 的版本化持久化（Zod 校验 + 损坏兜底），附带 JSON 备份导出与导入。

## 技术栈（2026）

- React 19.2 + TypeScript 5.9（严格模式）
- Vite 7 + Tailwind CSS v4（CSS-first `@theme` 设计 Token）
- Zustand 5（轻量状态层）+ Zod 4（数据结构校验）
- `@dnd-kit`（拖拽排期/插队）+ `lucide-react`（图标）
- Biome 2（统一 Lint 与 Format）+ Vitest 4（领域逻辑与持久化单元测试）

## 目录分层

```text
src/
├── domain/        # 纯 TypeScript 领域规则（零框架依赖：任务、截止日期、排期与插队排序）
├── storage/       # 版本化 localStorage 持久化与 JSON 导入导出
├── store/         # Zustand 状态层，桥接 domain 与 storage
├── styles/        # 设计系统 Token 与全局样式
└── components/    # 模块化视图组件
```

## 常用命令

```bash
npm install        # 安装依赖
npm run dev        # 启动本地开发服务
npm run verify     # 运行 typecheck + biome lint + vitest + production build
npm run format     # 使用 Biome 格式化并修复代码
```
