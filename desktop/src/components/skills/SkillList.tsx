import { useEffect, useMemo, type ReactNode } from 'react'
import { Button } from '../shared/ui/button'
import { LoadingBlock } from '../shared/LoadingBlock'
import { ChevronRight, FileText, Plus } from 'lucide-react'
import { useSkillStore } from '../../stores/skillStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useSessionField } from '../../stores/chatStore'
import { useUIStore } from '../../stores/uiStore'
import { useTranslation } from '../../i18n'
import { SearchField } from '../shared/SearchField'
import type { SkillMeta, SkillSource } from '../../types/skill'

const SOURCE_ORDER: SkillSource[] = ['user', 'claudeCode', 'project', 'plugin', 'mcp', 'bundled']

type SkillListProps = {
  /** Search text, kept by the parent so it survives opening a skill's detail. */
  query: string
  onQueryChange: (query: string) => void
}

export function SkillList({ query, onQueryChange }: SkillListProps) {
  const { skills, isLoading, error, fetchSkills, fetchSkillDetail } =
    useSkillStore()
  const sessions = useSessionStore((s) => s.sessions)
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  const t = useTranslation()
  const activeSession = sessions.find((session) => session.id === activeSessionId)
  const workspaceWorkDir = useSessionField(activeSessionId, 'mirror')?.workspace.workDir
  const currentWorkDir = workspaceWorkDir || activeSession?.workDir || undefined
  const projectName = currentWorkDir?.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || null
  const normalizedSearchQuery = query.trim().toLocaleLowerCase()

  useEffect(() => {
    fetchSkills(currentWorkDir)
  }, [fetchSkills, currentWorkDir])

  const filteredSkills = useMemo(() => {
    if (!normalizedSearchQuery) return skills

    return skills.filter((skill) => {
      const fields = [
        skill.name,
        skill.displayName,
        skill.description,
        skill.source,
        t(`settings.skills.source.${skill.source}`),
        skill.version,
        skill.pluginName,
      ]

      return fields.some((field) =>
        field?.toLocaleLowerCase().includes(normalizedSearchQuery),
      )
    })
  }, [skills, normalizedSearchQuery, t])

  const grouped = useMemo(() => {
    const result: Partial<Record<SkillSource, SkillMeta[]>> = {}
    for (const skill of filteredSkills) {
      const src = skill.source as SkillSource
      ;(result[src] ??= []).push(skill)
    }
    return result
  }, [filteredSkills])

  const header = (
    <div className="mb-5 flex flex-wrap items-center gap-2.5">
      <div className="mr-auto flex items-baseline gap-2.5">
        <h2 className="text-xl font-semibold text-foreground">{t('settings.skills.pageTitle')}</h2>
        <span className="text-xs text-muted-foreground">
          {t('settings.skills.installedCount', { count: String(skills.length) })}
        </span>
      </div>
      <SearchField
        value={query}
        onChange={onQueryChange}
        aria-label={t('settings.skills.searchLabel')}
        placeholder={t('settings.skills.searchPlaceholder')}
        className="w-[230px] min-w-[140px] max-w-full max-[780px]:flex-1"
      />
      <SkillAddButton />
    </div>
  )

  if (isLoading) {
    return (
      <div className="min-w-0">
        {header}
        <LoadingBlock />
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-w-0">
        {header}
        <div className="text-sm text-destructive py-4">{error}</div>
      </div>
    )
  }

  return (
    <div className="min-w-0">
      {header}

      {skills.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-sm text-muted-foreground">{t('settings.skills.empty')}</p>
          <p className="mt-1 text-xs text-subtle-foreground">{t('settings.skills.emptyHint')}</p>
        </div>
      ) : filteredSkills.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-sm text-muted-foreground">{t('settings.skills.noSearchResults')}</p>
          <p className="mt-1 text-xs text-subtle-foreground">{t('settings.skills.noSearchResultsHint')}</p>
        </div>
      ) : (
        SOURCE_ORDER.map((source) => {
          const group = grouped[source]
          if (!group?.length) return null
          const sourceLabel = t(`settings.skills.source.${source}`)

          return (
            <section key={source} aria-label={sourceLabel} className="mb-5.5 last:mb-0">
              <h3 className="mb-1.25 flex items-center gap-2.25 text-sm font-semibold text-foreground">
                {t('settings.skills.groupTitle', { source: sourceLabel })}
                <span className="inline-flex min-w-[22px] items-center justify-center rounded-full bg-hover px-1.5 py-px text-2xs font-normal text-muted-foreground">
                  {group.length}
                </span>
              </h3>

              <div className="flex flex-col">
                {group.map((skill) => (
                  <button
                    key={`${skill.source}-${skill.name}`}
                    type="button"
                    onClick={() =>
                      skill.hasDirectory &&
                      fetchSkillDetail(skill.source, skill.name, currentWorkDir, 'skills')
                    }
                    disabled={!skill.hasDirectory}
                    className="skill-row group relative flex w-full min-w-0 items-center gap-2.75 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none active:bg-hover disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:h-px after:bg-border after:content-[''] hover:after:opacity-0 focus-visible:after:opacity-0 active:after:opacity-0 [&:has(+.skill-row:hover)]:after:opacity-0 [&:has(+.skill-row:focus-visible)]:after:opacity-0"
                  >
                    <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg border border-border text-muted-foreground">
                      <FileText size={17} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.75">
                      <span className="flex min-w-0 items-center gap-2.25">
                        <span className="truncate text-sm font-medium text-foreground">
                          {skill.displayName || skill.name}
                        </span>
                        {source === 'project' && projectName ? <SkillBadge>{projectName}</SkillBadge> : null}
                        {skill.version ? <SkillBadge>v{skill.version}</SkillBadge> : null}
                        {skill.userInvocable ? <SkillBadge>{t('settings.skills.slashCommand')}</SkillBadge> : null}
                      </span>
                      <span className="truncate text-xs leading-normal text-muted-foreground">
                        <span>{sourceLabel}</span>
                        {skill.pluginName ? <> · <span>{skill.pluginName}</span></> : null}
                        {skill.description ? <> · <span>{skill.description}</span></> : null}
                      </span>
                    </span>
                    <ChevronRight
                      size={14}
                      aria-hidden="true"
                      className="mr-1 flex-none text-subtle-foreground"
                    />
                  </button>
                ))}
              </div>
            </section>
          )
        })
      )}
    </div>
  )
}

function SkillBadge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex flex-none items-center rounded-sm bg-hover px-1.5 py-0.5 text-2xs text-muted-foreground">
      {children}
    </span>
  )
}

function SkillAddButton() {
  const t = useTranslation()
  return (
    <Button onClick={() => useUIStore.getState().openSettings('plugins')}>
      <Plus aria-hidden="true" />
      {t('settings.skills.addFromPlugins')}
    </Button>
  )
}
