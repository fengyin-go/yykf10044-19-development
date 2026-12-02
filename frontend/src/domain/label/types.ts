/**
 * 换标实株定位领域对象。
 *
 * 一棵实株（苗木）在同一移栽轮次里可能先后挂过多张纸签：
 * 原签被「换发」后，明文编号可以被「重发」给另一株。因此单凭纸签上的明文编号
 * 不一定能唯一定位到实株，需要签发联（发放号 + 批次 + 日期）或扫码凭证来定位。
 */

/** 纸签生命周期状态。 */
export type TagStatus =
  | '在用' // 当前挂在某株实株上、有效
  | '已换发' // 原苗床把该签从原株收回换发新签，本签已不再代表原株
  | '已实接' // 已在卸苗点办成一次实接，随实株落栏
  | '作废' // 破损/灭失等不可用

/** 扫码凭证状态。 */
export type VoucherStatus =
  | '待核' // 明文编号无法唯一定位实株，等待核实
  | '待核-签发联已核' // 签发联三项已对上，仍未实接
  | '可实接' // 可唯一定位实株，允许试办实接
  | '已实接' // 已办成一次实接
  | '拒办' // 试办未通过（栏满/重复等）

/** 网络状态：断网卸苗点只能读到离线清单（缓存）。 */
export type NetworkMode = 'online' | 'offline'

/** 待核原因码。只有「明文且无法唯一定位」的纸签才保留待核原因。 */
export type PendingReason =
  | '明文编号重用无法唯一定位' // 同一明文编号存在两张在用实株纸签
  | '原签已换发且未出示签发联' // 缓存里的签已被换发，离线清单尚未收到换标
  | '破损签仅存明文无发放记录' // 破签：只有明文，查不到发放号/批次/日期
  | '离线清单无此编号' // 断网扫到缓存里没有的编号

/** 纸签（实株纸签）。 */
export interface PaperTag {
  id: string // 标签实例唯一 ID（发放号，全局唯一）
  tagNo: string // 纸签上的明文编号，可被重用（如 N17）
  seedlingId: string // 该签当前/曾经对应的实株
  batch: string // 批次
  issuedAt: string // 发放时间（日期时间）
  status: TagStatus
  /** 换发/重用关系：本签是哪张签换发而来（原签 ID）。 */
  replacedFrom?: string
  /** 备注，例如破损。 */
  note?: string
}

/** 原苗床交出的签发联（与现场纸签的发放号、批次、日期对应）。 */
export interface IssueStub {
  id: string
  issueNo: string // 发放号
  tagNo: string // 明文编号
  seedlingId: string // 签发时对应的实株
  batch: string
  issuedAt: string
  retained: boolean // 接栽人手里是否留存
}

/** 现场扫码产生的接栽扫码凭证。 */
export interface ScanVoucher {
  id: string
  scannedTagNo: string // 现场扫到/手填的明文编号
  scannedTagId?: string // 若扫到带发放号的完整签，记录标签实例 ID
  seedlingId?: string // 定位到的实株（待核时可能为空）
  round: string // 移栽轮次
  mode: NetworkMode // 扫码时网络状态
  status: VoucherStatus
  pendingReason?: PendingReason
  stubVerified: boolean // 是否用签发联核实过
  createdAt: string
  /** 实接成功后落库的接栽记录 ID。 */
  plantingId?: string
  note?: string
}

/** 移栽（接栽）记录：实际接收对应苗木，保存用了哪张纸签。 */
export interface PlantingRecord {
  id: string
  round: string
  seedlingId: string // 实际接收的实株
  tagId: string // 实接时使用的纸签实例（留用的是哪一张签）
  tagNo: string
  voucherId: string // 依据哪张扫码凭证
  bay: string // 卸苗栏
  plantedAt: string
}

/** 卸苗栏：容量有限，实接一株占一个位置。 */
export interface UnloadBay {
  code: string
  capacity: number
}

/** 苗木（实株）。 */
export interface Seedling {
  id: string // A / B ...
  species: string
  /** 待核清单：该株当前是否有待核事项。 */
  pending: boolean
  /** 待核原因（仅明文无法唯一定位时保留）。 */
  pendingReason?: PendingReason
  /** 缓存的上次核对时间。 */
  lastCheckedAt?: string
}

/** 离线清单：断网瞬间缓存的纸签，断网后收不到换标。 */
export interface OfflineCache {
  syncedAt: string
  tagIds: string[]
}

/** 整个换标核验领域的本地状态。 */
export interface NurseryState {
  network: NetworkMode
  round: string
  seedlings: Seedling[]
  tags: PaperTag[]
  stubs: IssueStub[]
  vouchers: ScanVoucher[]
  plantings: PlantingRecord[]
  bays: UnloadBay[]
  cache: OfflineCache
  seq: number
}

export interface DomainResult<T = undefined> {
  ok: boolean
  message: string
  data?: T
}
