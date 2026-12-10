import Combine
import Capacitor
import SwiftUI
import UIKit
import WebKit

struct NativeTabItem: Identifiable, Equatable {
    let id: String
    let label: String
    let symbol: String
}

struct NativeThemeOption: Identifiable, Equatable {
    let id: String
    let name: String
}

struct NativeLocaleOption: Identifiable, Equatable {
    let code: String
    let label: String
    var id: String { code }
}

struct NativeProjectItem: Identifiable, Equatable {
    let id: String
    let name: String
    let activeCount: Int
    let totalCount: Int
}

struct NativeSubtaskItem: Identifiable, Equatable {
    let id: String
    var title: String
    var completed: Bool
}

struct NativeAttachmentItem: Identifiable, Equatable {
    let id: String
    let name: String
    let mimeType: String
    let url: String
    let isImage: Bool
}

struct NativeTaskItem: Identifiable, Equatable {
    let id: String
    let title: String
    let status: String
    let deadline: String
    let deadlineLabel: String
    let deadlineTone: String // "overdue" | "today" | "soon" | "normal"
    let queueOrder: Int?
    let project: String
    let workItem: String
    let hasDetails: Bool
    let hasPlan: Bool
    let subtaskDone: Int
    let subtaskTotal: Int
    let attachmentCount: Int
    let completed: Bool
}

struct NativeTaskDetail: Identifiable, Equatable {
    let id: String
    var title: String
    var status: String
    var deadline: String
    var isQueued: Bool
    var project: String
    var workItem: String
    var details: String
    var plan: String
    var subtasks: [NativeSubtaskItem]
    var attachments: [NativeAttachmentItem]
}

struct NativeToastItem: Identifiable, Equatable {
    let id: Int
    let message: String
    let tone: String // "default" | "success" | "warning"
    let canUndo: Bool
}

enum NativeImageCache {
    private static let cache: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.countLimit = 48
        return c
    }()

    static func decodeDataUrlImage(_ raw: String, cacheKey: String) -> UIImage? {
        guard raw.hasPrefix("data:image/"), let commaIndex = raw.firstIndex(of: ",") else {
            return nil
        }
        let key = NSString(string: cacheKey)
        if let cached = cache.object(forKey: key) {
            return cached
        }
        let base64 = String(raw[raw.index(after: commaIndex)...])
        guard let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters),
              let image = UIImage(data: data) else {
            return nil
        }
        cache.setObject(image, forKey: key)
        return image
    }
}

@MainActor
final class NativeChromeStore: ObservableObject {
    @Published var title: String = "项目排期"
    @Published var viewMode: String = "schedule"
    @Published var resolvedMode: String
    @Published var theme: String = "notion"
    @Published var locale: String = "zh-CN"
    @Published var canvasHex: String

    // Header progress & sync/auth status
    @Published var dateText: String = ""
    @Published var progressDone: Int = 0
    @Published var progressTotal: Int = 0
    @Published var isSyncing: Bool = false
    @Published var pendingCount: Int = 0
    @Published var liveConnected: Bool = false
    @Published var showAuthButton: Bool = true
    @Published var authenticated: Bool = false
    @Published var username: String? = nil

    // Projects, milestones, filters
    @Published var projects: [NativeProjectItem] = []
    @Published var unassignedCount: Int = 0
    @Published var selectedProject: String? = nil
    @Published var milestonesByProject: [String: [String]] = [:]
    @Published var allMilestones: [String] = []
    @Published var filter: String = "all"
    @Published var countAll: Int = 0
    @Published var countActive: Int = 0
    @Published var countDone: Int = 0

    // Native .searchable query with echo-clobber protection
    @Published var searchQuery: String = ""
    private var isApplyingRemoteSearch = false
    private var lastLocalSearchEditAt: Date = .distantPast

    // Multi-select bulk bar state
    @Published var selectionMode: Bool = false
    @Published var selectedCount: Int = 0
    @Published var totalVisibleCount: Int = 0
    @Published var selectedTaskIds: Set<String> = []

