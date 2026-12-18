import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  getCwdState,
  getIsInteractive,
  getOriginalCwd,
  setCwdState,
  setIsInteractive,
  setOriginalCwd,
} from '../bootstrap/state.js'
import type { PersistedWorktreeSession } from '../types/logs.js'
import { drainSdkEvents } from '../utils/sdkEventQueue.js'
import { getCurrentWorktreeSession, restoreWorktreeSession } from '../utils/worktree.js'
import { reportResumedWorktree } from './print.js'

let originalDir: string
let worktreeDir: string
let wasInteractive: boolean
let savedProcessCwd: string
let savedCwdState: string
let savedOriginalCwd: string
let savedWorktreeSession: ReturnType<typeof getCurrentWorktreeSession>

function reportedDirectories(): string[] {
  return drainSdkEvents()
    .filter((event) => event.subtype === 'workspace_changed')
    .map((event) => (event as { cwd: string }).cwd)
}

function worktreeSession(worktreePath: string): PersistedWorktreeSession {
  return {
    originalCwd: originalDir,
    worktreePath,
    worktreeName: 'try',
    worktreeBranch: 'worktree-try',
    sessionId: 'session-1',
  }
}

beforeEach(() => {
  wasInteractive = getIsInteractive()
  savedProcessCwd = process.cwd()
  savedCwdState = getCwdState()
  savedOriginalCwd = getOriginalCwd()
  savedWorktreeSession = getCurrentWorktreeSession()
  setIsInteractive(false)
  restoreWorktreeSession(null)
  drainSdkEvents()
  originalDir = mkdtempSync(join(tmpdir(), 'dc-print-original-'))
  worktreeDir = mkdtempSync(join(tmpdir(), 'dc-print-worktree-'))
  process.chdir(originalDir)
  setCwdState(realpathSync(originalDir))
  setOriginalCwd(realpathSync(originalDir))
})

afterEach(() => {
  process.chdir(savedProcessCwd)
  setCwdState(savedCwdState)
  setOriginalCwd(savedOriginalCwd)
  restoreWorktreeSession(savedWorktreeSession)
  drainSdkEvents()
  setIsInteractive(wasInteractive)
  rmSync(originalDir, { recursive: true, force: true })
  rmSync(worktreeDir, { recursive: true, force: true })
})

describe('resumed worktree reporting', () => {
  test('reports the worktree path after resuming into a worktree', () => {
    reportResumedWorktree(worktreeSession(worktreeDir), false)

    expect(reportedDirectories()).toEqual([realpathSync(worktreeDir)])
  })

  test('reports the original directory when the resumed worktree directory is gone', () => {
    reportResumedWorktree(worktreeSession(join(worktreeDir, 'missing')), false)

    expect(reportedDirectories()).toEqual([realpathSync(originalDir)])
  })
})
