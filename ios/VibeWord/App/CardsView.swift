import SwiftUI

struct HeatmapView: View {
    @AppStorage(AppLanguage.key, store: AppLanguage.defaults) private var interfaceLanguage = "system"
    let stats: [String: DailyStat]
    @State private var selected: String?
    private var first: String { Day.adding(-(Day.calendar.component(.weekday, from: Date()) - 1) - 25 * 7, to: Day.key()) }
    private var recent: [DailyStat] { stats.filter { $0.key >= first && $0.key <= Day.key() }.map(\.value) }
    private var streak: Int {
        var n = 0
        while Day.adding(-n, to: Day.key()) >= first && (stats[Day.adding(-n, to: Day.key())]?.total ?? 0) > 0 { n += 1 }
        return n
    }
    var body: some View {
        // Register the preference read so existing screens refresh without losing view state.
        let _ = interfaceLanguage
        VStack(alignment: .leading, spacing: 12) {
            Text(L("学习记录")).font(.headline)
            Text(L("连续 {0} 天 · 累计 {1} 天\n复习 {2} · 新增 {3}", "\(streak)", "\(recent.filter { $0.total > 0 }.count)", "\(recent.reduce(0) { $0 + $1.reviewed })", "\(recent.reduce(0) { $0 + $1.added })"))
                .font(.caption).foregroundStyle(.secondary)
            ScrollView(.horizontal) {
                HStack(spacing: 3) {
                    ForEach(0..<26) { week in
                        VStack(spacing: 3) {
                            ForEach(0..<7) { day in
                                let key = Day.adding(week * 7 + day, to: first)
                                let count = stats[key]?.total ?? 0
                                Button { selected = key } label: {
                                    RoundedRectangle(cornerRadius: 2).fill(color(count)).frame(width: 11, height: 11)
                                }.buttonStyle(.plain).opacity(key > Day.key() ? 0 : 1)
                                    .disabled(key > Day.key()).accessibilityLabel(L("{0}，{1} 次活动", "\(key)", "\(count)"))
                            }
                        }
                    }
                }
            }
            if let selected { Text(L("{0} · 复习 {1} · 新增 {2}", "\(selected)", "\(stats[selected]?.reviewed ?? 0)", "\(stats[selected]?.added ?? 0)")).font(.caption) }
        }.padding(.vertical, 8)
    }
    private func color(_ n: Int) -> Color { n == 0 ? Color.gray.opacity(0.15) : Color.green.opacity(n <= 2 ? 0.3 : n <= 5 ? 0.5 : n <= 9 ? 0.75 : 1) }
}

