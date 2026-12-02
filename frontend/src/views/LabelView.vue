<template>
  <section class="page label-page">
    <header class="page-head">
      <div>
        <h2>纸签核验 · 换标实株定位</h2>
        <p class="page-desc">
          现场扫码生成接栽扫码凭证，把当天纸签与实际接栽的那株对应起来；明文编号被换发/重用时先待核，
          查实签发联才可占移入栏一株。同一株换发的各张签在同一移栽轮次只允许办成一次接栽。
        </p>
      </div>
      <div class="page-actions">
        <button
          class="btn"
          data-testid="toggle-network"
          type="button"
          :class="{ primary: state.network === 'offline' }"
          @click="toggleNetwork"
        >
          {{ state.network === 'online' ? '切到断网（离线清单）' : '恢复联网（同步清单）' }}
        </button>
        <button class="btn ghost" data-testid="reset-label" type="button" @click="resetAll">
          重置换标剧本
        </button>
      </div>
    </header>

    <p class="net-banner" :data-testid="`net-${state.network}`">
      当前网络：<strong>{{ state.network === 'online' ? '联网' : '断网' }}</strong>
      ｜移栽轮次：{{ state.round }}
      ｜离线清单缓存（上次核对）时间：<strong data-testid="cache-synced-at">{{ state.cache.syncedAt }}</strong>
      <span v-if="state.network === 'offline'" class="net-warn">断网只读到缓存，换标尚未同步</span>
    </p>

    <div class="stat-row">
      <article class="stat-card">
        <span class="stat-label">实株总数</span>
        <strong class="stat-value">{{ state.seedlings.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">待核实株</span>
        <strong class="stat-value" data-testid="stat-pending">{{ pendingSeedlings.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">扫码凭证</span>
        <strong class="stat-value" data-testid="stat-vouchers">{{ state.vouchers.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已实接</span>
        <strong class="stat-value" data-testid="stat-planted">{{ state.plantings.length }}</strong>
      </article>
      <article class="stat-card" v-for="bay in state.bays" :key="bay.code">
        <span class="stat-label">{{ bay.code }} 占用</span>
        <strong class="stat-value" :data-testid="`occ-${bay.code}`">{{ occupancyOf(bay.code).used }}/{{ bay.capacity }}</strong>
      </article>
    </div>

    <!-- 苗木标记待核清单：可按纸签编号筛选 -->
    <section class="panel">
      <h3>苗木标记待核清单（按纸签编号筛选）</h3>
      <form class="filter-bar" @submit.prevent>
        <label class="filter-item">
          <span>纸签编号</span>
          <input v-model="tagFilter" data-testid="seedling-tag-filter" placeholder="如 N17 / C17" />
        </label>
        <span class="hint">仅明文且无法唯一定位的纸签才保留待核原因；可唯一定位的不进待核。</span>
      </form>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>实株</th><th>树种</th><th>关联纸签（明文编号）</th>
              <th>待核</th><th>待核原因</th><th>上次核对时间</th><th>本株实接</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in filteredSeedlings" :key="s.id" :data-testid="`seedling-row-${s.id}`">
              <td>{{ s.id }}</td>
              <td>{{ s.species }}</td>
              <td>
                <span v-for="t in tagsOf(s.id)" :key="t.id" class="tag-chip" :data-status="t.status">
                  {{ t.tagNo }}<em>（{{ t.status }}）</em>
                </span>
              </td>
              <td :data-testid="`seedling-pending-${s.id}`">{{ s.pending ? '待核' : '正常' }}</td>
              <td class="reason-cell">{{ s.pendingReason ?? '—' }}</td>
              <td :data-testid="`seedling-checked-${s.id}`">{{ s.lastCheckedAt ?? state.cache.syncedAt }}</td>
              <td>{{ plantingText(s.id) }}</td>
            </tr>
            <tr v-if="!filteredSeedlings.length">
              <td colspan="7" class="empty-state">没有匹配该纸签编号的实株</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 现场扫码 -->
    <section class="panel">
      <h3>现场扫码 · 生成接栽扫码凭证</h3>
      <form class="grid-form" @submit.prevent="doScan">
        <label class="create-field">
          <span>纸签明文编号 *</span>
          <input v-model="scanForm.tagNo" data-testid="scan-tag-no" placeholder="如 N17" required />
        </label>
        <label class="create-field">
          <span>发放号（完整签填写；破签留空）</span>
          <select v-model="scanForm.tagId" data-testid="scan-tag-id">
            <option value="">只扫到明文（无发放号）</option>
            <option v-for="t in scannableTags" :key="t.id" :value="t.id">
              {{ t.id }}｜{{ t.tagNo }}｜{{ t.seedlingId || '无实株' }}
            </option>
          </select>
        </label>
        <label class="create-field">
          <span>目标卸苗栏 *</span>
          <select v-model="scanForm.bay" data-testid="scan-bay">
            <option v-for="bay in state.bays" :key="bay.code" :value="bay.code">{{ bay.code }}</option>
          </select>
        </label>
        <button class="btn primary" data-testid="scan-submit" type="submit">现场扫码</button>
      </form>

      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>凭证</th><th>扫到编号</th><th>网络</th><th>定位实株</th>
              <th>状态</th><th>待核原因</th><th>签发联</th><th>时间</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in state.vouchers" :key="v.id" :data-testid="`voucher-row-${v.id}`" :data-status="v.status">
              <td>{{ v.id }}</td>
              <td>{{ v.scannedTagNo }}{{ v.scannedTagId ? `（${v.scannedTagId}）` : '' }}</td>
              <td>{{ v.mode === 'online' ? '联网' : '断网' }}</td>
              <td>{{ v.seedlingId ?? '—' }}</td>
              <td :data-testid="`voucher-status-${v.id}`">{{ v.status }}</td>
              <td class="reason-cell">{{ v.pendingReason ?? '—' }}</td>
              <td>{{ v.stubVerified ? '已核' : '未核' }}</td>
              <td>{{ v.createdAt }}</td>
              <td class="row-actions">
                <button class="link" data-testid="fill-verify" type="button" @click="fillVerify(v.id)">核实签发联</button>
                <button class="link" data-testid="fill-plant" type="button" @click="fillPlant(v.id)">试办实接</button>
              </td>
            </tr>
            <tr v-if="!state.vouchers.length">
              <td colspan="9" class="empty-state">还没有扫码凭证</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 签发联核实 -->
    <section class="panel">
      <h3>核实签发联（发放号 + 批次 + 日期 三项对应）</h3>
      <form class="grid-form" @submit.prevent="doVerify">
        <label class="create-field">
          <span>扫码凭证 *</span>
          <input v-model="verifyForm.voucherId" data-testid="verify-voucher" placeholder="如 voucher-1" required />
        </label>
        <label class="create-field">
          <span>发放号 *</span>
          <input v-model="verifyForm.issueNo" data-testid="verify-issue-no" placeholder="如 tag-n17-a" required />
        </label>
        <label class="create-field">
          <span>批次 *</span>
          <input v-model="verifyForm.batch" data-testid="verify-batch" placeholder="如 BT-20261201" required />
        </label>
        <label class="create-field">
          <span>发放日期 *</span>
          <input v-model="verifyForm.issuedAt" data-testid="verify-date" placeholder="如 2026-12-02 07:30" required />
        </label>
        <button class="btn primary" data-testid="verify-submit" type="submit">核实签发联</button>
      </form>
    </section>

    <!-- 试办实接 + 栏位 -->
    <section class="panel">
      <h3>移栽记录 · 凭本次扫码凭证试办实接（核对卸苗栏实际占用数）</h3>
      <div class="bay-row">
        <article v-for="bay in state.bays" :key="bay.code" class="bay-card" :data-testid="`bay-card-${bay.code}`">
          <strong>{{ bay.code }}</strong>
          <span>容量 {{ bay.capacity }} ｜ 已占 {{ occupancyOf(bay.code).used }} ｜ 可占 <b :data-testid="`bay-free-${bay.code}`">{{ occupancyOf(bay.code).free }}</b> 株</span>
        </article>
      </div>
      <form class="grid-form" @submit.prevent="doPlant">
        <label class="create-field">
          <span>扫码凭证 *</span>
          <input v-model="plantForm.voucherId" data-testid="plant-voucher" placeholder="如 voucher-1" required />
        </label>
        <label class="create-field">
          <span>本次使用的纸签（留用签）*</span>
          <select v-model="plantForm.tagId" data-testid="plant-tag">
            <option v-for="t in usableTags" :key="t.id" :value="t.id">
              {{ t.id }}｜{{ t.tagNo }}｜实株 {{ t.seedlingId || '—' }}｜{{ t.status }}
            </option>
          </select>
        </label>
        <label class="create-field">
          <span>移入卸苗栏 *</span>
          <select v-model="plantForm.bay" data-testid="plant-bay">
            <option v-for="bay in state.bays" :key="bay.code" :value="bay.code">{{ bay.code }}</option>
          </select>
        </label>
        <button class="btn primary" data-testid="plant-submit" type="submit">试办实接</button>
      </form>
    </section>

    <!-- 按编号检索 -->
    <section class="panel">
      <h3>按纸签编号检索（N17 分别看原签 / 重用签的实株来源与发放时间）</h3>
      <form class="filter-bar" @submit.prevent="doTrace">
        <label class="filter-item">
          <span>纸签编号</span>
          <input v-model="traceNo" data-testid="trace-input" placeholder="如 N17 / C17" />
        </label>
        <button class="btn primary" data-testid="trace-submit" type="submit">检索</button>
      </form>
      <div v-if="traces.length" class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>标签实例（发放号）</th><th>明文编号</th><th>实株来源</th><th>批次</th>
              <th>发放时间</th><th>状态</th><th>实接留用</th><th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="tr in traces" :key="tr.tag.id" :data-testid="`trace-row-${tr.tag.id}`">
              <td>{{ tr.tag.id }}</td>
              <td>{{ tr.tag.tagNo }}</td>
              <td class="reason-cell">{{ tr.sourceText }}</td>
              <td>{{ tr.tag.batch || '—' }}</td>
              <td :data-testid="`trace-issued-${tr.tag.id}`">{{ tr.tag.issuedAt || '—' }}</td>
              <td>{{ tr.tag.status }}</td>
              <td>{{ tr.planting ? `${tr.planting.tagNo} 入 ${tr.planting.bay}` : '—' }}</td>
              <td><button class="link" data-testid="open-detail" type="button" @click="openDetail(tr.tag.id)">标签详情</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 接栽记录 -->
    <section class="panel">
      <h3>移栽（接栽）记录 · 实际接收苗木与留用纸签</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>接栽记录</th><th>轮次</th><th>实株</th><th>留用纸签</th>
              <th>明文编号</th><th>依据凭证</th><th>卸苗栏</th><th>时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in state.plantings" :key="p.id" :data-testid="`planting-row-${p.id}`">
              <td>{{ p.id }}</td><td>{{ p.round }}</td><td>{{ p.seedlingId }}</td>
              <td :data-testid="`planting-tag-${p.id}`">{{ p.tagId }}</td>
              <td>{{ p.tagNo }}</td><td>{{ p.voucherId }}</td><td>{{ p.bay }}</td><td>{{ p.plantedAt }}</td>
            </tr>
            <tr v-if="!state.plantings.length">
              <td colspan="8" class="empty-state">尚无实接记录（待核不占栏、不算实接）</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 标签详情：返回移栽记录试办实接 -->
    <div v-if="detailTag" class="modal-backdrop" data-testid="tag-detail-modal">
      <div class="modal">
        <h3>标签详情 · {{ detailTag.tagNo }}（{{ detailTag.id }}）</h3>
        <dl class="detail-list">
          <dt>明文编号</dt><dd>{{ detailTag.tagNo }}</dd>
          <dt>发放号</dt><dd>{{ detailTag.id }}</dd>
          <dt>对应实株</dt><dd>{{ detailTag.seedlingId || '—' }}</dd>
          <dt>批次</dt><dd>{{ detailTag.batch || '—' }}</dd>
          <dt>发放时间</dt><dd>{{ detailTag.issuedAt || '—' }}</dd>
          <dt>当前状态</dt><dd>{{ detailTag.status }}</dd>
          <dt>换发关系</dt><dd>{{ detailTag.replacedFrom ? `由 ${detailTag.replacedFrom} 换发` : '—' }}</dd>
          <dt>备注</dt><dd>{{ detailTag.note || '—' }}</dd>
        </dl>
        <p class="hint">从标签详情返回移栽记录时，凭本次扫码凭证试办实接，并核对卸苗栏实际占用数。</p>
        <div class="page-actions">
          <button class="btn" type="button" @click="detailTag = null">关闭</button>
          <button class="btn primary" data-testid="detail-to-plant" type="button" @click="detailToPlant">带本签去试办实接</button>
        </div>
      </div>
    </div>

    <footer class="page-foot">
      <span class="feedback" :class="feedbackOk ? 'ok-text' : 'error-text'" data-testid="label-feedback">{{ feedback }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import {
  checklist,
  getState,
  isPlanted,
  occupancy,
  plant,
  resetState,
  scan,
  switchNetwork,
  trace,
  verify,
  type TagTrace,
} from '@/api/label-service'
import type { NurseryState, PaperTag, ScanVoucher } from '@/domain/label/types'

const state = ref<NurseryState>(getState())
const feedback = ref('就绪：可先切到断网，再扫描 A 株的旧纸签 N17 走一遍换标核验剧本。')
const feedbackOk = ref(true)

const tagFilter = ref('')
const traceNo = ref('N17')
const traces = ref<TagTrace[]>([])

const scanForm = ref({ tagNo: 'N17', tagId: 'tag-n17-a', bay: 'BAY-1' })
const verifyForm = ref({ voucherId: '', issueNo: 'tag-n17-a', batch: 'BT-20261201', issuedAt: '2026-12-02 07:30' })
const plantForm = ref({ voucherId: '', tagId: 'tag-n17-a', bay: 'BAY-1' })

const detailTag = ref<PaperTag | null>(null)

const pendingSeedlings = computed(() => checklist())
const scannableTags = computed(() => state.value.tags)
const usableTags = computed(() => state.value.tags.filter((t) => t.status !== '作废'))

const filteredSeedlings = computed(() => {
  const keyword = tagFilter.value.trim()
  if (!keyword) return state.value.seedlings
  return state.value.seedlings.filter((s) =>
    tagsOf(s.id).some((t) => t.tagNo.includes(keyword)) || s.id.includes(keyword),
  )
})

function tagsOf(seedlingId: string): PaperTag[] {
  return state.value.tags.filter((t) => t.seedlingId === seedlingId)
}

function occupancyOf(bay: string): { used: number; capacity: number; free: number } {
  return occupancy(bay)
}

function plantingText(seedlingId: string): string {
  const record = state.value.plantings.find((p) => p.seedlingId === seedlingId)
  if (record) return `已接，留用 ${record.tagNo}（${record.tagId}）`
  return isPlanted(seedlingId) ? '已接' : '未接'
}

function reload(): void {
  state.value = getState()
}

function report(ok: boolean, message: string): void {
  feedbackOk.value = ok
  feedback.value = message
}

function toggleNetwork(): void {
  const target = state.value.network === 'online' ? 'offline' : 'online'
  const result = switchNetwork(target)
  reload()
  report(result.ok, result.message)
}

function resetAll(): void {
  resetState()
  traces.value = []
  tagFilter.value = ''
  reload()
  report(true, '已重置为换标剧本初始状态。')
}

function doScan(): void {
  const result = scan({
    tagNo: scanForm.value.tagNo,
    tagId: scanForm.value.tagId || undefined,
    bay: scanForm.value.bay,
  })
  reload()
  report(result.ok, result.message)
}

function doVerify(): void {
  const result = verify(verifyForm.value.voucherId.trim(), {
    issueNo: verifyForm.value.issueNo.trim(),
    batch: verifyForm.value.batch.trim(),
    issuedAt: verifyForm.value.issuedAt.trim(),
  })
  reload()
  report(result.ok, result.message)
}

function doPlant(): void {
  const result = plant({
    voucherId: plantForm.value.voucherId.trim(),
    tagId: plantForm.value.tagId,
    bay: plantForm.value.bay,
  })
  reload()
  report(result.ok, result.message)
}

function doTrace(): void {
  traces.value = trace(traceNo.value.trim())
  report(true, `编号 ${traceNo.value} 检索到 ${traces.value.length} 张纸签（含原签、重用签与破签）。`)
}

function fillVerify(voucherId: string): void {
  verifyForm.value.voucherId = voucherId
  const voucher: ScanVoucher | undefined = state.value.vouchers.find((v) => v.id === voucherId)
  if (voucher?.scannedTagId) verifyForm.value.issueNo = voucher.scannedTagId
  report(true, `已把凭证 ${voucherId} 带入签发联核实，请核对发放号、批次、日期。`)
}

function fillPlant(voucherId: string): void {
  plantForm.value.voucherId = voucherId
  const voucher = state.value.vouchers.find((v) => v.id === voucherId)
  if (voucher?.scannedTagId) plantForm.value.tagId = voucher.scannedTagId
  if (voucher?.note) {
    const matched = voucher.note.match(/BAY-\d+/)
    if (matched) plantForm.value.bay = matched[0]
  }
  report(true, `已带凭证 ${voucherId} 进入试办实接，请确认留用纸签与卸苗栏。`)
}

function openDetail(tagId: string): void {
  detailTag.value = state.value.tags.find((t) => t.id === tagId) ?? null
}

function detailToPlant(): void {
  if (!detailTag.value) return
  const latest = [...state.value.vouchers].reverse().find((v) => v.scannedTagNo === detailTag.value?.tagNo)
  plantForm.value.tagId = detailTag.value.id
  if (latest) plantForm.value.voucherId = latest.id
  detailTag.value = null
  report(true, '已从标签详情返回移栽记录：凭本次扫码凭证试办实接，并核对卸苗栏占用数。')
}

// 初次进入给出 N17 检索结果，便于直接对照原签与重用签。
doTrace()
</script>

<style scoped>
.label-page .panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  margin-bottom: 16px;
}
.label-page h3 {
  margin: 0 0 12px;
  font-size: 16px;
}
.net-banner {
  background: #eef4f0;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 13px;
}
.net-warn {
  color: #b45309;
  margin-left: 8px;
  font-weight: 600;
}
.grid-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px 12px;
  align-items: end;
  margin-bottom: 12px;
}
.grid-form .btn {
  height: 40px;
}
.tag-chip {
  display: inline-block;
  margin: 2px 4px 2px 0;
  padding: 2px 8px;
  border-radius: 999px;
  background: #eef2f7;
  font-size: 12px;
  white-space: nowrap;
}
.tag-chip em {
  color: var(--muted);
  font-style: normal;
}
.tag-chip[data-status='已实接'] {
  background: #dcfce7;
}
.tag-chip[data-status='已换发'] {
  background: #fef3c7;
}
.tag-chip[data-status='作废'] {
  background: #fee2e2;
}
.reason-cell {
  color: #b45309;
  font-size: 12px;
}
.bay-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.bay-card {
  flex: 1 1 200px;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.detail-list {
  display: grid;
  grid-template-columns: 110px 1fr;
  gap: 8px 12px;
  margin: 0 0 12px;
  font-size: 13px;
}
.detail-list dt {
  color: var(--muted);
}
.detail-list dd {
  margin: 0;
}
.hint {
  color: var(--muted);
  font-size: 12px;
}
.ok-text {
  color: #166534;
}
.feedback {
  font-size: 13px;
}
</style>
