import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { handleDiagnosticsApi } from '../api/diagnostics.js'
import { formatServerStartErrorMessage } from '../index.js'
import { DiagnosticsService, diagnosticsService, redactHomePath } from '../services/diagnosticsService.js'

let tmpDir: string
let originalConfigDir: string | undefined

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dreamcoder-diagnostics-test-'))
  originalConfigDir = process.env.DREAMCODER_CONFIG_DIR
  process.env.DREAMCODER_CONFIG_DIR = tmpDir
})

afterEach(async () => {
  diagnosticsService.restoreConsoleCaptureForTests()
  if (originalConfigDir === undefined) delete process.env.DREAMCODER_CONFIG_DIR
  else process.env.DREAMCODER_CONFIG_DIR = originalConfigDir
  await fs.rm(tmpDir, { recursive: true, force: true })
})

function makeRequest(method: string, urlStr: string): { req: Request; url: URL; segments: string[] } {
  const url = new URL(urlStr, 'http://localhost:3456')
  const req = new Request(url.toString(), { method })
  const segments = url.pathname.split('/').filter(Boolean)
  return { req, url, segments }
}

describe('DiagnosticsService', () => {
  test('writes sanitized structured events and runtime error summaries', async () => {
    const service = new DiagnosticsService()
    await service.recordEvent({
      type: 'cli_start_failed',
      severity: 'error',
      sessionId: 'session-1',
      summary: 'Authorization: Bearer sk-secret-token /Users/example/path',
      details: {
        apiKey: 'sk-secret',
        url: 'https://api.example.com?api_key=secret-value',
        nested: { message: `home=${os.homedir()}` },
      },
    })

    const raw = await fs.readFile(path.join(tmpDir, 'dreamcoder', 'diagnostics', 'diagnostics.jsonl'), 'utf-8')
    expect(raw).toContain('cli_start_failed')
    expect(raw).toContain('[REDACTED]')
    expect(raw).not.toContain('sk-secret')
    expect(raw).not.toContain(os.homedir())

    const runtime = await fs.readFile(path.join(tmpDir, 'dreamcoder', 'diagnostics', 'runtime-errors.log'), 'utf-8')
    expect(runtime).toContain('cli_start_failed')
    expect(runtime).toContain('"nested"')
    expect(runtime).toContain('[REDACTED]')
    expect(runtime).not.toContain('sk-secret-token')
  })

  test('writes an event to the config dir that was current when it was recorded', async () => {
    const laterDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dreamcoder-diagnostics-later-'))
    const service = new DiagnosticsService()

    try {
      const pending = service.recordEvent({ type: 'upstream_request', severity: 'warn', summary: 'recorded first' })
      process.env.DREAMCODER_CONFIG_DIR = laterDir
      await pending

      const firstLog = await fs.readFile(path.join(tmpDir, 'dreamcoder', 'diagnostics', 'diagnostics.jsonl'), 'utf-8')
      const firstRuntimeLog = await fs.readFile(path.join(tmpDir, 'dreamcoder', 'diagnostics', 'runtime-errors.log'), 'utf-8')
      expect(firstLog).toContain('recorded first')
      expect(firstRuntimeLog).toContain('recorded first')
      expect(await fs.readdir(laterDir)).toEqual([])
    } finally {
      process.env.DREAMCODER_CONFIG_DIR = tmpDir
      await fs.rm(laterDir, { recursive: true, force: true })
    }
  })

  test('exports a single diagnostics tarball without provider secrets', async () => {
    const service = new DiagnosticsService()
    await fs.mkdir(path.join(tmpDir, 'dreamcoder'), { recursive: true })
    await fs.writeFile(
      path.join(tmpDir, 'dreamcoder', 'providers.json'),
      JSON.stringify({
        activeId: 'provider-1',
        providers: [{
          id: 'provider-1',
          name: 'Test Provider',
          presetId: 'custom',
          apiKey: 'sk-provider-secret',
          baseUrl: 'https://api.example.com/anthropic',
          apiFormat: 'anthropic',
          models: [{ id: 'main-model' }, { id: 'haiku-model' }, { id: 'sonnet-model' }, { id: 'opus-model' }],
        }],
      }),
      'utf-8',
    )
    await service.recordEvent({
      type: 'provider_test_failed',
      severity: 'warn',
      sessionId: 'session-abc',
      summary: 'provider failed with token=provider-secret',
      details: { accessToken: 'provider-secret' },
    })
    await fs.writeFile(
      path.join(tmpDir, 'dreamcoder', 'diagnostics', 'cli-diagnostics.jsonl'),
      '{"event":"cli_streaming_idle_timeout","data":{"authorization":"Bearer provider-secret"}}\n',
      'utf-8',
    )

    const bundle = await service.exportBundle()
    expect(bundle.path).toEndWith('.tar.gz')
    const archiveText = gunzipSync(await fs.readFile(bundle.path)).toString('utf-8')
    expect(archiveText).toContain('README.txt')
    expect(archiveText).toContain('recent-errors.md')
    expect(archiveText).toContain('cli-diagnostics.jsonl')
    expect(archiveText).toContain('providers-summary.json')
    expect(archiveText).toContain('sessions-summary.json')
    expect(archiveText).toContain('cli_streaming_idle_timeout')
    expect(archiveText).toContain('Test Provider')
    expect(archiveText).toContain('api.example.com')
    expect(archiveText).not.toContain('sk-provider-secret')
    expect(archiveText).not.toContain('provider-secret')
  })

  test('falls back to a port-in-use message when the startup error has no text', () => {
    expect(formatServerStartErrorMessage(new Error(''), 4123)).toBe('Failed to start server. Is port 4123 in use?')
    expect(formatServerStartErrorMessage(new Error('   \n\t '), 4123)).toBe('Failed to start server. Is port 4123 in use?')
    expect(formatServerStartErrorMessage('raw error', 4123)).toBe('Failed to start server. Is port 4123 in use?')
    expect(formatServerStartErrorMessage(new Error('EACCES: permission denied'), 4123)).toBe('EACCES: permission denied')
  })

  test('includes the error message when formatting process failures whose stack omits it', () => {
    const service = new DiagnosticsService()
    const error = new Error('Failed to start server. Is port 4123 in use?')
    error.stack = 'Error\n    at startServer (src/server/index.ts:380:15)'

    const formatted = service.formatProcessFailure('Uncaught exception', error)
    expect(formatted).toContain('[Server] Uncaught exception: Error: Failed to start server. Is port 4123 in use?')
    expect(formatted).toContain('at startServer (src/server/index.ts:380:15)')
  })

  test('keeps fatal startup errors visible on stderr while recording diagnostics', async () => {
    const blocker = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: () => new Response('ok'),
    })
    const port = blocker.port
    const serverArgs = ['bun', 'run', 'src/server/index.ts', '--host', '127.0.0.1', '--port', String(port)]
    const modelsDevCache = path.join(tmpDir, 'dreamcoder', 'cache', 'models-dev.json')
    await fs.mkdir(path.dirname(modelsDevCache), { recursive: true })
    await fs.writeFile(modelsDevCache, JSON.stringify({ fetchedAt: new Date().toISOString(), catalog: { openai: { models: {} } } }))
    const env = {
      ...process.env,
      DREAMCODER_CONFIG_DIR: tmpDir,
    }

    try {
      const duplicate = Bun.spawn(serverArgs, {
        cwd: process.cwd(),
        env,
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(duplicate.stdout).text(),
        new Response(duplicate.stderr).text(),
        duplicate.exited,
      ])

      const raw = await fs.readFile(path.join(tmpDir, 'dreamcoder', 'diagnostics', 'diagnostics.jsonl'), 'utf-8')
      const event = raw
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { type: string; summary: string })
        .find((entry) => entry.type === 'server_uncaught_exception')

      const expectedMessage = `Failed to start server. Is port ${port} in use?`
      expect({ exitCode, stdout, stderr, summary: event?.summary }).toMatchObject({
        exitCode: 1,
        stdout: '',
        stderr: expect.stringContaining('[Server] Uncaught exception:'),
        summary: expectedMessage,
      })
      expect(stderr).toContain(expectedMessage)
    } finally {
      blocker.stop(true)
    }
  })
})

