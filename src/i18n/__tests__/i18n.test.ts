import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  getMessages,
  isSupportedLocale,
  LOCALE_OPTIONS,
  SUPPORTED_LOCALES,
} from '@/i18n';

describe('i18n message catalogs', () => {
  it('defaults to English and validates supported locales', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(SUPPORTED_LOCALES).toEqual(['en', 'zh-CN', 'ja']);
    expect(LOCALE_OPTIONS.map((o) => o.code)).toEqual(['en', 'zh-CN', 'ja']);

    expect(isSupportedLocale('en')).toBe(true);
    expect(isSupportedLocale('zh-CN')).toBe(true);
    expect(isSupportedLocale('ja')).toBe(true);
    expect(isSupportedLocale('fr')).toBe(false);
  });

  it('returns localized copy across all supported languages', () => {
    expect(getMessages('en').app.title).toBe('Project Schedule');
    expect(getMessages('zh-CN').app.title).toBe('项目排期');
    expect(getMessages('ja').app.title).toBe('プロジェクト予定');

    expect(getMessages('en').toast.clearedCompleted(1)).toBe('Cleared 1 completed task');
    expect(getMessages('en').toast.clearedCompleted(3)).toBe('Cleared 3 completed tasks');
    expect(getMessages('zh-CN').toast.clearedCompleted(3)).toBe('已清理 3 条已完成任务');
    expect(getMessages('ja').toast.clearedCompleted(3)).toBe('完了済みタスク 3 件を削除しました');
  });
});
