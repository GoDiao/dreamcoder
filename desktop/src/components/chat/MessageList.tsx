import { Tooltip as HintTooltip } from '../shared/Tooltip'
import { useRef, useEffect, useMemo, memo, useState, useCallback, useDeferredValue, useLayoutEffect, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactElement, type ReactNode } from 'react'
import { ArrowDown, BookMarked, Bot, CheckCircle2, ChevronDown, ChevronRight, CircleStop, Copy, FileCode2, FileStack, LoaderCircle, MessageSquarePlus, Quote, Settings, Target, XCircle } from 'lucide-react'
import { ApiError } from '../../api/client'
import { sessionsApi, type SessionTurnCheckpoint } from '../../api/sessions'
import { useChatStore, useSessionField } from '../../stores/chatStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useWorkspaceChatContextStore } from '../../stores/workspaceChatContextStore'
import { openSessionTab } from '../../lib/sessionNavigation'
import { useTeamStore } from '../../stores/teamStore'
import { useUIStore } from '../../stores/uiStore'
import { useTranslation } from '../../i18n'
import type { TranslationKey } from '../../i18n/locales/en'
import { UserMessage } from './UserMessage'
import { OriginMessageCard } from './OriginMessageCard'
import { AssistantMessage } from './AssistantMessage'
import { StreamingReply } from './StreamingReply'
import { ThinkingBlock } from './ThinkingBlock'
import { ToolCallBlock } from './ToolCallBlock'
import { ToolCallGroup } from './ToolCallGroup'
import { ToolResultBlock } from './ToolResultBlock'
import { PermissionDialog } from './PermissionDialog'
import { BrowserGrantRequests } from './BrowserGrantRequests'
import { AskUserQuestion } from './AskUserQuestion'
import { DesignTemplateChoice } from './DesignTemplateChoice'
import { ShowUIBlock, uiPageOfCall } from './ShowUIBlock'
import { StreamingIndicator } from './StreamingIndicator'
import { InlineTaskSummary } from './InlineTaskSummary'
import { CurrentTurnChangeCard } from './CurrentTurnChangeCard'
import type { AgentTaskNotification, UIMessage } from '../../types/chat'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { getSelectionAnchor, isPointInRange, readComposedRange, readSelectedTextInRange, useQuoteSelection } from '../../lib/selectionPopover'
import { ASK_USER_QUESTION_TOOL, CHOOSE_DESIGN_TEMPLATE_TOOL, isInlineQuestionTool } from '../../lib/inlineQuestionTools'
import { isDesktopRuntime } from '../../lib/desktopRuntime'
import { markdownToPlainText } from '../../lib/markdownPlainText'
import { parseBrowserReferencePrompt } from '../../lib/browserReferences'
import { useCopyAndNotify } from '../../hooks/useCopyAndNotify'
import { useMobileViewport, useViewportQuery } from '../../hooks/useMobileViewport'
import { SelectionPopover } from '../shared/SelectionPopover'
import { RowActionMenu, type MenuEntry } from '../shared/ActionMenu'
import { useStartSideChat } from '../../lib/sideChats'
import {
  getHeightsForSession,
  getMetricsForSession,
  type VirtualRenderItemMetric,
} from './virtualHeightCache'

type ToolCall = Extract<UIMessage, { type: 'tool_use' }>
type ToolResult = Extract<UIMessage, { type: 'tool_result' }>
type MemoryEvent = Extract<UIMessage, { type: 'memory_event' }>
type GoalEvent = Extract<UIMessage, { type: 'goal_event' }>
type BackgroundTaskEvent = Extract<UIMessage, { type: 'background_task' }>
type CompactSummaryEvent = Extract<UIMessage, { type: 'compact_summary' }>
type ThinkingMessage = Extract<UIMessage, { type: 'thinking' }>
type ActivityStep = ToolCall | ThinkingMessage

type RenderItem =
  | { kind: 'tool_group'; toolCalls: ToolCall[]; steps: ActivityStep[]; id: string }
  | { kind: 'message'; message: UIMessage }

type RenderModel = {
  renderItems: RenderItem[]
  toolResultMap: Map<string, ToolResult>
  childToolCallsByParent: Map<string, ToolCall[]>
}

type ToolGroupResults = {
  toolCalls: ToolCall[]
  steps: ActivityStep[]
  resultMap: Map<string, ToolResult>
  childToolCallsByParent: Map<string, ToolCall[]>
  agentTaskNotifications: Record<string, AgentTaskNotification>
}

type RewindTurnTarget = {
  messageId: string
  userMessageIndex: number
  content: string
  expectedContent: string
  attachments?: Extract<UIMessage, { type: 'user_text' }>['attachments']
}

type BranchableMessageTarget = {
  uiMessageId: string
  transcriptMessageId: string
}

type TurnChangeCardModel = {
  target: RewindTurnTarget
  checkpoint: SessionTurnCheckpoint
  workDir: string | null
  isLatest: boolean
}

type ChatMessageRole = 'user' | 'assistant'

type ChatSelectionState = {
  text: string
  x: number
  y: number
  width: number
  height: number
}

function getChatSelectionFromContainer(
  root: HTMLElement | null,
  pointer: { clientX: number; clientY: number },
): ChatSelectionState | null {
  const range = readComposedRange(root)
  if (!range) return null
  const text = readSelectedTextInRange(range)
  if (!text) return null
  return {
    ...getSelectionAnchor(range, pointer),
    text,
  }
}

function formatCompactTokenCount(tokens: number): string {
  if (tokens >= 1000) return `${Math.round(tokens / 100) / 10}k`
  return String(tokens)
}

function getCompactSummaryTitle(message: CompactSummaryEvent, t: ReturnType<typeof useTranslation>) {
  if (message.trigger === 'auto') return t('chat.compactSummary.autoTitle')
  if (message.trigger === 'manual') return t('chat.compactSummary.manualTitle')
  if (!message.title || message.title === 'Context compacted' || message.title === 'Conversation compacted') {
    return t('chat.compactSummary.title')
  }
  return message.title
}

function CompactStatusDivider({ message, state }: { message?: CompactSummaryEvent; state: 'compacting' | 'complete' }) {
  const t = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const hasSummary = Boolean(message?.summary?.trim())
  const meta = [
    message?.trigger ? t(`chat.compactSummary.trigger.${message.trigger}` as TranslationKey) : null,
    typeof message?.preTokens === 'number'
      ? t('chat.compactSummary.tokens', { count: formatCompactTokenCount(message.preTokens) })
      : null,
    typeof message?.messagesSummarized === 'number'
      ? t('chat.compactSummary.messages', { count: String(message.messagesSummarized) })
      : null,
  ].filter((item): item is string => Boolean(item))
  const hasDetails = hasSummary || meta.length > 0
  const title = state === 'compacting'
    ? t('chat.compactSummary.compacting')
    : message
      ? getCompactSummaryTitle(message, t)
      : t('chat.compactSummary.title')

  return (
    <section data-testid="compact-status-divider" className="my-4 w-full px-1">
      <div className="flex w-full items-center gap-3">
        <div className="h-px flex-1 bg-border" aria-hidden="true" />
        <button
          type="button"
          aria-expanded={hasDetails ? expanded : undefined}
          onClick={() => hasDetails && setExpanded((value) => !value)}
          disabled={!hasDetails}
          className="group inline-flex min-h-8 max-w-[min(78vw,520px)] items-center gap-2 rounded-md px-2.5 py-1 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:cursor-default disabled:hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
          {state === 'compacting' ? (
            <LoaderCircle size={16} strokeWidth={2.1} className="shrink-0 animate-spin text-subtle-foreground" aria-hidden="true" />
          ) : (
            <FileStack size={16} strokeWidth={2.05} className="shrink-0 text-subtle-foreground" aria-hidden="true" />
          )}
          <span className="min-w-0 truncate font-medium text-foreground">
            {title}
          </span>
        </button>
        <div className="h-px flex-1 bg-border" aria-hidden="true" />
      </div>
      {hasDetails && expanded && (
        <div className="mx-auto mt-1.5 w-full max-w-[620px] rounded-md border border-border/65 bg-popover px-3 py-2">
          {meta.length > 0 && (
            <div className="mb-1.5 flex flex-wrap gap-x-2 gap-y-1 text-2xs font-medium text-subtle-foreground">
              {meta.map((item) => <span key={item}>{item}</span>)}
            </div>
          )}
          {message?.summary && (
            <div className="max-h-[220px] overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">
              {message.summary}
            </div>
          )}
          </div>
      )}
    </section>
  )
}

