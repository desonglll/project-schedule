import Security
import SwiftUI
import UIKit
import UniformTypeIdentifiers

// MARK: - Keychain Token Storage

enum NativeKeychainStore {
    private static let service = "online.sdmachine.todo.auth"

    static func save(token: String, account: String) {
        guard let data = token.data(using: .utf8) else { return }
        delete(account: account)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
        ]
        SecItemAdd(query as CFDictionary, nil)
    }

    static func load(account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete(account: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
    }
}

// MARK: - Native Swift URLSession API Client

enum NativeScheduleAPIClient {
    struct AuthResponse {
        let username: String
        let token: String
    }

    enum APIError: LocalizedError {
        case invalidURL(String)
        case serverError(String)

        var errorDescription: String? {
            switch self {
            case .invalidURL(let msg): return msg
            case .serverError(let msg): return msg
            }
        }
    }

    static func authenticate(
        baseUrl: String,
        mode: String,
        username: String,
        password: String,
        invalidUrlMessage: String
    ) async throws -> AuthResponse {
        let trimmedBase = baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        let path = mode == "register" ? "/api/v1/auth/register" : "/api/v1/auth/login"
        guard let parsed = URL(string: trimmedBase + path),
              let scheme = parsed.scheme?.lowercased(),
              (scheme == "http" || scheme == "https"),
              let host = parsed.host, !host.isEmpty else {
            throw APIError.invalidURL(invalidUrlMessage)
        }

        var request = URLRequest(url: parsed)
        request.httpMethod = "POST"
        request.timeoutInterval = 15
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "username": username.trimmingCharacters(in: .whitespacesAndNewlines),
            "password": password,
            "label": "ios-native",
        ])

        let (data, response) = try await URLSession.shared.data(for: request)
        let httpStatus = (response as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]

        guard httpStatus >= 200 && httpStatus < 300,
              let token = json["token"] as? String,
              let userDict = json["user"] as? [String: Any],
              let returnedUser = userDict["username"] as? String else {
            let errObj = json["error"] as? [String: Any]
            let msg = errObj?["message"] as? String ?? "HTTP \(httpStatus)"
            throw APIError.serverError(msg)
        }

        NativeKeychainStore.save(token: token, account: trimmedBase)
        return AuthResponse(username: returnedUser, token: token)
    }

    static func clearLocalKeychain(baseUrl: String) {
        let trimmedBase = baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        NativeKeychainStore.delete(account: trimmedBase)
    }
}

// MARK: - Native Auth & Server Sheet

struct NativeAuthSheet: View {
    @ObservedObject var store: NativeChromeStore
    @Environment(\.dismiss) private var dismiss

    private enum AuthField {
        case username, password
    }

    @State private var serverUrl: String = ""
    @State private var authMode: String = "login"
    @State private var username: String = ""
    @State private var password: String = ""
    @State private var isSubmitting: Bool = false
    @State private var errorMessage: String? = nil
    @FocusState private var focusedField: AuthField?

    private var canSubmit: Bool {
        !isSubmitting &&
            !username.trimmingCharacters(in: .whitespaces).isEmpty &&
            !password.isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://todo.sd-machine.online", text: $serverUrl)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .disabled(store.authenticated)
                        .foregroundStyle(store.authenticated ? .secondary : .primary)
                } header: {
                    Text(store.l10n("服务器地址", "Server Endpoint", "サーバー URL"))
                } footer: {
                    if store.authenticated {
                        Text(store.l10n("如需切换服务器，请先退出当前账号。", "Sign out first to switch server endpoint.", "サーバーを切り替えるには先にログアウトしてください。"))
                    }
                }

