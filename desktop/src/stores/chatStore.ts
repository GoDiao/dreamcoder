import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { wsManager } from '../api/websocket'
import { sessionsApi } from '../api/sessions'
import { useArtifactStore } from './artifactStore'
import { useTeamStore } from './teamStore'
import { useKanbanStore } from './kanbanStore'
import { useSessionStore } from './sessionStore'
import { getSessionTasks, useCLITaskStore } from './cliTaskStore'
import { useSessionRuntimeStore } from './sessionRuntimeStore'
import { randomUUID } from '../lib/uuid'
import { isInlineQuestionTool } from '../lib/inlineQuestionTools'
import { useTabStore } from './tabStore'
import { randomSpinnerVerb } from '../config/spinnerVerbs'
import { notifyDesktop } from '../lib/desktopNotifications'
import { t } from '../i18n'
import { deriveSessionTitle, isPlaceholderSessionTitle } from '../lib/sessionTitle'
import type { ComposerAttachment } from '../lib/composerAttachments'
import { formatAttachmentMention } from '@protocol'
import { isEffortLevel, type PermissionMode } from '../types/settings'
import type { RuntimeSelection } from '../types/runtime'
import type {
  ActiveGoalState,
  AgentTaskNotification,
  ApiRetryState,
  AttachmentRef,
  BackgroundAgentTask,
  ChatState,
  UIAttachment,
  UIMessage,
  PermissionResolution,
  ServerMessage,
  SessionState,
  TokenUsage,
} from '../types/chat'

type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting'
type ToolCall = Extract<UIMessage, { type: 'tool_use' }>
type CompactSummaryMessage = Extract<UIMessage, { type: 'compact_summary' }>

export type ComposerDraftState = {
  input: string
  attachments: ComposerAttachment[]
}

export type ComposerReferenceInsertion = {
  text: string
  reference?: {
    kind: 'file'
    path: string
    absolutePath?: string
    name: string
    isDirectory?: boolean
  }
  nonce: number
}

export type PerSessionState = {
  messages: UIMessage[]
  chatState: ChatState
  connectionState: ConnectionState
  streamingText: string
  streamingToolInput: string
  activeToolUseId: string | null
  activeToolName: string | null
  activeThinkingId: string | null
  pendingPermission: {
    denialDraft?: string
    requestId: string
    toolName: string
    toolUseId?: string
    input: unknown
    description?: string
  } | null
  tokenUsage: TokenUsage
  statusVerb: string
  apiRetry?: ApiRetryState | null
  slashCommands: Array<{ name: string; description: string; argumentHint?: string }>
  agentTaskNotifications: Record<string, AgentTaskNotification>
  backgroundAgentTasks?: Record<string, BackgroundAgentTask>
  activeGoal?: ActiveGoalState | null
  composerPrefill?: {
    text: string
    attachments?: UIAttachment[]
    nonce: number
  } | null
  composerInsertion?: ComposerReferenceInsertion | null
  composerDraft?: ComposerDraftState | null
  permissionMode?: PermissionMode
  mirror?: SessionState | null
}

const DEFAULT_SESSION_STATE: PerSessionState = {
  messages: [],
  chatState: 'idle',
  connectionState: 'disconnected',
  streamingText: '',
  streamingToolInput: '',
  activeToolUseId: null,
  activeToolName: null,
  activeThinkingId: null,
  pendingPermission: null,
  tokenUsage: { input_tokens: 0, output_tokens: 0 },
  statusVerb: '',
  apiRetry: null,
  slashCommands: [],
  agentTaskNotifications: {},
  backgroundAgentTasks: {},
  activeGoal: null,
  composerPrefill: null,
  composerInsertion: null,
  composerDraft: null,
}

function createDefaultSessionState(): PerSessionState {
  return { ...DEFAULT_SESSION_STATE, messages: [], tokenUsage: { input_tokens: 0, output_tokens: 0 } }
}

type ChatStore = {
  sessions: Record<string, PerSessionState>

  getSession: (sessionId: string) => PerSessionState
  connectToSession: (sessionId: string, options?: { prewarm?: boolean }) => void
  prewarmSession: (sessionId: string) => void
  disconnectSession: (sessionId: string) => void
  sendMessage: (
    sessionId: string,
    content: string,
    attachments?: AttachmentRef[],
    options?: { displayContent?: string; displayAttachments?: Array<AttachmentRef | UIAttachment>; title?: string },
  ) => void
  setDenialDraft: (sessionId: string, requestId: string, value: string) => void
  respondToPermission: (
    sessionId: string,
    requestId: string,
    allowed: boolean,
    options?: {
      rule?: string
      reason?: string
      updatedInput?: Record<string, unknown>
    },
  ) => void
  setSessionRuntime: (sessionId: string, selection: RuntimeSelection) => void
  setSessionPermissionMode: (sessionId: string, mode: PermissionMode) => void
  stopGeneration: (sessionId: string) => void
  cancelQueuedMessage: (sessionId: string, id: string) => void
  sendQueuedNow: (sessionId: string) => void
  loadHistory: (sessionId: string) => Promise<void>
  reloadHistory: (sessionId: string) => Promise<void>
  queueComposerPrefill: (
    sessionId: string,
    prefill: { text: string; attachments?: UIAttachment[] },
  ) => void
  queueComposerInsertion: (
    sessionId: string,
    insertion: Omit<ComposerReferenceInsertion, 'nonce'>,
  ) => void
  clearComposerInsertion: (sessionId: string, nonce?: number) => void
  setComposerDraft: (sessionId: string, draft: ComposerDraftState) => void
  clearComposerDraft: (sessionId: string) => void
  clearMessages: (sessionId: string) => void
  handleServerMessage: (sessionId: string, msg: ServerMessage) => void
}

const REFRESH_ON_RESULT: Record<string, () => Promise<unknown>> = {
  StartSession: () => Promise.all([useSessionStore.getState().fetchSessions(), useKanbanStore.getState().refreshAll()]),
  KanbanCreate: () => useKanbanStore.getState().refreshAll(),
}
const TASK_TOOL_NAMES = new Set(['TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList', 'TodoWrite'])
const TASK_STOP_TOOL_NAMES = new Set(['TaskStop', 'KillShell'])
const MAX_MESSAGES = 5000

function trimMessages(messages: UIMessage[], max: number = MAX_MESSAGES): UIMessage[] {
  if (messages.length <= max) return messages
  const trimCount = messages.length - max
  const keepHead = messages[0]?.type === 'system' ? 1 : 0
  return messages.slice(trimCount + keepHead)
}

function appendMessage(messages: UIMessage[], msg: UIMessage): UIMessage[] {
  return trimMessages([...messages, msg])
}

function insertBeforePendingPrompt(messages: UIMessage[], msg: UIMessage): UIMessage[] {
  const last = messages[messages.length - 1]
  if (last?.type !== 'user_text' || last.origin) return appendMessage(messages, msg)
  return trimMessages([...messages.slice(0, -1), msg, last])
}
const pendingTaskToolUseIdsBySession = new Map<string, Set<string>>()

function addPendingTaskToolUseId(sessionId: string, toolUseId: string): void {
  const ids = pendingTaskToolUseIdsBySession.get(sessionId) ?? new Set<string>()
  ids.add(toolUseId)
  pendingTaskToolUseIdsBySession.set(sessionId, ids)
}

function consumePendingTaskToolUseId(sessionId: string, toolUseId: string): boolean {
  const ids = pendingTaskToolUseIdsBySession.get(sessionId)
  if (!ids?.has(toolUseId)) return false
  ids.delete(toolUseId)
  if (ids.size === 0) pendingTaskToolUseIdsBySession.delete(sessionId)
  return true
}

const pendingRefreshToolUseIds = new Map<string, string>()

function clearPendingTaskToolUseIds(sessionId: string): void {
  pendingTaskToolUseIdsBySession.delete(sessionId)
}

const AGENT_COMPLETION_NOTIFICATION_PREVIEW_CHARS = 160

let msgCounter = 0
const nextId = () => `msg-${++msgCounter}-${Date.now()}`

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function readJsonStringLiteral(source: string, quoteIndex: number): string | undefined {
  if (source[quoteIndex] !== '"') return undefined
  let value = ''
  for (let index = quoteIndex + 1; index < source.length; index += 1) {
    const char = source[index]
    if (char === '\\') {
      const escaped = source[index + 1]
      if (escaped === undefined) return undefined
      value += char + escaped
      index += 1
      continue
    }
    if (char === '"') {
      try {
        return JSON.parse(`"${value}"`) as string
      } catch {
        return value
      }
    }
    value += char
  }
  return undefined
}

