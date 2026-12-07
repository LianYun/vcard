import XCTest
@testable import VibeWordCore

final class CardGenerationTests: XCTestCase {
    func testSharedGenerationTemplates() throws {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "card-generation-v2", withExtension: "json", subdirectory: "Fixtures"))
        let list = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [[String: Any]])
        XCTAssertEqual(list.count, StudyCardType.allCases.count)
        for sample in list {
            let raw = String(decoding: try JSONSerialization.data(withJSONObject: sample), as: UTF8.self)
            let type = try XCTUnwrap(StudyCardType(rawValue: sample["type"] as? String ?? ""))
            let generated = try GenerationService.parseTyped(raw, selected: type)
            XCTAssertEqual(generated.target, sample["target"] as? String)
            if type == .word {
                XCTAssertEqual(generated.items.count, 2)
                let item = try XCTUnwrap(generated.items.first)
                let output = GenerationService.render(item, answer: item.answer, generation: StudyGeneration(type: type, target: generated.target))
                XCTAssertTrue(output.contains("**同义／近义辨析**  arrogance"))
                XCTAssertTrue(output.contains("**反义**  modesty"))
                XCTAssertLessThan(try XCTUnwrap(output.range(of: "**例句**")).lowerBound, try XCTUnwrap(output.range(of: "**反义**")).lowerBound)
                let unsafe = raw.replacingOccurrences(of: "modesty", with: "https://example.com/invalid")
                XCTAssertThrowsError(try GenerationService.parseTyped(unsafe, selected: .word))
            }
            if type == .phrase {
                let item = try XCTUnwrap(generated.items.first)
                let output = GenerationService.render(item, answer: item.answer, generation: StudyGeneration(type: type, target: generated.target))
                XCTAssertTrue(output.contains("引申解释"))
                XCTAssertEqual(item.examples.count, 3)
                XCTAssertThrowsError(try GenerationService.parseTyped(raw, selected: .word))
            }
        }
    }
}
