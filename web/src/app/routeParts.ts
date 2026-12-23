import { isAvailable, type Part } from '../lib/unavailable'
import type { Route } from './router'

const ROUTE_PARTS: Partial<Record<Route['view'], Part>> = {
  import: 'import', ask: 'assistant', rules: 'routines', 'workspace-activity': 'workspace-activity',
}

/** Whether this server has what a page needs. */
export const routeOffered = (view: Route['view']): boolean => isAvailable(ROUTE_PARTS[view])

/** The page an address opens instead when this server lacks what it needs. */
export function offeredRoute(route: Route): Route {
  if (routeOffered(route.view)) return route
  return route.view === 'import' ? { view: 'settings', section: 'data' } : { view: 'inbox' }
}
