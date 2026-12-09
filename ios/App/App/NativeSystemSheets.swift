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
        case invalidURL
        case serverError(String)

        var errorDescription: String? {
            switch self {
            case .invalidURL: return "服务器地址格式无效"
            case .serverError(let msg): return msg
            }
        }
    }

    static func authenticate(
        baseUrl: String,
        mode: String,
        username: String,
        password: String
    ) async throws -> AuthResponse {
        let trimmedBase = baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        let path = mode == "register" ? "/api/v1/auth/register" : "/api/v1/auth/login"
        guard let url = URL(string: trimmedBase + path) else {
            throw APIError.invalidURL
        }

        var request = URLRequest(url: url)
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

    static func logout(baseUrl: String) async {
        let trimmedBase = baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        let token = NativeKeychainStore.load(account: trimmedBase)
        NativeKeychainStore.delete(account: trimmedBase)
        guard let url = URL(string: trimmedBase + "/api/v1/auth/logout") else { return }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 10
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        request.httpBody = Data("{}".utf8)
        _ = try? await URLSession.shared.data(for: request)
    }
}

// MARK: - Native Auth & Server Sheet

struct NativeAuthSheet: View {
    @ObservedObject var store: NativeChromeStore
    @Environment(\.dismiss) private var dismiss

    @State private var serverUrl: String = ""
    @State private var authMode: String = "login"
    @State private var username: String = ""
    @State private var password: String = ""
    @State private var isSubmitting: Bool = false
    @State private var errorMessage: String? = nil

    private var isZh: Bool { store.locale.hasPrefix("zh") }

