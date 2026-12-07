import { t } from '../lib/i18n'

export function TodayBackButton({ onExit }: { onExit: () => void }) {
  return <button type="button" className="browse-header-action btn-ghost" onClick={onExit}>
    <span aria-hidden="true">←</span>{t('返回今日练习')}
  </button>
}
