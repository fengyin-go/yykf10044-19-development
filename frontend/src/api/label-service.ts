import {
  attemptPlanting,
  bayOccupancy,
  cachedTags,
  cloneState,
  pendingChecklist,
  scanTag,
  seedlingPlanted,
  setNetwork,
  traceByTagNo,
  verifyStub,
  type ScanInput,
  type TagTrace,
} from '@/domain/label/engine'
import { labelState, resetLabelState, saveLabelState } from '@/data/label-store'
import type {
  DomainResult,
  NurseryState,
  PlantingRecord,
  ScanVoucher,
} from '@/domain/label/types'

/** 当前状态快照（只读展示用）。 */
export function getState(): NurseryState {
  return labelState()
}

function commit(next: NurseryState): NurseryState {
  saveLabelState(next)
  return next
}

export function resetState(): NurseryState {
  return resetLabelState()
}

export function switchNetwork(mode: NurseryState['network']): DomainResult {
  const next = cloneState(labelState())
  const result = setNetwork(next, mode)
  commit(next)
  return result
}

export function scan(input: ScanInput): DomainResult<{ voucher: ScanVoucher }> {
  const next = cloneState(labelState())
  const result = scanTag(next, input)
  if (result.ok) commit(next)
  return result
}

export function verify(
  voucherId: string,
  stub: { issueNo: string; batch: string; issuedAt: string },
): DomainResult {
  const next = cloneState(labelState())
  const result = verifyStub(next, voucherId, stub)
  if (result.ok) commit(next)
  return result
}

export function plant(input: { voucherId: string; tagId: string; bay: string }): DomainResult<PlantingRecord> {
  const next = cloneState(labelState())
  const result = attemptPlanting(next, input)
  if (result.ok) commit(next)
  return result
}

export function trace(tagNo: string): TagTrace[] {
  return traceByTagNo(labelState(), tagNo)
}

export function checklist() {
  return pendingChecklist(labelState())
}

export function occupancy(bay: string) {
  return bayOccupancy(labelState(), bay)
}

export function cachedView() {
  return cachedTags(labelState())
}

export function isPlanted(seedlingId: string): boolean {
  return seedlingPlanted(labelState(), seedlingId)
}

export type { TagTrace } from '@/domain/label/engine'
