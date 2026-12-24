import '@testing-library/jest-dom'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultBaseUrl, setAuthToken, setBaseUrl } from '../../api/client'
import { artifactThumbnailUrl } from '../../api/artifacts'
import { filesystemApi } from '../../api/filesystem'
import { AuthImage } from './AuthImage'

describe('AuthImage', () => {
  const originalCreateObjectURL = URL.createObjectURL
  const originalRevokeObjectURL = URL.revokeObjectURL
  const originalIntersectionObserver = globalThis.IntersectionObserver

  beforeEach(() => {
    setBaseUrl('http://127.0.0.1:49237')
    setAuthToken(null)
  })

  afterEach(() => {
    cleanup()
    setAuthToken(null)
    setBaseUrl(getDefaultBaseUrl())
    URL.createObjectURL = originalCreateObjectURL
    URL.revokeObjectURL = originalRevokeObjectURL
    globalThis.IntersectionObserver = originalIntersectionObserver
    vi.restoreAllMocks()
  })

  it('fetches protected API images with Authorization header and renders a blob URL without token in URL', async () => {
    setAuthToken('desktop-secret-token')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(new Blob(['png-bytes'], { type: 'image/png' }), { status: 200 }),
    )
    const createObjectURL = vi.fn(() => 'blob:http://127.0.0.1/image-1')
    const revokeObjectURL = vi.fn()
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL

    const url = filesystemApi.fileUrl('/tmp/shot.png')
    expect(url).toBe('http://127.0.0.1:49237/api/filesystem/file?path=%2Ftmp%2Fshot.png')
    expect(url).not.toContain('token=')

    const { container, unmount } = render(<AuthImage src={url} alt="shot.png" />)

    await waitFor(() => {
      const img = container.querySelector('img')
      expect(img).not.toBeNull()
      expect(img?.getAttribute('src')).toBe('blob:http://127.0.0.1/image-1')
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [requestUrl, init] = fetchMock.mock.calls[0]!
    expect(requestUrl).toBe(url)
    expect(String(requestUrl)).not.toContain('token=')
    expect((init as RequestInit & { headers?: Record<string, string> }).headers).toEqual({
      Authorization: 'Bearer desktop-secret-token',
    })
    expect(container.querySelector('img')?.getAttribute('src')).not.toContain('desktop-secret-token')

    unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:http://127.0.0.1/image-1')
  })

  it('revokes the previous object URL when src changes', async () => {
    setAuthToken('desktop-secret-token')
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(new Blob(['a']), { status: 200 }))
      .mockResolvedValueOnce(new Response(new Blob(['b']), { status: 200 }))

    let nextId = 1
    URL.createObjectURL = vi.fn(() => `blob:http://127.0.0.1/thumb-${nextId++}`)
    const revokeObjectURL = vi.fn()
    URL.revokeObjectURL = revokeObjectURL

    const firstUrl = artifactThumbnailUrl('art-1', 1)
    const secondUrl = artifactThumbnailUrl('art-1', 2)
    const { container, rerender, unmount } = render(<AuthImage src={firstUrl} alt="" />)

    await waitFor(() => {
      expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:http://127.0.0.1/thumb-1')
    })

    rerender(<AuthImage src={secondUrl} alt="" />)

    await waitFor(() => {
      expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:http://127.0.0.1/thumb-2')
    })
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:http://127.0.0.1/thumb-1')

    unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:http://127.0.0.1/thumb-2')
  })

  it('calls onError when the authenticated image fetch fails', async () => {
    setAuthToken('desktop-secret-token')
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
    const onError = vi.fn()

    const { container } = render(
      <AuthImage src={artifactThumbnailUrl('art-1', 5)} alt="" onError={onError} />,
    )

    await waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(1)
    })
    expect(container.querySelector('img')).toBeNull()
  })

  it('passes non-API and data URLs through without fetching', () => {
    setAuthToken('desktop-secret-token')
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    const { container } = render(<AuthImage src="data:image/png;base64,AAAA" alt="inline" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('renders a layout-preserving placeholder with className and style while loading', () => {
    setAuthToken('desktop-secret-token')
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))

    const { container } = render(
      <AuthImage
        src={filesystemApi.fileUrl('/tmp/loading.png')}
        alt="loading"
        className="h-4 w-4 shrink-0"
        style={{ maxHeight: 240 }}
      />,
    )

    expect(container.querySelector('img')).toBeNull()
    const placeholder = container.querySelector('span[aria-hidden="true"]')
    expect(placeholder).not.toBeNull()
    expect(placeholder).toHaveClass('h-4', 'w-4', 'shrink-0')
    expect(placeholder).toHaveStyle({ maxHeight: '240px' })
  })

  it('defers authenticated fetch for loading="lazy" until IntersectionObserver reports intersection', async () => {
    setAuthToken('desktop-secret-token')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(new Blob(['lazy-bytes'], { type: 'image/png' }), { status: 200 }),
    )
    URL.createObjectURL = vi.fn(() => 'blob:http://127.0.0.1/lazy-1')
    URL.revokeObjectURL = vi.fn()

    let observerCallback: IntersectionObserverCallback | null = null
    const observe = vi.fn()
    const disconnect = vi.fn()
    globalThis.IntersectionObserver = vi.fn((callback: IntersectionObserverCallback) => {
      observerCallback = callback
      return {
        observe,
        disconnect,
        unobserve: vi.fn(),
        takeRecords: vi.fn(() => []),
        root: null,
        rootMargin: '200px',
        thresholds: [0],
      }
    }) as unknown as typeof IntersectionObserver

    const { container } = render(
      <AuthImage
        src={filesystemApi.fileUrl('/tmp/lazy.png')}
        alt="lazy"
        loading="lazy"
        className="w-full"
      />,
    )

    expect(observe).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(container.querySelector('span[aria-hidden="true"]')).not.toBeNull()

    act(() => {
      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      )
    })

    await waitFor(() => {
      expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:http://127.0.0.1/lazy-1')
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(disconnect).toHaveBeenCalled()
  })

  it('logs pathname and HTTP status on failure without logging query string or auth token', async () => {
    setAuthToken('super-secret-desktop-token')
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onError = vi.fn()

    render(
      <AuthImage
        src={filesystemApi.fileUrl('/private/secret-folder/shot.png')}
        alt="shot"
        onError={onError}
      />,
    )

    await waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(1)
    })

    expect(warnSpy).toHaveBeenCalledTimes(1)
    const logged = JSON.stringify(warnSpy.mock.calls[0])
    expect(logged).toContain('/api/filesystem/file')
    expect(logged).toContain('401')
    expect(logged).not.toContain('super-secret-desktop-token')
    expect(logged).not.toContain('secret-folder')
  })
})