// Local presentation state only: no calls to AppStore.startSession, review, or persistence.
struct QuickLearningView: View {
    @EnvironmentObject private var store: AppStore
    @State private var filter = StudyFilter.all
    @State private var limit = 20
    let cards: [Card]
    var title = "翻卡浏览"
    var exitTitle = "返回我的卡片"
    var fixedFilter: StudyFilter? = nil
    @Environment(\.dismiss) private var dismiss
    @State private var all = true
    @State private var selected = Set<String>()
    @State private var session: [Card]?
    @State private var index = 0
    @State private var flipped = false
    private var tags: [String] { Array(Set(cards.flatMap { $0.tags ?? [] })).sorted() }
    private var matching: [Card] {
        cards.filter { card in (all || selected.contains { tag in
            tag.isEmpty ? (card.tags ?? []).isEmpty : (card.tags ?? []).contains(tag)
        }) && (fixedFilter ?? filter).matches(card, library: store.library) }
    }
    var body: some View {
        Group {
            if let session {
                VStack(spacing: 16) {
                    Text("\(index + 1) / \(session.count)").monospacedDigit()
                        .accessibilityIdentifier("quick.position")
                    GeometryReader { geometry in
                        TabView(selection: $index) {
                            ForEach(session.indices, id: \.self) { position in
                                ScrollView {
                                    StudyCardFace(card: session[position], flipped: position == index && flipped, minHeight: geometry.size.height)
                                        .contentShape(Rectangle())
                                        .onTapGesture { flipped.toggle() }
                                        .accessibilityAction { flipped.toggle() }
                                        .accessibilityIdentifier("quick.card")
                                        .accessibilityValue(position == index && flipped ? session[position].back : session[position].front)
                                }.tag(position)
                            }
                        }
                        .tabViewStyle(.page(indexDisplayMode: .never))
                        .onChange(of: index) { _, _ in flipped = false }
                    }
                    Text(L("点击卡片翻面，左右滑动切换卡片")).font(.footnote).foregroundStyle(.secondary)
                    Text(L("不记录掌握程度，不影响学习进度和每日额度")).font(.caption).foregroundStyle(.secondary)
                }.padding(20)
                    .accessibilityAction(named: Text(L("上一张"))) { move(-1) }
                    .accessibilityAction(named: Text(L("下一张"))) { move(1) }
            } else {
                Form {
                    Section {
                        if let fixedFilter { Text(L(fixedFilter.rawValue)) }
                        else { Picker(L("专项范围"), selection: $filter) { ForEach(StudyFilter.allCases.filter { $0 != .suspended }, id: \.self) { Text(L($0.rawValue)).tag($0) } } }
                        Picker(L("每轮数量"), selection: $limit) { ForEach([10,20,50], id: \.self) { Text("\($0)").tag($0) } }
                    }
                    Section {
                        Toggle(L("全部卡片"), isOn: Binding(get: { all }, set: { all = $0; selected.removeAll() }))
                        ForEach([""] + tags, id: \.self) { tag in
                            Toggle(tag.isEmpty ? L("未打标签") : tag, isOn: Binding(
                                get: { !all && selected.contains(tag) },
                                set: { enabled in all = false; if enabled { selected.insert(tag) } else { selected.remove(tag) } }
                            ))
                        }
                    } header: { Text(L("选择学习范围")) }
                    footer: { Text(L("可多选标签，包含任一所选标签的卡片都会加入")) }
                    Section {
                        Text(L("共 {0} 张卡片", "\(matching.count)"))
                        Text(L("不记录掌握程度，不影响学习进度和每日额度")).font(.caption).foregroundStyle(.secondary)
                        if matching.isEmpty { Text(L(fixedFilter == .forgotten && all ? "最近没有遗忘记录。" : "没有匹配的卡片")).foregroundStyle(.secondary) }
                        Button(L("开始快速学习")) { session = Array(shuffleStudyCards(matching).prefix(limit)); index = 0; flipped = false }
                            .disabled(matching.isEmpty).accessibilityIdentifier("quick.start")
                    }
                }
            }
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle(L(title)).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { Button(L(exitTitle)) { dismiss() } }
            ToolbarItem(placement: .topBarTrailing) {
                if session != nil { Button(L("重新选择标签")) { session = nil; flipped = false } }
            }
        }
    }
    private func move(_ delta: Int) {
        guard let session, session.indices.contains(index + delta) else { return }
        index += delta; flipped = false
    }
}