function GoalEventCard({ message }: { message: GoalEvent }) {
  const t = useTranslation()
  const [expanded, setExpanded] = useState(true)
  const titleKey = `chat.goalEvent.${message.action === 'status' ? 'statusTitle' : message.action}` as TranslationKey
  const title = t(titleKey) === titleKey ? t('chat.goalEvent.message') : t(titleKey)
  const metaDetails = [
    message.status ? t('chat.goalEvent.statusValue', { value: message.status }) : null,
    message.budget ? t('chat.goalEvent.budget', { value: message.budget }) : null,
    message.continuations ? t('chat.goalEvent.continuations', { value: message.continuations }) : null,
  ].filter((detail): detail is string => detail !== null)

  return (
    <div className="mb-2">
      <div
        data-testid="goal-event-card"
        className="overflow-hidden rounded-lg border border-memory-border bg-memory-surface"
      >
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-hover/50"
        >
          {expanded ? (
            <ChevronDown size={15} className="shrink-0 text-subtle-foreground" aria-hidden="true" />
          ) : (
            <ChevronRight size={15} className="shrink-0 text-subtle-foreground" aria-hidden="true" />
          )}
          <Target size={15} className="shrink-0 text-memory" strokeWidth={2.25} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {title}
          </span>
          {message.status ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-subtle-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-memory" aria-hidden="true" />
              {message.status}
            </span>
          ) : null}
        </button>

        {expanded ? (
          <div className="border-t border-border/55 px-3 py-2.5">
            <div className="space-y-1.5">
              {message.objective ? (
                <div className="line-clamp-2 rounded-md px-2 py-1 text-xs leading-5 text-muted-foreground">
                  {t('chat.goalEvent.objective', { value: message.objective })}
                </div>
              ) : message.message ? (
                <div className="whitespace-pre-wrap rounded-md px-2 py-1 text-xs leading-5 text-muted-foreground">
                  {message.action === 'limit_reached'
                    ? t('chat.goalEvent.limitReason', { value: message.message })
                    : message.message}
                </div>
              ) : null}
              {metaDetails.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 px-2 pt-0.5">
                  {metaDetails.map((detail) => (
                    <span
                      key={detail}
                      className="rounded-sm border border-border bg-background px-1.5 py-0.5 text-2xs font-medium text-muted-foreground"
                    >
                      {detail}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function formatBackgroundTaskDuration(durationMs?: number) {
  if (typeof durationMs !== 'number' || durationMs < 0) return null
  const seconds = Math.round(durationMs / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m ${seconds % 60}s`
}

function BackgroundTaskEventCard({ message }: { message: BackgroundTaskEvent }) {
  const t = useTranslation()
  const { task } = message
  const isRunning = task.status === 'running'
  const isFailed = task.status === 'failed'
  const isStopped = task.status === 'stopped'
  const duration = formatBackgroundTaskDuration(task.usage?.durationMs)
  const detail = task.summary || task.lastToolName || task.description || task.outputFile || task.taskId
  const label = getBackgroundTaskLabel(task.taskType, t)

  return (
    <div className="mb-2">
      <div
        data-testid="background-task-event-card"
        data-status={task.status}
        className="flex min-w-0 items-start gap-2 rounded-lg border border-border bg-card px-3 py-2"
      >
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
          {isRunning ? (
            <LoaderCircle size={15} strokeWidth={2.25} className="animate-spin text-primary" aria-hidden="true" />
          ) : isFailed ? (
            <XCircle size={15} strokeWidth={2.25} className="text-destructive" aria-hidden="true" />
          ) : isStopped ? (
            <CircleStop size={15} strokeWidth={2.25} className="text-subtle-foreground" aria-hidden="true" />
          ) : (
            <CheckCircle2 size={15} strokeWidth={2.25} className="text-success" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <Bot size={14} strokeWidth={2.25} className="shrink-0 text-subtle-foreground" aria-hidden="true" />
            <span className="shrink-0 text-xs font-medium text-foreground">
              {label}
            </span>
            <span className="shrink-0 text-2xs text-subtle-foreground">
              {t(`chat.backgroundAgents.status.${task.status}`)}
            </span>
            {task.usage?.totalTokens ? (
              <span className="hidden shrink-0 text-2xs text-subtle-foreground sm:inline">
                {t('chat.backgroundAgents.tokens', { count: task.usage.totalTokens.toLocaleString() })}
              </span>
            ) : null}
            {duration ? (
              <span className="hidden shrink-0 text-2xs text-subtle-foreground sm:inline">
                {duration}
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 truncate text-xs leading-5 text-muted-foreground">
            {detail}
          </div>
        </div>
      </div>
    </div>
  )
}

function isAgentBackgroundTaskMessage(message: UIMessage): boolean {
  if (message.type !== 'background_task') return false
  if (message.task.taskType === 'local_agent' || message.task.taskType === 'remote_agent') {
    return true
  }
  return /^Agent (?:(?:"[^"]+" )?(completed|was stopped)|(?:"[^"]+" )?failed(?::|$))/.test(
    message.task.summary ?? '',
  )
}

function getBackgroundTaskLabel(
  taskType: string | undefined,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  if (taskType === 'local_bash') return t('chat.backgroundTasks.command')
  return t('chat.backgroundTasks.task')
}

function SelectableChatMessage({
  sessionId,
  messageId,
  replyMessageId,
  role,
  content,
  copyContent,
  canStartSideChat,
  contextMenuDisabled,
  children,
}: {
  sessionId: string
  messageId: string
  replyMessageId?: string
  role: ChatMessageRole
  content: string
  copyContent?: string
  canStartSideChat: boolean
  contextMenuDisabled: boolean
  children: ReactNode
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const keyboardOpenRef = useRef(false)
  const preContextMenuSelectionRef = useRef<string | null | undefined>(undefined)
  const [selectedText, setSelectedText] = useState<string | null>(null)
  const addReference = useWorkspaceChatContextStore((state) => state.addReference)
  const copyAndNotify = useCopyAndNotify()
  const sideChat = useStartSideChat(sessionId)
  const quote = useQuoteSelection((event) => getChatSelectionFromContainer(rootRef.current, event), `${messageId}:${content}`)
  const t = useTranslation()
  const sourceName = role === 'assistant'
    ? t('chat.assistantMessageReference')
    : t('chat.userMessageReference')
  const messageSource = useMemo(
    () => (role === 'user' ? (parseBrowserReferencePrompt(content)?.rest ?? content) : (copyContent ?? content)),
    [role, content, copyContent],
  )

  const buildChatReference = (text: string, targetMessageId = messageId) => ({
    kind: 'chat-selection' as const,
    path: `chat://${role}/${targetMessageId}`,
    name: sourceName,
    quote: text,
    sourceRole: role,
    messageId: targetMessageId,
  })

  const addTextSelectionToChat = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed) return
    addReference(sessionId, buildChatReference(trimmed))
    quote.dismiss()
  }

  const addCurrentSelectionToChat = () => {
    if (!quote.selection) return
    addTextSelectionToChat(quote.selection.text)
  }

  const addWholeMessageToChat = () => {
    addReference(sessionId, buildChatReference(messageSource.trim(), replyMessageId ?? messageId))
  }

  const startSideChatFromSelection = async () => {
    if (!quote.selection) return
    await sideChat.start(buildChatReference(quote.selection.text))
    quote.dismiss()
  }

  const captureSelectionAtPoint = (point: { clientX: number; clientY: number }, includeAnySelection = false) => {
    const range = readComposedRange(rootRef.current)
    if (!range) return null
    if (!includeAnySelection && !isPointInRange(range, point)) return null
    return readSelectedTextInRange(range) || null
  }

  const handleMouseDown = (event: ReactMouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
    if (event.button === 2 || (event.button === 0 && event.ctrlKey)) {
      preContextMenuSelectionRef.current = captureSelectionAtPoint(event)
      return
    }
    preContextMenuSelectionRef.current = undefined
    quote.onMouseDown(event)
  }

  const handleKeyDownCapture = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
    if (event.defaultPrevented) return
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    preContextMenuSelectionRef.current = undefined
    keyboardOpenRef.current = true
  }

  const handleContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
    const fromKeyboard = keyboardOpenRef.current
    keyboardOpenRef.current = false
    const snapshot = preContextMenuSelectionRef.current
    preContextMenuSelectionRef.current = undefined
    const text = snapshot !== undefined
      ? snapshot
      : captureSelectionAtPoint(event, fromKeyboard)
    setSelectedText(text)
    quote.clear()
  }

  const replyAction = { label: t('chat.replyToSelection'), onSelect: addCurrentSelectionToChat }
  const actions = canStartSideChat
    ? [{ label: t('chat.startSideChat'), loading: sideChat.starting, onSelect: () => void startSideChatFromSelection() }, replyAction]
    : [replyAction]

  const menuActions: MenuEntry[] = [
    ...(selectedText
      ? [
          {
            id: 'copy-selection',
            label: t('common.copy'),
            icon: <Copy aria-hidden="true" />,
            onSelect: () => void copyAndNotify(selectedText, t('common.copied')),
          },
          {
            id: 'add-selection',
            label: t('chat.contextMenu.addSelectionToChat'),
            icon: <Quote aria-hidden="true" />,
            onSelect: () => addTextSelectionToChat(selectedText),
          },
        ]
      : []),
    {
      id: 'copy-message',
      label: t('chat.contextMenu.copyMessage'),
      icon: <Copy aria-hidden="true" />,
      separatorBefore: Boolean(selectedText),
      onSelect: () => void copyAndNotify(
        role === 'assistant' ? markdownToPlainText(messageSource) : messageSource,
        t('common.copied'),
      ),
    },
    ...(role === 'assistant'
      ? [
          {
            id: 'copy-message-markdown',
            label: t('chat.contextMenu.copyMessageAsMarkdown'),
            icon: <FileCode2 aria-hidden="true" />,
            onSelect: () => void copyAndNotify(messageSource, t('common.copied')),
          },
        ]
      : []),
    {
      id: 'add-message',
      label: t('chat.contextMenu.addMessageToChat'),
      icon: <MessageSquarePlus aria-hidden="true" />,
      onSelect: addWholeMessageToChat,
    },
  ]

  const surface = (
    <div
      ref={rootRef}
      tabIndex={contextMenuDisabled ? undefined : 0}
      onMouseDown={handleMouseDown}
      onKeyDownCapture={handleKeyDownCapture}
      onContextMenu={handleContextMenu}
      className={role === 'user'
        ? 'w-fit max-w-full min-w-0 self-end rounded-xl rounded-br-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/40'
        : 'w-full min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/40'}
    >
      {children}
      <SelectionPopover quote={quote} label={t('chat.selectionActions')} actions={actions} />
    </div>
  )

  return (
    <RowActionMenu actions={menuActions} disabled={contextMenuDisabled} selectable>
      {() => surface}
    </RowActionMenu>
  )
}

function appendChildToolCall(
  childToolCallsByParent: Map<string, ToolCall[]>,
  parentToolUseId: string,
  toolCall: ToolCall,
) {
  const siblings = childToolCallsByParent.get(parentToolUseId)
  if (siblings) {
    siblings.push(toolCall)
  } else {
    childToolCallsByParent.set(parentToolUseId, [toolCall])
  }
}

export function buildRenderModel(messages: UIMessage[], activeAskUserQuestionToolUseId?: string | null): RenderModel {
  const items: RenderItem[] = []
  const toolResultMap = new Map<string, ToolResult>()
  const childToolCallsByParent = new Map<string, ToolCall[]>()
  const toolUseIds = new Set<string>()
  const lastUnresolvedAskUserQuestionIndexByToolUseId = new Map<string, number>()
  let lastUnresolvedAskUserQuestionIndex: number | null = null
  let pendingToolCalls: ToolCall[] = []
  let pendingSteps: ActivityStep[] = []

  const flushGroup = () => {
    if (pendingToolCalls.length > 0) {
      items.push({
        kind: 'tool_group',
        toolCalls: [...pendingToolCalls],
        steps: [...pendingSteps],
        id: `group-${pendingSteps[0]!.id}`,
      })
    } else {
      for (const step of pendingSteps) items.push({ kind: 'message', message: step })
    }
    pendingToolCalls = []
    pendingSteps = []
  }
  const pendingIsAgentGroup = () =>
    pendingToolCalls.length > 0 && pendingToolCalls.every((pendingToolCall) => pendingToolCall.toolName === 'Agent')
  const appendRootToolCall = (toolCall: ToolCall) => {
    const nextIsAgent = toolCall.toolName === 'Agent'
    const hasPendingThinking = pendingSteps.length > pendingToolCalls.length

    if (pendingToolCalls.length > 0 && pendingIsAgentGroup() !== nextIsAgent) {
      flushGroup()
    } else if (nextIsAgent && hasPendingThinking) {
      flushGroup()
    }
    pendingToolCalls.push(toolCall)
    pendingSteps.push(toolCall)
  }
  const appendThinking = (message: ThinkingMessage) => {
    if (pendingIsAgentGroup()) flushGroup()
    pendingSteps.push(message)
  }

  for (const msg of messages) {
    if (msg.type === 'tool_use') {
      toolUseIds.add(msg.toolUseId)
    }
    if (msg.type === 'tool_result') {
      toolResultMap.set(msg.toolUseId, msg)
    }
  }
  const lastPageWriteInTurn = new Map<string, string>()
  let turn = 0
  for (const msg of messages) {
    if (msg.type === 'user_text') turn += 1
    if (msg.type !== 'tool_use' || msg.toolName !== 'ShowUI') continue
    const page = uiPageOfCall(msg.input, toolResultMap.get(msg.toolUseId))
    if (page) lastPageWriteInTurn.set(`${turn}:${page.pageId}`, msg.toolUseId)
  }
  const pageCardToolUseIds = new Set(lastPageWriteInTurn.values())

  messages.forEach((msg, index) => {
    if (
      msg.type === 'tool_use' &&
      isInlineQuestionTool(msg.toolName) &&
      !toolResultMap.has(msg.toolUseId)
    ) {
      lastUnresolvedAskUserQuestionIndexByToolUseId.set(msg.toolUseId, index)
      lastUnresolvedAskUserQuestionIndex = index
    }
  })

  for (const msg of messages) {
    if (msg.type === 'assistant_text' && !msg.content.trim()) {
      continue
    }
    if (isAgentBackgroundTaskMessage(msg)) {
      continue
    }

    if (msg.type === 'tool_result' && toolUseIds.has(msg.toolUseId)) {
      continue
    }
    if (msg.type === 'tool_result' && msg.parentToolUseId && toolUseIds.has(msg.parentToolUseId)) {
      continue
    }

    if (msg.type === 'tool_use') {
      if (msg.parentToolUseId && toolUseIds.has(msg.parentToolUseId)) {
        flushGroup()
        appendChildToolCall(childToolCallsByParent, msg.parentToolUseId, msg)
        continue
      }
      if (isInlineQuestionTool(msg.toolName)) {
        const isResolved = toolResultMap.has(msg.toolUseId)
        const lastUnresolvedIndex = lastUnresolvedAskUserQuestionIndexByToolUseId.get(msg.toolUseId)
        if (!isResolved && lastUnresolvedIndex !== undefined && messages[lastUnresolvedIndex] !== msg) {
          continue
        }
        if (
          !isResolved &&
          activeAskUserQuestionToolUseId &&
          msg.toolUseId !== activeAskUserQuestionToolUseId
        ) {
          continue
        }
        if (
          !isResolved &&
          !activeAskUserQuestionToolUseId &&
          lastUnresolvedAskUserQuestionIndex !== null &&
          messages[lastUnresolvedAskUserQuestionIndex] !== msg
        ) {
          continue
        }
        flushGroup()
        items.push({ kind: 'message', message: msg })
      } else if (msg.toolName === 'ShowUI') {
        appendRootToolCall(msg)
        if (pageCardToolUseIds.has(msg.toolUseId)) {
          flushGroup()
          items.push({ kind: 'message', message: msg })
        }
      } else {
        appendRootToolCall(msg)
      }
    } else if (msg.type === 'thinking') {
      appendThinking(msg)
    } else {
      flushGroup()
      items.push({ kind: 'message', message: msg })
    }
  }

  flushGroup()
  return { renderItems: items, toolResultMap, childToolCallsByParent }
}

function sameItems<T>(a: readonly T[], b: readonly T[]) {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function sameMapEntries<V>(a: Map<string, V>, b: Map<string, V>, same: (x: V, y: V) => boolean) {
  if (a.size !== b.size) return false
  for (const [key, value] of a) {
    const other = b.get(key)
    if (other === undefined || !same(value, other)) return false
  }
  return true
}

function sameRecordEntries<V>(a: Record<string, V>, b: Record<string, V>) {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

export function buildToolGroupResults(
  renderItems: RenderItem[],
  toolResultMap: Map<string, ToolResult>,
  childToolCallsByParent: Map<string, ToolCall[]>,
  agentTaskNotifications: Record<string, AgentTaskNotification>,
  previous: Map<string, ToolGroupResults> = new Map(),
): Map<string, ToolGroupResults> {
  const groups = new Map<string, ToolGroupResults>()
  for (const item of renderItems) {
    if (item.kind !== 'tool_group') continue
    const resultMap = new Map<string, ToolResult>()
    const childMap = new Map<string, ToolCall[]>()
    const notifications: Record<string, AgentTaskNotification> = {}
    const pending = [...item.toolCalls]
    while (pending.length > 0) {
      const toolCall = pending.pop()!
      const result = toolResultMap.get(toolCall.toolUseId)
      if (result) resultMap.set(toolCall.toolUseId, result)
      const notification = agentTaskNotifications[toolCall.toolUseId]
      if (notification) notifications[toolCall.toolUseId] = notification
      const children = childToolCallsByParent.get(toolCall.toolUseId)
      if (children) {
        childMap.set(toolCall.toolUseId, children)
        pending.push(...children)
      }
    }

    const prior = previous.get(item.id)
    groups.set(item.id, {
      toolCalls: prior && sameItems(prior.toolCalls, item.toolCalls) ? prior.toolCalls : item.toolCalls,
      steps: prior && sameItems(prior.steps, item.steps) ? prior.steps : item.steps,
      resultMap: prior && sameMapEntries(prior.resultMap, resultMap, Object.is) ? prior.resultMap : resultMap,
      childToolCallsByParent: prior && sameMapEntries(prior.childToolCallsByParent, childMap, sameItems)
        ? prior.childToolCallsByParent
        : childMap,
      agentTaskNotifications: prior && sameRecordEntries(prior.agentTaskNotifications, notifications)
        ? prior.agentTaskNotifications
        : notifications,
    })
  }
  return groups
}

function isTurnResponseMessage(message: UIMessage) {
  return (
    message.type === 'assistant_text' ||
    message.type === 'tool_use' ||
    message.type === 'tool_result' ||
    (message.type === 'background_task' && !isAgentBackgroundTaskMessage(message)) ||
    message.type === 'error' ||
    message.type === 'task_summary'
  )
}

export type ReplyCopyInfo = {
  text: string
  replyId: string
  isLastInReply: boolean
}

export function collectReplyCopyInfo(
  messages: UIMessage[],
  previous: Map<string, ReplyCopyInfo> = new Map(),
): Map<string, ReplyCopyInfo> {
  const result = new Map<string, ReplyCopyInfo>()
  let texts: Array<Extract<UIMessage, { type: 'assistant_text' }>> = []
  const finishReply = () => {
    if (texts.length === 0) return
    const text = texts.map((entry) => entry.content.trim()).filter(Boolean).join('\n\n')
    const replyId = texts[texts.length - 1]!.id
    for (const entry of texts) {
      const isLastInReply = entry.id === replyId
      const prior = previous.get(entry.id)
      if (prior && prior.text === text && prior.replyId === replyId && prior.isLastInReply === isLastInReply) {
        result.set(entry.id, prior)
      } else {
        result.set(entry.id, { text, replyId, isLastInReply })
      }
    }
    texts = []
  }
  for (const message of messages) {
    if (message.type === 'user_text') finishReply()
    else if (message.type === 'assistant_text' && message.content.trim()) texts.push(message)
  }
  finishReply()
  return result
}

function getBranchableMessageTargets(messages: UIMessage[]): Map<string, BranchableMessageTarget> {
  const branchableTargets = new Map<string, BranchableMessageTarget>()
  let currentTurnCandidates: Array<Extract<UIMessage, { type: 'user_text' | 'assistant_text' }>> = []
  let hasResponseForCurrentTurn = false

  const markCurrentTurnBranchable = () => {
    if (!hasResponseForCurrentTurn) return
    for (const candidate of currentTurnCandidates) {
      if (!candidate.transcriptMessageId) continue
      branchableTargets.set(candidate.id, {
        uiMessageId: candidate.id,
        transcriptMessageId: candidate.transcriptMessageId,
      })
    }
  }

  for (const message of messages) {
    if (message.type === 'user_text') {
      markCurrentTurnBranchable()
      currentTurnCandidates = []
      hasResponseForCurrentTurn = false
      if (!message.pending && message.transcriptMessageId) {
        currentTurnCandidates = [message]
      }
      continue
    }

    if (currentTurnCandidates.length === 0) continue

    if (isTurnResponseMessage(message)) {
      hasResponseForCurrentTurn = true
    }

    if (message.type === 'assistant_text' && message.transcriptMessageId) {
      currentTurnCandidates.push(message)
    }
  }

  markCurrentTurnBranchable()
  return branchableTargets
}

export function getCompletedTurnTargets(messages: UIMessage[]): RewindTurnTarget[] {
  let userMessageIndex = -1
  const completedTurns: RewindTurnTarget[] = []
  let currentTarget: RewindTurnTarget | null = null
  let hasResponseForCurrentTarget = false

  for (const message of messages) {
    if (message.type === 'user_text' && !message.pending) {
      if (currentTarget && hasResponseForCurrentTarget) {
        completedTurns.push(currentTarget)
      }
      userMessageIndex += 1
      currentTarget = {
        messageId: message.id,
        userMessageIndex,
        content: message.content,
        expectedContent: message.modelContent ?? message.content,
        attachments: message.attachments,
      }
      hasResponseForCurrentTarget = false
      continue
    }

    if (currentTarget && isTurnResponseMessage(message)) {
      hasResponseForCurrentTarget = true
    }
  }

  if (currentTarget && hasResponseForCurrentTarget) {
    completedTurns.push(currentTarget)
  }

  return completedTurns
}

export function getLatestCompletedTurnTarget(messages: UIMessage[]): RewindTurnTarget | null {
  const completedTurns = getCompletedTurnTargets(messages)
  return completedTurns.length > 0 ? completedTurns[completedTurns.length - 1] ?? null : null
}

function buildTurnCardInsertionMap(
  renderItems: RenderItem[],
  turnChangeCards: TurnChangeCardModel[],
) {
  const lastResponseIndexByTurnId = new Map<string, number>()
  const userIndexByTurnId = new Map<string, number>()
  let activeTurnId: string | null = null

  renderItems.forEach((item, index) => {
    if (item.kind === 'message' && item.message.type === 'user_text' && !item.message.pending) {
      activeTurnId = item.message.id
      userIndexByTurnId.set(activeTurnId, index)
      return
    }

    if (activeTurnId) {
      lastResponseIndexByTurnId.set(activeTurnId, index)
    }
  })

  const cardsByRenderIndex = new Map<number, TurnChangeCardModel[]>()
  turnChangeCards.forEach((card) => {
    const renderIndex =
      lastResponseIndexByTurnId.get(card.target.messageId) ??
      userIndexByTurnId.get(card.target.messageId)
    if (renderIndex === undefined) return
    const existing = cardsByRenderIndex.get(renderIndex)
    if (existing) {
      existing.push(card)
    } else {
      cardsByRenderIndex.set(renderIndex, [card])
    }
  })

  return cardsByRenderIndex
}

function getApiErrorMessage(error: unknown) {
  return error instanceof ApiError
    ? typeof error.body === 'object' && error.body && 'message' in error.body
      ? String((error.body as { message: unknown }).message)
      : error.message
    : error instanceof Error
      ? error.message
      : String(error)
}

function isSessionTurnCheckpoint(value: unknown): value is SessionTurnCheckpoint {
  if (!value || typeof value !== 'object') return false
  const checkpoint = value as Partial<SessionTurnCheckpoint>
  return (
    Boolean(checkpoint.target) &&
    typeof checkpoint.target?.targetUserMessageId === 'string' &&
    typeof checkpoint.target?.userMessageIndex === 'number' &&
    Boolean(checkpoint.code) &&
    typeof checkpoint.code?.available === 'boolean' &&
    Array.isArray(checkpoint.code?.filesChanged)
  )
}

function normalizeTurnCheckpoints(response: unknown): SessionTurnCheckpoint[] {
  if (!response || typeof response !== 'object') return []
  const checkpoints = (response as { checkpoints?: unknown }).checkpoints
  if (!Array.isArray(checkpoints)) return []
  return checkpoints.filter(isSessionTurnCheckpoint)
}

function memoryFileLabel(path: string) {
  const normalized = path.replace(/\\/g, '/')
  return normalized.split('/').pop() || normalized
}

function openMemorySettings(path?: string) {
  const ui = useUIStore.getState()
  if (path) ui.setPendingMemoryPath(path)
  ui.openSettings('memory')
}

function MemoryEventCard({ message }: { message: MemoryEvent }) {
  const t = useTranslation()
  const visibleFiles = message.files.slice(0, 3)
  const hiddenCount = Math.max(0, message.files.length - visibleFiles.length)

  return (
    <div className="mb-3 flex justify-center px-3">
      <div className="w-full max-w-2xl rounded-lg border border-border bg-card px-3.5 py-3 text-xs shadow-sm">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-background text-primary">
            <BookMarked size={15} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium text-foreground">
                {t('chat.memorySavedTitle', { count: message.files.length })}
              </div>
              <button
                type="button"
                onClick={() => openMemorySettings(message.files[0]?.path)}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2 text-2xs font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
              >
                <Settings size={13} aria-hidden="true" />
                {t('chat.memoryOpenSettings')}
              </button>
            </div>
            {message.message ? (
              <div className="mt-1 text-subtle-foreground">{message.message}</div>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {visibleFiles.map((file) => (
                <HintTooltip key={file.path} content={file.path}><span
                  className="max-w-full truncate rounded-sm border border-border bg-background px-2 py-1 font-mono text-3xs text-muted-foreground"
                >
                  {memoryFileLabel(file.path)}
                </span></HintTooltip>
              ))}
              {hiddenCount > 0 ? (
                <span className="rounded-sm border border-border bg-background px-2 py-1 font-mono text-3xs text-subtle-foreground">
                  {t('chat.memoryMoreFiles', { count: hiddenCount })}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

type MessageListProps = {
  sessionId: string
  compact?: boolean
  canStartSideChat?: boolean
}

const AUTO_SCROLL_BOTTOM_THRESHOLD_PX = 48
const SCROLL_BOTTOM_SENTINEL = 1_000_000_000
const MAX_SCROLL_SNAPSHOTS = 100
const VIRTUALIZE_MIN_RENDER_ITEMS = 120
const VIRTUALIZE_MIN_CONTENT_CHARS = 120_000
const VIRTUAL_OVERSCAN_PX = 1200
const VIRTUAL_DEFAULT_VIEWPORT_HEIGHT = 720
const VIRTUAL_MIN_ITEM_HEIGHT = 48
const VIRTUAL_MAX_ITEM_HEIGHT = 24_000
const CONTENT_RESIZE_FOLLOW_MIN_DELTA_PX = 2
const EMPTY_MESSAGES: UIMessage[] = []
const EMPTY_AGENT_TASK_NOTIFICATIONS: Record<string, AgentTaskNotification> = {}
const CHAT_SCROLL_AREA_CLASS = [
  'chat-scroll-area',
  '[scrollbar-width:auto]',
  '[scrollbar-color:color-mix(in_srgb,var(--subtle-foreground)_72%,transparent)_transparent]',
  '[&::-webkit-scrollbar]:w-2.5',
  '[&::-webkit-scrollbar-track]:bg-transparent',
  '[&::-webkit-scrollbar-thumb]:rounded-full',
  '[&::-webkit-scrollbar-thumb]:border-[3px]',
  '[&::-webkit-scrollbar-thumb]:border-transparent',
  '[&::-webkit-scrollbar-thumb]:bg-[color-mix(in_srgb,var(--subtle-foreground)_74%,transparent)]',
  '[&::-webkit-scrollbar-thumb]:bg-clip-content',
  '[&::-webkit-scrollbar-thumb:hover]:border-2',
  '[&::-webkit-scrollbar-thumb:hover]:bg-[color-mix(in_srgb,var(--subtle-foreground)_90%,transparent)]',
].join(' ')
const CHAT_RENDER_ITEM_CLASS = [
  'chat-render-item',
].join(' ')

type SessionScrollSnapshot = {
  scrollTop: number
  wasAtBottom: boolean
}

type VirtualViewport = {
  scrollTop: number
  viewportHeight: number
}

type VirtualTranscriptItem = {
  item: RenderItem
  index: number
}

type VirtualTranscriptWindow = {
  enabled: boolean
  beforeHeight: number
  afterHeight: number
  items: VirtualTranscriptItem[]
}

const sessionScrollSnapshots = new Map<string, SessionScrollSnapshot>()

function isNearScrollBottom(element: HTMLElement) {
  return (
    element.scrollHeight - element.scrollTop - element.clientHeight <=
    AUTO_SCROLL_BOTTOM_THRESHOLD_PX
  )
}

function rememberSessionScroll(sessionId: string, element: HTMLElement) {
  if (sessionScrollSnapshots.size >= MAX_SCROLL_SNAPSHOTS && !sessionScrollSnapshots.has(sessionId)) {
    const oldestSessionId = sessionScrollSnapshots.keys().next().value
    if (oldestSessionId) {
      sessionScrollSnapshots.delete(oldestSessionId)
    }
  }

  sessionScrollSnapshots.set(sessionId, {
    scrollTop: element.scrollTop,
    wasAtBottom: isNearScrollBottom(element),
  })
}

function getBottomScrollTop(element: HTMLElement) {
  return Math.max(0, element.scrollHeight - element.clientHeight)
}

function setScrollTopWithoutLayoutRead(element: HTMLElement, scrollTop: number) {
  element.scrollTop = Math.max(0, scrollTop)
}

function setScrollToBottomWithoutLayoutRead(element: HTMLElement, behavior: ScrollBehavior) {
  if (typeof element.scrollTo === 'function') {
    try {
      element.scrollTo({ top: SCROLL_BOTTOM_SENTINEL, behavior })
    } catch {
      element.scrollTo(0, SCROLL_BOTTOM_SENTINEL)
    }
  }
  element.scrollTop = SCROLL_BOTTOM_SENTINEL

  if (element.scrollTop === SCROLL_BOTTOM_SENTINEL) {
    element.scrollTop = getBottomScrollTop(element)
  }
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function getRenderItemKey(item: RenderItem) {
  return item.kind === 'tool_group' ? item.id : item.message.id
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function getShallowStringWeight(value: unknown, depth = 0): number {
  if (typeof value === 'string') return value.length
  if (!value || depth > 1) return 0
  if (Array.isArray(value)) {
    return value.slice(0, 12).reduce((total, item) => total + getShallowStringWeight(item, depth + 1), 0)
  }
  if (!isRecordValue(value)) return 0

  let total = 0
  for (const item of Object.values(value).slice(0, 24)) {
    total += getShallowStringWeight(item, depth + 1)
    if (total >= VIRTUALIZE_MIN_CONTENT_CHARS) return total
  }
  return total
}

function getMessageContentWeight(message: UIMessage): number {
  switch (message.type) {
    case 'user_text':
    case 'assistant_text':
    case 'thinking':
    case 'system':
      return message.content.length
    case 'tool_use':
      return getShallowStringWeight(message.input) + (message.partialInput?.length ?? 0)
    case 'tool_result':
      return getShallowStringWeight(message.content)
    case 'permission_request':
      return getShallowStringWeight(message.input) + (message.description?.length ?? 0)
    case 'error':
      return message.message.length
    case 'compact_summary':
      return message.title.length + (message.summary?.length ?? 0)
    case 'goal_event':
      return (message.objective?.length ?? 0) + (message.message?.length ?? 0)
    case 'memory_event':
      return (message.message?.length ?? 0) + message.files.reduce((total, file) => total + file.path.length + (file.summary?.length ?? 0), 0)
    case 'background_task':
      return getShallowStringWeight(message.task)
    case 'task_summary':
      return message.tasks.reduce((total, task) => total + task.subject.length + (task.activeForm?.length ?? 0), 0)
  }
}

function getRenderItemContentWeight(item: RenderItem): number {
  if (item.kind === 'message') return getMessageContentWeight(item.message)
  return item.steps.reduce((total, step) => total + getMessageContentWeight(step), 0)
}

function shouldVirtualizeRenderItems(metrics: VirtualRenderItemMetric[]) {
  if (metrics.length >= VIRTUALIZE_MIN_RENDER_ITEMS) return true

  let totalWeight = 0
  for (const metric of metrics) {
    totalWeight += metric.contentWeight
    if (totalWeight >= VIRTUALIZE_MIN_CONTENT_CHARS) return true
  }
  return false
}

function countLineBreaksCapped(content: string, maxLines: number) {
  let lineBreaks = 0
  for (let index = 0; index < content.length; index += 1) {
    if (content.charCodeAt(index) === 10) {
      lineBreaks += 1
      if (lineBreaks >= maxLines) return lineBreaks
    }
  }
  return lineBreaks
}

function estimateTextHeight(content: string, baseHeight: number) {
  const sample = content.length > 12_000 ? content.slice(0, 12_000) : content
  const sampledLineBreaks = countLineBreaksCapped(sample, 900)
  const explicitLines = content.length > sample.length
    ? Math.ceil((sampledLineBreaks + 1) * (content.length / sample.length))
    : sampledLineBreaks + 1
  const wrappedLines = Math.ceil(content.length / 76)
  const estimated = baseHeight + Math.max(explicitLines, wrappedLines) * 22
  return clampNumber(estimated, VIRTUAL_MIN_ITEM_HEIGHT, VIRTUAL_MAX_ITEM_HEIGHT)
}

function estimateMessageHeight(message: UIMessage): number {
  switch (message.type) {
    case 'user_text':
      return estimateTextHeight(message.content, message.attachments?.length ? 140 : 74)
    case 'assistant_text':
      return estimateTextHeight(message.content, 96)
    case 'thinking':
      return estimateTextHeight(message.content, 88)
    case 'tool_use':
      return clampNumber(92 + Math.ceil(getMessageContentWeight(message) / 120) * 18, 72, 2200)
    case 'tool_result':
      return clampNumber(88 + Math.ceil(getMessageContentWeight(message) / 120) * 18, 64, 2200)
    case 'background_task':
    case 'goal_event':
    case 'memory_event':
    case 'permission_request':
    case 'task_summary':
      return 110
    case 'compact_summary':
      return message.summary ? clampNumber(92 + Math.ceil(message.summary.length / 90) * 20, 80, 1800) : 70
    case 'error':
    case 'system':
      return 64
  }
}

function estimateRenderItemHeight(item: RenderItem): number {
  if (item.kind === 'message') return estimateMessageHeight(item.message)
  const textWeight = getRenderItemContentWeight(item)
  return clampNumber(92 + item.toolCalls.length * 78 + Math.ceil(textWeight / 140) * 16, 88, 2600)
}

function getMessageMetricSignature(message: UIMessage): string {
  switch (message.type) {
    case 'user_text':
      return `${message.type}:${message.content.length}:${message.attachments?.length ?? 0}:${message.pending ? 1 : 0}`
    case 'assistant_text':
    case 'thinking':
    case 'system':
      return `${message.type}:${message.content.length}`
    case 'tool_use':
      return `${message.type}:${message.toolName}:${message.toolUseId}:${message.partialInput?.length ?? 0}:${message.isPending ? 1 : 0}`
    case 'tool_result':
      return `${message.type}:${message.toolUseId}:${message.isError ? 1 : 0}`
    case 'compact_summary':
      return `${message.type}:${message.phase ?? ''}:${message.title.length}:${message.summary?.length ?? 0}`
    case 'goal_event':
      return `${message.type}:${message.action}:${message.status ?? ''}:${message.objective?.length ?? 0}:${message.message?.length ?? 0}`
    case 'memory_event':
      return `${message.type}:${message.event}:${message.files.length}:${message.message?.length ?? 0}`
    case 'background_task':
      return `${message.type}:${message.task.taskId}:${message.task.status}:${message.task.updatedAt}`
    case 'permission_request':
      return `${message.type}:${message.requestId}:${message.toolUseId ?? ''}:${message.description?.length ?? 0}`
    case 'error':
      return `${message.type}:${message.code}:${message.message.length}`
    case 'task_summary':
      return `${message.type}:${message.tasks.length}:${message.tasks.map((task) => task.id).join(',')}`
  }
}

function getRenderItemMetricSignature(item: RenderItem): string {
  if (item.kind === 'message') return getMessageMetricSignature(item.message)
  return item.steps.map(getMessageMetricSignature).join('|')
}

function findVirtualStartIndex(offsets: number[], target: number) {
  let low = 0
  let high = offsets.length - 1
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if ((offsets[mid + 1] ?? offsets[mid] ?? 0) < target) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return Math.max(0, low)
}

function findVirtualEndIndex(offsets: number[], target: number) {
  let low = 0
  let high = offsets.length - 1
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if ((offsets[mid] ?? 0) <= target) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return clampNumber(low + 1, 0, offsets.length - 1)
}

function buildVirtualTranscriptWindow(
  renderItems: RenderItem[],
  itemKeys: string[],
  metrics: VirtualRenderItemMetric[],
  measuredHeights: Map<string, number>,
  viewport: VirtualViewport,
  overscanPx: number,
): VirtualTranscriptWindow {
  if (!shouldVirtualizeRenderItems(metrics)) {
    return {
      enabled: false,
      beforeHeight: 0,
      afterHeight: 0,
      items: renderItems.map((item, index) => ({ item, index })),
    }
  }

  const offsets = new Array<number>(renderItems.length + 1)
  offsets[0] = 0
  for (let index = 0; index < renderItems.length; index += 1) {
    const item = renderItems[index]!
    const measuredHeight = measuredHeights.get(itemKeys[index]!)
    const height = measuredHeight && measuredHeight > 0
      ? measuredHeight
      : metrics[index]?.estimatedHeight ?? estimateRenderItemHeight(item)
    offsets[index + 1] = offsets[index]! + height
  }

  const totalHeight = offsets[renderItems.length] ?? 0
  const viewportHeight = viewport.viewportHeight || VIRTUAL_DEFAULT_VIEWPORT_HEIGHT
  const maxScrollTop = Math.max(0, totalHeight - viewportHeight)
  const scrollTop = clampNumber(viewport.scrollTop, 0, maxScrollTop)
  const windowTop = Math.max(0, scrollTop - overscanPx)
  const windowBottom = Math.min(totalHeight, scrollTop + viewportHeight + overscanPx)
  const startIndex = findVirtualStartIndex(offsets, windowTop)
  const endIndex = Math.min(renderItems.length, findVirtualEndIndex(offsets, windowBottom))

  return {
    enabled: true,
    beforeHeight: offsets[startIndex] ?? 0,
    afterHeight: totalHeight - (offsets[endIndex] ?? totalHeight),
    items: renderItems.slice(startIndex, endIndex).map((item, offset) => ({
      item,
      index: startIndex + offset,
    })),
  }
}

const VIRTUAL_SPACER_CHUNK_PX = 800

function VirtualSpacer({ height, position }: { height: number; position: 'top' | 'bottom' }) {
  if (height <= 0) return null
  if (height <= VIRTUAL_SPACER_CHUNK_PX) {
    return (
      <div
        data-virtual-spacer={position}
        aria-hidden="true"
        style={{ height }}
      />
    )
  }

  const chunkCount = Math.max(1, Math.ceil(height / VIRTUAL_SPACER_CHUNK_PX))
  const chunkHeight = Math.floor(height / chunkCount)
  const remainder = height - chunkHeight * chunkCount
  const chunks: Array<{ key: string; px: number }> = []
  for (let i = 0; i < chunkCount; i++) {
    const px = i === chunkCount - 1 ? chunkHeight + remainder : chunkHeight
    chunks.push({ key: `${position}-${i}`, px })
  }

  return (
    <div data-virtual-spacer={position} aria-hidden="true">
      {chunks.map((chunk) => (
        <div
          key={chunk.key}
          data-virtual-spacer-chunk={position}
          style={{
            height: chunk.px,
            contentVisibility: 'auto',
            containIntrinsicSize: `0 ${chunk.px}px`,
          }}
        />
      ))}
    </div>
  )
}

const MeasuredRenderItem = memo(function MeasuredRenderItem({
  itemKey,
  onHeightChange,
  children,
}: {
  itemKey: string
  onHeightChange: (itemKey: string, height: number) => void
  children: ReactNode
}) {
  const itemRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const node = itemRef.current
    if (!node) return undefined

    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry && Number.isFinite(entry.contentRect.height) && entry.contentRect.height > 0) {
        onHeightChange(itemKey, Math.ceil(entry.contentRect.height))
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [itemKey, onHeightChange])

  return (
    <div
      ref={itemRef}
      data-virtual-message-item={itemKey}
      className={CHAT_RENDER_ITEM_CLASS}
    >
      {children}
    </div>
  )
})

export function MessageList({ sessionId, compact = false, canStartSideChat = false }: MessageListProps) {
  const branchSession = useSessionStore((s) => s.branchSession)
  const stopGeneration = useChatStore((s) => s.stopGeneration)
  const reloadHistory = useChatStore((s) => s.reloadHistory)
  const queueComposerPrefill = useChatStore((s) => s.queueComposerPrefill)
  const isMemberSession = useTeamStore((s) =>
    Boolean(s.getMemberBySessionId(sessionId)),
  )
  const addToast = useUIStore((s) => s.addToast)
  const messages = useSessionField(sessionId, 'messages') ?? EMPTY_MESSAGES
  const chatState = useSessionField(sessionId, 'chatState') ?? 'idle'
  const hasStreamingText = useChatStore((s) => {
    const text = s.sessions[sessionId]?.streamingText
    return Boolean(text && /\S/.test(text))
  })
  const activeThinkingId = useSessionField(sessionId, 'activeThinkingId') ?? null
  const agentTaskNotifications = useSessionField(sessionId, 'agentTaskNotifications') ?? EMPTY_AGENT_TASK_NOTIFICATIONS
  const activeAskUserQuestionToolUseId = useChatStore((s) => {
    const pending = s.sessions[sessionId]?.pendingPermission
    return isInlineQuestionTool(pending?.toolName) ? pending?.toolUseId ?? null : null
  })
  const hasActiveTool = useChatStore((s) => {
    const sessionState = s.sessions[sessionId]
    return Boolean(sessionState?.activeToolUseId) || Boolean(sessionState?.activeToolName)
  })
  const shouldFollowContentResize =
    hasStreamingText ||
    chatState === 'streaming' ||
    chatState === 'compacting' ||
    chatState === 'tool_executing' ||
    (chatState === 'thinking' && Boolean(activeThinkingId))
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const scrollContentRef = useRef<HTMLDivElement>(null)
  const virtualItemHeightsRef = useRef<Map<string, number>>(
    getHeightsForSession(sessionId),
  )
  const virtualItemMetricCacheRef = useRef<Map<string, VirtualRenderItemMetric>>(
    getMetricsForSession(sessionId),
  )
  const pendingMeasuredHeightsRef = useRef(false)
  const measureFlushFrameRef = useRef<number | null>(null)
  const stickFrameRef = useRef<number | null>(null)
  const virtualizationEnabledRef = useRef(false)
  const previousVirtualizationEnabledRef = useRef<boolean | null>(null)
  const shouldFollowContentResizeRef = useRef(shouldFollowContentResize)
  shouldFollowContentResizeRef.current = shouldFollowContentResize
  const lastAutoScrollAtRef = useRef(0)
  const lastContentResizeFollowHeightRef = useRef<number | null>(null)
  const shouldAutoScrollRef = useRef(true)
  const isProgrammaticScrollingRef = useRef(false)
  const ignoreProgrammaticScrollUntilRef = useRef(0)
  const ignoreProgrammaticScrollTopRef = useRef<number | null>(null)
  const lastSessionIdRef = useRef<string | null | undefined>(sessionId)
  const lastTailMessageIdBySessionRef = useRef(new Map<string, string | null>())
  const t = useTranslation()
  const [turnChangeCards, setTurnChangeCards] = useState<TurnChangeCardModel[]>([])
  const [turnChangeLoadError, setTurnChangeLoadError] = useState<string | null>(null)
  const [turnActionErrors, setTurnActionErrors] = useState<Record<string, string>>({})
  const [isLoadingTurnChangeCards, setIsLoadingTurnChangeCards] = useState(false)
  const [branchingMessageId, setBranchingMessageId] = useState<string | null>(null)
  const [rewindingTurnId, setRewindingTurnId] = useState<string | null>(null)
  const [turnUndoConfirmTargetId, setTurnUndoConfirmTargetId] = useState<string | null>(null)
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const [virtualViewport, setVirtualViewport] = useState<VirtualViewport>({
    scrollTop: SCROLL_BOTTOM_SENTINEL,
    viewportHeight: VIRTUAL_DEFAULT_VIEWPORT_HEIGHT,
  })
  const [measuredItemsVersion, setMeasuredItemsVersion] = useState(0)
  const branchActionsDisabled =
    isMemberSession ||
    chatState !== 'idle' ||
    hasStreamingText ||
    Boolean(activeThinkingId) ||
    hasActiveTool
  const hasCompactingDivider = messages.some((message) =>
    message.type === 'compact_summary' && message.phase === 'compacting')

  useEffect(() => () => {
    if (measureFlushFrameRef.current !== null) {
      cancelAnimationFrame(measureFlushFrameRef.current)
    }
    if (stickFrameRef.current !== null) {
      cancelAnimationFrame(stickFrameRef.current)
    }
  }, [])

  const syncVirtualViewportFromContainer = useCallback((container: HTMLElement) => {
    if (!virtualizationEnabledRef.current) return
    const nextScrollTop = container.scrollTop
    const nextViewportHeight = container.clientHeight || VIRTUAL_DEFAULT_VIEWPORT_HEIGHT
    setVirtualViewport((current) => {
      if (
        Math.abs(current.scrollTop - nextScrollTop) < 1 &&
        Math.abs(current.viewportHeight - nextViewportHeight) < 1
      ) {
        return current
      }
      return {
        scrollTop: nextScrollTop,
        viewportHeight: nextViewportHeight,
      }
    })
  }, [])

  const scrollToBottom = useCallback((behavior: ScrollBehavior) => {
    shouldAutoScrollRef.current = true
    isProgrammaticScrollingRef.current = true
    ignoreProgrammaticScrollUntilRef.current = performance.now() + 250
    lastAutoScrollAtRef.current = performance.now()
    const container = scrollContainerRef.current
    let requestedScrollTop: number | null = null
    if (container) {
      setScrollToBottomWithoutLayoutRead(container, behavior)
      requestedScrollTop = container.scrollTop
      ignoreProgrammaticScrollTopRef.current = requestedScrollTop
    }
    setVirtualViewport((current) => ({
      scrollTop: SCROLL_BOTTOM_SENTINEL,
      viewportHeight: current.viewportHeight,
    }))
    if (container && sessionId) {
      sessionScrollSnapshots.set(sessionId, {
        scrollTop: container.scrollTop,
        wasAtBottom: true,
      })
    }
    setShowJumpToLatest(false)
    requestAnimationFrame(() => {
      const latestContainer = scrollContainerRef.current
      if (
        shouldAutoScrollRef.current &&
        latestContainer &&
        (
          requestedScrollTop === null ||
          latestContainer.scrollTop === requestedScrollTop
        )
      ) {
        setScrollToBottomWithoutLayoutRead(latestContainer, 'auto')
        sessionScrollSnapshots.set(sessionId, {
          scrollTop: latestContainer.scrollTop,
          wasAtBottom: true,
        })
      }
      isProgrammaticScrollingRef.current = false
    })
  }, [sessionId])

  const scheduleStickToBottom = useCallback(() => {
    if (!shouldAutoScrollRef.current) {
      setShowJumpToLatest(true)
      return
    }
    if (stickFrameRef.current !== null) return
    stickFrameRef.current = requestAnimationFrame(() => {
      stickFrameRef.current = null
      const container = scrollContainerRef.current
      if (!container || !shouldAutoScrollRef.current) return
      ignoreProgrammaticScrollUntilRef.current = performance.now() + 250
      lastAutoScrollAtRef.current = performance.now()
      setScrollToBottomWithoutLayoutRead(container, 'auto')
      ignoreProgrammaticScrollTopRef.current = container.scrollTop
      if (virtualizationEnabledRef.current) {
        setVirtualViewport((current) => current.scrollTop === SCROLL_BOTTOM_SENTINEL
          ? current
          : { scrollTop: SCROLL_BOTTOM_SENTINEL, viewportHeight: current.viewportHeight })
      }
      sessionScrollSnapshots.set(sessionId, {
        scrollTop: container.scrollTop,
        wasAtBottom: true,
      })
    })
  }, [sessionId])

  const flushMeasuredHeightVersion = useCallback(() => {
    if (!pendingMeasuredHeightsRef.current) return
    pendingMeasuredHeightsRef.current = false
    setMeasuredItemsVersion((version) => version + 1)
  }, [])

  const handleVirtualItemHeightChange = useCallback((itemKey: string, height: number) => {
    const measuredHeight = clampNumber(height, VIRTUAL_MIN_ITEM_HEIGHT, VIRTUAL_MAX_ITEM_HEIGHT)
    const previousHeight = virtualItemHeightsRef.current.get(itemKey)
    if (previousHeight !== undefined && Math.abs(previousHeight - measuredHeight) < 1) return

    virtualItemHeightsRef.current.set(itemKey, measuredHeight)

    if (typeof requestAnimationFrame === 'undefined') {
      pendingMeasuredHeightsRef.current = true
      flushMeasuredHeightVersion()
    } else if (!pendingMeasuredHeightsRef.current) {
      pendingMeasuredHeightsRef.current = true
      if (measureFlushFrameRef.current !== null) {
        cancelAnimationFrame(measureFlushFrameRef.current)
      }
      measureFlushFrameRef.current = requestAnimationFrame(() => {
        measureFlushFrameRef.current = null
        flushMeasuredHeightVersion()
      })
    }
  }, [flushMeasuredHeightVersion])

  const updateAutoScrollState = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return
    const shouldIgnoreRecentProgrammaticScroll =
      performance.now() < ignoreProgrammaticScrollUntilRef.current &&
      ignoreProgrammaticScrollTopRef.current !== null &&
      Math.abs(container.scrollTop - ignoreProgrammaticScrollTopRef.current) < 1
    if (isProgrammaticScrollingRef.current || shouldIgnoreRecentProgrammaticScroll) {
      syncVirtualViewportFromContainer(container)
      return
    }
    syncVirtualViewportFromContainer(container)
    const isAtBottom = isNearScrollBottom(container)
    shouldAutoScrollRef.current = isAtBottom
    setShowJumpToLatest(!isAtBottom)

    rememberSessionScroll(sessionId, container)
  }, [sessionId, syncVirtualViewportFromContainer])

  useLayoutEffect(() => {
    if (lastSessionIdRef.current !== sessionId) {
      const snapshot = sessionScrollSnapshots.get(sessionId)
      shouldAutoScrollRef.current = snapshot?.wasAtBottom ?? true
      lastSessionIdRef.current = sessionId
      virtualItemHeightsRef.current = sessionId
        ? getHeightsForSession(sessionId)
        : new Map<string, number>()
      virtualItemMetricCacheRef.current = sessionId
        ? getMetricsForSession(sessionId)
        : new Map<string, VirtualRenderItemMetric>()
      pendingMeasuredHeightsRef.current = false
      lastContentResizeFollowHeightRef.current = null
      if (measureFlushFrameRef.current !== null) {
        cancelAnimationFrame(measureFlushFrameRef.current)
        measureFlushFrameRef.current = null
      }
      setMeasuredItemsVersion((version) => version + 1)

      const container = scrollContainerRef.current
      if (container && snapshot && !snapshot.wasAtBottom) {
        ignoreProgrammaticScrollUntilRef.current = performance.now() + 250
        ignoreProgrammaticScrollTopRef.current = snapshot.scrollTop
        setScrollTopWithoutLayoutRead(container, snapshot.scrollTop)
        setVirtualViewport((current) => ({
          scrollTop: snapshot.scrollTop,
          viewportHeight: container.clientHeight || current.viewportHeight || VIRTUAL_DEFAULT_VIEWPORT_HEIGHT,
        }))
        setShowJumpToLatest(true)
      } else if (container) {
        ignoreProgrammaticScrollUntilRef.current = performance.now() + 250
        ignoreProgrammaticScrollTopRef.current = null
        lastAutoScrollAtRef.current = performance.now()
        shouldAutoScrollRef.current = true
        setScrollToBottomWithoutLayoutRead(container, 'auto')
        setVirtualViewport((current) => ({
          scrollTop: SCROLL_BOTTOM_SENTINEL,
          viewportHeight: container.clientHeight || current.viewportHeight || VIRTUAL_DEFAULT_VIEWPORT_HEIGHT,
        }))
        setShowJumpToLatest(false)
        sessionScrollSnapshots.set(sessionId, {
          scrollTop: container.scrollTop,
          wasAtBottom: true,
        })
      } else {
        scrollToBottom('auto')
      }
    }
  }, [sessionId, scrollToBottom])

  const tailMessage = messages[messages.length - 1] ?? null
  const tailMessageId = tailMessage?.id ?? null
  const tailMessageType = tailMessage?.type ?? null

  useEffect(() => {
    const previousTailMessageId = lastTailMessageIdBySessionRef.current.get(sessionId)
    lastTailMessageIdBySessionRef.current.set(sessionId, tailMessageId)
    if (previousTailMessageId === undefined || previousTailMessageId === tailMessageId) return

    if (tailMessageType === 'user_text') {
      scrollToBottom('auto')
    }
  }, [sessionId, scrollToBottom, tailMessageId, tailMessageType])

  useEffect(() => {
    if (!shouldAutoScrollRef.current) {
      setShowJumpToLatest(true)
      return
    }

    scrollToBottom('auto')
  }, [messages.length, sessionId, scrollToBottom])

  const handleJumpToLatest = useCallback(() => {
    scrollToBottom('auto')
  }, [scrollToBottom])

  useEffect(() => {
    const content = scrollContentRef.current
    if (!content || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver((entries) => {
      const nextHeight = entries[0]?.contentRect.height
      if (typeof nextHeight === 'number' && Number.isFinite(nextHeight)) {
        const previousFollowHeight = lastContentResizeFollowHeightRef.current
        if (
          previousFollowHeight !== null &&
          Math.abs(nextHeight - previousFollowHeight) < CONTENT_RESIZE_FOLLOW_MIN_DELTA_PX
        ) {
          return
        }
        lastContentResizeFollowHeightRef.current = nextHeight
      }
      if (!shouldFollowContentResizeRef.current) return
      if (!shouldAutoScrollRef.current) return
      scheduleStickToBottom()
    })
    observer.observe(content)

    return () => observer.disconnect()
  }, [scheduleStickToBottom])

  const { toolResultMap, childToolCallsByParent, renderItems } = useMemo(
    () => buildRenderModel(messages, activeAskUserQuestionToolUseId),
    [activeAskUserQuestionToolUseId, messages],
  )
  const toolGroupResultsRef = useRef(new Map<string, ToolGroupResults>())
  const toolGroupResults = useMemo(() => {
    const next = buildToolGroupResults(
      renderItems,
      toolResultMap,
      childToolCallsByParent,
      agentTaskNotifications,
      toolGroupResultsRef.current,
    )
    toolGroupResultsRef.current = next
    return next
  }, [agentTaskNotifications, childToolCallsByParent, renderItems, toolResultMap])
  const deferredMessages = useDeferredValue(messages)
  const branchableMessageTargets = useMemo(
    () => branchActionsDisabled
      ? new Map<string, BranchableMessageTarget>()
      : getBranchableMessageTargets(deferredMessages),
    [branchActionsDisabled, deferredMessages],
  )
  const completedTurnTargets = useMemo(
    () => getCompletedTurnTargets(deferredMessages),
    [deferredMessages],
  )
  const latestCompletedTurnId =
    completedTurnTargets.length > 0
      ? completedTurnTargets[completedTurnTargets.length - 1]?.messageId ?? null
      : null
  const turnCardsByRenderIndex = useMemo(
    () => buildTurnCardInsertionMap(renderItems, turnChangeCards),
    [renderItems, turnChangeCards],
  )
  const renderItemKeys = useMemo(
    () => renderItems.map(getRenderItemKey),
    [renderItems],
  )
  const renderItemMetrics = useMemo(
    () => renderItems.map((item, index) => {
      const key = renderItemKeys[index]!
      const signature = getRenderItemMetricSignature(item)
      const cached = virtualItemMetricCacheRef.current.get(key)
      if (cached?.signature === signature) return cached

      const metric = {
        signature,
        contentWeight: getRenderItemContentWeight(item),
        estimatedHeight: estimateRenderItemHeight(item),
      }
      virtualItemMetricCacheRef.current.set(key, metric)
      return metric
    }),
    [renderItemKeys, renderItems],
  )
  const virtualTranscriptWindow = useMemo(
    () => buildVirtualTranscriptWindow(
      renderItems,
      renderItemKeys,
      renderItemMetrics,
      virtualItemHeightsRef.current,
      virtualViewport,
      VIRTUAL_OVERSCAN_PX,
    ),
    [measuredItemsVersion, renderItemKeys, renderItemMetrics, renderItems, virtualViewport],
  )
  virtualizationEnabledRef.current = virtualTranscriptWindow.enabled

  useEffect(() => {
    const wasEnabled = previousVirtualizationEnabledRef.current
    previousVirtualizationEnabledRef.current = virtualTranscriptWindow.enabled
    const container = scrollContainerRef.current
    if (wasEnabled === false && virtualTranscriptWindow.enabled && container) {
      syncVirtualViewportFromContainer(container)
    }
  }, [syncVirtualViewportFromContainer, virtualTranscriptWindow.enabled])

  const confirmTurnCard = useMemo(
    () => turnChangeCards.find((card) => card.target.messageId === turnUndoConfirmTargetId) ?? null,
    [turnChangeCards, turnUndoConfirmTargetId],
  )

  useEffect(() => {
    const liveKeys = new Set(renderItemKeys)
    let removed = false
    for (const key of virtualItemHeightsRef.current.keys()) {
      if (!liveKeys.has(key)) {
        virtualItemHeightsRef.current.delete(key)
        removed = true
      }
    }
    for (const key of virtualItemMetricCacheRef.current.keys()) {
      if (!liveKeys.has(key)) {
        virtualItemMetricCacheRef.current.delete(key)
      }
    }
    if (removed) setMeasuredItemsVersion((version) => version + 1)
  }, [renderItemKeys])

  useEffect(() => {
    if (completedTurnTargets.length === 0 || isMemberSession) {
      setTurnChangeCards([])
      setTurnChangeLoadError(null)
      setIsLoadingTurnChangeCards(false)
      return
    }

    if (chatState !== 'idle') {
      setTurnChangeLoadError(null)
      setIsLoadingTurnChangeCards(false)
      return
    }

    let cancelled = false
    setIsLoadingTurnChangeCards(true)
    setTurnChangeLoadError(null)

    Promise.all([
      sessionsApi.getTurnCheckpoints(sessionId),
      sessionsApi.getWorkspaceStatus(sessionId).catch(() => null),
    ])
      .then(([checkpointResponse, workspaceStatus]) => {
        if (cancelled) return
        const targetByMessageId = new Map(
          completedTurnTargets.map((target) => [target.messageId, target] as const),
        )
        const targetByUserMessageIndex = new Map(
          completedTurnTargets.map((target) => [target.userMessageIndex, target] as const),
        )

        setTurnChangeCards(
          normalizeTurnCheckpoints(checkpointResponse).flatMap((checkpoint) => {
            const target =
              targetByMessageId.get(checkpoint.target.targetUserMessageId) ??
              targetByUserMessageIndex.get(checkpoint.target.userMessageIndex)
            if (!target || !checkpoint.code.available || checkpoint.code.filesChanged.length === 0) {
              return []
            }
            return [{
              target,
              checkpoint,
              workDir: checkpoint.workDir ?? workspaceStatus?.workDir ?? null,
              isLatest: target.messageId === latestCompletedTurnId,
            }]
          }),
        )
      })
      .catch((error) => {
        if (cancelled) return
        setTurnChangeCards([])
        setTurnChangeLoadError(getApiErrorMessage(error))
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingTurnChangeCards(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [chatState, completedTurnTargets, isMemberSession, latestCompletedTurnId, sessionId])

  const handleUndoCurrentTurn = useCallback(async () => {
    if (!confirmTurnCard || rewindingTurnId) return

    const target = confirmTurnCard.target
    setRewindingTurnId(target.messageId)
    setTurnActionErrors((current) => {
      if (!(target.messageId in current)) return current
      const next = { ...current }
      delete next[target.messageId]
      return next
    })

    try {
      if (chatState !== 'idle') {
        stopGeneration(sessionId)
      }

      const result = await sessionsApi.rewind(sessionId, {
        targetUserMessageId: target.messageId,
        userMessageIndex: target.userMessageIndex,
        expectedContent: target.expectedContent,
      })

      await reloadHistory(sessionId)
      queueComposerPrefill(sessionId, {
        text: target.content,
        attachments: target.attachments,
      })

      addToast({
        type: 'success',
        message: result.code.available
          ? t('chat.rewindSuccessWithCode', {
              count: result.conversation.messagesRemoved,
            })
          : t('chat.rewindSuccessConversationOnly', {
              count: result.conversation.messagesRemoved,
            }),
      })

      setTurnUndoConfirmTargetId(null)
    } catch (error) {
      setTurnActionErrors((current) => ({
        ...current,
        [target.messageId]: getApiErrorMessage(error),
      }))
      setTurnUndoConfirmTargetId(null)
    } finally {
      setRewindingTurnId(null)
    }
  }, [
    addToast,
    chatState,
    confirmTurnCard,
    queueComposerPrefill,
    reloadHistory,
    sessionId,
    rewindingTurnId,
    stopGeneration,
    t,
  ])

  const handleBranchMessage = useCallback(async (target: BranchableMessageTarget) => {
    if (branchingMessageId) return

    setBranchingMessageId(target.uiMessageId)
    try {
      const result = await branchSession(sessionId, target.transcriptMessageId)
      const title = result.title.trim() || t('sidebar.newSession')
      openSessionTab(result.sessionId, title)
      addToast({
        type: 'success',
        message: t('chat.branchSuccess', { title }),
      })
    } catch (error) {
      addToast({
        type: 'error',
        message: t('chat.branchError', { detail: getApiErrorMessage(error) }),
      })
    } finally {
      setBranchingMessageId(null)
    }
  }, [addToast, branchSession, branchingMessageId, sessionId, t])

  const branchActionByMessageId = useMemo(() => {
    if (branchableMessageTargets.size === 0) {
      return new Map<string, { label: string; loading: boolean; onBranch: () => void }>()
    }
    const result = new Map<string, { label: string; loading: boolean; onBranch: () => void }>()
    const label = t('chat.branchFromHere')
    for (const [uiMessageId, target] of branchableMessageTargets) {
      result.set(uiMessageId, {
        label,
        loading: branchingMessageId === target.uiMessageId,
        onBranch: () => { void handleBranchMessage(target) },
      })
    }
    return result
  }, [branchableMessageTargets, branchingMessageId, handleBranchMessage, t])

  const replyCopyInfoRef = useRef(new Map<string, ReplyCopyInfo>())
  const replyCopyInfoByMessageId = useMemo(() => {
    const next = collectReplyCopyInfo(deferredMessages, replyCopyInfoRef.current)
    replyCopyInfoRef.current = next
    return next
  }, [deferredMessages])
  const isCoarsePointer = useViewportQuery('(pointer: coarse)')
  const isMobileViewport = useMobileViewport()
  const contextMenuDisabled = !isDesktopRuntime() && (isCoarsePointer || isMobileViewport)

  const renderTranscriptItem = (item: RenderItem, index: number) => {
    const cardsForItem = turnCardsByRenderIndex.get(index) ?? []

    return (
      <>
        {item.kind === 'tool_group' ? (
          <ToolCallGroup
            {...toolGroupResults.get(item.id)!}
            activeThinkingId={
              activeThinkingId && item.steps.some((step) => step.id === activeThinkingId) ? activeThinkingId : null
            }
            isStreaming={
              chatState === 'tool_executing' &&
              item.toolCalls.some((tc) => !toolResultMap.has(tc.toolUseId))
            }
          />
        ) : (
          <MessageBlock
            sessionId={sessionId}
            message={item.message}
            activeThinkingId={activeThinkingId}
            agentTaskNotifications={agentTaskNotifications}
            toolResult={
              item.message.type === 'tool_use'
                ? toolResultMap.get(item.message.toolUseId) ?? null
                : null
            }
            branchAction={branchActionByMessageId.get(item.message.id)}
            replyCopyInfo={replyCopyInfoByMessageId.get(item.message.id)}
            canStartSideChat={canStartSideChat}
            contextMenuDisabled={contextMenuDisabled}
          />
        )}

        {cardsForItem.map((card) => (
          <CurrentTurnChangeCard
            key={`turn-change-${card.target.messageId}`}
            sessionId={sessionId}
            targetUserMessageId={card.checkpoint.target.targetUserMessageId}
            checkpoint={card.checkpoint}
            workDir={card.workDir}
            error={turnActionErrors[card.target.messageId] ?? null}
            isUndoing={rewindingTurnId === card.target.messageId}
            isLatest={card.isLatest}
            onUndo={() => {
              setTurnUndoConfirmTargetId(card.target.messageId)
            }}
          />
        ))}
      </>
    )
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollContainerRef}
        onScroll={updateAutoScrollState}
        className={`${CHAT_SCROLL_AREA_CLASS} flex h-full flex-col overflow-y-auto ${compact ? 'px-3 py-3 pb-5' : 'px-4 py-4'}`}
      >
        {/* The column is a flex item on purpose: WebKit (the macOS app) fills the
            "selection gaps" between fully selected blocks out to the nearest selection
            root, and a flex item is one, so a highlight stays inside the column instead
            of spanning the scroll area. Rows inside stay in block flow (margins collapse). */}
        <div
          ref={scrollContentRef}
          className={`w-full shrink-0 ${compact ? 'mx-auto max-w-full' : 'mx-auto max-w-[860px]'}`}
        >
          {virtualTranscriptWindow.enabled ? (
            <VirtualSpacer height={virtualTranscriptWindow.beforeHeight} position="top" />
          ) : null}

          {virtualTranscriptWindow.items.map(({ item, index }) => {
            const itemKey = getRenderItemKey(item)
            const content = renderTranscriptItem(item, index)

            return virtualTranscriptWindow.enabled ? (
              <MeasuredRenderItem
                key={itemKey}
                itemKey={itemKey}
                onHeightChange={handleVirtualItemHeightChange}
              >
                {content}
              </MeasuredRenderItem>
            ) : (
              <div key={itemKey} className={CHAT_RENDER_ITEM_CLASS}>
                {content}
              </div>
            )
          })}

          {virtualTranscriptWindow.enabled ? (
            <VirtualSpacer height={virtualTranscriptWindow.afterHeight} position="bottom" />
          ) : null}

          <StreamingReply sessionId={sessionId} onGrow={scheduleStickToBottom} />

          <BrowserGrantRequests sessionId={sessionId} />

          {chatState === 'compacting' && !hasCompactingDivider && (
            <CompactStatusDivider state="compacting" />
          )}

          {(chatState === 'tool_executing' || (chatState === 'thinking' && !activeThinkingId)) && (
            <StreamingIndicator sessionId={sessionId} />
          )}

          {!isLoadingTurnChangeCards && turnChangeCards.length === 0 && turnChangeLoadError && (
            <div className="mx-auto mb-5 w-full max-w-[860px] rounded-lg border border-destructive/25 bg-destructive-surface/18 px-4 py-3 text-xs text-destructive">
              {turnChangeLoadError}
            </div>
          )}

          <div />
        </div>
      </div>

      {showJumpToLatest && (
        <HintTooltip content={t('chat.jumpToLatest')}><button
          type="button"
          onClick={handleJumpToLatest}
          aria-label={t('chat.jumpToLatest')}
          className="absolute bottom-4 right-5 z-20 flex h-9 items-center gap-2 rounded-full border border-border bg-popover px-3 text-xs font-medium text-foreground shadow-popover transition-colors hover:border-primary/50 hover:bg-card"
        >
          <ArrowDown size={15} aria-hidden="true" />
          <span>{t('chat.jumpToLatest')}</span>
        </button></HintTooltip>
      )}

      <ConfirmDialog
        open={Boolean(confirmTurnCard)}
        onClose={() => {
          if (!rewindingTurnId) {
            setTurnUndoConfirmTargetId(null)
          }
        }}
        onConfirm={handleUndoCurrentTurn}
        title={confirmTurnCard?.isLatest
          ? t('chat.turnChangesLatestConfirmTitle')
          : t('chat.turnChangesHistoricalConfirmTitle')}
        body={confirmTurnCard?.isLatest
          ? t('chat.turnChangesLatestConfirmBody')
          : t('chat.turnChangesHistoricalConfirmBody')}
        confirmLabel={confirmTurnCard?.isLatest
          ? t('chat.turnChangesLatestConfirmUndo')
          : t('chat.turnChangesHistoricalConfirmUndo')}
        cancelLabel={t('common.cancel')}
        confirmVariant="destructive"
        loading={Boolean(rewindingTurnId)}
      />
    </div>
  )
}

export const MessageBlock = memo(function MessageBlock({
  sessionId,
  message,
  activeThinkingId,
  agentTaskNotifications,
  toolResult,
  branchAction,
  replyCopyInfo,
  canStartSideChat = false,
  contextMenuDisabled = false,
}: {
  sessionId: string
  message: UIMessage
  activeThinkingId: string | null
  agentTaskNotifications: Record<string, AgentTaskNotification>
  toolResult?: { content: unknown; isError: boolean } | null
  branchAction?: {
    label: string
    loading?: boolean
    onBranch: () => void
  }
  replyCopyInfo?: ReplyCopyInfo
  canStartSideChat?: boolean
  contextMenuDisabled?: boolean
}) {
  const t = useTranslation()
  const messageId = message.id
  const messageContent = message.type === 'user_text' || message.type === 'assistant_text' ? message.content : ''
  const replyCopyText = replyCopyInfo?.text
  const replyMessageId = replyCopyInfo?.replyId

  const wrapUserBubble = useCallback(
    (bubble: ReactElement) => (
      <SelectableChatMessage
        sessionId={sessionId}
        messageId={messageId}
        role="user"
        content={messageContent}
        canStartSideChat={canStartSideChat}
        contextMenuDisabled={contextMenuDisabled}
      >
        {bubble}
      </SelectableChatMessage>
    ),
    [canStartSideChat, contextMenuDisabled, messageContent, messageId, sessionId],
  )

  const wrapAssistantContent = useCallback(
    (body: ReactElement) => (
      <SelectableChatMessage
        sessionId={sessionId}
        messageId={messageId}
        replyMessageId={replyMessageId}
        role="assistant"
        content={messageContent}
        copyContent={replyCopyText}
        canStartSideChat={canStartSideChat}
        contextMenuDisabled={contextMenuDisabled}
      >
        {body}
      </SelectableChatMessage>
    ),
    [canStartSideChat, contextMenuDisabled, messageContent, messageId, replyCopyText, replyMessageId, sessionId],
  )

  switch (message.type) {
    case 'user_text':
      if (message.origin) {
        return <OriginMessageCard content={message.content} origin={message.origin} timestamp={message.timestamp} />
      }
      return (
        <UserMessage
          content={message.content}
          attachments={message.attachments}
          branchAction={branchAction}
          timestamp={message.timestamp}
          wrapBubble={wrapUserBubble}
        />
      )
    case 'assistant_text':
      return (
        <AssistantMessage
          content={message.content}
          branchAction={replyCopyInfo?.isLastInReply ? branchAction : undefined}
          replyCopyText={replyCopyInfo?.isLastInReply ? replyCopyInfo.text : undefined}
          wrapContent={wrapAssistantContent}
        />
      )
    case 'thinking':
      return <ThinkingBlock content={message.content} isActive={message.id === activeThinkingId} />
    case 'tool_use':
      if (message.toolName === CHOOSE_DESIGN_TEMPLATE_TOOL && !message.isPending) {
        return (
          <DesignTemplateChoice
            sessionId={sessionId}
            toolUseId={message.toolUseId}
            input={message.input}
            result={toolResult?.content}
          />
        )
      }
      if (message.toolName === ASK_USER_QUESTION_TOOL && !message.isPending) {
        return (
          <AskUserQuestion
            sessionId={sessionId}
            toolUseId={message.toolUseId}
            input={message.input}
            result={toolResult?.content}
          />
        )
      }
      if (message.toolName === 'ShowUI') {
        return <ShowUIBlock sessionId={sessionId} input={message.input} result={toolResult} />
      }
      return (
        <ToolCallBlock
          toolName={message.toolName}
          input={message.input}
          result={toolResult}
          isPending={message.isPending}
          partialInput={message.partialInput}
          agentTaskNotification={
            message.toolName === 'Agent'
              ? agentTaskNotifications[message.toolUseId]
              : undefined
          }
        />
      )
    case 'tool_result':
      return (
        <ToolResultBlock
          content={message.content}
          isError={message.isError}
          standalone
        />
      )
    case 'permission_request':
      return (
        <PermissionDialog
          sessionId={sessionId}
          requestId={message.requestId}
          toolName={message.toolName}
          input={message.input}
          description={message.description}
          alwaysAsks={message.alwaysAsks}
          resolution={message.resolution}
        />
      )
    case 'error': {
      const errorKey = message.code ? `error.${message.code}` as TranslationKey : null
      const errorText = errorKey ? t(errorKey) : null
      const displayMessage = (errorText && errorText !== errorKey) ? errorText : message.message
      const showRawDetail =
        Boolean(message.message) &&
        message.message.trim() !== '' &&
        message.message !== displayMessage
      return (
        <div className="mb-3 px-4 py-2.5 rounded-lg border border-destructive/20 bg-destructive-surface/28 text-sm text-destructive">
          <strong>Error:</strong> {displayMessage}
          {showRawDetail && (
            <div className="mt-1 whitespace-pre-wrap text-xs text-destructive/85">
              {message.message}
            </div>
          )}
        </div>
      )
    }
    case 'task_summary':
      return <InlineTaskSummary tasks={message.tasks} />
    case 'memory_event':
      return <MemoryEventCard message={message} />
    case 'compact_summary':
      return <CompactStatusDivider message={message} state={message.phase === 'compacting' ? 'compacting' : 'complete'} />
    case 'goal_event':
      return <GoalEventCard message={message} />
    case 'background_task':
      return <BackgroundTaskEventCard message={message} />
    case 'system':
      return (
        <div className="mb-3 text-center text-xs text-subtle-foreground">
          {message.content}
        </div>
      )
  }
})
