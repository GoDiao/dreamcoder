import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { ConversationService } from '../services/conversationService.js'
import { isMaterializedWorktreeLaunch, shouldCreateWorktreeForSessionLaunch } from '../services/repositoryLaunchService.js'
import { sessionService } from '../services/sessionService.js'
import { sanitizePath } from '../../utils/sessionStoragePortable.js'

const configDirAtLoad = process.env.DREAMCODER_CONFIG_DIR

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, { cwd, encoding: 'utf8' })
}

async function createRepo(baseDir: string): Promise<string> {
  const workDir = path.join(baseDir, `repo-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  await fs.mkdir(workDir, { recursive: true })
  git(workDir, 'init')
  git(workDir, 'config', 'user.email', 'worktree-resume@example.com')
  git(workDir, 'config', 'user.name', 'Worktree Resume')
  git(workDir, 'checkout', '-b', 'main')
  await fs.writeFile(path.join(workDir, 'README.md'), 'main\n', 'utf-8')
  git(workDir, 'add', 'README.md')
  git(workDir, 'commit', '-m', 'initial')
  return workDir
}

async function writeTranscript(projectsDir: string, projectDir: string, sessionId: string, cwd: string): Promise<void> {
  const dir = path.join(projectsDir, projectDir)
  await fs.mkdir(dir, { recursive: true })
  const entries = [
    {
      type: 'user',
      uuid: crypto.randomUUID(),
      cwd,
      message: { role: 'user', content: 'Hello from the worktree' },
      timestamp: '2026-01-01T00:00:01.000Z',
    },
  ]
  await fs.writeFile(
    path.join(dir, `${sessionId}.jsonl`),
    entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n',
    'utf-8',
  )
}

describe('worktree session resume', () => {
  let tmpDir: string
  let projectsDir: string
  let originalSpawn: typeof Bun.spawn
  let originalSetTimeout: typeof setTimeout

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dreamcoder-worktree-resume-'))
    projectsDir = path.join(tmpDir, 'projects')
    await fs.mkdir(projectsDir, { recursive: true })
    process.env.DREAMCODER_CONFIG_DIR = tmpDir
    originalSpawn = Bun.spawn
    originalSetTimeout = globalThis.setTimeout
  })

  afterEach(async () => {
    Bun.spawn = originalSpawn
    globalThis.setTimeout = originalSetTimeout
    if (configDirAtLoad === undefined) delete process.env.DREAMCODER_CONFIG_DIR
    else process.env.DREAMCODER_CONFIG_DIR = configDirAtLoad
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  test('records the worktree path as the session directory and resumes there', async () => {
    const repoDir = await createRepo(tmpDir)
    const expectedRepoDir = await fs.realpath(repoDir)
    const created = await sessionService.createSession(expectedRepoDir, { branch: 'main', worktree: true })
    const expectedWorktreeDir = (await sessionService.getSessionLaunchInfo(created.sessionId))?.repository?.worktreePath
    expect(expectedWorktreeDir).toBeTruthy()
    if (!expectedWorktreeDir) throw new Error('Missing worktree path')

    const spawnCalls: Array<{ args: string[]; cwd: string | undefined }> = []
    Bun.spawn = ((args: string[], options?: { cwd?: string }) => {
      spawnCalls.push({ args: [...args], cwd: options?.cwd })
      const closedStream = () => new ReadableStream({ start(controller) { controller.close() } })
      return {
        exited: new Promise<number>(() => {}),
        stdout: closedStream(),
        stderr: closedStream(),
        stdin: { write() {}, end() {}, flush() {} },
        kill() {},
      } as unknown as ReturnType<typeof Bun.spawn>
    }) as typeof Bun.spawn
    globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
      if (delay === 3000) {
        queueMicrotask(() => callback(...args))
        return 0
      }
      return originalSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout

    const service = new ConversationService() as any
    service.assertProviderConfigured = async () => {}
    service.buildChildEnv = async () => ({})
    const sdkUrl = `ws://127.0.0.1:3456/sdk/${created.sessionId}?token=test`

    try {
      await service.startSession(created.sessionId, expectedRepoDir, sdkUrl, { providerId: 'test-provider' })

      expect(spawnCalls).toHaveLength(1)
      expect(spawnCalls[0]?.cwd).toBe(expectedRepoDir)
      expect(spawnCalls[0]?.args).toContain('--worktree')
      expect(service.getSessionWorkDir(created.sessionId)).toBe(expectedWorktreeDir)

      const launched = await sessionService.getSessionLaunchInfo(created.sessionId)
      expect(launched?.workDir).toBe(expectedWorktreeDir)
      if (!launched) throw new Error('Missing launch info')
      expect(isMaterializedWorktreeLaunch(launched)).toBe(true)
      expect(shouldCreateWorktreeForSessionLaunch(launched)).toBe(false)
      expect(await sessionService.getSessionWorkDir(created.sessionId)).toBe(expectedWorktreeDir)

      await fs.mkdir(expectedWorktreeDir, { recursive: true })
      await writeTranscript(projectsDir, sanitizePath(expectedWorktreeDir), created.sessionId, expectedWorktreeDir)

      service.stopSession(created.sessionId)
      const resumeDir = await sessionService.getSessionWorkDir(created.sessionId)
      expect(resumeDir).toBe(expectedWorktreeDir)

      await service.startSession(created.sessionId, resumeDir!, sdkUrl, { providerId: 'test-provider' })

      expect(spawnCalls).toHaveLength(2)
      expect(spawnCalls[1]?.cwd).toBe(expectedWorktreeDir)
      expect(spawnCalls[1]?.args).toContain('--resume')
      expect(spawnCalls[1]?.args).toContain(created.sessionId)
      expect(spawnCalls[1]?.args).not.toContain('--worktree')
      expect(service.getSessionWorkDir(created.sessionId)).toBe(expectedWorktreeDir)
    } finally {
      service.stopSession(created.sessionId)
    }
  })
})
