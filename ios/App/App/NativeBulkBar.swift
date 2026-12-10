import SwiftUI
import UIKit

struct NativeBulkActionBar: View {
    @ObservedObject var store: NativeChromeStore
    @State private var showDeleteConfirm = false

    var body: some View {
        Group {
            if #available(iOS 26.0, *) {
                NativeLiquidGlassBulkBar(store: store, onRequestDelete: { showDeleteConfirm = true })
            } else {
                NativeFallbackBulkBar(store: store, onRequestDelete: { showDeleteConfirm = true })
            }
        }
        .confirmationDialog(
            store.l10n(
                "删除已选中的 \(store.selectedCount) 项任务？",
                "Delete \(store.selectedCount) selected tasks?",
                "選択中の \(store.selectedCount) 件を削除しますか？"
            ),
            isPresented: $showDeleteConfirm,
            titleVisibility: .visible
        ) {
            Button(
                store.l10n("删除 \(store.selectedCount) 项", "Delete \(store.selectedCount)", "\(store.selectedCount) 件を削除"),
                role: .destructive
            ) {
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
                store.sendAction("bulk-delete")
            }
            Button(store.l10n("取消", "Cancel", "キャンセル"), role: .cancel) {}
        }
    }
}

@available(iOS 26.0, *)
private struct NativeLiquidGlassBulkBar: View {
    @ObservedObject var store: NativeChromeStore
    let onRequestDelete: () -> Void
    @Namespace private var bulkNamespace

    private var hasSelection: Bool { store.selectedCount > 0 }
    private var allSelected: Bool {
        store.totalVisibleCount > 0 && store.selectedCount >= store.totalVisibleCount
    }

    var body: some View {
        GlassEffectContainer(spacing: 8) {
            HStack(spacing: 8) {
                HStack(spacing: 2) {
                    Button {
                        UISelectionFeedbackGenerator().selectionChanged()
                        store.sendAction(allSelected ? "bulk-clear" : "bulk-select-all")
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: allSelected ? "checkmark.circle.fill" : "circle")
                                .font(.system(size: 16, weight: .semibold))
                            Text("\(store.selectedCount)")
                                .font(.subheadline.monospacedDigit().weight(.semibold))
                        }
                        .padding(.horizontal, 8)
                        .frame(minHeight: 46)
                        .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(
                        allSelected
                            ? store.l10n("取消全选", "Clear selection", "選択を解除")
                            : store.l10n("全选可见任务", "Select all visible", "すべて選択")
                    )

                    Divider()
                        .frame(height: 22)
                        .opacity(0.35)

                    NativeBulkStatusMenu(store: store, disabled: !hasSelection)
                    NativeBulkMoveMenu(store: store, disabled: !hasSelection)
                    NativeBulkCopyMenu(store: store, disabled: !hasSelection)

                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        store.sendAction("bulk-share")
                    } label: {
                        Image(systemName: "square.and.arrow.up")
                            .font(.system(size: 16, weight: .medium))
                            .frame(minWidth: 32, maxWidth: 38, minHeight: 46)
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .disabled(!hasSelection)
                    .opacity(hasSelection ? 1 : 0.4)
                    .accessibilityLabel(store.l10n("批量分享", "Share selected", "選択項目を共有"))

                    Button {
                        UISelectionFeedbackGenerator().selectionChanged()
                        onRequestDelete()
                    } label: {
                        Image(systemName: "trash")
                            .font(.system(size: 16, weight: .medium))
                            .foregroundStyle(.red)
                            .frame(minWidth: 32, maxWidth: 38, minHeight: 46)
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .disabled(!hasSelection)
                    .opacity(hasSelection ? 1 : 0.4)
                    .accessibilityLabel(store.l10n("批量删除", "Delete selected", "選択項目を削除"))
                }
                .padding(.horizontal, 6)
                .frame(height: 54)
                .glassEffect(.regular.interactive(), in: .capsule)
                .glassEffectID("bulk-capsule", in: bulkNamespace)

                Button {
                    UISelectionFeedbackGenerator().selectionChanged()
                    store.sendAction("bulk-exit")
                } label: {
                    Image(systemName: "checkmark")
                        .font(.system(size: 19, weight: .semibold))
                        .foregroundStyle(Color.primary)
                        .frame(width: 54, height: 54)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .glassEffectID("bulk-done", in: bulkNamespace)
                .accessibilityLabel(store.exitMultiSelectLabel)
            }
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
    }
}

private struct NativeFallbackBulkBar: View {
    @ObservedObject var store: NativeChromeStore
    let onRequestDelete: () -> Void

    private var hasSelection: Bool { store.selectedCount > 0 }
    private var allSelected: Bool {
        store.totalVisibleCount > 0 && store.selectedCount >= store.totalVisibleCount
    }

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 2) {
                Button {
                    UISelectionFeedbackGenerator().selectionChanged()
                    store.sendAction(allSelected ? "bulk-clear" : "bulk-select-all")
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: allSelected ? "checkmark.circle.fill" : "circle")
                        Text("\(store.selectedCount)")
                            .font(.subheadline.monospacedDigit().weight(.semibold))
                    }
                    .padding(.horizontal, 8)
                    .frame(minHeight: 46)
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(
                    allSelected
                        ? store.l10n("取消全选", "Clear selection", "選択を解除")
                        : store.l10n("全选可见任务", "Select all visible", "すべて選択")
                )

                Divider()
                    .frame(height: 22)
                    .opacity(0.35)

                NativeBulkStatusMenu(store: store, disabled: !hasSelection)
                NativeBulkMoveMenu(store: store, disabled: !hasSelection)
                NativeBulkCopyMenu(store: store, disabled: !hasSelection)

                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    store.sendAction("bulk-share")
                } label: {
                    Image(systemName: "square.and.arrow.up")
                        .frame(minWidth: 32, maxWidth: 36, minHeight: 46)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(!hasSelection)
                .opacity(hasSelection ? 1 : 0.4)
                .accessibilityLabel(store.l10n("批量分享", "Share selected", "選択項目を共有"))

                Button {
                    UISelectionFeedbackGenerator().selectionChanged()
                    onRequestDelete()
                } label: {
                    Image(systemName: "trash")
                        .foregroundStyle(.red)
                        .frame(minWidth: 32, maxWidth: 36, minHeight: 46)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(!hasSelection)
                .opacity(hasSelection ? 1 : 0.4)
                .accessibilityLabel(store.l10n("批量删除", "Delete selected", "選択項目を削除"))
            }
            .padding(.horizontal, 6)
            .frame(height: 54)
            .background(.ultraThinMaterial, in: Capsule())
            .shadow(color: .black.opacity(0.15), radius: 12, y: 5)

            Button {
                UISelectionFeedbackGenerator().selectionChanged()
                store.sendAction("bulk-exit")
            } label: {
                Image(systemName: "checkmark")
                    .font(.system(size: 19, weight: .semibold))
                    .frame(width: 54, height: 54)
                    .background(.ultraThinMaterial, in: Circle())
                    .shadow(color: .black.opacity(0.15), radius: 12, y: 5)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(store.exitMultiSelectLabel)
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
    }
}

private struct NativeBulkStatusMenu: View {
    @ObservedObject var store: NativeChromeStore
    let disabled: Bool

