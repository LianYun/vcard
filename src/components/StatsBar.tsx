import { currentLanguage, t } from '../lib/i18n'
import type { LibrarySnapshot } from '../hooks/useLibrarySnapshot'

export function StatsBar({ stats, scoped = false, totalAll }: { stats: LibrarySnapshot['stats'] | undefined; scoped?: boolean; totalAll?: number }) {
  const formatter = new Intl.NumberFormat(currentLanguage())
  const items = [
    { label: t('今日待复习'), value: stats?.due, accent: 'text-rose-600' },
    { label: t('今日新词'), value: stats?.newCards },
    { label: scoped ? t('范围内卡片') : t('总卡片数'), value: stats?.total, sub: scoped && totalAll !== undefined ? t('全库共 {0} 张', formatter.format(totalAll)) : undefined },
  ]

  return (
    <ul className="today-stats app-surface">
      {items.map(({ label, value, accent, sub }) => (
        <li key={label}>
          <strong className={accent}>{value === undefined ? '—' : formatter.format(value)}</strong>
          <span>{label}</span>
          {sub && <small className="text-xs text-slate-400">{sub}</small>}
        </li>
      ))}
    </ul>
  )
}
