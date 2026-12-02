import type {
  DomainResult,
  NurseryState,
  PaperTag,
  PendingReason,
  PlantingRecord,
  ScanVoucher,
  Seedling,
} from './types'

/** 深拷贝，保证纯函数语义（测试里反复试办不污染原状态）。 */
export function cloneState(state: NurseryState): NurseryState {
  return JSON.parse(JSON.stringify(state)) as NurseryState
}

function nextId(prefix: string, state: NurseryState): string {
  const id = `${prefix}-${state.seq}`
  state.seq += 1
  return id
}

function nowText(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ')
}

/** 某株在本移栽轮次是否已办成过实接。 */
export function seedlingPlanted(state: NurseryState, seedlingId: string): boolean {
  return state.plantings.some((item) => item.seedlingId === seedlingId && item.round === state.round)
}

/** 该株已办成实接时，返回留用的那张签。 */
export function plantingOf(state: NurseryState, seedlingId: string): PlantingRecord | undefined {
  return state.plantings.find((item) => item.seedlingId === seedlingId && item.round === state.round)
}

/** 卸苗栏当前实接占用数与剩余位置。 */
export function bayOccupancy(state: NurseryState, bay: string): { used: number; capacity: number; free: number } {
  const target = state.bays.find((item) => item.code === bay)
  const capacity = target?.capacity ?? 0
  const used = state.plantings.filter((item) => item.bay === bay).length
  return { used, capacity, free: Math.max(0, capacity - used) }
}

/** 在线全量数据里，同一明文编号当前在用、可代表实株的纸签。 */
export function activeTagsByNo(state: NurseryState, tagNo: string): PaperTag[] {
  return state.tags.filter((tag) => tag.tagNo === tagNo && tag.status === '在用')
}

/**
 * 只凭明文编号能否唯一定位实株：
 * 编号可能因换发/重用先后绑过不同实株（如 N17 先 A 后 B）。
 * 只要该编号下非作废签对应过两个及以上实株，明文就无法唯一定位。
 */
function uniqueSeedlingByPlainNo(state: NurseryState, tagNo: string): string | undefined {
  const candidates = state.tags.filter((tag) => tag.tagNo === tagNo && tag.status !== '作废' && tag.seedlingId)
  const seedlingIds = [...new Set(candidates.map((tag) => tag.seedlingId))]
  return seedlingIds.length === 1 ? seedlingIds[0] : undefined
}

/** 断网时离线清单（缓存）里能看到的纸签。 */
export function cachedTags(state: NurseryState): PaperTag[] {
  return state.cache.tagIds
    .map((id) => state.tags.find((tag) => tag.id === id))
    .filter((tag): tag is PaperTag => Boolean(tag))
}

/** 缓存里按明文编号找签。 */
function cachedTagsByNo(state: NurseryState, tagNo: string): PaperTag[] {
  return cachedTags(state).filter((tag) => tag.tagNo === tagNo)
}

function setSeedlingPending(
  state: NurseryState,
  seedlingId: string | undefined,
  pending: boolean,
  reason?: PendingReason,
): void {
  if (!seedlingId) return
  const target = state.seedlings.find((item) => item.id === seedlingId)
  if (!target) return
  target.pending = pending
  target.pendingReason = pending ? reason : undefined
}

/** 刷新某株待核清单：有该株的待核凭证就保留待核，否则清掉。 */
function refreshSeedlingPending(state: NurseryState, seedlingId: string): void {
  const hasPending = state.vouchers.some(
    (voucher) =>
      voucher.seedlingId === seedlingId &&
      (voucher.status === '待核' || voucher.status === '待核-签发联已核'),
  )
  setSeedlingPending(state, seedlingId, hasPending, hasPending ? findPendingReason(state, seedlingId) : undefined)
}

function findPendingReason(state: NurseryState, seedlingId: string): PendingReason | undefined {
  return state.vouchers.find(
    (voucher) =>
      voucher.seedlingId === seedlingId &&
      (voucher.status === '待核' || voucher.status === '待核-签发联已核'),
  )?.pendingReason
}

export interface ScanInput {
  tagNo: string
  /** 完整签携带发放号；破签只给明文。 */
  tagId?: string
  bay: string
}

