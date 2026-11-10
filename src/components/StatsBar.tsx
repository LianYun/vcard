import { currentLanguage, t } from '../lib/i18n'
import type { LibrarySnapshot } from '../hooks/useLibrarySnapshot'

export function StatsBar({ stats }: { stats: LibrarySnapshot['stats'] | undefined }) {
  const formatter = new Intl.NumberFormat(currentLanguage())
  const items = [
    { label: t('今日待复习'), value: stats?.due, accent: 'text-rose-600' },
    { label: t('今日新词'), value: stats?.newCards },
    { label: t('总卡片数'), value: stats?.total },
  ]

  return (
    <ul className="today-stats app-surface">
      {items.map(({ label, value, accent }) => (
        <li key={label}>
          <strong className={accent}>{value === undefined ? '—' : formatter.format(value)}</strong>
          <span>{label}</span>
        </li>
      ))}
    </ul>
  )
}
