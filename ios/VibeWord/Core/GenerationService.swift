import Foundation

public struct GenerationService: Sendable {
    private let session: URLSession
    public actor Trace {
        public struct Attempt: Codable, Sendable, Equatable {
            public var provider: String, model: String, error: String?
        }
        private(set) public var attempts: [Attempt] = []
        func record(_ provider: String, _ model: String, _ error: String? = nil) { attempts.append(Attempt(provider: provider, model: model, error: error)) }
    }
    public let trace = Trace()
    private let route: [(String, APIConfig)]
    public init(session: URLSession = .shared, route: [(String, APIConfig)] = []) { self.session = session; self.route = route }
    private struct HTTPFailure: LocalizedError {
        let status: Int, retry: String?, code: String?
        var errorDescription: String? { "API 请求失败（HTTP \(status)）" }
    }
    private actor Cooldowns {
        static let shared = Cooldowns()
        var until: [String: Date] = [:]
        private var rejected: [String: APIConfig] = [:]
        func reject(_ provider: String, _ config: APIConfig) { rejected[provider] = config }
        func requiresKey(_ provider: String, _ config: APIConfig) -> Bool {
            rejected[provider]?.baseURL == config.baseURL && rejected[provider]?.apiKey == config.apiKey
        }
        func active(_ key: String) -> Bool { (until[key] ?? .distantPast) > Date() }
        func set(_ key: String, _ delay: TimeInterval) { until[key] = Date().addingTimeInterval(delay) }
    }
    struct WordResponse: Decodable {
        var word: String; var phonetic: String; var definition: String
        var example: String; var exampleTranslation: String
        var etymology: String; var roots: String; var similar: String; var chineseHint: String
    }
    struct ChatResponse: Decodable {
        struct Choice: Decodable {
            struct Message: Decodable { var content: String?; var refusal: String? }
            var finish_reason: String?
            var message: Message
        }
        var choices: [Choice]
    }
    struct ImageResponse: Decodable {
        struct Item: Decodable { var url: String?; var b64_json: String? }
        var data: [Item]
    }
    public struct Failure: LocalizedError {
        public var message: String
        public var errorDescription: String? { message }
        public init(_ message: String) { self.message = message }
    }
    func request(_ config: APIConfig, path: String, body: [String: Any], timeout: TimeInterval = 120) async throws -> Data {
        let base = config.baseURL.replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
        guard let url = URL(string: base + path), ["https", "http"].contains(url.scheme ?? ""), url.host != nil else {
            throw Failure("API 地址无效")
        }
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(config.apiKey)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else {
            // Never surface an untrusted response body: providers sometimes echo credentials.
            let http = response as? HTTPURLResponse
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            throw HTTPFailure(status: http?.statusCode ?? 0, retry: http?.value(forHTTPHeaderField: "Retry-After"), code: (json?["error"] as? [String: Any])?["code"] as? String)
        }
        try Task.checkCancellation()
        return data
    }
    func chat(_ config: APIConfig, system: String, user: String, temperature: Double) async throws -> String {
        try await validatedChat(config, system: system, user: user, temperature: temperature) { $0 }
    }
    private struct Refusal: Error {}
    private func validatedChat<T>(_ config: APIConfig, system: String, user: String, temperature: Double, validate: (String) throws -> T) async throws -> T {
        let list = route.isEmpty ? [(config.baseURL, config)] : route
        let deadline = Date().addingTimeInterval(180)
        var skipped = Set<String>(), failures: [String] = []
        for (i, entry) in list.enumerated() {
            try Task.checkCancellation()
            let (provider, model) = entry, id = provider + "/" + model.model
            if skipped.contains(provider) { continue }
            if await Cooldowns.shared.requiresKey(provider, model) { failures.append(model.model + " · 请更新服务凭据"); continue }
            if await Cooldowns.shared.active(provider) { continue }
            if await Cooldowns.shared.active(id) { continue }
            let budget = deadline.timeIntervalSinceNow / Double(list.count - i)
            guard budget > 0 else { break }
            do {
                let data = try await request(model, path: "/chat/completions", body: [
                    "model": model.model, "temperature": temperature, "messages": [["role":"system","content":system],["role":"user","content":user]]
                ], timeout: budget)
                let choice = try JSONDecoder().decode(ChatResponse.self, from: data).choices.first
                if choice?.message.refusal != nil || choice?.finish_reason == "content_filter" { throw Refusal() }
                guard let content = choice?.message.content, !content.isEmpty else { throw Failure("模型返回了空内容") }
                let value = try validate(content)
                await trace.record(provider, model.model)
                return value
            } catch {
                try Task.checkCancellation()
                await trace.record(provider, model.model, error.localizedDescription)
                if error is Refusal { throw Failure("服务拒绝生成此内容") }
                if let http = error as? HTTPFailure {
                    if ["content_filter","content_policy_violation"].contains(http.code ?? "") { throw Failure("服务拒绝生成此内容") }
                    if http.status == 400 && !["model_not_found", "unsupported_parameter"].contains(http.code ?? "") { throw http }
                    if http.status == 401 { await Cooldowns.shared.reject(provider, model) }
                    if http.status == 401 || http.code == "insufficient_quota" { skipped.insert(provider) }
                    if http.status == 429 { await Cooldowns.shared.set(skipped.contains(provider) ? provider : id, Double(http.retry ?? "") ?? 60) }
                }
                if list.count == 1 { throw error }
                failures.append(model.model + " · " + error.localizedDescription)
            }
        }
        throw Failure(failures.isEmpty ? "没有可用的模型服务" : failures.joined(separator: "；"))
    }
    public static func extractJSON(_ text: String) -> Data {
        if let expression = try? NSRegularExpression(pattern: "```(?:json)?\\s*([\\s\\S]*?)```"),
           let match = expression.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
           let range = Range(match.range(at: 1), in: text) { return Data(text[range].utf8) }
        if let start = text.firstIndex(of: "{"), let end = text.lastIndex(of: "}"), start <= end {
            return Data(text[start...end].utf8)
        }
        return Data(text.utf8)
    }
    public func generate(word: String, config: APIConfig, image: APIConfig) async throws -> [Card] {
        let r = try await validatedChat(config, system: Prompts.cards, user: word, temperature: 0.3) {
            guard let value = try? JSONDecoder().decode(WordResponse.self, from: Self.extractJSON($0)),
                  [value.word,value.phonetic,value.definition,value.example,value.exampleTranslation,value.etymology,value.roots,value.similar,value.chineseHint].allSatisfy({ !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty })
            else { throw Failure("无法解析模型返回的 JSON，请重试") }
            return value
        }
        let word = r.word.isEmpty ? word : r.word
        var back = "*\(r.phonetic)*\n\n\(r.definition)\n\n> \(r.example)\n> *\(r.exampleTranslation)*\n\n**词源** \(r.etymology)\n\n**词根** \(r.roots)\n\n**相似** \(r.similar)"
        if image.isConfigured && !r.example.isEmpty {
            do {
                let prompt = try await chat(config, system: Prompts.image,
                                            user: "Word: \(word)\nExample: \(r.example)", temperature: 0.7)
                let data = try await imageRequest(image, prompt: prompt.trimmingCharacters(in: CharacterSet(charactersIn: "\"'`\n ")))
                let item = try JSONDecoder().decode(ImageResponse.self, from: data).data.first
                // Persist actual image bytes, not expiring provider URLs, with the card in iCloud.
                var imageData: Data?
                if let encoded = item?.b64_json { imageData = Data(base64Encoded: encoded) }
                else if let raw = item?.url, let url = URL(string: raw), url.scheme == "https" {
                    let (bytes, response) = try await session.data(from: url)
                    if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                       http.mimeType?.hasPrefix("image/") == true { imageData = bytes }
                }
                if let imageData, imageData.count <= 15 * 1024 * 1024 {
                    back = "![\(word)](data:image/png;base64,\(imageData.base64EncodedString()))\n\n" + back
                }
            } catch {
                try Task.checkCancellation() // Image failure preserves text cards; cancellation does not.
            }
        }
        try Task.checkCancellation()
        var result = [Card(front: word, back: back),
                Card(front: "\(r.chineseHint)\n（提示：\(r.roots)）", back: word, example: r.example)]
        let noteId = UUID().uuidString
        for index in result.indices { result[index].noteId = noteId }
        return result
    }
}

