import XCTest

final class VibeWordUITests: XCTestCase {
    @MainActor
    func testCalendarOverviewAndNavigation() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launch()
        let tab = app.tabBars.buttons["学习日历"]
        XCTAssertTrue(tab.waitForExistence(timeout: 30)); tab.tap()
        XCTAssertTrue(app.staticTexts["月度概览"].exists)
        XCTAssertTrue(app.staticTexts["学习卡片"].exists)
        XCTAssertTrue(app.staticTexts["评分次数"].exists)
        app.buttons["下个月"].tap()
        XCTAssertTrue(app.staticTexts["学习卡片"].exists)
        app.buttons["上个月"].tap()
        app.buttons["回到今天"].tap()
        let overview = XCTAttachment(screenshot: app.screenshot())
        overview.name = "Calendar overview"; overview.lifetime = .keepAlways; add(overview)
        reveal(app.staticTexts["近 7 天评分分布"], in: app)
        XCTAssertTrue(app.staticTexts["遗忘率"].exists)
        XCTAssertTrue(app.staticTexts["共 0 次评分"].exists)
        reveal(app.buttons["查看详情"], in: app)
        let month = XCTAttachment(screenshot: app.screenshot())
        month.name = "Calendar month and details"; month.lifetime = .keepAlways; add(month)
        app.buttons["查看详情"].tap()
        XCTAssertTrue(app.navigationBars.buttons.firstMatch.waitForExistence(timeout: 5))
    }

    @MainActor
    func testMobileParityPages() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["今日练习"].waitForExistence(timeout: 30))
        XCTAssertEqual(app.tabBars.buttons.count, 3)
        XCTAssertFalse(app.tabBars.buttons["添加"].exists)
        XCTAssertFalse(app.tabBars.buttons["任务队列"].exists)
        for title in ["学习日历", "卡片"] {
            XCTAssertTrue(app.tabBars.buttons[title].exists)
            app.tabBars.buttons[title].tap()
        }
        app.tabBars.buttons["学习日历"].tap()
        XCTAssertTrue(app.buttons["下个月"].waitForExistence(timeout: 5))
        app.buttons["下个月"].tap()
        app.buttons["上个月"].tap()
        app.buttons["回到今天"].tap()
        XCTAssertTrue(app.staticTexts["月度概览"].exists)
        XCTAssertTrue(app.staticTexts["学习卡片"].exists)
        XCTAssertTrue(app.staticTexts["评分次数"].exists)
        reveal(app.staticTexts["近 7 天评分分布"], in: app)
        XCTAssertTrue(app.staticTexts["遗忘率"].exists)
        XCTAssertTrue(app.staticTexts["共 0 次评分"].exists)
        let calendar = XCTAttachment(screenshot: app.screenshot()); calendar.name = "Learning calendar"; calendar.lifetime = .keepAlways; add(calendar)
        reveal(app.buttons["查看详情"], in: app)
        let calendarDetails = XCTAttachment(screenshot: app.screenshot()); calendarDetails.name = "Calendar day details"; calendarDetails.lifetime = .keepAlways; add(calendarDetails)
        XCTAssertTrue(app.buttons["查看详情"].exists)
        app.buttons["查看详情"].tap()
        XCTAssertTrue(app.navigationBars.buttons.firstMatch.waitForExistence(timeout: 5))
        app.tabBars.buttons["卡片"].tap()
        app.buttons["cards.add"].tap()
        XCTAssertTrue(app.textFields["add.front"].exists || app.textViews["add.front"].exists)
        XCTAssertFalse(app.buttons["创建卡片"].exists)
        XCTAssertFalse(app.buttons["add.generate"].isEnabled)
        app.buttons["关闭"].tap()
        app.tabBars.buttons["今日练习"].tap()
        app.buttons["open.settings"].tap()
        XCTAssertTrue(app.buttons["settings.appearance"].waitForExistence(timeout: 5))
        app.buttons["settings.appearance"].tap()
        app.buttons["深色"].tap()
        XCTAssertFalse(app.buttons["settings.save"].exists)
        app.buttons["settings.appearance"].tap()
        app.buttons["跟随系统"].tap()
        XCTAssertTrue(app.buttons["interfaceLanguage"].exists)
        XCTAssertTrue(app.steppers["settings.limit"].exists)
        app.buttons["settings.scheduler"].tap()
        XCTAssertTrue(app.staticTexts["FSRS-6"].waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        reveal(app.switches["settings.icloud"], in: app)
        let model = app.descendants(matching: .any)["settings.textModel"].firstMatch
        reveal(model, in: app)
        model.tap()
        XCTAssertTrue(app.staticTexts["API 地址"].exists)
        XCTAssertEqual(app.secureTextFields.count, 0)
        let settings = XCTAttachment(screenshot: app.screenshot()); settings.name = "Sync settings"; settings.lifetime = .keepAlways; add(settings)
    }

    @MainActor
    func testDeckCreationMoveAndStudyReturn() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launchEnvironment["VIBE_TEST_CARDS"] = #"[{"id":"deck-test","front":"Deck fixture","back":"Answer"}]"#
        app.launch()
        XCTAssertTrue(app.buttons["卡片"].firstMatch.waitForExistence(timeout: 25)); app.buttons["卡片"].firstMatch.tap()
        XCTAssertTrue(app.buttons["新建牌组"].waitForExistence(timeout: 10)); app.buttons["新建牌组"].tap()
        let name = app.textFields["名称"]
        XCTAssertTrue(name.waitForExistence(timeout: 10)); name.tap(); name.typeText("Topic")
        app.buttons["保存"].tap()
        XCTAssertTrue(app.buttons["从现有卡片移入"].waitForExistence(timeout: 10)); app.buttons["从现有卡片移入"].tap()
        XCTAssertTrue(app.buttons["Deck fixture"].waitForExistence(timeout: 10)); app.buttons["Deck fixture"].tap()
        app.buttons["确认移动"].tap()
        let start = app.buttons["开始学习"]
        XCTAssertTrue(start.waitForExistence(timeout: 10)); start.tap()
        XCTAssertTrue(app.buttons["study.exit"].waitForExistence(timeout: 10))
        app.buttons["study.exit"].tap()
        XCTAssertTrue(app.buttons["从现有卡片移入"].waitForExistence(timeout: 10))
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "Deck detail"; shot.lifetime = .keepAlways; add(shot)
        let manage = app.buttons["管理牌组"]; reveal(manage, in: app); manage.tap()
        XCTAssertTrue(app.buttons["新建子牌组"].waitForExistence(timeout: 5))
        app.buttons["新建子牌组"].tap()
        XCTAssertTrue(name.waitForExistence(timeout: 10)); name.tap(); name.typeText("Child")
        app.buttons["保存"].tap()
        XCTAssertTrue(app.staticTexts["Topic::Child"].waitForExistence(timeout: 10))
    }

    @MainActor
    func testAITaskReviewAndRestart() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launchEnvironment["VIBE_TEST_AI_TASKS"] = #"{"version":1,"tasks":[{"id":"fixture-task","kind":"word","word":"queue-word","requirements":"Review fixture","status":"review","enqueuedAt":1,"drafts":[{"id":"one","direction":"enToCn","card":{"id":"custom:ai:one","front":"queue-word","back":"Draft answer","noteId":"pair"},"status":"ready","revision":0},{"id":"two","direction":"cnToEn","card":{"id":"custom:ai:two","front":"Reverse question","back":"queue-word","noteId":"pair"},"status":"ready","revision":0}]}]}"#
        app.launch()
        let cards = app.tabBars.buttons["卡片"]
        XCTAssertTrue(cards.waitForExistence(timeout: 20)); cards.tap()
        app.buttons["cards.tasks"].tap()
        app.buttons["ai.task.fixture-task"].tap()
        let confirm = app.buttons["ai.confirm"]
        reveal(confirm, in: app)
        XCTAssertTrue(confirm.isHittable)
        let screenshot = XCTAttachment(screenshot: app.screenshot()); screenshot.name = "AI draft review"; screenshot.lifetime = .keepAlways; add(screenshot)
        confirm.tap()
        XCTAssertTrue(app.staticTexts["Reverse question"].waitForExistence(timeout: 10))
        app.terminate(); app.launch()
        XCTAssertTrue(cards.waitForExistence(timeout: 20)); cards.tap()
        app.buttons["cards.add"].tap()
        app.buttons["add.tasks.top"].tap()
        app.buttons["ai.task.fixture-task"].tap()
        XCTAssertTrue(app.staticTexts["Reverse question"].waitForExistence(timeout: 10))
        app.buttons["ai.more"].tap()
        let discard = app.buttons["丢弃草稿"]
        reveal(discard, in: app); discard.tap()
        XCTAssertFalse(app.buttons["ai.confirm"].waitForExistence(timeout: 2))
        XCTAssertTrue(app.staticTexts["审核完成"].exists)
        app.buttons["查看已入库卡片"].tap()
        XCTAssertTrue(app.staticTexts["Draft answer"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testSavedAndTemporaryTagStudyScopes() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launchEnvironment["VIBE_TEST_CARDS"] = #"[{"id":"a","front":"work-one","back":"Answer","tags":["work"]},{"id":"b","front":"work-two","back":"Answer","tags":["work","travel"]},{"id":"c","front":"travel-only","back":"Answer","tags":["travel"]},{"id":"d","front":"untagged","back":"Answer"}]"#
        app.launch()
        XCTAssertTrue(app.buttons["cards.tagStudy"].waitForExistence(timeout: 20))
        app.buttons["open.settings"].tap()
        let mode = app.switches["自定义范围"]
        reveal(mode, in: app); mode.switches.firstMatch.tap()
        app.buttons["选择牌组"].firstMatch.tap()
        app.switches["全部牌组"].switches.firstMatch.tap()
        app.buttons["完成"].tap()
        app.buttons["选择标签"].firstMatch.tap()
        let work = app.switches["tags.option.work"]
        reveal(work, in: app); work.switches.firstMatch.tap()
        app.buttons["完成"].tap()
        app.buttons["settings.save"].tap()
        app.buttons["settings.close"].tap()
        XCTAssertEqual(app.staticTexts["cards.studyScope"].label, "学习范围：全部牌组：work")
        app.buttons["cards.startStudy"].tap()
        XCTAssertTrue(app.staticTexts["study.scope"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["study.scope"].label, "学习范围：全部牌组：work")
        let card = app.descendants(matching: .any)["study.card"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        XCTAssertTrue(["work-one", "work-two"].contains(card.value as? String ?? ""))
        app.buttons["study.exit"].tap()
        app.buttons["cards.tagStudy"].tap()
        XCTAssertTrue(app.buttons["tags.start"].waitForExistence(timeout: 5))
        app.buttons["选择标签"].firstMatch.tap()
        XCTAssertEqual(app.switches["tags.option.work"].value as? String, "1")
        app.buttons["tags.clear"].tap()
        app.buttons["完成"].tap()
        XCTAssertFalse(app.buttons["tags.start"].isEnabled)
        app.buttons["选择标签"].firstMatch.tap()
        app.switches["tags.option.untagged"].switches.firstMatch.tap()
        app.buttons["完成"].tap()
        XCTAssertTrue(app.staticTexts["tags.preview"].label.contains("新卡 1 张"))
        app.buttons["tags.start"].tap()
        if app.buttons["开始新的复习"].waitForExistence(timeout: 2) { app.buttons["开始新的复习"].tap() }
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        XCTAssertEqual(card.value as? String, "untagged")
        app.buttons["study.exit"].tap()
        XCTAssertTrue(app.buttons["tags.start"].waitForExistence(timeout: 5))
        app.buttons["选择标签"].firstMatch.tap()
        XCTAssertEqual(app.switches["tags.option.untagged"].value as? String, "1")
        app.buttons["完成"].tap()
        app.buttons["关闭"].tap()
        app.terminate(); app.launch()
        XCTAssertTrue(app.buttons["open.settings"].waitForExistence(timeout: 20))
        app.buttons["open.settings"].tap()
        app.buttons["选择标签"].firstMatch.tap()
        let restoredWork = app.switches["tags.option.work"]
        reveal(restoredWork, in: app)
        XCTAssertEqual(restoredWork.value as? String, "1")
        XCTAssertEqual(app.switches["tags.option.untagged"].value as? String, "0")
    }

    @MainActor
    func testReviewHomeStudyModes() throws {
        let app = launchRedesign()
        app.buttons["review.quickLearning"].tap()
        XCTAssertTrue(app.buttons["quick.start"].waitForExistence(timeout: 5))
        app.buttons["quick.start"].tap()
        let quickCard = app.descendants(matching: .any)["quick.card"].firstMatch
        XCTAssertTrue(quickCard.waitForExistence(timeout: 5))
        let front = quickCard.value as? String
        quickCard.tap()
        XCTAssertNotEqual(quickCard.value as? String, front)
        app.buttons["返回复习"].tap()
        app.buttons["review.forgotten"].tap()
        XCTAssertTrue(app.buttons["quick.start"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["quick.start"].isEnabled)
        app.buttons["返回复习"].tap()
        app.buttons["review.deckStudy"].tap()
        app.buttons.containing(.staticText, identifier: "默认牌组").firstMatch.tap()
        XCTAssertTrue(app.buttons["decks.start"].waitForExistence(timeout: 5))
        app.buttons["decks.start"].tap()
        let card = app.descendants(matching: .any)["study.card"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        card.tap()
        app.buttons["study.grade.1"].tap()
        app.buttons["study.exit"].tap()
        app.buttons["关闭"].tap()
        app.buttons["review.forgotten"].tap()
        XCTAssertTrue(app.buttons["quick.start"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["quick.start"].isEnabled)
        app.buttons["quick.start"].tap()
        XCTAssertTrue(quickCard.waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["quick.position"].label, "1 / 1")
        capture(app, "Forgotten-card-practice")
        app.buttons["返回复习"].tap()
        capture(app, "Review-study-modes")
    }

    @MainActor
    func testQuickLearningFlipSwipeAndTagSelection() throws {
        let app = launchRedesign()
        app.tabBars.buttons["卡片"].tap()
        app.buttons["卡片工具"].tap()
        app.buttons["cards.quickLearning"].tap()
        XCTAssertTrue(app.buttons["quick.start"].waitForExistence(timeout: 5))
        app.buttons["quick.start"].tap()
        let card = app.descendants(matching: .any)["quick.card"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        let first = card.value as? String
        card.tap()
        XCTAssertNotEqual(card.value as? String, first)
        app.swipeLeft()
        XCTAssertEqual(app.staticTexts["quick.position"].label, "2 / 2")
        app.buttons["返回我的卡片"].tap()
        app.tabBars.buttons["复习"].tap()
        app.buttons["cards.startStudy"].tap()
        XCTAssertTrue(app.staticTexts["已完成 0，共 2 张"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testSimplifiedIOSFeatures() throws {
        let app = launchRedesign()
        XCTAssertEqual(app.tabBars.buttons.count, 2)
        app.tabBars.buttons["卡片"].tap()
        app.buttons["cards.add"].tap()
        XCTAssertTrue(app.buttons["add.generate"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["add.importJSON"].exists)
        let input = app.descendants(matching: .any)["add.front"].firstMatch
        input.tap(); input.typeText("hello")
        app.buttons["完成输入"].tap()
        XCTAssertFalse(app.buttons["add.generate"].isEnabled)
        app.buttons["关闭"].tap()
        app.tabBars.buttons["复习"].tap()
        app.buttons["open.settings"].tap()
        reveal(app.staticTexts["模型配置仅供查看，请在桌面端修改后通过 iCloud 同步。"], in: app)
        XCTAssertEqual(app.secureTextFields.count, 0)
        XCTAssertFalse(app.buttons["settings.save"].exists)
    }

    @MainActor
    func testUnifiedSettingsAndDraftRecovery() throws {
        let app = launchRedesign()
        app.buttons["open.settings"].tap()
        let stepper = app.steppers["settings.limit"]
        XCTAssertTrue(stepper.waitForExistence(timeout: 5))
        let original = stepper.label
        stepper.buttons.element(boundBy: 1).tap()
        app.buttons["settings.close"].tap()
        XCTAssertTrue(app.buttons["继续编辑"].waitForExistence(timeout: 5))
        app.buttons["继续编辑"].tap()
        XCTAssertTrue(app.buttons["settings.save"].isEnabled)
        app.buttons["settings.close"].tap()
        app.buttons["放弃修改"].tap()
        app.buttons["open.settings"].tap()
        XCTAssertEqual(stepper.label, original)
        stepper.buttons.element(boundBy: 1).tap()
        let saved = stepper.label
        app.buttons["settings.close"].tap()
        app.buttons["保存并离开"].tap()
        app.buttons["open.settings"].tap()
        XCTAssertEqual(stepper.label, saved)
        stepper.buttons.element(boundBy: 1).tap()
        let draft = stepper.label
        app.terminate(); app.launch()
        XCTAssertTrue(app.buttons["settings.save"].waitForExistence(timeout: 20))
        XCTAssertEqual(stepper.label, draft)
        app.buttons["settings.close"].tap()
        app.buttons["放弃修改"].tap()
        app.buttons["open.settings"].tap()
        XCTAssertEqual(stepper.label, saved)
    }
    @MainActor
    func testInterfaceLanguageSwitchAndPersistence() throws {
        let app = launchRedesign(language: "en")
        app.buttons["open.settings"].tap()
        app.buttons["interfaceLanguage"].tap()
        app.buttons["简体中文"].tap()
        app.buttons["settings.save"].tap()
        XCTAssertTrue(app.staticTexts["学习设置"].waitForExistence(timeout: 5))
        app.buttons["settings.close"].tap()
        XCTAssertTrue(app.tabBars.buttons["复习"].exists)
        app.terminate(); app.launch()
        XCTAssertTrue(app.tabBars.buttons["复习"].waitForExistence(timeout: 20))
        app.buttons["open.settings"].tap()
        app.buttons["interfaceLanguage"].tap(); app.buttons["English"].tap()
        app.buttons["settings.save"].tap()
        XCTAssertTrue(app.staticTexts["Study settings"].waitForExistence(timeout: 5))
        app.buttons["settings.close"].tap()
        XCTAssertTrue(app.tabBars.buttons["Reviews"].exists)
    }
    @MainActor
    func testCardLifecycleAndPersistence() throws {
        let app = launchRedesign()
        app.tabBars.buttons["卡片"].tap()
        app.buttons["library.card.a"].tap()
        XCTAssertTrue(app.staticTexts["Definition of alpha"].waitForExistence(timeout: 5))
        app.buttons["阅读工具"].tap(); app.buttons["编辑内容"].tap()
        let editor = app.textViews["markdown.editor"]
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        editor.tap(); editor.typeText(" Verified on iOS.")
        app.buttons["保存"].tap()
        app.terminate(); app.launch()
        app.tabBars.buttons["卡片"].tap()
        app.buttons["cards.continueReading"].tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Verified on iOS.")).firstMatch.waitForExistence(timeout: 5))
        app.buttons["阅读工具"].tap(); app.buttons["删除"].tap()
        app.buttons["删除"].tap()
        XCTAssertTrue(app.staticTexts["Definition of beta"].waitForExistence(timeout: 5))
        app.terminate(); app.launch(); app.tabBars.buttons["卡片"].tap()
        XCTAssertFalse(app.buttons["library.card.a"].exists)
        XCTAssertTrue(app.buttons["library.card.b"].exists)
    }
    @MainActor
    func testBrowseDoesNotGradeAndTapFlips() throws {
        let app = launchRedesign()
        capture(app, "01 Review home")
        app.tabBars.buttons["卡片"].tap()
        capture(app, "02 Library")
        app.buttons["library.card.a"].tap()
        XCTAssertTrue(app.staticTexts["Definition of alpha"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["study.grade.5"].exists)
        app.buttons["reading.next"].tap()
        XCTAssertTrue(app.staticTexts["Definition of beta"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["reading.next"].isEnabled)
        capture(app, "03 Reading")
        app.terminate(); app.launch()
        app.tabBars.buttons["卡片"].tap()
        app.buttons["cards.continueReading"].tap()
        XCTAssertTrue(app.staticTexts["Definition of beta"].waitForExistence(timeout: 5))
        app.tabBars.buttons["复习"].tap()
        app.buttons["cards.startStudy"].tap()
        XCTAssertTrue(app.staticTexts["已完成 0，共 2 张"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["study.reveal"].exists)
        XCTAssertTrue(app.buttons["study.grade.5"].isEnabled)
        capture(app, "04 Recall")
        app.descendants(matching: .any)["study.card"].firstMatch.tap()
        XCTAssertTrue(app.buttons["study.grade.5"].isEnabled)
        capture(app, "05 Answer")
        app.buttons["study.grade.5"].tap()
        XCTAssertTrue(app.staticTexts["已完成 1，共 2 张"].exists)
        app.terminate(); app.launch()
        XCTAssertTrue(app.buttons["cards.startStudy"].waitForExistence(timeout: 20))
        XCTAssertEqual(app.buttons["cards.startStudy"].label, "继续复习")
        app.buttons["cards.startStudy"].tap()
        XCTAssertTrue(app.staticTexts["已完成 1，共 2 张"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testStudyTapSwipeAndGradeWithoutRevealing() throws {
        continueAfterFailure = false
        let app = launchRedesign()
        app.buttons["cards.startStudy"].tap()
        let card = app.descendants(matching: .any)["study.card"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        let front = try XCTUnwrap(card.value as? String)
        for quality in [1, 3, 4, 5] {
            XCTAssertTrue(app.buttons["study.grade.\(quality)"].isHittable)
            XCTAssertTrue(app.buttons["study.grade.\(quality)"].isEnabled)
        }
        // Tap away from the speaker and embedded content controls.
        card.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.85)).tap()
        XCTAssertTrue(waitForValue(card, front == "alpha" ? "Definition of alpha" : "Definition of beta"))
        card.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.85)).tap()
        XCTAssertTrue(waitForValue(card, front))
        card.swipeLeft()
        let next = try XCTUnwrap(card.value as? String)
        XCTAssertNotEqual(next, front)
        XCTAssertTrue(["alpha", "beta"].contains(next))
        card.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.85)).tap()
        XCTAssertTrue(waitForValue(card, next == "alpha" ? "Definition of alpha" : "Definition of beta"))
        card.swipeRight()
        XCTAssertTrue(waitForValue(card, front))
        XCTAssertTrue(app.staticTexts["已完成 0，共 2 张"].exists)
        app.buttons["study.grade.5"].tap()
        XCTAssertTrue(app.staticTexts["已完成 1，共 2 张"].waitForExistence(timeout: 5))
        XCTAssertTrue(waitForValue(card, next))
        XCTAssertTrue(app.buttons["study.grade.5"].isEnabled)
    }

    @MainActor
    private func waitForValue(_ element: XCUIElement, _ value: String) -> Bool {
        XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", value), object: element)], timeout: 5) == .completed
    }

    @MainActor
    func testStudySwipeExcludesWaitingCards() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launchEnvironment["VIBE_TEST_CARDS"] = #"[{"id":"custom:swipe-a","front":"alpha","back":"Answer alpha"},{"id":"custom:swipe-b","front":"beta","back":"Answer beta"}]"#
        app.launch()
        XCTAssertTrue(app.buttons["cards.startStudy"].waitForExistence(timeout: 20))
        app.buttons["cards.startStudy"].tap()
        let card = app.descendants(matching: .any)["study.card"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        let first = card.value as? String
        app.descendants(matching: .any)["study.card"].firstMatch.tap()
        app.buttons["study.grade.1"].tap()
        let remaining = card.value as? String
        XCTAssertNotEqual(remaining, first)
        app.swipeLeft()
        XCTAssertEqual(card.value as? String, remaining)
        app.swipeRight()
        XCTAssertEqual(card.value as? String, remaining)
        XCTAssertTrue(app.descendants(matching: .any)["已完成 0，共 2 张"].firstMatch.exists)
        app.descendants(matching: .any)["study.card"].firstMatch.tap()
        app.buttons["study.grade.5"].tap()
        XCTAssertTrue(app.staticTexts["等待重学"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testSettingsLayoutAndBottomSave() throws {
        let app = launchRedesign(language: "en")
        app.buttons["open.settings"].tap()
        XCTAssertFalse(app.buttons["settings.save"].exists)
        app.steppers["settings.limit"].buttons.element(boundBy: 1).tap()
        let save = app.buttons["settings.save"]
        XCTAssertTrue(save.isHittable)
        XCTAssertEqual(save.label, "Save")
        XCTAssertGreaterThan(save.frame.minY, app.frame.midY)
        XCTAssertLessThan(save.frame.maxY, app.frame.maxY)
        capture(app, "06 Settings draft")
        save.tap()
        let model = app.descendants(matching: .any)["settings.textModel"].firstMatch
        reveal(model, in: app); model.tap()
        reveal(app.staticTexts["API Key"], in: app)
        XCTAssertEqual(app.textFields.count, 0)
        XCTAssertEqual(app.secureTextFields.count, 0)
    }

    @MainActor
    private func reveal(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<7 {
            if element.exists && element.isHittable { return }
            app.swipeUp()
        }
        XCTAssertTrue(element.exists, app.debugDescription)
    }

}

extension VibeWordUITests {
    @MainActor
    func testStudyToolsAheadAndDurableRelearning() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launchEnvironment["VIBE_TEST_CARDS"] = #"[{"id": "custom:test-aheadword", "front": "aheadword", "back": "A durable review"}]"#
        app.launch()
        XCTAssertTrue(app.buttons["cards.startStudy"].waitForExistence(timeout: 20))
        app.buttons["cards.startStudy"].tap()
        let card = app.descendants(matching: .any)["study.card"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 10)); app.descendants(matching: .any)["study.card"].firstMatch.tap()
        app.buttons["study.grade.5"].tap()
        XCTAssertTrue(app.buttons["study.undo"].isEnabled)
        app.buttons["study.undo"].tap()
        XCTAssertTrue(card.waitForExistence(timeout: 5)); app.descendants(matching: .any)["study.card"].firstMatch.tap(); app.buttons["study.grade.5"].tap()
        app.buttons["study.exit"].tap()
        app.buttons["review.ahead"].tap()
        XCTAssertTrue(app.buttons["开始提前学习"].waitForExistence(timeout: 5))
        app.buttons["5 天"].tap()
        XCTAssertTrue(app.buttons["开始提前学习"].isEnabled)
        app.buttons["开始提前学习"].tap()
        XCTAssertTrue(card.waitForExistence(timeout: 5)); app.descendants(matching: .any)["study.card"].firstMatch.tap()
        app.buttons["study.grade.1"].tap()
        XCTAssertTrue(app.staticTexts["等待重学"].waitForExistence(timeout: 5))
        app.terminate(); app.launch()
        XCTAssertTrue(app.buttons["cards.startStudy"].waitForExistence(timeout: 20))
        app.buttons["cards.startStudy"].tap()
        XCTAssertTrue(app.staticTexts["等待重学"].waitForExistence(timeout: 10))
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "Durable relearning"; shot.lifetime = .keepAlways; add(shot)
    }
}


extension VibeWordUITests {
    @MainActor
    private func launchRedesign(language: String = "zh-Hans") -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(\(language))", "-AppleLocale", language == "en" ? "en_US" : "zh_CN", "-vibe-word.interface-language", language]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launchEnvironment["VIBE_TEST_CARDS"] = #"[{"id":"a","front":"alpha","back":"Definition of alpha","createdAt":1791100000},{"id":"b","front":"beta","back":"Definition of beta","createdAt":1791090000}]"#
        app.launch()
        XCTAssertTrue(app.buttons["cards.startStudy"].waitForExistence(timeout: 20))
        if !app.tabBars.buttons[language == "en" ? "Today" : "今日练习"].exists {
            app.buttons["open.settings"].tap()
            app.buttons["interfaceLanguage"].tap()
            app.buttons[language == "en" ? "English" : "简体中文"].tap()
            app.buttons["settings.save"].tap(); app.buttons["settings.close"].tap()
        }
        return app
    }
    @MainActor
    private func capture(_ app: XCUIApplication, _ title: String) {
        let screenshot = app.screenshot()
        let shot = XCTAttachment(screenshot: screenshot); shot.name = title; shot.lifetime = .keepAlways; add(shot)
        let path = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent(title + ".png")
        do { try screenshot.pngRepresentation.write(to: path); print("UI_SCREENSHOT: " + path.path) } catch { XCTFail(error.localizedDescription) }
    }
}


extension VibeWordUITests {
    @MainActor
    func testLongReadingRestoresParagraphAndAccessibleReview() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        let text = (1...24).map { "Paragraph \($0). Reading a long definition should remain comfortable, and returning to it should keep your place." }.joined(separator: "\n\n")
        let data = try JSONSerialization.data(withJSONObject: [["id": "long", "front": "resilient", "back": text]])
        app.launchEnvironment["VIBE_TEST_CARDS"] = String(decoding: data, as: UTF8.self)
        app.launch()
        XCTAssertTrue(app.buttons["卡片"].firstMatch.waitForExistence(timeout: 20), app.debugDescription)
        app.buttons["卡片"].firstMatch.tap()
        app.buttons["library.card.long"].tap()
        let scroll = app.scrollViews["reading.content"]
        XCTAssertTrue(scroll.waitForExistence(timeout: 5))
        for _ in 0..<3 { scroll.swipeUp() }
        let visible = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Paragraph '")).allElementsBoundByIndex.first { $0.isHittable && $0.frame.minY > 100 }
        let paragraph = try XCTUnwrap(visible?.label)
        capture(app, "07 Large text reading")
        app.terminate(); app.launch()
        app.buttons["卡片"].firstMatch.tap()
        app.buttons["cards.continueReading"].tap()
        XCTAssertTrue(app.staticTexts[paragraph].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts[paragraph].isHittable)
        app.buttons["复习"].firstMatch.tap(); app.buttons["cards.startStudy"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["study.card"].firstMatch.waitForExistence(timeout: 5))
        app.descendants(matching: .any)["study.card"].firstMatch.tap()
        XCTAssertTrue(app.buttons["study.grade.5"].isHittable)
        XCTAssertTrue(app.buttons["study.grade.1"].isHittable)
        XCTAssertGreaterThan(app.scrollViews["study.content"].frame.height, app.frame.height * 0.25, "Large controls must leave enough space to read the answer")
        capture(app, "08 Accessible answer")
    }
}

extension VibeWordUITests {
    @MainActor
    func testCardsWorkspaceNavigationAndTags() throws {
        let app = XCUIApplication()
        continueAfterFailure = false
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-vibe-word.interface-language", "zh-Hans"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launchEnvironment["VIBE_TEST_CARDS"] = #"[{"id":"a","front":"serendipity","back":"A fortunate discovery","tags":["daily"]},{"id":"b","front":"break the ice","back":"Start a conversation","tags":["daily"]}]"#
        app.launchEnvironment["VIBE_TEST_AI_TASKS"] = #"{"version":1,"tasks":[{"id":"failed-task","kind":"word","word":"resilience","requirements":"","status":"failed","enqueuedAt":1,"error":"Connection interrupted","drafts":[]}]}"#
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["卡片"].waitForExistence(timeout: 30))
        app.tabBars.buttons["卡片"].tap()
        XCTAssertEqual(app.tabBars.buttons.count, 3)
        XCTAssertTrue(app.buttons["cards.tasks"].exists)
        XCTAssertTrue(app.buttons["library.card.a"].exists)
        capture(app, "Cards workspace")
        app.buttons["cards.add"].tap()
        let input = app.textViews["add.front"].exists ? app.textViews["add.front"] : app.textFields["add.front"]
        XCTAssertTrue(input.waitForExistence(timeout: 5)); input.tap(); input.typeText("keep this phrase")
        app.buttons["完成输入"].tap()
        capture(app, "AI add")
        app.buttons["add.tasks.top"].tap()
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertEqual(input.value as? String, "keep this phrase")
        app.buttons["关闭"].tap()
        app.segmentedControls["cards.browseMode"].buttons["标签"].tap()
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'daily'")).firstMatch.tap()
        app.buttons["重命名标签"].tap()
        let name = app.alerts.textFields.firstMatch
        name.tap(); name.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 5) + "travel")
        app.alerts.buttons["保存"].tap()
        XCTAssertTrue(app.staticTexts["travel"].firstMatch.waitForExistence(timeout: 5))
        app.buttons["返回标签"].tap()
        XCTAssertTrue(app.buttons.containing(NSPredicate(format: "label CONTAINS 'travel'")).firstMatch.exists)
        app.buttons["cards.tasks"].tap()
        app.buttons["tasks.filter.attention"].tap()
        app.buttons["ai.task.failed-task"].tap()
        XCTAssertTrue(app.staticTexts["Connection interrupted"].exists)
        app.buttons["删除任务"].tap()
        app.buttons.matching(identifier: "删除任务").element(boundBy: app.buttons.matching(identifier: "删除任务").count - 1).tap()
        XCTAssertTrue(app.staticTexts["此状态下暂无任务"].waitForExistence(timeout: 5))
        capture(app, "Task queue after removal")
    }

    @MainActor
    func testCardsWorkspaceAccessibleReview() throws {
        let app = XCUIApplication()
        continueAfterFailure = false
        app.launchArguments = ["-local-preview", "-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-vibe-word.interface-language", "en", "-vibe-word.interface-appearance", "dark", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launchEnvironment["VIBE_TEST_STORE"] = UUID().uuidString
        app.launchEnvironment["VIBE_TEST_AI_TASKS"] = #"{"version":1,"tasks":[{"id":"accessible-task","kind":"word","word":"serendipity","requirements":"","status":"review","enqueuedAt":1,"drafts":[{"id":"accessible-draft","direction":"enToCn","card":{"id":"custom:ai:accessible","front":"serendipity","back":"A fortunate discovery. A long explanation should scroll independently of the review controls."},"status":"ready","revision":0}]}]}"#
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Cards"].waitForExistence(timeout: 30))
        app.tabBars.buttons["Cards"].tap()
        capture(app, "Cards large type dark")
        app.buttons["cards.tasks"].tap()
        capture(app, "Queue large type dark")
        app.buttons["ai.task.accessible-task"].tap()
        let confirm = app.buttons["ai.confirm"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        XCTAssertTrue(confirm.isHittable)
        XCTAssertGreaterThan(confirm.frame.height, 43)
        XCTAssertLessThanOrEqual(confirm.frame.maxX, app.frame.maxX)
        let answer = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "A fortunate discovery.")).firstMatch
        for _ in 0..<16 {
            if answer.exists && answer.isHittable { break }
            // Start inside the reading area, above the sticky review actions.
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.42))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.18)))
        }
        capture(app, "Review scroll verification")
        XCTAssertTrue(answer.isHittable)
        XCTAssertLessThan(answer.frame.minY, confirm.frame.minY)
        capture(app, "Review large type dark")
        confirm.tap()
        XCTAssertTrue(app.staticTexts["Review complete"].waitForExistence(timeout: 5))
    }
}

extension VibeWordUITests {
    @MainActor
    func testCardsBatchMoveAndExport() throws {
        let app = launchRedesign()
        app.tabBars.buttons["卡片"].tap()
        app.buttons["卡片工具"].tap()
        app.buttons["选择卡片"].tap()
        app.buttons["library.card.a"].tap()
        app.buttons["移动卡片"].tap()
        app.buttons["新建牌组"].tap()
        app.textFields["名称"].tap(); app.textFields["名称"].typeText("Travel")
        app.buttons["保存"].tap()
        app.buttons["确认移动"].tap()
        XCTAssertTrue(app.buttons["cards.add"].waitForExistence(timeout: 5))
        app.segmentedControls["cards.browseMode"].buttons["牌组"].tap()
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'Travel'")).firstMatch.tap()
        reveal(app.buttons["library.card.a"], in: app)
        XCTAssertTrue(app.buttons["library.card.a"].exists)
        XCTAssertFalse(app.buttons["library.card.b"].exists)
        app.buttons["卡片工具"].tap()
        app.buttons["导出当前列表"].tap()
        app.buttons["JSON"].tap()
        let save = app.buttons["DOCPicker.actionButton"]
        XCTAssertTrue(save.waitForExistence(timeout: 10))
        capture(app, "Export selected deck")
        save.tap()
        XCTAssertTrue(app.buttons["cards.add"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.alerts["操作未完成"].exists)
    }
}
