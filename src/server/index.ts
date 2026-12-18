import { randomBytes } from 'node:crypto'
import { handleApiRequest } from './router.js'
import { serverWebSocket, type ServerSocketData } from './ws/serverSocket.js'
import { createTerminalSocketData } from './ws/terminalSocket.js'
import { resolveCors, type CorsResolution } from './middleware/cors.js'
import { requireAuth, requireH5Token } from './middleware/auth.js'
import { teamWatcher } from './services/teamWatcher.js'
import { cronScheduler } from './services/cronScheduler.js'
import { handleProxyRequest } from './proxy/handler.js'
import { ProviderService } from './services/providerService.js'
import { ensureDesktopCliLauncherInstalled } from './services/desktopCliLauncherService.js'
import { enableConfigs } from '../utils/config.js'
import { diagnosticsService } from './services/diagnosticsService.js'
import { ensurePersistentStorageUpgraded } from './services/persistentStorageMigrations.js'
import { handleStaticH5Request } from './staticH5.js'
import { handleUiPageRequest, isUiPageRequest } from './uiPageHost.js'
import { SESSION_ID_PATTERN } from './sessionId.js'
import {
  classifyH5Request,
  isDesktopOnlyPath,
  isLocalNonBrowserRequest,
  resolveTrustedDesktopOrigins,
  shouldBlockDisabledH5Access,
  shouldRequireH5Token,
  type H5RequestContext,
} from './h5AccessPolicy.js'
import { browserHostChannel, createBrowserHostSocketData } from './browserHost/hostChannel.js'
import { BROWSER_HOST_PATH } from './browserHost/protocol.js'
import { BROWSER_MCP_PATH } from './browserHost/names.js'
import { handleBrowserMcpRequest } from './browserHost/mcpEndpoint.js'
import { getBrowserRuntime } from './browserHost/runtime.js'
import { handleWebCloneRoute } from './browserHost/webClone.js'
import { WEB_CLONE_BROWSER_PATH } from './browserHost/names.js'
import { startLaunchTokenReader } from './browserHost/stdinToken.js'
import { H5AccessService } from './services/h5AccessService.js'
import { startModelsDevRefresh } from './services/modelsDev/modelsDevRefresh.js'
import { setServerEndpoint } from './ws/sessionRuntime.js'

function readArgValue(flag: string): string | undefined {
  const args = process.argv.slice(2)
  const index = args.indexOf(flag)
  if (index === -1) return undefined
  return args[index + 1]
}

function hasArgFlag(flag: string): boolean {
  return process.argv.slice(2).includes(flag)
}

function resolveServerOptions() {
  const portArg = readArgValue('--port')
  const port = Number.parseInt(portArg || process.env.SERVER_PORT || '3456', 10)
  const host = readArgValue('--host') || process.env.SERVER_HOST || '127.0.0.1'
  const cliPath = readArgValue('--cli-path')
  const authRequired = hasArgFlag('--auth-required')
  const desktopAuth = hasArgFlag('--desktop-auth')

  if (cliPath) {
    process.env.CLAUDE_CLI_PATH = cliPath
  }

  return { port, host, authRequired, desktopAuth }
}

const SERVER_OPTIONS = resolveServerOptions()
const PORT = SERVER_OPTIONS.port
const HOST = SERVER_OPTIONS.host

function withCors(response: Response, cors: CorsResolution): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(cors.headers)) {
    headers.set(key, value)
  }
  return new Response(response.body, {
    status: response.status,
    headers,
  })
}

function corsRejectedResponse(cors: CorsResolution): Response {
  return Response.json(
    { error: 'CORS origin not allowed' },
    { status: 403, headers: cors.headers },
  )
}

function h5AccessControlRejectedResponse(): Response {
  return Response.json(
    {
      error: 'Forbidden',
      message: 'H5 access settings can only be changed from the local desktop app.',
    },
    { status: 403 },
  )
}

function h5AccessDisabledResponse(): Response {
  return Response.json(
    {
      error: 'Forbidden',
      message: 'H5 access is disabled. Enable H5 access from the local desktop app first.',
    },
    { status: 403 },
  )
}

function desktopOnlyRejectedResponse(): Response {
  return Response.json(
    {
      error: 'Forbidden',
      message: 'This feature is only available in the local desktop app.',
    },
    { status: 403 },
  )
}

