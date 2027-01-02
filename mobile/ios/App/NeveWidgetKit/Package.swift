// swift-tools-version: 5.9
import PackageDescription

// Everything of the widget that can be tested without a phone. No WidgetKit or AppIntents here.
let package = Package(
    name: "NeveWidgetKit",
    defaultLocalization: "fr",
    platforms: [.iOS(.v15), .macOS(.v14)],
    products: [.library(name: "NeveWidgetKit", targets: ["NeveWidgetKit"])],
    targets: [
        .target(name: "NeveWidgetKit", resources: [.process("Resources")]),
        .testTarget(name: "NeveWidgetKitTests", dependencies: ["NeveWidgetKit"], exclude: ["Fixtures"])
    ]
)