function extractPartialJsonStringField(source: string, field: string): string | undefined {
  const key = `"${field}"`
  const keyIndex = source.indexOf(key)
  if (keyIndex < 0) return undefined
  const colonIndex = source.indexOf(':', keyIndex + key.length)
  if (colonIndex < 0) return undefined

  let valueIndex = colonIndex + 1
  while (valueIndex < source.length && /\s/.test(source[valueIndex] ?? '')) {
    valueIndex += 1
  }
  return readJsonStringLiteral(source, valueIndex)
}

function buildPartialToolInputPreview(
  partialInput: string,
  previousInput: unknown,
): Record<string, unknown> {
  const previous = isRecord(previousInput) ? previousInput : {}
  const preview: Record<string, unknown> = { ...previous }
  for (const field of ['file_path', 'filePath', 'path', 'command', 'pattern', 'url', 'query', 'description']) {
    const value = extractPartialJsonStringField(partialInput, field)
    if (value !== undefined) {
      preview[field] = value
    }
  }
  return preview
}

function upsertToolUseMessage(
  messages: UIMessage[],
  toolUseId: string,
  build: (existing?: ToolCall) => ToolCall,
): UIMessage[] {
  const existingIndex = messages.findIndex(
    (message): message is ToolCall =>
      message.type === 'tool_use' && message.toolUseId === toolUseId,
  )
  if (existingIndex < 0) {
    return appendMessage(messages, build())
  }

  const next = [...messages]
  next[existingIndex] = build(messages[existingIndex] as ToolCall)
  return next
}

const STREAM_FLUSH_MS = 50

type DeltaBuffer = {
  append: (sessionId: string, text: string) => void
  consume: (sessionId: string) => string
  clear: (sessionId: string) => void
  flush: (sessionId: string) => void
  schedule: (sessionId: string) => void
}

function createDeltaBuffer(onFlush: (sessionId: string, text: string) => void): DeltaBuffer {
  const pendingBySession = new Map<string, string>()
  const timerBySession = new Map<string, ReturnType<typeof setTimeout>>()

  const stopTimer = (sessionId: string): void => {
    const timer = timerBySession.get(sessionId)
    if (!timer) return
    clearTimeout(timer)
    timerBySession.delete(sessionId)
  }

  const consume = (sessionId: string): string => {
    stopTimer(sessionId)
    const text = pendingBySession.get(sessionId) ?? ''
    pendingBySession.delete(sessionId)
    return text
  }

  const flush = (sessionId: string): void => {
    const text = consume(sessionId)
    if (text) onFlush(sessionId, text)
  }

  return {
    append: (sessionId, text) => {
      pendingBySession.set(sessionId, `${pendingBySession.get(sessionId) ?? ''}${text}`)
    },
    consume,
    clear: (sessionId) => {
      stopTimer(sessionId)
      pendingBySession.delete(sessionId)
    },
    flush,
    schedule: (sessionId) => {
      if (timerBySession.has(sessionId)) return
      const timer = setTimeout(() => {
        timerBySession.delete(sessionId)
        flush(sessionId)
      }, STREAM_FLUSH_MS)
      timerBySession.set(sessionId, timer)
    },
  }
}

const textDeltaBuffer = createDeltaBuffer((sessionId, text) => {
  useChatStore.setState((s) => ({
    sessions: updateSessionIn(s.sessions, sessionId, (session) => ({
      streamingText: session.streamingText + text,
    })),
  }))
})

const toolInputDeltaBuffer = createDeltaBuffer((sessionId, text) => {
  useChatStore.setState((s) => ({
    sessions: updateSessionIn(s.sessions, sessionId, (session) => {
      const partialInput = session.streamingToolInput + text
      const activeToolUseId = session.activeToolUseId
      return {
        streamingToolInput: partialInput,
        ...(activeToolUseId
          ? {
              messages: upsertToolUseMessage(session.messages, activeToolUseId, (existing) => {
                const toolName = existing?.toolName ?? session.activeToolName ?? 'unknown'
                return {
                  id: existing?.id ?? nextId(),
                  type: 'tool_use',
                  toolName,
                  toolUseId: activeToolUseId,
                  input: buildPartialToolInputPreview(partialInput, existing?.input),
                  timestamp: existing?.timestamp ?? Date.now(),
                  parentToolUseId: existing?.parentToolUseId,
                  isPending: true,
                  partialInput,
                }
              }),
            }
          : {}),
      }
    }),
  }))
})

const thinkingDeltaBuffer = createDeltaBuffer((sessionId, text) => {
  const timestamp = Date.now()
  useChatStore.setState((s) => ({
    sessions: updateSessionIn(s.sessions, sessionId, (session) => {
      const pendingText = `${session.streamingText}${textDeltaBuffer.consume(sessionId)}`
      const base = pendingText.trim()
        ? appendAssistantTextMessage(session.messages, pendingText, timestamp)
        : session.messages
      const merged = mergeThinkingIntoMessages(base, text, timestamp)
      return {
        messages: merged.messages,
        chatState: 'thinking',
        activeThinkingId: merged.activeThinkingId,
        streamingText: '',
      }
    }),
  }))
})

function mergeThinkingIntoMessages(
  messages: UIMessage[],
  content: string,
  timestamp: number,
): { messages: UIMessage[]; activeThinkingId: string } {
  const last = messages[messages.length - 1]
  if (last && last.type === 'thinking') {
    const updated = [...messages]
    updated[updated.length - 1] = { ...last, content: last.content + content }
    return { messages: updated, activeThinkingId: last.id }
  }
  const id = nextId()
  return {
    messages: appendMessage(messages, { id, type: 'thinking', content, timestamp }),
    activeThinkingId: id,
  }
}

function appendAssistantTextMessage(
  messages: UIMessage[],
  content: string,
  timestamp: number,
  model?: string,
  transcriptMessageId?: string,
): UIMessage[] {
  const trimmedContent = content.trim()
  if (!trimmedContent) return messages

  const last = messages[messages.length - 1]
  if (
    last?.type === 'assistant_text' &&
    last.transcriptMessageId &&
    !transcriptMessageId &&
    last.content.trim().includes(trimmedContent)
  ) {
    return messages
  }

  const canMergeIntoLast =
    last?.type === 'assistant_text' &&
    (
      transcriptMessageId
        ? last.transcriptMessageId === transcriptMessageId
        : !last.transcriptMessageId
    )
  if (canMergeIntoLast) {
    const merged: UIMessage = {
      ...last,
      content: last.content + content,
      ...(model ?? last.model ? { model: model ?? last.model } : {}),
      ...(transcriptMessageId ?? last.transcriptMessageId
        ? { transcriptMessageId: transcriptMessageId ?? last.transcriptMessageId }
        : {}),
    }
    return [...messages.slice(0, -1), merged]
  }

  return appendMessage(messages, {
    id: nextId(),
    type: 'assistant_text',
    content,
    timestamp,
    ...(transcriptMessageId ? { transcriptMessageId } : {}),
    ...(model ? { model } : {}),
  })
}

function appendOrUpdateTailCompactSummary(
  messages: UIMessage[],
  update: Partial<Omit<CompactSummaryMessage, 'id' | 'type' | 'timestamp'>>,
  timestamp: number,
): UIMessage[] {
  const existingIndex = messages.length - 1
  const existingMessage = messages[existingIndex]
  if (existingMessage?.type === 'compact_summary') {
    const existing = existingMessage
    const next: CompactSummaryMessage = {
      ...existing,
      ...update,
      title: update.title ?? existing.title,
      timestamp: existing.timestamp,
    }
    return [
      ...messages.slice(0, existingIndex),
      next,
      ...messages.slice(existingIndex + 1),
    ]
  }

  return appendMessage(messages, {
    id: nextId(),
    type: 'compact_summary',
    title: update.title ?? 'Context compacted',
    ...update,
    timestamp,
  })
}

function dropTailCompactingCompactSummary(messages: UIMessage[]): UIMessage[] {
  const tail = messages[messages.length - 1]
  if (tail?.type === 'compact_summary' && tail.phase === 'compacting') {
    return messages.slice(0, -1)
  }
  return messages
}

function upsertBackgroundTaskMessage(
  messages: UIMessage[],
  task: BackgroundAgentTask,
  timestamp: number,
): UIMessage[] {
  const isSameTaskMessage = (message: UIMessage) =>
    message.type === 'background_task' &&
    (message.task.taskId === task.taskId ||
      (task.toolUseId && message.task.toolUseId === task.toolUseId))

  if (isAgentBackgroundTask(task)) {
    return messages.filter((message) => !isSameTaskMessage(message))
  }

  const existingIndex = messages.findIndex((message) =>
    isSameTaskMessage(message))
  if (existingIndex === -1) {
    return appendMessage(messages, {
      id: `background-task-${task.taskId}`,
      type: 'background_task',
      task,
      timestamp,
    })
  }

  return messages.map((message, index) =>
    index === existingIndex && message.type === 'background_task'
      ? { ...message, task: { ...message.task, ...task }, timestamp: message.timestamp || timestamp }
      : message)
}

