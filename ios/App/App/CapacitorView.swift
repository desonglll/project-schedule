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
