import { describe, expect, spyOn, test } from 'bun:test'
import {
  classifyH5Request,
  DEFAULT_TRUSTED_DESKTOP_ORIGINS,
  DESKTOP_APP_ORIGIN,
  isLoopbackHost,
  isTrustedDesktopOrigin,
  resolveTrustedDesktopOrigins,
  shouldBlockDisabledH5Access,
  shouldRequireH5Token,
} from '../h5AccessPolicy.js'

function req(url: string, init: RequestInit = {}) {
  return new Request(url, init)
}

const localContext = { clientAddress: '127.0.0.1' }
const remoteContext = { clientAddress: '192.168.0.44' }
const desktopToken = 'a'.repeat(64)
const proxyToken = 'c'.repeat(64)
const desktopAuthContext = {
  clientAddress: '127.0.0.1',
  requireDesktopToken: true,
  desktopToken,
  proxyToken,
}

describe('h5AccessPolicy', () => {
  test('recognizes valid IPv4 and IPv6 loopback hosts and rejects edge cases', () => {
    for (const host of [
      'localhost',
      'LOCALHOST',
      '127.0.0.1',
      '127.0.0.2',
      '127.255.255.254',
      '::1',
      '[::1]',
      '0:0:0:0:0:0:0:1',
      '0000:0000:0000:0000:0000:0000:0000:0001',
      '::ffff:127.0.0.1',
      '::ffff:127.42.0.9',
      '::ffff:7f00:1',
      '::ffff:7f00:0001',
      '[::ffff:127.0.0.1]',
      '0:0:0:0:0:ffff:127.0.0.1',
    ]) {
      expect(isLoopbackHost(host)).toBe(true)
    }

    for (const host of [
      '',
      ' ',
      '192.168.0.20',
      '10.0.0.1',
      '0.0.0.0',
      '::',
      '127.0.0.256',
      '127.0.0.1.evil.com',
      '127.1',
      '128.0.0.1',
      'evil.localhost',
      'localhost.evil.com',
      'localhost.',
      '::ffff:localhost',
      '::ffff:192.168.0.1',
      '::ffff:7e00:1',
      '[::1',
      '::1]',
    ]) {
      expect(isLoopbackHost(host)).toBe(false)
    }
  })

  test('trusts only the desktop app origin and explicitly configured loopback dev origin', () => {
    expect(isTrustedDesktopOrigin(DESKTOP_APP_ORIGIN, DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(true)
    expect(isTrustedDesktopOrigin(null, DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('null', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('not a url', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('dreamcoder://localhost/', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('dreamcoder://localhost:1234', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('dreamcoder-project://localhost', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('http://localhost:8080', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('http://127.0.0.1:5179', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('http://[::1]:3000', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)
    expect(isTrustedDesktopOrigin('https://evil.example.com', DEFAULT_TRUSTED_DESKTOP_ORIGINS)).toBe(false)

    const withDev = resolveTrustedDesktopOrigins('http://localhost:1420/app')
    expect(isTrustedDesktopOrigin('http://localhost:1420', withDev)).toBe(true)
    expect(isTrustedDesktopOrigin('http://localhost:8080', withDev)).toBe(false)

    const warnSpy = spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const withRemoteDev = resolveTrustedDesktopOrigins('https://evil.example.com')
      expect(isTrustedDesktopOrigin('https://evil.example.com', withRemoteDev)).toBe(false)
      expect(warnSpy).toHaveBeenCalledTimes(1)

      const withInvalidDev = resolveTrustedDesktopOrigins('://not-a-valid-url')
      expect(withInvalidDev.has(DESKTOP_APP_ORIGIN)).toBe(true)
      expect(withInvalidDev.size).toBe(1)
      expect(warnSpy).toHaveBeenCalledTimes(2)
    } finally {
      warnSpy.mockRestore()
    }
  })

  test('keeps desktop app requests to loopback tokenless when desktop token is not enforced', () => {
    const request = req('http://127.0.0.1:3456/api/status', {
      headers: { Origin: DESKTOP_APP_ORIGIN },
    })
    expect(classifyH5Request(request, new URL(request.url), localContext)).toBe('local-trusted')
    expect(shouldRequireH5Token({ request, url: new URL(request.url), h5Enabled: true, context: localContext })).toBe(false)
  })

  test('rejects arbitrary loopback browser origins even from loopback clients', () => {
    for (const origin of [
      'http://localhost:8080',
      'http://127.0.0.1:5179',
      'http://127.0.0.2:3000',
      'http://[::1]:3000',
      'dreamcoder-project://localhost',
      'null',
      '://malformed',
    ]) {
      const request = req('http://127.0.0.1:3456/api/status', {
        headers: { Origin: origin },
      })
      expect(classifyH5Request(request, new URL(request.url), localContext)).toBe('h5-browser')
      expect(classifyH5Request(request, new URL(request.url), desktopAuthContext)).toBe('h5-browser')
      expect(shouldRequireH5Token({ request, url: new URL(request.url), h5Enabled: true, context: localContext })).toBe(true)
      expect(shouldBlockDisabledH5Access({
        request,
        url: new URL(request.url),
        h5Enabled: false,
        explicitAuthRequired: false,
        context: localContext,
      })).toBe(true)
    }
  })

  test('requires valid desktop token for loopback requests when desktop auth is enforced', () => {
    const noOriginNoToken = req('http://127.0.0.1:3456/ws/session-1')
    expect(classifyH5Request(noOriginNoToken, new URL(noOriginNoToken.url), desktopAuthContext)).toBe('h5-browser')

    const spoofedDesktopOriginNoToken = req('http://127.0.0.1:3456/api/settings', {
      headers: { Origin: DESKTOP_APP_ORIGIN },
    })
    expect(classifyH5Request(spoofedDesktopOriginNoToken, new URL(spoofedDesktopOriginNoToken.url), desktopAuthContext)).toBe('h5-browser')

    const wrongToken = req('http://127.0.0.1:3456/api/settings', {
      headers: {
        Origin: DESKTOP_APP_ORIGIN,
        Authorization: `Bearer ${'b'.repeat(64)}`,
      },
    })
    expect(classifyH5Request(wrongToken, new URL(wrongToken.url), desktopAuthContext)).toBe('h5-browser')

    const untrustedOriginWithValidToken = req('http://127.0.0.1:3456/api/settings', {
      headers: {
        Origin: 'http://localhost:8080',
        Authorization: `Bearer ${desktopToken}`,
      },
    })
    expect(classifyH5Request(untrustedOriginWithValidToken, new URL(untrustedOriginWithValidToken.url), desktopAuthContext)).toBe('h5-browser')

    const validBearer = req('http://127.0.0.1:3456/api/settings', {
      headers: {
        Origin: DESKTOP_APP_ORIGIN,
        Authorization: `Bearer ${desktopToken}`,
      },
    })
    expect(classifyH5Request(validBearer, new URL(validBearer.url), desktopAuthContext)).toBe('local-trusted')

    const wsQueryWithoutUpgrade = req(`http://127.0.0.1:3456/ws/session-1?token=${desktopToken}`, {
      headers: { Origin: DESKTOP_APP_ORIGIN },
    })
    expect(classifyH5Request(wsQueryWithoutUpgrade, new URL(wsQueryWithoutUpgrade.url), desktopAuthContext)).toBe('h5-browser')

    const validWsQuery = req(`http://127.0.0.1:3456/ws/session-1?token=${desktopToken}`, {
      headers: { Origin: DESKTOP_APP_ORIGIN, Upgrade: 'websocket' },
    })
    expect(classifyH5Request(validWsQuery, new URL(validWsQuery.url), desktopAuthContext)).toBe('local-trusted')

    const validTerminalQuery = req(`http://127.0.0.1:3456/terminal?token=${desktopToken}`, {
      headers: { Origin: DESKTOP_APP_ORIGIN, Upgrade: 'websocket' },
    })
    expect(classifyH5Request(validTerminalQuery, new URL(validTerminalQuery.url), desktopAuthContext)).toBe('local-trusted')

    const restQueryToken = req(`http://127.0.0.1:3456/api/filesystem/file?path=%2Ftmp%2Fa.png&token=${desktopToken}`, {
      headers: { Origin: DESKTOP_APP_ORIGIN },
    })
    expect(classifyH5Request(restQueryToken, new URL(restQueryToken.url), desktopAuthContext)).toBe('h5-browser')

    const restQueryWithForgedUpgrade = req(`http://127.0.0.1:3456/api/filesystem/file?path=%2Ftmp%2Fa.png&token=${desktopToken}`, {
      headers: { Origin: DESKTOP_APP_ORIGIN, Upgrade: 'websocket' },
    })
    expect(classifyH5Request(restQueryWithForgedUpgrade, new URL(restQueryWithForgedUpgrade.url), desktopAuthContext)).toBe('h5-browser')

    const restBearerToken = req('http://127.0.0.1:3456/api/filesystem/file?path=%2Ftmp%2Fa.png', {
      headers: { Origin: DESKTOP_APP_ORIGIN, Authorization: `Bearer ${desktopToken}` },
    })
    expect(classifyH5Request(restBearerToken, new URL(restBearerToken.url), desktopAuthContext)).toBe('local-trusted')
  })

  test('fails closed when desktop token is required but not yet loaded', () => {
    const unloadedContext = {
      clientAddress: '127.0.0.1',
      requireDesktopToken: true,
      desktopToken: null,
    }
    const request = req('http://127.0.0.1:3456/api/status', {
      headers: {
        Origin: DESKTOP_APP_ORIGIN,
        Authorization: `Bearer ${desktopToken}`,
      },
    })
    expect(classifyH5Request(request, new URL(request.url), unloadedContext)).toBe('h5-browser')
  })

  test('never trusts forwarding or Host headers from remote clients', () => {
    const request = req('http://127.0.0.1:3456/api/status', {
      headers: {
        Origin: DESKTOP_APP_ORIGIN,
        Authorization: `Bearer ${desktopToken}`,
        Host: '127.0.0.1:3456',
        'X-Forwarded-For': '127.0.0.1',
        Forwarded: 'for=127.0.0.1',
      },
    })
    expect(classifyH5Request(request, new URL(request.url), {
      ...remoteContext,
      requireDesktopToken: true,
      desktopToken,
    })).toBe('h5-browser')
  })

  test('keeps local internal SDK routes tokenless and requires proxy token on proxy routes under desktop auth', () => {
    const sdkRequest = req('http://127.0.0.1:3456/sdk/session-1')
    expect(classifyH5Request(sdkRequest, new URL(sdkRequest.url), localContext)).toBe('internal-sdk')
    expect(classifyH5Request(sdkRequest, new URL(sdkRequest.url), desktopAuthContext)).toBe('internal-sdk')
    expect(shouldRequireH5Token({ request: sdkRequest, url: new URL(sdkRequest.url), h5Enabled: true, context: desktopAuthContext })).toBe(false)

    const unauthProxyRequest = req('http://127.0.0.1:3456/proxy/providers/p1/v1/messages')
    expect(classifyH5Request(unauthProxyRequest, new URL(unauthProxyRequest.url), localContext)).toBe('internal-sdk')
    expect(classifyH5Request(unauthProxyRequest, new URL(unauthProxyRequest.url), desktopAuthContext)).toBe('h5-browser')

    const wrongProxyTokenRequest = req('http://127.0.0.1:3456/proxy/providers/p1/v1/messages', {
      headers: { 'x-api-key': 'd'.repeat(64) },
    })
    expect(classifyH5Request(wrongProxyTokenRequest, new URL(wrongProxyTokenRequest.url), desktopAuthContext)).toBe('h5-browser')

    const validProxyTokenRequest = req('http://127.0.0.1:3456/proxy/providers/p1/v1/messages', {
      headers: { 'x-api-key': proxyToken },
    })
    expect(classifyH5Request(validProxyTokenRequest, new URL(validProxyTokenRequest.url), desktopAuthContext)).toBe('internal-sdk')
    expect(shouldRequireH5Token({ request: validProxyTokenRequest, url: new URL(validProxyTokenRequest.url), h5Enabled: true, context: desktopAuthContext })).toBe(false)

    const browserSdkRequest = req('http://127.0.0.1:3456/sdk/session-1', {
      headers: { Origin: 'http://localhost:8080' },
    })
    expect(classifyH5Request(browserSdkRequest, new URL(browserSdkRequest.url), desktopAuthContext)).toBe('h5-browser')

    const browserProxyRequest = req('http://127.0.0.1:3456/proxy/v1/messages', {
      headers: { Origin: 'http://localhost:8080', 'x-api-key': proxyToken },
    })
    expect(classifyH5Request(browserProxyRequest, new URL(browserProxyRequest.url), desktopAuthContext)).toBe('h5-browser')
  })

  test('allows trusted desktop OPTIONS preflight without blocking before CORS', () => {
    const trustedPreflight = req('http://127.0.0.1:3456/api/settings', {
      method: 'OPTIONS',
      headers: { Origin: DESKTOP_APP_ORIGIN },
    })
    expect(classifyH5Request(trustedPreflight, new URL(trustedPreflight.url), desktopAuthContext)).toBe('local-trusted')
    expect(shouldBlockDisabledH5Access({
      request: trustedPreflight,
      url: new URL(trustedPreflight.url),
      h5Enabled: false,
      explicitAuthRequired: false,
      context: desktopAuthContext,
    })).toBe(false)

    const untrustedPreflight = req('http://127.0.0.1:3456/api/settings', {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:8080' },
    })
    expect(classifyH5Request(untrustedPreflight, new URL(untrustedPreflight.url), desktopAuthContext)).toBe('h5-browser')
    expect(shouldBlockDisabledH5Access({
      request: untrustedPreflight,
      url: new URL(untrustedPreflight.url),
      h5Enabled: false,
      explicitAuthRequired: false,
      context: desktopAuthContext,
    })).toBe(true)
  })

  test('allows local iframe reads on ui-pages while blocking remote and untrusted origins', () => {
    const localIframe = req('http://127.0.0.1:3456/ui-pages/s1/p1/1')
    expect(shouldBlockDisabledH5Access({
      request: localIframe,
      url: new URL(localIframe.url),
      h5Enabled: false,
      explicitAuthRequired: false,
      context: desktopAuthContext,
    })).toBe(false)

    const untrustedLocalPage = req('http://127.0.0.1:3456/ui-pages/s1/p1/1', {
      headers: { Origin: 'http://localhost:8080' },
    })
    expect(shouldBlockDisabledH5Access({
      request: untrustedLocalPage,
      url: new URL(untrustedLocalPage.url),
      h5Enabled: false,
      explicitAuthRequired: false,
      context: desktopAuthContext,
    })).toBe(true)
  })

  test('does not trust remote SDK websocket routes by path alone', () => {
    const request = req('http://192.168.0.20:3456/sdk/session-1')
    expect(classifyH5Request(request, new URL(request.url), remoteContext)).toBe('h5-browser')
    expect(shouldRequireH5Token({ request, url: new URL(request.url), h5Enabled: true, context: remoteContext })).toBe(false)
  })

  test('keeps loopback API routes tokenless for local integrations when desktop token is not enforced', () => {
    const request = req('http://127.0.0.1:3456/api/mcp')
    expect(classifyH5Request(request, new URL(request.url), localContext)).toBe('local-trusted')
    expect(shouldRequireH5Token({ request, url: new URL(request.url), h5Enabled: true, context: localContext })).toBe(false)
  })

  test('does not trust loopback API requests from non-local browser origins', () => {
    const request = req('http://127.0.0.1:3456/api/mcp', {
      headers: { Origin: 'https://blocked.example.com' },
    })
    expect(classifyH5Request(request, new URL(request.url), localContext)).toBe('h5-browser')
    expect(shouldRequireH5Token({ request, url: new URL(request.url), h5Enabled: true, context: localContext })).toBe(true)
  })

  test('does not trust spoofed loopback hosts from remote clients', () => {
    const request = req('http://127.0.0.1:3456/api/status', {
      headers: { Origin: 'http://127.0.0.1:5179' },
    })
    expect(classifyH5Request(request, new URL(request.url), remoteContext)).toBe('h5-browser')
    expect(shouldBlockDisabledH5Access({
      request,
      url: new URL(request.url),
      h5Enabled: false,
      explicitAuthRequired: false,
      context: remoteContext,
    })).toBe(true)
  })

  test('keeps local desktop chat websocket routes tokenless when desktop token is not enforced', () => {
    for (const init of [{}, { headers: { Origin: DESKTOP_APP_ORIGIN } }]) {
      const request = req('http://127.0.0.1:3456/ws/session-1', init)
      expect(classifyH5Request(request, new URL(request.url), localContext)).toBe('local-trusted')
      expect(shouldRequireH5Token({ request, url: new URL(request.url), h5Enabled: true, context: localContext })).toBe(false)
    }
  })

  test('requires H5 token for LAN browser API, proxy, and chat websocket routes when enabled', () => {
    for (const pathname of [
      '/api/status',
      '/api/mcp',
      '/api/plugins',
      '/api/agents',
      '/proxy/openai/v1/chat/completions',
      '/ws/session-1',
    ]) {
      const request = req(`http://192.168.0.20:3456${pathname}`, {
        headers: { Origin: 'http://192.168.0.20:3456' },
      })
      expect(classifyH5Request(request, new URL(request.url), remoteContext)).toBe('h5-browser')
      expect(shouldRequireH5Token({ request, url: new URL(request.url), h5Enabled: true, context: remoteContext })).toBe(true)
    }
  })

  test('blocks LAN browser capability routes while H5 access is disabled', () => {
    for (const pathname of [
      '/api/status',
      '/api/mcp',
      '/api/plugins',
      '/api/agents',
      '/proxy/openai/v1/chat/completions',
      '/ws/session-1',
      '/sdk/session-1',
    ]) {
      const request = req(`http://192.168.0.20:3456${pathname}`, {
        headers: { Origin: 'http://192.168.0.20:3456' },
      })
      expect(shouldBlockDisabledH5Access({
        request,
        url: new URL(request.url),
        h5Enabled: false,
        explicitAuthRequired: false,
        context: remoteContext,
      })).toBe(true)
    }
  })

  test('keeps local capability routes and static bootstrap routes available while H5 access is disabled', () => {
    for (const pathname of ['/api/status', '/proxy/openai/v1/chat/completions', '/ws/session-1', '/sdk/session-1']) {
      const request = req(`http://127.0.0.1:3456${pathname}`)
      expect(shouldBlockDisabledH5Access({
        request,
        url: new URL(request.url),
        h5Enabled: false,
        explicitAuthRequired: false,
        context: localContext,
      })).toBe(false)
    }

    for (const pathname of ['/', '/health', '/assets/app.js']) {
      const request = req(`http://192.168.0.20:3456${pathname}`, {
        headers: { Origin: 'http://192.168.0.20:3456' },
      })
      expect(shouldBlockDisabledH5Access({
        request,
        url: new URL(request.url),
        h5Enabled: false,
        explicitAuthRequired: false,
        context: remoteContext,
      })).toBe(false)
    }
  })

  test('explicit deployment auth does not use the H5 token gate when H5 is disabled', () => {
    const request = req('http://127.0.0.1:3456/api/status')
    expect(shouldRequireH5Token({
      request,
      url: new URL(request.url),
      h5Enabled: false,
      context: localContext,
    })).toBe(false)
  })

  test('does not block explicitly authenticated deployments before auth middleware runs', () => {
    const request = req('http://192.168.0.20:3456/api/status', {
      headers: { Origin: 'https://phone.example' },
    })
    expect(shouldBlockDisabledH5Access({
      request,
      url: new URL(request.url),
      h5Enabled: false,
      explicitAuthRequired: true,
      context: remoteContext,
    })).toBe(false)
  })
})
