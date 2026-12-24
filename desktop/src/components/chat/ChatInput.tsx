import { TriangleAlertIcon } from 'lucide-react'
import { Kbd } from '../shared/ui/kbd'
import { ComposerPopover } from './ComposerPopover'
import { Button } from '../shared/ui/button'
import { Tooltip as HintTooltip } from '../shared/Tooltip'
import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useTranslation } from '../../i18n'
import {
  sessionRuntimeSelection,
  useChatStore,
  useSessionField,
  useSessionRuntimeSelection,
  type PerSessionState,
} from '../../stores/chatStore'
import { useTabStore } from '../../stores/tabStore'
import { useUIStore } from '../../stores/uiStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useTeamStore } from '../../stores/teamStore'
import { useSettingsStore } from '../../stores/settingsStore'
import {
  formatWorkspaceReferencePrompt,
  useWorkspaceChatContextStore,
  type WorkspaceChatReference,
} from '../../stores/workspaceChatContextStore'
import { sessionsApi, type SessionGitInfo } from '../../api/sessions'
import { PermissionModeSelector } from '../controls/PermissionModeSelector'
import { ModelSelector } from '../controls/ModelSelector'
import type { AttachmentRef, UIAttachment } from '../../types/chat'
import { refreshBrowserMarksBeforeSend } from '../../lib/browserMarks'
import { DESIGN_START_ATTACHMENT_ID, designStartAttachment, designStartMessage, designStartOfCommand, designStartPlaceholder, typedDesignStart, type DesignStart } from '../../lib/designStart'
import { errorMessage } from '../../lib/errorMessage'
import { browserReferenceAttachment } from '../../lib/browserReferenceView'
import { artifactEditAttachment } from '../../lib/artifactEditReference'
import { AttachmentGallery } from './AttachmentGallery'
import { ComposerDropOverlay } from './ComposerDropOverlay'
import { RepositoryLaunchControls, type RepositoryLaunchError } from '../shared/RepositoryLaunchControls'
import { FileSearchMenu, type FileSearchMenuHandle } from './FileSearchMenu'
import { LocalSlashCommandPanel, type LocalSlashCommandName } from './LocalSlashCommandPanel'
import { ContextUsageIndicator } from './ContextUsageIndicator'
import { ProviderGateCard, useProviderMissing } from './ProviderRequiredNotice'
import { ComposerBox, ComposerControls } from './ComposerShell'
import { ProjectLabel } from './ProjectLabel'
import {
  FALLBACK_SLASH_COMMANDS,
  filterSlashCommands,
  findSlashTrigger,
  mergeSlashCommands,
  replaceSlashToken,
  resolveRepositoryLaunchError,
  resolveSlashUiAction,
} from './composerUtils'
import { useMobileViewport } from '../../hooks/useMobileViewport'
import { useTypeToFocus } from '../../hooks/useTypeToFocus'
import { isDesktopRuntime } from '../../lib/desktopRuntime'
import {
  clipboardImageFiles,
  filesToComposerAttachments,
  selectNativeFileAttachments,
  type ComposerAttachment,
} from '../../lib/composerAttachments'
import { useComposerFileDrop } from './useComposerFileDrop'

type GitInfo = SessionGitInfo

type Attachment = ComposerAttachment

type ChatInputProps = {
  sessionId: string
  variant?: 'default' | 'hero'
  compact?: boolean
  primary?: boolean
  autoFocus?: boolean
}

const EMPTY_WORKSPACE_REFERENCES: WorkspaceChatReference[] = []
const EMPTY_SLASH_COMMANDS: PerSessionState['slashCommands'] = []

function workspaceReferenceToAttachment(reference: WorkspaceChatReference, pendingLabel: string): Attachment | (UIAttachment & { id: string }) {
  if (reference.kind === 'browser' && reference.browser) {
    if (reference.browser.pendingPickId) return { id: reference.id, type: 'file', name: pendingLabel }
    return {
      id: reference.id,
      ...browserReferenceAttachment({ browser: reference.browser, note: reference.note }),
      previewUrl: reference.browser.element?.screenshot?.data,
    }
  }
  if (reference.kind === 'artifact-edit') return { id: reference.id, ...artifactEditAttachment(reference) }
  return {
    id: reference.id,
    name: reference.name,
    type: 'file',
    path: reference.kind === 'chat-selection' ? undefined : reference.path,
    isDirectory: reference.isDirectory,
    lineStart: reference.lineStart,
    lineEnd: reference.lineEnd,
    note: reference.note,
    quote: reference.quote,
  }
}

function insertComposerTokenAtRange(value: string, start: number, end: number, token: string) {
  const boundedStart = Math.max(0, Math.min(start, value.length))
  const boundedEnd = Math.max(boundedStart, Math.min(end, value.length))
  const before = value.slice(0, boundedStart)
  const after = value.slice(boundedEnd)
  const leadingSpace = before.length > 0 && !/\s$/.test(before) ? ' ' : ''
  const trailingSpace = after.length > 0 && !/^\s/.test(after) ? ' ' : ''
  const insertion = `${leadingSpace}${token}${trailingSpace}`

  return {
    value: `${before}${insertion}${after}`,
    cursorPos: before.length + insertion.length,
  }
}

