import SwiftUI
import Security

@MainActor
final class AppStore: ObservableObject {
    @Published private(set) var library = Library()
    @Published private(set) var libraryRevision = 0
    @Published var error: String?
    @Published var queue: [Card] = []
    @Published var done = 0
    @Published var relearned = 0
    @Published var total = 0
    @Published var deckToReveal: String?
    @Published var sessionDeck: String?
    @Published var aheadDays = 0
    @Published private(set) var sessionScope = StudyScope()
    @Published private(set) var emptyStudyReason = "当前范围暂无待学卡片"
    @Published var lastReviewID: String?
    private var undoCard: Card?
    private var undoQueue: [Card] = []
    private var undoCounts = (0, 0)
    var availableStudyCards: [Card] {
        queue.filter { library.progress[$0.id]?.learningDue.map { $0 <= Date().timeIntervalSince1970 * 1000 } ?? true }
    }
    var currentStudyCard: Card? { availableStudyCards.first }
    var waitingUntil: Double? { queue.compactMap { library.progress[$0.id]?.learningDue }.min() }
    @Published private(set) var tasks: [AITask] = []
    @Published private(set) var aiError: String?
    private var aiReady = false
    private var aiWrites: Task<Void, Error>?
    private var aiConfirming = Set<String>()
    @Published private(set) var reading = LocalReadingState()
    @Published private(set) var saving = false
    private var pendingWrites = 0
    private var reviewing = false
    private var starting = false
    @Published private(set) var localStateLoaded = false
    private var restoringLocalState = false
    private var sessionDay = Day.key()
    let persistence: Persistence
    let watchSync: PhoneWatchSync
    private var workers: [String: Task<Void, Never>] = [:]
    init(persistence: Persistence) {
        self.persistence = persistence
        self.watchSync = PhoneWatchSync(persistence: persistence)
        persistence.onChange = { [weak self] in self?.reload() }
        if persistence.ready { reload() }
    }
    func reload() {
        guard persistence.snapshot.revision > libraryRevision || !localStateLoaded else { return }
        let previous = library
        library = persistence.snapshot.library
        libraryRevision = persistence.snapshot.revision
        if sessionDay != Day.key() { queue = []; sessionDay = Day.key() }
        if !saving {
            queue.removeAll { previous.progress[$0.id] != library.progress[$0.id] }
        }
        let current = Dictionary(uniqueKeysWithValues: library.cards.map { ($0.id, $0) })
        queue = queue.compactMap { card in guard let updated = current[card.id], library.inDeck(updated, sessionDeck), sessionScope.matches(updated, decks: library.decks), library.controls[card.id]?.available() ?? true else { return nil }; return updated }
        if !saving { persistSession() }
        watchSync.refresh()
        if !localStateLoaded { restoreLocalState() }
    }
    @discardableResult
    func save(_ events: [SyncEvent]) async -> Bool {
        pendingWrites += 1; saving = true
        defer { pendingWrites -= 1; saving = pendingWrites > 0 }
        do { try await persistence.append(events); return true }
        catch { self.error = "保存失败：\(error.localizedDescription)"; return false }
    }
    @discardableResult
    func add(_ cards: [Card]) async -> Bool {
        pendingWrites += 1; saving = true
        defer { pendingWrites -= 1; saving = pendingWrites > 0 }
        do {
            _ = try await persistence.commit { library in
                guard cards.allSatisfy({ card in library.decks.contains { $0.id == (card.deckId ?? "default") } }) else { throw OpenFormat.failure("牌组不存在，请重新选择") }
                return cards.flatMap { card in [SyncEvent(kind: .add, card: card), SyncEvent(kind: .seed, progress: SchedulingState(cardId: card.id))] }
            }
            return true
        } catch { self.error = error.localizedDescription; return false }
    }
    func saveEditedCard(expected: Card, draft: Card, fields: [String: String]? = nil) async throws {
        pendingWrites += 1; saving = true
        defer { pendingWrites -= 1; saving = pendingWrites > 0 }
        _ = try await persistence.commit { library in
            try library.cardEditorEvents(expected: expected, draft: draft, fields: fields)
        }
    }
    func replaceRegeneratedCard(expected: Card, draft: RegeneratedCard) async throws {
        pendingWrites += 1; saving = true
        defer { pendingWrites -= 1; saving = pendingWrites > 0 }
        _ = try await persistence.commit { library in
            [try library.replaceRegeneratedCardEvent(expected: expected, draft: draft)]
        }
    }
    func delete(_ cards: [Card]) async { _ = await save(cards.map { SyncEvent(kind: .delete, cardId: $0.id) }) }
    var schedule: Schedule {
        let selection = StudySelection.make(library: library, scope: library.studyScope)
        return Schedule(due: selection.reviews, fresh: selection.fresh)
    }
    @discardableResult
    func startSession(ahead: Int = 0, scope: StudyScope? = nil, deckId: String? = nil) async -> Bool {
        guard !starting else { return false }; starting = true; defer { starting = false }
        pendingWrites += 1; saving = true
        let chosen: StudyScope, selected: [Card], reason: String
        do {
            (chosen, selected, reason) = try await persistence.perform { storage in
                var chosen = StudyScope(), selected: [Card] = [], reason = ""
                let result = try storage.commit { library in
                    chosen = scope ?? (ahead > 0 ? StudyScope() : library.studyScope)
                    var scoped = library; scoped.cards = library.cards.filter { library.inDeck($0, deckId) }
                    let selection = StudySelection.make(library: scoped, scope: chosen)
                    reason = selection.emptyReason
                    if ahead > 0 {
                        selected = StudyEngine.ahead(cards: scoped.cards.filter { chosen.matches($0, decks: library.decks) }, progress: library.progress, controls: library.controls, days: ahead)
                        return []
                    }
                    let events = library.issueEvents(selection.fresh.map(\.id))
                    let issued = Set(events.compactMap(\.cardId))
                    selected = selection.reviews + selection.fresh.filter { issued.contains($0.id) }
                    return events
                }
                let cards = Dictionary(uniqueKeysWithValues: result.snapshot.library.cards.map { ($0.id, $0) })
                selected = selected.compactMap { cards[$0.id] }
                return (chosen, selected, reason)
            }
        } catch { pendingWrites -= 1; saving = pendingWrites > 0; self.error = error.localizedDescription; return false }
        pendingWrites -= 1; saving = pendingWrites > 0
        sessionDeck = deckId ?? chosen.deckId
        sessionDay = Day.key()
        aheadDays = ahead; sessionScope = chosen; lastReviewID = nil
        emptyStudyReason = reason
        queue = shuffleStudyCards(selected); total = queue.count; done = 0; relearned = 0
        persistSession()
        return true
    }
    func review(_ grade: ReviewGrade, cardId: String? = nil, context: ReviewContext? = nil) async -> Bool {
        guard !reviewing else { return false }; reviewing = true; defer { reviewing = false }
        error = nil
        guard let card = queue.first(where: { $0.id == (cardId ?? currentStudyCard?.id) }),
              library.controls[card.id]?.available() ?? true else { return false }
        let oldCounts = (done, relearned)
        let oldQueue = queue
        pendingWrites += 1; saving = true
        let event: SyncEvent
        do { event = try await persistence.review(card.id, grade: grade, context: context).events[0] }
        catch { pendingWrites -= 1; saving = pendingWrites > 0; self.error = error.localizedDescription; return false }
        pendingWrites -= 1; saving = pendingWrites > 0
        lastReviewID = event.id; undoCard = card; undoCounts = oldCounts; undoQueue = oldQueue
        if event.progress?.learningDue == nil { queue.removeAll { $0.id == card.id }; done += 1 }
        if grade == .again { relearned += 1 }
        persistSession()
        return true
    }
    func undoReview() async {
        guard !reviewing else { return }; reviewing = true; defer { reviewing = false }
        guard let id = lastReviewID, undoCard != nil else { return }
        do {
            pendingWrites += 1; saving = true
            defer { pendingWrites -= 1; saving = pendingWrites > 0 }
            _ = try await persistence.commit { [try $0.undoEvent(id)] }
            queue = undoQueue.filter { candidate in library.cards.contains(where: { $0.id == candidate.id }) && (library.controls[candidate.id]?.available() ?? true) }
            done = undoCounts.0; relearned = undoCounts.1; lastReviewID = nil
            persistSession()
        } catch { self.error = error.localizedDescription }
    }
    func control(_ card: Card, _ change: @escaping (inout CardControl) -> Void) async {
        do {
            _ = try await persistence.commit { library in
                guard library.cards.contains(where: { $0.id == card.id }) else { throw OpenFormat.failure("卡片已删除") }
                var control = library.controls[card.id] ?? CardControl(); change(&control)
                var event = SyncEvent(kind: .cardControl, cardId: card.id); event.control = control
                return [event]
            }
        } catch { self.error = error.localizedDescription }
        persistSession()
    }
    private func localURL(_ name: String) -> URL? { persistence.store?.directory.appendingPathComponent(name) }
    private func restoreLocalState() {
        guard !restoringLocalState, let directory = persistence.store?.directory else { return }
        restoringLocalState = true
        Task {
            let saved = try? await EventWorkers.run { () -> (LocalReadingState?, LocalStudySession?) in
                func read<T: Decodable>(_ name: String, _ type: T.Type) -> T? {
                    guard let data = try? Data(contentsOf: directory.appendingPathComponent(name)) else { return nil }
                    return try? JSONDecoder().decode(type, from: data)
                }
                return (read("reading-state.json", LocalReadingState.self), read("study-session.json", LocalStudySession.self))
            }
            if let reading = saved?.0 { self.reading = reading }
            if let saved = saved?.1, queue.isEmpty {
                queue = saved.remaining(in: library)
                if !queue.isEmpty {
                    done = saved.done; total = max(saved.total, saved.done + queue.count)
                    relearned = saved.relearned; aheadDays = saved.aheadDays; sessionScope = saved.scope; sessionDeck = saved.deckID
                }
            }
            await loadAITasks()
            localStateLoaded = true
        }
    }
    private func writeLocal<T: Encodable & Sendable>(_ value: T, to url: URL) {
        EventWorkers.local.async {
            do { try JSONEncoder().encode(value).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
            catch { let message = error.localizedDescription; Task { @MainActor in self.error = message } }
        }
    }
    func persistSession() {
        guard localStateLoaded, let url = localURL("study-session.json") else { return }
        let saved = LocalStudySession(day: sessionDay, ids: queue.map(\.id),
            progress: Dictionary(uniqueKeysWithValues: queue.compactMap { card in library.progress[card.id].map { (card.id, $0) } }),
            done: done, total: total, relearned: relearned, aheadDays: aheadDays, scope: sessionScope, deckID: sessionDeck)
        writeLocal(saved, to: url)
    }
    func rememberReading(cardID: String, ids: [String], block: Int, largeText: Bool) {
        reading.cardID = cardID; reading.ids = ids; reading.block = max(0, block); reading.largeText = largeText
        guard let url = localURL("reading-state.json") else { return }
        writeLocal(reading, to: url)
    }

    private var aiURL: URL? { persistence.store?.directory.appendingPathComponent("local-ai/ai-tasks.json") }
    func loadAITasks() async {
        guard let url = aiURL else { return }
        do {
            tasks = try await EventWorkers.run {
                #if DEBUG && targetEnvironment(simulator)
                if Persistence.isLocalPreview, !FileManager.default.fileExists(atPath: url.path),
                   let fixture = ProcessInfo.processInfo.environment["VIBE_TEST_AI_TASKS"] {
                    let file = try JSONDecoder().decode(AITaskFile.self, from: Data(fixture.utf8))
                    try file.save(to: url)
                }
                #endif
                return try AITaskFile.load(from: url)
            }
            aiReady = true; aiError = nil
        } catch { aiError = error.localizedDescription; aiReady = false }
    }
    private func mutateAI(_ action: @escaping (inout [AITask]) throws -> Void) async throws {
        guard aiReady, let url = aiURL else { throw OpenFormat.failure(aiError ?? "数据尚未就绪") }
        let previous = aiWrites
        let write = Task { @MainActor in
            _ = try? await previous?.value
            var next = self.tasks
            try action(&next)
            let file = AITaskFile(tasks: next)
            try await EventWorkers.run { try file.save(to: url) }
            self.tasks = next; self.aiError = nil
        }
        aiWrites = write
        try await write.value
    }
    func providerCatalog() throws -> ProviderCatalog {
        guard let dir = persistence.store?.directory else { throw OpenFormat.failure("存储尚未就绪") }
        return try ProviderCatalog.loadLocal(dir, legacy: library.llm)
    }
    func imageConfig() async throws -> APIConfig {
        let config = library.image
        guard let catalog = config.imageProviders else { return config }
        for id in catalog.order {
            guard let model = catalog.models.first(where: { $0.id == id }),
                  let provider = catalog.providers.first(where: { $0.id == model.providerId }),
                  provider.kind == "api", provider.enabled else { continue }
            var active = APIConfig()
            active.baseURL = provider.baseURL
            active.model = model.model
            guard !active.baseURL.isEmpty, !active.model.isEmpty else { continue }
            let account = ProviderCatalog.Service(id: "image-" + provider.id, name: provider.name, kind: "api",
                                                  enabled: true, baseURL: provider.baseURL)
            if provider.id == "legacy-image", try ProviderCatalog.credential(account.id) == nil {
                let legacy = try await persistence.perform { try $0.legacyImageConfig() }
                // A sync may have changed the selection while the storage worker was reading history.
                try Task.checkCancellation()
                guard config == library.image else { return try await imageConfig() }
                if let legacy, legacy.isConfigured, legacy.baseURL == provider.baseURL,
                   try ProviderCatalog.credential(account.id) == nil {
                    try ProviderCatalog.setKey(legacy.apiKey, for: account)
                }
            }
            active.apiKey = try ProviderCatalog.key(account)
            active = active.trimmed()
            if active.isConfigured { return active }
        }
        var unconfigured = config
        unconfigured.apiKey = ""
        return unconfigured
    }
    func enqueue(_ word: String, targetDeckId: String = "default", targetTags: [String] = [], cardType: StudyCardType? = nil) async throws {
        guard try !providerCatalog().route().isEmpty else { throw OpenFormat.failure("请先在设置中配置 AI 模型") }
        guard !word.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw OpenFormat.failure("请先输入一个英文单词") }
        guard library.decks.contains(where: { $0.id == targetDeckId }) else { throw OpenFormat.failure("牌组不存在，请重新选择") }
        var task = AITask(word: word.trimmingCharacters(in: .whitespacesAndNewlines)); task.targetDeckId = targetDeckId
        task.generationVersion = 2; task.cardType = cardType
        task.targetTags = Array(Set(targetTags.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })).sorted()
        let submitted = task
        try await mutateAI { $0.insert(submitted, at: 0) }; kick()
    }
    func enqueueReplacement(_ card: Card, requirements: String, cardType: StudyCardType? = nil) async throws {
        guard card.anki == nil else { throw OpenFormat.failure("Anki 模板卡暂不支持重新生成，请使用编辑 Anki 笔记") }
        var task = AITask(word: card.front, expected: card, requirements: requirements)
        task.generationVersion = 2; task.cardType = cardType
        let submitted = task
        try await mutateAI { $0.insert(submitted, at: 0) }; kick()
    }
    func enqueueDraft(taskID: String, draftID: String, requirements: String, cardType: StudyCardType? = nil) async throws {
        guard let draft = tasks.first(where: { $0.id == taskID })?.drafts.first(where: { $0.id == draftID && $0.status == "ready" }) else { throw OpenFormat.failure("只能修改待审核卡片") }
        var task = AITask(word: draft.card.front, expected: draft.card, requirements: requirements)
        task.generationVersion = 2; task.cardType = cardType
        task.kind = "draft"; task.targetTaskID = taskID; task.targetDraftID = draftID; task.targetRevision = draft.revision
        let submitted = task
        try await mutateAI { $0.insert(submitted, at: 0) }; kick()
    }
    func pauseAITasks() async {
        aiSuspended = true
        for task in tasks where ["queued", "running"].contains(task.status) { try? await controlAI(task.id, status: "paused") }
    }
    func controlAI(_ id: String, status: String) async throws {
        if status == "queued", workers[id] != nil { throw OpenFormat.failure("请等待当前操作完成，或先停止生成") }
        if status != "queued" { workers[id]?.cancel() }
        try await mutateAI { tasks in
            guard let i = tasks.firstIndex(where: { $0.id == id }) else { return }
            tasks[i].status = status == "queued" && !tasks[i].drafts.isEmpty ? (tasks[i].readyCount > 0 ? "review" : "done") : status; tasks[i].error = nil
        }
        kick()
    }
    func deleteAITask(_ id: String) async throws {
        // Cancel the worker before the serialized removal so a late response cannot recreate it.
        workers[id]?.cancel()
        try await mutateAI { $0.removeAll { $0.id == id } }
        pendingAI[id] = nil
    }
    func renameTag(_ old: String, to name: String?) async throws {
        _ = try await persistence.commit { $0.tagEvents(old, renamedTo: name) }
    }
    func clearFinishedAI() async throws {
        try await mutateAI { $0.removeAll { ["done", "cancelled"].contains($0.status) && $0.readyCount == 0 } }
    }
    func saveAIDraft(taskID: String, draft: AIDraft) async throws {
        try await mutateAI { tasks in
            guard let i = tasks.firstIndex(where: { $0.id == taskID }), let j = tasks[i].drafts.firstIndex(where: { $0.id == draft.id }), tasks[i].drafts[j].status == "ready", tasks[i].drafts[j].revision == draft.revision else { throw OpenFormat.failure("草稿内容已更新，请重新检查") }
            tasks[i].drafts[j].card = draft.card; tasks[i].drafts[j].revision += 1
        }
    }
    func discardAI(taskID: String, draftID: String) async throws {
        try await mutateAI { tasks in
            guard let i = tasks.firstIndex(where: { $0.id == taskID }), let j = tasks[i].drafts.firstIndex(where: { $0.id == draftID }), tasks[i].drafts[j].status == "ready" else { return }
            tasks[i].drafts[j].status = "discarded"; tasks[i].drafts[j].revision += 1
            if tasks[i].readyCount == 0 { tasks[i].status = "done" }
        }
    }
    func confirmAI(taskID: String, draftID: String) async throws {
        guard !aiConfirming.contains(draftID) else { return }
        aiConfirming.insert(draftID); defer { aiConfirming.remove(draftID) }
        // Serialize confirmation with draft edits and worker writes. The event
        // receipt survives a crash before the local draft is marked accepted.
        let previous = aiWrites
        let write = Task { @MainActor in
            _ = try? await previous?.value
            guard self.aiReady, let url = self.aiURL,
                  let i = self.tasks.firstIndex(where: { $0.id == taskID }), let draft = self.tasks[i].drafts.first(where: { $0.id == draftID && $0.status == "ready" }) else { return }
            let expected = draft.direction == "replacement" && self.tasks[i].kind == "replacement" ? self.tasks[i].expected : nil
            try await self.persistence.perform { store in
                let events = try AIConfirmation.events(existing: store.load(), draftID: draft.id, card: draft.card, expected: expected)
                _ = try store.append(events)
            }
            var next = self.tasks
            guard let j = next[i].drafts.firstIndex(where: { $0.id == draftID }) else { return }
            next[i].drafts[j].status = "accepted"
            if next[i].readyCount == 0 { next[i].status = "done" }
            let file = AITaskFile(tasks: next)
            try await EventWorkers.run { try file.save(to: url) }
            self.tasks = next
        }
        aiWrites = write; try await write.value
    }
    func retryAIImage(taskID: String, draftID: String) async throws {
        guard let draft = tasks.first(where: { $0.id == taskID })?.drafts.first(where: { $0.id == draftID && $0.status == "ready" }),
              let generation = draft.generation, generation.imageFailed == true else { return }
        let config = try await imageConfig()
        guard config.isConfigured else { throw OpenFormat.failure("请先配置画图模型") }
        let card = try await GenerationService().illustrate(draft.card, generation: generation, config: config)
        try await mutateAI { tasks in
            guard let t = tasks.firstIndex(where: { $0.id == taskID }),
                  let d = tasks[t].drafts.firstIndex(where: { $0.id == draftID && $0.status == "ready" && $0.revision == draft.revision })
            else { throw OpenFormat.failure("草稿内容已更新，请重新检查") }
            tasks[t].drafts[d].card = card
            tasks[t].drafts[d].generation?.imageFailed = false
            tasks[t].drafts[d].revision += 1
        }
    }
    private var aiSuspended = false
    func setAIActive(_ active: Bool) { aiSuspended = !active }
    private var pendingAI: [String: [AIDraft]] = [:]
    private func kick() {
        guard !aiSuspended else { return }
        for task in tasks.reversed() where task.status == "queued" && workers[task.id] == nil {
            guard workers.count < 3 else { break }
            workers[task.id] = Task { [weak self] in await self?.runAI(task.id) }
        }
    }
    private func runAI(_ id: String) async {
        defer { workers[id] = nil; kick() }
        var trace: GenerationService.Trace?
        do {
            let route = try providerCatalog().route()
            let image = (try? await imageConfig()) ?? APIConfig()
            let service = GenerationService(route: route); trace = service.trace
            guard let config = route.first?.1 else { throw OpenFormat.failure("请先在设置中配置 AI 模型") }
            try Task.checkCancellation()
            try await mutateAI { tasks in
                if self.workers[id]?.isCancelled == true { throw CancellationError() }
                guard let i = tasks.firstIndex(where: { $0.id == id }) else { return }
                tasks[i].status = "running"; tasks[i].startedAt = Date().timeIntervalSince1970 * 1000
            }
            guard let task = tasks.first(where: { $0.id == id }) else { return }
            var drafts: [AIDraft]
            if let pending = pendingAI[id] { drafts = pending }
            else if task.generationVersion == 2 {
                let generated = try await service.generateTyped(
                    word: task.word, selected: task.cardType, expected: task.expected, requirements: task.requirements,
                    config: config, image: image)
                drafts = generated.map { item in
                    var card = item.card
                    let group = item.slot == 0 ? id : id + ":sense-\(item.slot + 1)"
                    let draftID = group + ":" + item.direction
                    if item.direction != "replacement" {
                        card.id = "custom:ai:" + draftID
                        card.noteId = "note:ai:" + group
                        card.deckId = task.expected?.deckId ?? task.targetDeckId ?? "default"
                        card.tags = task.expected?.tags ?? task.targetTags
                    }
                    var draft = AIDraft(id: draftID, direction: item.direction, card: card)
                    draft.generation = item.generation
                    return draft
                }
                pendingAI[id] = drafts
            } else {
                let cards: [Card]
                if let expected = task.expected {
                    let result = try await service.regenerate(card: expected, requirements: task.requirements, config: config)
                    var card = expected; card.front = result.front; card.back = result.back; card.example = result.example
                    cards = [card]
                } else { cards = try await service.generate(word: task.word, config: config, image: image) }
                drafts = cards.enumerated().map { offset, card in
                    var card = card
                    let direction = task.expected == nil ? (offset == 0 ? "enToCn" : "cnToEn") : "replacement"
                    let draftID = id + ":" + direction
                    if task.expected == nil { card.id = "custom:ai:" + draftID; card.noteId = "note:ai:" + id; card.deckId = task.targetDeckId ?? "default"; card.tags = task.targetTags }
                    return AIDraft(id: draftID, direction: direction, card: card)
                }
                pendingAI[id] = drafts
            }
            try Task.checkCancellation()
            let generated = drafts
            let attempts = await service.trace.attempts
            try await mutateAI { tasks in
                if self.workers[id]?.isCancelled == true { throw CancellationError() }
                guard let i = tasks.firstIndex(where: { $0.id == id }) else { return }
                tasks[i].modelAttempts = (tasks[i].modelAttempts ?? []) + attempts
                if let last = attempts.last(where: { $0.error == nil }) { tasks[i].model = last.model }
                if let targetTask = task.targetTaskID, let targetDraft = task.targetDraftID {
                    guard let t = tasks.firstIndex(where: { $0.id == targetTask }), let d = tasks[t].drafts.firstIndex(where: { $0.id == targetDraft }), tasks[t].drafts[d].status == "ready", tasks[t].drafts[d].revision == task.targetRevision else { throw OpenFormat.failure("草稿内容已更新，请重新检查") }
                    tasks[t].drafts[d].card = generated[0].card
                    tasks[t].drafts[d].generation = generated[0].generation
                    tasks[t].drafts[d].revision += 1
                    tasks[t].drafts.append(contentsOf: generated.dropFirst())
                    tasks[i].status = "done"
                } else { tasks[i].drafts = generated; tasks[i].status = "review" }
                tasks[i].finishedAt = Date().timeIntervalSince1970 * 1000
                if task.generationVersion == nil, image.isConfigured, task.expected == nil, !generated[0].card.back.contains("data:image/") { tasks[i].warning = "图片生成失败，请检查图片模型配置；文字草稿可审核。" }
            }
            pendingAI[id] = nil
        } catch {
            guard !Task.isCancelled else { return }
            let message = error.localizedDescription
            let attempts = await trace?.attempts ?? []
            do { try await mutateAI { tasks in if let i = tasks.firstIndex(where: { $0.id == id }) { tasks[i].modelAttempts = (tasks[i].modelAttempts ?? []) + attempts; tasks[i].status = "failed"; tasks[i].error = message } } }
            catch { aiError = message; if let i = tasks.firstIndex(where: { $0.id == id }) { tasks[i].status = "failed"; tasks[i].error = message } }
        }
    }
}