function mergeBackgroundTaskMessages(
  messages: UIMessage[],
  tasks: Record<string, BackgroundAgentTask>,
): UIMessage[] {
  const merged = Object.values(tasks).reduce(
    (current, task) => upsertBackgroundTaskMessage(current, task, task.updatedAt),
    messages,
  )
  return [...merged].sort((a, b) => a.timestamp - b.timestamp)
}

function isAgentBackgroundTask(task: Pick<BackgroundAgentTask, 'taskType' | 'summary'>): boolean {
  if (task.taskType === 'local_agent' || task.taskType === 'remote_agent') {
    return true
  }
  return /^Agent (?:(?:"[^"]+" )?(completed|was stopped)|(?:"[^"]+" )?failed(?::|$))/.test(
    task.summary ?? '',
  )
}

type HistoryKey = string

function historyKeys(message: UIMessage): HistoryKey[] {
  switch (message.type) {
    case 'user_text':
    case 'assistant_text':
      return message.transcriptMessageId ? [`${message.type}:${message.transcriptMessageId}`] : []
    case 'tool_use':
      return message.toolUseId ? [`tool_use:${message.toolUseId}`] : []
    case 'tool_result':
      return message.toolUseId ? [`tool_result:${message.toolUseId}`] : []
    case 'permission_request':
      return [`permission_request:${message.requestId}`]
    default:
      return [`id:${message.id}`]
  }
}

function mergeHistoryWithLiveMessages(history: UIMessage[], live: UIMessage[]): UIMessage[] {
  const known = new Set(history.flatMap(historyKeys))
  const additions = live.filter((message) => {
    const keys = historyKeys(message)
    if (keys.some((key) => known.has(key))) return false
    for (const key of keys) known.add(key)
    return true
  })
  return additions.length > 0 ? [...history, ...additions] : history
}

const liveStartBySession = new Map<string, number>()

const STREAMED_REPLY_TYPES = new Set<UIMessage['type']>(['assistant_text', 'thinking', 'tool_use'])

function dropRetractedReply(messages: UIMessage[]): UIMessage[] {
  const replyStart = messages.findLastIndex((message) => message.type === 'user_text' || message.type === 'tool_result') + 1
  const kept = messages.filter((message, index) =>
    index < replyStart ||
    !STREAMED_REPLY_TYPES.has(message.type) ||
    (message.type === 'tool_use' && !!message.parentToolUseId),
  )
  return kept.length === messages.length ? messages : kept
}

function tagLatestAssistantText(messages: UIMessage[], pendingText: string, id: string, timestamp: number): UIMessage[] {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!
    if (message.type === 'user_text') break
    if (message.type === 'assistant_text' && message.transcriptMessageId === id) {
      if (!pendingText) return messages
      const next = [...messages]
      next[index] = { ...message, content: message.content + pendingText }
      return next
    }
    if (message.type === 'assistant_text' && !message.transcriptMessageId) {
      const next = [...messages]
      next[index] = { ...message, content: message.content + pendingText, transcriptMessageId: id }
      return next
    }
  }
  if (!pendingText.trim()) return messages
  return appendMessage(messages, { id: nextId(), type: 'assistant_text', content: pendingText, timestamp, transcriptMessageId: id })
}

function displayedPermissionMode(state: SessionState): PermissionMode {
  return state.permission.desired as PermissionMode
}

function chatStateFromMirror(state: SessionState): ChatState {
  if (state.turn.phase === 'idle') return 'idle'
  if (state.turn.phase === 'awaiting_permission') return 'permission_pending'
  switch (state.turn.activity) {
    case 'streaming':
      return 'streaming'
    case 'tool':
      return 'tool_executing'
    case 'compacting':
      return 'compacting'
    default:
      return 'thinking'
  }
}

function specialStatusVerb(state: SessionState | null | undefined): string {
  if (!state) return ''
  if (state.process.detail === 'creating_worktree') return 'Creating worktree'
  if (state.turn.phase !== 'idle' && state.turn.activity === 'compacting') return 'Compacting conversation'
  if (state.turn.phase !== 'idle' && state.turn.activity === 'tool') return backgroundTaskVerb(state)
  return ''
}

function backgroundTaskVerb(state: SessionState): string {
  const startedAt = state.turn.phase === 'idle' ? undefined : state.turn.startedAt
  let latest: SessionState['backgroundTasks'][number] | undefined
  for (const task of state.backgroundTasks) {
    if (task.status !== 'running') continue
    if (startedAt !== undefined && task.updatedAt < startedAt) continue
    if (!latest || task.updatedAt >= latest.updatedAt) latest = task
  }
  if (!latest) return ''
  return latest.description || latest.summary || 'Task in progress'
}

