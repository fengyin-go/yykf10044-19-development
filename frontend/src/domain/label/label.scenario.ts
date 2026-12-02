/* eslint-disable no-console */
import assert from 'node:assert/strict'

import {
  attemptPlanting,
  bayOccupancy,
  cloneState,
  pendingChecklist,
  scanTag,
  setNetwork,
  traceByTagNo,
  verifyStub,
} from './engine'
import { buildSeedState } from './seed'

let passed = 0
function check(name: string, fn: () => void): void {
  fn()
  passed += 1
  console.log(`  ✓ ${name}`)
}

const fresh = (): ReturnType<typeof buildSeedState> => cloneState(buildSeedState())

// 剧本：先发 A 的 N17，留签发联，把接栽手机切到断网；
// 原苗床换发 A 的 C17 后再把 N17 发给 B（种子数据已处于该状态）。
const state = fresh()

console.log('一、断网卸苗点扫描 A 株原 N17 纸签')
check('手机切到断网，只保留 08:00 的离线清单（无 C17、无 B 的重用签）', () => {
  const r = setNetwork(state, 'offline')
  assert.equal(r.ok, true)
  assert.equal(state.network, 'offline')
  assert.deepEqual(state.cache.tagIds, ['tag-n17-a'])
})

check('扫 A 的旧纸签 N17：离线清单已过期，生成待核凭证且不占栏', () => {
  const r = scanTag(state, { tagNo: 'N17', tagId: 'tag-n17-a', bay: 'BAY-1' })
  assert.equal(r.ok, true)
  const voucher = r.data!.voucher
  assert.equal(voucher.status, '待核')
  assert.equal(voucher.pendingReason, '原签已换发且未出示签发联')
  assert.equal(voucher.seedlingId, 'A')
  // 待核不占栏
  assert.equal(bayOccupancy(state, 'BAY-1').used, 0)
  assert.equal(bayOccupancy(state, 'BAY-1').free, 1)
  // A 进入待核清单并保留原因
  const pending = pendingChecklist(state).map((s) => s.id)
  assert.deepEqual(pending, ['A'])
})

const voucherA = state.vouchers.find((v) => v.scannedTagNo === 'N17' && v.mode === 'offline')!

console.log('二、另扫一张只剩明文 N17 的破签')
check('破签仅存明文、查不到发放记录：待核，原因明确，仍不占栏', () => {
  const r = scanTag(state, { tagNo: 'N17', bay: 'BAY-1' })
  assert.equal(r.ok, true)
  assert.equal(r.data!.voucher.status, '待核')
  assert.equal(r.data!.voucher.pendingReason, '破损签仅存明文无发放记录')
  assert.equal(bayOccupancy(state, 'BAY-1').free, 1)
})

console.log('三、断网下不能拿待核凭证当实接')
check('待核凭证直接试办实接被拒，不占栏', () => {
  const r = attemptPlanting(state, { voucherId: voucherA.id, tagId: 'tag-n17-a', bay: 'BAY-1' })
  assert.equal(r.ok, false)
  assert.match(r.message, /待核/)
  assert.equal(bayOccupancy(state, 'BAY-1').used, 0)
})

console.log('四、若 A 尚待核，先核实签发联（发放号+批次+日期）')
check('错误批次的签发联核对不通过', () => {
  const r = verifyStub(state, voucherA.id, {
    issueNo: 'tag-n17-a',
    batch: 'WRONG-BATCH',
    issuedAt: '2026-12-02 07:30',
  })
  assert.equal(r.ok, false)
})

check('签发联三项对上：转为待核-签发联已核，仍不占栏', () => {
  const r = verifyStub(state, voucherA.id, {
    issueNo: 'tag-n17-a',
    batch: 'BT-20261201',
    issuedAt: '2026-12-02 07:30',
  })
  assert.equal(r.ok, true)
  assert.equal(voucherA.status, '待核-签发联已核')
  assert.equal(voucherA.stubVerified, true)
  assert.equal(bayOccupancy(state, 'BAY-1').free, 1)
})

check('不能把 A 的 N17 凭证记到 B：拿 B 的重用签试办，串株被拒且不占栏', () => {
  const r = attemptPlanting(state, { voucherId: voucherA.id, tagId: 'tag-n17-b', bay: 'BAY-1' })
  assert.equal(r.ok, false)
  assert.match(r.message, /不符|串株/)
  assert.equal(voucherA.status, '拒办')
  assert.equal(bayOccupancy(state, 'BAY-1').used, 0)
  // 该凭证已被拒办；更正为匹配的签或重新扫码核实后再试办。
})

// 串株拒办会把凭证置为拒办：重新核实签发联生成一张可用凭证，继续剧本。
const voucherA2 = scanTag(state, { tagNo: 'N17', tagId: 'tag-n17-a', bay: 'BAY-1' }).data!.voucher
verifyStub(state, voucherA2.id, {
  issueNo: 'tag-n17-a',
  batch: 'BT-20261201',
  issuedAt: '2026-12-02 07:30',
})

