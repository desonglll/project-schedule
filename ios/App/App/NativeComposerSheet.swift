import SwiftUI
import UIKit

struct NativeTaskComposerSheet: View {
    @ObservedObject var store: NativeChromeStore
    @Environment(\.dismiss) private var dismiss

    @State private var title: String = ""
    @State private var status: String = "todo"
    @State private var deadlineDate: Date = Date()
    @State private var includeTime: Bool = false
    @State private var project: String = ""
    @State private var workItem: String = ""
    @State private var jumpToFront: Bool = false
    @State private var details: String = ""
    @State private var plan: String = ""
    @State private var showNotesSection: Bool = false

    @FocusState private var isTitleFocused: Bool

    private var canSubmit: Bool {
        !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(
                        store.l10n("准备做什么？", "What needs to be done?", "タスク名を入力..."),
                        text: $title,
                        axis: .vertical
                    )
                    .font(.body)
                    .lineLimit(1...4)
                    .focused($isTitleFocused)
                    .submitLabel(.done)
                    .onChange(of: title) { next in
                        if next.contains("\n") {
                            title = next.replacingOccurrences(of: "\n", with: "")
                            if canSubmit {
                                submitTask()
                            }
                        }
                    }
                }

                Section(store.l10n("排期与优先级", "Schedule & Priority", "期限と優先度")) {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            quickDateChip(store.l10n("今天", "Today", "今日"), daysOffset: 0)
                            quickDateChip(store.l10n("明天", "Tomorrow", "明日"), daysOffset: 1)
                            quickDateChip(store.l10n("后天", "+2d", "明後日"), daysOffset: 2)
                            quickDateChip(store.l10n("下周", "+7d", "来週"), daysOffset: 7)
                        }
                        .padding(.vertical, 2)
                    }
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))

                    DatePicker(
                        store.l10n("截止日期", "Deadline", "期限日"),
                        selection: $deadlineDate,
                        displayedComponents: includeTime ? [.date, .hourAndMinute] : [.date]
                    )

                    Toggle(
                        store.l10n("指定具体时间", "Specific Time", "時刻を指定"),
                        isOn: $includeTime
                    )

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            statusChip("todo", label: store.l10n("待办", "To Do", "未着手"), icon: "circle", color: .secondary)
                            statusChip("in_progress", label: store.l10n("进行中", "In Progress", "進行中"), icon: "play.circle.fill", color: .blue)
                            statusChip("in_review", label: store.l10n("待验收", "In Review", "レビュー待ち"), icon: "eye.circle.fill", color: .purple)
                            statusChip("blocked", label: store.l10n("阻塞", "Blocked", "ブロック"), icon: "exclamationmark.triangle.fill", color: .red)
                        }
                        .padding(.vertical, 2)
                    }
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))

                    Toggle(
                        store.l10n("插队到优先队列顶部", "Jump to Priority Queue", "優先キューの先頭に挿入"),
                        isOn: $jumpToFront
                    )
                }

                Section(store.l10n("项目与里程碑", "Project & Milestone", "プロジェクトとマイルストーン")) {
                    HStack {
                        Image(systemName: "folder")
                            .foregroundStyle(.secondary)
                        TextField(
                            store.l10n("项目组（可选，可直接输入新建）", "Project (optional)", "プロジェクト（任意）"),
                            text: $project
                        )
                        if !store.projects.isEmpty {
                            Menu {
                                Button(store.l10n("不分配项目", "None", "なし")) {
                                    project = ""
                                }
                                Divider()
                                ForEach(store.projects) { item in
                                    Button {
                                        project = item.name
                                    } label: {
                                        if project == item.name {
                                            Label(item.name, systemImage: "checkmark")
                                        } else {
                                            Text(item.name)
                                        }
                                    }
                                }
                            } label: {
                                Image(systemName: "chevron.up.chevron.down")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                    .padding(6)
                            }
                        }
                    }

                    HStack {
                        Image(systemName: "flag")
                            .foregroundStyle(.secondary)
                        TextField(
                            store.l10n("里程碑 / 工作项（如 M1）", "Milestone (optional)", "マイルストーン（任意）"),
                            text: $workItem
                        )
                        let availableMilestones = store.milestones(for: project)
                        if !availableMilestones.isEmpty {
                            Menu {
                                Button(store.l10n("不分配里程碑", "None", "なし")) {
                                    workItem = ""
                                }
                                Divider()
                                ForEach(availableMilestones, id: \.self) { ms in
                                    Button {
                                        workItem = ms
                                    } label: {
                                        if workItem == ms {
                                            Label(ms, systemImage: "checkmark")
                                        } else {
                                            Text(ms)
                                        }
                                    }
                                }
                            } label: {
                                Image(systemName: "chevron.up.chevron.down")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                    .padding(6)
                            }
                        }
                    }
                }

                Section {
                    DisclosureGroup(
                        store.l10n("备注与执行计划 (Plan)", "Notes & Execution Plan", "メモと実行計画"),
                        isExpanded: $showNotesSection
                    ) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(store.l10n("任务详情 / 备注", "Details", "詳細メモ"))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            TextEditor(text: $details)
                                .frame(minHeight: 72)
                        }
                        .padding(.vertical, 4)

                        VStack(alignment: .leading, spacing: 6) {
                            Text(store.l10n("执行计划 (Plan)", "Execution Plan", "実行計画 (Plan)"))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            TextEditor(text: $plan)
                                .frame(minHeight: 84)
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(store.l10n("新建任务", "New Task", "タスクを追加"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.l10n("取消", "Cancel", "キャンセル")) {
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(store.l10n("添加", "Add", "追加")) {
                        submitTask()
                    }
                    .fontWeight(.semibold)
                    .disabled(!canSubmit)
                }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button(store.l10n("完成", "Done", "完了")) {
                        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                    }
                }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(store.colorScheme)
        .onAppear {
            if let selected = store.selectedProject,
               selected != "__none__",
               !selected.isEmpty {
                project = selected
            }
            if let presetWorkItem = store.composerPresetWorkItem, !presetWorkItem.isEmpty {
                workItem = presetWorkItem
            }
            if let presetStatus = store.composerPresetStatus,
               ["todo", "in_progress", "in_review", "blocked"].contains(presetStatus) {
                status = presetStatus
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                isTitleFocused = true
            }
        }
        .onDisappear {
            store.composerPresetWorkItem = nil
            store.composerPresetStatus = nil
        }
    }

    private func statusChip(_ id: String, label: String, icon: String, color: Color) -> some View {
        let isSelected = status == id
        return Button {
            UISelectionFeedbackGenerator().selectionChanged()
            status = id
        } label: {
            HStack(spacing: 5) {
                Image(systemName: icon)
                    .font(.caption.weight(.semibold))
                Text(label)
                    .font(.subheadline.weight(isSelected ? .semibold : .regular))
            }
            .padding(.horizontal, 11)
            .padding(.vertical, 6)
            .background(
                Capsule()
                    .fill(isSelected ? color.opacity(store.isDark ? 0.28 : 0.16) : Color.secondary.opacity(0.1))
            )
            .overlay(
                Capsule()
                    .strokeBorder(isSelected ? color.opacity(0.65) : Color.clear, lineWidth: 1)
            )
            .foregroundStyle(isSelected ? color : Color.primary)
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func quickDateChip(_ label: String, daysOffset: Int) -> some View {
        let targetDate = Calendar.current.date(byAdding: .day, value: daysOffset, to: Date()) ?? Date()
        let isSameDay = Calendar.current.isDate(deadlineDate, inSameDayAs: targetDate)
        return Button {
            UISelectionFeedbackGenerator().selectionChanged()
            deadlineDate = NativeDateHelper.replacingDay(
                of: deadlineDate,
                withDayFrom: targetDate,
                preserveTime: includeTime
            )
        } label: {
            Text(label)
                .font(.subheadline.weight(isSameDay ? .semibold : .regular))
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(
                    Capsule()
                        .fill(isSameDay ? Color.accentColor.opacity(0.18) : Color.secondary.opacity(0.12))
                )
                .foregroundStyle(isSameDay ? Color.accentColor : Color.primary)
        }
        .buttonStyle(.plain)
    }

    private func submitTask() {
        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTitle.isEmpty else { return }

        UINotificationFeedbackGenerator().notificationOccurred(.success)

        var payload: [String: Any] = [
            "title": trimmedTitle,
            "deadline": NativeDateHelper.isoDateString(from: deadlineDate, includeTime: includeTime),
            "status": status,
            "jumpToFront": jumpToFront,
        ]
        let trimmedProject = project.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedProject.isEmpty {
            payload["project"] = trimmedProject
        }
        let trimmedWorkItem = workItem.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedWorkItem.isEmpty {
            payload["workItem"] = trimmedWorkItem
        }
        let trimmedDetails = details.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedDetails.isEmpty {
            payload["details"] = trimmedDetails
        }
        let trimmedPlan = plan.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedPlan.isEmpty {
            payload["plan"] = trimmedPlan
        }

        store.sendAction("create-task", payload: payload)
        dismiss()
    }
}
