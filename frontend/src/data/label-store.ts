import { buildSeedState } from '@/domain/label/seed'
import type { NurseryState } from '@/domain/label/types'

const LABEL_STORAGE_KEY = 'nursery-marker:label-state'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function read(): NurseryState {
  const fallback = buildSeedState()
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(LABEL_STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(LABEL_STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    return { ...fallback, ...(JSON.parse(raw) as NurseryState) }
  } catch {
    window.localStorage.setItem(LABEL_STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: NurseryState | null = null

export function labelState(): NurseryState {
  if (cache === null) {
    cache = read()
  }
  return cache
}

export function saveLabelState(state: NurseryState): void {
  cache = state
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(LABEL_STORAGE_KEY, JSON.stringify(state))
  }
}

export function resetLabelState(): NurseryState {
  const fresh = clone(buildSeedState())
  saveLabelState(fresh)
  return fresh
}

export function labelStorageKey(): string {
  return LABEL_STORAGE_KEY
}