export interface ScanOutcome {
  voucher: ScanVoucher
}

/**
 * 现场扫码：生成一张接栽扫码凭证，把当天纸签与实际接栽的那株对应起来。
 *
 * 定位规则：
 * - 在线：同一明文编号在用签唯一时直接定位；多张在用签（编号重用）无法唯一定位 → 待核；
 *   扫到已换发签、或只有明文的破签 → 待核并写明原因。
 * - 断网：只读离线清单；缓存里的签若在全量数据里已被换发/重用 → 待核（离线清单尚未收到换标）。
 * 待核记录一律不占栏、不当实接。
 */
export function scanTag(state: NurseryState, input: ScanInput): DomainResult<ScanOutcome> {
  const tagNo = input.tagNo.trim()
  if (!tagNo) {
    return { ok: false, message: '纸签编号不能为空' }
  }
  const voucherId = nextId('voucher', state)
  const createdAt = nowText()
  const base: ScanVoucher = {
    id: voucherId,
    scannedTagNo: tagNo,
    scannedTagId: input.tagId,
    round: state.round,
    mode: state.network,
    status: '待核',
    stubVerified: false,
    createdAt,
    note: input.bay ? `目标卸苗栏 ${input.bay}` : undefined,
  }

  const exact = input.tagId ? state.tags.find((tag) => tag.id === input.tagId) : undefined
  const broken = state.tags.find(
    (tag) => tag.tagNo === tagNo && tag.status === '作废' && !tag.issuedAt,
  )

  let seedlingId: string | undefined
  let reason: PendingReason | undefined
  let status: ScanVoucher['status']

  if (state.network === 'offline') {
    // 破签没有发放号、扫描时给不出 tagId：只要同编号存在「仅存明文」的作废签，优先判破签。
    if (!input.tagId && broken) {
      reason = '破损签仅存明文无发放记录'
      status = '待核'
    } else {
      const cached = cachedTagsByNo(state, tagNo)
      if (cached.length === 0) {
        reason = '离线清单无此编号'
        status = '待核'
      } else {
        // 离线清单停在换标前：用全量数据判断缓存里的签现在是否还代表原株。
        const fresh = cached
          .map((tag) => state.tags.find((item) => item.id === tag.id))
          .filter((tag): tag is PaperTag => Boolean(tag))
        const stillValid = fresh.filter((tag) => tag.status === '在用')
        const reused = activeTagsByNo(state, tagNo)
        if (stillValid.length === 1 && reused.length === 1 && reused[0].id === stillValid[0].id) {
          seedlingId = stillValid[0].seedlingId
          status = '可实接'
        } else {
          // 缓存里的 N17 已换发，而同一明文又重发给了 B：离线无法唯一定位。
          seedlingId = cached[0].seedlingId
          reason = '原签已换发且未出示签发联'
          status = '待核'
        }
      }
    }
  } else {
    // 在线：完整签带发放号可直接定位实例；只给明文则按编号归集。
    if (exact && exact.status === '在用' && exact.tagNo === tagNo) {
      seedlingId = exact.seedlingId
      status = '可实接'
    } else if (exact && exact.status === '已换发') {
      seedlingId = exact.seedlingId
      reason = '原签已换发且未出示签发联'
      status = '待核'
    } else {
      // 只给明文：按编号历史上绑定过的实株集合判断能否唯一定位。
      const unique = uniqueSeedlingByPlainNo(state, tagNo)
      const actives = activeTagsByNo(state, tagNo)
      if (unique && actives.length >= 1) {
        seedlingId = unique
        status = '可实接'
      } else if (actives.length > 1 || (actives.length === 1 && !unique)) {
        reason = '明文编号重用无法唯一定位'
        status = '待核'
      } else if (broken) {
        reason = '破损签仅存明文无发放记录'
        status = '待核'
      } else {
        reason = '离线清单无此编号'
        status = '待核'
      }
    }
  }

  const voucher: ScanVoucher = { ...base, seedlingId, status, pendingReason: reason }
  state.vouchers.push(voucher)
  if (status === '待核') {
    setSeedlingPending(state, seedlingId, true, reason)
  }
  return {
    ok: true,
    message:
      status === '可实接'
        ? `扫码凭证 ${voucherId} 已生成，可唯一定位实株 ${seedlingId ?? ''}，可试办实接`
        : `扫码凭证 ${voucherId} 已生成，${reason ?? ''}，已列入待核，不占卸苗栏位置`,
    data: { voucher },
  }
}

