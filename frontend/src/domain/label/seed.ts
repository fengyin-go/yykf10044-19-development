import type { NurseryState } from './types'

/**
 * 初始状态覆盖换标剧本：
 * - A 株先发 N17（tag-n17-a），原苗床留签发联；
 * - 原苗床随后给 A 换发 C17（tag-c17-a），N17 被标记为已换发；
 * - 明文编号 N17 被重发给 B 株（tag-n17-b），同一 N17 对应两张实株纸签；
 * - 另有一张只剩明文 N17 的破签，查不到发放记录；
 * - 接栽手机断网，离线清单缓存的还是「N17 挂在 A 株」那一刻的数据。
 */
export function buildSeedState(): NurseryState {
  return {
    network: 'online',
    round: 'R2026-12',
    seedlings: [
      { id: 'A', species: '杉木', pending: false },
      { id: 'B', species: '杉木', pending: false },
    ],
    tags: [
      {
        id: 'tag-n17-a',
        tagNo: 'N17',
        seedlingId: 'A',
        batch: 'BT-20261201',
        issuedAt: '2026-12-02 07:30',
        status: '已换发',
        note: 'A 株原签，已由 C17 换发，明文编号 N17 随后重发给 B',
      },
      {
        id: 'tag-c17-a',
        tagNo: 'C17',
        seedlingId: 'A',
        batch: 'BT-20261201',
        issuedAt: '2026-12-02 09:10',
        status: '在用',
        replacedFrom: 'tag-n17-a',
        note: 'A 株换发的新签',
      },
      {
        id: 'tag-n17-b',
        tagNo: 'N17',
        seedlingId: 'B',
        batch: 'BT-20261202',
        issuedAt: '2026-12-02 10:05',
        status: '在用',
        note: '明文编号 N17 重发给 B 株',
      },
      {
        id: 'tag-broken-n17',
        tagNo: 'N17',
        seedlingId: '',
        batch: '',
        issuedAt: '',
        status: '作废',
        note: '破损签：只剩明文 N17，无发放号、批次、日期',
      },
    ],
    stubs: [
      {
        id: 'stub-n17-a',
        issueNo: 'tag-n17-a',
        tagNo: 'N17',
        seedlingId: 'A',
        batch: 'BT-20261201',
        issuedAt: '2026-12-02 07:30',
        retained: true,
      },
    ],
    vouchers: [],
    plantings: [],
    bays: [
      { code: 'BAY-1', capacity: 1 },
      { code: 'BAY-2', capacity: 3 },
    ],
    cache: {
      syncedAt: '2026-12-02 08:00',
      // 断网缓存停在换标之前：只知道 N17 挂在 A 株，没有 C17，也没有 B 的重用签。
      tagIds: ['tag-n17-a'],
    },
    seq: 1,
  }
}
