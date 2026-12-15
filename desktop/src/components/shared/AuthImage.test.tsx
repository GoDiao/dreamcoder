import '@testing-library/jest-dom'
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultBaseUrl, setAuthToken, setBaseUrl } from '../../api/client'
import { artifactThumbnailUrl } from '../../api/artifacts'
import { filesystemApi } from '../../api/filesystem'
import { AuthImage } from './AuthImage'

describe('AuthImage', () => {
  const originalCreateObjectURL = URL.createObjectURL
  const originalRevokeObjectURL = URL.revokeObjectURL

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
})
