/* eslint-disable no-console */
import assert from 'node:assert/strict'

// 在引入依赖前安装最小 localStorage shim，模拟浏览器持久化。
const mem = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key: string) => (mem.has(key) ? mem.get(key)! : null),
  setItem: (key: string, value: string) => void mem.set(key, value),
  removeItem: (key: string) => void mem.delete(key),
  clear: () => mem.clear(),
  key: (index: number) => [...mem.keys()][index] ?? null,
  get length() {
    return mem.size
  },
} as Storage
globalThis.window = { localStorage: globalThis.localStorage } as Window & typeof globalThis

const service = await import('@/api/label-service')

let passed = 0
function check(name: string, fn: () => void): void {
  fn()
  passed += 1
  console.log(`  ✓ ${name}`)
}

console.log('服务层端到端（含 localStorage 持久化）')

check('初始状态：A、B 两株，N17 有原签+重用签，缓存停在换标前', () => {
  const s = service.getState()
  assert.equal(s.seedlings.length, 2)
  assert.deepEqual(s.cache.tagIds, ['tag-n17-a'])
  assert.equal(s.tags.filter((t) => t.tagNo === 'N17').length, 3)
})

check('断网切换并持久化', () => {
  const r = service.switchNetwork('offline')
  assert.equal(r.ok, true)
  assert.equal(service.getState().network, 'offline')
  assert.ok(mem.get('nursery-marker:label-state')!.includes('offline'))
})

check('断网扫 A 的旧 N17：待核，不占栏', () => {
  const r = service.scan({ tagNo: 'N17', tagId: 'tag-n17-a', bay: 'BAY-1' })
  assert.equal(r.ok, true)
  assert.equal(r.data!.voucher.status, '待核')
  assert.equal(service.occupancy('BAY-1').free, 1)
})

const voucherId = service.getState().vouchers[0].id

check('待核直接试办被拒（不能拿待核当实接）', () => {
  const r = service.plant({ voucherId, tagId: 'tag-n17-a', bay: 'BAY-1' })
  assert.equal(r.ok, false)
})

check('核实签发联通过', () => {
  const r = service.verify(voucherId, {
    issueNo: 'tag-n17-a',
    batch: 'BT-20261201',
    issuedAt: '2026-12-02 07:30',
  })
  assert.equal(r.ok, true)
})

check('原签实接成功，占 BAY-1 最后一个位置', () => {
  const r = service.plant({ voucherId, tagId: 'tag-n17-a', bay: 'BAY-1' })
  assert.equal(r.ok, true)
  assert.equal(service.occupancy('BAY-1').free, 0)
  assert.equal(service.occupancy('BAY-1').used, 1)
})

check('同一株再用 C17 试办：一轮只允许一次', () => {
  const r = service.plant({ voucherId, tagId: 'tag-c17-a', bay: 'BAY-1' })
  assert.equal(r.ok, false)
  assert.match(r.message, /不能重复实接/)
})

check('A 只计一次、B 仍未接，待核清单清空', () => {
  const s = service.getState()
  assert.equal(s.plantings.filter((p) => p.seedlingId === 'A').length, 1)
  assert.equal(service.isPlanted('B'), false)
  assert.equal(service.checklist().length, 0)
})

check('N17 检索分别返回原签与重用签及发放时间', () => {
  const traces = service.trace('N17')
  assert.ok(traces.some((t) => t.tag.id === 'tag-n17-a' && t.tag.issuedAt === '2026-12-02 07:30'))
  assert.ok(traces.some((t) => t.tag.id === 'tag-n17-b' && t.tag.issuedAt === '2026-12-02 10:05'))
})

check('重置后回到剧本初始状态并清掉实接', () => {
  const s = service.resetState()
  assert.equal(s.plantings.length, 0)
  assert.equal(s.network, 'online')
  assert.equal(s.vouchers.length, 0)
})

console.log(`\n服务层 ${passed} 项检查通过`)