struct StudyCenterView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var days = 1
    @State private var replacing = false
    var section = 0
    @State private var studying = false
    @State private var backups: [String] = []
    @State private var restore: String?
    @State private var restoreCount = 0
    private var future: [Card] { StudyEngine.ahead(cards: store.library.cards, progress: store.library.progress, controls: store.library.controls, days: days) }
    private var reviews: [ReviewRecord] { store.library.reviews.filter { !$0.undone && $0.day >= Day.adding(-6, to: Day.key()) } }
    var body: some View {
        List {
            if section == 0 { aheadSection }
            if section == 1 { statsSection }
            if section == 2 { backupSection }
        }
        .navigationTitle(L(section == 0 ? "提前复习" : section == 1 ? "学习记录" : "备份与恢复")).navigationBarTitleDisplayMode(.inline)
        .toolbar { Button(L("关闭")) { dismiss() } }
        .onAppear { loadBackups() }
        .confirmationDialog(L("开始新的复习？"), isPresented: $replacing, titleVisibility: .visible) {
            Button(L("开始新的复习")) { beginAhead() }
        } message: { Text(L("已保存的评分会保留，当前未完成队列将重新安排。")) }
        .fullScreenCover(isPresented: $studying) { NavigationStack { StudyView() }.environmentObject(store) }
        .alert(L("确认恢复"), isPresented: Binding(get: { restore != nil }, set: { if !$0 { restore = nil } })) {
            Button(L("取消"), role: .cancel) { restore = nil }
            Button(L("备份当前数据并恢复"), role: .destructive) { Task {
                if let name = restore {
                    do { _ = try await store.persistence.perform { try $0.append([$0.restoreEvent(name)]) }; store.queue = []; store.lastReviewID = nil; store.persistSession(); loadBackups() }
                    catch { store.error = error.localizedDescription }
                }
                restore = nil
             } }
        } message: { Text("\(restoreCount) \(L("张卡片"))\n\(L("当前数据将回到此备份。Mac 和 iPhone 的恢复会同步到其他设备，请先同步所有设备，再恢复。"))") }
    }
    private var aheadSection: some View {
        Section {
            Text(L("提前学一点，为接下来留出时间")).font(.headline)
            Text(L("学习明天起未来 1–5 天到期的已学卡片，不占新卡额度。评分计入正式复习，按今天更新排程。")).font(.footnote).foregroundStyle(.secondary)
            Picker(L("提前学习天数"), selection: $days) { ForEach(1...5, id: \.self) { Text("\($0) \(L("天"))").tag($0) } }.pickerStyle(.segmented)
            Text("\(Day.adding(1, to: Day.key())) — \(Day.adding(days, to: Day.key()))").font(.caption).foregroundStyle(.secondary)
            Text("\(future.count) \(L("张可提前学习"))").font(.title2.bold()).foregroundStyle(.indigo)
            Button(L("开始提前学习")) { if store.queue.isEmpty { beginAhead() } else { replacing = true } }.buttonStyle(.borderedProminent).disabled(future.isEmpty)
            if future.isEmpty { Text(L("这个时间范围内没有待复习卡片，可以换一个天数。")).foregroundStyle(.secondary) }
            ForEach(Array(future.prefix(5))) { card in HStack { Text(card.front).lineLimit(1); Spacer(); Text(store.library.progress[card.id]?.due ?? "").font(.caption) } }
        }
    }
    private var statsSection: some View {
        Section {
            HeatmapView(stats: store.library.stats)
            let today = reviews.filter { $0.day == Day.key() }
            LabeledContent(L("今日学习张数"), value: "\(Set(today.map(\.cardId)).count)")
            LabeledContent(L("今日评分次数"), value: "\(today.count)")
            LabeledContent(L("近 7 天遗忘率"), value: reviews.isEmpty ? "—" : "\(Int(Double(reviews.filter { $0.quality < 3 }.count) / Double(reviews.count) * 100))%")
            Text(L("评分明细从本次升级起记录；旧版累计活动仍保留在学习记录中。")).font(.caption).foregroundStyle(.secondary)
            ForEach(ReviewGrade.allCases, id: \.rawValue) { grade in LabeledContent(grade.title, value: "\(reviews.filter { $0.quality == grade.rawValue }.count)") }
            Text(L("未来 7 天到期")).font(.headline)
            ForEach(1...7, id: \.self) { offset in
                let day = Day.adding(offset, to: Day.key())
                let count = store.library.cards.filter { (store.library.controls[$0.id]?.available(on: day) ?? true) && store.library.progress[$0.id]?.lastReviewedAt != nil && store.library.progress[$0.id]?.due == day }.count
                HStack { Text(String(day.suffix(5))); ProgressView(value: Double(count), total: Double(max(1,store.library.cards.count))); Text("\(count)") }
            }
            Text(L("根据当前排程汇总，后续评分会改变到期量。")).font(.caption).foregroundStyle(.secondary)
            Text(L("最近反复忘记的卡片")).font(.headline)
            ForEach(store.library.cards.filter { StudyFilter.forgotten.matches($0, library: store.library) }.prefix(10)) { card in
                LabeledContent(card.front, value: "\(reviews.filter { $0.cardId == card.id && $0.quality < 3 }.count) \(L("次"))")
            }
        }
    }
    private var backupSection: some View {
        Section {
            Text(L("自动保留最近 14 个有学习活动日期的备份。备份在本机，包含学习记录与配置；恢复前会再保存当前版本。")).font(.footnote).foregroundStyle(.secondary)
            Button(L("立即备份")) {
                Task { do { _ = try await store.persistence.createBackup(); loadBackups() }
                catch { store.error = error.localizedDescription } }
            }
            ForEach(backups, id: \.self) { name in
                Button {
                    Task { do {
                        restoreCount = try await store.persistence.perform { Library(events: try $0.backupEvents(name)).cards.count }; restore = name
                    } catch { store.error = error.localizedDescription } }
                } label: { VStack(alignment: .leading) { Text(name).font(.caption).lineLimit(2); Text(L("预览并恢复")) } }
            }
            if backups.isEmpty { Text(L("尚无备份。")) }
        }
    }
    private func beginAhead() { Task { if await store.startSession(ahead: days) { studying = true } } }
    private func loadBackups() {
        Task { do { backups = try await store.persistence.perform { try $0.backupFiles().map(\.lastPathComponent) } }
        catch { store.error = error.localizedDescription } }
    }
}

