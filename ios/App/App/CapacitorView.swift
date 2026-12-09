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

@MainActor
final class NativeChromeStore: ObservableObject {
    @Published var title: String = "项目排期"
    @Published var viewMode: String = "schedule"
    @Published var resolvedMode: String = "light"
    @Published var theme: String = "notion"
    @Published var locale: String = "zh-CN"
    @Published var canvasHex: String = "#f7f6f3"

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

    // M1-1 & M1-3: Projects, milestones, filters
    @Published var projects: [NativeProjectItem] = []
    @Published var unassignedCount: Int = 0
    @Published var selectedProject: String? = nil
    @Published var milestonesByProject: [String: [String]] = [:]
    @Published var allMilestones: [String] = []
    @Published var filter: String = "all"
    @Published var countAll: Int = 0
    @Published var countActive: Int = 0
    @Published var countDone: Int = 0

    // M1-2: Native .searchable query
    @Published var searchQuery: String = ""
    private var isApplyingRemoteSearch = false

    // M2-1: Multi-select bulk bar state
    @Published var selectionMode: Bool = false
    @Published var selectedCount: Int = 0
    @Published var totalVisibleCount: Int = 0
    @Published var selectedTaskIds: Set<String> = []

    // M3: Native task list & views state
    @Published var tasks: [NativeTaskItem] = []
    @Published var completedTasks: [NativeTaskItem] = []
    @Published var hasActiveWebModal: Bool = false
    @Published var backendBaseUrl: String = "https://todo.sd-machine.online"
    @Published var composerPresetWorkItem: String? = nil
    @Published var composerPresetStatus: String? = nil

    // M1-1, M2-2 & M4: Native modal sheets
    @Published var isComposerPresented: Bool = false
    @Published var isAuthSheetPresented: Bool = false
    @Published var isSyncSheetPresented: Bool = false
    @Published var isImportSheetPresented: Bool = false
    @Published var activeDetailTask: NativeTaskDetail? = nil
    @Published var activeSharePayload: NativeShareExportPayload? = nil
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

    weak var webView: WKWebView?
    private var cancellables = Set<AnyCancellable>()

    init() {
        NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in
                withAnimation(.easeOut(duration: 0.2)) {
                    self?.isKeyboardVisible = true
                }
            }
            .store(in: &cancellables)

        NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in
                withAnimation(.easeOut(duration: 0.2)) {
                    self?.isKeyboardVisible = false
                }
            }
            .store(in: &cancellables)

        $searchQuery
            .dropFirst()
            .removeDuplicates()
            .sink { [weak self] nextQuery in
                guard let self, !self.isApplyingRemoteSearch else { return }
                self.sendAction("set-search", payload: nextQuery)
            }
            .store(in: &cancellables)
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

    func applyPayload(_ dict: [String: Any]) {
        if let v = dict["title"] as? String, !v.isEmpty { title = v }
        if let v = dict["viewMode"] as? String, !v.isEmpty { viewMode = v }
        if let v = dict["resolvedMode"] as? String { resolvedMode = v }
        if let v = dict["theme"] as? String { theme = v }
        if let v = dict["locale"] as? String { locale = v }
        if let v = dict["canvasHex"] as? String, !v.isEmpty { canvasHex = v }
        if let v = dict["dateText"] as? String { dateText = v }
        if let v = dict["progressDone"] as? Int { progressDone = v }
        if let v = dict["progressTotal"] as? Int { progressTotal = v }
        if let v = dict["selectionMode"] as? Bool { selectionMode = v }
        if let v = dict["selectedCount"] as? Int { selectedCount = v }
        if let v = dict["totalVisibleCount"] as? Int { totalVisibleCount = v }
        if let rawSelectedIds = dict["selectedTaskIds"] as? [String] {
            selectedTaskIds = Set(rawSelectedIds)
        }
        if let v = dict["hasActiveWebModal"] as? Bool { hasActiveWebModal = v }
        if let v = dict["backendBaseUrl"] as? String, !v.isEmpty { backendBaseUrl = v }
        if let v = dict["lastSavedText"] as? String { lastSavedText = v }
        if let rawShare = dict["activeSharePayload"] as? [String: Any],
           let sid = rawShare["id"] as? String, !sid.isEmpty {
            activeSharePayload = NativeShareExportPayload(
                id: sid,
                title: rawShare["title"] as? String ?? "分享",
                plainText: rawShare["plainText"] as? String ?? "",
                markdown: rawShare["markdown"] as? String ?? "",
                taskCount: rawShare["taskCount"] as? Int ?? 0
            )
        } else if dict["activeSharePayload"] is NSNull {
            if activeSharePayload != nil {
                activeSharePayload = nil
            }
        }
        if let rawTasks = dict["visibleTasks"] as? [[String: Any]] {
            tasks = rawTasks.compactMap(Self.parseTaskItem)
        }
        if let rawCompleted = dict["completedTasks"] as? [[String: Any]] {
            completedTasks = rawCompleted.compactMap(Self.parseTaskItem)
        }
        if let v = dict["isSyncing"] as? Bool { isSyncing = v }
        if let v = dict["pendingCount"] as? Int { pendingCount = v }
        if let v = dict["liveConnected"] as? Bool { liveConnected = v }
        if let v = dict["showAuthButton"] as? Bool { showAuthButton = v }
        if let v = dict["authenticated"] as? Bool { authenticated = v }
        if let v = dict["username"] as? String {
            username = v.isEmpty ? nil : v
        } else if dict["username"] is NSNull {
            username = nil
        }

        if let v = dict["filter"] as? String { filter = v }
        if let v = dict["unassignedCount"] as? Int { unassignedCount = v }
        if let v = dict["selectedProject"] as? String {
            selectedProject = v.isEmpty ? nil : v
        } else if dict["selectedProject"] is NSNull {
            selectedProject = nil
        }

        if let remoteSearch = dict["searchQuery"] as? String, remoteSearch != searchQuery {
            isApplyingRemoteSearch = true
            searchQuery = remoteSearch
            isApplyingRemoteSearch = false
        }

        if let counts = dict["filterCounts"] as? [String: Any] {
            if let v = counts["all"] as? Int { countAll = v }
            if let v = counts["active"] as? Int { countActive = v }
            if let v = counts["done"] as? Int { countDone = v }
        }

        if let rawProjects = dict["projects"] as? [[String: Any]] {
            projects = rawProjects.compactMap { item in
                guard let name = item["name"] as? String, !name.isEmpty else { return nil }
                return NativeProjectItem(
                    id: name,
                    name: name,
                    activeCount: item["activeCount"] as? Int ?? 0,
                    totalCount: item["totalCount"] as? Int ?? 0
                )
            }
        }

        if let rawMilestones = dict["milestonesByProject"] as? [String: [String]] {
            milestonesByProject = rawMilestones
        }
        if let rawAllMilestones = dict["allMilestones"] as? [String] {
            allMilestones = rawAllMilestones
        }

        if let rawDetail = dict["activeTaskDetail"] as? [String: Any] {
            if let parsed = Self.parseTaskDetail(rawDetail) {
                activeDetailTask = parsed
            }
        } else if dict["activeTaskDetail"] is NSNull {
            if activeDetailTask != nil {
                activeDetailTask = nil
            }
        }

        if let labels = dict["labels"] as? [String: Any] {
            if let v = labels["schedule"] as? String { scheduleLabel = v }
            if let v = labels["grouped"] as? String { groupedLabel = v }
            if let v = labels["board"] as? String { boardLabel = v }
            if let v = labels["quickAdd"] as? String { quickAddLabel = v }
            if let v = labels["sync"] as? String { syncLabel = v }
            if let v = labels["account"] as? String { accountLabel = v }
            if let v = labels["signIn"] as? String { signInLabel = v }
            if let v = labels["themeMenu"] as? String { themeMenuLabel = v }
            if let v = labels["languageMenu"] as? String { languageMenuLabel = v }
            if let v = labels["switchThemeMode"] as? String { switchThemeModeLabel = v }
            if let v = labels["copyMarkdown"] as? String { copyMarkdownLabel = v }
            if let v = labels["exportMarkdown"] as? String { exportMarkdownLabel = v }
            if let v = labels["importMarkdown"] as? String { importMarkdownLabel = v }
            if let v = labels["resetStarter"] as? String { resetStarterLabel = v }
            if let v = labels["searchPrompt"] as? String { searchPrompt = v }
            if let v = labels["allProjects"] as? String { allProjectsLabel = v }
            if let v = labels["unassigned"] as? String { unassignedLabel = v }
            if let v = labels["filterAll"] as? String { filterAllLabel = v }
            if let v = labels["filterActive"] as? String { filterActiveLabel = v }
            if let v = labels["filterDone"] as? String { filterDoneLabel = v }
            if let v = labels["multiSelect"] as? String { multiSelectLabel = v }
            if let v = labels["exitMultiSelect"] as? String { exitMultiSelectLabel = v }
            if let v = labels["quickShare"] as? String { quickShareLabel = v }

            if let themes = labels["themes"] as? [String: String] {
                let order = ["notion", "apple", "github", "google"]
                themeOptions = order.map { id in
                    NativeThemeOption(id: id, name: themes[id] ?? id.capitalized)
                }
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
        webView?.evaluateJavaScript(js, completionHandler: nil)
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
    private let nativeRefreshControl = UIRefreshControl()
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
            scrollView.alwaysBounceVertical = true

            nativeRefreshControl.addTarget(
                self,
                action: #selector(handlePullToRefresh(_:)),
                for: .valueChanged
            )
            scrollView.refreshControl = nativeRefreshControl
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()

        guard let scrollView = self.webView?.scrollView else { return }
        let bottomClearance = view.safeAreaInsets.bottom + 82
        scrollView.verticalScrollIndicatorInsets = UIEdgeInsets(
            top: 0,
            left: 0,
            bottom: bottomClearance,
            right: 0
        )
    }

    func syncAppearance(canvasColor: UIColor) {
        view.backgroundColor = canvasColor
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
                self?.view.backgroundColor = color
            }
        }
    }

    @objc private func handlePullToRefresh(_ sender: UIRefreshControl) {
        let feedback = UIImpactFeedbackGenerator(style: .light)
        feedback.impactOccurred()

        webView?.evaluateJavaScript(
            "window.dispatchEvent(new CustomEvent('capacitor:pull-to-refresh'));",
            completionHandler: nil
        )

        DispatchQueue.main.asyncAfter(deadline: .now() + 0.75) { [weak sender] in
            sender?.endRefreshing()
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
        if let webView = bridgeVC.webView {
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
    static func isoDateString(from date: Date, includeTime: Bool) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone.current
        if includeTime {
            formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ssXXX"
        } else {
            formatter.dateFormat = "yyyy-MM-dd"
        }
        return formatter.string(from: date)
    }

    static func parseDeadline(_ raw: String) -> (date: Date, hasSpecificTime: Bool) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return (Date(), false) }

        let isoWithOffset = ISO8601DateFormatter()
        isoWithOffset.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = isoWithOffset.date(from: trimmed) {
            let comps = Calendar.current.dateComponents([.hour, .minute], from: d)
            let isEndOfDay = (comps.hour == 23 && comps.minute == 59)
            return (d, !isEndOfDay)
        }

        let isoStandard = ISO8601DateFormatter()
        isoStandard.formatOptions = [.withInternetDateTime]
        if let d = isoStandard.date(from: trimmed) {
            let comps = Calendar.current.dateComponents([.hour, .minute], from: d)
            let isEndOfDay = (comps.hour == 23 && comps.minute == 59)
            return (d, !isEndOfDay)
        }

        let dateOnly = DateFormatter()
        dateOnly.locale = Locale(identifier: "en_US_POSIX")
        dateOnly.timeZone = TimeZone.current
        dateOnly.dateFormat = "yyyy-MM-dd"
        if let d = dateOnly.date(from: String(trimmed.prefix(10))) {
            return (d, false)
        }

        return (Date(), false)
    }
}
