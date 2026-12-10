import Capacitor
import SwiftUI
import UIKit

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate
    @StateObject private var chromeStore = NativeChromeStore()

    var body: some Scene {
        WindowGroup {
            NativeScheduleShellView(store: chromeStore)
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}

private struct NativeScheduleShellView: View {
    @ObservedObject var store: NativeChromeStore
    @State private var showResetStarterConfirm = false
    @State private var toastDismissTask: Task<Void, Never>? = nil

    private var showsTabBar: Bool {
        !store.selectionMode && !store.isKeyboardVisible && !store.hasActiveWebModal
    }

    private var tabSelection: Binding<String> {
        Binding(
            get: { store.viewMode },
            set: { mode in
                guard mode != store.viewMode else { return }
                store.viewMode = mode
                store.sendAction("set-view", payload: mode)
            }
        )
    }

    private var rootSharePayloadBinding: Binding<NativeShareExportPayload?> {
        Binding(
            get: { store.activeDetailTask == nil ? store.activeSharePayload : nil },
            set: { next in
                if next == nil {
                    store.activeSharePayload = nil
                }
            }
        )
    }

    private var syncAccessibilityLabel: String {
        if store.isSyncing {
            return "\(store.syncLabel) — \(store.l10n("同步中", "Syncing", "同期中"))"
        }
        if store.pendingCount > 0 {
            return "\(store.syncLabel) — \(store.l10n("\(store.pendingCount) 项待同步", "\(store.pendingCount) pending", "\(store.pendingCount) 件未同期"))"
        }
        if store.liveConnected {
            return "\(store.syncLabel) — \(store.l10n("已实时连接", "Live connected", "ライブ接続中"))"
        }
        return store.syncLabel
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                NativeTopControls(store: store)

                ZStack {
                    store.canvasColor
                        .ignoresSafeArea()

                    // Hidden background Capacitor bridge (surfaces only when a legacy web modal is active)
                    CapacitorView(store: store)
                        .ignoresSafeArea(.keyboard, edges: .bottom)
                        .ignoresSafeArea(edges: .bottom)
                        .opacity(store.hasActiveWebModal ? 1 : 0.001)
                        .allowsHitTesting(store.hasActiveWebModal)
                        .zIndex(store.hasActiveWebModal ? 2 : 0)

                    scheduleTabs
                        .zIndex(1)
                }
            }
            .background(store.canvasColor.ignoresSafeArea())
            .navigationTitle(store.title)
            .navigationBarTitleDisplayMode(.inline)
            .searchable(
                text: $store.searchQuery,
                placement: .navigationBarDrawer(displayMode: .automatic),
                prompt: store.searchPrompt
            )
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        let feedback = UISelectionFeedbackGenerator()
                        feedback.selectionChanged()
                        store.isSyncSheetPresented = true
                    } label: {
                        ZStack(alignment: .topTrailing) {
                            syncIconView

                            if store.pendingCount > 0 {
                                Circle()
                                    .fill(Color.orange)
                                    .frame(width: 7, height: 7)
                                    .offset(x: 3, y: -2)
                            } else if store.liveConnected {
                                Circle()
                                    .fill(Color.green)
                                    .frame(width: 6, height: 6)
                                    .offset(x: 3, y: -2)
                            }
                        }
                    }
                    .accessibilityLabel(syncAccessibilityLabel)
                }

                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        let feedback = UISelectionFeedbackGenerator()
                        feedback.selectionChanged()
                        store.sendAction("toggle-theme")
                    } label: {
                        Image(systemName: store.isDark ? "sun.max" : "moon")
                    }
                    .accessibilityLabel(store.switchThemeModeLabel)

                    Menu {
                        if store.showAuthButton {
                            Button {
                                store.isAuthSheetPresented = true
                            } label: {
                                Label(
                                    store.username ?? store.accountLabel,
                                    systemImage: store.authenticated
                                        ? "person.crop.circle.fill"
                                        : "person.crop.circle"
                                )
                            }
                        }

                        Button {
                            store.isSyncSheetPresented = true
                        } label: {
                            Label(store.syncLabel, systemImage: "arrow.triangle.2.circlepath")
                        }

                        Divider()

                        Menu {
                            ForEach(store.themeOptions) { option in
                                Button {
                                    let feedback = UISelectionFeedbackGenerator()
                                    feedback.selectionChanged()
                                    store.theme = option.id
                                    store.sendAction("set-theme", payload: option.id)
                                } label: {
                                    if store.theme == option.id {
                                        Label(option.name, systemImage: "checkmark")
                                    } else {
                                        Text(option.name)
                                    }
                                }
                            }
                        } label: {
                            Label(store.themeMenuLabel, systemImage: "paintbrush")
                        }

                        Menu {
                            ForEach(store.localeOptions) { option in
                                Button {
                                    let feedback = UISelectionFeedbackGenerator()
                                    feedback.selectionChanged()
                                    store.locale = option.code
                                    store.sendAction("set-locale", payload: option.code)
                                } label: {
                                    if store.locale == option.code {
                                        Label(option.label, systemImage: "checkmark")
                                    } else {
                                        Text(option.label)
                                    }
                                }
                            }
                        } label: {
                            Label(store.languageMenuLabel, systemImage: "globe")
                        }

                        Divider()

                        Button {
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            store.sendAction("copy-markdown")
                        } label: {
                            Label(store.copyMarkdownLabel, systemImage: "doc.on.clipboard")
                        }

                        Button {
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            store.sendAction("native-export-markdown")
                        } label: {
                            Label(store.exportMarkdownLabel, systemImage: "square.and.arrow.up")
                        }

                        Button {
                            store.isImportSheetPresented = true
                        } label: {
                            Label(store.importMarkdownLabel, systemImage: "square.and.arrow.down")
                        }

                        Divider()

                        Button(role: .destructive) {
                            showResetStarterConfirm = true
                        } label: {
                            Label(store.resetStarterLabel, systemImage: "arrow.counterclockwise")
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .accessibilityLabel(store.l10n("更多选项", "More Options", "その他のメニュー"))
                }

                ToolbarItem(placement: .topBarTrailing) {
                    if showsTabBar {
                        Button {
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            store.openComposer()
                        } label: {
                            Label(store.quickAddLabel, systemImage: "plus")
                        }
                    }
                }
            }
            .confirmationDialog(
                store.l10n("重置为示例任务？", "Reset to starter tasks?", "サンプルタスクにリセットしますか？"),
                isPresented: $showResetStarterConfirm,
                titleVisibility: .visible
            ) {
                Button(store.resetStarterLabel, role: .destructive) {
                    UINotificationFeedbackGenerator().notificationOccurred(.warning)
                    store.sendAction("native-reset-starter")
                }
                Button(store.l10n("取消", "Cancel", "キャンセル"), role: .cancel) {}
            } message: {
                Text(
                    store.l10n(
                        "当前所有任务将被替换为初始示例任务，重置后可在底部提示中撤销。",
                        "Current tasks will be replaced with starter tasks. You can undo from the toast banner.",
                        "現在のタスクはサンプルに置き換わります。下部のバナーから元に戻せます。"
                    )
                )
            }
        }
        .overlay(alignment: .bottom) {
            if let toast = store.activeToast, !store.hasActiveWebModal {
                NativeToastBanner(
                    toast: toast,
                    undoLabel: store.l10n("撤销", "Undo", "元に戻す"),
                    dismissLabel: store.l10n("关闭提示", "Dismiss", "閉じる"),
                    onUndo: {
                        UINotificationFeedbackGenerator().notificationOccurred(.success)
                        store.activeToast = nil
                        store.sendAction("toast-undo")
                    },
                    onDismiss: {
                        store.activeToast = nil
                        store.sendAction("toast-dismiss")
                    }
                )
                .padding(.horizontal, 16)
                .padding(.bottom, store.selectionMode ? 78 : (showsTabBar ? 62 : 14))
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if store.selectionMode && !store.isKeyboardVisible && !store.hasActiveWebModal {
                NativeBulkActionBar(store: store)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(response: 0.3, dampingFraction: 0.85), value: store.selectionMode)
        .animation(.spring(response: 0.28, dampingFraction: 0.86), value: store.activeToast?.id)
        .animation(.easeOut(duration: 0.2), value: store.isKeyboardVisible)
        .onChange(of: store.activeToast?.id) { _ in
            toastDismissTask?.cancel()
            guard let toast = store.activeToast else { return }
            let durationNs: UInt64 = toast.canUndo ? 8_000_000_000 : 2_800_000_000
            let toastId = toast.id
            toastDismissTask = Task { @MainActor in
                try? await Task.sleep(nanoseconds: durationNs)
                guard !Task.isCancelled, store.activeToast?.id == toastId else { return }
                store.activeToast = nil
                store.sendAction("toast-dismiss")
            }
        }
        .sheet(isPresented: $store.isComposerPresented) {
            NativeTaskComposerSheet(store: store)
        }
        .sheet(item: $store.activeDetailTask) { detailTask in
            NativeTaskDetailSheet(store: store, task: detailTask)
        }
        .sheet(isPresented: $store.isAuthSheetPresented) {
            NativeAuthSheet(store: store)
        }
        .sheet(isPresented: $store.isSyncSheetPresented) {
            NativeSyncSheet(store: store)
        }
        .sheet(isPresented: $store.isImportSheetPresented) {
            NativeImportMarkdownSheet(store: store)
        }
        .sheet(item: rootSharePayloadBinding) { sharePayload in
            NativeShareExportSheet(store: store, payload: sharePayload)
        }
        .preferredColorScheme(store.colorScheme)
    }

    @ViewBuilder
    private var syncIconView: some View {
        if #available(iOS 18.0, *) {
            Image(systemName: "arrow.triangle.2.circlepath")
                .font(.system(size: 15, weight: .medium))
                .symbolEffect(.rotate, isActive: store.isSyncing)
        } else {
            Image(systemName: "arrow.triangle.2.circlepath")
                .font(.system(size: 15, weight: .medium))
                .opacity(store.isSyncing ? 0.5 : 1.0)
        }
    }

    @ViewBuilder
    private var scheduleTabs: some View {
        if #available(iOS 18.0, *) {
            TabView(selection: tabSelection) {
                ForEach(store.tabs) { tab in
                    Tab(tab.label, systemImage: tab.symbol, value: tab.id) {
                        tabContent(for: tab)
                    }
                }
            }
        } else {
            TabView(selection: tabSelection) {
                ForEach(store.tabs) { tab in
                    tabContent(for: tab)
                        .tabItem { Label(tab.label, systemImage: tab.symbol) }
                        .tag(tab.id)
                }
            }
        }
    }

    private func tabContent(for tab: NativeTabItem) -> some View {
        Group {
            switch tab.id {
            case "board": NativeKanbanBoardView(store: store)
            case "grouped": NativeMilestoneGroupView(store: store)
            default: NativeScheduleListView(store: store)
            }
        }
        .toolbar(showsTabBar ? .automatic : .hidden, for: .tabBar)
    }
}

private struct NativeToastBanner: View {
    let toast: NativeToastItem
    let undoLabel: String
    let dismissLabel: String
    let onUndo: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            if toast.tone == "success" {
                Image(systemName: "checkmark.circle.fill")
                    .font(.subheadline)
                    .foregroundStyle(.green)
            } else if toast.tone == "warning" {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.subheadline)
                    .foregroundStyle(.orange)
            }

            Text(toast.message)
                .font(.subheadline.weight(.medium))
                .lineLimit(2)
                .foregroundStyle(.primary)

            Spacer(minLength: 4)

            if toast.canUndo {
                Button(action: onUndo) {
                    Label(undoLabel, systemImage: "arrow.uturn.backward")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(Capsule().fill(Color.accentColor.opacity(0.16)))
                        .foregroundStyle(Color.accentColor)
                }
                .buttonStyle(.plain)
            }

            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .frame(width: 28, height: 28)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(dismissLabel)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(.regularMaterial, in: Capsule())
        .overlay(
            Capsule().strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5)
        )
        .shadow(color: .black.opacity(0.16), radius: 14, y: 6)
    }
}
