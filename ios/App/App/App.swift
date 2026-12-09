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

                    // 100% Native SwiftUI primary views (Schedule / Milestones / Kanban)
                    Group {
                        if store.viewMode == "board" {
                            NativeKanbanBoardView(store: store)
                        } else if store.viewMode == "grouped" {
                            NativeMilestoneGroupView(store: store)
                        } else {
                            NativeScheduleListView(store: store)
                        }
                    }
                    .ignoresSafeArea(edges: .bottom)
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
            }
        }
        .overlay(alignment: .bottom) {
            if !store.isKeyboardVisible && !store.hasActiveWebModal {
                if store.selectionMode {
                    NativeBulkActionBar(store: store)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                } else {
                    bottomNavigationChrome
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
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
    private var bottomNavigationChrome: some View {
        if #available(iOS 26.0, *) {
            NativeLiquidGlassBottomBar(store: store)
        } else {
            NativeFallbackBottomBar(store: store)
        }
    }
}

@available(iOS 26.0, *)
private struct NativeLiquidGlassBottomBar: View {
    @ObservedObject var store: NativeChromeStore
    @Namespace private var glassNamespace

    var body: some View {
        GlassEffectContainer(spacing: 12) {
            HStack(spacing: 12) {
                HStack(spacing: 2) {
                    ForEach(store.tabs) { tab in
                        let isSelected = store.viewMode == tab.id
                        Button {
                            guard store.viewMode != tab.id else { return }
                            let feedback = UISelectionFeedbackGenerator()
                            feedback.selectionChanged()
                            withAnimation(.spring(response: 0.34, dampingFraction: 0.78)) {
                                store.viewMode = tab.id
                            }
                            store.sendAction("set-view", payload: tab.id)
                        } label: {
                            VStack(spacing: 3) {
                                Image(systemName: tab.symbol)
                                    .font(.system(size: 16, weight: isSelected ? .semibold : .regular))
                                Text(tab.label)
                                    .font(.system(size: 10.5, weight: isSelected ? .semibold : .medium))
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.85)
                            }
                            .foregroundStyle(isSelected ? Color.primary : Color.secondary)
                            .frame(maxWidth: .infinity)
                            .frame(height: 50)
                            .background {
                                if isSelected {
                                    Capsule()
                                        .fill(Color.primary.opacity(store.isDark ? 0.16 : 0.09))
                                        .matchedGeometryEffect(id: "active-tab-pill", in: glassNamespace)
                                }
                            }
                            .contentShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(4)
                .glassEffect(.regular.interactive(), in: .capsule)
                .glassEffectID("schedule-tab-bar", in: glassNamespace)

                Button {
                    let feedback = UIImpactFeedbackGenerator(style: .light)
                    feedback.impactOccurred()
                    store.openComposer()
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundStyle(Color.primary)
                        .frame(width: 58, height: 58)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .glassEffectID("schedule-quick-add", in: glassNamespace)
                .accessibilityLabel(store.quickAddLabel)
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }
}

private struct NativeFallbackBottomBar: View {
    @ObservedObject var store: NativeChromeStore
    @Namespace private var fallbackNamespace

    var body: some View {
        HStack(spacing: 12) {
            HStack(spacing: 2) {
                ForEach(store.tabs) { tab in
                    let isSelected = store.viewMode == tab.id
                    Button {
                        guard store.viewMode != tab.id else { return }
                        let feedback = UISelectionFeedbackGenerator()
                        feedback.selectionChanged()
                        withAnimation(.spring(response: 0.34, dampingFraction: 0.78)) {
                            store.viewMode = tab.id
                        }
                        store.sendAction("set-view", payload: tab.id)
                    } label: {
                        VStack(spacing: 3) {
                            Image(systemName: tab.symbol)
                                .font(.system(size: 16, weight: isSelected ? .semibold : .regular))
                            Text(tab.label)
                                .font(.system(size: 10.5, weight: isSelected ? .semibold : .medium))
                                .lineLimit(1)
                                .minimumScaleFactor(0.85)
                        }
                        .foregroundStyle(isSelected ? Color.primary : Color.secondary)
                        .frame(maxWidth: .infinity)
                        .frame(height: 50)
                        .background {
                            if isSelected {
                                Capsule()
                                    .fill(Color.primary.opacity(store.isDark ? 0.16 : 0.09))
                                    .matchedGeometryEffect(id: "fallback-pill", in: fallbackNamespace)
                            }
                        }
                        .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(4)
            .background(.ultraThinMaterial, in: Capsule())
            .overlay(Capsule().strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5))
            .shadow(color: Color.black.opacity(0.14), radius: 14, y: 6)

            Button {
                let feedback = UIImpactFeedbackGenerator(style: .light)
                feedback.impactOccurred()
                store.isComposerPresented = true
            } label: {
                Image(systemName: "plus")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(Color.primary)
                    .frame(width: 58, height: 58)
                    .background(.ultraThinMaterial, in: Circle())
                    .overlay(Circle().strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5))
                    .shadow(color: Color.black.opacity(0.14), radius: 14, y: 6)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(store.quickAddLabel)
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }
}
