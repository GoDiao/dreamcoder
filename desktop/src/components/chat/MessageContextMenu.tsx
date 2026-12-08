import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type RefObject } from 'react'
import { Copy, FileCode2, MessageSquarePlus, Quote } from 'lucide-react'
import { useCopyAndNotify } from '../../hooks/useCopyAndNotify'
import { useTranslation } from '../../i18n'
import { lastInteractionWasPointer } from '../../lib/pointerModality'
import { getSelectionAnchor, isPointInRange, readComposedRange, readSelectedTextInRange } from '../../lib/selectionPopover'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../shared/ui/context-menu'

type Props = {
  rootRef: RefObject<HTMLElement | null>
  getPlainText: () => string
  markdown: string
  disabled?: boolean
  onOpenMenu?: () => void
  onAddSelectionToChat: (text: string) => void
  onAddMessageToChat: () => void
  children: ReactElement
}

export function MessageContextMenu({
  rootRef,
  getPlainText,
  markdown,
  disabled = false,
  onOpenMenu,
  onAddSelectionToChat,
  onAddMessageToChat,
  children,
}: Props) {
  const t = useTranslation()
  const copyAndNotify = useCopyAndNotify()
  const [selectedText, setSelectedText] = useState<string | null>(null)
  const keyboardOpenRef = useRef(false)
  const openedByKeyboardRef = useRef(false)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  if (disabled) return children

  const handleContextMenu = (event: MouseEvent<HTMLElement>) => {
    const active = document.activeElement
    returnFocusRef.current = active instanceof HTMLElement && rootRef.current?.contains(active)
      ? active
      : event.currentTarget
    const range = readComposedRange(rootRef.current)
    const fromKeyboard = keyboardOpenRef.current
    keyboardOpenRef.current = false
    openedByKeyboardRef.current = fromKeyboard
    const onSelection = Boolean(
      range && (fromKeyboard || isPointInRange(range, { clientX: event.clientX, clientY: event.clientY })),
    )
    const text = onSelection && range ? readSelectedTextInRange(range) : ''
    setSelectedText(text || null)
    onOpenMenu?.()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented) return
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    event.preventDefault()
    keyboardOpenRef.current = true
    const bounds = event.currentTarget.getBoundingClientRect()
    const range = readComposedRange(rootRef.current)
    const point = range
      ? getSelectionAnchor(range, { clientX: bounds.left, clientY: bounds.bottom })
      : null
    const clientX = point ? point.x : bounds.left
    const clientY = point ? point.y + point.height : bounds.bottom
    event.currentTarget.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }),
    )
  }

  const handleCloseAutoFocus = (event: Event) => {
    if (!openedByKeyboardRef.current || lastInteractionWasPointer()) {
      event.preventDefault()
      return
    }
    if (returnFocusRef.current?.isConnected) {
      event.preventDefault()
      returnFocusRef.current.focus()
    }
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        selectable
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-max min-w-44 max-w-(--radix-context-menu-content-available-width)"
        collisionPadding={8}
        loop
        onOpenAutoFocus={(event) => {
          if (!openedByKeyboardRef.current) event.preventDefault()
        }}
        onCloseAutoFocus={handleCloseAutoFocus}
      >
        {selectedText && (
          <>
            <ContextMenuItem onSelect={() => void copyAndNotify(selectedText, t('common.copied'))}>
              <Copy aria-hidden="true" />
              <span>{t('common.copy')}</span>
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => onAddSelectionToChat(selectedText)}>
              <Quote aria-hidden="true" />
              <span>{t('chat.contextMenu.addSelectionToChat')}</span>
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem onSelect={() => void copyAndNotify(getPlainText(), t('common.copied'))}>
          <Copy aria-hidden="true" />
          <span>{t('chat.contextMenu.copyMessage')}</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void copyAndNotify(markdown, t('common.copied'))}>
          <FileCode2 aria-hidden="true" />
          <span>{t('chat.contextMenu.copyMessageAsMarkdown')}</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={onAddMessageToChat}>
          <MessageSquarePlus aria-hidden="true" />
          <span>{t('chat.contextMenu.addMessageToChat')}</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
