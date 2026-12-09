import SwiftUI
import UIKit

struct NativeScheduleListView: View {
    @ObservedObject var store: NativeChromeStore
    @State private var completedExpanded: Bool = false

    private var isZh: Bool { store.locale.hasPrefix("zh") }

    private var queuedTasks: [NativeTaskItem] {
        store.tasks.filter { !$0.completed && $0.queueOrder != nil }
    }

    private var scheduledTasks: [NativeTaskItem] {
        store.tasks.filter { !$0.completed && $0.queueOrder == nil }
    }

    private var doneTasks: [NativeTaskItem] {
        if store.filter == "done" {
            return store.tasks.filter { $0.completed }
        }
        return store.completedTasks
    }

    var body: some View {
        List {
            if store.filter == "done" {
                if doneTasks.isEmpty {
                    emptyStateRow(
                        icon: "checkmark.circle",
                        message: isZh ? "还没有已完成的任务" : "No completed tasks yet"
                    )
                } else {
                    Section {
                        ForEach(doneTasks) { task in
                            NativeTaskRowView(store: store, task: task)
                        }
                    } header: {
                        HStack {
                            Text(isZh ? "已完成 (\(doneTasks.count))" : "Completed (\(doneTasks.count))")
                            Spacer()
                            Button(role: .destructive) {
                                store.sendAction("clear-completed")
                            } label: {
                                Text(isZh ? "清空" : "Clear")
                                    .font(.caption.weight(.medium))
                            }
                        }
                    }
                }
            } else {
                if queuedTasks.isEmpty && scheduledTasks.isEmpty && doneTasks.isEmpty {
                    emptyStateRow(
                        icon: "tray",
                        message: isZh ? "当前筛选下暂无任务，点右下角 + 新建" : "No tasks here. Tap + to create one."
                    )
                }

                if !queuedTasks.isEmpty {
                    Section {
                        ForEach(queuedTasks) { task in
                            NativeTaskRowView(store: store, task: task)
                        }
                    } header: {
                        Label(
                            isZh ? "优先队列 (\(queuedTasks.count))" : "Priority Queue (\(queuedTasks.count))",
                            systemImage: "flame.fill"
                        )
                        .foregroundStyle(.orange)
                    }
                }

                if !scheduledTasks.isEmpty {
                    Section {
                        ForEach(scheduledTasks) { task in
                            NativeTaskRowView(store: store, task: task)
                        }
                    } header: {
                        Text(isZh ? "按排期 (\(scheduledTasks.count))" : "Scheduled (\(scheduledTasks.count))")
                    }
                }

                if store.filter == "all" && !doneTasks.isEmpty {
                    Section {
                        DisclosureGroup(isExpanded: $completedExpanded) {
                            ForEach(doneTasks) { task in
                                NativeTaskRowView(store: store, task: task)
                            }
                        } label: {
                            HStack {
                                Text(isZh ? "已完成" : "Completed")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(.secondary)
                                Text("\(doneTasks.count)")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(.secondary)
                                Spacer()
                                if completedExpanded {
                                    Button(role: .destructive) {
                                        store.sendAction("clear-completed")
                                    } label: {
                                        Text(isZh ? "清空" : "Clear")
                                            .font(.caption.weight(.medium))
                                    }
                                    .buttonStyle(.borderless)
                                }
                            }
                        }
                    }
                }
            }

            // Bottom clearance spacer so the last row scrolls cleanly above the Liquid Glass tab bar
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
            let feedback = UIImpactFeedbackGenerator(style: .light)
            feedback.impactOccurred()
            store.sendAction("pull-refresh")
            try? await Task.sleep(nanoseconds: 550_000_000)
        }
    }

    private func emptyStateRow(icon: String, message: String) -> some View {
        Section {
            VStack(spacing: 10) {
                Image(systemName: icon)
                    .font(.system(size: 30))
                    .foregroundStyle(.secondary.opacity(0.6))
                Text(message)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 36)
            .listRowBackground(Color.clear)
        }
    }
}