/**
 * 核实签发联：发放号、批次、日期三项与现场纸签对应，且签发实株一致时通过。
 * 通过后凭证转为「待核-签发联已核」，仍不是实接、不占栏。
 */
export function verifyStub(
  state: NurseryState,
  voucherId: string,
  stub: { issueNo: string; batch: string; issuedAt: string },
): DomainResult {
  const voucher = state.vouchers.find((item) => item.id === voucherId)
  if (!voucher) return { ok: false, message: `没有找到凭证 ${voucherId}` }
  if (voucher.status === '已实接') return { ok: false, message: '该凭证已办成实接，无需再核实' }

  const tag = state.tags.find((item) => item.id === stub.issueNo)
  const issueStub = state.stubs.find((item) => item.issueNo === stub.issueNo)
  if (!tag || !issueStub) {
    return { ok: false, message: '签发联发放号查无记录，不能核实实株' }
  }
  const sameBatch = issueStub.batch === stub.batch && tag.batch === stub.batch
  const sameDate = issueStub.issuedAt === stub.issuedAt && tag.issuedAt === stub.issuedAt
  const sameTagNo = issueStub.tagNo === voucher.scannedTagNo
  if (!(sameBatch && sameDate && sameTagNo)) {
    return { ok: false, message: '签发联的批次或日期与现场纸签对不上，不能据此定位实株' }
  }
  if (!issueStub.retained) {
    return { ok: false, message: '接栽人手中没有留存该签发联，无法现场核对' }
  }

  voucher.stubVerified = true
  voucher.seedlingId = issueStub.seedlingId
  voucher.status = '待核-签发联已核'
  voucher.pendingReason = voucher.pendingReason // 仍保留待核原因，直到实接落定
  refreshSeedlingPending(state, issueStub.seedlingId)
  return {
    ok: true,
    message: `签发联三项已对上，确认明文 ${voucher.scannedTagNo} 对应实株 ${issueStub.seedlingId}，但仍需试办实接才占栏`,
  }
}

export interface PlantInput {
  voucherId: string
  /** 本次实接使用的纸签实例（A 的两张签各试一次时分别传入）。 */
  tagId: string
  bay: string
}

/**
 * 试办实接（从标签详情带本次扫码凭证回到移栽记录时调用）。
 * 只有查实签发联与实株相符（可实接或签发联已核）才可占移入栏一株：
 * - 不能把 A 的 N17 凭证记到 B；
 * - 不能拿待核记录当实接；
 * - 同一株换发的各张签在同一轮次只允许办成一次接栽；
 * - 卸苗栏满则拒办。
 */
