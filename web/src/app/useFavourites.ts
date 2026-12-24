// The pinned items (sidebar-favourites D2), for the Notes space and the native sidebar, from local data only, so
// pins, order and renames from other devices show after sync and everything works offline.
import { useMemo } from 'react'
import { favouritesOf, type Favourite } from '../lib/favourites'
import { useLabels, usePinnedNoteRows, useProjects, useUserPrefsRow } from '../lib/localData'
import { useViews } from './useViews'

export function useFavourites(): Favourite[] {
  const prefs = useUserPrefsRow()
  const projects = useProjects()
  const labels = useLabels()
  const views = useViews()
  const notes = usePinnedNoteRows()
  return useMemo(() => favouritesOf(prefs, { projects, labels, views, notes }), [prefs, projects, labels, views, notes])
}