    var body: some View {
        Menu {
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-status", payload: "todo")
            } label: {
                Label(store.l10n("设为待办", "To Do", "未着手にする"), systemImage: "circle")
            }
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-status", payload: "in_progress")
            } label: {
                Label(store.l10n("设为进行中", "In Progress", "進行中にする"), systemImage: "play.circle")
            }
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-status", payload: "in_review")
            } label: {
                Label(store.l10n("设为待验收", "In Review", "レビュー待ちにする"), systemImage: "eye.circle")
            }
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-status", payload: "blocked")
            } label: {
                Label(store.l10n("设为阻塞", "Blocked", "ブロックにする"), systemImage: "exclamationmark.triangle")
            }
            Divider()
            Button {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                store.sendAction("bulk-status", payload: "done")
            } label: {
                Label(store.l10n("标记已完成", "Done", "完了にする"), systemImage: "checkmark.circle.fill")
            }
        } label: {
            Image(systemName: "flag.circle")
                .font(.system(size: 16, weight: .medium))
                .frame(minWidth: 32, maxWidth: 38, minHeight: 46)
                .contentShape(Circle())
        }
        .disabled(disabled)
        .opacity(disabled ? 0.4 : 1)
        .accessibilityLabel(store.l10n("批量修改状态", "Change status", "ステータスを変更"))
    }
}

private struct NativeBulkMoveMenu: View {
    @ObservedObject var store: NativeChromeStore
    let disabled: Bool

    var body: some View {
        Menu {
            ForEach(store.projects) { project in
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    store.sendAction("bulk-move-project", payload: project.name)
                } label: {
                    Label(project.name, systemImage: "folder")
                }
            }
            if !store.projects.isEmpty {
                Divider()
            }
            Button(role: .destructive) {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-move-project", payload: "")
            } label: {
                Label(
                    store.l10n("移出项目（未分组）", "Clear Project", "プロジェクトを解除"),
                    systemImage: "folder.badge.minus"
                )
            }
        } label: {
            Image(systemName: "folder")
                .font(.system(size: 16, weight: .medium))
                .frame(minWidth: 32, maxWidth: 38, minHeight: 46)
                .contentShape(Circle())
        }
        .disabled(disabled)
        .opacity(disabled ? 0.4 : 1)
        .accessibilityLabel(store.l10n("移动到项目", "Move to project", "プロジェクトへ移動"))
    }
}

private struct NativeBulkCopyMenu: View {
    @ObservedObject var store: NativeChromeStore
    let disabled: Bool

    var body: some View {
        Menu {
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-copy", payload: "rich-plain")
            } label: {
                Label(store.l10n("复制完整纯文本", "Plain Text", "プレーンテキストをコピー"), systemImage: "doc.plaintext")
            }
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-copy", payload: "markdown")
            } label: {
                Label(store.l10n("复制完整 Markdown", "Markdown", "Markdown をコピー"), systemImage: "doc.richtext")
            }
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-copy", payload: "plain-l1")
            } label: {
                Label(store.l10n("仅复制一级标题", "Titles Only", "タイトルのみコピー"), systemImage: "text.alignleft")
            }
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                store.sendAction("bulk-copy", payload: "md-l12")
            } label: {
                Label(
                    store.l10n("复制 Checkbox 清单（含子任务）", "Markdown Checkboxes", "チェックリストをコピー"),
                    systemImage: "checklist"
                )
            }
            Divider()
            Button {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                store.sendAction("bulk-duplicate")
            } label: {
                Label(store.l10n("复制任务副本", "Duplicate Tasks", "タスクを複製"), systemImage: "plus.square.on.square")
            }
        } label: {
            Image(systemName: "doc.on.doc")
                .font(.system(size: 16, weight: .medium))
                .frame(minWidth: 32, maxWidth: 38, minHeight: 46)
                .contentShape(Circle())
        }
        .disabled(disabled)
        .opacity(disabled ? 0.4 : 1)
        .accessibilityLabel(store.l10n("复制与副本", "Copy & Duplicate", "コピー・複製"))
    }
}
