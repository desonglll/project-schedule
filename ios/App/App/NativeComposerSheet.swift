import SwiftUI
import UIKit

struct NativeTaskComposerSheet: View {
    @ObservedObject var store: NativeChromeStore
    @Environment(\.dismiss) private var dismiss

    @State private var title: String = ""
    @State private var deadlineDate: Date = Date()
    @State private var includeTime: Bool = false
    @State private var project: String = ""
    @State private var workItem: String = ""
    @State private var jumpToFront: Bool = false
    @State private var details: String = ""
    @State private var plan: String = ""
    @State private var showNotesSection: Bool = false

    @FocusState private var isTitleFocused: Bool

    private var isZh: Bool { store.locale.hasPrefix("zh") }
    private var isJa: Bool { store.locale.hasPrefix("ja") }

    private var sheetTitle: String {
        isZh ? "新建任务" : (isJa ? "タスクを追加" : "New Task")
    }

    private var cancelText: String {
        isZh ? "取消" : (isJa ? "キャンセル" : "Cancel")
    }

    private var addText: String {
        isZh ? "添加" : (isJa ? "追加" : "Add")
    }

    private var titlePlaceholder: String {
        isZh ? "准备做什么？" : (isJa ? "タスク名を入力..." : "What needs to be done?")
    }

    private var canSubmit: Bool {
        !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(titlePlaceholder, text: $title, axis: .vertical)
                        .font(.body)
                        .lineLimit(1...4)
                        .focused($isTitleFocused)
                        .submitLabel(.done)
                        .onSubmit {
                            if canSubmit { submitTask() }
                        }
                }

                Section(isZh ? "排期与优先级" : (isJa ? "期限と優先度" : "Schedule & Priority")) {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            quickDateChip(isZh ? "今天" : (isJa ? "今日" : "Today"), daysOffset: 0)
                            quickDateChip(isZh ? "明天" : (isJa ? "明日" : "Tomorrow"), daysOffset: 1)
                            quickDateChip(isZh ? "后天" : (isJa ? "明後日" : "+2d"), daysOffset: 2)
                            quickDateChip(isZh ? "下周" : (isJa ? "来週" : "+7d"), daysOffset: 7)
                        }
                        .padding(.vertical, 2)
                    }
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))

                    DatePicker(
                        isZh ? "截止日期" : (isJa ? "期限日" : "Deadline"),
                        selection: $deadlineDate,
                        displayedComponents: includeTime ? [.date, .hourAndMinute] : [.date]
                    )

                    Toggle(
                        isZh ? "指定具体时间" : (isJa ? "時刻を指定" : "Specific Time"),
                        isOn: $includeTime
                    )

                    Toggle(
                        isZh ? "插队到优先队列顶部" : (isJa ? "優先キューの先頭に挿入" : "Jump to Priority Queue"),
                        isOn: $jumpToFront
                    )
                }

                Section(isZh ? "项目与里程碑" : (isJa ? "プロジェクトとマイルストーン" : "Project & Milestone")) {
                    HStack {
                        Image(systemName: "folder")
                            .foregroundStyle(.secondary)
                        TextField(
                            isZh ? "项目组（可选，可直接输入新建）" : (isJa ? "プロジェクト（任意）" : "Project (optional)"),
                            text: $project
                        )
                        if !store.projects.isEmpty {
                            Menu {
                                Button(isZh ? "不分配项目" : "None") {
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
                            isZh ? "里程碑 / 工作项（如 M1）" : (isJa ? "マイルストーン（任意）" : "Milestone (optional)"),
                            text: $workItem
                        )
                        let availableMilestones = store.milestones(for: project)
                        if !availableMilestones.isEmpty {
                            Menu {
                                Button(isZh ? "不分配里程碑" : "None") {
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
                        isZh ? "备注与执行计划 (Plan)" : (isJa ? "メモと実行計画" : "Notes & Execution Plan"),
                        isExpanded: $showNotesSection
                    ) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(isZh ? "任务详情 / 备注" : "Details")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            TextEditor(text: $details)
                                .frame(minHeight: 72)
                        }
                        .padding(.vertical, 4)

                        VStack(alignment: .leading, spacing: 6) {
                            Text(isZh ? "执行计划 (Plan)" : "Execution Plan")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            TextEditor(text: $plan)
                                .frame(minHeight: 84)
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            .navigationTitle(sheetTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(cancelText) {
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(addText) {
                        submitTask()
                    }
                    .fontWeight(.semibold)
                    .disabled(!canSubmit)
                }
            }
        }
        .presentationDetents([.medium, .large])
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
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                isTitleFocused = true
            }
        }
        .onDisappear {
            store.composerPresetWorkItem = nil
            store.composerPresetStatus = nil
        }
    }

    private func quickDateChip(_ label: String, daysOffset: Int) -> some View {
        let targetDate = Calendar.current.date(byAdding: .day, value: daysOffset, to: Date()) ?? Date()
        let isSameDay = Calendar.current.isDate(deadlineDate, inSameDayAs: targetDate)
        return Button {
            let feedback = UISelectionFeedbackGenerator()
            feedback.selectionChanged()
            deadlineDate = targetDate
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

        let feedback = UINotificationFeedbackGenerator()
        feedback.notificationOccurred(.success)

        var payload: [String: Any] = [
            "title": trimmedTitle,
            "deadline": NativeDateHelper.isoDateString(from: deadlineDate, includeTime: includeTime),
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

        if let presetStatus = store.composerPresetStatus, !presetStatus.isEmpty, presetStatus != "done" {
            payload["status"] = presetStatus
        }
        store.sendAction("create-task", payload: payload)
        dismiss()
    }
}
