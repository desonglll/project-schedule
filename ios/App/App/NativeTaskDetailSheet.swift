import SwiftUI
import UIKit

struct NativeTaskDetailSheet: View {
    @ObservedObject var store: NativeChromeStore
    let task: NativeTaskDetail
    @Environment(\.dismiss) private var dismiss

    @State private var title: String
    @State private var status: String
    @State private var deadlineDate: Date
    @State private var includeTime: Bool
    @State private var isQueued: Bool
    @State private var project: String
    @State private var workItem: String
    @State private var details: String
    @State private var plan: String
    @State private var subtasks: [NativeSubtaskItem]
    @State private var newSubtaskTitle: String = ""
    @State private var showDeleteConfirm: Bool = false

    private var isZh: Bool { store.locale.hasPrefix("zh") }

    init(store: NativeChromeStore, task: NativeTaskDetail) {
        self.store = store
        self.task = task
        let parsed = NativeDateHelper.parseDeadline(task.deadline)
        _title = State(initialValue: task.title)
        _status = State(initialValue: task.status)
        _deadlineDate = State(initialValue: parsed.date)
        _includeTime = State(initialValue: parsed.hasSpecificTime)
        _isQueued = State(initialValue: task.isQueued)
        _project = State(initialValue: task.project)
        _workItem = State(initialValue: task.workItem)
        _details = State(initialValue: task.details)
        _plan = State(initialValue: task.plan)
        _subtasks = State(initialValue: task.subtasks)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(isZh ? "任务信息" : "Task") {
                    TextField(isZh ? "任务标题" : "Title", text: $title, axis: .vertical)
                        .font(.body.weight(.medium))
                        .lineLimit(1...4)

                    Picker(isZh ? "状态" : "Status", selection: $status) {
                        Text(isZh ? "待办" : "To Do").tag("todo")
                        Text(isZh ? "进行中" : "In Progress").tag("in_progress")
                        Text(isZh ? "待验收" : "In Review").tag("in_review")
                        Text(isZh ? "阻塞" : "Blocked").tag("blocked")
                        Text(isZh ? "已完成" : "Done").tag("done")
                    }

                    DatePicker(
                        isZh ? "截止时间" : "Deadline",
                        selection: $deadlineDate,
                        displayedComponents: includeTime ? [.date, .hourAndMinute] : [.date]
                    )

                    Toggle(isZh ? "指定具体时间" : "Specific Time", isOn: $includeTime)

                    Toggle(isZh ? "优先队列插队" : "Priority Queue", isOn: $isQueued)
                }

                Section(isZh ? "归属" : "Organization") {
                    HStack {
                        Image(systemName: "folder")
                            .foregroundStyle(.secondary)
                        TextField(isZh ? "项目组" : "Project", text: $project)
                        if !store.projects.isEmpty {
                            Menu {
                                Button(isZh ? "不分配" : "None") { project = "" }
                                Divider()
                                ForEach(store.projects) { item in
                                    Button(item.name) { project = item.name }
                                }
                            } label: {
                                Image(systemName: "chevron.up.chevron.down")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }

                    HStack {
                        Image(systemName: "flag")
                            .foregroundStyle(.secondary)
                        TextField(isZh ? "里程碑" : "Milestone", text: $workItem)
                        let options = store.milestones(for: project)
                        if !options.isEmpty {
                            Menu {
                                Button(isZh ? "不分配" : "None") { workItem = "" }
                                Divider()
                                ForEach(options, id: \.self) { ms in
                                    Button(ms) { workItem = ms }
                                }
                            } label: {
                                Image(systemName: "chevron.up.chevron.down")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }

                Section {
                    TextEditor(text: $plan)
                        .font(.system(.subheadline, design: .monospaced))
                        .frame(minHeight: 110)

                    HStack(spacing: 12) {
                        Button {
                            let template = isZh
                                ? "## 目标\n- \n\n## 实现步骤\n1. \n2. \n\n## 验收标准\n- "
                                : "## Goal\n- \n\n## Steps\n1. \n2. \n\n## Acceptance\n- "
                            if plan.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                                plan = template
                            } else {
                                plan += "\n\n" + template
                            }
                        } label: {
                            Label(isZh ? "插入计划模板" : "Template", systemImage: "wand.and.stars")
                                .font(.caption.weight(.medium))
                        }
                        .buttonStyle(.bordered)

                        if !plan.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            Button {
                                UIPasteboard.general.string = plan
                                let feedback = UINotificationFeedbackGenerator()
                                feedback.notificationOccurred(.success)
                            } label: {
                                Label(isZh ? "复制计划" : "Copy Plan", systemImage: "doc.on.doc")
                                    .font(.caption.weight(.medium))
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                } header: {
                    Label(isZh ? "执行计划 (Plan)" : "Execution Plan", systemImage: "list.bullet.clipboard")
                }

                Section(isZh ? "任务备注 (Details)" : "Details") {
                    TextEditor(text: $details)
                        .font(.subheadline)
                        .frame(minHeight: 84)
                }

                Section {
                    ForEach($subtasks) { $sub in
                        HStack(spacing: 10) {
                            Button {
                                let feedback = UIImpactFeedbackGenerator(style: .light)
                                feedback.impactOccurred()
                                sub.completed.toggle()
                                store.sendAction("detail-toggle-subtask", payload: sub.id)
                            } label: {
                                Image(systemName: sub.completed ? "checkmark.circle.fill" : "circle")
                                    .font(.title3)
                                    .foregroundStyle(sub.completed ? .green : .secondary)
                            }
                            .buttonStyle(.plain)

                            Text(sub.title)
                                .strikethrough(sub.completed)
                                .foregroundStyle(sub.completed ? .secondary : .primary)
                        }
                    }
                    .onDelete { offsets in
                        for index in offsets {
                            let targetId = subtasks[index].id
                            store.sendAction("detail-delete-subtask", payload: targetId)
                        }
                        subtasks.remove(atOffsets: offsets)
                    }

                    HStack(spacing: 8) {
                        TextField(isZh ? "添加子任务..." : "Add subtask...", text: $newSubtaskTitle)
                            .submitLabel(.done)
                            .onSubmit { addSubtask() }

                        Button {
                            addSubtask()
                        } label: {
                            Image(systemName: "plus.circle.fill")
                                .font(.title3)
                        }
                        .disabled(newSubtaskTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                } header: {
                    let doneCount = subtasks.filter(\.completed).count
                    Text(
                        isZh
                            ? "子任务 (\(doneCount)/\(subtasks.count))"
                            : "Subtasks (\(doneCount)/\(subtasks.count))"
                    )
                }

                Section {
                    Button {
                        store.sendAction("detail-share-task", payload: task.id)
                    } label: {
                        Label(isZh ? "分享 / 导出此任务" : "Share / Export Task", systemImage: "square.and.arrow.up")
                    }

                    Button(role: .destructive) {
                        showDeleteConfirm = true
                    } label: {
                        Label(isZh ? "删除此任务" : "Delete Task", systemImage: "trash")
                    }
                }
            }
            .navigationTitle(isZh ? "任务详情" : "Task Details")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isZh ? "关闭" : "Close") {
                        closeSheet()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isZh ? "保存" : "Save") {
                        saveChanges()
                    }
                    .fontWeight(.semibold)
                    .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .confirmationDialog(
                isZh ? "确定要删除这条任务吗？" : "Delete this task?",
                isPresented: $showDeleteConfirm,
                titleVisibility: .visible
            ) {
                Button(isZh ? "删除任务" : "Delete", role: .destructive) {
                    store.sendAction("detail-delete-task", payload: task.id)
                    closeSheet()
                }
                Button(isZh ? "取消" : "Cancel", role: .cancel) {}
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(store.colorScheme)
        .onChange(of: store.activeDetailTask) { updated in
            guard let updated, updated.id == task.id else { return }
            subtasks = updated.subtasks
        }
        .onDisappear {
            store.sendAction("detail-closed")
        }
    }

    private func addSubtask() {
        let trimmed = newSubtaskTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let feedback = UIImpactFeedbackGenerator(style: .light)
        feedback.impactOccurred()
        let tempId = UUID().uuidString
        subtasks.append(NativeSubtaskItem(id: tempId, title: trimmed, completed: false))
        newSubtaskTitle = ""
        store.sendAction(
            "detail-add-subtask",
            payload: ["parentId": task.id, "title": trimmed]
        )
    }

    private func saveChanges() {
        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTitle.isEmpty else { return }

        let feedback = UINotificationFeedbackGenerator()
        feedback.notificationOccurred(.success)

        let payload: [String: Any] = [
            "id": task.id,
            "title": trimmedTitle,
            "status": status,
            "deadline": NativeDateHelper.isoDateString(from: deadlineDate, includeTime: includeTime),
            "isQueued": isQueued,
            "project": project.trimmingCharacters(in: .whitespacesAndNewlines),
            "workItem": workItem.trimmingCharacters(in: .whitespacesAndNewlines),
            "details": details,
            "plan": plan,
        ]
        store.sendAction("detail-save-task", payload: payload)
        closeSheet()
    }

    private func closeSheet() {
        store.activeDetailTask = nil
        dismiss()
    }
}
