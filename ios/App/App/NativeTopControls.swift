import SwiftUI
import UIKit

struct NativeTopControls: View {
    @ObservedObject var store: NativeChromeStore

    private var effectiveFilter: String {
        switch store.filter {
        case "all", "done":
            return store.filter
        default:
            return "active"
        }
    }

    private var filterBinding: Binding<String> {
        Binding(
            get: { effectiveFilter },
            set: { nextValue in
                guard nextValue != store.filter else { return }
                let feedback = UISelectionFeedbackGenerator()
                feedback.selectionChanged()
                store.filter = nextValue
                store.sendAction("set-filter", payload: nextValue)
            }
        )
    }

    private var allProjectsActiveCount: Int {
        store.projects.reduce(0) { $0 + $1.activeCount } + store.unassignedCount
    }

    var body: some View {
        VStack(spacing: 10) {
            // Row 1: Date + native progress bar + Quick Share Menu + Multi-select toggle
            HStack(spacing: 10) {
                HStack(spacing: 8) {
                    if !store.dateText.isEmpty {
                        Text(store.dateText)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }

                    if store.progressTotal > 0 {
                        ProgressView(
                            value: Double(store.progressDone),
                            total: Double(max(store.progressTotal, 1))
                        )
                        .tint(.green)
                        .frame(width: 44)

                        Text("\(store.progressDone)/\(store.progressTotal)")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                }

                Spacer(minLength: 4)

                Menu {
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        store.sendAction("quick-share", payload: "today_done")
                    } label: {
                        Label(
                            store.l10n("复制今日已完成", "Copy Today Done", "今日完了をコピー"),
                            systemImage: "checkmark.circle"
                        )
                    }
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        store.sendAction("quick-share", payload: "today_active")
                    } label: {
                        Label(
                            store.l10n("复制今日未完成", "Copy Today Active", "今日未完了をコピー"),
                            systemImage: "circle"
                        )
                    }
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        store.sendAction("quick-share", payload: "schedule_active")
                    } label: {
                        Label(
                            store.l10n("复制全部未完成", "Copy All Active", "未完了をすべてコピー"),
                            systemImage: "list.bullet"
                        )
                    }
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        store.sendAction("quick-share", payload: "schedule_done")
                    } label: {
                        Label(
                            store.l10n("复制全部已完成", "Copy All Done", "完了済みをすべてコピー"),
                            systemImage: "checkmark.seal"
                        )
                    }
                    Divider()
                    Button {
                        UISelectionFeedbackGenerator().selectionChanged()
                        store.sendAction("quick-share", payload: "open_modal")
                    } label: {
                        Label(
                            store.l10n("打开分享与导出...", "Share & Export...", "共有・エクスポート..."),
                            systemImage: "square.and.arrow.up"
                        )
                    }
                } label: {
                    Image(systemName: "square.and.arrow.up")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                        .frame(minWidth: 36, minHeight: 34)
                        .background(
                            Capsule().fill(Color.primary.opacity(store.isDark ? 0.12 : 0.06))
                        )
                        .contentShape(Capsule())
                }
                .accessibilityLabel(store.quickShareLabel)

                Button {
                    let feedback = UISelectionFeedbackGenerator()
                    feedback.selectionChanged()
                    store.sendAction("toggle-selection")
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: store.selectionMode ? "checkmark" : "checklist")
                            .font(.caption.weight(.semibold))
                        Text(store.selectionMode ? store.exitMultiSelectLabel : store.multiSelectLabel)
                            .font(.caption.weight(.medium))
                    }
                    .padding(.horizontal, 12)
                    .frame(minHeight: 34)
                    .background(
                        Capsule().fill(
                            store.selectionMode
                                ? Color.accentColor
                                : Color.primary.opacity(store.isDark ? 0.12 : 0.06)
                        )
                    )
                    .foregroundStyle(store.selectionMode ? Color.white : Color.primary)
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 16)

            // Row 2: Horizontal native project filter capsules
            if !store.projects.isEmpty || store.selectedProject != nil {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        projectCapsule(
                            label: store.allProjectsLabel,
                            count: allProjectsActiveCount,
                            isSelected: store.selectedProject == nil
                        ) {
                            selectProject(nil)
                        }

                        ForEach(store.projects) { project in
                            projectCapsule(
                                label: project.name,
                                count: project.activeCount,
                                isSelected: store.selectedProject == project.name
                            ) {
                                selectProject(project.name)
                            }
                        }

                        if store.unassignedCount > 0 || store.selectedProject == "__none__" {
                            projectCapsule(
                                label: store.unassignedLabel,
                                count: store.unassignedCount,
                                isSelected: store.selectedProject == "__none__"
                            ) {
                                selectProject("__none__")
                            }
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 2)
                }
            }

            // Row 3: Native iOS Segmented Picker (hidden in Kanban board mode)
            if store.viewMode != "board" {
                Picker(store.l10n("筛选任务状态", "Filter tasks", "タスクを絞り込み"), selection: filterBinding) {
                    Text("\(store.filterAllLabel) \(store.countAll)").tag("all")
                    Text("\(store.filterActiveLabel) \(store.countActive)").tag("active")
                    Text("\(store.filterDoneLabel) \(store.countDone)").tag("done")
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
            }
        }
        .padding(.top, 4)
        .padding(.bottom, 10)
        .background(store.canvasColor)
        .overlay(alignment: .bottom) {
            Divider().opacity(0.6)
        }
    }

    private func selectProject(_ next: String?) {
        guard store.selectedProject != next else { return }
        let feedback = UISelectionFeedbackGenerator()
        feedback.selectionChanged()
        store.selectedProject = next
        store.sendAction("set-project", payload: next ?? "")
    }

    @ViewBuilder
    private func projectCapsule(
        label: String,
        count: Int,
        isSelected: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 5) {
                Text(label)
                    .font(.subheadline.weight(isSelected ? .semibold : .regular))
                    .lineLimit(1)
                if count > 0 {
                    Text("\(count)")
                        .font(.caption2.monospacedDigit().weight(.medium))
                        .foregroundStyle(isSelected ? Color.white.opacity(0.88) : Color.secondary)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .foregroundStyle(isSelected ? Color.white : Color.primary)
            .background(
                Capsule().fill(
                    isSelected
                        ? Color.accentColor
                        : Color.primary.opacity(store.isDark ? 0.12 : 0.06)
                )
            )
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}
