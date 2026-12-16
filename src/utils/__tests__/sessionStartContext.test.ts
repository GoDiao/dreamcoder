import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { UUID } from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'

import {
  getLastEmittedDate,
  getSessionId,
  getSessionStartContext,
  setLastEmittedDate,
  setSessionStartContext,
} from '../../bootstrap/state.js'
import { getLocalISODate } from '../../constants/common.js'
import { getSystemContext, getUserContext } from '../../context.js'
import type { SessionStartContext } from '../../types/logs.js'
import {
  loadTranscriptFile,
  reAppendSessionMetadata,
  resetProjectForTesting,
  restoreSessionMetadata,
  saveSessionStartContext,
  setSessionFileForTesting,
} from '../sessionStorage.js'
import { clearContextCachesAfterRestore } from '../sessionRestore.js'
import { runPostCompactCleanup } from '../../services/compact/postCompactCleanup.js'

const GIT_STATUS = 'Current branch: main\n\nStatus:\n M src/context.ts'
const CLAUDE_MD = '# CLAUDE.md\n\nrecorded instruction files'
const RECORDED_DATE = '2001-02-03'

const recorded: SessionStartContext = {
  gitStatus: GIT_STATUS,
  claudeMd: CLAUDE_MD,
  isoDate: RECORDED_DATE,
}

async function contextEntries(
  filePath: string,
): Promise<SessionStartContext[]> {
  const content = await fs.readFile(filePath, 'utf-8').catch(() => '')
  return content
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { type: string; context?: SessionStartContext })
    .filter((entry) => entry.type === 'session-start-context')
    .map((entry) => entry.context!)
}

function resetSessionState(): void {
  resetProjectForTesting()
  setSessionStartContext(null)
  setLastEmittedDate(null)
  getSystemContext.cache.clear?.()
  getUserContext.cache.clear?.()
}

let tmpDir: string

describe('saveSessionStartContext', () => {
  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'session-start-context-'))
    resetSessionState()
  })

  afterEach(async () => {
    resetSessionState()
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  test('writes the recorded context once and skips an unchanged repeat', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)

    saveSessionStartContext(recorded)
    saveSessionStartContext({ ...recorded })

    expect(await contextEntries(filePath)).toEqual([recorded])
  })

  test('appends again when the context changes', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)

    saveSessionStartContext(recorded)
    const later = { ...recorded, gitStatus: 'Current branch: main\n\nStatus:\n(clean)' }
    saveSessionStartContext(later)

    expect(await contextEntries(filePath)).toEqual([recorded, later])
  })

  test('writes a context recorded before the file exists once the file is materialized', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')

    saveSessionStartContext(recorded)
    setSessionFileForTesting(filePath)
    reAppendSessionMetadata()

    expect(await contextEntries(filePath)).toEqual([recorded])
  })

  test('reads the recorded context back for resume', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)

    saveSessionStartContext(recorded)

    const { sessionStartContexts } = await loadTranscriptFile(filePath)
    expect(sessionStartContexts.get(getSessionId() as UUID)).toEqual(recorded)
  })
})

describe('context restored from the transcript', () => {
  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'session-start-context-'))
    resetSessionState()
  })

  afterEach(async () => {
    resetSessionState()
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  test('reuses the recorded git status instead of reading the repository again', async () => {
    setSessionStartContext(recorded)

    const systemContext = await getSystemContext()

    expect(systemContext.gitStatus).toBe(GIT_STATUS)
  })

  test('reuses the recorded instruction files and date in the user context', async () => {
    setSessionStartContext(recorded)

    const userContext = await getUserContext()

    expect(userContext.claudeMd).toBe(CLAUDE_MD)
    expect(userContext.currentDate).toBe(`Today's date is ${RECORDED_DATE}.`)
  })

  test('hands the recorded context to the context getters on resume', async () => {
    restoreSessionMetadata({ sessionStartContext: recorded })

    expect(getSessionStartContext()).toEqual(recorded)
    expect(getLastEmittedDate()).toBe(RECORDED_DATE)
    const systemContext = await getSystemContext()
    expect(systemContext.gitStatus).toBe(GIT_STATUS)
  })

  test('a restarted process sends the same session-start context', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)
    const beforeSystem = await getSystemContext()
    const beforeUser = await getUserContext()
    saveSessionStartContext({
      gitStatus: beforeSystem.gitStatus ?? null,
      claudeMd: beforeUser.claudeMd ?? null,
      isoDate: getLocalISODate(),
    })

    resetSessionState()
    const { sessionStartContexts } = await loadTranscriptFile(filePath)
    restoreSessionMetadata({
      sessionStartContext: sessionStartContexts.get(getSessionId() as UUID),
    })

    expect((await getSystemContext()).gitStatus).toEqual(beforeSystem.gitStatus)
    expect((await getUserContext()).currentDate).toBe(beforeUser.currentDate)
    expect((await getUserContext()).claudeMd).toBe(beforeUser.claudeMd)
  })

  test('a resumed process reads the recorded context even after prefetching the fresh one', async () => {
    await getSystemContext()
    await getUserContext()

    restoreSessionMetadata({ sessionStartContext: recorded })
    clearContextCachesAfterRestore()

    expect((await getSystemContext()).gitStatus).toBe(GIT_STATUS)
    expect((await getUserContext()).claudeMd).toBe(CLAUDE_MD)
    expect((await getUserContext()).currentDate).toBe(`Today's date is ${RECORDED_DATE}.`)
  })

  test('drops the recorded context on compaction so the next turn records afresh', () => {
    setSessionStartContext(recorded)

    runPostCompactCleanup('repl_main_thread')

    expect(getSessionStartContext()).toBeNull()
  })

  test('takes the last date-change in history over the recorded start date', () => {
    restoreSessionMetadata({
      sessionStartContext: recorded,
      messages: [
        { type: 'attachment', attachment: { type: 'date_change', newDate: '2001-02-04' } },
        { type: 'attachment', attachment: { type: 'date_change', newDate: '2001-02-06' } },
      ],
    })

    expect(getLastEmittedDate()).toBe('2001-02-06')
  })

  test('falls back to the fresh values when nothing was recorded', async () => {
    const systemContext = await getSystemContext()
    const userContext = await getUserContext()

    expect(systemContext.gitStatus).toBeUndefined()
    expect(userContext.claudeMd).not.toBe(recorded.claudeMd)
    expect(userContext.currentDate).toBe(`Today's date is ${getLocalISODate()}.`)
    expect(getSessionStartContext()).toBeNull()
  })
})
