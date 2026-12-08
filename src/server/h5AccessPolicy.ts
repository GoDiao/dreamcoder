import { timingSafeEqual } from 'node:crypto'

export const UI_PAGE_ROUTE_PREFIX = '/ui-pages/'

export type H5RequestKind = 'local-trusted' | 'internal-sdk' | 'h5-browser'
export type H5RequestContext = {
  clientAddress: string | null
  desktopToken?: string | null
  proxyToken?: string | null
  requireDesktopToken?: boolean
  trustedDesktopOrigins?: ReadonlySet<string>
}

export const DESKTOP_APP_ORIGIN = 'dreamcoder://localhost'

const IPV4_LOOPBACK_PATTERN =
  /^127\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
const IPV6_FULL_LOOPBACK_PATTERN = /^(?:0{1,4}:){7}0{0,3}1$/
const IPV6_MAPPED_HEX_LOOPBACK_PATTERN = /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/
const IPV6_EXPANDED_MAPPED_PREFIX = /^(?:0{1,4}:){5}ffff:/

export function normalizeHostname(hostname: string): string {
  const trimmed = hostname.trim()
  const unwrapped =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed.slice(1, -1)
      : trimmed
  return unwrapped.toLowerCase()
}

export function isLoopbackHost(hostname: string): boolean {
  const normalized = normalizeHostname(hostname)
  if (!normalized) {
    return false
  }
  if (normalized === 'localhost' || normalized === '::1') {
    return true
  }
  if (IPV4_LOOPBACK_PATTERN.test(normalized)) {
    return true
  }
  if (IPV6_FULL_LOOPBACK_PATTERN.test(normalized)) {
    return true
  }
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length)
    return IPV4_LOOPBACK_PATTERN.test(mapped) || IPV6_MAPPED_HEX_LOOPBACK_PATTERN.test(normalized)
  }
  if (IPV6_EXPANDED_MAPPED_PREFIX.test(normalized)) {
    const mapped = normalized.replace(IPV6_EXPANDED_MAPPED_PREFIX, '')
    return IPV4_LOOPBACK_PATTERN.test(mapped)
  }
  return false
}

export function isLocalNonBrowserRequest(clientAddress: string | null, origin: string | null): boolean {
  return Boolean(clientAddress) && isLoopbackHost(clientAddress!) && !origin
}

export function getTrustedDesktopOrigins(devUrl = process.env.DREAMCODER_ELECTRON_DEV_URL): ReadonlySet<string> {
  const origins = new Set<string>([DESKTOP_APP_ORIGIN])
  if (!devUrl) {
    return origins
  }
  try {
    const parsed = new URL(devUrl)
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isLoopbackHost(parsed.hostname)) {
      origins.add(parsed.origin)
    }
  } catch {
  }
  return origins
}

export function isTrustedDesktopOrigin(
  origin: string | null | undefined,
  trustedOrigins?: ReadonlySet<string>,
): boolean {
  if (!origin) {
    return false
  }
  const allowed = trustedOrigins ?? getTrustedDesktopOrigins()
  return allowed.has(origin)
}

function extractRequestToken(request: Request, url: URL): string | null {
  const authHeader = request.headers.get('Authorization')
  if (authHeader) {
    const spaceIndex = authHeader.indexOf(' ')
    if (spaceIndex > 0) {
      const scheme = authHeader.slice(0, spaceIndex)
      const token = authHeader.slice(spaceIndex + 1).trim()
      if (scheme === 'Bearer' && token.length > 0) {
        return token
      }
    }
  }
  const queryToken = url.searchParams.get('token')?.trim()
  return queryToken && queryToken.length > 0 ? queryToken : null
}

