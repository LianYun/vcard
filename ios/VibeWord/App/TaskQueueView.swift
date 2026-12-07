import SwiftUI

func aiStatusLabel(_ status: String) -> String {
    ["queued": "排队中", "running": "生成中", "paused": "已暂停", "review": "待审核", "done": "已结束", "failed": "失败", "cancelled": "已取消"][status] ?? status
}
struct TaskQueueView: View {
    @EnvironmentObject private var store: AppStore
    @AppStorage(AppLanguage.key, store: AppLanguage.defaults) private var interfaceLanguage = "system"
    var onViewCard: ((String) -> Void)? = nil
    @State private var filter = "review"
    @State private var search = ""
    @State private var clearing = false
    @State private var initialized = false
    private let categories = [("review", "待审核"), ("active", "进行中"), ("attention", "需处理"), ("finished", "已结束")]
    private func matches(_ task: AITask, _ category: String) -> Bool {
        switch category {
        case "review": return task.readyCount > 0
        case "active": return ["queued", "running"].contains(task.status)
        case "attention": return ["failed", "paused"].contains(task.status)
        default: return ["done", "cancelled"].contains(task.status) && task.readyCount == 0
        }
    }
    private var visible: [AITask] {
        store.tasks.filter { matches($0, filter) && (search.isEmpty || $0.word.localizedCaseInsensitiveContains(search) || $0.requirements.localizedCaseInsensitiveContains(search)) }
            .sorted { $0.enqueuedAt == $1.enqueuedAt ? $0.id < $1.id : $0.enqueuedAt > $1.enqueuedAt }
    }
    var body: some View {
        let _ = interfaceLanguage
        List {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(categories, id: \.0) { key, title in
                            Button { filter = key } label: {
                                Text(L(title) + " \(store.tasks.filter { matches($0, key) }.count)").fixedSize()
                            }.buttonStyle(.bordered).tint(filter == key ? .indigo : .secondary)
                                .accessibilityAddTraits(filter == key ? .isSelected : [])
                                .accessibilityIdentifier("tasks.filter.\(key)")
                        }
                    }
                }
                Text(L("生成结果需逐张审核，确认后才进入卡片库。")).font(.caption).foregroundStyle(.secondary)
                if filter == "active" { Text(L("切换页面后会继续生成。iOS 在应用进入后台后可能暂停网络任务；再次打开可继续或重试。")).font(.caption).foregroundStyle(.secondary) }
            }
            if let error = store.aiError { Section { Text(localizedMessage(error)).foregroundStyle(.red); Button(L("重新加载")) { Task { await store.loadAITasks() } } } }
            if visible.isEmpty {
                ContentUnavailableView(L(search.isEmpty ? "此状态下暂无任务" : "没有匹配的任务"), systemImage: "tray")
            }
            ForEach(visible) { task in
                NavigationLink {
                    AITaskDetail(taskID: task.id, draftID: task.drafts.first(where: { $0.status == "ready" })?.id ?? task.drafts.first?.id ?? "", onViewCard: onViewCard)
                } label: {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(alignment: .top) {
                            Text(task.word).font(.headline).lineLimit(2)
                            Spacer()
                            if task.status == "running" { ProgressView() }
                            Text(L(aiStatusLabel(task.status))).font(.caption).foregroundStyle(task.status == "failed" ? .orange : .secondary)
                        }
                        HStack {
                            Text(L("{0} 张待审核", "\(task.readyCount)"))
                            Spacer()
                            Text(Date(timeIntervalSince1970: task.enqueuedAt / 1000), style: .date)
                        }.font(.caption).foregroundStyle(.secondary)
                        if let error = task.error { Text(localizedMessage(error)).font(.caption).foregroundStyle(.orange).lineLimit(2) }
                    }.padding(.vertical, 6)
                }.accessibilityIdentifier("ai.task.\(task.id)")
            }
        }.navigationTitle(L("任务队列")).navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, prompt: L("搜索单词或任务…"))
        .onAppear {
            guard !initialized else { return }; initialized = true
            filter = categories.first(where: { category in store.tasks.contains { matches($0, category.0) } })?.0 ?? "review"
        }
        .toolbar {
            Menu { Button(L("清理已结束记录"), role: .destructive) { clearing = true } }
                label: { Image(systemName: "ellipsis.circle") }.accessibilityLabel(L("任务工具"))
        }
        .confirmationDialog(L("清理已结束记录"), isPresented: $clearing, titleVisibility: .visible) {
            Button(L("清理已结束记录"), role: .destructive) { Task { do { try await store.clearFinishedAI() } catch { store.error = error.localizedDescription } } }
            Button(L("取消"), role: .cancel) {}
        } message: { Text(L("已入库的卡片会保留。")) }
    }
}
struct AITaskDetail: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State var taskID: String
    @State var draftID: String
    var onViewCard: ((String) -> Void)? = nil
    @State private var busy = false
    @State private var error: String?
    @State private var editing: AIDraft?
    @State private var guidance = ""
    @State private var cardType: StudyCardType?
    @State private var regenerating = false
    @State private var deleting = false
    @State private var completed = false
    private func draftTitle(_ draft: AIDraft) -> String {
        if draft.direction == "replacement" { return "新版本" }
        if let type = draft.generation?.type, [.comparison, .pronunciation, .sentence].contains(type) { return type.label }
        return draft.direction == "cnToEn" ? "中 → 英" : "英 → 中"
    }
    @ViewBuilder
    private func generationDetails(_ generation: StudyGeneration, draft: AIDraft) -> some View {
        Text(L(generation.type.label)).font(.subheadline.bold())
        if generation.audioWarning == true { Text(L("原录音已保留，请核对其读音和当前考点。")).font(.caption) }
        if generation.imageFailed == true && draft.status == "ready" {
            Text(L("图片生成失败，文字草稿可审核。")).font(.caption)
            Button(L("重试配图")) { action { try await store.retryAIImage(taskID: taskID, draftID: draft.id) } }
        }
    }
    private var task: AITask? { store.tasks.first { $0.id == taskID } }
    private var draft: AIDraft? { task?.drafts.first { $0.id == draftID } }
    private var acceptedCards: [Card] {
        let ids = Set(task?.drafts.filter { $0.status == "accepted" }.map { $0.card.id } ?? [])
        return store.library.cards.filter { ids.contains($0.id) }
    }
    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let task {
                        Text(task.word).font(.title2.bold()).id("top")
                        Text(([L(aiStatusLabel(task.status))] + [task.model].compactMap { $0 }.filter { !$0.isEmpty }).joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
                        if let attempts = task.modelAttempts, !attempts.isEmpty {
                            DisclosureGroup("模型调用记录") {
                                ForEach(Array(attempts.enumerated()), id: \.offset) { _, attempt in
                                    Text(attempt.model + " · " + (attempt.error ?? "成功")).font(.caption)
                                }
                            }
                        }
                        if !task.requirements.isEmpty { DisclosureGroup(L("生成要求")) { Text(task.requirements) } }
                        if let warning = task.warning { Text(localizedMessage(warning)).foregroundStyle(.orange) }
                        if let error = task.error { Text(localizedMessage(error)).foregroundStyle(.red) }
                        taskActions(task)
                        if completed { completion }
                        if !task.drafts.isEmpty {
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack {
                                    ForEach(task.drafts) { item in
                                        Button {
                                            draftID = item.id; error = nil; guidance = ""; cardType = nil; regenerating = false
                                        } label: {
                                            VStack(alignment: .leading, spacing: 4) {
                                                Text(L(draftTitle(item)))
                                                Text(L(item.status == "ready" ? "待审核" : item.status == "accepted" ? "已入库" : "已丢弃")).font(.caption)
                                            }.padding(.vertical, 4)
                                        }.buttonStyle(.bordered).tint(draftID == item.id ? .indigo : .secondary)
                                            .accessibilityIdentifier("ai.draft.\(item.id)")
                                    }
                                }
                            }
                        }
                        if let draft {
                            if task.kind == "replacement", let original = task.expected {
                                DisclosureGroup(L("查看原卡片")) { MarkdownView(content: original.front); MarkdownView(content: original.back) }
                            }
                            Text(L("牌组") + " · " + store.library.deckPath(draft.card.deckId ?? "default")).font(.caption).foregroundStyle(.secondary)
                            if let tags = draft.card.tags, !tags.isEmpty { Text(tags.joined(separator: " · ")).font(.caption).foregroundStyle(.indigo) }
                            if let generation = draft.generation { generationDetails(generation, draft: draft) }
                            face("题面", content: draft.card.front)
                            face("答案", content: draft.card.back)
                            if let example = draft.card.example, !example.isEmpty { face("例句", content: example) }
                            if draft.status == "ready" {
                                if !store.library.decks.contains(where: { $0.id == (draft.card.deckId ?? "default") }) { Text(L("牌组不存在，请重新选择")).foregroundStyle(.red) }
                                Text(L(draft.direction == "replacement" && task.kind == "replacement" ? "确认后替换原卡，学习进度保留。" : "仅确认当前这张卡片，其他草稿继续等待审核。")).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    } else { ContentUnavailableView(L("任务已移除"), systemImage: "tray") }
                    if let error { Text(localizedMessage(error)).foregroundStyle(.red).accessibilityIdentifier("ai.error") }
                }.padding(20).frame(maxWidth: 680).frame(maxWidth: .infinity).disabled(busy)
            }
            .onChange(of: draftID) { _, _ in proxy.scrollTo("top", anchor: .top) }
            .onChange(of: completed) { _, value in if value { proxy.scrollTo("top", anchor: .top) } }
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle(L("审核卡片")).navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            if let task, let draft, draft.status == "ready" {
                ViewThatFits(in: .horizontal) {
                    HStack { secondaryActions(draft); confirmButton(task, draft) }
                    VStack { confirmButton(task, draft); secondaryActions(draft) }
                }.padding().background(.regularMaterial).disabled(busy)
            }
        }
        .sheet(item: $editing) { draft in AIDraftEditor(taskID: taskID, draft: draft) }
        .sheet(isPresented: $regenerating) {
            NavigationStack {
                Form {
                    StudyCardTypePicker(selection: $cardType)
                    TextField(L("生成要求"), text: $guidance, axis: .vertical).lineLimit(4...8)
                    if let error { Text(localizedMessage(error)).foregroundStyle(.red) }
                    Button(L("提交重新生成任务")) {
                        action { try await store.enqueueDraft(taskID: taskID, draftID: draftID, requirements: guidance, cardType: cardType); guidance = ""; cardType = nil; regenerating = false }
                    }.disabled(busy)
                }.navigationTitle(L("重新生成草稿"))
                    .toolbar { Button(L("关闭")) { regenerating = false }.disabled(busy) }
            }.interactiveDismissDisabled(busy)
        }
        .confirmationDialog(L("删除任务"), isPresented: $deleting, titleVisibility: .visible) {
            Button(L("删除任务"), role: .destructive) { action { try await store.deleteAITask(taskID); dismiss() } }
        } message: { Text(L("任务及其草稿将被移除，已入库的卡片会保留。此操作无法撤销。")) }
        .onChange(of: task?.drafts) { _, drafts in
            if draft == nil, let first = drafts?.first { draftID = first.id }
        }
    }
    private func taskActions(_ task: AITask) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if ["queued", "running"].contains(task.status) {
                HStack {
                    Button(L("停止")) { action { try await store.controlAI(task.id, status: "paused") } }
                    Button(L("取消生成")) { action { try await store.controlAI(task.id, status: "cancelled") } }
                }.buttonStyle(.bordered)
            }
            if ["failed", "paused", "cancelled"].contains(task.status) {
                Button(L(task.status == "paused" ? "继续" : "重试")) { action { try await store.controlAI(task.id, status: "queued") } }.buttonStyle(.borderedProminent)
                Button(L("删除任务"), role: .destructive) { deleting = true }.buttonStyle(.bordered)
            }
        }
    }
    private var completion: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(L("审核完成"), systemImage: "checkmark.circle.fill").font(.headline).foregroundStyle(.green)
            if let card = acceptedCards.first {
                if let onViewCard { Button(L("查看已入库卡片")) { onViewCard(card.id) } }
                else { NavigationLink(L("查看已入库卡片")) { ReadingView(route: ReadingRoute(id: card.id, ids: acceptedCards.map(\.id))) } }
            }
            if let next = store.tasks.first(where: { $0.id != taskID && $0.readyCount > 0 }), let first = next.drafts.first(where: { $0.status == "ready" }) {
                Button(L("下一个待审核任务")) { taskID = next.id; draftID = first.id; completed = false; error = nil }
            }
        }.padding().frame(maxWidth: .infinity, alignment: .leading).background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }
    private func secondaryActions(_ draft: AIDraft) -> some View {
        HStack {
            Button(L("编辑")) { editing = draft }.accessibilityIdentifier("ai.edit")
            Menu {
                Button(L("重新生成草稿")) { error = nil; regenerating = true }
                Button(L("丢弃草稿"), role: .destructive) { action(advance: true) { try await store.discardAI(taskID: taskID, draftID: draft.id) } }
            } label: { Label(L("更多"), systemImage: "ellipsis") }.accessibilityIdentifier("ai.more")
        }.buttonStyle(.bordered).fixedSize(horizontal: true, vertical: false)
    }
    private func confirmButton(_ task: AITask, _ draft: AIDraft) -> some View {
        Button { action(advance: true) { try await store.confirmAI(taskID: task.id, draftID: draft.id) } } label: {
            Text(L(busy ? "正在保存…" : draft.direction == "replacement" && task.kind == "replacement" ? "确认替换" : "入库当前卡")).frame(maxWidth: .infinity).padding(.vertical, 4)
        }.buttonStyle(.borderedProminent).disabled(!store.library.decks.contains { $0.id == (draft.card.deckId ?? "default") }).accessibilityIdentifier("ai.confirm")
    }
    private func face(_ title: String, content: String) -> some View {
        VStack(alignment: .leading, spacing: 10) { Text(L(title)).font(.caption).foregroundStyle(.secondary); MarkdownView(content: content) }
            .padding(18).frame(maxWidth: .infinity, alignment: .leading).background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }
    private func action(advance: Bool = false, _ work: @escaping () async throws -> Void) {
        guard !busy else { return }; busy = true; error = nil
        Task {
            defer { busy = false }
            do {
                try await work()
                if advance {
                    if let next = task?.drafts.first(where: { $0.status == "ready" }) { draftID = next.id }
                    else { completed = true }
                }
            } catch { self.error = error.localizedDescription }
        }
    }
}
struct AIDraftEditor: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    let taskID: String
    @State var draft: AIDraft
    @State private var original: AIDraft?
    @State private var tags = ""
    @State private var saving = false
    @State private var leaving = false
    @State private var preview = false
    @State private var error: String?
    private var dirty: Bool { original.map { $0 != draft || tags != ($0.card.tags ?? []).joined(separator: ", ") } ?? false }
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DeckPicker(selection: Binding(get: { draft.card.deckId ?? "default" }, set: { draft.card.deckId = $0 }))
                    TextField(L("标签（用逗号分隔，清空可移除）"), text: $tags)
                    Toggle(L("卡片预览"), isOn: $preview)
                    Text(L("保存草稿后仍需确认入库。")).font(.caption)
                }
                if preview {
                    Section(L("正面")) { MarkdownView(content: draft.card.front) }
                    Section(L("背面")) { MarkdownView(content: draft.card.back) }
                    if let example = draft.card.example, !example.isEmpty { Section(L("例句")) { MarkdownView(content: example) } }
                } else {
                    Section(L("正面")) { MarkdownEditor(text: $draft.card.front) }
                    Section(L("背面")) { MarkdownEditor(text: $draft.card.back) }
                    Section(L("例句")) { TextField(L("例句"), text: Binding(get: { draft.card.example ?? "" }, set: { draft.card.example = $0 }), axis: .vertical) }
                }
                if let error { Text(localizedMessage(error)).foregroundStyle(.red) }
            }.disabled(saving).navigationTitle(L("编辑草稿")).navigationBarTitleDisplayMode(.inline)
            .onAppear { if original == nil { original = draft; tags = (draft.card.tags ?? []).joined(separator: ", ") } }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L("取消")) { if dirty { leaving = true } else { dismiss() } }.disabled(saving) }
                ToolbarItem(placement: .confirmationAction) { Button(L("保存草稿")) {
                    guard !saving else { return }; saving = true
                    var edited = draft
                    edited.card.tags = Array(Set(tags.components(separatedBy: CharacterSet(charactersIn: ",，\n")).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })).sorted()
                    Task {
                        defer { saving = false }
                        do { try await store.saveAIDraft(taskID: taskID, draft: edited); dismiss() }
                        catch { self.error = error.localizedDescription }
                    }
                }.disabled(saving || !dirty) }
            }
            .interactiveDismissDisabled(dirty || saving)
            .confirmationDialog(L("尚有未保存的修改"), isPresented: $leaving, titleVisibility: .visible) { Button(L("放弃修改"), role: .destructive) { dismiss() }; Button(L("继续编辑"), role: .cancel) {} }
        }
    }
}