extension RegeneratedCard {
    public static func parse(_ content: String) throws -> Self {
        guard var draft = try? JSONDecoder().decode(Self.self, from: GenerationService.extractJSON(content)) else {
            throw GenerationService.Failure("无法解析模型返回的 JSON，请重试")
        }
        draft.front = draft.front.trimmingCharacters(in: .whitespacesAndNewlines)
        draft.back = draft.back.trimmingCharacters(in: .whitespacesAndNewlines)
        draft.example = draft.example.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !draft.front.isEmpty, !draft.back.isEmpty else { throw GenerationService.Failure("无法解析模型返回的 JSON，请重试") }
        return draft
    }
}

extension GenerationService {
    public func regenerate(card: Card, requirements: String, config: APIConfig) async throws -> RegeneratedCard {
        guard card.anki == nil else { throw Failure("Anki 模板卡暂不支持重新生成，请使用编辑 Anki 笔记") }
        guard config.isConfigured else { throw Failure("请先在设置中配置 AI 模型") }
        let system = """
        你是学习卡片编辑助手。根据原卡片和用户要求重新编写当前这一张卡片。
        保留原学习主题、语言和问答方向，不生成关联卡片。要求为空时优化清晰度和例句。
        正反面使用 Markdown。保留原有图片、音频及附件引用，不编造附件地址。example 是更新后的例句，无例句时返回空字符串。
        只返回 JSON：{"front":"非空正面","back":"非空背面","example":"例句或空字符串"}。
        """
        let payload = try JSONSerialization.data(withJSONObject: ["front": card.front, "back": card.back, "example": card.example ?? "", "requirements": requirements.trimmingCharacters(in: .whitespacesAndNewlines)])
        return try await validatedChat(config, system: system, user: String(decoding: payload, as: UTF8.self), temperature: 0.3, validate: RegeneratedCard.parse)
    }
}

