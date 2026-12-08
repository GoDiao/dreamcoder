import { CircleAlertIcon, RefreshCw } from 'lucide-react'
import { useTranslation } from '../../i18n'
import { useChatStore } from '../../stores/chatStore'
import { useWorkspacePanelStore, type WorkspaceTab } from '../../stores/workspacePanelStore'
import { UiPageFrame } from '../chat/UiPageFrame'
import { Button } from '../shared/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../shared/ui/select'

type Props = {
  sessionId: string
  tab: Extract<WorkspaceTab, { kind: 'uiPage' }>
}

export function UiPageTabView({ sessionId, tab }: Props) {
  const t = useTranslation()
  const hasMirror = useChatStore((state) => state.sessions[sessionId]?.mirror !== undefined)
  const page = useChatStore((state) =>
    state.sessions[sessionId]?.mirror?.uiPages?.find((candidate) => candidate.pageId === tab.pageId),
  )
  const patchTab = useWorkspacePanelStore((state) => state.patchTab)

  const latestRevision = page && Number.isInteger(page.revision) && page.revision >= 1 ? page.revision : null
  const isPageMissing = hasMirror && !page
  const isRevisionUnavailable =
    isPageMissing ||
    (latestRevision !== null && (!Number.isInteger(tab.revision) || tab.revision < 1 || tab.revision > latestRevision))
  const hasNewerRevision = latestRevision !== null && !isRevisionUnavailable && latestRevision > tab.revision
  const revisions =
    latestRevision !== null
      ? Array.from({ length: latestRevision }, (_, index) => latestRevision - index)
      : isPageMissing
        ? []
        : [tab.revision]
  const displayTitle = page?.title ?? tab.title

  const selectRevision = (nextRevision: number) => {
    if (!Number.isInteger(nextRevision) || nextRevision < 1) return
    if (latestRevision !== null && nextRevision > latestRevision) return
    patchTab(sessionId, tab.id, { revision: nextRevision, title: displayTitle })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ui-page-tab">
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-3 py-1.5">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
          {displayTitle}
        </span>
        {revisions.length > 0 ? (
          <Select
            value={isRevisionUnavailable ? '' : String(tab.revision)}
            onValueChange={(value) => selectRevision(Number(value))}
          >
            <SelectTrigger
              variant="ghost"
              size="toolbar"
              aria-label={t('uiPage.selectRevision')}
              data-testid="ui-page-revision-select"
            >
              <SelectValue placeholder={t('uiPage.revisionNumber', { revision: tab.revision })} />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {revisions.map((revision) => (
                <SelectItem key={revision} value={String(revision)}>
                  {revision === latestRevision
                    ? t('uiPage.revisionOptionLatest', { revision })
                    : t('uiPage.revisionNumber', { revision })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {hasNewerRevision && latestRevision !== null ? (
        <div
          role="status"
          data-testid="ui-page-new-revision-banner"
          className="flex shrink-0 items-center gap-2 border-b border-border bg-info-surface px-3 py-1.5 text-xs text-foreground"
        >
          <RefreshCw className="size-3.5 shrink-0 text-info" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            {t('uiPage.newRevisionAvailable', { revision: latestRevision })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => selectRevision(latestRevision)}
          >
            {t('uiPage.switchToRevision', { revision: latestRevision })}
          </Button>
        </div>
      ) : null}
      {isRevisionUnavailable ? (
        <div
          role="alert"
          data-testid="ui-page-unavailable"
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
        >
          <CircleAlertIcon
            className={`size-5 ${latestRevision !== null ? 'text-warning' : 'text-muted-foreground'}`}
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-foreground">
            {isPageMissing
              ? t('uiPage.pageUnavailable')
              : t('uiPage.revisionUnavailable', { revision: tab.revision })}
          </p>
          {latestRevision !== null ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => selectRevision(latestRevision)}
            >
              {t('uiPage.switchToRevision', { revision: latestRevision })}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <UiPageFrame
            key={`${sessionId}:${tab.pageId}:${tab.revision}`}
            sessionId={sessionId}
            pageId={tab.pageId}
            revision={tab.revision}
            title={tab.title}
            maxHeight={Infinity}
          />
        </div>
      )}
    </div>
  )
}
