# Repository Agent Instructions

This file is the entry map for AI coding agents working in `vibe-word` (Nuci). Keep it concise and factual; detailed specifications live in `docs/` and `docs/specs/`.

## Commands

```bash
npm install           # install dependencies
npm run dev           # web dev server at http://localhost:5173
npm run typecheck     # tsc -b --noEmit (strict TS, noUnusedLocals/Parameters)
npm run lint          # eslint . (TS + React Hooks rules on src/)
npm run test:unit     # run all 20 pure-Node unit tests (including localization check)
npm run build         # tsc -b && vite build
npm run check         # typecheck + lint + test:unit + build (run before finishing any task)
npm run tauri:dev     # macOS desktop app (dev mode)
npm run tauri:build   # production .dmg/.app bundle
```

## Architecture Overview

Multi-platform spaced-repetition flashcard app (**Web / Tauri macOS** in `src/` + `src-tauri/`, **iOS / WatchOS** in `ios/`, **Android** in `android/`). No backend server; local-first persistence with optional iCloud Drive file sync.

### Core Modules (`src/`)
- **Workspace Shell** (`src/App.tsx`, `src/components/WorkspaceNavigation.tsx`):
  - Primary pages: `today` (`TodayPage`), `history` (`StudyCalendar` via `StudyDetailsPage`), `library` (`LibraryPage`), `add` (`AddPage`), `tasks` (`TaskQueuePage`), `settings` (`SettingsPanel`).
  - Focused full-screen modes: `StudyPage` (graded review), `BrowsePage` (ungraded browsing), `DeckStudyPage` / `TagStudyPage`, `StudyDetailsPage` (`ahead`).
- **Scheduling & Study** (`src/lib/fsrs.ts`, `src/lib/sm2.ts`, `src/lib/study.ts`, `src/hooks/useReviewQueue.ts`):
  - FSRS-6 scheduling with configurable target retention, learning/relearning steps, and local Web Worker optimization (`fsrs.worker.ts`).
  - Whole-day date keys (`YYYY-MM-DD`, local time) via `src/lib/date.ts` — never mix raw `Date` math with day keys.
- **Storage Layer** (`src/lib/storage.ts` & `src/lib/storage/*`):
  - Single persistence gateway abstracting Tauri/iCloud native storage and browser `localStorage`.
  - **Never read/write `localStorage` or Tauri `invoke` directly from UI components** — add/extend functions in the storage layer.
- **AI Generation & Routing** (`src/lib/providers.ts`, `src/lib/modelRouter.ts`, `src/lib/llm.ts`, `src/lib/typedGeneration.ts`, `src/lib/generationQueue.ts`):
  - Multi-provider text & image model routing, background generation queue, document import extraction, and card regeneration.
  - All AI drafts require user review/confirmation in `TaskQueuePage` before entering the card library.
- **Localization** (`src/lib/i18n.ts`, `src/locales/en.json`):
  - Source UI strings are Simplified Chinese (`t('...')`). Every new/edited `t('...')` key **must** have a matching entry in `src/locales/en.json`.

## Non-Negotiable Guardrails

1. **Always run `npm run check`** after code changes and before claiming completion.
2. **Respect strict TypeScript** (`noUnusedLocals`, `noUnusedParameters`) — remove unused imports/vars immediately.
3. **Preserve cross-platform data compatibility**: Card, Deck, StudyScope, Progress, and iCloud sync payloads are shared with Rust (`src-tauri/`) and Swift (`ios/`). Do not change persisted field names or semantics without updating the contract docs in `docs/specs/`.
4. **Follow UX mental model boundaries** (see `docs/UX-REVIEW-AND-DESIGN-GUIDELINES.md`):
   - Keep "正式学习/复习" (updates FSRS progress & daily budget) strictly distinct from "自由浏览" (ungraded, no progress changes).
   - Keep lightweight actions in-place (inline tag creation, inline scope dialog) rather than forcing page jumps.
5. **CSS discipline**: Design tokens belong in `src/theme.css`; component-specific styles belong in colocated `src/components/*.css` files rather than growing `src/index.css` or `src/mac.css` unnecessarily.

## Documentation & Spec Map

- **Contract Specs**: [docs/specs/README.md](docs/specs/README.md) — index of data, sync, FSRS, AI, and UX contracts.
- **UX Guidelines**: [docs/UX-REVIEW-AND-DESIGN-GUIDELINES.md](docs/UX-REVIEW-AND-DESIGN-GUIDELINES.md)
- **Study & FSRS**: [docs/STUDY.md](docs/STUDY.md), [docs/FSRS.md](docs/FSRS.md)
- **AI Queue & Import**: [docs/AI-TASK-QUEUE.md](docs/AI-TASK-QUEUE.md), [docs/DOCUMENT-IMPORT.md](docs/DOCUMENT-IMPORT.md), [docs/ANKI-IMPORT.md](docs/ANKI-IMPORT.md)
- **Sync & Storage**: [docs/FILE-SYNC.md](docs/FILE-SYNC.md), [docs/STORAGE-PERFORMANCE.md](docs/STORAGE-PERFORMANCE.md)
- **Localization**: [docs/LOCALIZATION.md](docs/LOCALIZATION.md)