function isH5AccessControlRequest(
  req: Request,
  url: URL,
  context: H5RequestContext,
): boolean {
  if (!url.pathname.startsWith('/api/h5-access')) {
    return false
  }

  if (url.pathname === '/api/h5-access/verify') {
    return false
  }

  return classifyH5Request(req, url, context) !== 'local-trusted'
}

function originFromUrl(value: string | null): string | null {
  if (!value) {
    return null
  }

  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

export type StartServerOptions = {
  desktopAuth?: boolean
  desktopToken?: string | null
  stdinStream?: ReadableStream<Uint8Array> | null
  onLaunchTokenError?: (error: unknown) => void
}

const LAUNCH_TOKEN_READ_TIMEOUT_MS = 2_000

export function startServer(port = PORT, host = HOST, options?: StartServerOptions) {
  enableConfigs()
  diagnosticsService.installConsoleCapture()
  diagnosticsService.installProcessCapture()
  ProviderService.setServerPort(port)
  const localConnectHost =
    host === '0.0.0.0' || host === '127.0.0.1' || host === 'localhost'
      ? '127.0.0.1'
      : host

  const forceAuth =
    SERVER_OPTIONS.authRequired ||
    process.env.SERVER_AUTH_REQUIRED === '1'
  const requireDesktopToken = options?.desktopAuth ?? SERVER_OPTIONS.desktopAuth
  let desktopToken: string | null = options?.desktopToken ?? null
  const proxyToken: string | null = requireDesktopToken ? randomBytes(32).toString('hex') : null
  const trustedDesktopOrigins = resolveTrustedDesktopOrigins()
  ProviderService.setProxyToken(proxyToken)
  const h5AccessService = new H5AccessService()

  const needStdinDesktopToken = requireDesktopToken && !desktopToken
  const tokenStream = options?.stdinStream !== undefined
    ? options.stdinStream
    : (!process.stdin.isTTY && options?.desktopToken === undefined ? Bun.stdin.stream() : null)
  const launchTokensReady = needStdinDesktopToken || tokenStream
    ? startLaunchTokenReader(
      browserHostChannel,
      tokenStream,
      (token) => {
        desktopToken = token
      },
      {
        timeoutMs: LAUNCH_TOKEN_READ_TIMEOUT_MS,
        requireTokens: needStdinDesktopToken,
      },
    )
    : Promise.resolve({ browserHostToken: null, desktopToken: null })

  let server: ReturnType<typeof Bun.serve<ServerSocketData>>

  if (needStdinDesktopToken) {
    void launchTokensReady.catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`[Server] Fatal startup error: ${message}`)
      server?.stop(true)
      options?.onLaunchTokenError?.(error)
    })
  }

  try {
    server = Bun.serve<ServerSocketData>({
      port,
      hostname: host,
      idleTimeout: 60,

      async fetch(req, server) {
        if (requireDesktopToken && !desktopToken) {
          await launchTokensReady.catch(() => undefined)
        }
        await ensurePersistentStorageUpgraded()
        const url = new URL(req.url)
        const origin = req.headers.get('Origin')
        const clientAddress = server.requestIP(req)?.address ?? null
        const h5RequestContext: H5RequestContext = {
          clientAddress,
          trustedDesktopOrigins,
          ...(requireDesktopToken ? { requireDesktopToken: true, desktopToken, proxyToken } : {}),
        }
        const h5Settings = await h5AccessService.getSettings()
        const h5PublicOrigin = originFromUrl(h5Settings.publicBaseUrl)
        const cors = await resolveCors(origin, url.origin, {
          h5Enabled: h5Settings.enabled,
          explicitAuthRequired: forceAuth,
          trustedDesktopOrigins,
          isOriginAllowed: async (candidateOrigin) =>
            candidateOrigin === h5PublicOrigin ||
            await h5AccessService.isOriginAllowed(candidateOrigin),
        })
        const authRequired = shouldRequireH5Token({
          request: req,
          url,
          h5Enabled: h5Settings.enabled,
          context: h5RequestContext,
        })
        const h5AccessDisabledBlocked = shouldBlockDisabledH5Access({
          request: req,
          url,
          h5Enabled: h5Settings.enabled,
          explicitAuthRequired: forceAuth,
          context: h5RequestContext,
        })
        const h5AccessControlBlocked = isH5AccessControlRequest(req, url, h5RequestContext)

        if (h5AccessControlBlocked) {
          return h5AccessControlRejectedResponse()
        }

        if (h5AccessDisabledBlocked) {
          return h5AccessDisabledResponse()
        }

        if (isDesktopOnlyPath(url.pathname) && classifyH5Request(req, url, h5RequestContext) !== 'local-trusted') {
          return desktopOnlyRejectedResponse()
        }

        if (url.pathname === BROWSER_HOST_PATH) {
          if (!isLocalNonBrowserRequest(clientAddress, origin)) {
            return new Response('Forbidden', { status: 403 })
          }
          getBrowserRuntime()
          if (server.upgrade(req, { data: createBrowserHostSocketData() })) return undefined
          return new Response('WebSocket upgrade failed', { status: 400 })
        }

        if (url.pathname === BROWSER_MCP_PATH) {
          if (!isLocalNonBrowserRequest(clientAddress, origin)) {
            return new Response('Forbidden', { status: 403 })
          }
          const { service, tokens } = getBrowserRuntime()
          return handleBrowserMcpRequest(req, { service, tokens, version: process.env.APP_VERSION ?? '0.0.0' })
        }

        if (url.pathname === WEB_CLONE_BROWSER_PATH || url.pathname.startsWith(`${WEB_CLONE_BROWSER_PATH}/`)) {
          const { webClone } = getBrowserRuntime()
          return handleWebCloneRoute(req, url, { clientAddress, origin }, { browsers: webClone, upgrade: (data) => server.upgrade(req, { data }) })
        }

        if (req.method === 'OPTIONS') {
          if (cors.rejected) {
            return corsRejectedResponse(cors)
          }
          return new Response(null, { status: 204, headers: cors.headers })
        }

        if (url.pathname === '/terminal') {
          if (cors.rejected) {
            return corsRejectedResponse(cors)
          }

          if (forceAuth) {
            const authError = await requireAuth(req, url.searchParams.get('token'))
            if (authError) {
              return withCors(authError, cors)
            }
          }

          if (server.upgrade(req, { data: createTerminalSocketData(url) })) return undefined
          return new Response('WebSocket upgrade failed', { status: 400 })
        }

        if (url.pathname.startsWith('/ws/')) {
          if (cors.rejected) {
            return corsRejectedResponse(cors)
          }

          if (authRequired) {
            const authError = await requireH5Token(req, url.searchParams.get('token'))
            if (authError) {
              return withCors(authError, cors)
            }
          } else if (forceAuth) {
            const authError = await requireAuth(req, url.searchParams.get('token'))
            if (authError) {
              return withCors(authError, cors)
            }
          }

          const sessionId = url.pathname.split('/').pop() || ''
          if (!sessionId || !SESSION_ID_PATTERN.test(sessionId)) {
            return new Response('Invalid session ID', { status: 400 })
          }
          const upgraded = server.upgrade(req, {
            data: {
              sessionId,
              connectedAt: Date.now(),
              channel: 'client',
              clientKind: url.searchParams.get('client') === 'h5' ? 'h5' : 'desktop',
              sdkToken: null,
            },
          })
          if (upgraded) return undefined
          return new Response('WebSocket upgrade failed', { status: 400 })
        }

        if (url.pathname.startsWith('/sdk/')) {
          if (classifyH5Request(req, url, h5RequestContext) !== 'internal-sdk') {
            return h5AccessControlRejectedResponse()
          }

          if (cors.rejected) {
            return corsRejectedResponse(cors)
          }

          if (forceAuth) {
            const authError = await requireAuth(req, url.searchParams.get('token'))
            if (authError) {
              return withCors(authError, cors)
            }
          }

          const sessionId = url.pathname.split('/').pop() || ''
          if (!sessionId || !SESSION_ID_PATTERN.test(sessionId)) {
            return new Response('Invalid session ID', { status: 400 })
          }
          const upgraded = server.upgrade(req, {
            data: {
              sessionId,
              connectedAt: Date.now(),
              channel: 'sdk',
              clientKind: 'desktop',
              sdkToken: url.searchParams.get('token'),
            },
          })
          if (upgraded) return undefined
          return new Response('WebSocket upgrade failed', { status: 400 })
        }

        if (url.pathname.startsWith('/api/')) {
          if (cors.rejected) {
            return corsRejectedResponse(cors)
          }

          if (authRequired) {
            const authError = await requireH5Token(req)
            if (authError) {
              return withCors(authError, cors)
            }
          } else if (forceAuth) {
            const authError = await requireAuth(req)
            if (authError) {
              return withCors(authError, cors)
            }
          }

          try {
            const response = await handleApiRequest(req, url)
            return withCors(response, cors)
          } catch (error) {
            void diagnosticsService.recordEvent({
              type: 'api_request_failed',
              severity: 'error',
              summary: error instanceof Error ? error.message : String(error),
              details: { path: url.pathname, method: req.method, error },
            })
            console.error('[Server] API error:', error)
            return withCors(Response.json(
              { error: 'Internal server error' },
              { status: 500 },
            ), cors)
          }
        }

        if (isUiPageRequest(url)) {
          return handleUiPageRequest(req, url)
        }

        if (url.pathname.startsWith('/proxy/')) {
          if (cors.rejected) {
            return corsRejectedResponse(cors)
          }

          if (authRequired) {
            const authError = await requireH5Token(req)
            if (authError) {
              return withCors(authError, cors)
            }
          } else if (forceAuth) {
            const authError = await requireAuth(req)
            if (authError) {
              return withCors(authError, cors)
            }
          }
          try {
            const response = await handleProxyRequest(req, url, server)
            return withCors(response, cors)
          } catch (error) {
            void diagnosticsService.recordEvent({
              type: 'proxy_request_failed',
              severity: 'error',
              summary: error instanceof Error ? error.message : String(error),
              details: { path: url.pathname, method: req.method, error },
            })
            console.error('[Server] Proxy error:', error)
            return withCors(Response.json(
              { type: 'error', error: { type: 'api_error', message: 'Internal proxy error' } },
              { status: 500 },
            ), cors)
          }
        }

        if (url.pathname === '/health') {
          if (cors.rejected) {
            return corsRejectedResponse(cors)
          }

          return Response.json(
            { status: 'ok', timestamp: new Date().toISOString() },
            { headers: cors.headers },
          )
        }

        const staticResponse = await handleStaticH5Request(req, url)
        if (staticResponse) {
          return staticResponse
        }

        return new Response('Not Found', { status: 404 })
      },

      websocket: serverWebSocket,
    })
  } catch (error) {
    const message = error instanceof Error && error.message
      ? error.message
      : `Failed to start server. Is port ${port} in use?`
    throw new Error(message, { cause: error })
  }

  setServerEndpoint({ serverHost: localConnectHost, serverPort: server.port ?? port })

  teamWatcher.start()

  cronScheduler.start()

  void ensureDesktopCliLauncherInstalled().catch((error) => {
    console.error(
        '[desktop-cli-launcher] failed to install bundled launcher:',
        error instanceof Error ? error.message : error,
    )
  })

  const mem = process.memoryUsage()
  console.log(`[mem:sidecar] server:startup rss=${(mem.rss/1024/1024).toFixed(1)}MB heapUsed=${(mem.heapUsed/1024/1024).toFixed(1)}MB`)
  console.log(`[Server] Claude Code API server running at http://${host}:${port}`)
  return server
}

import { conversationService } from './services/conversationService.js'

function cleanupAllSessions() {
  const active = conversationService.getActiveSessions()
  if (active.length > 0) {
    console.log(`[Server] Shutting down — killing ${active.length} CLI subprocess(es)`)
    for (const sessionId of active) {
        conversationService.stopSession(sessionId)
    }
  }
}

process.on('SIGTERM', () => {
  console.log('[Server] Received SIGTERM')
  cleanupAllSessions()
  process.exit(0)
})

process.on('SIGINT', () => {
  console.log('[Server] Received SIGINT')
  cleanupAllSessions()
  process.exit(0)
})

process.on('exit', () => {
  cleanupAllSessions()
})

if (import.meta.main) {
  startServer(PORT, HOST, {
    onLaunchTokenError: () => {
      process.exit(1)
    },
  })
  void startModelsDevRefresh()
}
