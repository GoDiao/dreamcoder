import { describe, expect, test } from 'bun:test'
import type { ServerWebSocket } from 'bun'
import { BrowserHostChannel, createBrowserHostSocketData, type BrowserHostSocketData } from './hostChannel.js'
import { BROWSER_HOST_PROTOCOL_VERSION } from './protocol.js'
import { readLaunchTokens, startLaunchTokenReader } from './stdinToken.js'

function streamOf(...chunks: string[]) {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

function fakeSocket() {
  const socket = {
    data: createBrowserHostSocketData(),
    readyState: 1,
    sent: [] as string[],
    send(payload: string) {
      this.sent.push(payload)
      return payload.length
    },
    close() {
      this.readyState = 3
    },
  }
  return socket as unknown as ServerWebSocket<BrowserHostSocketData> & { sent: string[] }
}

describe('reading launch tokens from stdin', () => {
  const browserHostToken = 'ab'.repeat(32)
  const desktopToken = 'cd'.repeat(32)

  test('reads a paired 64-character hex launch token line', async () => {
    expect(await readLaunchTokens(streamOf(`${browserHostToken} ${desktopToken}\n`))).toEqual({
      browserHostToken,
      desktopToken,
    })
  })

  test('reads a token pair that arrives in several chunks and ignores what follows', async () => {
    const line = `${browserHostToken} ${desktopToken}`
    expect(await readLaunchTokens(streamOf(line.slice(0, 10), `${line.slice(10)}\nextra`))).toEqual({
      browserHostToken,
      desktopToken,
    })
  })

  test('returns nulls for single-token lines or anything malformed', async () => {
    const empty = { browserHostToken: null, desktopToken: null }
    expect(await readLaunchTokens(streamOf(`${browserHostToken}\n`))).toEqual(empty)
    expect(await readLaunchTokens(streamOf(`${browserHostToken} short\n`))).toEqual(empty)
    expect(await readLaunchTokens(streamOf('not a token\n'))).toEqual(empty)
    expect(await readLaunchTokens(streamOf(''))).toEqual(empty)
    expect(await readLaunchTokens(streamOf('x'.repeat(1000)))).toEqual(empty)
    expect(await readLaunchTokens(streamOf(`${browserHostToken} ${desktopToken}`))).toEqual(empty)
  })

  test('hands valid launch tokens to the channel and desktop callback', async () => {
    const channel = new BrowserHostChannel()
    const receivedDesktopTokens: string[] = []
    await startLaunchTokenReader(channel, streamOf(`${browserHostToken} ${desktopToken}\n`), (value) => {
      receivedDesktopTokens.push(value)
    })
    expect(receivedDesktopTokens).toEqual([desktopToken])

    const socket = fakeSocket()
    channel.open(socket)
    channel.message(socket, JSON.stringify({ type: 'hello', token: browserHostToken, protocol: BROWSER_HOST_PROTOCOL_VERSION }))
    clearTimeout(socket.data.helloTimer ?? undefined)
    expect(socket.sent).toEqual([JSON.stringify({ type: 'ready' })])
  })

  test('leaves the channel without a token when stdin holds something else', async () => {
    const channel = new BrowserHostChannel()
    const receivedDesktopTokens: string[] = []
    await startLaunchTokenReader(channel, streamOf('nope\n'), (value) => {
      receivedDesktopTokens.push(value)
    })
    expect(receivedDesktopTokens).toEqual([])

    const socket = fakeSocket()
    channel.open(socket)
    channel.message(socket, JSON.stringify({ type: 'hello', token: browserHostToken, protocol: BROWSER_HOST_PROTOCOL_VERSION }))
    clearTimeout(socket.data.helloTimer ?? undefined)
    expect(socket.sent).toEqual([])
    expect(socket.readyState).toBe(3)
  })

  test('does nothing when there is no stdin stream', async () => {
    await startLaunchTokenReader(new BrowserHostChannel(), null)
  })

  test('rejects when requireTokens is enabled and stdin is missing, malformed, missing the second token, or times out', async () => {
    const channel = new BrowserHostChannel()
    await expect(
      startLaunchTokenReader(channel, null, undefined, { requireTokens: true }),
    ).rejects.toThrow('Required desktop launch tokens')

    await expect(
      startLaunchTokenReader(channel, streamOf(''), undefined, { requireTokens: true }),
    ).rejects.toThrow('Required desktop launch tokens')

    await expect(
      startLaunchTokenReader(channel, streamOf('not-a-valid-line\n'), undefined, { requireTokens: true }),
    ).rejects.toThrow('Required desktop launch tokens')

    await expect(
      startLaunchTokenReader(channel, streamOf(`${browserHostToken}\n`), undefined, { requireTokens: true }),
    ).rejects.toThrow('Required desktop launch tokens')

    const stalledStream = new ReadableStream<Uint8Array>({
      start() {},
    })
    await expect(
      startLaunchTokenReader(channel, stalledStream, undefined, { timeoutMs: 25, requireTokens: true }),
    ).rejects.toThrow('Required desktop launch tokens')
  })
})
