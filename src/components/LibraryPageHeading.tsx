import type { ReactNode } from 'react'
import './LibraryPageHeading.css'

export function LibraryPageHeading({ title, description, icon, back, action }: {
  title: string; description?: string; icon: ReactNode; back: ReactNode; action: ReactNode
}) {
  return <header className="library-page-heading">
    <div className="library-page-nav">{back}{action}</div>
    <div className="library-page-title">
      <span className="library-page-icon">{icon}</span>
      <div className="library-page-title-copy">
        <h2 id="library-page-title">{title}</h2>
        {description && <p>{description}</p>}
      </div>
    </div>
  </header>
}
