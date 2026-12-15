import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { browserHostChannel } from '../browserHost/hostChannel.js'
import { BROWSER_MCP_TOKEN_ENV, BROWSER_MCP_URL_ENV } from '../browserHost/names.js'
import { browserSessionTokens } from '../browserHost/sessionTokens.js'
import { FakeDesktop } from '../browserHost/testSupport.js'
import { ConversationService } from '../services/conversationService.js'
import { ProviderService } from '../services/providerService.js'
import { resetTerminalShellEnvironmentCacheForTests } from '../../utils/terminalShellEnvironment.js'
import { PROVIDER_PROXIED_ENV_KEY } from '../../utils/providerProxy.js'

describe('ConversationService', () => {
  let tmpDir: string
  let originalConfigDir: string | undefined
  let originalApiKey: string | undefined
  let originalAuthToken: string | undefined
  let originalBaseUrl: string | undefined
  let originalModel: string | undefined
  let originalEntrypoint: string | undefined
  let originalOAuthToken: string | undefined
  let originalProviderManagedByHost: string | undefined
  let originalDiagnosticsFile: string | undefined
  let originalAttributionHeader: string | undefined
  let originalHome: string | undefined
  let originalPath: string | undefined
  let originalShell: string | undefined
  let originalZdotdir: string | undefined
  let originalNvmDir: string | undefined
  let originalDisableTerminalShellEnv: string | undefined

  beforeEach(async () => {
    // Server tests that run earlier may leave another port set on this static.
    ProviderService.setServerPort(3456)
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dreamcoder-conversation-service-'))
    originalConfigDir = process.env.DREAMCODER_CONFIG_DIR
    originalApiKey = process.env.ANTHROPIC_API_KEY
    originalAuthToken = process.env.ANTHROPIC_AUTH_TOKEN
    originalBaseUrl = process.env.ANTHROPIC_BASE_URL
    originalModel = process.env.ANTHROPIC_MODEL
    originalEntrypoint = process.env.CLAUDE_CODE_ENTRYPOINT
    originalOAuthToken = process.env.CLAUDE_CODE_OAUTH_TOKEN
    originalProviderManagedByHost = process.env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST
    originalDiagnosticsFile = process.env.CLAUDE_CODE_DIAGNOSTICS_FILE
    originalAttributionHeader = process.env.CLAUDE_CODE_ATTRIBUTION_HEADER
    originalHome = process.env.HOME
    originalPath = process.env.PATH
    originalShell = process.env.SHELL
    originalZdotdir = process.env.ZDOTDIR
    originalNvmDir = process.env.NVM_DIR
    originalDisableTerminalShellEnv = process.env.DREAMCODER_DISABLE_TERMINAL_SHELL_ENV

    process.env.DREAMCODER_CONFIG_DIR = tmpDir
    process.env.ANTHROPIC_API_KEY = 'stale-parent-api-key'
    process.env.ANTHROPIC_AUTH_TOKEN = 'test-token'
    process.env.ANTHROPIC_BASE_URL = 'https://example.invalid/anthropic'
    process.env.ANTHROPIC_MODEL = 'test-model'
    process.env.CLAUDE_CODE_OAUTH_TOKEN = 'inherited-parent-oauth-token'
    delete process.env.CLAUDE_CODE_ENTRYPOINT
    delete process.env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST
    delete process.env.CLAUDE_CODE_DIAGNOSTICS_FILE
    delete process.env.CLAUDE_CODE_ATTRIBUTION_HEADER
    process.env.DREAMCODER_DISABLE_TERMINAL_SHELL_ENV = '1'
    resetTerminalShellEnvironmentCacheForTests()
  })

  afterEach(async () => {
    if (originalConfigDir === undefined) delete process.env.DREAMCODER_CONFIG_DIR
    else process.env.DREAMCODER_CONFIG_DIR = originalConfigDir

    if (originalApiKey === undefined) delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY = originalApiKey

    if (originalAuthToken === undefined) delete process.env.ANTHROPIC_AUTH_TOKEN
    else process.env.ANTHROPIC_AUTH_TOKEN = originalAuthToken

    if (originalBaseUrl === undefined) delete process.env.ANTHROPIC_BASE_URL
    else process.env.ANTHROPIC_BASE_URL = originalBaseUrl

    if (originalModel === undefined) delete process.env.ANTHROPIC_MODEL
    else process.env.ANTHROPIC_MODEL = originalModel

    if (originalEntrypoint === undefined) delete process.env.CLAUDE_CODE_ENTRYPOINT
    else process.env.CLAUDE_CODE_ENTRYPOINT = originalEntrypoint

    if (originalOAuthToken === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN
    else process.env.CLAUDE_CODE_OAUTH_TOKEN = originalOAuthToken

    if (originalProviderManagedByHost === undefined) delete process.env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST
    else process.env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST = originalProviderManagedByHost

    if (originalDiagnosticsFile === undefined) delete process.env.CLAUDE_CODE_DIAGNOSTICS_FILE
    else process.env.CLAUDE_CODE_DIAGNOSTICS_FILE = originalDiagnosticsFile

    if (originalAttributionHeader === undefined) delete process.env.CLAUDE_CODE_ATTRIBUTION_HEADER
    else process.env.CLAUDE_CODE_ATTRIBUTION_HEADER = originalAttributionHeader

    if (originalHome === undefined) delete process.env.HOME
    else process.env.HOME = originalHome

    if (originalPath === undefined) delete process.env.PATH
    else process.env.PATH = originalPath

    if (originalShell === undefined) delete process.env.SHELL
    else process.env.SHELL = originalShell

    if (originalZdotdir === undefined) delete process.env.ZDOTDIR
    else process.env.ZDOTDIR = originalZdotdir

    if (originalNvmDir === undefined) delete process.env.NVM_DIR
    else process.env.NVM_DIR = originalNvmDir

    if (originalDisableTerminalShellEnv === undefined) delete process.env.DREAMCODER_DISABLE_TERMINAL_SHELL_ENV
    else process.env.DREAMCODER_DISABLE_TERMINAL_SHELL_ENV = originalDisableTerminalShellEnv

    resetTerminalShellEnvironmentCacheForTests()
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  async function writeFakeZsh(filePath: string) {
    await fs.writeFile(
      filePath,
      [
        '#!/bin/sh',
        'command=',
        'while [ "$#" -gt 0 ]; do',
        '  if [ "$1" = "-c" ]; then',
        '    shift',
        '    command="$1"',
        '    break',
        '  fi',
        '  shift',
        'done',
        'if [ -f "$HOME/.zshrc" ]; then',
        '  . "$HOME/.zshrc" </dev/null >/dev/null 2>/dev/null || true',
        'fi',
        'exec /bin/sh -c "$command"',
        '',
      ].join('\n'),
      { mode: 0o755 },
    )
  }

  test('keeps inherited provider env when no desktop provider config exists', async () => {
    const service = new ConversationService() as any
    const env = (await service.buildChildEnv('D:\\workspace\\code\\myself_code\\dreamcoder')) as Record<string, string>

    expect(env.ANTHROPIC_AUTH_TOKEN).toBe('test-token')
    expect(env.ANTHROPIC_BASE_URL).toBe('https://example.invalid/anthropic')
    expect(env.ANTHROPIC_MODEL).toBe('test-model')
    expect(env.CLAUDE_CODE_ATTRIBUTION_HEADER).toBe('0')
    expect(env.CLAUDE_CODE_DIAGNOSTICS_FILE).toBe(path.join(tmpDir, 'dreamcoder', 'diagnostics', 'cli-diagnostics.jsonl'))
    expect(env.CLAUDE_COWORK_MEMORY_PATH_OVERRIDE).toBe(
      `${path.join(tmpDir, 'projects', 'D--workspace-code-myself-code-dreamcoder', 'memory')}${path.sep}`,
    )
    await expect(fs.stat(path.dirname(env.CLAUDE_CODE_DIAGNOSTICS_FILE))).resolves.toBeTruthy()
  })

  test('buildChildEnv pins desktop memory to the current sanitized project directory', async () => {
    const service = new ConversationService() as any
    const workDir = path.join(tmpDir, 'workspace', 'myself_code', 'dreamcoder')
    await fs.mkdir(workDir, { recursive: true })

    const env = (await service.buildChildEnv(workDir)) as Record<string, string>

    expect(env.CLAUDE_COWORK_MEMORY_PATH_OVERRIDE).toBe(
      `${path.join(tmpDir, 'projects', sanitizeMemoryPath(workDir), 'memory')}${path.sep}`,
    )
    expect(env.CLAUDE_COWORK_MEMORY_PATH_OVERRIDE).toContain('myself-code')
    expect(env.CLAUDE_COWORK_MEMORY_PATH_OVERRIDE).not.toContain('myself_code')
  })

  test('buildChildEnv tells the CLI it runs in the DreamCoder app', async () => {
    const service = new ConversationService() as any
    const workDir = path.join(tmpDir, 'workspace', 'host')
    await fs.mkdir(workDir, { recursive: true })

    const env = (await service.buildChildEnv(workDir)) as Record<string, string>

    expect(env.DREAMCODER_DESKTOP_HOST).toBe('1')
  })

  test.skipIf(process.platform === 'win32')('buildChildEnv inherits exported terminal shell variables for desktop CLI sessions', async () => {
    const shellPath = path.join(tmpDir, 'zsh')
    const nodeBin = path.join(tmpDir, 'node-bin')
    const nvmDir = path.join(tmpDir, '.nvm')
    await fs.mkdir(nodeBin, { recursive: true })
    await fs.mkdir(nvmDir, { recursive: true })
    await writeFakeZsh(shellPath)
    await fs.writeFile(
      path.join(tmpDir, '.zshrc'),
      [
        `export NVM_DIR="${nvmDir}"`,
        `export PATH="${nodeBin}:$PATH"`,
        '',
      ].join('\n'),
    )

    delete process.env.DREAMCODER_DISABLE_TERMINAL_SHELL_ENV
    process.env.HOME = tmpDir
    process.env.SHELL = shellPath
    process.env.PATH = '/usr/bin:/bin'
    delete process.env.ZDOTDIR
    delete process.env.NVM_DIR
    resetTerminalShellEnvironmentCacheForTests()

    const service = new ConversationService() as any
    const env = (await service.buildChildEnv(tmpDir)) as Record<string, string>

    expect(env.NVM_DIR).toBe(nvmDir)
    expect(env.PATH.split(path.delimiter)[0]).toBe(nodeBin)
    expect(env.PATH.split(path.delimiter)).toContain('/usr/bin')
  })

  test('strips inherited provider env when desktop provider config exists', async () => {
    const dreamcoderDir = path.join(tmpDir, 'dreamcoder')
    await fs.mkdir(dreamcoderDir, { recursive: true })
    await fs.writeFile(
      path.join(dreamcoderDir, 'providers.json'),
      JSON.stringify({ activeId: null, providers: [] }),
      'utf-8',
    )

    const service = new ConversationService() as any
    const env = (await service.buildChildEnv('D:\\workspace\\code\\myself_code\\dreamcoder')) as Record<string, string>

    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined()
    expect(env.ANTHROPIC_BASE_URL).toBeUndefined()
    expect(env.ANTHROPIC_MODEL).toBeUndefined()
  })

  test('buildChildEnv injects General network timeout and manual proxy for CLI requests', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'settings.json'),
      JSON.stringify({
        network: {
          aiRequestTimeoutMs: 180_000,
          proxy: {
            mode: 'manual',
            url: ' http://127.0.0.1:7890 ',
          },
        },
      }),
      'utf-8',
    )

    const originalNoProxy = process.env.NO_PROXY
    const originalLowerNoProxy = process.env.no_proxy
    process.env.NO_PROXY = 'corp.internal'
    delete process.env.no_proxy
    try {
      const service = new ConversationService() as any
      const env = (await service.buildChildEnv('/tmp')) as Record<string, string>

      expect(env.API_TIMEOUT_MS).toBe('180000')
      expect(env.CLAUDE_ENABLE_STREAM_WATCHDOG).toBe('1')
      expect(env.CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK).toBe('1')
      expect(env.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBe('180000')
      expect(env.HTTP_PROXY).toBe('http://127.0.0.1:7890')
      expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:7890')
      expect(env.NO_PROXY).toBe('corp.internal,127.0.0.1,localhost,::1')
    } finally {
      if (originalNoProxy === undefined) delete process.env.NO_PROXY
      else process.env.NO_PROXY = originalNoProxy
      if (originalLowerNoProxy === undefined) delete process.env.no_proxy
      else process.env.no_proxy = originalLowerNoProxy
    }
  })

  test('buildChildEnv drops an inherited local proxy marker when the host chooses the provider', async () => {
    const originalProxied = process.env[PROVIDER_PROXIED_ENV_KEY]
    process.env[PROVIDER_PROXIED_ENV_KEY] = '1'
    try {
      const service = new ConversationService() as any
      const env = (await service.buildChildEnv('/tmp', undefined, { providerId: null })) as Record<string, string>

      expect(env[PROVIDER_PROXIED_ENV_KEY]).toBeUndefined()
    } finally {
      if (originalProxied === undefined) delete process.env[PROVIDER_PROXIED_ENV_KEY]
      else process.env[PROVIDER_PROXIED_ENV_KEY] = originalProxied
    }
  })

  test('buildChildEnv gives a session of a connected desktop a browser endpoint and its own token', async () => {
    const desktop = new FakeDesktop(browserHostChannel)
    try {
      const service = new ConversationService() as any
      const sdkUrl = 'ws://127.0.0.1:4000/sdk/session-a?token=x'
      const env = (await service.buildChildEnv(tmpDir, sdkUrl, undefined, 'session-a')) as Record<string, string>
      expect(env[BROWSER_MCP_URL_ENV]).toBe('http://127.0.0.1:4000/browser-mcp')
      expect(browserSessionTokens.resolve(env[BROWSER_MCP_TOKEN_ENV]!)).toBe('session-a')
      const other = (await service.buildChildEnv(tmpDir, sdkUrl, undefined, 'session-b')) as Record<string, string>
      expect(other[BROWSER_MCP_TOKEN_ENV]).not.toBe(env[BROWSER_MCP_TOKEN_ENV])
      browserSessionTokens.revoke('session-a')
      browserSessionTokens.revoke('session-b')
    } finally {
      desktop.disconnect()
      browserHostChannel.setToken(null)
    }
  })

  test('buildChildEnv enables session links and flushes the transcript before results', async () => {
    const service = new ConversationService() as any
    const env = (await service.buildChildEnv(tmpDir)) as Record<string, string>
    expect(env.DREAMCODER_SESSION_LINKS).toBe('1')
    expect(env.DREAMCODER_ARTIFACT_EDIT_LOCKS).toBe('1')
    expect(env.CLAUDE_CODE_EAGER_FLUSH).toBe('1')
  })

  test('sendMessage writes an origin to the SDK message only when given one', () => {
    const service = new ConversationService() as any
    const sent: any[] = []
    service.sessions.set('s1', { sdkSocket: { send: (line: string) => sent.push(JSON.parse(line)) }, pendingOutbound: [] })
    const origin = { kind: 'session', sessionId: 'a', name: 'lead', purpose: 'message' }

    service.sendMessage('s1', 'from a person')
    service.sendMessage('s1', 'from a session', undefined, 'uuid-1', origin)

    expect('origin' in sent[0]).toBe(false)
    expect(sent[1].origin).toEqual(origin)
    expect(sent[1].uuid).toBe('uuid-1')
  })

  test('sendMessage carries reports only when there are some', () => {
    const service = new ConversationService() as any
    const sent: any[] = []
    service.sessions.set('s1', { sdkSocket: { send: (line: string) => sent.push(JSON.parse(line)) }, pendingOutbound: [] })
    const origin = { kind: 'session', sessionId: 'c', name: 'worker', purpose: 'report', summary: 'half way' }

    service.sendMessage('s1', 'next', undefined, undefined, undefined, [])
    service.sendMessage('s1', 'next', undefined, undefined, undefined, [{ message: 'progress', origin }])

    expect('reports' in sent[0]).toBe(false)
    expect(sent[1].reports).toEqual([{ message: 'progress', origin }])
  })

  test('respondToHostRequest answers with a success or an error control response', () => {
    const service = new ConversationService() as any
    const sent: any[] = []
    service.sessions.set('s1', { sdkSocket: { send: (line: string) => sent.push(JSON.parse(line)) }, pendingOutbound: [] })

    service.respondToHostRequest('s1', 'r1', { response: { delivered: true } })
    service.respondToHostRequest('s1', 'r2', { error: 'nope' })

    expect(sent).toEqual([
      { type: 'control_response', response: { subtype: 'success', request_id: 'r1', response: { delivered: true } } },
      { type: 'control_response', response: { subtype: 'error', request_id: 'r2', error: 'nope' } },
    ])
  })

  test('buildChildEnv gives no browser endpoint when no desktop browser is connected', async () => {
    const service = new ConversationService() as any
    const env = (await service.buildChildEnv(tmpDir, 'ws://127.0.0.1:4000/sdk/session-a?token=x', undefined, 'session-a')) as Record<string, string>
    expect(env[BROWSER_MCP_URL_ENV]).toBeUndefined()
    expect(env[BROWSER_MCP_TOKEN_ENV]).toBeUndefined()
  })

  test('buildChildEnv turns on agent teams only when the desktop setting is on', async () => {
    const previous = process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS
    process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS = '1'
    try {
      const service = new ConversationService() as any

      await fs.writeFile(path.join(tmpDir, 'settings.json'), JSON.stringify({}), 'utf-8')
      let env = (await service.buildChildEnv('/tmp')) as Record<string, string>
      expect(env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS).toBeUndefined()

      await fs.writeFile(path.join(tmpDir, 'settings.json'), JSON.stringify({ agentTeamsEnabled: true }), 'utf-8')
      env = (await service.buildChildEnv('/tmp')) as Record<string, string>
      expect(env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS).toBe('1')

      await fs.writeFile(path.join(tmpDir, 'settings.json'), JSON.stringify({ agentTeamsEnabled: false }), 'utf-8')
      env = (await service.buildChildEnv('/tmp')) as Record<string, string>
      expect(env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS).toBeUndefined()
    } finally {
      if (previous === undefined) delete process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS
      else process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS = previous
    }
  })

  test('buildChildEnv injects explicit provider runtime env for session-scoped providers', async () => {
    const providerService = new ProviderService()
    const provider = await providerService.addProvider({
      presetId: 'custom',
      name: 'Packy',
      apiKey: 'provider-key',
      baseUrl: 'https://api.packy.example',
      apiFormat: 'openai_chat',
      models: [{ id: 'kimi-k2.6' }],
    })

    const service = new ConversationService() as any
    const env = (await service.buildChildEnv('/tmp', undefined, {
      providerId: provider.id,
    })) as Record<string, string>

    expect(env.ANTHROPIC_BASE_URL).toBe(`http://127.0.0.1:3456/proxy/providers/${provider.id}`)
    expect(env.ANTHROPIC_API_KEY).toBe('proxy-managed')
    expect(env.ANTHROPIC_MODEL).toBe('kimi-k2.6')
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('kimi-k2.6')
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('kimi-k2.6')
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('kimi-k2.6')
    expect(env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST).toBe('1')
    expect(env.CLAUDE_CODE_ATTRIBUTION_HEADER).toBe('0')
    expect(env.CLAUDE_CODE_ENTRYPOINT).toBeUndefined()
  })

  test('buildChildEnv uses the session-selected model for session-scoped providers', async () => {
    const providerService = new ProviderService()
    const provider = await providerService.addProvider({
      presetId: 'custom',
      name: 'Switchable',
      apiKey: 'provider-key',
      baseUrl: 'https://api.switchable.example',
      apiFormat: 'openai_chat',
      models: [
        { id: 'old-provider-main' },
        { id: 'new-provider-haiku' },
        { id: 'new-provider-sonnet' },
        { id: 'new-provider-opus' },
      ],
      fastModel: 'new-provider-haiku',
    })

    const service = new ConversationService() as any
    const env = (await service.buildChildEnv('/tmp', undefined, {
      providerId: provider.id,
      model: 'new-provider-sonnet',
    })) as Record<string, string>

    expect(env.ANTHROPIC_BASE_URL).toBe(`http://127.0.0.1:3456/proxy/providers/${provider.id}`)
    expect(env.ANTHROPIC_MODEL).toBe('new-provider-sonnet')
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('new-provider-sonnet')
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('new-provider-sonnet')
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('new-provider-haiku')
    expect(env.ANTHROPIC_SMALL_FAST_MODEL).toBe('new-provider-haiku')
    expect(env.CLAUDE_CODE_ATTRIBUTION_HEADER).toBe('0')
  })

  test('buildChildEnv clears stale api key for bearer-token providers', async () => {
    const providerService = new ProviderService()
    const provider = await providerService.addProvider({
      presetId: 'deepseek',
      name: 'DeepSeek',
      apiKey: 'provider-key',
      baseUrl: 'https://api.deepseek.com/anthropic',
      apiFormat: 'anthropic',
      models: [{ id: 'deepseek-v4-pro' }, { id: 'deepseek-v4-flash' }],
      fastModel: 'deepseek-v4-flash',
    })

    const service = new ConversationService() as any
    const env = (await service.buildChildEnv('/tmp', undefined, {
      providerId: provider.id,
      model: 'deepseek-v4-pro',
    })) as Record<string, string>

    expect(env.ANTHROPIC_BASE_URL).toBe('https://api.deepseek.com/anthropic')
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe('provider-key')
    expect(env.ANTHROPIC_API_KEY).toBe('')
    expect(env.ANTHROPIC_MODEL).toBe('deepseek-v4-pro')
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL_SUPPORTED_CAPABILITIES).toBeUndefined()
    expect(JSON.parse(env.DREAMCODER_MODEL_RULES!).models['deepseek-v4-pro'].effortLevels).toEqual(['low', 'high', 'max'])
    expect(env.CLAUDE_CODE_ATTRIBUTION_HEADER).toBe('0')
  })

  test('buildChildEnv drops an inherited model rules variable for an official Anthropic provider', async () => {
    const original = process.env.DREAMCODER_MODEL_RULES
    process.env.DREAMCODER_MODEL_RULES = '{"stale":true}'
    try {
      const provider = await new ProviderService().addProvider({
        presetId: 'custom',
        name: 'Anthropic',
        apiKey: 'provider-key',
        baseUrl: 'https://api.anthropic.com',
        apiFormat: 'anthropic',
        models: [{ id: 'claude-opus-4-7' }],
      })

      const service = new ConversationService() as any
      const env = (await service.buildChildEnv('/tmp', undefined, {
        providerId: provider.id,
        model: 'claude-opus-4-7',
      })) as Record<string, string>

      expect(env.DREAMCODER_MODEL_RULES).toBeUndefined()
    } finally {
      if (original === undefined) delete process.env.DREAMCODER_MODEL_RULES
      else process.env.DREAMCODER_MODEL_RULES = original
    }
  })


  test('buildChildEnv does not leak inherited CLAUDE_CODE_OAUTH_TOKEN', async () => {
    const dreamcoderDir = path.join(tmpDir, 'dreamcoder')
    await fs.mkdir(dreamcoderDir, { recursive: true })
    await fs.writeFile(
      path.join(dreamcoderDir, 'settings.json'),
      JSON.stringify({ env: {} }),
      'utf-8',
    )

    const service = new ConversationService() as any
    const env = (await service.buildChildEnv('/tmp')) as Record<string, string>

    expect(env.CLAUDE_CODE_ENTRYPOINT).toBeUndefined()
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined()
  })

  test('buildChildEnv injects the desktop server URL for sdk sessions', async () => {
    const service = new ConversationService() as any
    const env = (await service.buildChildEnv(
      '/tmp',
      'ws://127.0.0.1:3456/sdk/test-session?token=test-token',
    )) as Record<string, string>

    expect(env.DREAMCODER_COMPUTER_USE_HOST_BUNDLE_ID).toBeUndefined()
    expect(env.DREAMCODER_DESKTOP_SERVER_URL).toBe('http://127.0.0.1:3456')
    expect(env.CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING).toBe('1')
    expect(env.CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS).toBe('1')
    expect(env.DREAMCODER_SHOW_UI).toBe('1')
  })

  test('uses bun entrypoint fallback on Windows dev mode', () => {
    const service = new ConversationService() as any
    const args = service.resolveCliArgs(['--print'])

    if (process.platform === 'win32') {
      expect(args[0]).toBe(process.execPath)
      expect(args[1]).toBe('--preload')
      expect(args[2]).toContain('preload.ts')
      expect(args[3]).toContain(path.join('src', 'entrypoints', 'cli.tsx'))
    } else {
      expect(args[0]).toContain(path.join('bin', 'dreamcoder'))
    }
  })

  test('buildSessionCliArgs enables partial assistant messages for desktop streaming', () => {
    const service = new ConversationService() as any
    const args = service.buildSessionCliArgs(
      '123e4567-e89b-12d3-a456-426614174000',
      'ws://127.0.0.1:3456/sdk/test-session?token=test-token',
      false,
      { permissionMode: 'bypassPermissions' },
    ) as string[]

    expect(args).toContain('--include-partial-messages')
    expect(args).toContain('--sdk-url')
    expect(args).toContain('--replay-user-messages')
  })

  test('buildChildEnv asks desktop SDK sessions to wait briefly for MCP tools', async () => {
    const service = new ConversationService() as any
    const env = (await service.buildChildEnv(
      '/tmp',
      'ws://127.0.0.1:3456/sdk/test-session?token=test-token',
    )) as Record<string, string>

    expect(env.DREAMCODER_DESKTOP_AWAIT_MCP).toBe('1')
    expect(env.DREAMCODER_DESKTOP_AWAIT_MCP_TIMEOUT_MS).toBe('5000')
  })

  test('buildSessionCliArgs forwards the selected runtime model and effort to the CLI process', () => {
    const service = new ConversationService() as any
    const args = service.buildSessionCliArgs(
      '123e4567-e89b-12d3-a456-426614174000',
      'ws://127.0.0.1:3456/sdk/test-session?token=test-token',
      false,
      {
        model: 'model-b-opus',
        effort: 'max',
      },
    ) as string[]

    expect(args).toContain('--model')
    expect(args).toContain('model-b-opus')
    expect(args).toContain('--effort')
    expect(args).toContain('max')
  })

  test('buildSessionCliArgs starts pending desktop worktrees through the native CLI flag', () => {
    const service = new ConversationService() as any
    const args = service.buildSessionCliArgs(
      '123e4567-e89b-12d3-a456-426614174000',
      'ws://127.0.0.1:3456/sdk/test-session?token=test-token',
      false,
      undefined,
      {
        requestedWorkDir: '/tmp/source-repo',
        repoRoot: '/tmp/source-repo',
        branch: 'feature/rail',
        worktree: true,
        baseRef: 'feature/rail',
        worktreeSlug: 'desktop-feature-rail-123e4567',
      },
    ) as string[]

    expect(args).toContain('--worktree')
    expect(args).toContain('desktop-feature-rail-123e4567')
    expect(args).toContain('--worktree-base-ref')
    expect(args).toContain('feature/rail')
  })

  test('buildChildEnv injects the per-launch proxy token into CLI env without persisting it to settings.json', async () => {
    const previousProxyToken = ProviderService.getProxyToken()
    const proxyToken = 'f'.repeat(64)
    ProviderService.setProxyToken(proxyToken)
    try {
      const providerService = new ProviderService()
      const provider = await providerService.addProvider({
        presetId: 'custom',
        name: 'Proxied OpenAI',
        apiKey: 'upstream-secret-key',
        baseUrl: 'https://api.openai.example/v1',
        apiFormat: 'openai_chat',
        models: [{ id: 'gpt-5-mini' }],
      })
      await providerService.activateProvider(provider.id)

      const settingsRaw = await fs.readFile(path.join(tmpDir, 'dreamcoder', 'settings.json'), 'utf-8')
      const settingsJson = JSON.parse(settingsRaw) as { env?: Record<string, string> }
      expect(settingsJson.env?.ANTHROPIC_API_KEY).toBe('proxy-managed')
      expect(settingsRaw).not.toContain(proxyToken)

      const service = new ConversationService() as any
      const explicitEnv = (await service.buildChildEnv('/tmp', undefined, {
        providerId: provider.id,
        model: 'gpt-5-mini',
      })) as Record<string, string>
      expect(explicitEnv.ANTHROPIC_API_KEY).toBe(proxyToken)

      const defaultEnv = (await service.buildChildEnv('/tmp')) as Record<string, string>
      expect(defaultEnv.ANTHROPIC_API_KEY).toBe(proxyToken)
    } finally {
      ProviderService.setProxyToken(previousProxyToken)
    }
  })
})

function sanitizeMemoryPath(value: string): string {
  return value.replace(/[^a-zA-Z0-9]/g, '-')
}