function normalizeNotificationPreview(content: string): string {
  return content
    .replace(/```[\s\S]*?```/g, ' code block ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~>#-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function buildAgentCompletionNotification(
  sessionId: string,
  messages: UIMessage[],
  text: string,
): { title: string; body: string; dedupeKey: string } | null {
  const preview = normalizeNotificationPreview(text)
  if (!preview) return null

  const lastAssistant = [...messages].reverse().find((message) => message.type === 'assistant_text')
  const suffix = preview.length > AGENT_COMPLETION_NOTIFICATION_PREVIEW_CHARS ? '...' : ''
  return {
    title: t('notifications.agentCompleted.title'),
    body: preview.slice(0, AGENT_COMPLETION_NOTIFICATION_PREVIEW_CHARS) + suffix,
    dedupeKey: `agent-completion:${sessionId}:${lastAssistant?.id ?? Date.now()}`,
  }
}

const SILENT_PERMISSION_ERROR_CODES = new Set(['PERMISSION_ALREADY_RESOLVED', 'PERMISSION_REQUEST_EXPIRED'])

function hasPermissionRequestMessage(messages: UIMessage[], requestId: string): boolean {
  return messages.some((message) => message.type === 'permission_request' && message.requestId === requestId)
}

function resolvePermissionRequestMessage(
  messages: UIMessage[],
  requestId: string,
  resolution: PermissionResolution,
  authoritative = false,
): UIMessage[] {
  let changed = false
  const next = messages.map((message) => {
    if (message.type !== 'permission_request' || message.requestId !== requestId) return message
    if (message.resolution && (!authoritative || message.resolution.outcome === resolution.outcome)) {
      return message
    }
    changed = true
    return { ...message, resolution }
  })
  return changed ? next : messages
}

function updateSessionIn(
  sessions: Record<string, PerSessionState>,
  sessionId: string,
  updater: (s: PerSessionState) => Partial<PerSessionState>,
): Record<string, PerSessionState> {
  const session = sessions[sessionId]
  if (!session) return sessions
  return { ...sessions, [sessionId]: { ...session, ...updater(session) } }
}

type SlashCommandState = PerSessionState['slashCommands'][number]

function normalizeSlashCommand(command: unknown): SlashCommandState | null {
  if (!command || typeof command !== 'object') return null
  const candidate = command as { name?: unknown; description?: unknown; argumentHint?: unknown }
  if (typeof candidate.name !== 'string' || !candidate.name) return null
  return {
    name: candidate.name,
    description: typeof candidate.description === 'string' ? candidate.description : '',
    ...(typeof candidate.argumentHint === 'string' && candidate.argumentHint
      ? { argumentHint: candidate.argumentHint }
      : {}),
  }
}

function normalizeSlashCommandList(commands: ReadonlyArray<unknown>): SlashCommandState[] {
  return commands
    .map(normalizeSlashCommand)
    .filter((command): command is SlashCommandState => command !== null)
}

function mergeSlashCommandUpdates(
  current: ReadonlyArray<SlashCommandState>,
  incoming: ReadonlyArray<SlashCommandState>,
): SlashCommandState[] {
  const merged = new Map<string, SlashCommandState>()
  for (const command of current) {
    if (command.name) merged.set(command.name, command)
  }
  for (const command of incoming) {
    if (command.name) merged.set(command.name, command)
  }
  return [...merged.values()]
}

async function fetchAndMapSessionHistory(sessionId: string) {
  const t0 = performance.now()
  const transcript = await sessionsApi.getTranscript(sessionId)
  console.log(`[mem] loadHistory:fetched ${transcript.items.length} items in ${(performance.now()-t0).toFixed(0)}ms`)
  const uiMessages = transcript.items
  const restoredNotifications = transcript.agentNotifications
  return {
    uiMessages,
    activeGoal: deriveActiveGoalFromMessages(uiMessages),
    restoredNotifications,
    restoredBackgroundTasks: backgroundTaskRecordFromNotifications(Object.values(restoredNotifications)),
    lastTodos: transcript.lastTodos,
    hasMessagesAfterTaskCompletion: transcript.hasMessagesAfterTaskCompletion,
  }
}

const prewarmPending = new Set<string>()
const reconnectingSessions = new Set<string>()
const reloadAtTurnEnd = new Set<string>()

function reloadHistoryFromHere(sessionId: string) {
  liveStartBySession.set(sessionId, useChatStore.getState().sessions[sessionId]?.messages.length ?? 0)
  void useChatStore.getState().loadHistory(sessionId)
}

function migrateLocalRuntimeSelection(sessionId: string, state: SessionState) {
  const runtimeStore = useSessionRuntimeStore.getState()
  const local = runtimeStore.selections[sessionId]
  if (!local) return
  runtimeStore.clearSelection(sessionId)
  if (state.runtime.desired === null) wsManager.send(sessionId, runtimeConfigMessage(local))
}

export function sessionRuntimeSelection(session: PerSessionState | undefined): RuntimeSelection | undefined {
  const desired = session?.mirror?.runtime.desired
  if (!desired) return undefined
  return {
    providerId: desired.providerId,
    modelId: desired.modelId,
    ...(isEffortLevel(desired.effort) ? { effort: desired.effort } : {}),
  }
}

export function useSessionField<K extends keyof PerSessionState>(
  sessionId: string | null | undefined,
  key: K,
): PerSessionState[K] | undefined {
  return useChatStore((state) => (sessionId ? state.sessions[sessionId]?.[key] : undefined))
}

export function useBrowserActivityTabId(sessionId: string | null | undefined): string | null {
  return useChatStore((state) => (sessionId ? state.sessions[sessionId]?.mirror?.browserActivity?.tabId ?? null : null))
}

export function useSessionRuntimeSelection(sessionId: string | null | undefined): RuntimeSelection | undefined {
  return useChatStore(useShallow((state) => (sessionId ? sessionRuntimeSelection(state.sessions[sessionId]) : undefined)))
}

function runtimeConfigMessage(selection: RuntimeSelection) {
  return {
    type: 'set_runtime_config' as const,
    providerId: selection.providerId,
    modelId: selection.modelId,
    ...(selection.effort ? { effort: selection.effort } : {}),
  }
}

export const useChatStore = create<ChatStore>((set, get) => ({
  sessions: {},

  getSession: (sessionId) => get().sessions[sessionId] ?? createDefaultSessionState(),

  connectToSession: (sessionId, { prewarm = true } = {}) => {
    void useCLITaskStore.getState().fetchSessionTasks(sessionId)

    const existing = get().sessions[sessionId]
    if (existing && existing.connectionState !== 'disconnected') return

    set((s) => ({
      sessions: {
        ...s.sessions,
        [sessionId]: {
          ...createDefaultSessionState(),
          connectionState: 'connecting',
          messages: existing?.messages ?? [],
          activeGoal: existing?.activeGoal ?? null,
          composerDraft: existing?.composerDraft ?? null,
          permissionMode: existing?.permissionMode,
          mirror: null,
        },
      },
    }))
    liveStartBySession.set(sessionId, existing?.messages.length ?? 0)

    wsManager.clearHandlers(sessionId)
    wsManager.connect(sessionId)
    wsManager.onMessage(sessionId, (msg) => {
      if (msg.type === 'connected') {
        set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, () => ({ connectionState: 'connected' })) }))
      }
      get().handleServerMessage(sessionId, msg)
    })

    if (prewarm) prewarmPending.add(sessionId)

    get().loadHistory(sessionId)
    console.log('[mem] connectToSession:loadHistory-called')
    sessionsApi.getSlashCommands(sessionId)
      .then(({ commands }) => {
        if (get().sessions[sessionId]) {
          set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, () => ({ slashCommands: commands })) }))
        }
      })
      .catch(() => {
        if (get().sessions[sessionId]) {
          set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, () => ({ slashCommands: [] })) }))
        }
      })
  },

  prewarmSession: (sessionId) => {
    if (get().sessions[sessionId]?.mirror) wsManager.send(sessionId, { type: 'prewarm_session' })
    else prewarmPending.add(sessionId)
  },

  disconnectSession: (sessionId) => {
    prewarmPending.delete(sessionId)
    reconnectingSessions.delete(sessionId)
    reloadAtTurnEnd.delete(sessionId)
    const bufferedText = textDeltaBuffer.consume(sessionId)
    if (bufferedText) {
      set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, (sess) => ({ streamingText: sess.streamingText + bufferedText })) }))
    }
    thinkingDeltaBuffer.flush(sessionId)
    toolInputDeltaBuffer.clear(sessionId)
    clearPendingTaskToolUseIds(sessionId)
    useCLITaskStore.getState().clearTasks(sessionId)
    wsManager.disconnect(sessionId)
    set((s) => {
      const { [sessionId]: _, ...rest } = s.sessions
      return { sessions: rest }
    })
  },

  sendMessage: (sessionId, content, attachments, options) => {
    const userFacingContent = options?.displayContent !== undefined
      ? options.displayContent.trim()
      : content.trim()
    const modelFacingContent = buildModelContent(content, attachments)
    const isMemberSession = !!useTeamStore.getState().getMemberBySessionId(sessionId)
    const visibleAttachments = options?.displayAttachments ?? attachments
    const uiAttachments: UIAttachment[] | undefined =
      visibleAttachments && visibleAttachments.length > 0
        ? visibleAttachments.map((a) => ({
            type: a.type,
            name: a.name || a.path || a.mimeType || a.type,
            path: a.path,
            data: a.data,
            mimeType: a.mimeType,
            lineStart: a.lineStart,
            lineEnd: a.lineEnd,
            note: a.note,
            quote: a.quote,
          }))
        : undefined

    const existingSession = get().sessions[sessionId]
    if (!isMemberSession && existingSession && isTurnRunning(existingSession) && !userFacingContent.startsWith('/') && !content.trim().startsWith('/')) {
      wsManager.send(sessionId, { type: 'user_message', content, attachments, id: randomUUID() })
      return
    }

    const taskStore = useCLITaskStore.getState()
    const sessionTasks = getSessionTasks(taskStore, sessionId).tasks
    const allTasksDone = sessionTasks.length > 0 && sessionTasks.every((t) => t.status === 'completed')
    const completedTaskSummary = allTasksDone
      ? sessionTasks.map((t) => ({ id: t.id, subject: t.subject, status: t.status, activeForm: t.activeForm }))
      : []

    if (!isMemberSession && allTasksDone) {
      void taskStore.resetCompletedTasks(sessionId)
    }

    if (!isMemberSession) {
      updateOptimisticSessionTitle(sessionId, options?.title ?? userFacingContent)
    }

    const messageId = isMemberSession ? undefined : randomUUID()

    thinkingDeltaBuffer.flush(sessionId)

    set((s) => {
      const session = s.sessions[sessionId] ?? createDefaultSessionState()
      const bufferedDelta = textDeltaBuffer.consume(sessionId)
      const pendingAssistantText = `${session.streamingText}${bufferedDelta}`

      const newMessages = pendingAssistantText.trim()
        ? appendAssistantTextMessage(session.messages, pendingAssistantText, Date.now())
        : [...session.messages]
      if (!isMemberSession && allTasksDone) {
        newMessages.push({
          id: nextId(),
          type: 'task_summary',
          tasks: completedTaskSummary,
          timestamp: Date.now(),
        })
      }
      newMessages.push({
        id: nextId(),
        type: 'user_text',
        content: userFacingContent,
        ...(userFacingContent !== modelFacingContent ? { modelContent: modelFacingContent } : {}),
        ...(messageId ? { transcriptMessageId: messageId } : {}),
        attachments: isMemberSession ? undefined : uiAttachments,
        timestamp: Date.now(),
        ...(isMemberSession ? { pending: true } : {}),
      })

      return {
        sessions: {
          ...s.sessions,
          [sessionId]: {
            ...session,
            messages: newMessages,
            chatState: 'thinking',
            streamingText: '',
            statusVerb: isMemberSession ? '' : randomSpinnerVerb(),
            apiRetry: null,
            connectionState: isMemberSession ? 'connected' : session.connectionState,
          },
        },
      }
    })

    if (isMemberSession) {
      void useTeamStore.getState().sendMessageToMember(sessionId, userFacingContent)
        .catch((err) => {
          set((s) => ({
            sessions: updateSessionIn(s.sessions, sessionId, (session) => ({
              chatState: 'idle',
              messages: [
                ...session.messages,
                {
                  id: nextId(),
                  type: 'error',
                  message: err instanceof Error ? err.message : String(err),
                  code: 'TEAM_MEMBER_MESSAGE_FAILED',
                  timestamp: Date.now(),
                },
              ],
            })),
          }))
        })
      return
    }

    wsManager.send(sessionId, { type: 'user_message', content, attachments, id: messageId, ...(options?.title && { title: options.title }) })
  },

  cancelQueuedMessage: (sessionId, id) => {
    wsManager.send(sessionId, { type: 'cancel_queued_message', id })
  },

  sendQueuedNow: (sessionId) => {
    wsManager.send(sessionId, { type: 'send_queued_now' })
  },

  setDenialDraft: (sessionId, requestId, value) => {
    set((state) => {
      const session = state.sessions[sessionId]
      const pending = session?.pendingPermission
      if (!pending || pending.requestId !== requestId) return state
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: { ...session, pendingPermission: { ...pending, denialDraft: value } },
        },
      }
    })
  },

  respondToPermission: (sessionId, requestId, allowed, options) => {
    wsManager.send(sessionId, {
      type: 'permission_response',
      requestId,
      allowed,
      ...(options?.reason ? { reason: options.reason } : {}),
      ...(options?.rule ? { rule: options.rule } : {}),
      ...(options?.updatedInput ? { updatedInput: options.updatedInput } : {}),
    })
    set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, (session) => ({
      pendingPermission: null,
      chatState: allowed ? 'tool_executing' : 'idle',
      messages: resolvePermissionRequestMessage(session.messages, requestId, {
        outcome: allowed ? 'allowed' : 'denied',
        remote: false,
      }),
    })) }))
  },

  setSessionRuntime: (sessionId, selection) => {
    wsManager.send(sessionId, runtimeConfigMessage(selection))
  },

  setSessionPermissionMode: (sessionId, mode) => {
    if (!get().sessions[sessionId]) return
    set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, () => ({ permissionMode: mode })) }))
    wsManager.send(sessionId, { type: 'set_permission_mode', mode })
  },

  stopGeneration: (sessionId) => {
    wsManager.send(sessionId, { type: 'stop_generation' })
    const bufferedText = textDeltaBuffer.consume(sessionId)
    if (bufferedText) {
      set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, (sess) => ({ streamingText: sess.streamingText + bufferedText })) }))
    }
    thinkingDeltaBuffer.flush(sessionId)
    toolInputDeltaBuffer.clear(sessionId)
    set((s) => {
      const session = s.sessions[sessionId]
      if (!session) return s
      return {
        sessions: {
          ...s.sessions,
          [sessionId]: {
            ...session,
            chatState: 'idle',
            pendingPermission: null,
            apiRetry: null,
          },
        },
      }
    })
  },

  loadHistory: async (sessionId) => {
    try {
      const {
        uiMessages,
        activeGoal,
        restoredNotifications,
        restoredBackgroundTasks,
        lastTodos,
        hasMessagesAfterTaskCompletion,
      } = await fetchAndMapSessionHistory(sessionId)
      const liveStart = liveStartBySession.get(sessionId) ?? 0
      liveStartBySession.delete(sessionId)
      set((state) => {
        const session = state.sessions[sessionId]
        if (!session) return state
        if (session.messages.length > 0) {
          return { sessions: updateSessionIn(state.sessions, sessionId, (s) => ({
            activeGoal: activeGoal ?? s.activeGoal ?? null,
            agentTaskNotifications: { ...s.agentTaskNotifications, ...restoredNotifications },
            backgroundAgentTasks: mergeBackgroundAgentTaskRecords(
              s.backgroundAgentTasks ?? {},
              restoredBackgroundTasks,
            ),
            messages: mergeBackgroundTaskMessages(
              mergeHistoryWithLiveMessages(uiMessages, s.messages.slice(liveStart)),
              restoredBackgroundTasks,
            ),
          })) }
        }
        return { sessions: updateSessionIn(state.sessions, sessionId, (s) => ({
          messages: mergeBackgroundTaskMessages(uiMessages, restoredBackgroundTasks),
          activeGoal,
          agentTaskNotifications: { ...s.agentTaskNotifications, ...restoredNotifications },
          backgroundAgentTasks: mergeBackgroundAgentTaskRecords(
            s.backgroundAgentTasks ?? {},
            restoredBackgroundTasks,
          ),
        })) }
      })
      if (lastTodos && lastTodos.length > 0) {
        const taskStore = useCLITaskStore.getState()
        if (getSessionTasks(taskStore, sessionId).tasks.length === 0) taskStore.setTasksFromTodos(lastTodos, sessionId)
      } else {
        useCLITaskStore.getState().setTasksFromTodos([], sessionId)
      }
      if (hasMessagesAfterTaskCompletion) {
        useCLITaskStore.getState().markCompletedAndDismissed(sessionId)
      }
    } catch {
    }
  },

  reloadHistory: async (sessionId) => {
    try {
      const {
        uiMessages,
        activeGoal,
        restoredNotifications,
        restoredBackgroundTasks,
        lastTodos,
        hasMessagesAfterTaskCompletion,
      } = await fetchAndMapSessionHistory(sessionId)

      set((state) => {
        const session = state.sessions[sessionId]
        if (!session) return state
        return {
          sessions: updateSessionIn(state.sessions, sessionId, () => ({
            messages: mergeBackgroundTaskMessages(uiMessages, restoredBackgroundTasks),
            activeGoal,
            agentTaskNotifications: restoredNotifications,
            backgroundAgentTasks: restoredBackgroundTasks,
            chatState: 'idle',
            activeThinkingId: null,
            activeToolUseId: null,
            activeToolName: null,
            streamingText: '',
            streamingToolInput: '',
            pendingPermission: null,
            statusVerb: '',
            apiRetry: null,
          })),
        }
      })

      if (lastTodos && lastTodos.length > 0) {
        useCLITaskStore.getState().setTasksFromTodos(lastTodos, sessionId)
      } else {
        useCLITaskStore.getState().setTasksFromTodos([], sessionId)
      }
      if (hasMessagesAfterTaskCompletion) {
        useCLITaskStore.getState().markCompletedAndDismissed(sessionId)
      }
    } catch {
    }
  },

  queueComposerPrefill: (sessionId, prefill) => {
    set((state) => ({
      sessions: updateSessionIn(state.sessions, sessionId, () => ({
        composerPrefill: {
          text: prefill.text,
          attachments: prefill.attachments,
          nonce: Date.now(),
        },
      })),
    }))
  },

  queueComposerInsertion: (sessionId, insertion) => {
    set((state) => ({
      sessions: updateSessionIn(state.sessions, sessionId, () => ({
        composerInsertion: {
          ...insertion,
          nonce: Date.now(),
        },
      })),
    }))
  },

  clearComposerInsertion: (sessionId, nonce) => {
    set((state) => ({
      sessions: updateSessionIn(state.sessions, sessionId, (session) => {
        if (nonce !== undefined && session.composerInsertion?.nonce !== nonce) return {}
        return { composerInsertion: null }
      }),
    }))
  },

  setComposerDraft: (sessionId, draft) => {
    set((state) => {
      const session = state.sessions[sessionId] ?? createDefaultSessionState()
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...session,
            composerDraft: draft,
          },
        },
      }
    })
  },

  clearComposerDraft: (sessionId) => {
    set((state) => ({
      sessions: updateSessionIn(state.sessions, sessionId, () => ({
        composerDraft: null,
      })),
    }))
  },

  clearMessages: (sessionId) => {
    thinkingDeltaBuffer.clear(sessionId)
    clearPendingTaskToolUseIds(sessionId)
    toolInputDeltaBuffer.clear(sessionId)
    set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, () => ({
      messages: [],
      activeGoal: null,
      streamingText: '',
      chatState: 'idle',
      apiRetry: null,
    })) }))
  },

  handleServerMessage: (sessionId, msg) => {
    const update = (updater: (session: PerSessionState) => Partial<PerSessionState>) => {
      set((s) => ({ sessions: updateSessionIn(s.sessions, sessionId, updater) }))
    }

    switch (msg.type) {
      case 'connected':
        if (get().sessions[sessionId]?.mirror) {
          update(() => ({ mirror: null }))
          reconnectingSessions.add(sessionId)
        }
        break

      case 'session_snapshot':
        applyMirror(sessionId, msg.state)
        if (reconnectingSessions.delete(sessionId)) reloadHistoryFromHere(sessionId)
        if (msg.state.turn.phase !== 'idle') reloadAtTurnEnd.add(sessionId)
        migrateLocalRuntimeSelection(sessionId, msg.state)
        if (prewarmPending.delete(sessionId) && !sessionId.startsWith('__') && !useTeamStore.getState().getMemberBySessionId(sessionId)) {
          wsManager.send(sessionId, { type: 'prewarm_session' })
        }
        break

      case 'session_patch': {
        const mirror = get().sessions[sessionId]?.mirror
        if (!mirror || msg.version <= mirror.version) break
        if (msg.version !== mirror.version + 1) {
          wsManager.send(sessionId, { type: 'request_snapshot' })
          break
        }
        applyMirror(sessionId, { ...mirror, ...msg.changes, version: msg.version })
        if (mirror.turn.phase !== 'idle' && msg.changes.turn?.phase === 'idle' && reloadAtTurnEnd.delete(sessionId)) {
          reloadHistoryFromHere(sessionId)
        }
        break
      }

      case 'user_message': {
        const session = get().sessions[sessionId]
        if (!session) break
        if (session.messages.some((message) => message.type === 'user_text' && message.transcriptMessageId === msg.id)) break
        thinkingDeltaBuffer.flush(sessionId)
        update((s) => {
          const pendingText = `${s.streamingText}${textDeltaBuffer.consume(sessionId)}`
          const base = pendingText.trim() ? appendAssistantTextMessage(s.messages, pendingText, Date.now()) : s.messages
          const incoming: UIMessage = {
            id: nextId(),
            type: 'user_text',
            content: msg.content,
            transcriptMessageId: msg.id,
            ...(msg.origin ? { origin: msg.origin } : {}),
            timestamp: Date.now(),
          }
          return {
            streamingText: '',
            messages: msg.origin?.kind === 'session' && msg.origin.purpose === 'report'
              ? insertBeforePendingPrompt(base, incoming)
              : appendMessage(base, incoming),
          }
        })
        break
      }

      case 'message_id':
        update((s) => {
          const pendingText = `${s.streamingText}${textDeltaBuffer.consume(sessionId)}`
          return {
            streamingText: '',
            messages: tagLatestAssistantText(s.messages, pendingText, msg.id, Date.now()),
          }
        })
        break

      case 'content_start': {
        if (!get().sessions[sessionId]) break
        thinkingDeltaBuffer.flush(sessionId)
        const session = get().sessions[sessionId]
        if (!session) break
        const pendingText = `${session.streamingText}${textDeltaBuffer.consume(sessionId)}`
        if (msg.blockType !== 'text' && pendingText.trim()) {
          update((s) => ({
            messages: appendAssistantTextMessage(s.messages, pendingText, Date.now()),
            streamingText: '',
          }))
        }
        if (msg.blockType === 'text') {
          update((s) => ({
            ...(pendingText !== s.streamingText ? { streamingText: pendingText } : {}),
            chatState: 'streaming',
            activeThinkingId: null,
            apiRetry: null,
          }))
        } else if (msg.blockType === 'tool_use') {
          toolInputDeltaBuffer.clear(sessionId)
          const toolUseId = msg.toolUseId ?? null
          const toolName = msg.toolName ?? 'unknown'
          update((s) => ({
            ...(toolUseId
              ? {
                  messages: upsertToolUseMessage(s.messages, toolUseId, (existing) => ({
                    id: existing?.id ?? nextId(),
                    type: 'tool_use',
                    toolName,
                    toolUseId,
                    input: existing?.input ?? {},
                    timestamp: existing?.timestamp ?? Date.now(),
                    parentToolUseId: msg.parentToolUseId ?? existing?.parentToolUseId,
                    isPending: true,
                    partialInput: existing?.partialInput ?? '',
                  })),
                }
              : {}),
            activeToolUseId: toolUseId,
            activeToolName: toolName,
            streamingToolInput: '',
            chatState: 'tool_executing',
            activeThinkingId: null,
            apiRetry: null,
          }))
        }
        break
      }

      case 'reply_retracted':
        textDeltaBuffer.clear(sessionId)
        thinkingDeltaBuffer.clear(sessionId)
        toolInputDeltaBuffer.clear(sessionId)
        update((s) => ({
          messages: dropRetractedReply(s.messages),
          streamingText: '',
          streamingToolInput: '',
          activeThinkingId: null,
          activeToolUseId: null,
          activeToolName: null,
          chatState: 'thinking',
        }))
        break

      case 'api_retry': {
        const attempt = Math.max(1, Math.trunc(msg.attempt))
        const maxRetries = Math.max(attempt, Math.trunc(msg.maxRetries))
        const retryDelayMs = Math.max(0, Math.trunc(msg.retryDelayMs))
        update((session) => ({
          apiRetry: {
            attempt,
            maxRetries,
            retryDelayMs,
            errorStatus: msg.errorStatus ?? null,
            errorType: msg.errorType,
            errorMessage: msg.errorMessage,
            receivedAt: Date.now(),
          },
          chatState: session.chatState === 'idle' ? 'thinking' : session.chatState,
          activeThinkingId: null,
          statusVerb: '',
        }))
        useTabStore.getState().updateTabStatus(sessionId, 'running')
        break
      }

      case 'content_delta':
        if (msg.text !== undefined) {
          if (!get().sessions[sessionId]) break
          textDeltaBuffer.append(sessionId, msg.text)
          textDeltaBuffer.schedule(sessionId)
        }
        if (msg.toolInput !== undefined) {
          toolInputDeltaBuffer.append(sessionId, msg.toolInput)
          toolInputDeltaBuffer.schedule(sessionId)
        }
        break

      case 'thinking':
        if (!get().sessions[sessionId]) break
        thinkingDeltaBuffer.append(sessionId, msg.text)
        thinkingDeltaBuffer.schedule(sessionId)
        break

      case 'tool_use_complete': {
        thinkingDeltaBuffer.flush(sessionId)
        toolInputDeltaBuffer.clear(sessionId)
        const session = get().sessions[sessionId]
        const toolName = msg.toolName || session?.activeToolName || 'unknown'
        const toolUseId = msg.toolUseId || session?.activeToolUseId || ''
        update((s) => ({
          messages: toolUseId
            ? upsertToolUseMessage(s.messages, toolUseId, (existing) => ({
                id: existing?.id ?? nextId(),
                type: 'tool_use',
                toolName,
                toolUseId,
                input: msg.input,
                timestamp: existing?.timestamp ?? Date.now(),
                parentToolUseId: msg.parentToolUseId ?? existing?.parentToolUseId,
                isPending: false,
              }))
            : appendMessage(s.messages, {
                id: nextId(), type: 'tool_use', toolName,
                toolUseId,
                input: msg.input, timestamp: Date.now(), parentToolUseId: msg.parentToolUseId,
                isPending: false,
              }),
          activeToolUseId: null, activeToolName: null, activeThinkingId: null, streamingToolInput: '',
        }))
        if (toolName === 'TodoWrite' && Array.isArray((msg.input as any)?.todos)) {
          useCLITaskStore.getState().setTasksFromTodos((msg.input as any).todos, sessionId)
        } else if (TASK_TOOL_NAMES.has(toolName)) {
          const useId = msg.toolUseId || session?.activeToolUseId
          if (useId) addPendingTaskToolUseId(sessionId, useId)
        } else if (Object.hasOwn(REFRESH_ON_RESULT, toolName) && toolUseId) {
          pendingRefreshToolUseIds.set(toolUseId, toolName)
        }
        break
      }

      case 'tool_result': {
        const now = Date.now()
        update((s) => {
          let messages: UIMessage[] = appendMessage(s.messages, {
            id: nextId(), type: 'tool_result', toolUseId: msg.toolUseId,
            content: msg.content, isError: msg.isError, timestamp: now, parentToolUseId: msg.parentToolUseId,
          })
          let backgroundAgentTasks = s.backgroundAgentTasks ?? {}
          const stoppedTask = msg.isError
            ? null
            : getStoppedBackgroundTaskFromToolResult(s.messages, msg.toolUseId, msg.content)
          if (stoppedTask) {
            backgroundAgentTasks = upsertBackgroundAgentTask(backgroundAgentTasks, stoppedTask, now)
            const task = backgroundAgentTasks[stoppedTask.taskId]
            if (task) {
              messages = upsertBackgroundTaskMessage(messages, task, now)
            }
          }
          return {
            messages,
            ...(stoppedTask ? { backgroundAgentTasks } : {}),
            chatState: 'thinking',
            activeThinkingId: null,
          }
        })
        if (consumePendingTaskToolUseId(sessionId, msg.toolUseId)) {
          useCLITaskStore.getState().refreshTasks(sessionId)
        }
        const refreshTool = pendingRefreshToolUseIds.get(msg.toolUseId)
        if (refreshTool) {
          pendingRefreshToolUseIds.delete(msg.toolUseId)
          if (!msg.isError) {
            REFRESH_ON_RESULT[refreshTool]!().catch((error: unknown) => console.warn(`[chat] refresh after ${refreshTool} failed`, error))
          }
        }
        break
      }

      case 'permission_resolved': {
        const resolution: PermissionResolution = { outcome: msg.allowed ? 'allowed' : 'denied', remote: true, by: msg.by }
        update((session) => ({
          messages: resolvePermissionRequestMessage(session.messages, msg.requestId, resolution, true),
          ...(session.pendingPermission?.requestId === msg.requestId ? { pendingPermission: null } : {}),
        }))
        break
      }

      case 'message_complete': {
        if (!get().sessions[sessionId]) break
        thinkingDeltaBuffer.flush(sessionId)
        const session = get().sessions[sessionId]
        if (!session) break
        const wasAgentRunning = session.chatState !== 'idle'
        const text = `${session.streamingText}${textDeltaBuffer.consume(sessionId)}`
        let completionMessages = session.messages
        if (text.trim()) {
          completionMessages = appendAssistantTextMessage(session.messages, text, Date.now())
          update(() => ({
            messages: completionMessages,
            streamingText: '',
          }))
        } else if (text !== session.streamingText) {
          update(() => ({ streamingText: text }))
        }
        update(() => ({
          tokenUsage: msg.usage,
          chatState: 'idle',
          activeThinkingId: null,
          pendingPermission: null,
          apiRetry: null,
        }))
        useTabStore.getState().updateTabStatus(sessionId, 'idle')
        useArtifactStore.getState().noteArtifactActivity()
        const appendedCompletionMessage = completionMessages !== session.messages
        const notification = wasAgentRunning && appendedCompletionMessage
          ? buildAgentCompletionNotification(sessionId, completionMessages, text)
          : null
        if (notification) {
          void notifyDesktop({
            dedupeKey: notification.dedupeKey,
            cooldownScope: 'agent-completion',
            title: notification.title,
            body: notification.body,
            target: { type: 'session', sessionId },
          })
        }
        break
      }

      case 'error':
        if (SILENT_PERMISSION_ERROR_CODES.has(msg.code)) break
        thinkingDeltaBuffer.flush(sessionId)
        update((s) => {
          const pendingText = `${s.streamingText}${textDeltaBuffer.consume(sessionId)}`
          let newMessages = s.messages
          if (pendingText.trim()) {
            newMessages = appendAssistantTextMessage(newMessages, pendingText, Date.now())
          }
          newMessages = dropTailCompactingCompactSummary(newMessages)
          newMessages = [...newMessages, { id: nextId(), type: 'error', message: msg.message, code: msg.code, timestamp: Date.now() }]
          return {
            messages: newMessages,
            chatState: 'idle',
            activeThinkingId: null,
            streamingText: '',
            statusVerb: '',
            pendingPermission: null,
            apiRetry: null,
          }
        })
        useTabStore.getState().updateTabStatus(sessionId, 'error')
        break

      case 'team_created':
        useTeamStore.getState().handleTeamCreated(msg.teamName)
        break
      case 'team_update':
        useTeamStore.getState().handleTeamUpdate(msg.teamName, msg.members)
        break
      case 'team_deleted':
        useTeamStore.getState().handleTeamDeleted(msg.teamName)
        break
      case 'task_update':
        break
      case 'artifact_written':
        useArtifactStore.getState().noteArtifactActivity()
        break
      case 'system_notification':
        if (msg.subtype === 'slash_commands' && Array.isArray(msg.data)) {
          const incomingCommands = normalizeSlashCommandList(msg.data)
          update((session) => ({
            slashCommands: mergeSlashCommandUpdates(session.slashCommands, incomingCommands),
          }))
          void sessionsApi.getSlashCommands(sessionId)
            .then(({ commands }) => {
              if (!get().sessions[sessionId]) return
              set((s) => ({
                sessions: updateSessionIn(s.sessions, sessionId, () => ({
                  slashCommands: normalizeSlashCommandList(commands),
                })),
              }))
            })
            .catch(() => {
            })
        }
        if (msg.subtype === 'session_cleared') {
          thinkingDeltaBuffer.clear(sessionId)
          update(() => ({
            messages: [],
            streamingText: '',
            streamingToolInput: '',
            activeToolUseId: null,
            activeToolName: null,
            activeThinkingId: null,
            pendingPermission: null,
            chatState: 'idle',
            statusVerb: '',
            apiRetry: null,
            tokenUsage: { input_tokens: 0, output_tokens: 0 },
            slashCommands: [],
            activeGoal: null,
            backgroundAgentTasks: {},
            agentTaskNotifications: {},
          }))
          textDeltaBuffer.clear(sessionId)
          clearPendingTaskToolUseIds(sessionId)
          useCLITaskStore.getState().clearTasks(sessionId)
          useSessionStore.getState().updateSessionTitle(sessionId, 'New Session')
          useTabStore.getState().updateTabTitle(sessionId, 'New Session')
          useTabStore.getState().updateTabStatus(sessionId, 'idle')
        }
        break
      case 'transcript_item': {
        const { item } = msg
        if (item.type === 'compact_summary') {
          const { id: _id, type: _type, timestamp, ...summaryUpdate } = item
          update((session) => ({
            chatState: session.chatState === 'compacting' ? 'thinking' : session.chatState,
            statusVerb: session.chatState === 'compacting' ? '' : session.statusVerb,
            messages: appendOrUpdateTailCompactSummary(session.messages, summaryUpdate, timestamp),
          }))
        } else if (item.type === 'goal_event') {
          update((session) => ({
            activeGoal: applyGoalEventToActiveGoal(session.activeGoal ?? null, item, item.timestamp),
            messages: [...session.messages, item],
          }))
        } else {
          update((session) => ({ messages: [...session.messages, item] }))
        }
        break
      }
      case 'background_task': {
        const { event, notification } = msg
        const now = Date.now()
        update((session) => {
          const backgroundAgentTasks = upsertBackgroundAgentTask(session.backgroundAgentTasks ?? {}, event, now)
          const task = backgroundAgentTasks[event.taskId]
          return {
            backgroundAgentTasks,
            ...(task ? { messages: upsertBackgroundTaskMessage(session.messages, task, now) } : {}),
            ...(notification
              ? { agentTaskNotifications: { ...session.agentTaskNotifications, [notification.toolUseId]: notification } }
              : {}),
          }
        })
        break
      }
      case 'pong':
        break
    }
  },
}))

