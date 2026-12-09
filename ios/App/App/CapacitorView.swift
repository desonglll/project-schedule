import SwiftUI
import UIKit
import Capacitor

final class ScheduleBridgeViewController: CAPBridgeViewController {
    private let nativeRefreshControl = UIRefreshControl()

    override func viewDidLoad() {
        super.viewDidLoad()

        view.backgroundColor = .systemBackground

        if let webView = self.webView {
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
        let topBarClearance = view.safeAreaInsets.top + 52
        let bottomBarClearance = view.safeAreaInsets.bottom + 76

        scrollView.verticalScrollIndicatorInsets = UIEdgeInsets(
            top: topBarClearance,
            left: 0,
            bottom: bottomBarClearance,
            right: 0
        )

        // Position the native pull-to-refresh spinner cleanly below the fixed Liquid Glass header.
        nativeRefreshControl.bounds = CGRect(
            x: nativeRefreshControl.bounds.origin.x,
            y: -(view.safeAreaInsets.top + 48),
            width: nativeRefreshControl.bounds.width,
            height: nativeRefreshControl.bounds.height
        )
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

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        ScheduleBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
