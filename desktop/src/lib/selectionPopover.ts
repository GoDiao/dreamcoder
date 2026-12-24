import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'

export function getSelectionAnchor(range: Range, pointer: { clientX: number; clientY: number }) {
  const rects = typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()) : []
  const bounds = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null
  const rect = rects.find((item) => item.width > 0 && item.height > 0) ?? bounds
  if (rect && (rect.width > 0 || rect.height > 0)) {
    return { x: rect.left, y: rect.top, width: rect.width, height: Math.max(rect.height, (bounds?.bottom ?? rect.bottom) - rect.top) }
  }
  return { x: pointer.clientX, y: pointer.clientY, width: 0, height: 0 }
}

function readComposedSelection(root: HTMLElement | null) {
  const shadows = root ? Array.from(root.querySelectorAll('diffs-container')).flatMap((host) => host.shadowRoot ? [host.shadowRoot] : []) : []
  const selection = shadows.map((shadow) => (shadow as ShadowRoot & { getSelection?: () => Selection | null }).getSelection?.()).find((value) => value && !value.isCollapsed)
    ?? window.getSelection()
  return { shadows, selection }
}

function composedContains(root: Node, node: Node | null): boolean {
  let current = node
  while (current) {
    if (current === root || root.contains(current)) return true
    const tree = current.getRootNode()
    current = tree instanceof ShadowRoot ? tree.host : null
  }
  return false
}

export function readComposedRange(root: HTMLElement | null): Range | null {
  if (!root) return null
  const { shadows, selection } = readComposedSelection(root)
  if (!selection || selection.isCollapsed) return null
  const composed = selection as Selection & {
    getComposedRanges?: (...roots: Array<ShadowRoot | { shadowRoots: ShadowRoot[] }>) => StaticRange[]
  }
  let staticRange: StaticRange | undefined
  if (composed.getComposedRanges) {
    try {
      staticRange = composed.getComposedRanges({ shadowRoots: shadows })[0]
    } catch (error) {
      if (!(error instanceof TypeError)) throw error
      staticRange = composed.getComposedRanges(...shadows)[0]
    }
  }
  let range: Range
  if (staticRange) {
    range = document.createRange()
    range.setStart(staticRange.startContainer, staticRange.startOffset)
    range.setEnd(staticRange.endContainer, staticRange.endOffset)
  } else if (
    selection.rangeCount &&
    composedContains(root, selection.getRangeAt(0).startContainer) &&
    composedContains(root, selection.getRangeAt(0).endContainer)
  ) {
    range = selection.getRangeAt(0)
  } else if (
    selection.anchorNode &&
    selection.focusNode &&
    composedContains(root, selection.anchorNode) &&
    composedContains(root, selection.focusNode)
  ) {
    range = document.createRange()
    range.setStart(selection.anchorNode, selection.anchorOffset)
    range.setEnd(selection.focusNode, selection.focusOffset)
    if (range.collapsed) {
      range.setStart(selection.focusNode, selection.focusOffset)
      range.setEnd(selection.anchorNode, selection.anchorOffset)
    }
  } else if (selection.rangeCount) {
    range = selection.getRangeAt(0)
  } else {
    return null
  }
  return !range.collapsed && composedContains(root, range.startContainer) && composedContains(root, range.endContainer)
    ? range
    : null
}

export function readSelectedTextInRange(range: Range): string {
  const inShadow = range.startContainer.getRootNode() instanceof ShadowRoot
  const text = inShadow ? range.toString() : (window.getSelection()?.toString() || range.toString())
  return text.trim()
}

function rectContainsPoint(rect: DOMRect, point: { clientX: number; clientY: number }): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    point.clientX >= rect.left &&
    point.clientX <= rect.right &&
    point.clientY >= rect.top &&
    point.clientY <= rect.bottom
  )
}

export function isPointInRange(range: Range, point: { clientX: number; clientY: number }): boolean {
  const rects = typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()) : []
  const visibleRects = rects.filter((rect) => rect.width > 0 && rect.height > 0)
  if (visibleRects.length > 0) {
    return visibleRects.some((rect) => rectContainsPoint(rect, point))
  }
  const bounds = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null
  return bounds ? rectContainsPoint(bounds, point) : false
}

export function useQuoteSelection<T>(read: (pointer: { clientX: number; clientY: number }) => T | null, resetKey: unknown) {
  const [selection, setSelection] = useState<T | null>(null)
  const containerRef = useRef<HTMLElement | null>(null)
  const readRef = useRef(read)
  const clear = useCallback(() => setSelection(null), [])

  useEffect(() => {
    readRef.current = read
  })

  useEffect(clear, [clear, resetKey])

  useEffect(() => {
    if (!selection) return
    const handleSelectionChange = () => {
      const current = readComposedSelection(containerRef.current).selection
      if (!current || current.isCollapsed) clear()
    }
    window.addEventListener('scroll', clear, true)
    window.addEventListener('resize', clear)
    document.addEventListener('selectionchange', handleSelectionChange)
    return () => {
      window.removeEventListener('scroll', clear, true)
      window.removeEventListener('resize', clear)
      document.removeEventListener('selectionchange', handleSelectionChange)
    }
  }, [selection, clear])

  return {
    selection,
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      if (event.button !== 0 || event.ctrlKey) return
      containerRef.current = event.currentTarget
      document.addEventListener('mouseup', (up) => setSelection(readRef.current(up)), { capture: true, once: true })
    },
    contains: (target: EventTarget | null) => target instanceof Node && Boolean(containerRef.current?.contains(target)),
    clear,
    dismiss: () => {
      setSelection(null)
      window.getSelection()?.removeAllRanges()
    },
  }
}
