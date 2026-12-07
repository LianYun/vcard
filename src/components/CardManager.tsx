import type { LibrarySnapshot, StudyDetailsSnapshot } from '../hooks/useLibrarySnapshot'
import type { Card, StudyScope } from '../types'
import { LibraryPage } from './LibraryPage'
import { StudyDetailsPage, type StudyDetails } from './StudyDetailsPage'
import { TodayPage } from './TodayPage'

export type CardsSection = 'today' | 'history' | 'library'

interface Props {
  history: StudyDetailsSnapshot | null
  historyError: string | null
  snapshot: LibrarySnapshot | null
  loadError: string | null
  section: CardsSection
  managementRequest: { view: 'decks' | 'tags'; revision: number } | null
  deckReturn: { id: string; revision: number } | null
  sessionDeckLabel?: string
  onDeckAdd: (id: string) => void
  onDeckStudy: (id: string) => void
  onOpenDetails: (page: StudyDetails) => void
  onAhead?: (days: number) => void
  onStudy?: (scope: StudyScope, deckId: string | null) => void
  onChooseDeckStudy: () => void
  onTagStudy: (scope: StudyScope) => void
  onEditScope: () => void
  onResume: () => void
  onBrowse: (cards: Card[], focused?: boolean) => void
  sessionScope: StudyScope
  canResume?: boolean
  refreshKey: number
  onChanged?: () => void
  highlightCardId?: string | null
  onHighlightConsumed?: () => void
}

export function CardManager({
  history, historyError, snapshot, loadError, section, managementRequest, deckReturn, sessionDeckLabel,
  onDeckAdd, onDeckStudy, onOpenDetails, onAhead, onChooseDeckStudy, onStudy, onBrowse, onTagStudy,
  onEditScope, onResume, sessionScope, canResume, onChanged, highlightCardId, onHighlightConsumed,
}: Props) {
  return (
    <div className="flex flex-col gap-6">
      {loadError && <p role="alert" className="text-red-600">{loadError}</p>}
      {section === 'today' && (
        <TodayPage
          snapshot={snapshot}
          history={history}
          historyError={historyError}
          sessionDeckLabel={sessionDeckLabel}
          sessionScope={sessionScope}
          canResume={canResume}
          onDeckAdd={onDeckAdd}
          onOpenDetails={onOpenDetails}
          onStudy={onStudy}
          onChooseDeckStudy={onChooseDeckStudy}
          onTagStudy={onTagStudy}
          onEditScope={onEditScope}
          onResume={onResume}
          onBrowse={onBrowse}
          onChanged={onChanged}
        />
      )}
      {section === 'history' && (
        <div className="space-y-6">
          <StudyDetailsPage snapshot={history} loadError={historyError} page="stats" embedded onAhead={days => onAhead?.(days)} onExit={() => {}} />
        </div>
      )}
      <LibraryPage
        active={section === 'library'}
        snapshot={snapshot}
        managementRequest={managementRequest}
        deckReturn={deckReturn}
        onDeckAdd={onDeckAdd}
        onDeckStudy={onDeckStudy}
        onChanged={onChanged}
        highlightCardId={highlightCardId}
        onHighlightConsumed={onHighlightConsumed}
      />
    </div>
  )
}
