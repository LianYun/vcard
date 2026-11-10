import type { ReactNode } from 'react'
import type { StudyDetails } from './StudyDetailsPage'
import { t } from '../lib/i18n'

export function StudyHub({onOpenDetails,children,quickStudy,preview}:{onOpenDetails:(page:StudyDetails)=>void;children?:ReactNode;quickStudy?:ReactNode;preview?:ReactNode}) {
  return <section className="study-hub app-surface">
    <div className="study-hub-nav">
      <h3>{t('每日复习')}</h3>
      {children}
    </div>
    {preview}
      <div className="study-hub-actions">
        {quickStudy}
        <button className="btn-secondary" onClick={()=>onOpenDetails('ahead')}>{t('提前学习')}</button>
      </div>
  </section>
}