function updateOptimisticSessionTitle(sessionId: string, content: string): void {
  const title = deriveSessionTitle(content)
  if (!title) return

  const session = useSessionStore.getState().sessions.find((item) => item.id === sessionId)
  if (!session || session.messageCount > 0 || !isPlaceholderSessionTitle(session.title)) return

  useSessionStore.getState().updateSessionTitle(sessionId, title)
  useTabStore.getState().updateTabTitle(sessionId, title)
}

function readNonEmptyString(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function parseJsonRecord(value: unknown): Record<string, unknown> | null {
  const record = readRecord(value)
  if (record) return record
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    return readRecord(JSON.parse(trimmed))
  } catch {
    return null
  }
}

function findToolUseMessage(messages: UIMessage[], toolUseId: string): ToolCall | null {
  return messages.find((
    message,
  ): message is ToolCall =>
    message.type === 'tool_use' &&
    message.toolUseId === toolUseId) ?? null
}

function getStoppedBackgroundTaskFromToolResult(
  messages: UIMessage[],
  toolUseId: string,
  content: unknown,
): (Partial<BackgroundAgentTask> & Pick<BackgroundAgentTask, 'taskId' | 'status'>) | null {
  const toolUse = findToolUseMessage(messages, toolUseId)
  if (!toolUse || !TASK_STOP_TOOL_NAMES.has(toolUse.toolName)) return null

  const input = readRecord(toolUse.input) ?? {}
  const output = parseJsonRecord(content) ?? {}
  const taskId = readNonEmptyString(output, 'task_id', 'taskId') ??
    readNonEmptyString(input, 'task_id', 'taskId', 'shell_id', 'shellId')
  if (!taskId) return null

  return {
    taskId,
    status: 'stopped',
    taskType: readNonEmptyString(output, 'task_type', 'taskType'),
    description: readNonEmptyString(output, 'command', 'description', 'message'),
    summary: readNonEmptyString(output, 'message'),
  }
}

