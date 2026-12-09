import SwiftUI
import UIKit

struct NativeBulkActionBar: View {
    @ObservedObject var store: NativeChromeStore

    var body: some View {
        if #available(iOS 26.0, *) {
            NativeLiquidGlassBulkBar(store: store)
        } else {
            NativeFallbackBulkBar(store: store)
        }
    }
}

@available(iOS 26.0, *)
private struct NativeLiquidGlassBulkBar: View {
    @ObservedObject var store: NativeChromeStore
    @Namespace private var bulkNamespace

    private var hasSelection: Bool { store.selectedCount > 0 }
    private var allSelected: Bool {
        store.totalVisibleCount > 0 && store.selectedCount >= store.totalVisibleCount
    }

    var body: some View {
        GlassEffectContainer(spacing: 10) {
            HStack(spacing: 10) {
                HStack(spacing: 4) {
                    Button {
                        let feedback = UISelectionFeedbackGenerator()
                        feedback.selectionChanged()
                        store.sendAction(allSelected ? "bulk-clear" : "bulk-select-all")
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: allSelected ? "checkmark.circle.fill" : "circle")
                                .font(.system(size: 16, weight: .semibold))
                            Text("\(store.selectedCount)")
                                .font(.subheadline.monospacedDigit().weight(.semibold))
                        }
                        .padding(.horizontal, 10)
                        .frame(height: 46)
                        .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)

                    Divider()
                        .frame(height: 22)
                        .opacity(0.35)

                    NativeBulkStatusMenu(store: store, disabled: !hasSelection)
                    NativeBulkMoveMenu(store: store, disabled: !hasSelection)
                    NativeBulkCopyMenu(store: store, disabled: !hasSelection)

                    Button {
                        let feedback = UIImpactFeedbackGenerator(style: .light)
                        feedback.impactOccurred()
                        store.sendAction("bulk-share")
                    } label: {
                        Image(systemName: "square.and.arrow.up")
                            .font(.system(size: 16, weight: .medium))
                            .frame(width: 38, height: 46)
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .disabled(!hasSelection)
                    .opacity(hasSelection ? 1 : 0.4)

                    Button {
                        let feedback = UINotificationFeedbackGenerator()
                        feedback.notificationOccurred(.warning)
                        store.sendAction("bulk-delete")
                    } label: {
                        Image(systemName: "trash")
                            .font(.system(size: 16, weight: .medium))
                            .foregroundStyle(.red)
                            .frame(width: 38, height: 46)
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .disabled(!hasSelection)
                    .opacity(hasSelection ? 1 : 0.4)
                }
                .padding(.horizontal, 6)
                .frame(height: 56)
                .glassEffect(.regular.interactive(), in: .capsule)
                .glassEffectID("bulk-capsule", in: bulkNamespace)

                Button {
                    let feedback = UISelectionFeedbackGenerator()
                    feedback.selectionChanged()
                    store.sendAction("bulk-exit")
                } label: {
                    Image(systemName: "checkmark")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(Color.primary)
                        .frame(width: 56, height: 56)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .glassEffectID("bulk-done", in: bulkNamespace)
                .accessibilityLabel(store.exitMultiSelectLabel)
            }
        }
        .padding(.horizontal, 14)
        .padding(.bottom, 8)
    }
}

private struct NativeFallbackBulkBar: View {
    @ObservedObject var store: NativeChromeStore

    private var hasSelection: Bool { store.selectedCount > 0 }
    private var allSelected: Bool {
        store.totalVisibleCount > 0 && store.selectedCount >= store.totalVisibleCount
    }

    var body: some View {
        HStack(spacing: 10) {
            HStack(spacing: 4) {
                Button {
                    store.sendAction(allSelected ? "bulk-clear" : "bulk-select-all")
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: allSelected ? "checkmark.circle.fill" : "circle")
                        Text("\(store.selectedCount)")
                            .font(.subheadline.monospacedDigit().weight(.semibold))
                    }
                    .padding(.horizontal, 10)
                    .frame(height: 46)
                }
                .buttonStyle(.plain)

                NativeBulkStatusMenu(store: store, disabled: !hasSelection)
                NativeBulkMoveMenu(store: store, disabled: !hasSelection)
                NativeBulkCopyMenu(store: store, disabled: !hasSelection)

                Button {
                    store.sendAction("bulk-share")
                } label: {
                    Image(systemName: "square.and.arrow.up")
                        .frame(width: 36, height: 46)
                }
                .buttonStyle(.plain)
                .disabled(!hasSelection)
                .opacity(hasSelection ? 1 : 0.4)

                Button {
                    store.sendAction("bulk-delete")
                } label: {
                    Image(systemName: "trash")
                        .foregroundStyle(.red)
                        .frame(width: 36, height: 46)
                }
                .buttonStyle(.plain)
                .disabled(!hasSelection)
                .opacity(hasSelection ? 1 : 0.4)
            }
            .padding(.horizontal, 6)
            .frame(height: 56)
            .background(.ultraThinMaterial, in: Capsule())
            .shadow(color: .black.opacity(0.15), radius: 12, y: 5)

