import type { ReactNode } from 'react'
import type { StudyDetails } from './StudyDetailsPage'
import { t } from '../lib/i18n'

export function StudyHub({ onOpenDetails, children, quickStudy, browseAction, preview }: {
  onOpenDetails: (page: StudyDetails) => void
  children?: ReactNode
  quickStudy?: ReactNode
  browseAction?: ReactNode
  preview?: ReactNode
}) {
  return <section className="study-hub app-surface">
    <div className="study-hub-nav">
      <h3>{t('每日复习')}</h3>
      {children}
    </div>
    {preview}
    <div className="study-hub-actions">
      <div className="study-hub-group" role="group" aria-label={t('专项学习')}>
        {quickStudy}
        <button className="btn-secondary" onClick={() => onOpenDetails('ahead')}>{t('提前学习')}</button>
      </div>
      {browseAction && <div className="study-hub-browse">{browseAction}</div>}
    </div>
  </section>
}
