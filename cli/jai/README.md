# `sch` Jai 原生 CLI（`cli/jai/`）

零第三方依赖、零运行时依赖的原生 `sch` 实现，严格遵守 [`spec/schedule-data.schema.json`](../../spec/schedule-data.schema.json) 与 [`spec/cli-contract.md`](../../spec/cli-contract.md)，与 React Web / REST API / TypeScript CLI 共享同一份 `~/.project-schedule/schedule.json`。

## 构建

需要已安装 Jai 编译器（macOS 为 `jai-macos`，Linux 为 `jai-linux`）：

```bash
cd cli/jai
jai-macos build.jai
# 产物输出到 ../../dist-cli/sch-jai（约 400KB 原生可执行文件）
```

如需构建 Debug 版：

```bash
jai-macos build.jai -- -debug
```

## 一致性验收测试

```bash
cd ../..
node spec/conformance.mjs ./dist-cli/sch-jai
```
