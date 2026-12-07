// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "VibeWordCore",
    platforms: [.macOS(.v13), .iOS(.v17), .watchOS(.v10)],
    products: [.library(name: "VibeWordCore", targets: ["VibeWordCore"])],
    targets: [
        .target(name: "VibeWordCore", path: "VibeWord/Core", resources: [.copy("CardGenerationV2.txt")]),
        .testTarget(name: "VibeWordCoreTests", dependencies: ["VibeWordCore"], resources: [.copy("Fixtures")])
    ]
)
