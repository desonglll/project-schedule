import SwiftUI
import UIKit

private struct NativeMilestoneBucket: Identifiable {
    let id: String
    let name: String
    let isUnassigned: Bool
    let tasks: [NativeTaskItem]

    var doneCount: Int { tasks.filter(\.completed).count }
}

struct NativeMilestoneGroupView: View {
    @ObservedObject var store: NativeChromeStore
    @State private var collapsedIds: Set<String> = []

    private var buckets: [NativeMilestoneBucket] {
        var allItems = store.tasks
        if store.filter == "all" {
            let existingIds = Set(allItems.map(\.id))
            allItems.append(contentsOf: store.completedTasks.filter { !existingIds.contains($0.id) })
        }

        var map: [String: [NativeTaskItem]] = [:]
        var unassigned: [NativeTaskItem] = []

        for item in allItems {
            let ms = item.workItem.trimmingCharacters(in: .whitespacesAndNewlines)
            if ms.isEmpty {
                unassigned.append(item)
            } else {
                map[ms, default: []].append(item)
            }
        }

        // Natural numeric sorting (M9 precedes M10)
        let sortedKeys = map.keys.sorted { lhs, rhs in
            lhs.localizedStandardCompare(rhs) == .orderedAscending
        }

        var result = sortedKeys.map { key in
            NativeMilestoneBucket(id: key, name: key, isUnassigned: false, tasks: map[key] ?? [])
        }
        if !unassigned.isEmpty {
            result.append(
                NativeMilestoneBucket(
                    id: "__none__",
                    name: store.l10n("未分配里程碑", "No Milestone", "マイルストーンなし"),
                    isUnassigned: true,
                    tasks: unassigned
                )
            )
        }
        return result
    }