function upsertBackgroundAgentTask(
  current: Record<string, BackgroundAgentTask>,
  event: Partial<BackgroundAgentTask> & Pick<BackgroundAgentTask, 'taskId' | 'status'>,
  now: number,
): Record<string, BackgroundAgentTask> {
  const existingKey = current[event.taskId]
    ? event.taskId
    : event.toolUseId
      ? Object.keys(current).find((key) =>
        key === event.toolUseId || current[key]?.toolUseId === event.toolUseId)
      : undefined
  const existing = existingKey ? current[existingKey] : undefined
  const next = { ...current }
  if (existingKey && existingKey !== event.taskId) {
    delete next[existingKey]
  }
  return {
    ...next,
    [event.taskId]: {
      taskId: event.taskId,
      toolUseId: event.toolUseId ?? existing?.toolUseId,
      status: event.status,
      description: event.description ?? existing?.description,
      taskType: event.taskType ?? existing?.taskType,
      prompt: event.prompt ?? existing?.prompt,
      summary: event.summary ?? existing?.summary,
      lastToolName: event.lastToolName ?? existing?.lastToolName,
      outputFile: event.outputFile ?? existing?.outputFile,
      usage: event.usage ?? existing?.usage,
      startedAt: existing?.startedAt ?? now,
      updatedAt: now,
    },
  }
}

