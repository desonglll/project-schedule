import SwiftUI
import UIKit

struct NativeScheduleListView: View {
    @ObservedObject var store: NativeChromeStore
    @State private var completedExpanded: Bool = false
    @State private var showClearCompletedConfirm: Bool = false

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
                        message: store.l10n("还没有已完成的任务", "No completed tasks yet", "完了済みのタスクはまだありません")
                    )
                } else {
                    Section {
                        ForEach(doneTasks) { task in
                            NativeTaskRowView(store: store, task: task, queuedCount: queuedTasks.count)
                        }
                    } header: {
                        HStack {
                            Text(store.l10n("已完成 (\(doneTasks.count))", "Completed (\(doneTasks.count))", "完了済み (\(doneTasks.count))"))
                            Spacer()
                            Button(role: .destructive) {
                                showClearCompletedConfirm = true
                            } label: {
                                Text(store.l10n("清空", "Clear", "クリア"))
                                    .font(.caption.weight(.medium))
                            }
                        }
                    }
                }
            } else {
                if queuedTasks.isEmpty && scheduledTasks.isEmpty && doneTasks.isEmpty {
                    emptyStateRow(
                        icon: "tray",
                        message: store.l10n(
                            "当前筛选下暂无任务，点 + 新建",
                            "No tasks here. Tap + to create one.",
                            "表示するタスクがありません。+ から追加できます。"
                        )
                    )
                }

                if !queuedTasks.isEmpty {
                    Section {
                        ForEach(queuedTasks) { task in
                            NativeTaskRowView(store: store, task: task, queuedCount: queuedTasks.count)
                        }
                    } header: {
                        Label(
                            store.l10n("优先队列 (\(queuedTasks.count))", "Priority Queue (\(queuedTasks.count))", "優先キュー (\(queuedTasks.count))"),
                            systemImage: "flame.fill"
                        )
                        .foregroundStyle(.orange)
                    }
                }

                if !scheduledTasks.isEmpty {
                    Section {
                        ForEach(scheduledTasks) { task in
                            NativeTaskRowView(store: store, task: task, queuedCount: queuedTasks.count)
                        }
                    } header: {
                        Text(store.l10n("按排期 (\(scheduledTasks.count))", "Scheduled (\(scheduledTasks.count))", "スケジュール (\(scheduledTasks.count))"))
                    }
                }

                if store.filter == "all" && !doneTasks.isEmpty {
                    Section {
                        DisclosureGroup(isExpanded: $completedExpanded) {
                            ForEach(doneTasks) { task in
                                NativeTaskRowView(store: store, task: task, queuedCount: queuedTasks.count)
                            }
                        } label: {
                            HStack {
                                Text(store.l10n("已完成", "Completed", "完了済み"))
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(.secondary)
                                Text("\(doneTasks.count)")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(.secondary)
                                Spacer()
                                if completedExpanded {
                                    Button(role: .destructive) {
                                        showClearCompletedConfirm = true
                                    } label: {
                                        Text(store.l10n("清空", "Clear", "クリア"))
                                            .font(.caption.weight(.medium))
                                    }
                                    .buttonStyle(.borderless)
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
        .confirmationDialog(
            store.l10n(
                "清空当前列表中 \(doneTasks.count) 项已完成任务？",
                "Clear \(doneTasks.count) completed tasks?",
                "完了済み \(doneTasks.count) 件をクリアしますか？"
            ),
            isPresented: $showClearCompletedConfirm,
            titleVisibility: .visible
        ) {
            Button(
                store.l10n("清空 \(doneTasks.count) 项", "Clear \(doneTasks.count)", "\(doneTasks.count) 件をクリア"),
                role: .destructive
            ) {
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
                store.sendAction("clear-completed", payload: ["taskIds": doneTasks.map(\.id)])
            }
            Button(store.l10n("取消", "Cancel", "キャンセル"), role: .cancel) {}
        }
    }

    private var hasActiveFilter: Bool {
        !store.searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
            store.filter != "all" ||
            store.selectedProject != nil
    }

    private func resetFilters() {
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
    }

    private func emptyStateRow(icon: String, message: String) -> some View {
        Section {
            VStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 30))
                    .foregroundStyle(.secondary.opacity(0.6))
                Text(message)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                if hasActiveFilter {
                    Button {
                        resetFilters()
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
    }
}

struct NativeTaskRowView: View {
    @ObservedObject var store: NativeChromeStore
    let task: NativeTaskItem
    var queuedCount: Int = 0

    private var isSelected: Bool { store.selectedTaskIds.contains(task.id) }

    var body: some View {
        HStack(alignment: .top, spacing: 6) {
            if store.selectionMode {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 22))
                    .foregroundStyle(isSelected ? Color.accentColor : Color.secondary.opacity(0.6))
                    .frame(width: 40, height: 40)
                    .padding(.leading, -8)
                    .padding(.top, -8)
            } else {
                Button {
                    let feedback = UIImpactFeedbackGenerator(style: task.completed ? .light : .medium)
                    feedback.impactOccurred()
                    store.sendAction("task-toggle", payload: task.id)
                } label: {
                    Image(systemName: task.completed ? "checkmark.circle.fill" : "circle")
                        .font(.system(size: 22))
                        .foregroundStyle(task.completed ? Color.green : statusRingColor)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .padding(.leading, -10)
                .padding(.top, -10)
                .padding(.bottom, -10)
                .accessibilityLabel(
                    task.completed
                        ? store.l10n("取消完成 \(task.title)", "Mark \(task.title) active", "\(task.title) を未完了に戻す")
                        : store.l10n("标记完成 \(task.title)", "Complete \(task.title)", "\(task.title) を完了にする")
                )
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
                            .lineLimit(1)
                    }

                    if let statusBadge = activeStatusBadge {
                        Text(statusBadge.text)
                            .font(.caption2.weight(.medium))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(statusBadge.color.opacity(0.15)))
                            .foregroundStyle(statusBadge.color)
                            .lineLimit(1)
                    }

                    if task.subtaskTotal > 0 {
                        Label("\(task.subtaskDone)/\(task.subtaskTotal)", systemImage: "checklist")
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(task.subtaskDone == task.subtaskTotal ? .green : .secondary)
                    }

                    if task.hasPlan {
                        Label(store.l10n("计划", "Plan", "計画"), systemImage: "list.bullet.clipboard")
                            .font(.caption2.weight(.medium))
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
                }
            }

            Spacer(minLength: 0)
        }
        .padding(.vertical, 3)
        .contentShape(Rectangle())
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isButton)
        .onTapGesture {
            UISelectionFeedbackGenerator().selectionChanged()
            if store.selectionMode {
                store.sendAction("task-toggle-select", payload: task.id)
            } else {
                store.sendAction("open-task-detail", payload: task.id)
            }
        }
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            if !store.selectionMode {
                Button {
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    store.sendAction("task-toggle", payload: task.id)
                } label: {
                    Label(
                        task.completed
                            ? store.l10n("重新打开", "Reopen", "再開")
                            : store.l10n("完成", "Done", "完了"),
                        systemImage: task.completed ? "arrow.uturn.backward.circle" : "checkmark.circle"
                    )
                }
                .tint(task.completed ? .blue : .green)
            }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            if !store.selectionMode {
                Button(role: .destructive) {
                    UINotificationFeedbackGenerator().notificationOccurred(.warning)
                    store.sendAction("detail-delete-task", payload: task.id)
                } label: {
                    Label(store.l10n("删除", "Delete", "削除"), systemImage: "trash")
                }

                if !task.completed {
                    Button {
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                        store.sendAction(
                            task.queueOrder != nil ? "task-release-queue" : "task-jump-queue",
                            payload: task.id
                        )
                    } label: {
                        Label(
                            task.queueOrder != nil
                                ? store.l10n("移出优先", "Unqueue", "優先解除")
                                : store.l10n("插队置顶", "Prioritize", "最優先へ"),
                            systemImage: task.queueOrder != nil ? "arrow.down.circle" : "flame"
                        )
                    }
                    .tint(.orange)
                }
            }
        }
        .contextMenu {
            Menu {
                statusButton("todo", label: store.l10n("待办", "To Do", "未着手"), icon: "circle")
                statusButton("in_progress", label: store.l10n("进行中", "In Progress", "進行中"), icon: "play.circle")
                statusButton("in_review", label: store.l10n("待验收", "In Review", "レビュー待ち"), icon: "eye.circle")
                statusButton("blocked", label: store.l10n("阻塞", "Blocked", "ブロック"), icon: "exclamationmark.triangle")
                Divider()
                statusButton("done", label: store.l10n("已完成", "Done", "完了"), icon: "checkmark.circle.fill")
            } label: {
                Label(store.l10n("修改状态", "Set Status", "ステータス変更"), systemImage: "flag.circle")
            }

            if !task.completed {
                if let q = task.queueOrder {
                    if q > 0 {
                        Button {
                            store.sendAction("task-move-queue", payload: ["id": task.id, "delta": -1])
                        } label: {
                            Label(store.l10n("优先队列上移", "Move Up in Queue", "優先順位を上げる"), systemImage: "arrow.up")
                        }
                    }
                    if queuedCount > 0 && q < queuedCount - 1 {
                        Button {
                            store.sendAction("task-move-queue", payload: ["id": task.id, "delta": 1])
                        } label: {
                            Label(store.l10n("优先队列下移", "Move Down in Queue", "優先順位を下げる"), systemImage: "arrow.down")
                        }
                    }
                }
                Button {
                    store.sendAction(
                        task.queueOrder != nil ? "task-release-queue" : "task-jump-queue",
                        payload: task.id
                    )
                } label: {
                    Label(
                        task.queueOrder != nil
                            ? store.l10n("移出优先队列", "Remove from Queue", "優先キューから外す")
                            : store.l10n("插队到优先队列", "Jump to Front", "優先キューの先頭へ"),
                        systemImage: task.queueOrder != nil ? "arrow.down.circle" : "flame"
                    )
                }
            }

            Menu {
                Button {
                    store.sendAction("task-copy", payload: ["id": task.id, "format": "rich-plain"])
                } label: {
                    Label(store.l10n("复制完整纯文本", "Plain Text", "プレーンテキスト"), systemImage: "doc.plaintext")
                }
                Button {
                    store.sendAction("task-copy", payload: ["id": task.id, "format": "markdown"])
                } label: {
                    Label(store.l10n("复制 Markdown", "Markdown", "Markdown"), systemImage: "doc.richtext")
                }
                Button {
                    store.sendAction("task-copy", payload: ["id": task.id, "format": "plain-l1"])
                } label: {
                    Label(store.l10n("仅复制标题", "Title Only", "タイトルのみ"), systemImage: "text.alignleft")
                }
                Button {
                    store.sendAction("task-copy", payload: ["id": task.id, "format": "md-l12"])
                } label: {
                    Label(store.l10n("复制 Checkbox（含子任务）", "Checkboxes", "チェックリスト"), systemImage: "checklist")
                }
            } label: {
                Label(store.l10n("复制", "Copy", "コピー"), systemImage: "doc.on.doc")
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
        case "soon": return .orange.opacity(0.8)
        default: return .secondary
        }
    }

    private var activeStatusBadge: (text: String, color: Color)? {
        switch task.status {
        case "in_progress":
            return (store.l10n("进行中", "In Progress", "進行中"), .blue)
        case "in_review":
            return (store.l10n("待验收", "In Review", "レビュー待ち"), .purple)
        case "blocked":
            return (store.l10n("阻塞", "Blocked", "ブロック"), .red)
        default:
            return nil
        }
    }
}