/// Shared by saved defaults and the temporary study filter.
struct StudyTagSelector: View {
    let cards: [Card]
    @Binding var selection: [String]
    @State private var query = ""
    private var tags: [String] { Array(Set([""] + cards.flatMap { $0.tags ?? [] } + selection)).sorted() }
    var body: some View {
        TextField(L("搜索标签"), text: $query).accessibilityIdentifier("tags.search")
        ForEach(tags.filter { query.isEmpty || ($0.isEmpty ? L("未打标签") : $0).localizedCaseInsensitiveContains(query) }, id: \.self) { tag in
            Toggle(isOn: Binding(get: { selection.contains(tag) }, set: { checked in
                selection = StudyScope(tags: checked ? selection + [tag] : selection.filter { $0 != tag }).tags ?? []
            })) {
                HStack {
                    Text(tag.isEmpty ? L("未打标签") : tag)
                    Spacer()
                    Text("\(cards.filter(StudyScope(tags: [tag]).matches).count)").foregroundStyle(.secondary)
                }
            }.accessibilityIdentifier("tags.option.\(tag.isEmpty ? "untagged" : tag)")
        }
        Text(L("匹配任意一个所选标签即可，同一卡片只学习一次。"))
            .font(.caption).foregroundStyle(.secondary)
        Text(L("已选择 {0} 个标签，包含 {1} 张卡片", "\(selection.count)", "\(cards.filter(StudyScope(tags: selection).matches).count)"))
            .font(.subheadline).accessibilityIdentifier("tags.summary")
        if !selection.isEmpty { Button(L("清空")) { selection = [] }.accessibilityIdentifier("tags.clear") }
        else { Text(L("请至少选择一个标签")).font(.caption).foregroundStyle(.secondary) }
    }
}

struct TagStudyView: View {
    var initialScope: StudyScope? = nil
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var scope = StudyScope()
    @State private var initialized = false
    @State private var studying = false
    @State private var saveDefault = false
    @State private var replacing = false
    var body: some View {
        let preview = StudySelection.make(library: store.library, scope: scope)
        let count = preview.reviews.count + preview.fresh.count
        Form {
            Section {
                CompositeScopeEditor(scope: $scope, library: store.library, limit: store.library.newCardsPerDay)
                Toggle(L("设为默认范围"), isOn: $saveDefault)
            } footer: { Text(L(saveDefault ? "开始后将保存为默认学习范围。" : "仅用于本次学习，不修改默认学习范围。")) }
            Section {
                Text(L("本次可学：待复习 {0} 张 · 新卡 {1} 张", "\(preview.reviews.count)", "\(preview.fresh.count)"))
                    .accessibilityIdentifier("tags.preview")
                Text(L("今日新卡剩余额度：{0} 张", "\(preview.budget)"))
                if count == 0 { Text(L(!scope.isValid ? "请补全学习范围" : preview.emptyReason)).foregroundStyle(.secondary) }
                Button(L("开始学习 · {0} 张", "\(count)")) {
                    if store.queue.isEmpty { start() } else { replacing = true }
                }.disabled(count == 0).accessibilityIdentifier("tags.start")
            }
        }
        .navigationTitle(L("本次复习范围")).navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button(L("关闭")) { dismiss() } } }
        .onAppear {
            if !initialized { scope = initialScope ?? store.library.studyScope; initialized = true }
        }
        .confirmationDialog(L("开始新的复习？"), isPresented: $replacing, titleVisibility: .visible) {
            Button(L("开始新的复习")) { start() }
        } message: { Text(L("已保存的评分会保留，当前未完成队列将重新安排。")) }
        .fullScreenCover(isPresented: $studying) {
            NavigationStack { StudyView(exitTitle: "返回复习范围") }
                .environmentObject(store)
                .alert(L("操作未完成"), isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })) {
                    Button(L("知道了")) { store.error = nil }
                } message: { Text(localizedMessage(store.error ?? "")) }
        }
        .alert(L("操作未完成"), isPresented: Binding(get: { !studying && store.error != nil }, set: { if !$0 { store.error = nil } })) {
            Button(L("知道了")) { store.error = nil }
        } message: { Text(localizedMessage(store.error ?? "")) }
    }
    private func start() { Task {
        if saveDefault {
            var event = SyncEvent(kind: .studyConfig, limit: store.library.newCardsPerDay)
            event.studyScope = scope
            guard await store.save([event]) else { return }
        }
        if await store.startSession(scope: scope) { studying = true }
    } }

}