                if store.authenticated {
                    Section(store.l10n("当前已登录", "Signed In", "ログイン中")) {
                        HStack {
                            Label(store.username ?? "User", systemImage: "person.crop.circle.fill")
                                .font(.body.weight(.medium))
                            Spacer()
                            Label(store.l10n("已连接", "Connected", "接続済み"), systemImage: "checkmark.circle.fill")
                                .font(.caption)
                                .foregroundStyle(.green)
                        }

                        Button {
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            store.sendAction("pull-refresh")
                            dismiss()
                        } label: {
                            Label(store.l10n("立即从云端同步任务", "Sync Now", "今すぐ同期"), systemImage: "arrow.triangle.2.circlepath")
                        }

                        Button(role: .destructive) {
                            UINotificationFeedbackGenerator().notificationOccurred(.warning)
                            NativeScheduleAPIClient.clearLocalKeychain(baseUrl: store.backendBaseUrl)
                            store.sendAction("native-auth-logout")
                            dismiss()
                        } label: {
                            Label(store.l10n("退出登录", "Sign Out", "ログアウト"), systemImage: "rectangle.portrait.and.arrow.right")
                        }
                    }
                } else {
                    Section {
                        Picker("", selection: $authMode) {
                            Text(store.l10n("登录", "Sign In", "ログイン")).tag("login")
                            Text(store.l10n("注册新账号", "Register", "新規登録")).tag("register")
                        }
                        .pickerStyle(.segmented)
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                    }

                    Section(store.l10n("账号凭据（支持 iOS 密码自动填充）", "Credentials", "認証情報")) {
                        TextField(store.l10n("用户名", "Username", "ユーザー名"), text: $username)
                            .textContentType(.username)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.next)
                            .focused($focusedField, equals: .username)
                            .onSubmit { focusedField = .password }

                        SecureField(store.l10n("密码", "Password", "パスワード"), text: $password)
                            .textContentType(authMode == "register" ? .newPassword : .password)
                            .submitLabel(.go)
                            .focused($focusedField, equals: .password)
                            .onSubmit {
                                if canSubmit { submitAuth() }
                            }
                    }

                    if let errorMessage {
                        Section {
                            Text(errorMessage)
                                .font(.footnote)
                                .foregroundStyle(.red)
                        }
                    }

