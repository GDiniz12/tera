import { createContext, useContext } from 'react'
import type { TabTarget } from '../../../shared/types'

export const NavigationContext = createContext<((target: TabTarget) => void) | null>(null)
export function useOpenTab() {
  const openTab = useContext(NavigationContext)
  if (!openTab) throw new Error('Navegação indisponível.')
  return openTab
}
