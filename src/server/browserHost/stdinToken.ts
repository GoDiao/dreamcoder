import type { BrowserHostChannel } from './hostChannel.js'

const TOKEN_PATTERN = /^[0-9a-f]{64}$/
const TOKEN_PAIR_PATTERN = /^([0-9a-f]{64}) ([0-9a-f]{64})$/
const MAX_LINE_BYTES = 256

export type LaunchTokens = {
  browserHostToken: string | null
  desktopToken: string | null
}

export async function readLaunchTokens(
  stream: ReadableStream<Uint8Array>,
  timeoutMs?: number,
): Promise<LaunchTokens> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffered = ''
  let timer: ReturnType<typeof setTimeout> | null = null
  const timedOut = new Promise<{ value: undefined; done: true }>((resolve) => {
    if (timeoutMs !== undefined && timeoutMs > 0) {
      timer = setTimeout(() => {
        void reader.cancel().catch(() => undefined)
        resolve({ value: undefined, done: true })
      }, timeoutMs)
    }
  })
  try {
    while (buffered.length <= MAX_LINE_BYTES) {
      const { value, done } = timeoutMs !== undefined && timeoutMs > 0
        ? await Promise.race([reader.read(), timedOut])
        : await reader.read()
      if (done) break
      buffered += decoder.decode(value, { stream: true })
      const newline = buffered.indexOf('\n')
      if (newline !== -1) {
        const line = buffered.slice(0, newline).trim()
        const pairMatch = TOKEN_PAIR_PATTERN.exec(line)
        if (pairMatch) {
          return { browserHostToken: pairMatch[1]!, desktopToken: pairMatch[2]! }
        }
        if (TOKEN_PATTERN.test(line)) {
          return { browserHostToken: line, desktopToken: null }
        }
        return { browserHostToken: null, desktopToken: null }
      }
    }
    return { browserHostToken: null, desktopToken: null }
  } finally {
    if (timer) clearTimeout(timer)
    reader.releaseLock()
  }
}

export async function readTokenLine(stream: ReadableStream<Uint8Array>): Promise<string | null> {
  const { browserHostToken } = await readLaunchTokens(stream)
  return browserHostToken
}

export function startLaunchTokenReader(
  channel: BrowserHostChannel,
  stream: ReadableStream<Uint8Array> | null,
  onDesktopToken?: (token: string) => void,
  options?: { timeoutMs?: number },
): Promise<void> {
  if (!stream) return Promise.resolve()
  return readLaunchTokens(stream, options?.timeoutMs).then(
    ({ browserHostToken, desktopToken }) => {
      if (browserHostToken) channel.setToken(browserHostToken)
      if (desktopToken) onDesktopToken?.(desktopToken)
    },
    (error: unknown) => {
      console.error('[browser-host] could not read the channel token from stdin', error instanceof Error ? error.message : error)
    },
  )
}

export function startBrowserHostTokenReader(
  channel: BrowserHostChannel,
  stream: ReadableStream<Uint8Array> | null,
): Promise<void> {
  return startLaunchTokenReader(channel, stream)
}