struct NativeTaskRowView: View {
    @ObservedObject var store: NativeChromeStore
    let task: NativeTaskItem

    private var isZh: Bool { store.locale.hasPrefix("zh") }
    private var isSelected: Bool { store.selectedTaskIds.contains(task.id) }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if store.selectionMode {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 22))
                    .foregroundStyle(isSelected ? Color.accentColor : Color.secondary.opacity(0.6))
                    .padding(.top, 1)
            } else {
                Button {
                    let feedback = UIImpactFeedbackGenerator(style: task.completed ? .light : .medium)
                    feedback.impactOccurred()
                    store.sendAction("task-toggle", payload: task.id)
                } label: {
                    Image(systemName: task.completed ? "checkmark.circle.fill" : "circle")
                        .font(.system(size: 22))
                        .foregroundStyle(task.completed ? Color.green : statusRingColor)
                        .padding(.top, 1)
                }
                .buttonStyle(.plain)
            }

            VStack(alignment: .leading, spacing: 5) {
                if !task.project.isEmpty || !task.workItem.isEmpty || task.queueOrder != nil {
                    HStack(spacing: 6) {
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
                    .font(.body.weight(task.completed ? .regular : .medium))
                    .strikethrough(task.completed)
                    .foregroundStyle(task.completed ? .secondary : .primary)
                    .lineLimit(2)

                HStack(spacing: 8) {
                    if !task.deadlineLabel.isEmpty {
                        Label(task.deadlineLabel, systemImage: "calendar")
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(deadlineColor)
                    }

                    if let statusBadge = activeStatusBadge {
                        Text(statusBadge.text)
                            .font(.caption2.weight(.medium))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(statusBadge.color.opacity(0.15)))
                            .foregroundStyle(statusBadge.color)
                    }

                    if task.subtaskTotal > 0 {
                        Label("\(task.subtaskDone)/\(task.subtaskTotal)", systemImage: "checklist")
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(.secondary)
                    }

                    if task.hasPlan {
                        Label("Plan", systemImage: "list.bullet.clipboard")
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(.blue)
                    }

                    if task.attachmentCount > 0 {
                        Label("\(task.attachmentCount)", systemImage: "paperclip")
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                }
            }

            Spacer(minLength: 0)
        }
        .padding(.vertical, 3)
        .contentShape(Rectangle())
        .onTapGesture {
            if store.selectionMode {
                let feedback = UISelectionFeedbackGenerator()
                feedback.selectionChanged()
                store.sendAction("task-toggle-select", payload: task.id)
            } else {
                let feedback = UISelectionFeedbackGenerator()
                feedback.selectionChanged()
                store.sendAction("open-task-detail", payload: task.id)
            }
        }
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            Button {
                let feedback = UINotificationFeedbackGenerator()
                feedback.notificationOccurred(.success)
                store.sendAction("task-toggle", payload: task.id)
            } label: {
                Label(
                    task.completed ? (isZh ? "重新打开" : "Reopen") : (isZh ? "完成" : "Done"),
                    systemImage: task.completed ? "arrow.uturn.backward.circle" : "checkmark.circle"
                )
            }
            .tint(task.completed ? .blue : .green)
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                let feedback = UINotificationFeedbackGenerator()
                feedback.notificationOccurred(.warning)
                store.sendAction("detail-delete-task", payload: task.id)
            } label: {
                Label(isZh ? "删除" : "Delete", systemImage: "trash")
            }

            if !task.completed {
                Button {
                    let feedback = UIImpactFeedbackGenerator(style: .medium)
                    feedback.impactOccurred()
                    store.sendAction(
                        task.queueOrder != nil ? "task-release-queue" : "task-jump-queue",
                        payload: task.id
                    )
                } label: {
                    Label(
                        task.queueOrder != nil
                            ? (isZh ? "移出优先" : "Unqueue")
                            : (isZh ? "插队置顶" : "Prioritize"),
                        systemImage: task.queueOrder != nil ? "arrow.down.circle" : "flame"
                    )
                }
                .tint(.orange)
            }
        }
        .contextMenu {
            Menu {
                statusButton("todo", label: isZh ? "待办" : "To Do", icon: "circle")
                statusButton("in_progress", label: isZh ? "进行中" : "In Progress", icon: "play.circle")
                statusButton("in_review", label: isZh ? "待验收" : "In Review", icon: "eye.circle")
                statusButton("blocked", label: isZh ? "阻塞" : "Blocked", icon: "exclamationmark.triangle")
                Divider()
                statusButton("done", label: isZh ? "已完成" : "Done", icon: "checkmark.circle.fill")
            } label: {
                Label(isZh ? "修改状态" : "Set Status", systemImage: "flag.circle")
            }

            if !task.completed {
                Button {
                    store.sendAction(
                        task.queueOrder != nil ? "task-release-queue" : "task-jump-queue",
                        payload: task.id
                    )
                } label: {
                    Label(
                        task.queueOrder != nil
                            ? (isZh ? "移出优先队列" : "Remove from Queue")
                            : (isZh ? "插队到优先队列" : "Jump to Front"),
                        systemImage: task.queueOrder != nil ? "arrow.down.circle" : "flame"
                    )
                }
            }

            Menu {
                Button {
                    store.sendAction("task-copy", payload: ["id": task.id, "format": "rich-plain"])
                } label: {
                    Label(isZh ? "复制完整纯文本" : "Plain Text", systemImage: "doc.plaintext")
                }
                Button {
                    store.sendAction("task-copy", payload: ["id": task.id, "format": "markdown"])
                } label: {
                    Label(isZh ? "复制 Markdown" : "Markdown", systemImage: "doc.richtext")
                }
                Button {
                    store.sendAction("task-copy", payload: ["id": task.id, "format": "plain-l1"])
                } label: {
                    Label(isZh ? "仅复制标题" : "Title Only", systemImage: "text.alignleft")
                }
                Button {
                    store.sendAction("task-copy", payload: ["id": task.id, "format": "md-l12"])
                } label: {
                    Label(isZh ? "复制 Checkbox（含子任务）" : "Checkboxes", systemImage: "checklist")
                }
            } label: {
                Label(isZh ? "复制" : "Copy", systemImage: "doc.on.doc")
            }

            Button {
                store.sendAction("detail-share-task", payload: task.id)
            } label: {
                Label(isZh ? "分享 / 导出" : "Share", systemImage: "square.and.arrow.up")
            }

            Button {
                store.sendAction("task-start-multiselect", payload: task.id)
            } label: {
                Label(isZh ? "多选此任务" : "Select", systemImage: "checklist")
            }

            Divider()

            Button(role: .destructive) {
                store.sendAction("detail-delete-task", payload: task.id)
            } label: {
                Label(isZh ? "删除任务" : "Delete", systemImage: "trash")
            }
        }
    }

    private func statusButton(_ targetStatus: String, label: String, icon: String) -> some View {
        Button {
            store.sendAction("task-set-status", payload: ["id": task.id, "status": targetStatus])
        } label: {
            if task.status == targetStatus {
                Label(label, systemImage: "checkmark")
            } else {
                Label(label, systemImage: icon)
            }
        }
    }

    private var statusRingColor: Color {
        switch task.status {
        case "in_progress": return .blue
        case "in_review": return .purple
        case "blocked": return .red
        default: return .secondary.opacity(0.6)
        }
    }

    private var deadlineColor: Color {
        if task.completed { return .secondary }
        switch task.deadlineTone {
        case "overdue": return .red
        case "today": return .orange
        default: return .secondary
        }
    }

    private var activeStatusBadge: (text: String, color: Color)? {
        switch task.status {
        case "in_progress":
            return (isZh ? "进行中" : "In Progress", .blue)
        case "in_review":
            return (isZh ? "待验收" : "In Review", .purple)
        case "blocked":
            return (isZh ? "阻塞" : "Blocked", .red)
        default:
            return nil
        }
    }
}
