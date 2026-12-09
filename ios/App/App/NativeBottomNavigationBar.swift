import SwiftUI
import UIKit

struct NativeBottomNavigationBar: View {
    @ObservedObject var store: NativeChromeStore
    @Environment(\.layoutDirection) private var layoutDirection
    @GestureState private var dragLocation: CGFloat?

    private let tabHeight: CGFloat = 50

    var body: some View {
        Group {
            if #available(iOS 26.0, *) {
                GlassEffectContainer(spacing: 12) { controls }
            } else {
                controls
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 12)
    }

    private var controls: some View {
        HStack(spacing: 12) {
            if #available(iOS 26.0, *) {
                tabStrip.glassEffect(.regular.interactive(), in: .capsule)
                addButton.glassEffect(.regular.interactive(), in: .circle)
            } else {
                tabStrip
                    .background(.ultraThinMaterial, in: Capsule())
                    .overlay(Capsule().strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5))
                    .shadow(color: Color.black.opacity(0.14), radius: 14, y: 6)
                addButton
                    .background(.ultraThinMaterial, in: Circle())
                    .overlay(Circle().strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5))
                    .shadow(color: Color.black.opacity(0.14), radius: 14, y: 6)
            }
        }
    }

    private var tabStrip: some View {
        let tabs = layoutDirection == .leftToRight ? store.tabs : Array(store.tabs.reversed())

        return GeometryReader { geometry in
            let width = geometry.size.width
            let tabWidth = width / CGFloat(tabs.count)
            let selectedIndex = tabs.firstIndex { $0.id == store.viewMode } ?? 0
            let selectedCenter = (CGFloat(selectedIndex) + 0.5) * tabWidth
            let indicatorCenter = min(max(dragLocation ?? selectedCenter, tabWidth / 2), width - tabWidth / 2)

            HStack(spacing: 0) {
                ForEach(tabs) { tab in
                    tabButton(tab)
                }
            }
            .background {
                Capsule()
                    .fill(Color.primary.opacity(store.isDark ? 0.16 : 0.09))
                    .frame(width: tabWidth, height: tabHeight)
                    .position(x: indicatorCenter, y: tabHeight / 2)
                    .animation(
                        dragLocation == nil ? .spring(response: 0.34, dampingFraction: 0.78) : nil,
                        value: indicatorCenter
                    )
                    .allowsHitTesting(false)
            }
            .environment(\.layoutDirection, .leftToRight)
            .contentShape(Rectangle())
            .highPriorityGesture(tabDrag(tabs: tabs, tabWidth: tabWidth))
        }
        .frame(height: tabHeight)
        .padding(4)
    }

    private func tabButton(_ tab: NativeTabItem) -> some View {
        let isSelected = store.viewMode == tab.id

        return Button {
            select(tab)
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
            .frame(height: tabHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func tabDrag(tabs: [NativeTabItem], tabWidth: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 8)
            .updating($dragLocation) { value, location, _ in
                if abs(value.translation.width) > abs(value.translation.height) {
                    location = value.location.x
                }
            }
            .onEnded { value in
                guard tabWidth > 0, abs(value.translation.width) > abs(value.translation.height) else { return }
                let index = min(max(Int(value.location.x / tabWidth), 0), tabs.count - 1)
                select(tabs[index])
            }
    }

    private var addButton: some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            store.openComposer()
        } label: {
            Image(systemName: "plus")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(Color.primary)
                .frame(width: 58, height: 58)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.quickAddLabel)
    }

    private func select(_ tab: NativeTabItem) {
        guard store.viewMode != tab.id else { return }
        UISelectionFeedbackGenerator().selectionChanged()
        store.viewMode = tab.id
        store.sendAction("set-view", payload: tab.id)
    }
}