describe('diagnostics API', () => {
  test('accepts client events and returns an export path', async () => {
    const service = diagnosticsService
    await service.recordEvent({
      type: 'api_unhandled_error',
      severity: 'error',
      summary: 'boom',
    })

    const clientEventReq = new Request('http://localhost:3456/api/diagnostics/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'client_unhandled_rejection',
        severity: 'error',
        summary: 'frontend exploded token=client-secret',
        details: { accessToken: 'client-secret', stack: 'Error: boom' },
      }),
    })
    const clientEventUrl = new URL(clientEventReq.url)
    const clientEventRes = await handleDiagnosticsApi(
      clientEventReq,
      clientEventUrl,
      clientEventUrl.pathname.split('/').filter(Boolean),
    )
    expect(clientEventRes.status).toBe(200)
    const clientEvents = await service.readRecentEvents(10)
    expect(clientEvents[0].type).toBe('client_unhandled_rejection')
    expect(JSON.stringify(clientEvents[0])).toContain('[REDACTED]')
    expect(JSON.stringify(clientEvents[0])).not.toContain('client-secret')

    const exportReq = makeRequest('POST', '/api/diagnostics/export')
    const exportRes = await handleDiagnosticsApi(exportReq.req, exportReq.url, exportReq.segments)
    expect(exportRes.status).toBe(200)
    const exported = await exportRes.json() as { bundle: { path: string } }
    await expect(fs.stat(exported.bundle.path)).resolves.toBeTruthy()
  })
})

describe('redaction', () => {
  test('removes bare provider and GitHub keys but not ordinary words', () => {
    // Built at runtime so secret scanners don't flag fake keys in the source.
    const providerKey = ['sk', 'or', 'v1', 'x'.repeat(20)].join('-')
    const githubToken = `${'ghp'}_${'y'.repeat(30)}`
    const githubPat = `${'github'}_${'pat'}_${'z'.repeat(30)}`
    const text = diagnosticsService.sanitizeString(`keys ${providerKey} ${githubToken} ${githubPat} task-sk-1 sk-short`)
    expect(text).not.toContain(providerKey)
    expect(text).not.toContain(githubToken)
    expect(text).not.toContain(githubPat)
    expect(text).toContain('task-sk-1')
    expect(text).toContain('sk-short')
  })

  test('replaces the home folder in its common spellings only at a path boundary', () => {
    expect(redactHomePath('/Users/al/x and /Users/alice/y', '/Users/al', 'darwin')).toBe('~/x and /Users/alice/y')
    expect(redactHomePath('at /Users/al. Then /Users/al.bak', '/Users/al', 'darwin')).toBe('at ~. Then /Users/al.bak')
    expect(redactHomePath('"/Users/al"', '/Users/al', 'darwin')).toBe('"~"')
    expect(redactHomePath(
      'C:\\Users\\Bob\\a c:/users/bob/b /c/Users/Bob/c C:\\Users\\Bobby',
      'C:\\Users\\Bob',
      'win32',
    )).toBe('~\\a ~/b ~/c C:\\Users\\Bobby')
  })
})
