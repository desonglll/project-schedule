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

    private var isZh: Bool { store.locale.hasPrefix("zh") }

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
                    name: isZh ? "未分配里程碑" : "No Milestone",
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
                Section {
                    VStack(spacing: 10) {
                        Image(systemName: "square.stack.3d.up")
                            .font(.system(size: 30))
                            .foregroundStyle(.secondary.opacity(0.6))
                        Text(isZh ? "暂无里程碑任务，点右下角 + 新建" : "No milestone tasks yet.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 36)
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
                                        let feedback = UIImpactFeedbackGenerator(style: .light)
                                        feedback.impactOccurred()
                                        store.openComposer(workItem: bucket.name)
                                    } label: {
                                        Image(systemName: "plus.circle")
                                            .font(.subheadline)
                                            .foregroundStyle(Color.accentColor)
                                    }
                                    .buttonStyle(.borderless)
                                }
                            }
                        }
                    }
                }
            }

            Section {
                Color.clear
                    .frame(height: 76)
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(store.canvasColor)
        .refreshable {
            store.sendAction("pull-refresh")
            try? await Task.sleep(nanoseconds: 550_000_000)
        }
    }
}

private struct NativeKanbanColumnSpec: Identifiable {
    let id: String
    let titleZh: String
    let titleEn: String
    let color: Color
    let symbol: String
}

struct NativeKanbanBoardView: View {
    @ObservedObject var store: NativeChromeStore

    private var isZh: Bool { store.locale.hasPrefix("zh") }

    private let columns: [NativeKanbanColumnSpec] = [
        NativeKanbanColumnSpec(id: "todo", titleZh: "待办", titleEn: "To Do", color: .secondary, symbol: "circle"),
        NativeKanbanColumnSpec(id: "in_progress", titleZh: "进行中", titleEn: "In Progress", color: .blue, symbol: "play.circle.fill"),
        NativeKanbanColumnSpec(id: "in_review", titleZh: "待验收", titleEn: "In Review", color: .purple, symbol: "eye.circle.fill"),
        NativeKanbanColumnSpec(id: "blocked", titleZh: "阻塞", titleEn: "Blocked", color: .red, symbol: "exclamationmark.triangle.fill"),
        NativeKanbanColumnSpec(id: "done", titleZh: "已完成", titleEn: "Done", color: .green, symbol: "checkmark.circle.fill"),
    ]

    private var allBoardTasks: [NativeTaskItem] {
        var combined = store.tasks
        let ids = Set(combined.map(\.id))
        combined.append(contentsOf: store.completedTasks.filter { !ids.contains($0.id) })
        return combined
    }

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            LazyHStack(alignment: .top, spacing: 14) {
                ForEach(columns) { col in
                    let items = allBoardTasks.filter { $0.status == col.id }
                    kanbanColumn(col, items: items)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 100)
        }
        .background(store.canvasColor)
    }

    private func kanbanColumn(_ col: NativeKanbanColumnSpec, items: [NativeTaskItem]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: col.symbol)
                    .font(.subheadline)
                    .foregroundStyle(col.color)

                Text(isZh ? col.titleZh : col.titleEn)
                    .font(.subheadline.weight(.semibold))

                Text("\(items.count)")
                    .font(.caption.monospacedDigit().weight(.medium))
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(Color.secondary.opacity(0.14)))
                    .foregroundStyle(.secondary)

                Spacer()

                if col.id != "done" {
                    Button {
                        let feedback = UIImpactFeedbackGenerator(style: .light)
                        feedback.impactOccurred()
                        store.openComposer(status: col.id)
                    } label: {
                        Image(systemName: "plus")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 12)
            .padding(.top, 12)

            ScrollView(.vertical, showsIndicators: false) {
                LazyVStack(spacing: 8) {
                    if items.isEmpty {
                        Text(isZh ? "暂无任务" : "Empty")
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
        VStack(alignment: .leading, spacing: 6) {
            if !task.project.isEmpty || !task.workItem.isEmpty {
                HStack(spacing: 5) {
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
                        .foregroundStyle(task.deadlineTone == "overdue" && !task.completed ? .red : .secondary)
                }
                if task.subtaskTotal > 0 {
                    Label("\(task.subtaskDone)/\(task.subtaskTotal)", systemImage: "checklist")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
                if task.hasPlan {
                    Image(systemName: "list.bullet.clipboard")
                        .font(.caption2)
                        .foregroundStyle(.blue)
                }
                Spacer()
            }
        }
        .padding(11)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(store.isDark ? Color(uiColor: .secondarySystemGroupedBackground) : Color.white)
        )
        .shadow(color: Color.black.opacity(store.isDark ? 0.2 : 0.05), radius: 3, y: 1)
        .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .onTapGesture {
            let feedback = UISelectionFeedbackGenerator()
            feedback.selectionChanged()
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
                            Label(isZh ? target.titleZh : target.titleEn, systemImage: "checkmark")
                        } else {
                            Label(isZh ? target.titleZh : target.titleEn, systemImage: target.symbol)
                        }
                    }
                }
            } label: {
                Label(isZh ? "移动到列" : "Move to Column", systemImage: "arrow.left.arrow.right")
            }

            Button {
                store.sendAction("detail-share-task", payload: task.id)
            } label: {
                Label(isZh ? "分享 / 导出" : "Share", systemImage: "square.and.arrow.up")
            }

            Divider()

            Button(role: .destructive) {
                store.sendAction("detail-delete-task", payload: task.id)
            } label: {
                Label(isZh ? "删除任务" : "Delete", systemImage: "trash")
            }
        }
    }
}
