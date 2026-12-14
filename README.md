# DavSync

可恢复的 CalDAV 单日历同步核心，使用 MoonBit 实现 RFC 6578 状态机、namespace-safe XML 解释、分页、失效 token 恢复、删除屏障、资源身份规范化和 ETag 核验。MoonBit 应用可直接调用异步客户端。命令行工具通过 Node.js 访问网络并原子保存快照。当前可运行目标是 **JS + Node 22**。

[English](README.en.md) · [中文入门](docs/GETTING_STARTED.zh-CN.md) · [API 与恢复合同](docs/ARCHITECTURE.md) · [实际验证](VERIFICATION.md)

## 在 MoonBit 中同步日历

在 JS 目标的异步函数中调用 `davsync/core/client`。以下代码使用同一个客户端刷新两次，默认缓存保存在内存中。

```mbt
let client = @client.Client::new(collection, transport=@client.fetch_transport(
  authorization=@client.basic_auth(user, password),
))
let first = client.sync()
println(first.snapshot.resources.length())
let refresh = client.sync()
println(refresh.downloaded)
```

[独立示例](examples/live/main.mbt)通过本地 `moon.work` 引用源码。克隆仓库后，按[接入指南](docs/CLIENT.md)配置测试日历和认证。需要按日期筛选 UTC 或全天事件时，可用[只读日程包](docs/ICAL.md)解析快照中的原始正文。

## 本地可操作日程看板

运行 `node tools/board.mjs start`，打开 <http://127.0.0.1:4186> 查看今天与未来 7 天、离线缓存、手动同步、错误和最后成功时间；<http://127.0.0.1:4188> 是独立外部日历操作页，真实通过 HTTP 向隔离 Radicale 增改删。停止：`node tools/board.mjs stop`。合成数据保留供继续体验，不接触真实日历。

准备环境、ICS 显示范围、两种离线情形及验收命令见 [中文运行与验收说明](docs/LOCAL_BOARD.zh-CN.md)。本地示例仍由 MoonBit 执行同步决策，网页不重写同步状态机。

## 为什么使用

给 MoonBit 日历备份、桌面缓存和只读 Agent 一个共享的同步决策库。ICS 是原始字节，不展开 RRULE、VTIMEZONE，也不改 SEQUENCE。不是完整日历应用；不实现 OAuth、账号发现、邀请/调度或离线双向合并。

已对 **Radicale 3.5.10** 和 **Xandikos 0.4.11** 两个独立服务器实测初次/增量同步、外部修改与删除、重启、token 失效 fallback、条件 PUT/DELETE 的 412。分页及故障来自单独的 scripted peer，不能当成服务器兼容证据。原子存储已验证进程异常退出窗口；Windows 断电持久性未证明。

## 快速运行

需要 MoonBit `1.0.0-rc1+3c0520448`（moon `0.1.20261126`）、Node 22。不要用旧版 `moon fmt` 迁移本项目。已有项目使用文本格式 manifest。

```sh
node tools/bootstrap.mjs
moon check . cmd/bridge --target js
moon test . client ical --target js
moon build cmd/bridge --target js --release
moon run examples/consumer --target js
node tests/faults.mjs
node tests/downloads.mjs
```

依赖下载脚本固定 WebDAV 0.4.2 ZIP 的 SHA256，提取到项目内 `.mooncakes`；workspace 只解析这个本地副本，不改变全局依赖。构建使用明确的包路径，避免编译第三方附带的无关 CLI。

对你专门创建的测试日历执行：

```sh
# 设置 DAVSYNC_USER / DAVSYNC_PASSWORD 环境变量（如服务器需要 Basic 认证）
node host/cli.mjs sync http://127.0.0.1:18532/demo/calendar/ .test-data/my-cache
node host/cli.mjs inspect .test-data/my-cache
node host/cli.mjs export .test-data/my-cache /demo/calendar/a.ics exported.ics
```

CLI `sync` 默认只读远程。显式条件写回：

```sh
node host/cli.mjs put http://127.0.0.1:18532/demo/calendar/a.ics '"current-etag"' edited.ics
node host/cli.mjs delete http://127.0.0.1:18532/demo/calendar/a.ics '"current-etag"'
```

412 返回 JSON `conflict:true`，不会覆盖或合并。条件写 API 成功后请重新 sync。真实服务应使用 HTTPS；凭据只来自进程环境，不写入快照。

## 两服务器复现

Python 3.12，所有包安装到项目 venv：

```sh
python -m venv .venv
# Windows: .venv\Scripts\python.exe -m pip install -r tests/requirements.txt
.venv/bin/python -m pip install -r tests/requirements.txt
node tools/interop.mjs --scale
```

runner 创建自己的测试存储、启动 127.0.0.1:18542/18543 两个临时服务，在 finally 中关闭；不使用个人日历。Windows Radicale 3.7.5 因 symlink 权限探测失败，测试固定 3.5.10。

## MoonBit 消费者

[独立消费者模块](examples/consumer/main.mbt) 通过公开 API 使用 `begin_at → report_request → accept_report → plan → finish`。应用执行 HTTP 后将响应交回状态机；只有 `phase == "fetch"` 且所有 GET 的 ETag 匹配时，finish 才生成可提交 Snapshot。这个示例使用固定响应。CI 还会运行上面的网络示例，在两台服务器上核对首次同步和空增量的下载次数。

## 关键边界

- 单 collection；原始 ICS 以 base64 存于同一个 snapshot JSON，和 token 一次 rename 提交。
- token 仅当不透明字符串使用。403/412 必须同时含 DAV namespace 的 valid-sync-token 才重扫；其他错误保留旧状态。
- 507 分页和 full scan 未完成时禁止删除或提交。崩溃后从旧 checkpoint 重放整个未提交事务。
- same-origin absolute URI 与 absolute path 统一身份；解码 unreserved percent escapes；拒绝 encoded separator、嵌套 escape、dot-segment 和跨 collection href。
- Node 宿主默认并发下载 4 项，每轮最多 64 次列表请求、10,000 次下载。完整重扫时，规范化地址和强 ETag 均相同的资源直接复用。超预算时保留上次快照。
- XML 单次响应上限 2 MiB，ICS 单项上限 1 MiB，快照正文累计上限约 64 MiB。更多限制见[架构说明](docs/ARCHITECTURE.md#limits)。
- 同一目录 `writer.lock` 排他。异常退出遗留锁需先确认 PID 已退出，再执行 `unlock STORE PID`；不自动按时间删除锁。孤立 `.tmp` 不参与恢复。
- 当前支持 JS + Node.js。已验证的 CalDAV 服务是 Radicale 和 Xandikos。

代码采用 MIT。第三方依赖见[来源许可](SOURCES_AND_LICENSES.md)。
