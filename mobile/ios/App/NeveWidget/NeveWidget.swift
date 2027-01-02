import AppIntents
import NeveWidgetKit
import SwiftUI
import WidgetKit

struct NeveWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "NeveWidget", intent: BoardIntent.self, provider: Provider()) { entry in
            EntryView(entry: entry)
        }
        .configurationDisplayName("widget.title")
        .description("widget.description")
        .supportedFamilies([.systemSmall, .systemMedium])
        .contentMarginsDisabled()
    }
}

struct EntryView: View {
    let entry: BoardEntry
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var rendering

    var body: some View {
        let size: BoardSize = family == .systemSmall ? .small : .medium
        let tinted = rendering != .fullColor
        BoardView(board: size == .small ? entry.small : entry.medium, size: size, tinted: tinted) { side in
            Button(intent: RefreshIntent()) {
                RefreshIcon(size: side, tinted: tinted)
            }
            .buttonStyle(.plain)
        }
        .widgetURL(entry.medium.url)
        .containerBackground(for: .widget) { Theme(scheme).surface }
    }
}

@main
struct NeveWidgets: WidgetBundle {
    var body: some Widget {
        NeveWidget()
    }
}