public enum StudyCardType: String, CaseIterable, Codable, Sendable {
    case phrase, word, pronunciation, comparison, term, sentence

    public var label: String {
        switch self {
        case .phrase: return "短语／习语"
        case .word: return "单词"
        case .pronunciation: return "读音"
        case .comparison: return "相似表达辨析"
        case .term: return "术语／缩写"
        case .sentence: return "长难句／整句解读"
        }
    }

    var sections: [(String, String)] {
        switch self {
        case .phrase: return [("usage", "适用语境"), ("pattern", "搭配")]
        case .word: return [("partOfSpeech", "词性"), ("pattern", "搭配")]
        case .pronunciation: return [("ipa", "音标"), ("difficulty", "发音难点"), ("practice", "跟读")]
        case .comparison: return []
        case .term: return [("fullForm", "全称"), ("domain", "领域")]
        case .sentence: return [("original", "原句"), ("mainClause", "主干"), ("chunks", "意群"), ("translation", "译文"), ("pitfall", "易错点")]
        }
    }

    var allowsReverse: Bool { [.word, .phrase, .term].contains(self) }
}

public struct StudyGeneration: Codable, Equatable, Sendable {
    public var type: StudyCardType
    public var target: String
    public var visual: String?
    public var imageFailed: Bool?
    public var audioWarning: Bool?

}

public struct GeneratedStudyDraft: Sendable {
    public var slot: Int
    public var direction: String
    public var card: Card
    public var generation: StudyGeneration
}