    // Native task list & views state
    @Published var tasks: [NativeTaskItem] = []
    @Published var completedTasks: [NativeTaskItem] = []
    @Published var hasActiveWebModal: Bool = false
    @Published var backendBaseUrl: String = "https://todo.sd-machine.online"
    @Published var composerPresetWorkItem: String? = nil
    @Published var composerPresetStatus: String? = nil

    // Native modal sheets & toast
    @Published var isComposerPresented: Bool = false
    @Published var isAuthSheetPresented: Bool = false
    @Published var isSyncSheetPresented: Bool = false
    @Published var isImportSheetPresented: Bool = false
    @Published var activeDetailTask: NativeTaskDetail? = nil
    @Published var activeSharePayload: NativeShareExportPayload? = nil
    @Published var activeToast: NativeToastItem? = nil
    @Published var lastSavedText: String = ""
    @Published var isKeyboardVisible: Bool = false

    // Localized labels synced from React i18n
    @Published var scheduleLabel: String = "按排期"
    @Published var groupedLabel: String = "里程碑"
    @Published var boardLabel: String = "看板"
    @Published var quickAddLabel: String = "添加任务"
    @Published var syncLabel: String = "同步"
    @Published var accountLabel: String = "账号与同步"
    @Published var signInLabel: String = "登录"
    @Published var themeMenuLabel: String = "外观主题"
    @Published var languageMenuLabel: String = "语言 / Language"
    @Published var switchThemeModeLabel: String = "切换深浅色"
    @Published var copyMarkdownLabel: String = "复制 Markdown"
    @Published var exportMarkdownLabel: String = "导出 Markdown"
    @Published var importMarkdownLabel: String = "导入 Markdown"
    @Published var resetStarterLabel: String = "重置为示例任务"
    @Published var searchPrompt: String = "搜索任务、子任务或备注"
    @Published var allProjectsLabel: String = "全部项目"
    @Published var unassignedLabel: String = "未分组"
    @Published var filterAllLabel: String = "全部"
    @Published var filterActiveLabel: String = "未完成"
    @Published var filterDoneLabel: String = "已完成"
    @Published var multiSelectLabel: String = "多选"
    @Published var exitMultiSelectLabel: String = "完成"
    @Published var quickShareLabel: String = "快捷分享"

    @Published var themeOptions: [NativeThemeOption] = [
        NativeThemeOption(id: "notion", name: "Notion"),
        NativeThemeOption(id: "apple", name: "Apple"),
        NativeThemeOption(id: "github", name: "GitHub"),
        NativeThemeOption(id: "google", name: "Google"),
    ]

    let localeOptions: [NativeLocaleOption] = [
        NativeLocaleOption(code: "zh-CN", label: "简体中文"),
        NativeLocaleOption(code: "en", label: "English"),
        NativeLocaleOption(code: "ja", label: "日本語"),
    ]

    weak var webView: WKWebView? {
        didSet {
            if webView != nil && !pendingActionScripts.isEmpty {
                let queued = pendingActionScripts
                pendingActionScripts.removeAll()
                for js in queued {
                    webView?.evaluateJavaScript(js, completionHandler: nil)
                }
            }
        }
    }
    private var pendingActionScripts: [String] = []
    private var cancellables = Set<AnyCancellable>()

    var hasAnySheetPresented: Bool {
        isComposerPresented || isAuthSheetPresented || isSyncSheetPresented ||
            isImportSheetPresented || activeDetailTask != nil || activeSharePayload != nil
    }

    init() {
        let systemDark = UITraitCollection.current.userInterfaceStyle == .dark
        self.resolvedMode = systemDark ? "dark" : "light"
        self.canvasHex = systemDark ? "#161616" : "#f8f7f4"

        NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in
                guard let self, !self.hasAnySheetPresented else { return }
                withAnimation(.easeOut(duration: 0.2)) {
                    self.isKeyboardVisible = true
                }
            }
            .store(in: &cancellables)

        NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in
                guard let self, self.isKeyboardVisible else { return }
                withAnimation(.easeOut(duration: 0.2)) {
                    self.isKeyboardVisible = false
                }
            }
            .store(in: &cancellables)

        $searchQuery
            .dropFirst()
            .handleEvents(receiveOutput: { [weak self] _ in
                guard let self, !self.isApplyingRemoteSearch else { return }
                self.lastLocalSearchEditAt = Date()
            })
            .debounce(for: .milliseconds(150), scheduler: RunLoop.main)
            .removeDuplicates()
            .sink { [weak self] nextQuery in
                guard let self, !self.isApplyingRemoteSearch else { return }
                self.sendAction("set-search", payload: nextQuery)
            }
            .store(in: &cancellables)
    }

    func l10n(_ zh: String, _ en: String, _ ja: String) -> String {
        if locale.hasPrefix("zh") { return zh }
        if locale.hasPrefix("ja") { return ja }
        return en
    }

    var isDark: Bool {
        resolvedMode == "dark"
    }

    var colorScheme: ColorScheme {
        isDark ? .dark : .light
    }

    var canvasUIColor: UIColor {
        UIColor(hexString: canvasHex) ?? (isDark ? .systemBackground : .systemGroupedBackground)
    }

    var canvasColor: Color {
        Color(uiColor: canvasUIColor)
    }

    var tabs: [NativeTabItem] {
        [
            NativeTabItem(id: "schedule", label: scheduleLabel, symbol: "calendar.badge.clock"),
            NativeTabItem(id: "grouped", label: groupedLabel, symbol: "square.stack.3d.up"),
            NativeTabItem(id: "board", label: boardLabel, symbol: "rectangle.split.3x1"),
        ]
    }

    func milestones(for project: String) -> [String] {
        let trimmed = project.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty, let list = milestonesByProject[trimmed], !list.isEmpty {
            return list
        }
        return allMilestones
    }

    private func setIfChanged<T: Equatable>(_ keyPath: ReferenceWritableKeyPath<NativeChromeStore, T>, to value: T) {
        if self[keyPath: keyPath] != value {
            self[keyPath: keyPath] = value
        }
    }

    func applyPayload(_ dict: [String: Any]) {
        if let v = dict["title"] as? String, !v.isEmpty { setIfChanged(\.title, to: v) }
        if let v = dict["viewMode"] as? String, !v.isEmpty { setIfChanged(\.viewMode, to: v) }
        if let v = dict["resolvedMode"] as? String { setIfChanged(\.resolvedMode, to: v) }
        if let v = dict["theme"] as? String { setIfChanged(\.theme, to: v) }
        if let v = dict["locale"] as? String { setIfChanged(\.locale, to: v) }
        if let v = dict["canvasHex"] as? String, !v.isEmpty { setIfChanged(\.canvasHex, to: v) }
        if let v = dict["dateText"] as? String { setIfChanged(\.dateText, to: v) }
        if let v = dict["progressDone"] as? Int { setIfChanged(\.progressDone, to: v) }
        if let v = dict["progressTotal"] as? Int { setIfChanged(\.progressTotal, to: v) }
        if let v = dict["selectionMode"] as? Bool { setIfChanged(\.selectionMode, to: v) }
        if let v = dict["selectedCount"] as? Int { setIfChanged(\.selectedCount, to: v) }
        if let v = dict["totalVisibleCount"] as? Int { setIfChanged(\.totalVisibleCount, to: v) }
        if let rawSelectedIds = dict["selectedTaskIds"] as? [String] {
            setIfChanged(\.selectedTaskIds, to: Set(rawSelectedIds))
        }
        if let v = dict["hasActiveWebModal"] as? Bool { setIfChanged(\.hasActiveWebModal, to: v) }
        if let v = dict["backendBaseUrl"] as? String, !v.isEmpty { setIfChanged(\.backendBaseUrl, to: v) }
        if let v = dict["lastSavedText"] as? String { setIfChanged(\.lastSavedText, to: v) }

        if let rawShare = dict["activeSharePayload"] as? [String: Any],
           let sid = rawShare["id"] as? String, !sid.isEmpty {
            let nextShare = NativeShareExportPayload(
                id: sid,
                title: rawShare["title"] as? String ?? l10n("分享", "Share", "共有"),
                plainText: rawShare["plainText"] as? String ?? "",
                markdown: rawShare["markdown"] as? String ?? "",
                taskCount: rawShare["taskCount"] as? Int ?? 0
            )
            setIfChanged(\.activeSharePayload, to: nextShare)
        } else if dict["activeSharePayload"] is NSNull {
            setIfChanged(\.activeSharePayload, to: nil)
        }

        if let rawToast = dict["toast"] as? [String: Any],
           let tid = rawToast["id"] as? Int,
           let msg = rawToast["message"] as? String, !msg.isEmpty {
            let nextToast = NativeToastItem(
                id: tid,
                message: msg,
                tone: rawToast["tone"] as? String ?? "default",
                canUndo: rawToast["canUndo"] as? Bool ?? false
            )
            setIfChanged(\.activeToast, to: nextToast)
        } else if dict["toast"] is NSNull {
            setIfChanged(\.activeToast, to: nil)
        }

        if let rawTasks = dict["visibleTasks"] as? [[String: Any]] {
            setIfChanged(\.tasks, to: rawTasks.compactMap(Self.parseTaskItem))
        }
        if let rawCompleted = dict["completedTasks"] as? [[String: Any]] {
            setIfChanged(\.completedTasks, to: rawCompleted.compactMap(Self.parseTaskItem))
        }
        if let v = dict["isSyncing"] as? Bool { setIfChanged(\.isSyncing, to: v) }
        if let v = dict["pendingCount"] as? Int { setIfChanged(\.pendingCount, to: v) }
        if let v = dict["liveConnected"] as? Bool { setIfChanged(\.liveConnected, to: v) }
        if let v = dict["showAuthButton"] as? Bool { setIfChanged(\.showAuthButton, to: v) }
        if let v = dict["authenticated"] as? Bool { setIfChanged(\.authenticated, to: v) }
        if let v = dict["username"] as? String {
            setIfChanged(\.username, to: v.isEmpty ? nil : v)
        } else if dict["username"] is NSNull {
            setIfChanged(\.username, to: nil)
        }

        if let v = dict["filter"] as? String { setIfChanged(\.filter, to: v) }
        if let v = dict["unassignedCount"] as? Int { setIfChanged(\.unassignedCount, to: v) }
        if let v = dict["selectedProject"] as? String {
            setIfChanged(\.selectedProject, to: v.isEmpty ? nil : v)
        } else if dict["selectedProject"] is NSNull {
            setIfChanged(\.selectedProject, to: nil)
        }

        // Only adopt remote searchQuery when user is not mid-typing (prevents echo clobber)
        if let remoteSearch = dict["searchQuery"] as? String,
           remoteSearch != searchQuery,
           Date().timeIntervalSince(lastLocalSearchEditAt) > 0.6 {
            isApplyingRemoteSearch = true
            searchQuery = remoteSearch
            isApplyingRemoteSearch = false
        }

        if let counts = dict["filterCounts"] as? [String: Any] {
            if let v = counts["all"] as? Int { setIfChanged(\.countAll, to: v) }
            if let v = counts["active"] as? Int { setIfChanged(\.countActive, to: v) }
            if let v = counts["done"] as? Int { setIfChanged(\.countDone, to: v) }
        }

        if let rawProjects = dict["projects"] as? [[String: Any]] {
            let parsedProjects: [NativeProjectItem] = rawProjects.compactMap { item in
                guard let name = item["name"] as? String, !name.isEmpty else { return nil }
                return NativeProjectItem(
                    id: name,
                    name: name,
                    activeCount: item["activeCount"] as? Int ?? 0,
                    totalCount: item["totalCount"] as? Int ?? 0
                )
            }
            setIfChanged(\.projects, to: parsedProjects)
        }

        if let rawMilestones = dict["milestonesByProject"] as? [String: [String]] {
            setIfChanged(\.milestonesByProject, to: rawMilestones)
        }
        if let rawAllMilestones = dict["allMilestones"] as? [String] {
            setIfChanged(\.allMilestones, to: rawAllMilestones)
        }

        if let rawDetail = dict["activeTaskDetail"] as? [String: Any] {
            if let parsed = Self.parseTaskDetail(rawDetail) {
                setIfChanged(\.activeDetailTask, to: parsed)
            }
        } else if dict["activeTaskDetail"] is NSNull {
            setIfChanged(\.activeDetailTask, to: nil)
        }

        if let labels = dict["labels"] as? [String: Any] {
            if let v = labels["schedule"] as? String { setIfChanged(\.scheduleLabel, to: v) }
            if let v = labels["grouped"] as? String { setIfChanged(\.groupedLabel, to: v) }
            if let v = labels["board"] as? String { setIfChanged(\.boardLabel, to: v) }
            if let v = labels["quickAdd"] as? String { setIfChanged(\.quickAddLabel, to: v) }
            if let v = labels["sync"] as? String { setIfChanged(\.syncLabel, to: v) }
            if let v = labels["account"] as? String { setIfChanged(\.accountLabel, to: v) }
            if let v = labels["signIn"] as? String { setIfChanged(\.signInLabel, to: v) }
            if let v = labels["themeMenu"] as? String { setIfChanged(\.themeMenuLabel, to: v) }
            if let v = labels["languageMenu"] as? String { setIfChanged(\.languageMenuLabel, to: v) }
            if let v = labels["switchThemeMode"] as? String { setIfChanged(\.switchThemeModeLabel, to: v) }
            if let v = labels["copyMarkdown"] as? String { setIfChanged(\.copyMarkdownLabel, to: v) }
            if let v = labels["exportMarkdown"] as? String { setIfChanged(\.exportMarkdownLabel, to: v) }
            if let v = labels["importMarkdown"] as? String { setIfChanged(\.importMarkdownLabel, to: v) }
            if let v = labels["resetStarter"] as? String { setIfChanged(\.resetStarterLabel, to: v) }
            if let v = labels["searchPrompt"] as? String { setIfChanged(\.searchPrompt, to: v) }
            if let v = labels["allProjects"] as? String { setIfChanged(\.allProjectsLabel, to: v) }
            if let v = labels["unassigned"] as? String { setIfChanged(\.unassignedLabel, to: v) }
            if let v = labels["filterAll"] as? String { setIfChanged(\.filterAllLabel, to: v) }
            if let v = labels["filterActive"] as? String { setIfChanged(\.filterActiveLabel, to: v) }
            if let v = labels["filterDone"] as? String { setIfChanged(\.filterDoneLabel, to: v) }
            if let v = labels["multiSelect"] as? String { setIfChanged(\.multiSelectLabel, to: v) }
            if let v = labels["exitMultiSelect"] as? String { setIfChanged(\.exitMultiSelectLabel, to: v) }
            if let v = labels["quickShare"] as? String { setIfChanged(\.quickShareLabel, to: v) }

            if let themes = labels["themes"] as? [String: String] {
                let order = ["notion", "apple", "github", "google"]
                let nextThemes = order.map { id in
                    NativeThemeOption(id: id, name: themes[id] ?? id.capitalized)
                }
                setIfChanged(\.themeOptions, to: nextThemes)
            }
        }
    }

    private static func parseTaskItem(_ dict: [String: Any]) -> NativeTaskItem? {
        guard let id = dict["id"] as? String, !id.isEmpty else { return nil }
        return NativeTaskItem(
            id: id,
            title: dict["title"] as? String ?? "",
            status: dict["status"] as? String ?? "todo",
            deadline: dict["deadline"] as? String ?? "",
            deadlineLabel: dict["deadlineLabel"] as? String ?? "",
            deadlineTone: dict["deadlineTone"] as? String ?? "normal",
            queueOrder: dict["queueOrder"] as? Int,
            project: dict["project"] as? String ?? "",
            workItem: dict["workItem"] as? String ?? "",
            hasDetails: dict["hasDetails"] as? Bool ?? false,
            hasPlan: dict["hasPlan"] as? Bool ?? false,
            subtaskDone: dict["subtaskDone"] as? Int ?? 0,
            subtaskTotal: dict["subtaskTotal"] as? Int ?? 0,
            attachmentCount: dict["attachmentCount"] as? Int ?? 0,
            completed: dict["completed"] as? Bool ?? false
        )
    }

    private static func parseTaskDetail(_ dict: [String: Any]) -> NativeTaskDetail? {
        guard let id = dict["id"] as? String, !id.isEmpty else { return nil }
        let rawSubtasks = dict["subtasks"] as? [[String: Any]] ?? []
        let subtasks: [NativeSubtaskItem] = rawSubtasks.compactMap { sub in
            guard let sid = sub["id"] as? String, let stitle = sub["title"] as? String else {
                return nil
            }
            return NativeSubtaskItem(
                id: sid,
                title: stitle,
                completed: sub["completed"] as? Bool ?? false
            )
        }
        let rawAttachments = dict["attachments"] as? [[String: Any]] ?? []
        let attachments: [NativeAttachmentItem] = rawAttachments.compactMap { att in
            guard let aid = att["id"] as? String, let name = att["name"] as? String else {
                return nil
            }
            let mime = att["mimeType"] as? String ?? ""
            let url = att["url"] as? String ?? ""
            return NativeAttachmentItem(
                id: aid,
                name: name,
                mimeType: mime,
                url: url,
                isImage: mime.lowercased().hasPrefix("image/")
            )
        }
        return NativeTaskDetail(
            id: id,
            title: dict["title"] as? String ?? "",
            status: dict["status"] as? String ?? "todo",
            deadline: dict["deadline"] as? String ?? "",
            isQueued: dict["isQueued"] as? Bool ?? false,
            project: dict["project"] as? String ?? "",
            workItem: dict["workItem"] as? String ?? "",
            details: dict["details"] as? String ?? "",
            plan: dict["plan"] as? String ?? "",
            subtasks: subtasks,
            attachments: attachments
        )
    }

    func resolveAttachmentURL(_ rawUrl: String) -> URL? {
        let trimmed = rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return nil }
        if trimmed.hasPrefix("http://") || trimmed.hasPrefix("https://") || trimmed.hasPrefix("data:") {
            return URL(string: trimmed)
        }
        let base = backendBaseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if trimmed.hasPrefix("/") {
            return URL(string: base + trimmed)
        }
        return URL(string: base + "/" + trimmed)
    }

    func openComposer(workItem: String? = nil, status: String? = nil) {
        composerPresetWorkItem = workItem
        composerPresetStatus = status
        isComposerPresented = true
    }

    func sendAction(_ type: String, payload: Any? = nil) {
        var detail: [String: Any] = ["type": type]
        if let payload {
            detail["payload"] = payload
        }
        guard
            JSONSerialization.isValidJSONObject(detail),
            let data = try? JSONSerialization.data(withJSONObject: detail),
            let json = String(data: data, encoding: .utf8)
        else { return }

        let js = "window.dispatchEvent(new CustomEvent('capacitor:native-action', { detail: \(json) }));"
        if let webView {
            webView.evaluateJavaScript(js, completionHandler: nil)
        } else {
            pendingActionScripts.append(js)
        }
    }
}

