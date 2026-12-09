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

@MainActor
final class NativeChromeStore: ObservableObject {
    @Published var title: String = "项目排期"
    @Published var viewMode: String = "schedule"
    @Published var resolvedMode: String = "light"
    @Published var theme: String = "notion"
    @Published var locale: String = "zh-CN"
    @Published var canvasHex: String = "#f7f6f3"
    @Published var selectionMode: Bool = false
    @Published var isSyncing: Bool = false
    @Published var pendingCount: Int = 0
    @Published var liveConnected: Bool = false
    @Published var showAuthButton: Bool = true
    @Published var authenticated: Bool = false
    @Published var username: String? = nil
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

    func applyPayload(_ dict: [String: Any]) {
        if let v = dict["title"] as? String, !v.isEmpty { title = v }
        if let v = dict["viewMode"] as? String, !v.isEmpty { viewMode = v }
        if let v = dict["resolvedMode"] as? String { resolvedMode = v }
        if let v = dict["theme"] as? String { theme = v }
        if let v = dict["locale"] as? String { locale = v }
        if let v = dict["canvasHex"] as? String, !v.isEmpty { canvasHex = v }
        if let v = dict["selectionMode"] as? Bool { selectionMode = v }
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

            if let themes = labels["themes"] as? [String: String] {
                let order = ["notion", "apple", "github", "google"]
                themeOptions = order.map { id in
                    NativeThemeOption(id: id, name: themes[id] ?? id.capitalized)
                }
            }
        }
    }

    func sendAction(_ type: String, payload: String? = nil) {
        var detail: [String: Any] = ["type": type]
        if let payload {
            detail["payload"] = payload
        }
        guard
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
