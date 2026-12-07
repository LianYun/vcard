# Feature Spec: <功能名称>

- **日期**：YYYY-MM-DD
- **状态**：Draft | Approved | Implemented
- **影响端**：Web / macOS (Tauri) / iOS / WatchOS / Android

## 1. 背景与目标
用 2–3 句话说明要解决什么用户问题，以及本次迭代的核心目标。

## 2. 非目标（Out of Scope）
明确列出本次**不做**的事情，防止 AI 或开发过程中范围蔓延。

## 3. 数据与契约变更
- 涉及的存储字段 / 同步事件 / 类型变更（如无则写「无持久化变更」）。
- 跨端兼容性说明（旧版本数据或 iOS/macOS 同步是否安全）。

## 4. 关键交互与边界条件
- 正常主流程
- 空态 / 加载态 / 错误态 / 中断恢复态
- 权限或前置配置缺失时的引导

## 5. 验证清单
- [ ] `npm run check` 通过
- [ ] 新增或更新的纯逻辑单测（`scripts/test-*.mjs`）
- [ ] 中英双语文案同步更新（`src/locales/en.json`）
- [ ] 手动核心路径验收
