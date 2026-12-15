import { useTranslation } from '../../i18n'
import { memo, useMemo, type ReactElement, type ReactNode } from 'react'
import type { UIAttachment } from '../../types/chat'
import { browserReferenceAttachment } from '../../lib/browserReferenceView'
import { splitBrowserReferencePrompt } from '../../lib/browserReferences'
import { AttachmentGallery } from './AttachmentGallery'
import { MessageActionBar, type MessageBranchAction } from './MessageActionBar'

type Props = {
  content: string
  attachments?: UIAttachment[]
  branchAction?: MessageBranchAction
  timestamp?: number
  wrapBubble?: (bubble: ReactElement) => ReactNode
}

export const UserMessage = memo(function UserMessage({ content: rawContent, attachments: rawAttachments, branchAction, timestamp, wrapBubble }: Props) {
  const t = useTranslation()
  const { content, attachments } = useMemo(() => {
    const { references, text } = splitBrowserReferencePrompt(rawContent)
    if (references.length === 0) return { content: text, attachments: rawAttachments }
    return {
      content: text,
      attachments: [...references.map((reference) => browserReferenceAttachment(reference)), ...(rawAttachments ?? [])],
    }
  }, [rawContent, rawAttachments])
  const hasText = content.trim().length > 0
  const bubble = hasText ? (
    <div className="w-fit max-w-full min-w-0 self-end overflow-hidden rounded-xl rounded-br-sm border border-transparent bg-message px-4 py-2.5 text-sm leading-relaxed text-foreground whitespace-pre-wrap break-words [overflow-wrap:anywhere] [word-break:break-word]">
      {content}
    </div>
  ) : null

  return (
    <div className="group mb-5 flex w-full min-w-0 flex-row-reverse">
      <div
        data-message-shell="user"
        className="flex min-w-0 w-full max-w-[82%] flex-col items-end gap-2 wrap-break-word sm:max-w-[78%] lg:max-w-[72%]"
      >
        {attachments && attachments.length > 0 && (
          <AttachmentGallery attachments={attachments} variant="message" />
        )}

        {bubble && (wrapBubble ? wrapBubble(bubble) : bubble)}

        {hasText && (
          <MessageActionBar
            copyText={content}
            copyLabel={t('chat.copyPrompt')}
            branchAction={branchAction}
            align="end"
            timestamp={timestamp}
          />
        )}
      </div>
    </div>
  )
})
