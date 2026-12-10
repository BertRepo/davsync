# 中文本地日程看板：运行与验收

本看板是真实可操作的本地消费者：网页通过 Node 宿主调用现有 `host/sync.mjs`；REPORT、token、删除屏障及 ETag 验证仍由 MoonBit JS 核心完成。独立外部日历页面通过 CalDAV HTTP 修改 Radicale，与看板快照读写隔离。

## 一键运行

在本项目目录使用现有 Node 22，不修改全局 PATH：

```powershell
node tools/board.mjs start
```

保持终端运行。看板：<http://127.0.0.1:4186>；独立外部客户端：<http://127.0.0.1:4188>。首次打开看板点“立即同步”。停止（在另一终端执行）：

```powershell
node tools/board.mjs stop
```

也可在启动终端按 Ctrl+C。runner 先检查 4186、4188、18546 三端口均空闲，再启动自己拥有的 Radicale 子进程和两个网页服务；停止时等待正在执行的请求结束，并关闭所拥有的子进程。不会结束其他项目的服务。再次启动复用合成日历和缓存，不自动还原用户主动删除的示例。初次种子写入如被中断，集合已存在时不会自动补齐缺失种子，可在外部页面手动新增示例。不要直接强杀宿主；如遇强杀后 writer.lock，请遵循已有 CLI 的 PID 核验解锁合同。

当前工作区已经准备好 Python `.venv`（Radicale 3.5.10）和 RC1 JS bridge。从干净检出准备时先运行：

```powershell
node tools/bootstrap.mjs
& '..\.moonbit-toolchains\windows-rc1\bin\moon.exe' build cmd/bridge --target js --release
.\.venv\Scripts\python.exe -m pip install -r tests/requirements.txt
node tools/board.mjs start
```

若 `.venv` 尚不存在，先用本机 Python 创建该项目的 venv。Linux 使用 `.venv/bin/python` 和隔离 RC1 工具链；本次新增网页场景在 Windows Node 22.23.5 与 Radicale 3.5.10 实测。

## 动手体验

1. 启动时仅在测试集合不存在时，生成“今天 14:00”“未来第 4 天 14:00”与今日 DATE 全天事件。时间按启动电脑的本地时区生成，再以 UTC 存储。日期不写死，用户可继续在外部页面新增今天或未来日期。
2. 看板选“今天”或“未来 7 天”（包含今天，共 7 个本地日历日期）。UTC 按页面标示的浏览器时区显示，全天按日期显示。跨日条目在其覆盖的每一天显示。
3. 在外部页面新增日程，或点已有简单合成条目的“修改时间 / 内容”。保存后回看板“立即同步”，观察变化。最新一次成功同步显示新增、更新、删除资源数量（本次宿主运行内的最后一次摘要，不是完整历史）。
4. 在外部页删除一个合成日程，再同步看板。删除通过真实 HTTP DELETE，cache 中的移除由 MoonBit 核心确认；没有本地伪造删条目。
5. 上游故障：外部页展开“隔离测试服务控制”，暂停 Radicale，再在看板同步。看板显示错误、本机缓存与原最后成功时间；恢复服务后再同步，错误清除。此时 Radicale 已停止，因此任何外部客户端也不能写入上游。
6. 浏览器离线：首次在线访问后，主看板的 service worker 保存页面壳，localStorage 保存最后一次成功读取的投影（schema v1）。浏览器断网或 Node 宿主暂不可达时，主看板可继续浏览缓存和切换范围。第一次从未访问的离线设备没有缓存；首次安装 service worker 失败也不能保证离线重载。可让看板浏览器单独离线，同时用另一个客户端向仍在线的 Radicale 删除日程；看板恢复连接后手动同步反映该删除。
7. 停止并重启全部服务，尚未手动同步前仍可读取本机快照和最后成功时间；下一次同步继续使用原 checkpoint。

## 原始 ICS 与显示范围