                    Section {
                        Button {
                            submitAuth()
                        } label: {
                            HStack {
                                Spacer()
                                if isSubmitting {
                                    ProgressView()
                                } else {
                                    Text(authMode == "register"
                                         ? store.l10n("注册并同步", "Register & Sync", "登録して同期")
                                         : store.l10n("登录并同步", "Sign In & Sync", "ログインして同期"))
                                        .fontWeight(.semibold)
                                }
                                Spacer()
                            }
                        }
                        .disabled(!canSubmit)
                    }
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(store.l10n("账号与云同步", "Account & Cloud Sync", "アカウント・同期"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.l10n("关闭", "Close", "閉じる")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(store.colorScheme)
        .onAppear {
            serverUrl = store.backendBaseUrl
        }
    }

    private func submitAuth() {
        errorMessage = nil
        isSubmitting = true
        let targetBase = serverUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        let invalidUrlMsg = store.l10n(
            "服务器地址格式无效，请以 http:// 或 https:// 开头",
            "Invalid server URL. Must start with http:// or https://",
            "サーバー URL が無効です（http:// または https:// で始めてください）"
        )
        Task {
            do {
                let res = try await NativeScheduleAPIClient.authenticate(
                    baseUrl: targetBase,
                    mode: authMode,
                    username: username,
                    password: password,
                    invalidUrlMessage: invalidUrlMsg
                )
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                store.sendAction(
                    "native-auth-success",
                    payload: [
                        "baseUrl": targetBase,
                        "token": res.token,
                        "username": res.username,
                    ]
                )
                isSubmitting = false
                dismiss()
            } catch {
                UINotificationFeedbackGenerator().notificationOccurred(.error)
                errorMessage = error.localizedDescription
                isSubmitting = false
            }
        }
    }
}

// MARK: - Native Sync Status Sheet

struct NativeSyncSheet: View {
    @ObservedObject var store: NativeChromeStore
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section(store.l10n("云端连接状态", "Sync Status", "同期ステータス")) {
                    LabeledContent(store.l10n("实时连接 (SSE)", "Realtime SSE", "リアルタイム接続")) {
                        HStack(spacing: 6) {
                            Circle()
                                .fill(store.liveConnected ? Color.green : Color.secondary)
                                .frame(width: 8, height: 8)
                            Text(
                                store.liveConnected
                                    ? store.l10n("已实时连接", "Live", "接続中")
                                    : store.l10n("未连接", "Offline", "オフライン")
                            )
                            .foregroundStyle(store.liveConnected ? .green : .secondary)
                        }
                    }

                    LabeledContent(store.l10n("服务器", "Server", "サーバー")) {
                        Text(store.backendBaseUrl)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }

                    LabeledContent(store.l10n("账号", "Account", "アカウント")) {
                        Text(
                            store.authenticated
                                ? (store.username ?? "-")
                                : store.l10n("未登录", "Signed Out", "未ログイン")
                        )
                        .foregroundStyle(store.authenticated ? .primary : .secondary)
                    }

                    LabeledContent(store.l10n("待同步变更", "Pending Changes", "未同期の変更")) {
                        Text("\(store.pendingCount)")
                            .monospacedDigit()
                            .foregroundStyle(store.pendingCount > 0 ? .orange : .secondary)
                    }

                    if !store.lastSavedText.isEmpty {
                        LabeledContent(store.l10n("最近同步", "Last Synced", "最終同期")) {
                            Text(store.lastSavedText)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                Section {
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        store.sendAction("pull-refresh")
                    } label: {
                        HStack {
                            Label(store.l10n("立即从云端同步", "Sync with Cloud Now", "今すぐ同期"), systemImage: "arrow.triangle.2.circlepath")
                            Spacer()
                            if store.isSyncing {
                                ProgressView()
                            }
                        }
                    }
                    .disabled(store.isSyncing)

                    if store.showAuthButton {
                        Button {
                            dismiss()
                            DispatchQueue.main.asyncAfter(deadline: .now() + 0.28) {
                                store.isAuthSheetPresented = true
                            }
                        } label: {
                            Label(store.l10n("管理账号与服务器地址", "Manage Account & Server", "アカウント・サーバー設定"), systemImage: "person.crop.circle")
                        }
                    }
                }
            }
            .navigationTitle(store.l10n("云端同步", "Cloud Sync", "クラウド同期"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.l10n("关闭", "Close", "閉じる")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(store.colorScheme)
    }
}

// MARK: - Native Markdown Import Sheet

struct NativeImportMarkdownSheet: View {
    @ObservedObject var store: NativeChromeStore
    @Environment(\.dismiss) private var dismiss

    @State private var markdownText: String = ""
    @State private var importMode: String = "append"
    @State private var showFileImporter: Bool = false
    @State private var showReplaceConfirm: Bool = false
    @State private var fileReadError: String? = nil

    private var allowedTypes: [UTType] {
        var types: [UTType] = [.plainText, .utf8PlainText]
        if let md = UTType(filenameExtension: "md") {
            types.insert(md, at: 0)
        }
        if let markdown = UTType(filenameExtension: "markdown") {
            types.insert(markdown, at: 0)
        }
        return types
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(store.l10n("导入方式", "Import Mode", "インポート方法")) {
                    Picker("", selection: $importMode) {
                        Text(store.l10n("追加到现有任务", "Append", "既存に追加")).tag("append")
                        Text(store.l10n("替换全部任务", "Replace All", "すべて置換")).tag("replace")
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                }

                Section {
                    HStack(spacing: 12) {
                        Button {
                            fileReadError = nil
                            if let clip = UIPasteboard.general.string {
                                markdownText = clip
                            }
                        } label: {
                            Label(store.l10n("粘贴剪贴板", "Paste", "貼り付け"), systemImage: "doc.on.clipboard")
                                .font(.caption.weight(.medium))
                        }
                        .buttonStyle(.bordered)

                        Button {
                            fileReadError = nil
                            showFileImporter = true
                        } label: {
                            Label(store.l10n("选择 .md 文件", "Pick File", ".md ファイル選択"), systemImage: "folder")
                                .font(.caption.weight(.medium))
                        }
                        .buttonStyle(.bordered)
                    }

                    if let fileReadError {
                        Text(fileReadError)
                            .font(.footnote)
                            .foregroundStyle(.red)
                    }

                    TextEditor(text: $markdownText)
                        .font(.system(.footnote, design: .monospaced))
                        .frame(minHeight: 180)
                } header: {
                    Text(store.l10n("Markdown 内容", "Markdown Content", "Markdown 内容"))
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(store.l10n("导入 Markdown", "Import Markdown", "Markdown をインポート"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.l10n("取消", "Cancel", "キャンセル")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(store.l10n("导入", "Import", "インポート")) {
                        if importMode == "replace" {
                            showReplaceConfirm = true
                        } else {
                            performImport()
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(markdownText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button(store.l10n("完成", "Done", "完了")) {
                        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                    }
                }
            }
            .confirmationDialog(
                store.l10n("替换全部现有任务？", "Replace all existing tasks?", "既存のタスクをすべて置き換えますか？"),
                isPresented: $showReplaceConfirm,
                titleVisibility: .visible
            ) {
                Button(store.l10n("确认替换导入", "Replace & Import", "置き換えてインポート"), role: .destructive) {
                    performImport()
                }
                Button(store.l10n("取消", "Cancel", "キャンセル"), role: .cancel) {}
            } message: {
                Text(
                    store.l10n(
                        "现有任务将被新导入的内容覆盖（导入后可在底部提示中撤销）。",
                        "Existing tasks will be replaced. You can undo from the toast banner.",
                        "既存のタスクは上書きされます（下部のバナーから元に戻せます）。"
                    )
                )
            }
            .fileImporter(
                isPresented: $showFileImporter,
                allowedContentTypes: allowedTypes,
                allowsMultipleSelection: false
            ) { result in
                switch result {
                case .success(let urls):
                    guard let url = urls.first else { return }
                    let accessed = url.startAccessingSecurityScopedResource()
                    defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                    do {
                        markdownText = try String(contentsOf: url, encoding: .utf8)
                        fileReadError = nil
                    } catch {
                        fileReadError = store.l10n(
                            "无法读取该文件，请确认它是 UTF-8 文本或 Markdown 文件。",
                            "Could not read file as UTF-8 text.",
                            "UTF-8 テキストとして読み込めませんでした。"
                        )
                    }
                case .failure(let err):
                    fileReadError = err.localizedDescription
                }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(store.colorScheme)
    }

    private func performImport() {
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        store.sendAction(
            "native-import-markdown",
            payload: ["content": markdownText, "mode": importMode]
        )
        dismiss()
    }
}

// MARK: - Native Share & Export Sheet

struct NativeShareExportPayload: Identifiable, Equatable {
    let id: String
    let title: String
    let plainText: String
    let markdown: String
    let taskCount: Int
}

struct NativeShareExportSheet: View {
    @ObservedObject var store: NativeChromeStore
    let payload: NativeShareExportPayload
    @Environment(\.dismiss) private var dismiss

    @State private var formatTab: String = "plain"
    @State private var copied: Bool = false

    private var activeText: String {
        formatTab == "markdown" ? payload.markdown : payload.plainText
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("", selection: $formatTab) {
                        Text(store.l10n("纯文本（适合微信/飞书）", "Plain Text", "プレーンテキスト")).tag("plain")
                        Text("Markdown").tag("markdown")
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                }

                Section(
                    store.l10n(
                        "预览（共 \(payload.taskCount) 项）",
                        "Preview (\(payload.taskCount))",
                        "プレビュー (\(payload.taskCount) 件)"
                    )
                ) {
                    ScrollView {
                        Text(activeText)
                            .font(formatTab == "markdown" ? .system(.footnote, design: .monospaced) : .footnote)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .frame(minHeight: 160, maxHeight: 280)
                }

                Section {
                    ShareLink(item: activeText, subject: Text(payload.title)) {
                        Label(
                            store.l10n("调用系统原生分享...", "Share via iOS Share Sheet...", "iOS の共有シートで共有..."),
                            systemImage: "square.and.arrow.up"
                        )
                        .fontWeight(.semibold)
                    }

                    Button {
                        UIPasteboard.general.string = activeText
                        UINotificationFeedbackGenerator().notificationOccurred(.success)
                        copied = true
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                            copied = false
                        }
                    } label: {
                        Label(
                            copied
                                ? store.l10n("已复制到剪贴板", "Copied!", "コピーしました")
                                : store.l10n("复制到剪贴板", "Copy to Clipboard", "クリップボードにコピー"),
                            systemImage: copied ? "checkmark.circle.fill" : "doc.on.doc"
                        )
                        .foregroundStyle(copied ? .green : .accentColor)
                    }
                }
            }
            .navigationTitle(payload.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.l10n("关闭", "Close", "閉じる")) {
                        store.activeSharePayload = nil
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(store.colorScheme)
        .onDisappear {
            store.sendAction("native-share-closed")
        }
    }
}