export function attemptPlanting(state: NurseryState, input: PlantInput): DomainResult<PlantingRecord> {
  const voucher = state.vouchers.find((item) => item.id === input.voucherId)
  if (!voucher) return { ok: false, message: `没有找到扫码凭证 ${input.voucherId}` }

  if (voucher.status === '待核') {
    return { ok: false, message: '凭证仍处待核（明文无法唯一定位），不能当实接，请先核实签发联' }
  }

  const tag = state.tags.find((item) => item.id === input.tagId)
  if (!tag) return { ok: false, message: `没有找到纸签 ${input.tagId}` }
  if (tag.status === '作废') {
    return { ok: false, message: '破签/作废签不能用于实接' }
  }

  const seedlingId = voucher.seedlingId
  if (!seedlingId) return { ok: false, message: '凭证未定位到实株，无法实接' }

  // 同一株在同一轮次只允许一次实接，无论使用换发前还是换发后的签、无论是否同一张凭证。
  const existing = plantingOf(state, seedlingId)
  if (existing) {
    voucher.status = '拒办'
    return {
      ok: false,
      message: `实株 ${seedlingId} 本移栽轮次已用签 ${existing.tagNo}（${existing.tagId}）办成过一次接栽，不能重复实接`,
    }
  }

  if (voucher.status === '已实接') {
    return { ok: false, message: '该扫码凭证已办成实接，不能重复占栏' }
  }

  // 签与凭证定位的实株必须是同一株：不能把 A 的凭证记到 B。
  if (tag.seedlingId !== seedlingId) {
    voucher.status = '拒办'
    return {
      ok: false,
      message: `纸签 ${tag.tagNo}（${tag.id}）对应实株 ${tag.seedlingId}，与凭证定位的实株 ${seedlingId} 不符，禁止串株记账`,
    }
  }

  const occupancy = bayOccupancy(state, input.bay)
  if (occupancy.free <= 0) {
    voucher.status = '拒办'
    return {
      ok: false,
      message: `卸苗栏 ${input.bay} 已满（占用 ${occupancy.used}/${occupancy.capacity}），无法再占一株`,
    }
  }

  const planting: PlantingRecord = {
    id: nextId('plant', state),
    round: state.round,
    seedlingId,
    tagId: tag.id,
    tagNo: tag.tagNo,
    voucherId: voucher.id,
    bay: input.bay,
    plantedAt: nowText(),
  }
  state.plantings.push(planting)
  tag.status = '已实接'
  voucher.status = '已实接'
  voucher.plantingId = planting.id
  voucher.pendingReason = undefined // 实接落定，待核原因清除
  refreshSeedlingPending(state, seedlingId)
  const seedling = state.seedlings.find((item) => item.id === seedlingId)
  if (seedling) seedling.lastCheckedAt = nowText()

  const after = bayOccupancy(state, input.bay)
  return {
    ok: true,
    message: `实株 ${seedlingId} 已实接入栏 ${input.bay}，留用纸签 ${tag.tagNo}（${tag.id}）；栏位剩余 ${after.free}/${after.capacity}`,
    data: planting,
  }
}

export interface TagTrace {
  tag: PaperTag
  stub?: NurseryState['stubs'][number]
  planting?: PlantingRecord
  /** 原签/重用签的实株来源说明。 */
  sourceText: string
}

/**
 * 按明文编号检索（N17）：分别看到原签和重用签的实株来源及发放时间。
 */
export function traceByTagNo(state: NurseryState, tagNo: string): TagTrace[] {
  return state.tags
    .filter((tag) => tag.tagNo === tagNo.trim())
    .map((tag) => {
      const stub = state.stubs.find((item) => item.issueNo === tag.id)
      const planting = state.plantings.find((item) => item.tagId === tag.id)
      let sourceText: string
      if (tag.status === '作废' && !tag.issuedAt) {
        sourceText = '破损签：仅存明文，无发放号/批次/日期，无法定位实株来源'
      } else if (tag.replacedFrom) {
        sourceText = `换发签：实株来源 ${tag.seedlingId}，由 ${tag.replacedFrom} 换发`
      } else if (tag.status === '已换发') {
        sourceText = `原签：曾发放给实株 ${tag.seedlingId}，现已换发收回`
      } else {
        sourceText = `重用签：明文编号重发给实株 ${tag.seedlingId}`
      }
      return { tag, stub, planting, sourceText }
    })
}

/** 苗木标记待核清单：只有明文且无法唯一定位的纸签才保留待核原因。 */
export function pendingChecklist(state: NurseryState): Seedling[] {
  return state.seedlings.filter((seedling) => seedling.pending)
}

/** 联网/断网切换；联网时把离线清单同步到全量纸签并刷新缓存时间。 */
export function setNetwork(state: NurseryState, mode: NurseryState['network']): DomainResult {
  state.network = mode
  if (mode === 'online') {
    state.cache.syncedAt = nowText()
    state.cache.tagIds = state.tags.filter((tag) => tag.status !== '作废').map((tag) => tag.id)
    return { ok: true, message: `已联网，离线清单已同步，上次核对时间 ${state.cache.syncedAt}` }
  }
  return { ok: true, message: `已切到断网，手机只保留 ${state.cache.syncedAt} 缓存的离线清单` }
}
