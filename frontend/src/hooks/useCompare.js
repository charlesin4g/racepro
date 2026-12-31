import { useSyncExternalStore } from 'react'
import { getCompareEntries, subscribeCompare } from '../data/compareStore.js'

export function useCompareEntries() {
  return useSyncExternalStore(subscribeCompare, getCompareEntries, getCompareEntries)
}