private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var delegate: WKScriptMessageHandler?

    init(_ delegate: WKScriptMessageHandler) {
        self.delegate = delegate
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        delegate?.userContentController(userContentController, didReceive: message)
    }
}

final class ScheduleBridgeViewController: CAPBridgeViewController, WKScriptMessageHandler {
    private static let chromeHandlerName = "nativeChrome"
    weak var chromeStore: NativeChromeStore?

    override func viewDidLoad() {
        super.viewDidLoad()

        view.backgroundColor = chromeStore?.canvasUIColor ?? .systemBackground

        if let webView = self.webView {
            chromeStore?.webView = webView

            let userContentController = webView.configuration.userContentController
            userContentController.removeScriptMessageHandler(forName: Self.chromeHandlerName)
            userContentController.add(WeakScriptMessageHandler(self), name: Self.chromeHandlerName)

            webView.isOpaque = false
            webView.backgroundColor = .clear
            webView.allowsBackForwardNavigationGestures = false

            let scrollView = webView.scrollView
            scrollView.backgroundColor = .clear
            scrollView.contentInsetAdjustmentBehavior = .never
            scrollView.keyboardDismissMode = .interactive
        }
    }

    func syncAppearance(canvasColor: UIColor) {
        if view.backgroundColor != canvasColor {
            view.backgroundColor = canvasColor
        }
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.chromeHandlerName else { return }
        guard let body = message.body as? [String: Any] else { return }
        Task { @MainActor [weak self] in
            self?.chromeStore?.applyPayload(body)
            if let color = self?.chromeStore?.canvasUIColor {
                self?.syncAppearance(canvasColor: color)
            }
        }
    }
}