struct LearningCalendarView: View {
    @EnvironmentObject private var store: AppStore
    @State private var month = String(Day.key().prefix(7))
    @State private var selected = Day.key()
    private var first: String { month + "-01" }
    private var firstDate: Date { Day.calendar.date(from: DateComponents(year: Int(month.prefix(4)), month: Int(month.suffix(2)), day: 1))! }
    private var days: [String] {
        let offset = (Day.calendar.component(.weekday, from: firstDate) + 5) % 7
        let count = Day.calendar.range(of: .day, in: .month, for: firstDate)!.count
        return (0..<((offset + count + 6) / 7 * 7)).map { Day.adding($0 - offset, to: first) }
    }
    private var forecast: [String: [Card]] {
        StudyCalendar.forecast(cards: store.library.cards, progress: store.library.progress, controls: store.library.controls, today: Day.key())
    }
    var body: some View {
        let planned = forecast
        let today = Day.key()
        let recentStart = Day.adding(-6, to: today)
        let recent = store.library.reviews.filter { !$0.undone && $0.day >= recentStart && $0.day <= today }
        let todayReviews = recent.filter { $0.day == today }
        let stats = store.library.stats.filter { $0.key.hasPrefix(month) && $0.key <= today }
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack {
                    Button { move(-1) } label: { Image(systemName: "chevron.left") }.accessibilityLabel(L("上个月"))
                    Spacer()
                    Text(firstDate, format: .dateTime.year().month(.wide)).font(.headline)
                    Spacer()
                    Button { move(1) } label: { Image(systemName: "chevron.right") }.accessibilityLabel(L("下个月"))
                }.buttonStyle(.bordered)
                Button(L("回到今天")) { month = String(Day.key().prefix(7)); selected = Day.key() }
                overviewPanel {
                    Text(L("月度概览")).font(.headline)
                    HStack(alignment: .top) {
                        metric("学习天数", stats.values.filter { $0.reviewed > 0 }.count)
                        metric("复习次数", stats.values.reduce(0) { $0 + $1.reviewed })
                        metric("待复习", planned.filter { $0.key.hasPrefix(month) }.values.reduce(0) { $0 + $1.count })
                    }
                }
                overviewPanel {
                    Text(L("今天") + " · " + today).font(.headline)
                    HStack(alignment: .top) {
                        metric("学习卡片", Set(todayReviews.map(\.cardId)).count)
                        metric("评分次数", todayReviews.count)
                        metric("待复习", planned[today]?.count ?? 0)
                    }
                }
                overviewPanel {
                    Text(L("近 7 天评分分布")).font(.headline)
                    Text(recentStart + " – " + today).font(.caption).foregroundStyle(.secondary)
                    HStack(alignment: .firstTextBaseline) {
                        Text(recent.isEmpty ? "—" : "\(Int((Double(recent.filter { $0.quality < 3 }.count) / Double(recent.count) * 100).rounded()))%")
                            .font(.title2.bold()).monospacedDigit()
                        Text(L("遗忘率")).font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        Text(L("共 {0} 次评分", "\(recent.count)")).font(.caption).foregroundStyle(.secondary)
                    }
                    ForEach(ReviewGrade.allCases, id: \.rawValue) { grade in
                        let count = recent.filter { $0.quality == grade.rawValue }.count
                        HStack(spacing: 12) {
                            Text(grade.title).font(.caption).frame(minWidth: 40, alignment: .leading)
                            ProgressView(value: Double(count), total: Double(max(1, recent.count))).tint(.indigo)
                            Text("\(count)").font(.caption.bold()).monospacedDigit().frame(minWidth: 24, alignment: .trailing)
                        }
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(grade.title + " · " + L("共 {0} 次评分", "\(count)"))
                    }
                    Text(L("评分统计基于已保存的明细；早期记录仅计入日历累计次数。"))
                        .font(.caption).foregroundStyle(.secondary)
                }
                HStack {
                    Text(L("月历")).font(.headline)
                    Spacer()
                    Text(L("周一开始")).font(.caption).foregroundStyle(.secondary)
                }
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 7), spacing: 8) {
                    ForEach(["一", "二", "三", "四", "五", "六", "日"], id: \.self) { Text(L("周" + $0)).font(.caption).foregroundStyle(.secondary) }
                    ForEach(days, id: \.self) { day in
                        calendarDay(day, due: planned[day]?.count ?? 0, today: today)
                    }
                }
                HStack { Label(L("实际复习 · 次"), systemImage: "circle.fill").foregroundStyle(.green); Label(L("预计到期 · 张"), systemImage: "circle.fill").foregroundStyle(.indigo) }.font(.caption)
                VStack(alignment: .leading, spacing: 16) {
                    Text(selected).font(.headline).monospacedDigit()
                    HStack(alignment: .top, spacing: 16) {
                        dayMetric("复习次数", store.library.stats[selected]?.reviewed ?? 0, color: .green)
                        dayMetric("待复习", planned[selected]?.count ?? 0, color: .indigo)
                    }
                    Divider()
                    NavigationLink { StudyCenterView(section: 1) } label: {
                        HStack {
                            Text(L("查看详情")).font(.subheadline.weight(.medium))
                            Spacer()
                            Image(systemName: "chevron.right").font(.caption.weight(.semibold))
                        }.foregroundStyle(.indigo).frame(minHeight: 32)
                            .contentShape(Rectangle())
                    }.buttonStyle(.plain)
                }
                .padding(16)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))

                let cards = planned[selected] ?? []
                if !cards.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(L("待复习")).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                        LazyVStack(spacing: 0) {
                            ForEach(cards) { card in
                                NavigationLink { ReadingView(route: ReadingRoute(id: card.id, ids: cards.map(\.id))) } label: {
                                    HStack(spacing: 12) {
                                        Text(card.front)
                                            .font(.body)
                                            .foregroundStyle(.primary)
                                            .multilineTextAlignment(.leading)
                                            .lineLimit(3)
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                        Image(systemName: "chevron.right")
                                            .font(.caption.weight(.semibold))
                                            .foregroundStyle(.tertiary)
                                    }
                                    .padding(.horizontal, 16).padding(.vertical, 14)
                                    .frame(minHeight: 52)
                                    .contentShape(Rectangle())
                                }.buttonStyle(.plain)
                                if card.id != cards.last?.id {
                                    Divider().padding(.leading, 16)
                                }
                            }
                        }
                        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
                    }
                }
            }.padding(20)
        }.background(Color(.systemGroupedBackground)).navigationTitle(L("学习日历")).navigationBarTitleDisplayMode(.inline)
    }
    private func calendarDay(_ day: String, due: Int, today: String) -> some View {
        let reviewed = store.library.stats[day]?.reviewed ?? 0
        let reviewLabel = L("{0} · 复习 {1}", day, "\(reviewed)")
        let dueLabel = L("待复习") + " \(due)"
        let todayLabel = day == today ? " · " + L("今天") : ""
        return Button { selected = day } label: {
            VStack(spacing: 5) {
                Text(String(Int(day.suffix(2)) ?? 1)).font(.subheadline.bold())
                Text("\(reviewed)").foregroundStyle(.green)
                Text("\(due)").foregroundStyle(.indigo)
            }.font(.caption2).frame(maxWidth: .infinity, minHeight: 68)
                .background(selected == day ? Color.indigo.opacity(0.15) : Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(day == today ? Color.indigo : Color.clear, lineWidth: 2))
                .opacity(day.hasPrefix(month) ? 1 : 0.4)
        }.buttonStyle(.plain)
            .accessibilityLabel(reviewLabel + " · " + dueLabel + todayLabel)
            .accessibilityAddTraits(selected == day ? [.isSelected] : [])
    }
    private func overviewPanel<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 14, content: content)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }
    private func dayMetric(_ title: String, _ count: Int, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(L(title)).font(.caption).foregroundStyle(.secondary)
            Text("\(count)").font(.title2.bold()).monospacedDigit().foregroundStyle(color)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
    private func metric(_ title: String, _ count: Int) -> some View {
        VStack(spacing: 6) { Text("\(count)").font(.title2.bold()); Text(L(title)).font(.caption).foregroundStyle(.secondary) }.frame(maxWidth: .infinity)
    }
    private func move(_ offset: Int) {
        guard let date = Day.calendar.date(byAdding: .month, value: offset, to: firstDate) else { return }
        month = String(Day.key(date).prefix(7)); selected = first
    }
}