extension GenerationService {
    struct TypedResponse: Decodable {
        struct Example: Decodable {
            let en: String, zh: String
            var valid: Bool { GenerationService.validText(en) && GenerationService.validText(zh) }
            var markdown: String { "> \(en)\n> \(zh)" }
        }
        struct Comparison: Decodable {
            let expression: String, distinction: String
            let example: Example
        }
        struct Item: Decodable {
            let question: String, answer: String
            let sections: [String: String]
            let examples: [Example]
            let reverseQuestion: String?, reverseAnswer: String?, literalScene: String?, meaningBridge: String?, visual: String?
            let comparison: [Comparison]?
            let opaque: Bool?
        }
        let version: Int, type: StudyCardType, target: String, items: [Item]
    }

    static func normalized(_ value: String) -> String {
        value.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    static func validText(_ value: String) -> Bool {
        !normalized(value).isEmpty && value.range(of: #"!\[|</?(?:audio|video|img|script)\b|(?:data:|vibe-media:|https?://)"#, options: [.regularExpression, .caseInsensitive]) == nil
    }

    static let enrichmentSections = [
        ("synonyms", "同义／近义辨析"), ("antonyms", "反义"), ("wordFormation", "构词法"), ("wordFamily", "词族"),
        ("etymology", "词源"), ("register", "语域与语气"), ("commonMistake", "典型错误"), ("inflection", "词形变化"),
        ("soundContrast", "听辨对照"), ("relatedConcepts", "相邻概念"), ("syntaxFocus", "结构与指代"), ("transfer", "迁移练习"),
    ]

    static func parseTyped(_ content: String, selected: StudyCardType?) throws -> TypedResponse {
        let invalid = Failure("模型返回的卡片内容不符合生成规范，请重试")
        guard let result = try? JSONDecoder().decode(TypedResponse.self, from: extractJSON(content)),
              result.version == 2, selected == nil || selected == result.type,
              validText(result.target), (1...3).contains(result.items.count),
              result.type.allowsReverse || result.items.count == 1 else { throw invalid }
        for item in result.items {
            guard validText(item.question), validText(item.answer),
                  result.type.sections.allSatisfy({ validText(item.sections[$0.0] ?? "") }),
                  enrichmentSections.compactMap({ item.sections[$0.0] }).allSatisfy({ validText($0) && $0.utf16.count <= 700 }),
                  item.examples.allSatisfy(\.valid),
                  Set(item.examples.map { normalized($0.en).lowercased() }).count == item.examples.count,
                  [item.reverseQuestion, item.reverseAnswer, item.literalScene, item.meaningBridge, item.visual].compactMap({ $0 }).allSatisfy(validText),
                  (item.literalScene == nil) == (item.meaningBridge == nil) else { throw invalid }
            switch result.type {
            case .phrase:
                guard (2...3).contains(item.examples.count), item.opaque == (item.literalScene != nil) else { throw invalid }
            case .word: guard (2...3).contains(item.examples.count) else { throw invalid }
            case .term: guard !item.examples.isEmpty else { throw invalid }
            case .sentence: guard item.examples.count <= 2 else { throw invalid }
            case .comparison:
                guard let entries = item.comparison, entries.count >= 2,
                      entries.allSatisfy({ validText($0.expression) && validText($0.distinction) && $0.example.valid }) else { throw invalid }
            case .pronunciation: break
            }
        }
        return result
    }

    static func render(_ item: TypedResponse.Item, answer: String, generation: StudyGeneration) -> String {
        var blocks = [answer.trimmingCharacters(in: .whitespacesAndNewlines)]
        blocks += generation.type.sections.compactMap { key, label in item.sections[key].map { "**\(label)**  \($0)" } }
        if let scene = item.literalScene, let bridge = item.meaningBridge {
            blocks.append("**字面画面**  \(scene)\n\n**引申解释**  \(bridge)")
        }
        if generation.type == .comparison {
            blocks += (item.comparison ?? []).map { "**\($0.expression)**  \($0.distinction)\n\n\($0.example.markdown)" }
        }
        if !item.examples.isEmpty { blocks.append("**例句**\n\n" + item.examples.map(\.markdown).joined(separator: "\n\n")) }
        blocks += enrichmentSections.compactMap { key, label in
            item.sections[key].map { "**\(label)**  \($0.trimmingCharacters(in: .whitespacesAndNewlines))" }
        }
        return blocks.joined(separator: "\n\n")
    }

    private func imageRequest(_ config: APIConfig, prompt: String) async throws -> Data {
        var body: [String: Any] = ["model": config.model, "prompt": prompt, "n": 1, "size": "1024x1024"]
        if !config.model.hasPrefix("gpt-image-") && !config.model.hasPrefix("chatgpt-image-") {
            body["response_format"] = "url"
        }
        return try await request(config, path: "/images/generations", body: body)
    }

    public func illustrate(_ card: Card, generation: StudyGeneration, config: APIConfig) async throws -> Card {
        guard let visual = generation.visual, !(card.front + card.back).contains("!["),
              !(card.front + card.back).localizedCaseInsensitiveContains("<img") else { return card }
        let raw = try await imageRequest(config, prompt: visual + ", flat illustration, centered, no text")
        let item = try JSONDecoder().decode(ImageResponse.self, from: raw).data.first
        var bytes: Data?
        var mime = "image/png"
        if let encoded = item?.b64_json { bytes = Data(base64Encoded: encoded) }
        else if let value = item?.url, let url = URL(string: value), url.scheme == "https" {
            let (data, response) = try await session.data(from: url)
            if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode), let type = http.mimeType,
               ["image/png", "image/jpeg", "image/webp", "image/gif"].contains(type) { bytes = data; mime = type }
        }
        guard let bytes, !bytes.isEmpty, bytes.count <= 15 * 1024 * 1024 else { throw Failure("图片格式或大小无效") }
        try Task.checkCancellation()
        var result = card
        let target = generation.target.replacingOccurrences(of: #"[\[\]<>]"#, with: "", options: .regularExpression)
        result.back += "\n\n![\(target)](data:\(mime);base64,\(bytes.base64EncodedString()))"
        return result
    }

    public func generateTyped(word: String, selected: StudyCardType?, expected: Card?, requirements: String,
                              config: APIConfig, image: APIConfig) async throws -> [GeneratedStudyDraft] {
        #if SWIFT_PACKAGE
        let bundle = Bundle.module
        #else
        let bundle = Bundle.main
        #endif
        guard let url = bundle.url(forResource: "CardGenerationV2", withExtension: "txt") else { throw Failure("找不到卡片生成规范") }
        let prompt = try String(contentsOf: url, encoding: .utf8)
        let protected = expected.map { StudyAttachments($0) }
        var payload: [String: Any] = ["requirements": requirements, "replacement": expected != nil]
        if let selected { payload["type"] = selected.rawValue }
        if let protected { payload["original"] = protected.faces } else { payload["target"] = word }
        let user = String(decoding: try JSONSerialization.data(withJSONObject: payload), as: UTF8.self)
        let parsed = try await validatedChat(config, system: prompt, user: user, temperature: 0.3) {
            let value = try Self.parseTyped($0, selected: selected)
            if value.type == .sentence && expected == nil && Self.normalized(value.items[0].sections["original"] ?? "") != Self.normalized(word) {
                throw Failure("长难句草稿改写了原句，请重试")
            }
            return value
        }
        let base = StudyGeneration(type: parsed.type, target: parsed.target)
        var drafts: [GeneratedStudyDraft] = []
        for (slot, item) in parsed.items.enumerated() {
            let replacement = slot == 0 ? expected : nil
            var card = replacement ?? Card(front: "", back: "")
            var metadata = base
            card.front = item.question.trimmingCharacters(in: .whitespacesAndNewlines)
            if parsed.type == .sentence, let original = item.sections["original"], !Self.normalized(card.front).contains(Self.normalized(original)) {
                card.front += "\n\n> " + Self.normalized(original)
            }
            card.back = Self.render(item, answer: item.answer, generation: metadata)
            card.example = parsed.type == .pronunciation ? parsed.target : nil
            if let replacement, let protected {
                card = try protected.restore(card)
                metadata.audioWarning = [replacement.front, replacement.back, replacement.example ?? ""].joined().range(of: #"<audio\b|data:audio/|vibe-media:"#, options: [.regularExpression, .caseInsensitive]) != nil
            }
            if !(card.front + card.back).contains("![") && !(card.front + card.back).localizedCaseInsensitiveContains("<img") { metadata.visual = item.visual }
            if image.isConfigured && metadata.visual != nil {
                do { card = try await illustrate(card, generation: metadata, config: image) }
                catch { try Task.checkCancellation(); metadata.imageFailed = true }
            }
            drafts.append(.init(slot: slot, direction: replacement == nil ? "enToCn" : "replacement", card: card, generation: metadata))
            if replacement == nil, parsed.type.allowsReverse, let question = item.reverseQuestion, let answer = item.reverseAnswer {
                let pattern = "(^|[^a-z0-9])" + NSRegularExpression.escapedPattern(for: answer.trimmingCharacters(in: .whitespacesAndNewlines)) + "($|[^a-z0-9])"
                if question.range(of: pattern, options: [.regularExpression, .caseInsensitive]) == nil {
                    drafts.append(.init(slot: slot, direction: "cnToEn", card: Card(front: question, back: Self.render(item, answer: answer, generation: base)), generation: base))
                }
            }
        }
        return drafts
    }
}

private struct StudyAttachments {
    var faces: [String: String]
    var prefix = "VIBE_ATTACHMENT_"
    var attachments: [(token: String, face: String, source: String)] = []
    init(_ card: Card) {
        faces = ["front": card.front, "back": card.back, "example": card.example ?? ""]
        while faces.values.contains(where: { $0.contains(prefix) }) { prefix += "_" }
        let media = try! NSRegularExpression(pattern: #"<(?:audio|video)\b[^>]*>[\s\S]*?</(?:audio|video)\s*>|<img\b[^>]*>|!\[[^\]\n]*\]\((?:\\.|[^)\n])*\)|(?:data:[^\s,;"'<>]+(?:;[^\s,"'<>]*)?,|vibe-media:|blob:)[^\s"'<>)]*"#, options: .caseInsensitive)
        for face in ["front", "back", "example"] {
            let value = faces[face] ?? ""
            var updated = value
            for match in media.matches(in: value, range: NSRange(value.startIndex..., in: value)).reversed() {
                guard let range = Range(match.range, in: value), let updatedRange = Range(match.range, in: updated) else { continue }
                let token = "[[\(prefix)\(attachments.count)]]"
                attachments.append((token, face, String(value[range])))
                updated.replaceSubrange(updatedRange, with: token)
            }
            faces[face] = updated
        }
    }
    func restore(_ card: Card) throws -> Card {
        var result = card
        var updated = ["front": card.front, "back": card.back, "example": card.example ?? ""]
        let originalText = updated
        for item in attachments.reversed() {
            let matches = originalText.filter { $0.value.contains(item.token) }
            if matches.isEmpty {
                updated[item.face] = [updated[item.face], item.source].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n\n")
            } else {
                guard matches.count == 1, let text = matches[item.face], text.components(separatedBy: item.token).count == 2 else {
                    throw GenerationService.Failure("附件位置无效，请重试")
                }
                updated[item.face] = updated[item.face]?.replacingOccurrences(of: item.token, with: item.source)
            }
        }
        guard !updated.values.contains(where: { $0.contains(prefix) }) else { throw GenerationService.Failure("附件位置无效，请重试") }
        result.front = updated["front"] ?? card.front
        result.back = updated["back"] ?? card.back
        result.example = updated["example"].flatMap { $0.isEmpty ? nil : $0 }
        return result
    }
}