console.log('五、用 A 的两张签各试一次：只计一次，留用第一张成功的签')
check('先用原签 N17（tag-n17-a）试办：成功实接，占 BAY-1 唯一位置', () => {
  const r = attemptPlanting(state, { voucherId: voucherA2.id, tagId: 'tag-n17-a', bay: 'BAY-1' })
  assert.equal(r.ok, true)
  assert.equal(r.data!.seedlingId, 'A')
  assert.equal(r.data!.tagId, 'tag-n17-a')
  assert.equal(r.data!.tagNo, 'N17')
  const occ = bayOccupancy(state, 'BAY-1')
  assert.equal(occ.used, 1)
  assert.equal(occ.free, 0)
  assert.equal(state.tags.find((t) => t.id === 'tag-n17-a')!.status, '已实接')
  // 实接落定，A 的待核原因清除
  assert.equal(pendingChecklist(state).some((s) => s.id === 'A'), false)
})

check('再用新签 C17（tag-c17-a）试同一株：同一轮次只允许一次，拒办', () => {
  const r = attemptPlanting(state, { voucherId: voucherA2.id, tagId: 'tag-c17-a', bay: 'BAY-1' })
  assert.equal(r.ok, false)
  assert.match(r.message, /已用签|不能重复实接/)
  // A 仍只计一次
  const aPlantings = state.plantings.filter((p) => p.seedlingId === 'A')
  assert.equal(aPlantings.length, 1)
  assert.equal(aPlantings[0].tagId, 'tag-n17-a')
})

check('栏位已满时新的实接被拒，卸苗栏实际占用数核对一致', () => {
  const scan = scanTag(state, { tagNo: 'N17', tagId: 'tag-n17-b', bay: 'BAY-1' })
  const v = scan.data!.voucher
  // 断网缓存里没有 B 的重用签 → 待核
  assert.equal(v.status, '待核')
  const r = attemptPlanting(state, { voucherId: v.id, tagId: 'tag-n17-b', bay: 'BAY-1' })
  assert.equal(r.ok, false)
})

check('B 株始终未接', () => {
  assert.equal(state.plantings.some((p) => p.seedlingId === 'B'), false)
})

console.log('六、联网后按编号 N17 检索：原签、新签、重用签的来源与发放时间')
setNetwork(state, 'online')
check('N17 检索分别给出 A 原签与 B 重用签的实株来源、发放时间', () => {
  const traces = traceByTagNo(state, 'N17')
  const ids = traces.map((t) => t.tag.id)
  assert.ok(ids.includes('tag-n17-a'))
  assert.ok(ids.includes('tag-n17-b'))
  assert.ok(ids.includes('tag-broken-n17'))
  const original = traces.find((t) => t.tag.id === 'tag-n17-a')!
  const reused = traces.find((t) => t.tag.id === 'tag-n17-b')!
  assert.match(original.sourceText, /A/)
  assert.equal(original.tag.issuedAt, '2026-12-02 07:30')
  assert.match(reused.sourceText, /B/)
  assert.equal(reused.tag.issuedAt, '2026-12-02 10:05')
  // 原签发签联可查
  assert.equal(original.stub?.issueNo, 'tag-n17-a')
  // 已实接的签能看到留用结果
  assert.equal(original.planting?.tagId, 'tag-n17-a')
})

check('C17 检索能看到它是 A 的换发签及发放时间', () => {
  const traces = traceByTagNo(state, 'C17')
  assert.equal(traces.length, 1)
  assert.equal(traces[0].tag.seedlingId, 'A')
  assert.match(traces[0].sourceText, /换发/)
  assert.equal(traces[0].tag.issuedAt, '2026-12-02 09:10')
})

console.log('七、在线唯一定位与明文重用的待核规则')
check('在线扫 C17（唯一在用）可直接定位 A，给出可实接凭证', () => {
  const s = fresh()
  const r = scanTag(s, { tagNo: 'C17', tagId: 'tag-c17-a', bay: 'BAY-2' })
  assert.equal(r.data!.voucher.status, '可实接')
  assert.equal(r.data!.voucher.seedlingId, 'A')
  assert.equal(r.data!.voucher.pendingReason, undefined)
})

check('在线只给明文 N17（A 原签已换发 + B 重用签在用）→ 编号重用无法唯一定位，保留待核原因', () => {
  const s = fresh()
  const r = scanTag(s, { tagNo: 'N17', bay: 'BAY-2' })
  assert.equal(r.data!.voucher.status, '待核')
  assert.equal(r.data!.voucher.pendingReason, '明文编号重用无法唯一定位')
})

check('待核原因只保留给明文无法唯一定位的纸签；可唯一定位的签无待核原因', () => {
  const s = fresh()
  scanTag(s, { tagNo: 'C17', tagId: 'tag-c17-a', bay: 'BAY-2' })
  assert.equal(pendingChecklist(s).length, 0)
  scanTag(s, { tagNo: 'N17', bay: 'BAY-2' })
  const pending = pendingChecklist(s)
  assert.ok(pending.every((seedling) => typeof seedling.pendingReason === 'string'))
})

console.log(`\n全部 ${passed} 项领域检查通过`)