function tokensEqual(expected: string, actual: string): boolean {
  const left = Buffer.from(expected)
  const right = Buffer.from(actual)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function isTrustedDesktopPreflight(
  request: Request,
  context: H5RequestContext,
): boolean {
  if (request.method !== 'OPTIONS') {
    return false
  }
  if (!context.clientAddress || !isLoopbackHost(context.clientAddress)) {
    return false
  }
  return isTrustedDesktopOrigin(request.headers.get('Origin'), context.trustedDesktopOrigins)
}

function extractProxyToken(request: Request, url: URL): string | null {
  const apiKey = request.headers.get('x-api-key')?.trim()
  if (apiKey && apiKey.length > 0) {
    return apiKey
  }
  return extractRequestToken(request, url)
}

export function classifyH5Request(
  request: Request,
  url: URL,
  context: H5RequestContext,
): H5RequestKind {
  if (!context.clientAddress || !isLoopbackHost(context.clientAddress)) {
    return 'h5-browser'
  }

  const origin = request.headers.get('Origin')
  const enforceDesktopToken = Boolean(context.requireDesktopToken) || context.desktopToken !== undefined

  if (url.pathname.startsWith('/sdk/') && !origin) {
    return 'internal-sdk'
  }

  if (url.pathname.startsWith('/proxy/') && !origin) {
    if (!enforceDesktopToken) {
      return 'internal-sdk'
    }
    if (context.proxyToken) {
      const presentedProxyToken = extractProxyToken(request, url)
      if (presentedProxyToken && tokensEqual(context.proxyToken, presentedProxyToken)) {
        return 'internal-sdk'
      }
    }
  }

  if (origin && !isTrustedDesktopOrigin(origin, context.trustedDesktopOrigins)) {
    return 'h5-browser'
  }

  if (enforceDesktopToken) {
    if (!context.desktopToken) {
      return 'h5-browser'
    }
    const presented = extractRequestToken(request, url)
    if (!presented || !tokensEqual(context.desktopToken, presented)) {
      return 'h5-browser'
    }
  }

  return 'local-trusted'
}

export function shouldRequireH5Token({
  request,
  url,
  h5Enabled,
  context,
}: {
  request: Request
  url: URL
  h5Enabled: boolean
  context: H5RequestContext
}): boolean {
  if (!h5Enabled) {
    return false
  }

  if (!isH5BrowserCapabilityPath(url.pathname)) {
    return false
  }

  return classifyH5Request(request, url, context) === 'h5-browser'
}

export function shouldBlockDisabledH5Access({
  request,
  url,
  h5Enabled,
  explicitAuthRequired,
  context,
}: {
  request: Request
  url: URL
  h5Enabled: boolean
  explicitAuthRequired: boolean
  context: H5RequestContext
}): boolean {
  if (h5Enabled || explicitAuthRequired) {
    return false
  }

  if (!isH5ProtectedCapabilityPath(url.pathname)) {
    return false
  }

  if (isTrustedDesktopPreflight(request, context)) {
    return false
  }

  if (
    url.pathname.startsWith(UI_PAGE_ROUTE_PREFIX) &&
    (request.method === 'GET' || request.method === 'HEAD') &&
    Boolean(context.clientAddress) &&
    isLoopbackHost(context.clientAddress!)
  ) {
    const origin = request.headers.get('Origin')
    if (!origin || isTrustedDesktopOrigin(origin, context.trustedDesktopOrigins)) {
      return false
    }
  }

  return classifyH5Request(request, url, context) === 'h5-browser'
}

export function isDesktopOnlyPath(pathname: string): boolean {
  return pathname === '/terminal' || pathname === '/api/terminal' || pathname.startsWith('/api/terminal/')
}

function isH5ProtectedCapabilityPath(pathname: string): boolean {
  return pathname.startsWith('/api/') ||
    pathname.startsWith('/proxy/') ||
    pathname.startsWith('/ws/') ||
    pathname.startsWith('/sdk/') ||
    pathname.startsWith(UI_PAGE_ROUTE_PREFIX)
}

function isH5BrowserCapabilityPath(pathname: string): boolean {
  return pathname.startsWith('/api/') ||
    pathname.startsWith('/proxy/') ||
    pathname.startsWith('/ws/')
}