extension ProviderCatalog {
    struct Credential: Codable { var baseURL: String, value: String }
    private static func query(_ id: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "com.vibeword.app.providers", kSecAttrAccount as String: id]
    }
    static func credential(_ id: String) throws -> Credential? {
        var q = query(id)
        q[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw OpenFormat.failure("无法读取钥匙串") }
        return try JSONDecoder().decode(Credential.self, from: data)
    }
    static func key(_ service: Service) throws -> String {
        guard let credential = try credential(service.id), credential.baseURL == service.baseURL else { return "" }
        return credential.value
    }
    private static func migrateLegacyKey(_ legacy: APIConfig, to service: Service) throws {
        guard legacy.isConfigured, service.baseURL == legacy.baseURL, try credential(service.id) == nil else { return }
        try setKey(legacy.apiKey, for: service)
    }
    static func setKey(_ value: String, for service: Service) throws {
        let q = query(service.id)
        let attrs: [String: Any] = [kSecValueData as String: try JSONEncoder().encode(Credential(baseURL: service.baseURL, value: value)),
                                    kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status = SecItemUpdate(q as CFDictionary, attrs as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(q.merging(attrs) { _, new in new } as CFDictionary, nil)
        }
        guard status == errSecSuccess, try key(service) == value else { throw OpenFormat.failure("无法保存本机凭据") }
    }
    static func loadLocal(_ directory: URL, legacy: APIConfig) throws -> Self {
        lock.lock(); defer { lock.unlock() }
        if let record = try read(directory) {
            if let service = record.catalog.providers.first(where: { $0.id == "legacy-api" && $0.kind == "api" }) {
                try migrateLegacyKey(legacy, to: service)
            }
            return record.catalog
        }
        var catalog = Self()
        if legacy.isConfigured {
            let service = Service(id: "legacy-api", name: "API", kind: "api", enabled: true, baseURL: legacy.baseURL)
            try migrateLegacyKey(legacy, to: service)
            catalog.providers = [service]
            catalog.models = [Model(id: "legacy-model", providerId: service.id, model: legacy.model, supportsImages: legacy.supportsImages == true)]
            catalog.order = ["legacy-model"]
            try catalog.save(to: directory)
        }
        return catalog
    }
    func route() throws -> [(String, APIConfig)] {
        try order.compactMap { id in
            guard let m = models.first(where: { $0.id == id }), let p = providers.first(where: { $0.id == m.providerId }),
                  p.kind == "api", p.enabled else { return nil }
            var c = APIConfig(); c.baseURL = p.baseURL; c.model = m.model; c.apiKey = try Self.key(p); c.supportsImages = m.supportsImages
            return c.isConfigured ? (p.id, c) : nil
        }
    }
}