function applyGoalEventToActiveGoal(
  current: ActiveGoalState | null,
  event: Omit<Extract<UIMessage, { type: 'goal_event' }>, 'id' | 'type' | 'timestamp'>,
  updatedAt: number,
): ActiveGoalState | null {
  if (event.action === 'cleared') return null
  if (
    event.action === 'message' &&
    event.message &&
    /no (active )?goal/i.test(event.message)
  ) {
    return current
  }
  if (event.action === 'message') return current
  const baseGoal = event.action === 'created' || event.action === 'replaced' ? null : current

  return {
    action: event.action,
    status: event.status ?? (event.action === 'completed' ? 'complete' : baseGoal?.status),
    objective: event.objective ?? baseGoal?.objective,
    budget: event.budget ?? baseGoal?.budget,
    elapsed: event.elapsed ?? baseGoal?.elapsed,
    message: event.message ?? baseGoal?.message,
    updatedAt,
  }
}

function deriveActiveGoalFromMessages(messages: UIMessage[]): ActiveGoalState | null {
  return messages.reduce<ActiveGoalState | null>((activeGoal, message) => {
    if (message.type !== 'goal_event') return activeGoal
    return applyGoalEventToActiveGoal(activeGoal, message, message.timestamp)
  }, null)
}

function backgroundTaskRecordFromNotifications(
  notifications: AgentTaskNotification[],
): Record<string, BackgroundAgentTask> {
  return notifications.reduce<Record<string, BackgroundAgentTask>>((tasks, notification) => {
    const parsedTimestamp = notification.timestamp ? new Date(notification.timestamp).getTime() : NaN
    const now = Number.isFinite(parsedTimestamp) ? parsedTimestamp : Date.now()
    return upsertBackgroundAgentTask(tasks, {
      taskId: notification.taskId,
      toolUseId: notification.toolUseId,
      status: notification.status,
      summary: notification.summary,
      outputFile: notification.outputFile,
      usage: notification.usage,
    }, now)
  }, {})
}

