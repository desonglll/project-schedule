import type { ColorMode, ThemeId } from '@/domain/appearance';
import type { TaskFilter, TaskStatus } from '@/domain/task';

export const SUPPORTED_LOCALES = ['en', 'zh-CN', 'ja'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

export interface LocaleOption {
  code: Locale;
  label: string;
  shortLabel: string;
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: 'en', label: 'English', shortLabel: 'EN' },
  { code: 'zh-CN', label: '简体中文', shortLabel: '中文' },
  { code: 'ja', label: '日本語', shortLabel: '日本語' },
];

export interface MessageCatalog {
  app: {
    title: string;
    pageTitle: string;
    subtitle: string;
    syncApi: string;
    syncApiShort: string;
    syncFile: string;
    syncFileShort: string;
    syncSaved: string;
    syncLocal: string;
    syncLocalShort: string;
  };
  header: {
    completedProgress: (done: number, total: number) => string;
    queuedPill: string;
    urgentPill: string;
    dataMenuAria: string;
    exportMarkdown: string;
    exportMarkdownFolder: string;
    copyMarkdown: string;
    importMarkdown: string;
    exportJson: string;
    importJson: string;
    resetStarter: string;
    shortcuts: string;
    exportSuccess: string;
    exportMarkdownSuccess: (attachmentCount: number, isZip: boolean) => string;
    exportFolderSuccess: (fileName: string, attachmentCount: number) => string;
    copyMarkdownSuccess: string;
    importError: string;
  };
  composer: {
    placeholder: string;
    titleAria: string;
    jump: string;
    jumped: string;
    jumpTitleOn: string;
    jumpTitleOff: string;
    add: string;
    quickToday: string;
    quickTomorrow: string;
    quickPlus2h: string;
    quickEod: string;
    shortcutHint: string;
    emptyTitleError: string;
    createFailed: string;
  };
  filters: {
    ariaLabel: string;
    labels: Record<TaskFilter, string>;
    searchPlaceholder: string;
    searchAria: string;
    clearSearchAria: string;
    clearCompleted: string;
  };
  status: Record<TaskStatus, string>;
  list: {
    emptySearchTitle: string;
    emptySearchHint: string;
    emptyTitle: string;
    emptyHint: string;
    priorityQueue: string;
    priorityHintDrag: string;
    priorityHintStatic: string;
    scheduledByDeadline: string;
    scheduledHintDrag: string;
    scheduledHintStatic: string;
    scheduledHintRelease: string;
    dropToJumpPrompt: string;
    dropToJumpRelease: string;
    completed: string;
    collapse: string;
    expand: string;
    dragIntentAdjust: (rank: number) => string;
    dragIntentJump: (rank: number) => string;
    dragIntentRelease: string;
  };
  row: {
    dragAria: string;
    dragTitle: string;
    expandDetailsAria: string;
    collapseDetailsAria: string;
    hasDetailsTitle: string;
    markDoneAria: (title: string) => string;
    markUndoneAria: (title: string) => string;
    editTitleAria: string;
    editButtonAria: (title: string) => string;
    editTitleTooltip: string;
    doubleClickToEdit: string;
    switchToTodo: string;
    switchToInProgress: string;
    start: string;
    jump: string;
    jumpTitle: string;
    deleteAria: (title: string) => string;
    deleteTitle: string;
  };
  details: {
    placeholder: string;
    bold: string;
    italic: string;
    code: string;
    heading: string;
    bulletList: string;
    taskList: string;
    quote: string;
    insertImage: string;
    attachFile: string;
    toggleMarkdownSource: string;
    sourcePlaceholder: string;
    attachmentsHeading: (count: number) => string;
    removeAttachmentAria: (name: string) => string;
    downloadAttachmentAria: (name: string) => string;
    pasteHint: string;
    uploadFailed: string;
    subtasksLabel: string;
    addSubtaskPlaceholder: string;
    addSubtaskButton: string;
    toggleSubtaskAria: (title: string, completed: boolean) => string;
    removeSubtaskAria: (title: string) => string;
  };
  markdownImport: {
    title: string;
    closeAria: string;
    description: string;
    placeholder: string;
    loadFile: string;
    previewSummary: (count: number, queued: number, withDetails: number) => string;
    emptyPreview: string;
    modeAppend: string;
    modeReplace: string;
    cancel: string;
    confirmImport: (count: number) => string;
    importedToast: (count: number, replaced: boolean) => string;
  };
  queueMenu: {
    badgeTitle: string;
    releaseAria: string;
    releaseTitle: string;
    closeAria: string;
    sheetHeading: (rank: number) => string;
    pinTop: string;
    moveUp: string;
    moveDown: string;
    release: string;
  };
  picker: {
    dialogAria: string;
    sheetTitle: string;
    closeAria: string;
    triggerTitle: (label: string) => string;
    nowHeader: (period: string, clock: string) => string;
    instantApply: string;
    monthHeading: (year: number, month: number) => string;
    thisMonth: string;
    prevMonthAria: string;
    nextMonthAria: string;
    exactTime: string;
    timeInputAria: string;
    noTime: string;
    noTimeTitle: string;
    addTime: string;
    previewNoTime: (dateIso: string) => string;
    confirm: string;
  };
  appearance: {
    switchToLight: string;
    switchToDark: string;
    openAria: string;
    openTitle: string;
    panelTitle: string;
    closeAria: string;
    modeLegend: string;
    modes: Record<ColorMode, string>;
    themes: Record<ThemeId, { name: string; tagline: string }>;
  };
  language: {
    openAria: string;
    panelTitle: string;
    closeAria: string;
  };
  storage: {
    badgeTitle: string;
    panelTitle: string;
    closeAria: string;
    modeApiTitle: string;
    modeFileTitle: string;
    modeLocalTitle: string;
    activeFileLabel: string;
    standardFileLabel: string;
    browserStorageLabel: string;
    localOnlyHint: string;
    copyPath: string;
    copied: string;
    exportBackup: string;
    changePath: string;
    pathPlaceholder: string;
    migrateCheckbox: string;
    savePath: string;
    saving: string;
    resetDefault: string;
    chooseNewFile: string;
    openExistingFile: string;
    unlinkFile: string;
    pathUpdated: (path: string) => string;
    fileLinked: (name: string) => string;
    fileUnlinked: string;
    updateFailed: string;
  };
  toast: {
    undo: string;
    dismissAria: string;
    addedAndJumped: string;
    deadlineUpdated: string;
    deletedTask: (title: string) => string;
    jumpedToFront: string;
    releasedFromQueue: string;
    draggedIntoQueue: string;
    draggedOutOfQueue: string;
    clearedCompleted: (count: number) => string;
    importedTasks: (count: number) => string;
    resetStarter: string;
    undone: string;
    migratedToFile: string;
    mergedLocalTasks: (count: number) => string;
    copiedPath: string;
  };
  shortcuts: {
    title: string;
    closeAria: string;
    groupNavigation: string;
    groupTask: string;
    groupGlobal: string;
    newTask: string;
    search: string;
    undo: string;
    toggleHelp: string;
    switchFilter: string;
    moveSelection: string;
    toggleExpand: string;
    toggleComplete: string;
    toggleProgress: string;
    toggleQueue: string;
    renameTask: string;
    deleteTask: string;
    clearFocus: string;
  };
  confirm: {
    closeAria: string;
    cancel: string;
    backupFirst: string;
    backupDone: string;
    typePhrasePrompt: (phrase: string) => string;
    resetTitle: string;
    resetDescription: (currentCount: number) => string;
    resetConfirm: string;
    importJsonTitle: string;
    importJsonDescription: (fileName: string, importCount: number, currentCount: number) => string;
    importJsonConfirm: (importCount: number) => string;
    clearCompletedTitle: string;
    clearCompletedDescription: (completedCount: number) => string;
    clearCompletedConfirm: (completedCount: number) => string;
    markdownReplaceWarning: (currentCount: number, importCount: number) => string;
  };
  auth: {
    menuItem: string;
    signInButton: string;
    modalTitle: string;
    closeAria: string;
    tabLogin: string;
    tabRegister: string;
    backendLabel: string;
    backendPlaceholder: string;
    backendSameOrigin: string;
    backendApply: string;
    backendChecking: string;
    backendConnectedNoAuth: string;
    backendConnectedAuth: string;
    backendUnreachable: string;
    usernameLabel: string;
    usernamePlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    submitLogin: string;
    submitRegister: string;
    submitting: string;
    signedInAs: (username: string) => string;
    cliTip: string;
    logout: string;
    loggedInToast: (username: string) => string;
    registeredToast: (username: string) => string;
    loggedOutToast: string;
    statusSignedOut: string;
    statusNoAuth: string;
  };
  sync: {
    buttonTitle: string;
    menuItem: string;
    modalTitle: string;
    closeAria: string;
    autoSyncLabel: string;
    autoSyncHintOn: string;
    autoSyncHintOff: string;
    syncNow: string;
    syncing: string;
    lastSynced: (timeLabel: string) => string;
    neverSynced: string;
    pendingTitle: (count: number) => string;
    upToDate: string;
    historyTitle: string;
    historySourceServer: string;
    historySourceLocal: string;
    historyEmpty: string;
    restoreButton: string;
    restoreConfirmTitle: (seq: number) => string;
    restoreConfirmDescription: (seq: number, taskCount: number) => string;
    restoreConfirmLabel: string;
    syncedToast: string;
    syncedUpToDateToast: string;
    syncFailedToast: string;
    restoredToast: (seq: number) => string;
    sourceLabels: Record<'web' | 'cli' | 'api' | 'rollback', string>;
    fieldLabels: Record<
      | 'title'
      | 'deadline'
      | 'status'
      | 'queueOrder'
      | 'parentId'
      | 'project'
      | 'workItem'
      | 'details'
      | 'subtasks'
      | 'attachments'
      | 'skills',
      string
    >;
  };
  projects: {
    barAria: string;
    all: string;
    unassigned: string;
    noProject: string;
    noProjectShort: string;
    assignTitle: string;
    newButton: string;
    newTitle: string;
    newPlaceholder: string;
    createAria: string;
    createSubmit: string;
    manageAria: string;
    manageTitle: string;
    saveRename: string;
    removeButton: string;
    removeHint: string;
  };
  workItems: {
    viewToggleAria: string;
    viewSchedule: string;
    viewGrouped: string;
    viewBoard: string;
    pickerTitle: string;
    noWorkItem: string;
    noWorkItemShort: string;
    newButton: string;
    newPlaceholder: string;
    createAria: string;
    createSubmit: string;
    manageAria: string;
    manageTitle: string;
    saveRename: string;
    removeButton: string;
    removeHint: string;
    directSection: string;
    directSectionAll: string;
    quickAddButton: string;
    quickAddPlaceholder: string;
    emptyCardHint: string;
    emptyViewTitle: string;
    emptyViewHint: string;
    countLabel: (count: number) => string;
    quickOrganizeAria: string;
    quickOrganizeTitle: string;
    projectSectionLabel: string;
    workItemSectionLabel: string;
    pendingApplyHint: string;
    idleOrganizeHint: string;
    confirmMove: string;
    cancelMove: string;
  };
  bulk: {
    toggleSelect: string;
    toggleSelectExit: string;
    selectedCount: (count: number) => string;
    pickHint: string;
    selectAll: string;
    clearSelection: string;
    moveButton: string;
    moveTitle: (count: number) => string;
    keepUnchanged: string;
    applyMove: (count: number) => string;
    movedToast: (count: number) => string;
    doneButton: string;
  };
  board: {
    ariaLabel: string;
    columnEmpty: string;
    addInColumn: string;
    addPlaceholder: string;
    statusMenuAria: string;
    approve: string;
    approveTitle: string;
    openDetails: string;
    collapseDetails: string;
    progressOverviewAria: string;
    overallProgress: string;
    tasksCompleted: (done: number, total: number) => string;
    subtasksCompleted: (done: number, total: number) => string;
    milestoneProgressLabel: string;
    projectProgressLabel: string;
    allGroups: string;
    ungroupedLabel: string;
    closeDrawerAria: string;
  };
  skills: {
    buttonLabel: string;
    configureAria: (milestone: string) => string;
    modalTitle: (milestone: string) => string;
    modalSubtitle: string;
    boundSkillsLabel: string;
    emptySkillsHint: string;
    skillNamePlaceholder: string;
    skillPathPlaceholder: string;
    skillNotePlaceholder: string;
    addSkillButton: string;
    removeSkillAria: (name: string) => string;
    rulesLabel: string;
    rulesPlaceholder: string;
    clearAll: string;
    save: string;
    cancel: string;
    savedToast: string;
    clearedToast: string;
    taskSectionTitle: string;
    inheritedFromMilestone: (milestone: string) => string;
    modeInherit: string;
    modeOverride: string;
    taskExtraSkillsLabel: string;
    taskRulesPlaceholder: string;
    editMilestoneSkills: string;
    noSkillsConfigured: string;
    countBadge: (count: number) => string;
  };
  contextMenu: {
    copyMarkdown: string;
    copyId: string;
    duplicateTask: string;
    copySelectedMarkdown: (count: number) => string;
    duplicateSelected: (count: number) => string;
    copyMilestoneMarkdown: string;
    duplicateMilestone: string;
    copyProjectMarkdown: string;
    duplicateProject: string;
    editMilestone: string;
    editProject: string;
    configureSkills: string;
    expandDetails: string;
    collapseDetails: string;
    deleteTask: string;
    copySuffix: string;
    copiedMarkdownToast: string;
    copiedSelectedToast: (count: number) => string;
    copiedIdToast: (id: string) => string;
    copiedMilestoneToast: (name: string) => string;
    copiedProjectToast: (name: string) => string;
    duplicatedTaskToast: string;
    duplicatedSelectedToast: (count: number) => string;
    duplicatedMilestoneToast: (name: string) => string;
    duplicatedProjectToast: (name: string) => string;
    copyFailedToast: string;
    bulkCopyButton: string;
    bulkDuplicateButton: string;
  };
}

export function isSupportedLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}
