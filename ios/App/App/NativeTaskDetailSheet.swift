import PhotosUI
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
    @State private var attachments: [NativeAttachmentItem]
    @State private var previewAttachment: NativeAttachmentItem? = nil
    @State private var selectedPhotoItem: PhotosPickerItem? = nil
    @State private var isUploadingPhoto: Bool = false
    @State private var newSubtaskTitle: String = ""
    @State private var showDeleteConfirm: Bool = false
    @State private var showDiscardConfirm: Bool = false
    @State private var copiedPlan: Bool = false

    private let initialDeadlineString: String

    init(store: NativeChromeStore, task: NativeTaskDetail) {
        self.store = store
        self.task = task
        let parsed = NativeDateHelper.parseDeadline(task.deadline)
        self.initialDeadlineString = NativeDateHelper.isoDateString(
            from: parsed.date,
            includeTime: parsed.hasSpecificTime
        )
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
        _attachments = State(initialValue: task.attachments)
    }

    private var hasUnsavedChanges: Bool {
        let currentDeadline = NativeDateHelper.isoDateString(from: deadlineDate, includeTime: includeTime)
        return title != task.title ||
            status != task.status ||
            currentDeadline != initialDeadlineString ||
            isQueued != task.isQueued ||
            project != task.project ||
            workItem != task.workItem ||
            details != task.details ||
            plan != task.plan
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(store.l10n("任务信息", "Task", "タスク情報")) {
                    TextField(store.l10n("任务标题", "Title", "タイトル"), text: $title, axis: .vertical)
                        .font(.body.weight(.medium))
                        .lineLimit(1...4)

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            statusChip("todo", label: store.l10n("待办", "To Do", "未着手"), icon: "circle", color: .secondary)
                            statusChip("in_progress", label: store.l10n("进行中", "In Progress", "進行中"), icon: "play.circle.fill", color: .blue)
                            statusChip("in_review", label: store.l10n("待验收", "In Review", "レビュー待ち"), icon: "eye.circle.fill", color: .purple)
                            statusChip("blocked", label: store.l10n("阻塞", "Blocked", "ブロック"), icon: "exclamationmark.triangle.fill", color: .red)
                            statusChip("done", label: store.l10n("已完成", "Done", "完了"), icon: "checkmark.circle.fill", color: .green)
                        }
                        .padding(.vertical, 2)
                    }
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))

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
                        store.l10n("截止时间", "Deadline", "期限"),
                        selection: $deadlineDate,
                        displayedComponents: includeTime ? [.date, .hourAndMinute] : [.date]
                    )

                    Toggle(store.l10n("指定具体时间", "Specific Time", "時刻を指定"), isOn: $includeTime)

                    Toggle(store.l10n("优先队列插队", "Priority Queue", "優先キュー"), isOn: $isQueued)
                }

                Section(store.l10n("归属", "Organization", "分類")) {
                    HStack {
                        Image(systemName: "folder")
                            .foregroundStyle(.secondary)
                        TextField(store.l10n("项目组", "Project", "プロジェクト"), text: $project)
                        if !store.projects.isEmpty {
                            Menu {
                                Button(store.l10n("不分配", "None", "なし")) { project = "" }
                                Divider()
                                ForEach(store.projects) { item in
                                    Button(item.name) { project = item.name }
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
                        TextField(store.l10n("里程碑", "Milestone", "マイルストーン"), text: $workItem)
                        let options = store.milestones(for: project)
                        if !options.isEmpty {
                            Menu {
                                Button(store.l10n("不分配", "None", "なし")) { workItem = "" }
                                Divider()
                                ForEach(options, id: \.self) { ms in
                                    Button(ms) { workItem = ms }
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
                    TextEditor(text: $plan)
                        .font(.system(.subheadline, design: .monospaced))
                        .frame(minHeight: 110)

                    HStack(spacing: 12) {
                        Button {
                            let template = store.l10n(
                                "## 目标\n- \n\n## 实现步骤\n1. \n2. \n\n## 验收标准\n- ",
                                "## Goal\n- \n\n## Steps\n1. \n2. \n\n## Acceptance\n- ",
                                "## 目標\n- \n\n## 実装手順\n1. \n2. \n\n## 受け入れ条件\n- "
                            )
                            if plan.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                                plan = template
                            } else {
                                plan += "\n\n" + template
                            }
                        } label: {
                            Label(store.l10n("插入计划模板", "Template", "テンプレート"), systemImage: "wand.and.stars")
                                .font(.caption.weight(.medium))
                        }
                        .buttonStyle(.bordered)

                        if !plan.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            Button {
                                UIPasteboard.general.string = plan
                                UINotificationFeedbackGenerator().notificationOccurred(.success)
                                copiedPlan = true
                                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                                    copiedPlan = false
                                }
                            } label: {
                                Label(
                                    copiedPlan
                                        ? store.l10n("已复制", "Copied", "コピー済")
                                        : store.l10n("复制计划", "Copy Plan", "計画をコピー"),
                                    systemImage: copiedPlan ? "checkmark.circle.fill" : "doc.on.doc"
                                )
                                .font(.caption.weight(.medium))
                            }
                            .buttonStyle(.bordered)
                            .tint(copiedPlan ? .green : .accentColor)
                        }
                    }
                } header: {
                    Label(store.l10n("执行计划 (Plan)", "Execution Plan", "実行計画 (Plan)"), systemImage: "list.bullet.clipboard")
                }

                Section(store.l10n("任务备注 (Details)", "Details", "詳細メモ")) {
                    TextEditor(text: $details)
                        .font(.subheadline)
                        .frame(minHeight: 84)
                }

                Section {
                    ForEach($subtasks) { $sub in
                        HStack(spacing: 6) {
                            Button {
                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                sub.completed.toggle()
                                store.sendAction("detail-toggle-subtask", payload: sub.id)
                            } label: {
                                Image(systemName: sub.completed ? "checkmark.circle.fill" : "circle")
                                    .font(.title3)
                                    .foregroundStyle(sub.completed ? .green : .secondary)
                                    .frame(width: 36, height: 36)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .padding(.leading, -6)
                            .accessibilityLabel(
                                sub.completed
                                    ? store.l10n("取消完成 \(sub.title)", "Mark \(sub.title) active", "\(sub.title) を未完了に")
                                    : store.l10n("完成 \(sub.title)", "Complete \(sub.title)", "\(sub.title) を完了に")
                            )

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
                        TextField(store.l10n("添加子任务...", "Add subtask...", "サブタスクを追加..."), text: $newSubtaskTitle)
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
                        store.l10n(
                            "子任务 (\(doneCount)/\(subtasks.count))",
                            "Subtasks (\(doneCount)/\(subtasks.count))",
                            "サブタスク (\(doneCount)/\(subtasks.count))"
                        )
                    )
                }

                Section {
                    if !attachments.isEmpty {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 10) {
                                ForEach(attachments) { att in
                                    VStack(spacing: 4) {
                                        ZStack(alignment: .topTrailing) {
                                            attachmentThumbnail(att)
                                                .frame(width: 78, height: 78)
                                                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                                .onTapGesture {
                                                    previewAttachment = att
                                                }

                                            Button {
                                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                                attachments.removeAll { $0.id == att.id }
                                                store.sendAction(
                                                    "detail-delete-attachment",
                                                    payload: ["taskId": task.id, "attachmentId": att.id]
                                                )
                                            } label: {
                                                Image(systemName: "xmark.circle.fill")
                                                    .font(.system(size: 18))
                                                    .symbolRenderingMode(.palette)
                                                    .foregroundStyle(.white, Color.black.opacity(0.65))
                                                    .frame(width: 30, height: 30)
                                                    .contentShape(Circle())
                                            }
                                            .buttonStyle(.plain)
                                            .offset(x: 6, y: -6)
                                            .accessibilityLabel(store.l10n("删除附件 \(att.name)", "Remove \(att.name)", "\(att.name) を削除"))
                                        }

                                        Text(att.name)
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                            .lineLimit(1)
                                            .frame(width: 78)
                                    }
                                }
                            }
                            .padding(.vertical, 4)
                        }
                    }

                    PhotosPicker(selection: $selectedPhotoItem, matching: .images) {
                        HStack {
                            Label(
                                store.l10n("从相册选择图片", "Add Photo from Library", "写真ライブラリから追加"),
                                systemImage: "photo.badge.plus"
                            )
                            if isUploadingPhoto {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    .disabled(isUploadingPhoto)
                } header: {
                    Text(
                        store.l10n(
                            "图片与附件 (\(attachments.count))",
                            "Attachments (\(attachments.count))",
                            "添付ファイル (\(attachments.count))"
                        )
                    )
                }

                Section {
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        store.sendAction("detail-share-task", payload: task.id)
                    } label: {
                        Label(store.l10n("分享 / 导出此任务", "Share / Export Task", "このタスクを共有・エクスポート"), systemImage: "square.and.arrow.up")
                    }

                    Button(role: .destructive) {
                        showDeleteConfirm = true
                    } label: {
                        Label(store.l10n("删除此任务", "Delete Task", "タスクを削除"), systemImage: "trash")
                    }
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(store.l10n("任务详情", "Task Details", "タスク詳細"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.l10n("关闭", "Close", "閉じる")) {
                        if hasUnsavedChanges {
                            showDiscardConfirm = true
                        } else {
                            closeSheet()
                        }
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if hasUnsavedChanges {
                        Button(store.l10n("保存", "Save", "保存")) {
                            saveChanges()
                        }
                        .fontWeight(.semibold)
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    } else {
                        Button(store.l10n("完成", "Done", "完了")) {
                            closeSheet()
                        }
                        .fontWeight(.medium)
                    }
                }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button(store.l10n("完成", "Done", "完了")) {
                        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                    }
                }
            }
            .confirmationDialog(
                store.l10n("确定要删除这条任务吗？", "Delete this task?", "このタスクを削除しますか？"),
                isPresented: $showDeleteConfirm,
                titleVisibility: .visible
            ) {
                Button(store.l10n("删除任务", "Delete", "削除"), role: .destructive) {
                    UINotificationFeedbackGenerator().notificationOccurred(.warning)
                    store.sendAction("detail-delete-task", payload: task.id)
                    closeSheet()
                }
                Button(store.l10n("取消", "Cancel", "キャンセル"), role: .cancel) {}
            }
            .confirmationDialog(
                store.l10n("有尚未保存的修改", "Unsaved Changes", "未保存の変更があります"),
                isPresented: $showDiscardConfirm,
                titleVisibility: .visible
            ) {
                Button(store.l10n("保存并关闭", "Save & Close", "保存して閉じる")) {
                    saveChanges()
                }
                Button(store.l10n("放弃修改", "Discard Changes", "変更を破棄"), role: .destructive) {
                    closeSheet()
                }
                Button(store.l10n("继续编辑", "Keep Editing", "編集を続ける"), role: .cancel) {}
            }
        }
        .interactiveDismissDisabled(hasUnsavedChanges)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(store.colorScheme)
        .onChange(of: store.activeDetailTask) { updated in
            guard let updated, updated.id == task.id else { return }
            subtasks = updated.subtasks
            attachments = updated.attachments
        }
        .onChange(of: selectedPhotoItem) { newItem in
            guard let newItem else { return }
            uploadSelectedPhoto(newItem)
        }
        .sheet(item: $previewAttachment) { att in
            NativeAttachmentPreviewSheet(store: store, attachment: att)
        }
        .sheet(item: $store.activeSharePayload) { sharePayload in
            NativeShareExportSheet(store: store, payload: sharePayload)
        }
        .onDisappear {
            store.sendAction("detail-closed")
        }
    }

    private func uploadSelectedPhoto(_ item: PhotosPickerItem) {
        isUploadingPhoto = true
        Task {
            defer {
                Task { @MainActor in
                    isUploadingPhoto = false
                    selectedPhotoItem = nil
                }
            }
            guard let rawData = try? await item.loadTransferable(type: Data.self),
                  let uiImage = UIImage(data: rawData) else {
                return
            }
            // Resize large photos to max 1600px on the longest edge and compress to JPEG
            let maxDimension: CGFloat = 1600
            let scale = min(1.0, maxDimension / max(uiImage.size.width, uiImage.size.height, 1))
            let resizedImage: UIImage
            if scale < 1.0 {
                let targetSize = CGSize(width: uiImage.size.width * scale, height: uiImage.size.height * scale)
                let renderer = UIGraphicsImageRenderer(size: targetSize)
                resizedImage = renderer.image { _ in
                    uiImage.draw(in: CGRect(origin: .zero, size: targetSize))
                }
            } else {
                resizedImage = uiImage
            }
            guard let jpegData = resizedImage.jpegData(compressionQuality: 0.82) else { return }
            let base64 = jpegData.base64EncodedString()
            let fileName = "photo-\(Int(Date().timeIntervalSince1970)).jpg"
            await MainActor.run {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                store.sendAction(
                    "detail-attach-photo-data",
                    payload: [
                        "taskId": task.id,
                        "name": fileName,
                        "mimeType": "image/jpeg",
                        "base64": base64,
                    ]
                )
            }
        }
    }

    @ViewBuilder
    private func attachmentThumbnail(_ att: NativeAttachmentItem) -> some View {
        if att.isImage, let uiImage = NativeImageCache.decodeDataUrlImage(att.url, cacheKey: att.id) {
            Image(uiImage: uiImage)
                .resizable()
                .scaledToFill()
        } else if att.isImage, let url = store.resolveAttachmentURL(att.url) {
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image):
                    image
                        .resizable()
                        .scaledToFill()
                case .failure:
                    ZStack {
                        Color.secondary.opacity(0.15)
                        Image(systemName: "photo")
                            .foregroundStyle(.secondary)
                    }
                default:
                    ZStack {
                        Color.secondary.opacity(0.1)
                        ProgressView()
                    }
                }
            }
        } else {
            ZStack {
                Color.secondary.opacity(0.14)
                Image(systemName: "doc.fill")
                    .font(.title2)
                    .foregroundStyle(.secondary)
            }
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
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func addSubtask() {
        let trimmed = newSubtaskTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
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

        UINotificationFeedbackGenerator().notificationOccurred(.success)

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

private struct NativeAttachmentPreviewSheet: View {
    @ObservedObject var store: NativeChromeStore
    let attachment: NativeAttachmentItem
    @Environment(\.dismiss) private var dismiss
    @State private var zoomScale: CGFloat = 1.0

    private var decodedLocalImage: UIImage? {
        guard attachment.isImage else { return nil }
        return NativeImageCache.decodeDataUrlImage(attachment.url, cacheKey: attachment.id)
    }

    var body: some View {
        NavigationStack {
            ZStack {
                Color.black.ignoresSafeArea()
                if let uiImage = decodedLocalImage {
                    Image(uiImage: uiImage)
                        .resizable()
                        .scaledToFit()
                        .scaleEffect(zoomScale)
                        .gesture(
                            MagnificationGesture()
                                .onChanged { value in
                                    zoomScale = max(1.0, min(value, 4.0))
                                }
                                .onEnded { _ in
                                    if zoomScale < 1.05 {
                                        withAnimation(.spring()) { zoomScale = 1.0 }
                                    }
                                }
                        )
                        .onTapGesture(count: 2) {
                            withAnimation(.spring()) {
                                zoomScale = zoomScale > 1.2 ? 1.0 : 2.2
                            }
                        }
                        .padding()
                } else if let url = store.resolveAttachmentURL(attachment.url), attachment.isImage {
                    AsyncImage(url: url) { phase in
                        switch phase {
                        case .success(let image):
                            image
                                .resizable()
                                .scaledToFit()
                                .scaleEffect(zoomScale)
                                .gesture(
                                    MagnificationGesture()
                                        .onChanged { value in
                                            zoomScale = max(1.0, min(value, 4.0))
                                        }
                                        .onEnded { _ in
                                            if zoomScale < 1.05 {
                                                withAnimation(.spring()) { zoomScale = 1.0 }
                                            }
                                        }
                                )
                                .onTapGesture(count: 2) {
                                    withAnimation(.spring()) {
                                        zoomScale = zoomScale > 1.2 ? 1.0 : 2.2
                                    }
                                }
                                .padding()
                        case .failure:
                            Image(systemName: "photo")
                                .font(.largeTitle)
                                .foregroundStyle(.white.opacity(0.6))
                        default:
                            ProgressView()
                                .tint(.white)
                        }
                    }
                } else {
                    VStack(spacing: 12) {
                        Image(systemName: "doc.fill")
                            .font(.system(size: 48))
                            .foregroundStyle(.white.opacity(0.8))
                        Text(attachment.name)
                            .foregroundStyle(.white)
                    }
                }
            }
            .navigationTitle(attachment.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.l10n("关闭", "Close", "閉じる")) {
                        dismiss()
                    }
                }
                if let uiImage = decodedLocalImage {
                    ToolbarItem(placement: .primaryAction) {
                        ShareLink(
                            item: Image(uiImage: uiImage),
                            preview: SharePreview(attachment.name, image: Image(uiImage: uiImage))
                        )
                    }
                } else if let url = store.resolveAttachmentURL(attachment.url), !attachment.url.hasPrefix("data:") {
                    ToolbarItem(placement: .primaryAction) {
                        ShareLink(item: url)
                    }
                }
            }
        }
        .preferredColorScheme(.dark)
    }
}