struct CapacitorView: UIViewControllerRepresentable {
    let store: NativeChromeStore

    func makeUIViewController(context: Context) -> CAPBridgeViewController {
        let vc = ScheduleBridgeViewController()
        vc.chromeStore = store
        return vc
    }

    func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {
        guard let bridgeVC = vc as? ScheduleBridgeViewController else { return }
        bridgeVC.chromeStore = store
        if let webView = bridgeVC.webView, store.webView !== webView {
            store.webView = webView
        }
        bridgeVC.syncAppearance(canvasColor: store.canvasUIColor)
    }
}

extension UIColor {
    convenience init?(hexString: String) {
        let cleaned = hexString.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "#", with: "")
        guard cleaned.count == 6, let value = UInt64(cleaned, radix: 16) else {
            return nil
        }
        let r = CGFloat((value >> 16) & 0xFF) / 255.0
        let g = CGFloat((value >> 8) & 0xFF) / 255.0
        let b = CGFloat(value & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b, alpha: 1.0)
    }
}

enum NativeDateHelper {
    private static let dateTimeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ssXXX"
        return f
    }()

    private static let dateOnlyFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private static let localDateTimeSecFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
        return f
    }()

    private static let localDateTimeMinFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd'T'HH:mm"
        return f
    }()

    private static let localSpaceDateTimeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd HH:mm"
        return f
    }()

    private static let isoFractionalFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let isoStandardFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static func isoDateString(from date: Date, includeTime: Bool) -> String {
        if includeTime {
            dateTimeFormatter.timeZone = TimeZone.current
            return dateTimeFormatter.string(from: date)
        } else {
            dateOnlyFormatter.timeZone = TimeZone.current
            return dateOnlyFormatter.string(from: date)
        }
    }

    static func parseDeadline(_ raw: String) -> (date: Date, hasSpecificTime: Bool) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return (Date(), false) }

        let hasTimeComponent = trimmed.contains("T") || trimmed.contains(" ")

        if hasTimeComponent {
            if let d = isoFractionalFormatter.date(from: trimmed) {
                return (d, true)
            }
            if let d = isoStandardFormatter.date(from: trimmed) {
                return (d, true)
            }
            localDateTimeSecFormatter.timeZone = TimeZone.current
            if let d = localDateTimeSecFormatter.date(from: trimmed) {
                return (d, true)
            }
            localDateTimeMinFormatter.timeZone = TimeZone.current
            if let d = localDateTimeMinFormatter.date(from: trimmed) {
                return (d, true)
            }
            localSpaceDateTimeFormatter.timeZone = TimeZone.current
            if let d = localSpaceDateTimeFormatter.date(from: trimmed) {
                return (d, true)
            }
        }

        dateOnlyFormatter.timeZone = TimeZone.current
        if let d = dateOnlyFormatter.date(from: String(trimmed.prefix(10))) {
            return (d, false)
        }

        return (Date(), false)
    }

    static func replacingDay(of original: Date, withDayFrom targetDay: Date, preserveTime: Bool) -> Date {
        guard preserveTime else { return targetDay }
        let cal = Calendar.current
        let dayComps = cal.dateComponents([.year, .month, .day], from: targetDay)
        let timeComps = cal.dateComponents([.hour, .minute], from: original)
        var merged = DateComponents()
        merged.year = dayComps.year
        merged.month = dayComps.month
        merged.day = dayComps.day
        merged.hour = timeComps.hour
        merged.minute = timeComps.minute
        return cal.date(from: merged) ?? targetDay
    }
}
