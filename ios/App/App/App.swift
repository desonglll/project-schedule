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

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                NativeTopControls(store: store)

                ZStack {
                    store.canvasColor
                        .ignoresSafeArea()

                    // Hidden background Capacitor bridge (surfaces only when a legacy web modal is active)
                    CapacitorView(store: store)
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
                            Image(systemName: "arrow.triangle.2.circlepath")
                                .font(.system(size: 15, weight: .medium))
                                .rotationEffect(.degrees(store.isSyncing ? 360 : 0))
                                .animation(
                                    store.isSyncing
                                        ? .linear(duration: 0.9).repeatForever(autoreverses: false)
                                        : .default,
                                    value: store.isSyncing
                                )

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
                    .accessibilityLabel(store.syncLabel)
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
                            store.sendAction("copy-markdown")
                        } label: {
                            Label(store.copyMarkdownLabel, systemImage: "doc.on.clipboard")
                        }

                        Button {
                            store.sendAction("export-markdown")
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
                            store.sendAction("reset-starter")
                        } label: {
                            Label(store.resetStarterLabel, systemImage: "arrow.counterclockwise")
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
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
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if store.selectionMode && !store.isKeyboardVisible && !store.hasActiveWebModal {
                NativeBulkActionBar(store: store)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .ignoresSafeArea(.keyboard, edges: .bottom)
        .animation(.spring(response: 0.3, dampingFraction: 0.85), value: store.selectionMode)
        .animation(.easeOut(duration: 0.2), value: store.isKeyboardVisible)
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
        .sheet(item: $store.activeSharePayload) { sharePayload in
            NativeShareExportSheet(store: store, payload: sharePayload)
        }
        .preferredColorScheme(store.colorScheme)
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
