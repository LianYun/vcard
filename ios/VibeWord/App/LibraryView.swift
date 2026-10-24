import SwiftUI
import UniformTypeIdentifiers

struct ReadingRoute: Identifiable {
    let id: String
    let ids: [String]
}

struct CardsView: View {
    @AppStorage(AppLanguage.key, store: AppLanguage.defaults) private var interfaceLanguage = "system"
    @EnvironmentObject private var store: AppStore
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Binding var highlighted: String?
    var onSettings: () -> Void
    private var deckMode: Bool { browseMode == 1 }
    @State private var browseMode = 0
    @State private var editingTag: String?
    @State private var tagName = ""
    @State private var renamingTag = false
    @State private var removingTag = false
    @State private var tagBusy = false
    @State private var exporting = false
    @State private var exportDocument = CardExportDocument()
    @State private var exportType = UTType.json
    @State private var studyingTags = false
    @State private var activeDeck: String?
    @State private var editingDeck: Deck?
    @State private var moving = false
    @State private var collecting = false
    @State private var deletingDeck = false
    @State private var deckBusy = false
    @State private var deckNotice = ""
    @State private var studyingDeck = false
    @State private var columns: NavigationSplitViewVisibility = .all
    @State private var query = ""
    @State private var filter = StudyFilter.all
    @State private var tag: String?
    @State private var sort = 0
    @State private var filters = false
    @State private var adding = false
    @State private var pendingSettings = false
    @State private var quick = false
    @State private var route: ReadingRoute?
    @State private var phoneReading = false
    @State private var selecting = false
    @State private var selected = Set<String>()
    @State private var deleting = false
    private var tags: [String] { Array(Set(store.library.cards.flatMap { $0.tags ?? [] })).sorted() }
    private var filtered: [Card] {
        let cards = store.library.cards.filter { card in
            store.library.inDeck(card, activeDeck) && filter.matches(card, library: store.library) &&
            (tag == nil || (tag == "" ? (card.tags ?? []).isEmpty : (card.tags ?? []).contains(tag!))) &&
            (query.isEmpty || "\(card.front)\n\(card.back)\n\(card.example ?? "")".localizedCaseInsensitiveContains(query))
        }
        return cards.sorted {
            if sort == 1 { return $0.front.localizedStandardCompare($1.front) == .orderedAscending }
            if $0.createdAt == $1.createdAt { return $0.id < $1.id }
            return ($0.createdAt ?? 0) > ($1.createdAt ?? 0)
        }
    }
    var body: some View {
        let _ = interfaceLanguage
        Group {
            if sizeClass == .regular {
                NavigationSplitView(columnVisibility: $columns) {
                    library
                } detail: {
                    if let route { ReadingView(route: route).id(route.id) }
                    else { ContentUnavailableView(L("选择一张卡片开始阅读"), systemImage: "book") }
                }.navigationSplitViewStyle(.balanced)
            } else {
                NavigationStack {
                    library.navigationDestination(isPresented: $phoneReading) {
                        if let route { ReadingView(route: route).id(route.id) }
                    }
                }
            }
        }
        .sheet(isPresented: $adding, onDismiss: {
            if pendingSettings { pendingSettings = false; onSettings() }
        }) {
            NavigationStack {
                AddView(initialDeckID: activeDeck ?? "default", initialTags: tag.map { $0.isEmpty ? [] : [$0] } ?? [], jump: { id in
                    adding = false
                    highlighted = id
                }, onSettings: { pendingSettings = true; adding = false })
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button(L("关闭")) { adding = false } } }
            }.modifier(StoreErrorAlert())
        }
        .sheet(item: $editingDeck) { deck in DeckEditorView(draft: deck) { saved in browseMode = 1; activeDeck = saved.id; resetDeckFilters() } }
        .sheet(isPresented: $moving) { MoveCardsView(ids: selected) { selected = []; selecting = false } }
        .sheet(isPresented: $collecting) { MoveCardsView(destination: activeDeck) { } }
        .fullScreenCover(isPresented: $studyingDeck) { NavigationStack { StudyView(exitTitle: "返回牌组") }.modifier(StoreErrorAlert()) }
        .onChange(of: store.deckToReveal) { _, id in
            if let id { browseMode = 1; activeDeck = store.library.decks.contains { $0.id == id } ? id : nil; resetDeckFilters(); store.deckToReveal = nil }
        }
        .onChange(of: store.library.decks) { _, decks in
            if let activeDeck, !decks.contains(where: { $0.id == activeDeck }) { self.activeDeck = nil; deckNotice = L("牌组已删除"); resetDeckFilters() }
        }
        .confirmationDialog(L("删除牌组（保留卡片）"), isPresented: $deletingDeck, titleVisibility: .visible) {
            Button(L("确认删除"), role: .destructive) {
                guard let activeDeck, !deckBusy else { return }; deckBusy = true
                Task { defer { deckBusy = false }; do { try await store.removeDeck(activeDeck); self.activeDeck = nil } catch { store.error = error.localizedDescription } }
            }
        } message: { Text(L("删除「{0}」后，直属卡片移至默认牌组，学习进度保留；子牌组提升一级。", store.library.decks.first { $0.id == activeDeck }?.name ?? "")) }
        .sheet(isPresented: $studyingTags) { NavigationStack { TagStudyView(initialScope: tag.map { StudyScope(tags: [$0]) }) } }
        .fileExporter(isPresented: $exporting, document: exportDocument, contentType: exportType, defaultFilename: exportType == .json ? "vibe-word-cards.json" : "vibe-word-cards.md") { result in
            if case .failure(let error) = result { store.error = error.localizedDescription }
        }
        .alert(L("重命名标签"), isPresented: $renamingTag) {
            TextField(L("标签"), text: $tagName)
            Button(L("取消"), role: .cancel) {}
            Button(L("保存")) { updateTag(tagName) }.disabled(tagName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || tagBusy)
        }
        .confirmationDialog(L("移除标签"), isPresented: $removingTag, titleVisibility: .visible) {
            Button(L("移除标签"), role: .destructive) { updateTag(nil) }.disabled(tagBusy)
        } message: { Text(L("仅从卡片移除此标签，卡片与学习进度会保留。")) }
        .sheet(isPresented: $filters) { filterSheet }
        .fullScreenCover(isPresented: $quick) { NavigationStack { QuickLearningView(cards: filtered) } }
        .onChange(of: highlighted) { _, id in
            guard let id else { return }
            browseMode = 0; activeDeck = nil; query = ""; tag = nil; filter = .all
            open(id, ids: store.library.cards.map(\.id)); highlighted = nil
        }
    }
    private var library: some View {
        List {
            if !selecting {
                Section {
                    NavigationLink { TaskQueueView() } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "tray.full.fill").foregroundStyle(.indigo)
                            VStack(alignment: .leading, spacing: 5) {
                                Text(L("任务队列")).font(.headline)
                                Text(taskSummary).font(.caption).foregroundStyle(.secondary)
                            }
                        }.padding(.vertical, 5)
                    }.accessibilityIdentifier("cards.tasks")
                }
            }
            Section {
                Picker(L("卡片库"), selection: Binding(get: { browseMode }, set: { browseMode = $0; activeDeck = nil; resetDeckFilters() })) {
                    Text(L("全部卡片")).tag(0); Text(L("牌组")).tag(1); Text(L("标签")).tag(2)
                }.pickerStyle(.segmented).accessibilityIdentifier("cards.browseMode")
                if browseMode == 1 { Button(L("新建牌组"), systemImage: "plus") { editingDeck = Deck(id: UUID().uuidString, name: "") } }
                if !deckNotice.isEmpty { Text(deckNotice).font(.caption) }
            }
            if browseMode == 2 && tag == nil && query.isEmpty {
                Section {
                    ForEach([""] + tags, id: \.self) { name in
                        Button { tag = name; query = "" } label: {
                            HStack {
                                Label(name.isEmpty ? L("未打标签") : name, systemImage: "tag")
                                Spacer()
                                Text("\(store.library.cards.filter { name.isEmpty ? ($0.tags ?? []).isEmpty : ($0.tags ?? []).contains(name) }.count)").foregroundStyle(.secondary)
                                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
                            }.padding(.vertical, 6)
                        }.tint(.primary)
                        .contextMenu {
                            if !name.isEmpty {
                                Button(L("重命名标签")) { editingTag = name; tagName = name; renamingTag = true }
                                Button(L("移除标签"), role: .destructive) { editingTag = name; removingTag = true }
                            }
                        }
                    }
                } header: { Text(L("按标签浏览")) }
                footer: { Text(L("长按标签可重命名或移除，卡片与学习进度会保留。")) }
            } else if deckMode && activeDeck == nil && query.isEmpty {
                Section { DeckTree { id in activeDeck = id; resetDeckFilters() } } header: { Text(L("按主题整理卡片，选择牌组开始学习。")) }
            } else {
            if deckMode, let activeDeck { deckHeader(activeDeck) }
            if browseMode == 2, let tag {
                Section {
                    Button(L("返回标签")) { self.tag = nil; query = ""; selected = []; selecting = false }
                    Text(tag.isEmpty ? L("未打标签") : tag).font(.title2.bold())
                    Button(L("按标签学习"), systemImage: "play.fill") {
                        studyingTags = true
                    }.disabled(store.saving)
                    if !tag.isEmpty {
                        Button(L("重命名标签")) { editingTag = tag; tagName = tag; renamingTag = true }
                        Button(L("移除标签"), role: .destructive) { editingTag = tag; removingTag = true }
                    }
                }
            }
            if !selecting {
                if let id = store.reading.cardID, let card = store.library.cards.first(where: { $0.id == id }) {
                    Button { open(id, ids: store.reading.ids) } label: {
                        Label {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(L("继续阅读")).font(.caption).foregroundStyle(.secondary)
                                Text(card.front).font(.headline).lineLimit(1).foregroundStyle(.primary)
                            }
                        } icon: { Image(systemName: "book.pages").foregroundStyle(.indigo) }
                    }.accessibilityIdentifier("cards.continueReading")
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach([StudyFilter.all, .marked, .recent], id: \.self) { value in
                            Button(L(value.rawValue)) { filter = value }
                                .buttonStyle(.bordered).tint(filter == value ? .indigo : .secondary)
                        }
                        Button(L("筛选"), systemImage: "line.3.horizontal.decrease") { filters = true }
                            .buttonStyle(.bordered).accessibilityIdentifier("cards.filters")
                    }
                }.listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 8, leading: 0, bottom: 8, trailing: 0))
                if tag != nil || activeDeck != nil || ![StudyFilter.all, .marked, .recent].contains(filter) {
                    HStack {
                        Text([L(filter.rawValue), activeDeck.map { store.library.deckPath($0) }, tag.map { $0.isEmpty ? L("未打标签") : $0 }].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        Button(L("清除筛选")) { filter = .all; tag = nil; activeDeck = nil }.font(.caption)
                    }
                }
            }
            Section {
                ForEach(filtered) { card in
                    Button {
                        if selecting {
                            if !selected.insert(card.id).inserted { selected.remove(card.id) }
                        } else { open(card.id, ids: filtered.map(\.id)) }
                    } label: {
                        HStack(spacing: 12) {
                            if selecting { Image(systemName: selected.contains(card.id) ? "checkmark.circle.fill" : "circle").foregroundStyle(.indigo) }
                            VStack(alignment: .leading, spacing: 7) {
                                Text(card.front.components(separatedBy: .newlines).first ?? card.front)
                                    .font(.headline).foregroundStyle(.primary).lineLimit(2)
                                Text(summary(card.back)).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                                HStack {
                                    if let tags = card.tags, !tags.isEmpty { Text(tags.prefix(2).joined(separator: " · ")).lineLimit(1) }
                                    Spacer()
                                    if store.library.controls[card.id]?.marked == true { Image(systemName: "bookmark.fill") }
                                    Text(L(store.library.controls[card.id]?.suspended == true ? "已暂停" : StudyEngine.isNew(store.library.progress[card.id]) ? "新卡" : "已学"))
                                }.font(.caption).foregroundStyle(.secondary)
                            }
                            if !selecting { Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary) }
                        }.padding(.vertical, 8).contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityIdentifier("library.card.\(card.id)")
                }
                if filtered.isEmpty {
                    ContentUnavailableView(L(store.library.cards.isEmpty ? "还没有卡片" : "没有匹配的卡片"), systemImage: "books.vertical", description: Text(L("添加内容或调整筛选，开始阅读。")))
                    if store.library.cards.isEmpty { Button(L("添加卡片")) { adding = true } }
                    else { Button(L("清除筛选")) { query = ""; filter = .all; tag = nil } }
                }
            } header: { Text(L("共 {0} 张卡片", "\(filtered.count)")) }
            }
        }
        .navigationTitle(L("卡片"))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, prompt: L("搜索单词、释义、例句"))
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if selecting {
                    Button(L("完成")) { selecting = false; selected = [] }
                } else {
                    Menu {
                        Button(L("翻卡浏览")) { quick = true }.disabled(filtered.isEmpty).accessibilityIdentifier("cards.quickLearning")
                        Button(L("选择卡片")) { selecting = true }
                        Menu(L("导出当前列表")) {
                            Button("JSON") { prepareExport(markdown: false) }
                            Button("Markdown · Obsidian") { prepareExport(markdown: true) }
                        }.disabled(filtered.isEmpty)
                        Button(L("按标签学习")) { studyingTags = true }
                        Button(L("设置"), action: onSettings)
                    } label: { Image(systemName: "ellipsis.circle") }.accessibilityLabel(L("卡片工具"))
                    Button(L("添加"), systemImage: "plus") { adding = true }.accessibilityIdentifier("cards.add")
                }
            }
        }
        .safeAreaInset(edge: .bottom) {
            if selecting {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 16) {
                        Text(L("已选 {0} 张", "\(selected.count)")).font(.caption)
                        Button(L("全选当前结果")) { selected = Set(filtered.map(\.id)) }
                        Button(L("移动卡片")) { moving = true }.disabled(selected.isEmpty)
                        Menu(L("导出")) {
                            Button("JSON") { prepareExport(markdown: false) }
                            Button("Markdown · Obsidian") { prepareExport(markdown: true) }
                        }.disabled(selected.isEmpty)
                        Button(L("删除"), role: .destructive) { deleting = true }.disabled(selected.isEmpty)
                    }.fixedSize(horizontal: true, vertical: false).padding()
                }.background(.regularMaterial)
            }
        }
        .confirmationDialog(L("删除卡片及其学习进度？"), isPresented: $deleting, titleVisibility: .visible) {
            Button(L("删除"), role: .destructive) {
                Task { await store.delete(store.library.cards.filter { selected.contains($0.id) }); selected = []; selecting = false }
            }
        }
    }
    private var taskSummary: String {
        let ready = store.tasks.reduce(0) { $0 + $1.readyCount }
        let active = store.tasks.filter { ["queued", "running"].contains($0.status) }.count
        let attention = store.tasks.filter { ["failed", "paused"].contains($0.status) }.count
        var parts: [String] = []
        if ready > 0 { parts.append(L("{0} 张待审核", "\(ready)")) }
        if active > 0 { parts.append(L("{0} 个进行中", "\(active)")) }
        if attention > 0 { parts.append(L("{0} 个需处理", "\(attention)")) }
        return parts.isEmpty ? L("查看进度与审核") : parts.joined(separator: " · ")
    }
    private func updateTag(_ name: String?) {
        guard let old = editingTag, !tagBusy else { return }; tagBusy = true
        Task {
            defer { tagBusy = false }
            do {
                try await store.renameTag(old, to: name)
                if tag == old { tag = name?.trimmingCharacters(in: .whitespacesAndNewlines) }
            } catch { store.error = error.localizedDescription }
        }
    }
    private func prepareExport(markdown: Bool) {
        let cards = selecting ? store.library.cards.filter { selected.contains($0.id) } : filtered
        do {
            if markdown {
                let text = CardFile(cards: cards).obsidianMarkdown
                exportDocument = CardExportDocument(data: Data(text.utf8)); exportType = UTType(filenameExtension: "md") ?? .plainText
            } else {
                exportDocument = CardExportDocument(data: try OpenFormat.encode(CardFile(cards: cards))); exportType = .json
            }
            exporting = true
        } catch { store.error = error.localizedDescription }
    }
    private func resetDeckFilters() { query = ""; tag = nil; filter = .all; selected = []; selecting = false; route = nil }
    private func deckHeader(_ id: String) -> some View {
        Section {
            Button(L("‹ 返回牌组")) { activeDeck = nil; resetDeckFilters() }
            Text(store.library.deckPath(id)).font(.title2).bold()
            Text(L("{0} 张 · 今日可学 {1}", "\(store.library.cards.filter { store.library.inDeck($0, id) }.count)", "\(store.deckStudyCount(id))")).font(.caption)
            Text(L("包含子牌组 · 学习使用整个牌组，浏览筛选不影响学习范围")).font(.caption).foregroundStyle(.secondary)
            Button(L(store.deckStudyCount(id) > 0 ? "开始学习" : "今日已完成"), systemImage: "play.fill") {
                Task { if await store.startSession(scope: StudyScope(), deckId: id) { studyingDeck = true } }
            }.disabled(store.deckStudyCount(id) == 0 || store.saving)
            Button(L("添加卡片"), systemImage: "plus") { adding = true }
            Button(L("从现有卡片移入")) { collecting = true }
            DisclosureGroup(L("管理牌组")) {
                Button(L("编辑牌组")) { editingDeck = store.library.decks.first { $0.id == id } }
                Button(L("新建子牌组")) { var deck = Deck(id: UUID().uuidString, name: ""); deck.parentId = id; editingDeck = deck }
                if id != "default" { Button(L("删除牌组（保留卡片）"), role: .destructive) { deletingDeck = true } }
            }.disabled(deckBusy)
            ForEach(store.library.decks.filter { $0.parentId == id }) { child in
                Button(child.name, systemImage: "folder") { activeDeck = child.id; resetDeckFilters() }
            }
            if !store.library.cards.contains(where: { store.library.inDeck($0, id) }) { Text(L("这个牌组还没有卡片，添加新卡片或从卡片库移入。")).font(.caption) }
        }
    }
    private var filterSheet: some View {
        NavigationStack {
            Form {
                Picker(L("牌组"), selection: $activeDeck) {
                    Text(L("全部牌组")).tag(String?.none)
                    ForEach(store.library.decks) { deck in Text(store.library.deckPath(deck.id)).tag(String?.some(deck.id)) }
                }
                Picker(L("卡片状态"), selection: $filter) { ForEach(StudyFilter.allCases, id: \.self) { Text(L($0.rawValue)).tag($0) } }
                Picker(L("按标签筛选"), selection: $tag) {
                    Text(L("全部卡片")).tag(String?.none)
                    Text(L("未打标签")).tag(String?.some(""))
                    ForEach(tags, id: \.self) { Text($0).tag(String?.some($0)) }
                }.accessibilityIdentifier("cards.tagFilter")
                Picker(L("排序"), selection: $sort) {
                    Text(L("最近添加")).tag(0); Text(L("按标题排序")).tag(1)
                }
            }.navigationTitle(L("筛选")).navigationBarTitleDisplayMode(.inline)
                .toolbar { Button(L("完成")) { filters = false } }
        }.presentationDetents([.medium, .large])
    }
    private func open(_ id: String, ids: [String]) { route = ReadingRoute(id: id, ids: ids); phoneReading = true }
    private func summary(_ text: String) -> String {
        text.components(separatedBy: .newlines).filter { !$0.hasPrefix("![") && !$0.trimmingCharacters(in: .whitespaces).isEmpty }
            .prefix(2).joined(separator: " ").replacingOccurrences(of: "#", with: "").replacingOccurrences(of: "**", with: "")
    }
}

struct CardExportDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json, .plainText, UTType(filenameExtension: "md") ?? .plainText] }
    var data = Data()
    init(data: Data = Data()) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}