            Button {
                store.sendAction("bulk-exit")
            } label: {
                Image(systemName: "checkmark")
                    .font(.system(size: 19, weight: .semibold))
                    .frame(width: 56, height: 56)
                    .background(.ultraThinMaterial, in: Circle())
                    .shadow(color: .black.opacity(0.15), radius: 12, y: 5)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 14)
        .padding(.bottom, 8)
    }
}

private struct NativeBulkStatusMenu: View {
    @ObservedObject var store: NativeChromeStore
    let disabled: Bool
    private var isZh: Bool { store.locale.hasPrefix("zh") }

    var body: some View {
        Menu {
            Button {
                store.sendAction("bulk-status", payload: "todo")
            } label: {
                Label(isZh ? "设为待办" : "To Do", systemImage: "circle")
            }
            Button {
                store.sendAction("bulk-status", payload: "in_progress")
            } label: {
                Label(isZh ? "设为进行中" : "In Progress", systemImage: "play.circle")
            }
            Button {
                store.sendAction("bulk-status", payload: "in_review")
            } label: {
                Label(isZh ? "设为待验收" : "In Review", systemImage: "eye.circle")
            }
            Button {
                store.sendAction("bulk-status", payload: "blocked")
            } label: {
                Label(isZh ? "设为阻塞" : "Blocked", systemImage: "exclamationmark.triangle")
            }
            Divider()
            Button {
                store.sendAction("bulk-status", payload: "done")
            } label: {
                Label(isZh ? "标记已完成" : "Done", systemImage: "checkmark.circle.fill")
            }
        } label: {
            Image(systemName: "flag.circle")
                .font(.system(size: 16, weight: .medium))
                .frame(width: 38, height: 46)
                .contentShape(Circle())
        }
        .disabled(disabled)
        .opacity(disabled ? 0.4 : 1)
    }
}

private struct NativeBulkMoveMenu: View {
    @ObservedObject var store: NativeChromeStore
    let disabled: Bool
    private var isZh: Bool { store.locale.hasPrefix("zh") }

    var body: some View {
        Menu {
            ForEach(store.projects) { project in
                Button {
                    store.sendAction("bulk-move-project", payload: project.name)
                } label: {
                    Label(project.name, systemImage: "folder")
                }
            }
            Divider()
            Button(role: .destructive) {
                store.sendAction("bulk-move-project", payload: "")
            } label: {
                Label(isZh ? "移出项目（未分组）" : "Clear Project", systemImage: "folder.badge.minus")
            }
        } label: {
            Image(systemName: "folder")
                .font(.system(size: 16, weight: .medium))
                .frame(width: 38, height: 46)
                .contentShape(Circle())
        }
        .disabled(disabled)
        .opacity(disabled ? 0.4 : 1)
    }
}

private struct NativeBulkCopyMenu: View {
    @ObservedObject var store: NativeChromeStore
    let disabled: Bool
    private var isZh: Bool { store.locale.hasPrefix("zh") }

    var body: some View {
        Menu {
            Button {
                store.sendAction("bulk-copy", payload: "rich-plain")
            } label: {
                Label(isZh ? "复制完整纯文本" : "Plain Text", systemImage: "doc.plaintext")
            }
            Button {
                store.sendAction("bulk-copy", payload: "markdown")
            } label: {
                Label(isZh ? "复制完整 Markdown" : "Markdown", systemImage: "doc.richtext")
            }
            Button {
                store.sendAction("bulk-copy", payload: "plain-l1")
            } label: {
                Label(isZh ? "仅复制一级标题" : "Titles Only", systemImage: "text.alignleft")
            }
            Button {
                store.sendAction("bulk-copy", payload: "md-l12")
            } label: {
                Label(isZh ? "复制 Checkbox 清单（含子任务）" : "Markdown Checkboxes", systemImage: "checklist")
            }
        } label: {
            Image(systemName: "doc.on.doc")
                .font(.system(size: 16, weight: .medium))
                .frame(width: 38, height: 46)
                .contentShape(Circle())
        }
        .disabled(disabled)
        .opacity(disabled ? 0.4 : 1)
    }
}
