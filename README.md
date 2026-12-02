# 苗木标记本

育苗技术员在田间离线标记苗木生长、虫害观测和土壤样本，回到网络后核对本机留存记录。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 样地登记 | `plot` | 样地 | 样地编号、地理位置、面积亩数 |
| 苗木标记 | `seedling` | 苗木 | 苗木编号、树种名称、种植日期 |
| 生长记录 | `growth` | 生长记录 | 记录日期、株高变化、胸径变化 |
| 虫害观测 | `pest` | 虫害观测 | 观测日期、虫害种类、危害等级 |
| 土壤样本 | `soil` | 土壤样本 | 采样日期、采样深度、酸碱度pH |
| 现场拍照 | `photo` | 现场拍照 | 拍摄日期、拍摄对象、照片描述 |
| 浇水日志 | `water` | 浇水日志 | 浇水日期、浇水量升、浇水方式 |
| 施肥记录 | `fertilizer` | 施肥记录 | 施肥日期、肥料种类、施用量克 |
| 移栽记录 | `transplant` | 移栽记录 | 移栽日期、移出样地、移入样地 |
| 死亡报告 | `death` | 死亡报告 | 死亡日期、死亡原因、处置方式 |
| 树种目录 | `species` | 树种 | 树种名称、科属分类、适宜土壤 |
| 供苗记录 | `supplier` | 供苗记录 | 供应商名称、供苗批次、供苗数量 |
| 苗圃分区 | `zone` | 苗圃分区 | 分区编号、分区面积、灌溉方式 |
| 气候记录 | `climate` | 气候记录 | 记录日期、最高温度、最低温度 |
| 修剪记录 | `pruning` | 修剪记录 | 修剪日期、修剪类型、修剪强度 |
| 支撑桩 | `stake` | 支撑桩 | 桩体编号、安装日期、桩体材质 |
| 覆根记录 | `mulch` | 覆根记录 | 覆根日期、覆盖材料、覆盖厚度 |
| 根系检查 | `root` | 根系检查 | 检查日期、根系深度、须根密度 |
| 冠幅测量 | `canopy` | 冠幅测量 | 测量日期、东西冠幅、南北冠幅 |
| 采种记录 | `seed` | 采种记录 | 采集日期、母树编号、种子数量 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `nursery-marker:entries` 这一项，或调用 `resetModule(模块)`。

## 纸签核验（换标实株定位）

解决「换标后实株定位」问题：原苗床给 A 株把原签 N17 换发成 C17 后，明文编号 N17 又被重发给
B 株，同一个 N17 对应两张实株纸签；断网卸苗点的离线清单还停在换标之前。

- 领域纯逻辑：`frontend/src/domain/label/`
  - `types.ts` 纸签、签发联、扫码凭证、接栽记录、卸苗栏、离线缓存等对象。
  - `engine.ts` 现场扫码定位、签发联三项核实、试办实接、栏位占用、按编号溯源等规则（纯函数，便于测试）。
  - `seed.ts` 换标剧本种子数据（A 的 N17 原签、A 的 C17 换发签、B 的 N17 重用签、仅存明文的破签、断网缓存）。
- 持久化与服务：`frontend/src/data/label-store.ts`、`frontend/src/api/label-service.ts`，
  独立存放在浏览器 `nursery-marker:label-state`，页面为 `frontend/src/views/LabelView.vue`（路由 `/label`）。

核心规则：

- 现场扫码生成一张**接栽扫码凭证**，把当天纸签与实际接栽的那株对应起来；待核凭证不占栏、不算实接。
- 只给明文且该编号因换发/重用对应过多个实株时**无法唯一定位**，保留待核原因；可唯一定位的签不进待核。
- 只有**查实签发联（发放号+批次+日期）与实株相符**，才可凭扫码凭证占移入栏一株；
  不能把 A 的 N17 凭证记到 B（串株拒办），不能拿待核记录当实接。
- 同一株换发的各张签在**同一移栽轮次只允许办成一次接栽**，记录留用的是哪一张签。
- 按 N17 检索可分别看到原签与重用签的实株来源及发放时间；苗木标记列表页可按纸签编号筛选，
  并注明缓存的上次核对时间；从标签详情返回移栽记录时凭本次扫码凭证试办实接、核对卸苗栏实际占用数。

领域检查（纯逻辑 + 服务层持久化，无需浏览器）：

```bash
cd frontend
npm run test:label          # 16 项换标核验领域规则
npm run test:label-service  # 10 项服务层端到端（含 localStorage）
```

想重置换标剧本：在「纸签核验」页点「重置换标剧本」，或清掉 `nursery-marker:label-state`。