export function ChatInput({ sessionId, variant = 'default', compact = false, primary = true, autoFocus = false }: ChatInputProps) {
  const t = useTranslation()
  const isMobileComposer = useMobileViewport() && !isDesktopRuntime()
  const [input, setInput] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const [slashMenuOpen, setSlashMenuOpen] = useState(false)
  const [fileSearchOpen, setFileSearchOpen] = useState(false)
  const [localSlashPanel, setLocalSlashPanel] = useState<LocalSlashCommandName | null>(null)
  const [atFilter, setAtFilter] = useState('')
  const [atCursorPos, setAtCursorPos] = useState(-1)
  const [slashFilter, setSlashFilter] = useState('')
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0)
  const [launchWorkDir, setLaunchWorkDir] = useState('')
  const [launchBranch, setLaunchBranch] = useState<string | null>(null)
  const [launchUseWorktree, setLaunchUseWorktree] = useState(false)
  const [launchReady, setLaunchReady] = useState(true)
  const [launchTransitioning, setLaunchTransitioning] = useState(false)
  const [launchError, setLaunchError] = useState<RepositoryLaunchError | null>(null)
  const [noticeSlot, setNoticeSlot] = useState<HTMLDivElement | null>(null)
  const composingRef = useRef(false)
  const pastingRef = useRef(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  useTypeToFocus(textareaRef, primary && !isMobileComposer)
  const panelRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const fileSearchRef = useRef<FileSearchMenuHandle>(null)
  const slashItemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const previousSessionIdRef = useRef<string | null>(null)
  const inputRef = useRef(input)
  const attachmentsRef = useRef(attachments)
  const setComposerInput = useCallback((value: string) => {
    inputRef.current = value
    setInput(value)
  }, [])
  const setComposerAttachments = useCallback((value: Attachment[] | ((previous: Attachment[]) => Attachment[])) => {
    setAttachments((previous) => {
      const next = typeof value === 'function' ? value(previous) : value
      attachmentsRef.current = next
      return next
    })
  }, [])
  const sendMessage = useChatStore((s) => s.sendMessage)
  const stopGeneration = useChatStore((s) => s.stopGeneration)
  const clearComposerInsertion = useChatStore((s) => s.clearComposerInsertion)
  const setSessionPermissionMode = useChatStore((s) => s.setSessionPermissionMode)
  const chatState = useSessionField(sessionId, 'chatState') ?? 'idle'
  const slashCommands = useSessionField(sessionId, 'slashCommands') ?? EMPTY_SLASH_COMMANDS
  const composerPrefill = useSessionField(sessionId, 'composerPrefill') ?? null
  const composerInsertion = useSessionField(sessionId, 'composerInsertion') ?? null
  const defaultPermissionMode = useSettingsStore((s) => s.permissionMode)
  const permissionMode = useSessionField(sessionId, 'permissionMode') ?? defaultPermissionMode
  const effectivePermissionMode = useChatStore((s) =>
    s.sessions[sessionId]?.mirror?.permission.effective ?? undefined,
  )
  const runtimeSelection = useSessionRuntimeSelection(sessionId)
  const currentModel = useSettingsStore((state) => state.currentModel)
  const runtimeSelectionKey = runtimeSelection
    ? `${runtimeSelection.providerId ?? 'none'}:${runtimeSelection.modelId}`
    : undefined
  const providerMissing = useProviderMissing(runtimeSelection)
  const runtimeModelLabel = runtimeSelection?.modelId || currentModel?.name || currentModel?.id
  const activeSession = useSessionStore((state) => state.sessions.find((session) => session.id === sessionId) ?? null)
  const loadedMessageCount = useChatStore((s) => s.sessions[sessionId]?.messages?.length ?? 0)
  const messageCount = Math.max(loadedMessageCount, activeSession?.messageCount ?? 0)
  const memberInfo = useTeamStore((s) => s.getMemberBySessionId(sessionId))
  const [gitInfo, setGitInfo] = useState<GitInfo | null>(null)
  const workspaceReferences = useWorkspaceChatContextStore(
    (s) => s.referencesBySession[sessionId] ?? EMPTY_WORKSPACE_REFERENCES,
  )
  const addWorkspaceReference = useWorkspaceChatContextStore((s) => s.addReference)
  const removeWorkspaceReference = useWorkspaceChatContextStore((s) => s.removeReference)
  const clearWorkspaceReferences = useWorkspaceChatContextStore((s) => s.clearReferences)
  const sessionDesignStart = useWorkspaceChatContextStore((s) => s.startsBySession[sessionId])
  const clearDesignStart = useWorkspaceChatContextStore((s) => s.clearStart)
  const setDesignStart = useWorkspaceChatContextStore((s) => s.setStart)
  const saveComposerDraft = useCallback((draftSessionId: string) => {
    const draft = {
      input: inputRef.current,
      attachments: attachmentsRef.current,
    }
    const chatStore = useChatStore.getState()
    if (draft.input.length === 0 && draft.attachments.length === 0) {
      chatStore.clearComposerDraft(draftSessionId)
      return
    }
    chatStore.setComposerDraft(draftSessionId, draft)
  }, [])

  const isMemberSession = !!memberInfo
  const designStart = isMemberSession ? undefined : sessionDesignStart
  const isActive = chatState !== 'idle'
  const workspaceWorkDir = useSessionField(sessionId, 'mirror')?.workspace.workDir
  const isWorkspaceMissing = activeSession?.workDirExists === false
  const hasWorkspaceReferences = !isMemberSession && workspaceReferences.length > 0
  const fullComposer = primary && !isMemberSession
  const isHeroComposer = variant === 'hero' && fullComposer && !compact
  const resolvedWorkDir = workspaceWorkDir || activeSession?.workDir || gitInfo?.workDir || undefined
  const showLaunchControls = fullComposer && messageCount === 0
  const useCompactControls = compact || isMobileComposer
  const activeLaunchWorkDir = showLaunchControls ? (launchWorkDir || resolvedWorkDir || '') : (resolvedWorkDir || '')
  const pendingSlashUiAction = !isMemberSession && !designStart && input.trim().startsWith('/')
    ? resolveSlashUiAction(input.trim().slice(1))
    : null
  const canSubmit = !isWorkspaceMissing &&
    !launchTransitioning &&
    (!showLaunchControls || launchReady || !!pendingSlashUiAction) &&
    (input.trim().length > 0 || (!isMemberSession && (attachments.length > 0 || hasWorkspaceReferences || !!designStart)))
  const pickingLabel = t('browser.picking')
  const composerAttachments = useMemo(
    () => [
      ...(designStart ? [designStartAttachment(designStart, t)] : []),
      ...attachments,
      ...workspaceReferences.map((reference) => workspaceReferenceToAttachment(reference, pickingLabel)),
    ],
    [designStart, t, attachments, workspaceReferences, pickingLabel],
  )
  const slashCommandCount = slashCommands.length

  useEffect(() => {
    inputRef.current = input
  }, [input])

  useEffect(() => {
    attachmentsRef.current = attachments
  }, [attachments])

  useEffect(() => {
    const previousSessionId = previousSessionIdRef.current

    if (previousSessionId === sessionId) return

    if (previousSessionId) {
      saveComposerDraft(previousSessionId)
    }

    const nextDraft = useChatStore.getState().sessions[sessionId]?.composerDraft
    setComposerInput(nextDraft?.input ?? '')
    setComposerAttachments(nextDraft?.attachments ?? [])
    setPlusMenuOpen(false)
    setSlashMenuOpen(false)
    setFileSearchOpen(false)
    setLocalSlashPanel(null)
    setSlashFilter('')
    setAtFilter('')
    setAtCursorPos(-1)
    setLaunchError(null)
    previousSessionIdRef.current = sessionId
  }, [sessionId, saveComposerDraft, setComposerAttachments, setComposerInput])

  useEffect(() => {
    return () => {
      const currentSessionId = previousSessionIdRef.current
      if (currentSessionId) saveComposerDraft(currentSessionId)
    }
  }, [saveComposerDraft])

  useEffect(() => {
    if (primary || autoFocus) textareaRef.current?.focus()
  }, [isActive, primary, autoFocus])

  useEffect(() => {
    if (!composerPrefill) return

    setComposerInput(composerPrefill.text)
    setComposerAttachments(
      (composerPrefill.attachments ?? [])
        .filter((attachment): attachment is UIAttachment & { type: 'file' | 'image' } => attachment.type === 'image' || (attachment.type === 'file' && !!attachment.data))
        .map((attachment, index) => ({
          id: `rewind-prefill-${composerPrefill.nonce}-${index}`,
          name: attachment.name,
          type: attachment.type,
          mimeType: attachment.mimeType,
          previewUrl: attachment.type === 'image' ? attachment.data : undefined,
          data: attachment.data,
        })),
    )
    setPlusMenuOpen(false)
    setSlashMenuOpen(false)
    setFileSearchOpen(false)
    setSlashFilter('')
    setAtFilter('')
    setAtCursorPos(-1)

    requestAnimationFrame(() => {
      const el = textareaRef.current
      el?.focus()
      const cursor = composerPrefill.text.length
      el?.setSelectionRange(cursor, cursor)
    })
  }, [composerPrefill, setComposerAttachments, setComposerInput])

  useEffect(() => {
    if (!composerInsertion || isMemberSession) return

    const el = textareaRef.current
    const currentInput = inputRef.current
    const start = el?.selectionStart ?? currentInput.length
    const end = el?.selectionEnd ?? start
    const next = insertComposerTokenAtRange(currentInput, start, end, composerInsertion.text)

    if (composerInsertion.reference) {
      addWorkspaceReference(sessionId, composerInsertion.reference)
    }
    setComposerInput(next.value)
    setFileSearchOpen(false)
    setSlashMenuOpen(false)
    setAtFilter('')
    setAtCursorPos(-1)
    clearComposerInsertion(sessionId, composerInsertion.nonce)

    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(next.cursorPos, next.cursorPos)
    })
  }, [
    sessionId,
    addWorkspaceReference,
    clearComposerInsertion,
    composerInsertion,
    isMemberSession,
    setComposerInput,
  ])

  const refreshGitInfo = useCallback(() => {
    if (isMemberSession) {
      setGitInfo(null)
      return
    }
    sessionsApi.getGitInfo(sessionId).then(setGitInfo).catch(() => setGitInfo(null))
  }, [sessionId, isMemberSession])

  useEffect(() => {
    refreshGitInfo()
  }, [refreshGitInfo])

  useEffect(() => {
    if (!fullComposer || messageCount === 0) return
    const timeout = setTimeout(refreshGitInfo, chatState === 'idle' ? 0 : 500)
    return () => clearTimeout(timeout)
  }, [sessionId, chatState, fullComposer, messageCount, refreshGitInfo, slashCommandCount])

  useEffect(() => {
    if (!isMemberSession) return
    setComposerAttachments([])
    setPlusMenuOpen(false)
    setSlashMenuOpen(false)
    setFileSearchOpen(false)
  }, [isMemberSession, sessionId])

  useEffect(() => {
    if (!showLaunchControls) return
    const nextWorkDir = workspaceWorkDir || activeSession?.workDir || gitInfo?.workDir || ''
    setLaunchWorkDir((current) => {
      if (current === nextWorkDir) return current
      setLaunchBranch(null)
      setLaunchUseWorktree(false)
      setLaunchReady(!nextWorkDir)
      return nextWorkDir
    })
  }, [workspaceWorkDir, activeSession?.workDir, sessionId, gitInfo?.workDir, showLaunchControls])








  const allSlashCommands = useMemo(
    () => mergeSlashCommands(slashCommands, FALLBACK_SLASH_COMMANDS),
    [slashCommands],
  )

  const filteredCommands = useMemo(() => {
    return filterSlashCommands(allSlashCommands, slashFilter)
  }, [allSlashCommands, slashFilter])

  const exactSlashCommand = useMemo(() => {
    const normalized = slashFilter.trim().toLowerCase()
    if (!normalized) return null
    return filteredCommands.find((command) => command.name.toLowerCase() === normalized) ?? null
  }, [filteredCommands, slashFilter])

  useEffect(() => {
    setSlashSelectedIndex(0)
  }, [slashFilter])

  useEffect(() => {
    const activeItem = slashMenuOpen ? slashItemRefs.current[slashSelectedIndex] : null
    if (activeItem && typeof activeItem.scrollIntoView === 'function') {
      activeItem.scrollIntoView({ block: 'nearest' })
    }
  }, [slashMenuOpen, slashSelectedIndex])

  const detectSlashTrigger = useCallback((value: string, cursorPos: number) => {
    const token = findSlashTrigger(value, cursorPos)
    if (!token) {
      setSlashMenuOpen(false)
      return
    }

    setFileSearchOpen(false)
    setSlashFilter(token.filter)
    setSlashMenuOpen(true)
  }, [])

  const detectAtTrigger = useCallback((value: string, cursorPos: number) => {
    const textBeforeCursor = value.slice(0, cursorPos)
    let pos = -1

    for (let i = textBeforeCursor.length - 1; i >= 0; i--) {
      const ch = textBeforeCursor[i]!
      if (ch === '@') {
        if (i === 0 || /\s/.test(textBeforeCursor[i - 1]!)) {
          pos = i
          break
        }
        break
      }
      if (/\s/.test(ch)) {
        break
      }
    }

    if (pos < 0) {
      setFileSearchOpen(false)
      setAtFilter('')
      setAtCursorPos(-1)
      return
    }

    const filter = textBeforeCursor.slice(pos + 1)
    setAtFilter(filter)
    setAtCursorPos(pos)
    setSlashMenuOpen(false)
    setFileSearchOpen(true)
  }, [])

  const applyDesignStart = useCallback((start: DesignStart, rest: string) => {
    setDesignStart(sessionId, start)
    setComposerInput(rest)
    setSlashMenuOpen(false)
    setSlashFilter('')
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(rest.length, rest.length)
    })
  }, [sessionId, setDesignStart, setComposerInput])

  const handleInputChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.target.value
    if (isMemberSession) {
      setComposerInput(value)
      return
    }
    const typed = typedDesignStart(value, { complete: pastingRef.current })
    pastingRef.current = false
    if (typed) {
      applyDesignStart(typed.start, typed.rest)
      return
    }
    const cursorPos = event.target.selectionStart ?? value.length
    setComposerInput(value)
    detectSlashTrigger(value, cursorPos)
    detectAtTrigger(value, cursorPos)
  }

  const selectSlashCommand = useCallback((command: string) => {
    const el = textareaRef.current
    if (!el) return
    const cursorPos = el.selectionStart ?? input.length
    const start = isMemberSession ? null : designStartOfCommand(command)
    if (start) {
      const trigger = findSlashTrigger(input, cursorPos)
      const rest = trigger
        ? [input.slice(0, trigger.slashPos).trimEnd(), input.slice(cursorPos).trimStart()].filter(Boolean).join(' ')
        : input
      applyDesignStart(start, rest)
      return
    }
    const replacement = replaceSlashToken(input, cursorPos, command)
    setComposerInput(replacement.value)
    setSlashMenuOpen(false)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(replacement.cursorPos, replacement.cursorPos)
    })
  }, [input, isMemberSession, applyDesignStart, setComposerInput])

  const replaceEmptySession = useCallback(async (
    workDir: string,
    repository?: { branch?: string | null; worktree?: boolean },
  ) => {
    const oldId = sessionId
    const { createSession, deleteSession } = useSessionStore.getState()
    const { replaceTabSession } = useTabStore.getState()
    const { disconnectSession, connectToSession, sessions } = useChatStore.getState()
    const permissionMode = sessions[oldId]?.permissionMode
    const runtime = sessionRuntimeSelection(sessions[oldId])
    const newId = await createSession(workDir || undefined, {
      ...(repository ? { repository } : {}),
      ...(permissionMode ? { permissionMode } : {}),
      ...(runtime ? { runtime } : {}),
    })
    const start = useWorkspaceChatContextStore.getState().startsBySession[oldId]
    if (start) useWorkspaceChatContextStore.getState().setStart(newId, start)
    disconnectSession(oldId)
    replaceTabSession(oldId, newId)
    connectToSession(newId)
    deleteSession(oldId).catch(() => {})
    return newId
  }, [sessionId])

  const handleLaunchWorkDirChange = useCallback(async (newWorkDir: string) => {
    setLaunchWorkDir(newWorkDir)
    setLaunchBranch(null)
    setLaunchUseWorktree(false)
    setLaunchReady(!newWorkDir)
    setLaunchError(null)

    setLaunchTransitioning(true)
    try {
      await replaceEmptySession(newWorkDir)
    } catch (error) {
      useUIStore.getState().addToast({
        type: 'error',
        message: error instanceof Error ? error.message : t('empty.failedToCreate'),
      })
    } finally {
      setLaunchTransitioning(false)
    }
  }, [replaceEmptySession, t])

  const handleSubmit = async () => {
    const typed = isMemberSession ? null : typedDesignStart(input, { complete: true })
    if (typed) {
      applyDesignStart(typed.start, typed.rest)
      return
    }
    const text = input.trim()
    if ((!text && ((!attachments.length && !hasWorkspaceReferences && !designStart) || isMemberSession)) || isWorkspaceMissing) return

    if (pendingSlashUiAction?.type === 'panel') {
      setLocalSlashPanel(pendingSlashUiAction.command as LocalSlashCommandName)
      setComposerInput('')
      setSlashMenuOpen(false)
      setFileSearchOpen(false)
      setPlusMenuOpen(false)
      return
    }

    if (pendingSlashUiAction?.type === 'settings') {
      useUIStore.getState().openSettings(pendingSlashUiAction.tab)
      setComposerInput('')
      setSlashMenuOpen(false)
      setFileSearchOpen(false)
      setPlusMenuOpen(false)
      return
    }

    if (showLaunchControls && (!launchReady || launchTransitioning)) return

    if (providerMissing) {
      useUIStore.getState().addToast({ type: 'warning', message: t('chat.providerRequired.blocked') })
      return
    }

    const blockedByPendingPick = (items: WorkspaceChatReference[]) => {
      const pending = items.some((reference) => reference.browser?.pendingPickId)
      if (pending) useUIStore.getState().addToast({ type: 'warning', message: t('chat.browserPickPending') })
      return pending
    }

    if (hasWorkspaceReferences && blockedByPendingPick(workspaceReferences)) return

    if (hasWorkspaceReferences && workspaceReferences.some((reference) => reference.browser?.element)) {
      await refreshBrowserMarksBeforeSend(sessionId)
    }
    const references = useWorkspaceChatContextStore.getState().referencesBySession[sessionId] ?? EMPTY_WORKSPACE_REFERENCES
    if (blockedByPendingPick(references)) return

    const workspaceReferencePrompt = !isMemberSession
      ? formatWorkspaceReferencePrompt(references)
      : ''
    const displayContent = text || (
      references.length > 0 && !designStart
        ? t('chat.contextReferencesOnly', { count: references.length })
        : ''
    )
    const uploadAttachmentPayload: AttachmentRef[] = attachments.map((attachment) => ({
      type: attachment.type,
      name: attachment.name,
      path: attachment.path,
      data: attachment.data,
      mimeType: attachment.mimeType,
      lineStart: attachment.lineStart,
      lineEnd: attachment.lineEnd,
      note: attachment.note,
      quote: attachment.quote,
    }))
    const browserScreenshotPayload: AttachmentRef[] = references.flatMap((reference) => {
      const screenshot = reference.browser?.element?.screenshot
      return reference.kind === 'browser' && screenshot
        ? [{ type: 'image' as const, name: `${reference.id.slice(0, 40)}.${screenshot.mimeType.split('/')[1] ?? 'png'}`, data: screenshot.data, mimeType: screenshot.mimeType }]
        : []
    })
    const workspaceAttachmentPayload: AttachmentRef[] = references
      .filter((reference) => reference.kind !== 'chat-selection' && reference.kind !== 'browser' && reference.kind !== 'artifact-edit')
      .map((reference) => ({
        type: 'file' as const,
        name: reference.name,
        path: reference.absolutePath ?? reference.path,
        isDirectory: reference.isDirectory,
        lineStart: reference.lineStart,
        lineEnd: reference.lineEnd,
        note: reference.note,
        quote: reference.quote,
      }))
    const visibleAttachmentPayload: Array<AttachmentRef | UIAttachment> = [
      ...uploadAttachmentPayload,
      ...references.map((reference): AttachmentRef | UIAttachment => {
        if (reference.kind === 'browser' && reference.browser) {
          return browserReferenceAttachment({ browser: reference.browser, note: reference.note })
        }
        if (reference.kind === 'artifact-edit') return artifactEditAttachment(reference)
        return {
          type: 'file' as const,
          name: reference.name,
          path: reference.kind === 'chat-selection' ? undefined : reference.path,
          isDirectory: reference.isDirectory,
          lineStart: reference.lineStart,
          lineEnd: reference.lineEnd,
          note: reference.note,
          quote: reference.quote,
        }
      }),
    ]

    let targetSessionId = sessionId
    if (showLaunchControls && activeLaunchWorkDir && launchBranch) {
      const shouldReplaceForRepositoryLaunch =
        launchUseWorktree ||
        (gitInfo?.branch ? launchBranch !== gitInfo.branch : true)
      if (shouldReplaceForRepositoryLaunch) {
        setLaunchTransitioning(true)
        try {
          const newSessionId = await replaceEmptySession(activeLaunchWorkDir, {
            branch: launchBranch,
            worktree: launchUseWorktree,
          })
          if (!newSessionId) return
          targetSessionId = newSessionId
        } catch (error) {
          const repositoryError = resolveRepositoryLaunchError(error, t)
          if (repositoryError) {
            setLaunchError(repositoryError)
          } else {
            useUIStore.getState().addToast({
              type: 'error',
              message: error instanceof Error ? error.message : t('empty.failedToCreate'),
            })
          }
          return
        } finally {
          setLaunchTransitioning(false)
        }
      }
    }

    let startMessage: Awaited<ReturnType<typeof designStartMessage>> | null = null
    if (designStart) {
      setLaunchTransitioning(true)
      try {
        startMessage = await designStartMessage(targetSessionId, designStart, text)
      } catch (error) {
        useUIStore.getState().addToast({ type: 'error', message: errorMessage(error) })
        return
      } finally {
        setLaunchTransitioning(false)
      }
    }
    const contentForModel = (startMessage
      ? [startMessage.content, workspaceReferencePrompt]
      : [workspaceReferencePrompt, text]
    ).filter(Boolean).join('\n\n')

    sendMessage(targetSessionId, contentForModel, [...uploadAttachmentPayload, ...workspaceAttachmentPayload, ...browserScreenshotPayload], {
      displayContent,
      displayAttachments: startMessage ? [startMessage.chip, ...visibleAttachmentPayload] : visibleAttachmentPayload,
      ...(startMessage && { title: startMessage.title }),
    })
    setComposerInput('')
    setComposerAttachments([])
    useChatStore.getState().clearComposerDraft(sessionId)
    if (targetSessionId !== sessionId) useChatStore.getState().clearComposerDraft(targetSessionId)
    if (!isMemberSession) {
      clearWorkspaceReferences(sessionId)
      clearDesignStart(sessionId)
      if (targetSessionId !== sessionId) {
        clearWorkspaceReferences(targetSessionId)
        clearDesignStart(targetSessionId)
      }
    }
    setPlusMenuOpen(false)
    setSlashMenuOpen(false)
    setFileSearchOpen(false)
    setLocalSlashPanel(null)
    setLaunchError(null)
  }

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (composingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) return

    if (fileSearchOpen) {
      const key = event.key
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'ArrowRight' || key === 'Enter' || key === 'Tab' || key === 'Escape') {
        event.preventDefault()
        if (key === 'Escape') {
          setFileSearchOpen(false)
          setAtFilter('')
          setAtCursorPos(-1)
          return
        }
        fileSearchRef.current?.handleKeyDown(event.nativeEvent)
        return
      }
      return
    }

    if (localSlashPanel) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setLocalSlashPanel(null)
        return
      }
    }

    if (slashMenuOpen && filteredCommands.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setSlashSelectedIndex((prev) => (prev + 1) % filteredCommands.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setSlashSelectedIndex((prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length)
        return
      }
      if (event.key === 'Enter') {
        const typed = isMemberSession ? null : typedDesignStart(input, { complete: true })
        if (typed) {
          event.preventDefault()
          applyDesignStart(typed.start, typed.rest)
          return
        }
        if (exactSlashCommand && slashFilter.trim().toLowerCase() === exactSlashCommand.name.toLowerCase()) {
          event.preventDefault()
          handleSubmit()
          return
        }
        event.preventDefault()
        const selected = filteredCommands[slashSelectedIndex]
        if (selected) selectSlashCommand(selected.name)
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        const selected = filteredCommands[slashSelectedIndex]
        if (selected) selectSlashCommand(selected.name)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setSlashMenuOpen(false)
        return
      }
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      handleSubmit()
    }
  }

  const handlePaste = (event: React.ClipboardEvent) => {
    pastingRef.current = !!event.clipboardData?.getData?.('text')
    if (!fullComposer) return
    const items = event.clipboardData?.items
    if (!items) return
    const files = clipboardImageFiles(items)
    if (files.length === 0) return
    event.preventDefault()
    pastingRef.current = false
    appendFiles(files)
  }

  const appendFiles = useCallback((files: FileList | File[]) => {
    void filesToComposerAttachments(files)
      .then((nextAttachments) => {
        if (nextAttachments.length === 0) return
        setComposerAttachments((prev) => [...prev, ...nextAttachments])
      })
      .catch((error) => {
        console.warn('[attachments] Failed to read selected files', error)
      })
  }, [setComposerAttachments])

  const appendAttachments = useCallback((nextAttachments: Attachment[]) => {
    if (nextAttachments.length === 0) return
    setComposerAttachments((prev) => [...prev, ...nextAttachments])
  }, [setComposerAttachments])

  const { isDragActive, dragHandlers } = useComposerFileDrop({
    disabled: !fullComposer || isWorkspaceMissing,
    onAttachments: appendAttachments,
    onError: (error) => {
      console.warn('[attachments] Failed to read dropped files', error)
    },
  })

  const openAttachmentPicker = useCallback(() => {
    if (!isDesktopRuntime()) {
      fileInputRef.current?.click()
      setPlusMenuOpen(false)
      return
    }

    void selectNativeFileAttachments()
      .then((nativeAttachments) => {
        if (nativeAttachments) {
          if (nativeAttachments.length > 0) {
            setComposerAttachments((prev) => [...prev, ...nativeAttachments])
          }
          return
        }
        fileInputRef.current?.click()
      })
      .finally(() => setPlusMenuOpen(false))
  }, [setComposerAttachments])

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (isMemberSession) return
    const files = event.target.files
    if (!files) return

    appendFiles(files)
    event.target.value = ''
  }

  const removeAttachment = (id: string) => {
    if (id === DESIGN_START_ATTACHMENT_ID) {
      clearDesignStart(sessionId)
      return
    }
    setComposerAttachments((prev) => prev.filter((attachment) => attachment.id !== id))
    removeWorkspaceReference(sessionId, id)
  }

  const insertSlashCommand = () => {
    if (isMemberSession) return
    const el = textareaRef.current
    const cursorPos = el?.selectionStart ?? input.length
    const replacement = replaceSlashToken(input, cursorPos, '', { trailingSpace: false })
    setComposerInput(replacement.value)
    setPlusMenuOpen(false)
    setSlashFilter('')
    setSlashMenuOpen(true)
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(replacement.cursorPos, replacement.cursorPos)
    })
  }

  const composerPlaceholder =
    designStart
      ? t(designStartPlaceholder(designStart))
      : isHeroComposer
      ? t('empty.placeholder')
      : isWorkspaceMissing
        ? t('chat.placeholderMissing')
        : isMemberSession
          ? t('teams.memberPlaceholder')
          : t('chat.placeholder')

  const addFilesLabel = isHeroComposer ? t('empty.addFiles') : t('chat.addFiles')
  const slashCommandsLabel = isHeroComposer ? t('empty.slashCommands') : t('chat.slashCommands')


  const isStopAction = !isMemberSession && isActive
  const actionLabel = isStopAction ? t('common.stop') : isMemberSession ? t('common.send') : t('common.run')

  const overlays = (
    <>
      {isDragActive && (
        <ComposerDropOverlay
          testId="chat-input-drop-overlay"
          title={t('chat.dropFilesTitle')}
          description={t('chat.dropFilesHint')}
        />
      )}

      {!isMemberSession && fileSearchOpen && (
        <ComposerPopover anchorRef={panelRef} inputRef={textareaRef} label={t('fileSearch.title')} onClose={() => setFileSearchOpen(false)} preserveInputFocus><FileSearchMenu
          ref={fileSearchRef}
          cwd={activeLaunchWorkDir || resolvedWorkDir || ''}
          filter={atFilter}
          compact={isMobileComposer}
          onNavigate={(relativePath) => {
            if (atCursorPos < 0) return
            const replacement = `@${relativePath}`
            const tokenEnd = atCursorPos + 1 + atFilter.length
            const newValue = `${input.slice(0, atCursorPos)}${replacement}${input.slice(tokenEnd)}`
            const newCursorPos = atCursorPos + replacement.length
            setComposerInput(newValue)
            setAtFilter(relativePath)
            requestAnimationFrame(() => {
              textareaRef.current?.focus()
              textareaRef.current?.setSelectionRange(newCursorPos, newCursorPos)
            })
          }}
          onSelect={(path, name, isDirectory) => {
            if (atCursorPos >= 0) {
              const referenceName = name.split('/').filter(Boolean).pop() ?? name
              const tokenEnd = atCursorPos + 1 + atFilter.length
              const beforeToken = input.slice(0, atCursorPos)
              const afterToken = beforeToken ? input.slice(tokenEnd) : input.slice(tokenEnd).replace(/^\s+/, '')
              const spacer = beforeToken && afterToken && !/\s$/.test(beforeToken) && !/^\s/.test(afterToken) ? ' ' : ''
              const newValue = `${beforeToken}${spacer}${afterToken}`
              const newCursorPos = atCursorPos + spacer.length
              addWorkspaceReference(sessionId, {
                kind: 'file',
                path,
                absolutePath: path,
                name: isDirectory ? `${referenceName}/` : referenceName,
                isDirectory,
              })
              setComposerInput(newValue)
              setFileSearchOpen(false)
              setAtFilter('')
              setAtCursorPos(-1)
              void textareaRef.current?.focus()
              requestAnimationFrame(() => {
                textareaRef.current?.setSelectionRange(newCursorPos, newCursorPos)
              })
            }
          }}
        /></ComposerPopover>
      )}

      {!isMemberSession && localSlashPanel && (
        <ComposerPopover anchorRef={panelRef} inputRef={textareaRef} label={t('chat.slashCommands')} onClose={() => setLocalSlashPanel(null)}><LocalSlashCommandPanel
          command={localSlashPanel}
          sessionId={sessionId}
          cwd={activeLaunchWorkDir || resolvedWorkDir}
          commands={allSlashCommands}
          onClose={() => setLocalSlashPanel(null)}
        /></ComposerPopover>
      )}

      {!isMemberSession && slashMenuOpen && filteredCommands.length > 0 && (
        <ComposerPopover anchorRef={panelRef} inputRef={textareaRef} label={t('chat.slashCommands')} onClose={() => setSlashMenuOpen(false)} preserveInputFocus><div
          className="overflow-hidden bg-popover"
        >
          <div className="max-h-[300px] overflow-y-auto p-1">
            {filteredCommands.map((command, index) => (
              <Button
                type="button"
                variant="ghost"
                size="row"
                key={command.name}
                ref={(el) => { slashItemRefs.current[index] = el }}
                onClick={() => selectSlashCommand(command.name)}
                onMouseEnter={() => setSlashSelectedIndex(index)}
                data-highlighted={index === slashSelectedIndex ? '' : undefined}
              >
                <span className="flex min-w-0 max-w-[52%] shrink-0 items-baseline gap-1.5">
                  <span className="shrink-0 text-sm font-medium text-foreground">
                    /{command.name}
                  </span>
                  {command.argumentHint ? (
                    <span className="min-w-0 truncate font-mono text-2xs text-subtle-foreground">
                      {command.argumentHint}
                    </span>
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-subtle-foreground">
                  {command.description}
                </span>
              </Button>
            ))}
          </div>
          {!isMobileComposer ? (
            <div className="flex items-center gap-1.5 border-t border-border px-4 py-2 text-xs text-subtle-foreground">
              <Kbd>Up/Down</Kbd>
              <span>{t('chat.navigate')}</span>
              <Kbd className="ml-2">Enter</Kbd>
              <span>{t('chat.select')}</span>
              <Kbd className="ml-2">Esc</Kbd>
              <span>{t('chat.dismiss')}</span>
            </div>
          ) : null}
        </div></ComposerPopover>
      )}
    </>
  )

  return (
    <div
      data-testid="chat-input-shell"
      className={
        compact
          ? `bg-background ${isMobileComposer ? 'px-3 pb-safe-2.5 pt-2' : 'px-3 pb-3 pt-2'}`
          : `bg-background ${isMobileComposer ? 'px-3 pb-safe-2.5 pt-2' : isHeroComposer ? 'px-8 pb-5 pt-3' : 'px-6 pb-5 pt-3'}`
      }
    >
      <div
        className={
          compact
            ? 'mx-auto max-w-full'
            : isMobileComposer ? 'mx-0 max-w-none' : 'mx-auto w-full max-w-[760px]'
        }
      >
        {providerMissing ? (
          <ProviderGateCard />
        ) : (
          <>
            {composerAttachments.length > 0 && (
              <div className="mb-2">
                <AttachmentGallery attachments={composerAttachments} variant="composer" onRemove={removeAttachment} />
              </div>
            )}

            {isWorkspaceMissing && (
              <div
                data-testid="workspace-missing-notice"
                role="status"
                className="mb-2 flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/8 px-3 py-1.5 text-2xs text-destructive"
              >
                <TriangleAlertIcon className="shrink-0" aria-hidden="true" size={14} />
                <HintTooltip content={activeSession?.workDir || undefined}><span className="min-w-0 truncate">
                  {activeSession?.workDir
                    ? t('chat.workspaceMissing', { dir: activeSession.workDir })
                    : t('chat.placeholderMissing')}
                </span></HintTooltip>
              </div>
            )}

            <ComposerBox
              panelRef={panelRef}
              testId="chat-input-panel"
              isDragActive={isDragActive}
              dragHandlers={dragHandlers}
              overlays={overlays}
              mobile={isMobileComposer}
              plusMenu={fullComposer ? {
                open: plusMenuOpen,
                onToggle: () => setPlusMenuOpen((value) => !value),
                onClose: () => setPlusMenuOpen(false),
                onAddFiles: openAttachmentPicker,
                onSlashCommands: insertSlashCommand,
                addFilesLabel,
                slashCommandsLabel,
                toggleLabel: t('chat.composerTools'),
              } : undefined}
              textareaRef={textareaRef}
              textareaProps={{
                value: input,
                onChange: handleInputChange,
                onKeyDown: handleKeyDown,
                onCompositionStart: () => { composingRef.current = true },
                onCompositionEnd: () => { composingRef.current = false },
                onPaste: handlePaste,
                placeholder: composerPlaceholder,
                disabled: isWorkspaceMissing,
                'aria-label': t('chat.inputLabel'),
              }}
              action={{
                mode: isStopAction ? 'stop' : 'send',
                disabled: isStopAction ? false : !canSubmit,
                onClick: isStopAction ? () => stopGeneration(sessionId) : () => { void handleSubmit() },
                label: actionLabel,
                title: isStopAction ? t('chat.stopTitle') : actionLabel,
              }}
            />

            {fullComposer && (
              <ComposerControls
                testId="chat-input-controls"
                left={(
                  <>
                    {showLaunchControls ? (
                      <RepositoryLaunchControls
                        workDir={activeLaunchWorkDir}
                        onWorkDirChange={handleLaunchWorkDirChange}
                        branch={launchBranch}
                        onBranchChange={setLaunchBranch}
                        useWorktree={launchUseWorktree}
                        onUseWorktreeChange={setLaunchUseWorktree}
                        onLaunchReadyChange={setLaunchReady}
                        disabled={isActive || launchTransitioning}
                        placement="composer"
                        launchError={launchError}
                        onLaunchErrorDismiss={() => setLaunchError(null)}
                        noticeSlot={noticeSlot}
                      />
                    ) : (
                      <ProjectLabel
                        workDir={resolvedWorkDir}
                        repoName={gitInfo?.repoName || null}
                        branch={gitInfo?.branch || null}
                        sourceWorkDir={gitInfo?.worktree?.sourceWorkDir || null}
                        isWorktree={!!gitInfo?.worktree?.enabled}
                        worktreeSlug={gitInfo?.worktree?.slug || null}
                        worktreePath={gitInfo?.worktree?.path || gitInfo?.worktree?.plannedPath || null}
                      />
                    )}
                    <PermissionModeSelector
                      workDir={resolvedWorkDir}
                      compact={useCompactControls}
                      value={permissionMode}
                      effectiveValue={effectivePermissionMode as typeof permissionMode | undefined}
                      onChange={(mode) => {
                        setSessionPermissionMode(sessionId, mode)
                      }}
                    />
                  </>
                )}
                right={(
                  <>
                    <ModelSelector runtimeKey={sessionId} disabled={isActive} compact={useCompactControls} />
                    <ContextUsageIndicator
                      sessionId={sessionId}
                      chatState={chatState}
                      messageCount={messageCount}
                      runtimeSelectionKey={runtimeSelectionKey}
                      fallbackModelLabel={runtimeModelLabel}
                      mobile={isMobileComposer}
                    />
                  </>
                )}
              />
            )}
            <div ref={setNoticeSlot} className="empty:hidden [&>*]:mt-2" />
          </>
        )}

        <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileSelect} />
      </div>
    </div>
  )
}
