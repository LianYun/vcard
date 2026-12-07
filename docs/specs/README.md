# Living Specs（轻量规格中心）

本仓库采用**轻量级 Living Spec** 机制：不为日常小改动强加流程负担，但对**跨端数据契约、排程状态机、AI 队列与核心 UX 边界**保持清晰的单一事实来源。

## 何时需要写 Spec

| 改动类型 | 是否需要 Feature Spec | 必做验证 |
| --- | --- | --- |
| Bug 修复、文案/样式微调、单文件优化 | 否 | `npm run check` |
| 跨文件交互改版、新增一级页面、修改持久化/同步结构、跨端联动 | **是**（基于 [TEMPLATE.md](TEMPLATE.md) 写 1 页规格） | `npm run check` + 补充对应单测 |

> 功能落地后，请将长期生效的规则回写到下方对应的核心契约文档或 `AGENTS.md`，避免临时 Spec 腐烂。

## 核心契约索引（Core Contracts）

1. **数据格式与文件同步**
   - [FILE-SYNC.md](../FILE-SYNC.md) — iCloud Drive 同步结构与冲突规则
   - [cards.schema.json](../formats/cards.schema.json) — 卡片交换 JSON Schema
   - [STORAGE-PERFORMANCE.md](../STORAGE-PERFORMANCE.md) — 存储性能与查询约束
2. **学习排程与算法**
   - [STUDY.md](../STUDY.md) — 学习队列、提前学习、跳过/暂停/撤销规则
   - [FSRS.md](../FSRS.md) — FSRS-6 参数、记忆状态与重排约束
3. **AI 生成与导入**
   - [AI-TASK-QUEUE.md](../AI-TASK-QUEUE.md) — 后台生成队列状态机与审核入库契约
   - [DOCUMENT-IMPORT.md](../DOCUMENT-IMPORT.md) — 文档解析与分段提取规则
   - [ANKI-IMPORT.md](../ANKI-IMPORT.md) — `.apkg` 解析与 Cloze 映射规则
4. **产品交互与本地化**
   - [UX-REVIEW-AND-DESIGN-GUIDELINES.md](../UX-REVIEW-AND-DESIGN-GUIDELINES.md) — 全页面交互心智与设计红线
   - [LOCALIZATION.md](../LOCALIZATION.md) — 中英双语键与占位符校验规则