- 原始 ICS 仍以 base64 完整存储在同一原子快照。看板显示层不会改写 ICS。
- 支持标准 UTC `YYYYMMDDTHHMMSSZ`、`VALUE=DATE`、CRLF/LF、空格或 TAB 折行，以及 `\\n`、`\\N`、`\\,`、`\\;`、`\\\\` 文本转义。
- DATE 结束日期不包含当天；无 DTEND 的 DATE 按一天显示。无 DTEND 的 UTC 事件按瞬时条目显示。
- TZID、浮动时间、RRULE/RDATE/EXDATE/RECURRENCE-ID、DURATION、无效/重复起止时间、已取消条目不排入时间线；在“未展开的日历条目”区明确解释。不会把重复事件误当成只发生一次，也不猜测时区。
- 辅助外部页面只编辑它生成的单 VEVENT 简单合成资源：UID 必须等于资源 ID + `@davsync.local`，PRODID 必须匹配本工具，且不能带额外属性。第三方 UID、复杂日程和含额外属性的条目保持只读，避免丢失原客户端数据；这些条目仍可由标准第三方 CalDAV 客户端管理并由看板同步。辅助页可显式删除它拥有的合成资源（含未展开规则），删除始终使用 If-Match。

## 安全与数据位置

固定网络 allowlist 只有 `http://127.0.0.1:18546/demo/board/`，没有用户可输入的服务器 URL；资源 ID 限制为字母数字和短横线，远程 href 仍经过 MoonBit 同源集合核验。不跟随重定向。两个网页仅绑定 127.0.0.1，校验 Host/Origin，写入要求 JSON；外站 Origin 与跨站请求被拒绝。页面用 textContent 显示日程，提供 CSP。

Radicale 是仅用于合成日历的无认证本地实例。runner 将 DAVSYNC_USER/PASSWORD 固定为公开的 `demo` / `synthetic-only`（非秘密、不是用户凭据），不读取和保存真实凭据。不要把此配置用于公开服务，不触碰真实日历。

保留数据全部在 `.test-data/board/`（gitignore）：`radicale/` 是合成服务数据，`cache/snapshot.json` 是原始缓存，`radicale.conf` 是固定本机配置，`runtime.json` 是当前启动 PID/URL 说明，正常停止时移除。浏览器只保存合成显示数据；页面没有上传或遥测功能。

## 可复现验收

```powershell
node tests/calendar-view.mjs
node tests/faults.mjs
& '..\.moonbit-toolchains\windows-rc1\bin\moon.exe' test . --target js
# 要求上述三个服务已启动；使用唯一临时 ID，不修改演示种子
# 集成测试会真实暂停再恢复自己的 Radicale，请勿同时做外部写入
node tests/board-integration.mjs
# 验证重复启动拒绝后，原服务及 runtime 元信息保持完好
node tests/board-lifecycle.mjs
node tools/board.mjs stop
node tools/board.mjs start
# 在另一终端；这两步之间不要再同步或改动快照
node tests/board-integration.mjs --restart
```

[验收记录](../evidence/board-acceptance.json)包含日历增改删、断线恢复及重启测试。独立 CalDAV 客户端也验证了新增、改期和删除。

## 接口与实现位置

| 服务 | 接口 | 行为 |
|---|---|---|
| 4186 | GET /api/state | 读取本机快照的安全显示投影、最后成功时间、错误与本次同步摘要 |
| 4186 | POST /api/sync `{}` | 调用现有 MoonBit 同步事务，失败不更新 checkpoint |
| 4188 | GET /api/events | 独立 PROPFIND + GET 读取远端，不读取缓存 |
| 4188 | POST /api/events | create/update/delete；新增 If-None-Match，修改删除 If-Match |
| 4188 | POST /api/backend `{online:boolean}` | 启停本 runner 拥有的测试 Radicale，不影响其他服务 |
| 4188 | POST /api/shutdown `{}` | 关闭两个网页及受管 Radicale |

`host/calendar-view.mjs` 负责显示投影；`host/board-server.mjs` 负责固定目标 API；`tools/board.mjs` 管理生命周期；`web/` 是无框架中文前端。现有 `host/sync.mjs` 仅新增与 snapshot 同事务提交的 lastSuccess 字段，协议状态机不迁移到 JavaScript。
