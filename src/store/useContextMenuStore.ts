import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { create } from 'zustand';

export interface ContextMenuItem {
  id: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  danger?: boolean;
  dividerBefore?: boolean;
  /** Optional nested submenu items opened on hover / click */
  children?: ContextMenuItem[];
  onSelect?: () => void;
}

export interface ContextMenuState {
  open: boolean;
  x: number;
  y: number;
  header?: string;
  items: ContextMenuItem[];
  openMenu: (payload: { x: number; y: number; header?: string; items: ContextMenuItem[] }) => void;
  closeMenu: () => void;
}

export const useContextMenuStore = create<ContextMenuState>((set) => ({
  open: false,
  x: 0,
  y: 0,
  header: undefined,
  items: [],
  openMenu: ({ x, y, header, items }) => {
    if (items.length === 0) return;
    set({ open: true, x, y, header, items });
  },
  closeMenu: () => set({ open: false, header: undefined, items: [] }),
}));

/**
 * Let native browser context menu through inside editable controls or when the user
 * actively highlighted text so copying selected text is never broken.
 */
export function shouldBypassCustomContextMenu(event: ReactMouseEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (target) {
    if (target.closest('input, textarea, [contenteditable="true"]')) {
      return true;
    }
  }
  if (typeof window !== 'undefined') {
    const selectedText = window.getSelection()?.toString().trim();
    if (selectedText && selectedText.length > 0) {
      return true;
    }
  }
  return false;
}