    var body: some View {
        List {
            if buckets.isEmpty {
                let hasFilter = !store.searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                    store.filter != "all" ||
                    store.selectedProject != nil
                Section {
                    VStack(spacing: 12) {
                        Image(systemName: "square.stack.3d.up")
                            .font(.system(size: 30))
                            .foregroundStyle(.secondary.opacity(0.6))
                        Text(store.l10n("暂无里程碑任务，点 + 新建", "No milestone tasks yet.", "マイルストーンのタスクがありません。"))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        if hasFilter {
                            Button {
                                UISelectionFeedbackGenerator().selectionChanged()
                                if !store.searchQuery.isEmpty {
                                    store.searchQuery = ""
                                    store.sendAction("set-search", payload: "")
                                }
                                if store.filter != "all" {
                                    store.filter = "all"
                                    store.sendAction("set-filter", payload: "all")
                                }
                                if store.selectedProject != nil {
                                    store.selectedProject = nil
                                    store.sendAction("set-project", payload: "")
                                }
                            } label: {
                                Label(
                                    store.l10n("重置筛选", "Reset Filters", "フィルターをリセット"),
                                    systemImage: "arrow.counterclockwise"
                                )
                                .font(.subheadline.weight(.medium))
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        } else {
                            Button {
                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                store.openComposer()
                            } label: {
                                Label(
                                    store.l10n("新建任务", "New Task", "タスクを追加"),
                                    systemImage: "plus"
                                )
                                .font(.subheadline.weight(.medium))
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 32)
                    .listRowBackground(Color.clear)
                }
            } else {
                ForEach(buckets) { bucket in
                    let isExpanded = Binding<Bool>(
                        get: { !collapsedIds.contains(bucket.id) },
                        set: { expanded in
                            if expanded {
                                collapsedIds.remove(bucket.id)
                            } else {
                                collapsedIds.insert(bucket.id)
                            }
                        }
                    )

                    Section {
                        DisclosureGroup(isExpanded: isExpanded) {
                            ForEach(bucket.tasks) { task in
                                NativeTaskRowView(store: store, task: task)
                            }
                        } label: {
                            HStack(spacing: 8) {
                                Image(systemName: bucket.isUnassigned ? "tray" : "flag.fill")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(bucket.isUnassigned ? Color.secondary : Color.accentColor)

                                Text(bucket.name)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.primary)
                                    .lineLimit(1)

                                Text("\(bucket.doneCount)/\(bucket.tasks.count)")
                                    .font(.caption2.monospacedDigit().weight(.medium))
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Capsule().fill(Color.secondary.opacity(0.14)))
                                    .foregroundStyle(.secondary)

                                Spacer()

                                if !bucket.isUnassigned {
                                    Button {
                                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                        store.openComposer(workItem: bucket.name)
                                    } label: {
                                        Image(systemName: "plus.circle")
                                            .font(.subheadline)
                                            .foregroundStyle(Color.accentColor)
                                            .frame(width: 32, height: 32)
                                            .contentShape(Circle())
                                    }
                                    .buttonStyle(.borderless)
                                    .accessibilityLabel(
                                        store.l10n(
                                            "在 \(bucket.name) 中新建任务",
                                            "Add task in \(bucket.name)",
                                            "\(bucket.name) にタスクを追加"
                                        )
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(store.canvasColor)
        .refreshable {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            store.sendAction("pull-refresh")
            try? await Task.sleep(nanoseconds: 550_000_000)
        }
    }
}

private struct NativeKanbanColumnSpec: Identifiable {
    let id: String
    let titleZh: String
    let titleEn: String
    let titleJa: String
    let color: Color
    let symbol: String
}

struct NativeKanbanBoardView: View {
    @ObservedObject var store: NativeChromeStore

    private let columns: [NativeKanbanColumnSpec] = [
        NativeKanbanColumnSpec(id: "todo", titleZh: "待办", titleEn: "To Do", titleJa: "未着手", color: .secondary, symbol: "circle"),
        NativeKanbanColumnSpec(id: "in_progress", titleZh: "进行中", titleEn: "In Progress", titleJa: "進行中", color: .blue, symbol: "play.circle.fill"),
        NativeKanbanColumnSpec(id: "in_review", titleZh: "待验收", titleEn: "In Review", titleJa: "レビュー待ち", color: .purple, symbol: "eye.circle.fill"),
        NativeKanbanColumnSpec(id: "blocked", titleZh: "阻塞", titleEn: "Blocked", titleJa: "ブロック", color: .red, symbol: "exclamationmark.triangle.fill"),
        NativeKanbanColumnSpec(id: "done", titleZh: "已完成", titleEn: "Done", titleJa: "完了", color: .green, symbol: "checkmark.circle.fill"),
    ]

    private var groupedByStatus: [String: [NativeTaskItem]] {
        var combined = store.tasks
        let ids = Set(combined.map(\.id))
        combined.append(contentsOf: store.completedTasks.filter { !ids.contains($0.id) })
        return Dictionary(grouping: combined, by: \.status)
    }

    var body: some View {
        let byStatus = groupedByStatus
        boardScrollView(byStatus: byStatus)
            .background(store.canvasColor)
    }

    @ViewBuilder
    private func boardScrollView(byStatus: [String: [NativeTaskItem]]) -> some View {
        if #available(iOS 17.0, *) {
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 14) {
                    ForEach(columns) { col in
                        kanbanColumn(col, items: byStatus[col.id] ?? [])
                    }
                }
                .scrollTargetLayout()
                .padding(.horizontal, 16)
                .padding(.top, 12)
                .padding(.bottom, 12)
            }
            .scrollTargetBehavior(.viewAligned)
        } else {
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 14) {
                    ForEach(columns) { col in
                        kanbanColumn(col, items: byStatus[col.id] ?? [])
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 12)
                .padding(.bottom, 12)
            }
        }
    }

    private func columnTitle(_ col: NativeKanbanColumnSpec) -> String {
        store.l10n(col.titleZh, col.titleEn, col.titleJa)
    }

    private func kanbanColumn(_ col: NativeKanbanColumnSpec, items: [NativeTaskItem]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: col.symbol)
                    .font(.subheadline)
                    .foregroundStyle(col.color)

                Text(columnTitle(col))
                    .font(.subheadline.weight(.semibold))

                Text("\(items.count)")
                    .font(.caption.monospacedDigit().weight(.medium))
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(Color.secondary.opacity(0.14)))
                    .foregroundStyle(.secondary)

                Spacer()

                if col.id != "done" && !store.selectionMode {
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        store.openComposer(status: col.id)
                    } label: {
                        Image(systemName: "plus")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .frame(width: 34, height: 34)
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(
                        store.l10n(
                            "在\(col.titleZh)列新建任务",
                            "Add task to \(col.titleEn)",
                            "\(col.titleJa) にタスクを追加"
                        )
                    )
                }
            }
            .padding(.horizontal, 12)
            .padding(.top, 10)

            ScrollView(.vertical, showsIndicators: false) {
                LazyVStack(spacing: 8) {
                    if items.isEmpty {
                        Text(store.l10n("暂无任务", "Empty", "タスクなし"))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 24)
                    } else {
                        ForEach(items) { task in
                            kanbanCard(task)
                        }
                    }
                }
                .padding(.horizontal, 10)
                .padding(.bottom, 12)
            }
            .refreshable {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("pull-refresh")
                try? await Task.sleep(nanoseconds: 550_000_000)
            }
        }
        .frame(width: 292)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(store.isDark ? Color.white.opacity(0.05) : Color.black.opacity(0.035))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.06), lineWidth: 0.5)
        )
    }

    private func kanbanCard(_ task: NativeTaskItem) -> some View {
        let isSelected = store.selectedTaskIds.contains(task.id)
        return VStack(alignment: .leading, spacing: 6) {
            if store.selectionMode || task.queueOrder != nil || !task.project.isEmpty || !task.workItem.isEmpty {
                HStack(spacing: 5) {
                    if store.selectionMode {
                        Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundStyle(isSelected ? Color.accentColor : Color.secondary.opacity(0.6))
                    }
                    if let q = task.queueOrder {
                        Label("#\(q + 1)", systemImage: "flame.fill")
                            .font(.caption2.monospacedDigit().weight(.semibold))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Capsule().fill(Color.orange.opacity(0.16)))
                            .foregroundStyle(.orange)
                    }
                    if !task.project.isEmpty {
                        Text(task.project)
                            .font(.caption2.weight(.medium))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Capsule().fill(Color.indigo.opacity(0.14)))
                            .foregroundStyle(.indigo)
                            .lineLimit(1)
                    }
                    if !task.workItem.isEmpty {
                        Text(task.workItem)
                            .font(.caption2)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Capsule().fill(Color.secondary.opacity(0.14)))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
            }

            Text(task.title)
                .font(.subheadline.weight(.medium))
                .strikethrough(task.completed)
                .foregroundStyle(task.completed ? .secondary : .primary)
                .lineLimit(3)

            HStack(spacing: 8) {
                if !task.deadlineLabel.isEmpty {
                    Label(task.deadlineLabel, systemImage: "calendar")
                        .font(.caption2)
                        .foregroundStyle(cardDeadlineColor(task))
                        .lineLimit(1)
                }
                if task.subtaskTotal > 0 {
                    Label("\(task.subtaskDone)/\(task.subtaskTotal)", systemImage: "checklist")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(task.subtaskDone == task.subtaskTotal ? .green : .secondary)
                }
                if task.hasPlan {
                    Image(systemName: "list.bullet.clipboard")
                        .font(.caption2)
                        .foregroundStyle(.blue)
                }
                if task.hasDetails {
                    Image(systemName: "doc.text")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                if task.attachmentCount > 0 {
                    Label("\(task.attachmentCount)", systemImage: "paperclip")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
                Spacer()
            }
        }
        .padding(11)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(
                    store.selectionMode && isSelected
                        ? Color.accentColor.opacity(store.isDark ? 0.22 : 0.1)
                        : (store.isDark ? Color(uiColor: .secondarySystemGroupedBackground) : Color.white)
                )
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(
                    store.selectionMode && isSelected ? Color.accentColor : Color.clear,
                    lineWidth: 1.5
                )
        )
        .shadow(color: Color.black.opacity(store.isDark ? 0.2 : 0.05), radius: 3, y: 1)
        .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .onTapGesture {
            UISelectionFeedbackGenerator().selectionChanged()
            if store.selectionMode {
                store.sendAction("task-toggle-select", payload: task.id)
            } else {
                store.sendAction("open-task-detail", payload: task.id)
            }
        }
        .contextMenu {
            Menu {
                ForEach(columns) { target in
                    Button {
                        store.sendAction("task-set-status", payload: ["id": task.id, "status": target.id])
                    } label: {
                        if task.status == target.id {
                            Label(columnTitle(target), systemImage: "checkmark")
                        } else {
                            Label(columnTitle(target), systemImage: target.symbol)
                        }
                    }
                }
            } label: {
                Label(store.l10n("移动到列", "Move to Column", "列を移動"), systemImage: "arrow.left.arrow.right")
            }

            Button {
                store.sendAction("task-copy", payload: ["id": task.id, "format": "rich-plain"])
            } label: {
                Label(store.l10n("复制内容", "Copy", "コピー"), systemImage: "doc.on.doc")
            }

            Button {
                store.sendAction("detail-share-task", payload: task.id)
            } label: {
                Label(store.l10n("分享 / 导出", "Share", "共有・エクスポート"), systemImage: "square.and.arrow.up")
            }

            Button {
                store.sendAction("task-start-multiselect", payload: task.id)
            } label: {
                Label(store.l10n("多选此任务", "Select", "選択モード"), systemImage: "checklist")
            }

            Divider()

            Button(role: .destructive) {
                store.sendAction("detail-delete-task", payload: task.id)
            } label: {
                Label(store.l10n("删除任务", "Delete", "削除"), systemImage: "trash")
            }
        }
    }

    private func cardDeadlineColor(_ task: NativeTaskItem) -> Color {
        if task.completed { return .secondary }
        switch task.deadlineTone {
        case "overdue": return .red
        case "today": return .orange
        case "soon": return .orange.opacity(0.8)
        default: return .secondary
        }
    }
}