    var body: some View {
        NavigationStack {
            Form {
                Section(isZh ? "服务器地址" : "Server Endpoint") {
                    TextField("https://todo.sd-machine.online", text: $serverUrl)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }

                if store.authenticated {
                    Section(isZh ? "当前已登录" : "Signed In") {
                        HStack {
                            Label(store.username ?? "User", systemImage: "person.crop.circle.fill")
                                .font(.body.weight(.medium))
                            Spacer()
                            Label(isZh ? "已连接" : "Connected", systemImage: "checkmark.circle.fill")
                                .font(.caption)
                                .foregroundStyle(.green)
                        }

                        Button {
                            store.sendAction("pull-refresh")
                            dismiss()
                        } label: {
                            Label(isZh ? "立即从云端同步任务" : "Sync Now", systemImage: "arrow.triangle.2.circlepath")
                        }

                        Button(role: .destructive) {
                            Task {
                                await NativeScheduleAPIClient.logout(baseUrl: serverUrl)
                                store.sendAction("native-auth-logout")
                                dismiss()
                            }
                        } label: {
                            Label(isZh ? "退出登录" : "Sign Out", systemImage: "rectangle.portrait.and.arrow.right")
                        }
                    }
                } else {
                    Section {
                        Picker("", selection: $authMode) {
                            Text(isZh ? "登录" : "Sign In").tag("login")
                            Text(isZh ? "注册新账号" : "Register").tag("register")
                        }
                        .pickerStyle(.segmented)
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                    }

                    Section(isZh ? "账号凭据（支持 iOS 密码自动填充）" : "Credentials") {
                        TextField(isZh ? "用户名" : "Username", text: $username)
                            .textContentType(.username)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()

                        SecureField(isZh ? "密码" : "Password", text: $password)
                            .textContentType(authMode == "register" ? .newPassword : .password)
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
                                         ? (isZh ? "注册并同步" : "Register & Sync")
                                         : (isZh ? "登录并同步" : "Sign In & Sync"))
                                        .fontWeight(.semibold)
                                }
                                Spacer()
                            }
                        }
                        .disabled(isSubmitting || username.trimmingCharacters(in: .whitespaces).isEmpty || password.isEmpty)
                    }
                }
            }
            .navigationTitle(isZh ? "账号与云同步" : "Account & Cloud Sync")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isZh ? "关闭" : "Close") { dismiss() }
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
        Task {
            do {
                let res = try await NativeScheduleAPIClient.authenticate(
                    baseUrl: targetBase,
                    mode: authMode,
                    username: username,
                    password: password
                )
                let feedback = UINotificationFeedbackGenerator()
                feedback.notificationOccurred(.success)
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
                let feedback = UINotificationFeedbackGenerator()
                feedback.notificationOccurred(.error)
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

    private var isZh: Bool { store.locale.hasPrefix("zh") }

    var body: some View {
        NavigationStack {
            Form {
                Section(isZh ? "云端连接状态" : "Sync Status") {
                    LabeledContent(isZh ? "实时连接 (SSE)" : "Realtime SSE") {
                        HStack(spacing: 6) {
                            Circle()
                                .fill(store.liveConnected ? Color.green : Color.secondary)
                                .frame(width: 8, height: 8)
                            Text(store.liveConnected ? (isZh ? "已实时连接" : "Live") : (isZh ? "未连接" : "Offline"))
                                .foregroundStyle(store.liveConnected ? .green : .secondary)
                        }
                    }

                    LabeledContent(isZh ? "服务器" : "Server") {
                        Text(store.backendBaseUrl)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }

                    LabeledContent(isZh ? "账号" : "Account") {
                        Text(store.authenticated ? (store.username ?? "-") : (isZh ? "未登录" : "Signed Out"))
                            .foregroundStyle(store.authenticated ? .primary : .secondary)
                    }

                    LabeledContent(isZh ? "待同步变更" : "Pending Changes") {
                        Text("\(store.pendingCount)")
                            .monospacedDigit()
                            .foregroundStyle(store.pendingCount > 0 ? .orange : .secondary)
                    }

                    if !store.lastSavedText.isEmpty {
                        LabeledContent(isZh ? "最近同步" : "Last Synced") {
                            Text(store.lastSavedText)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                Section {
                    Button {
                        let feedback = UIImpactFeedbackGenerator(style: .light)
                        feedback.impactOccurred()
                        store.sendAction("pull-refresh")
                    } label: {
                        HStack {
                            Label(isZh ? "立即从云端同步" : "Sync with Cloud Now", systemImage: "arrow.triangle.2.circlepath")
                            Spacer()
                            if store.isSyncing {
                                ProgressView()
                            }
                        }
                    }

                    Button {
                        dismiss()
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                            store.isAuthSheetPresented = true
                        }
                    } label: {
                        Label(isZh ? "管理账号与服务器地址" : "Manage Account & Server", systemImage: "person.crop.circle")
                    }
                }
            }
            .navigationTitle(isZh ? "云端同步" : "Cloud Sync")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isZh ? "关闭" : "Close") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium])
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

    private var isZh: Bool { store.locale.hasPrefix("zh") }

    var body: some View {
        NavigationStack {
            Form {
                Section(isZh ? "导入方式" : "Import Mode") {
                    Picker("", selection: $importMode) {
                        Text(isZh ? "追加到现有任务" : "Append").tag("append")
                        Text(isZh ? "替换全部任务" : "Replace All").tag("replace")
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                }

                Section {
                    HStack(spacing: 12) {
                        Button {
                            if let clip = UIPasteboard.general.string {
                                markdownText = clip
                            }
                        } label: {
                            Label(isZh ? "粘贴剪贴板" : "Paste", systemImage: "doc.on.clipboard")
                                .font(.caption.weight(.medium))
                        }
                        .buttonStyle(.bordered)

                        Button {
                            showFileImporter = true
                        } label: {
                            Label(isZh ? "选择 .md 文件" : "Pick File", systemImage: "folder")
                                .font(.caption.weight(.medium))
                        }
                        .buttonStyle(.bordered)
                    }

                    TextEditor(text: $markdownText)
                        .font(.system(.footnote, design: .monospaced))
                        .frame(minHeight: 180)
                } header: {
                    Text(isZh ? "Markdown 内容" : "Markdown Content")
                }
            }
            .navigationTitle(isZh ? "导入 Markdown" : "Import Markdown")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isZh ? "取消" : "Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isZh ? "导入" : "Import") {
                        let feedback = UINotificationFeedbackGenerator()
                        feedback.notificationOccurred(.success)
                        store.sendAction(
                            "native-import-markdown",
                            payload: ["content": markdownText, "mode": importMode]
                        )
                        dismiss()
                    }
                    .fontWeight(.semibold)
                    .disabled(markdownText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .fileImporter(
                isPresented: $showFileImporter,
                allowedContentTypes: [.plainText, .utf8PlainText],
                allowsMultipleSelection: false
            ) { result in
                if case .success(let urls) = result, let url = urls.first {
                    let accessed = url.startAccessingSecurityScopedResource()
                    defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                    if let content = try? String(contentsOf: url, encoding: .utf8) {
                        markdownText = content
                    }
                }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(store.colorScheme)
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

    private var isZh: Bool { store.locale.hasPrefix("zh") }

    private var activeText: String {
        formatTab == "markdown" ? payload.markdown : payload.plainText
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("", selection: $formatTab) {
                        Text(isZh ? "纯文本（适合微信/飞书）" : "Plain Text").tag("plain")
                        Text("Markdown").tag("markdown")
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                }

                Section(isZh ? "预览（共 \(payload.taskCount) 项）" : "Preview (\(payload.taskCount))") {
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
                        Label(isZh ? "调用系统原生分享..." : "Share via iOS Share Sheet...", systemImage: "square.and.arrow.up")
                            .fontWeight(.semibold)
                    }

                    Button {
                        UIPasteboard.general.string = activeText
                        let feedback = UINotificationFeedbackGenerator()
                        feedback.notificationOccurred(.success)
                        copied = true
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                            copied = false
                        }
                    } label: {
                        Label(
                            copied ? (isZh ? "已复制到剪贴板" : "Copied!") : (isZh ? "复制到剪贴板" : "Copy to Clipboard"),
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
                    Button(isZh ? "关闭" : "Close") {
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