function mergeBackgroundAgentTaskRecords(
  current: Record<string, BackgroundAgentTask>,
  restored: Record<string, BackgroundAgentTask>,
): Record<string, BackgroundAgentTask> {
  return Object.values(restored).reduce(
    (tasks, task) => upsertBackgroundAgentTask(tasks, task, task.updatedAt),
    current,
  )
}

function buildModelContent(content: string, attachments?: AttachmentRef[]): string {
  const mentions = attachments
    ?.filter((attachment): attachment is AttachmentRef & { path: string } =>
      typeof attachment.path === 'string' && attachment.path.length > 0,
    )
    .map((attachment) =>
      formatAttachmentMention({
        path: attachment.path,
        lineStart: attachment.lineStart,
        lineEnd: attachment.lineEnd,
      }),
    ) ?? []
  const trimmed = content.trim()
  if (mentions.length === 0) return trimmed
  const prefix = mentions.join(' ')
  return `${prefix} ${trimmed || 'Please analyze the attached files.'}`.trim()
}

function pendingPermissionFromMirror(state: SessionState, previous: PerSessionState['pendingPermission']): PerSessionState['pendingPermission'] {
  const request = state.pendingPermissions[0]
  if (!request) return null
  return {
    ...(previous?.requestId === request.requestId && previous.denialDraft ? { denialDraft: previous.denialDraft } : {}),
    requestId: request.requestId,
    toolName: request.toolName,
    toolUseId: request.toolUseId,
    input: request.input,
    description: request.description,
  }
}

function isTurnRunning(session: PerSessionState): boolean {
  return session.mirror ? session.mirror.turn.phase !== 'idle' : session.chatState !== 'idle'
}

function dropQueuedBubbles(messages: UIMessage[], queued: SessionState['queuedMessages']): UIMessage[] {
  if (!queued.length) return messages
  const ids = new Set(queued.map((entry) => entry.id))
  const kept = messages.filter((message) => !(message.type === 'user_text' && message.transcriptMessageId && ids.has(message.transcriptMessageId)))
  return kept.length === messages.length ? messages : kept
}

function applyMirror(sessionId: string, next: SessionState): void {
  const session = useChatStore.getState().sessions[sessionId]
  if (!session) return
  const previous = session.mirror ?? null
  const previousRequests = new Set(previous?.pendingPermissions.map((request) => request.requestId) ?? [])
  const nextRequests = new Set(next.pendingPermissions.map((request) => request.requestId))
  const openedRequests = next.pendingPermissions.filter((request) => !previousRequests.has(request.requestId))
  const closedRequestIds = [...previousRequests].filter((requestId) => !nextRequests.has(requestId))
  const wasRunning = previous ? previous.turn.phase !== 'idle' : session.chatState !== 'idle'
  const isRunning = next.turn.phase !== 'idle'
  const now = Date.now()

  useChatStore.setState((store) => {
    const current = store.sessions[sessionId]
    if (!current) return store
    let messages = dropQueuedBubbles(current.messages, next.queuedMessages ?? [])
    let streamingText = current.streamingText

    for (const request of openedRequests) {
      if (isInlineQuestionTool(request.toolName) || hasPermissionRequestMessage(messages, request.requestId)) continue
      messages = appendMessage(messages, {
        id: nextId(),
        type: 'permission_request',
        requestId: request.requestId,
        toolName: request.toolName,
        toolUseId: request.toolUseId,
        input: request.input,
        description: request.description,
        ...(request.alwaysAsks ? { alwaysAsks: true as const } : {}),
        timestamp: now,
      })
    }
    for (const requestId of closedRequestIds) {
      messages = resolvePermissionRequestMessage(messages, requestId, { outcome: 'withdrawn', remote: true })
    }

    const enteringCompaction = next.turn.activity === 'compacting' && isRunning &&
      !(previous?.turn.activity === 'compacting' && previous.turn.phase !== 'idle')
    if (enteringCompaction) {
      messages = appendOrUpdateTailCompactSummary(messages, { title: 'Context compacted', phase: 'compacting' }, now)
    } else if (!isRunning || next.turn.activity !== 'compacting') {
      messages = dropTailCompactingCompactSummary(messages)
    }

    if (!isRunning) {
      const pendingText = `${streamingText}${textDeltaBuffer.consume(sessionId)}`
      if (wasRunning && pendingText.trim()) {
        messages = appendAssistantTextMessage(messages, pendingText, now)
        streamingText = ''
      } else {
        streamingText = pendingText
      }
      const pendingThinking = thinkingDeltaBuffer.consume(sessionId)
      if (pendingThinking) {
        messages = mergeThinkingIntoMessages(messages, pendingThinking, now).messages
      }
    }

    const previousVerb = specialStatusVerb(previous)
    const nextVerb = specialStatusVerb(next)

    return {
      sessions: {
        ...store.sessions,
        [sessionId]: {
          ...current,
          mirror: next,
          messages,
          streamingText,
          permissionMode: displayedPermissionMode(next),
          pendingPermission: pendingPermissionFromMirror(next, current.pendingPermission),
          chatState: chatStateFromMirror(next),
          ...(nextVerb ? { statusVerb: nextVerb } : previousVerb ? { statusVerb: '' } : {}),
          ...(!isRunning ? { activeThinkingId: null, apiRetry: null, statusVerb: nextVerb } : {}),
        },
      },
    }
  })

  for (const request of openedRequests) {
    notifyDesktop({
      dedupeKey: `permission:${request.requestId}`,
      cooldownScope: 'permission-prompt',
      requestAttention: true,
      title: t('notifications.permissionPrompt.title'),
      body: t('notifications.permissionPrompt.toolBody', { toolName: request.toolName || 'A tool' }),
      target: { type: 'session', sessionId },
    })
  }

  if (wasRunning !== isRunning) {
    useTabStore.getState().updateTabStatus(sessionId, isRunning ? 'running' : 'idle')
  }

  if (next.title.text && previous?.title.text !== next.title.text && next.title.source !== 'first-message') {
    useSessionStore.getState().updateSessionTitle(sessionId, next.title.text)
    useTabStore.getState().updateTabTitle(sessionId, next.title.text)
  }
}
