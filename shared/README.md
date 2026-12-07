# Cross-Platform Shared Assets (`shared/`)

此目录用于沉淀 **Web / Tauri macOS / iOS / WatchOS / Android** 多端共享的单一事实来源（SSOT），包括：

- **Prompt 模板**（未来新增跨端 AI Prompt 优先放在 `shared/prompts/`）
- **JSON Schema 与数据契约**（如同步事件、导入导出校验模型）
- **跨端一致性测试 Fixture**（用于保证 TS / Rust / Swift 三端逻辑输出一致）

## 现有历史跨端引用说明

- `ios/VibeWord/Core/CardGenerationV2.txt` 目前由 iOS Xcode 工程与 `src/lib/typedGeneration.ts` 共同引用；迁移至 `shared/prompts/` 时需同步更新 `ios/VibeWord.xcodeproj` 引用路径。
- `docs/formats/cards.schema.json` 目前作为卡片交换格式 Schema，可逐步收敛至 `shared/schemas/`。
