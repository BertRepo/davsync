# 用 MoonBit 同步一个 CalDAV 日历

`davsync/core/client` 面向 MoonBit JS，在 Node 22 下可以直接使用 `fetch`。给它一个以 `/` 结尾的完整日历地址，连续调用两次 `sync()`，第二次会带上上次保存的同步令牌。默认缓存仅在内存中保留。

## 运行独立示例

在仓库根目录执行以下命令。先用已有的 CalDAV 客户端在测试服务器创建一个日历并放入至少一条日程。把下面的地址、用户名换成自己的测试值，密码通过进程环境变量 `DAVSYNC_PASSWORD` 提供。匿名服务请移除 `DAVSYNC_USER`。公网服务请用 HTTPS。

```sh
node tools/bootstrap.mjs
export DAVSYNC_COLLECTION='http://127.0.0.1:18532/demo/calendar/'
export DAVSYNC_USER='demo'
moon -C examples/live run . --target js --target-dir "$PWD/_build/clienttest/live"
```

PowerShell 下对应的运行方式如下。

```powershell
node tools/bootstrap.mjs
$env:DAVSYNC_COLLECTION = 'http://127.0.0.1:18532/demo/calendar/'
$env:DAVSYNC_USER = 'demo'
moon -C examples/live run . --target js --target-dir "$PWD\_build\clienttest\live"
```

[示例模块](../examples/live/main.mbt)通过[本地工作区](../examples/live/moon.work)引用本仓库和 WebDAV 依赖。它只读取远端，不创建或修改日历。在支持增量同步的服务上，如果两轮之间没有改动，第二轮通常只发一条 REPORT 请求。示例不会输出认证信息、令牌或日程内容。

## 在应用中调用

在 `moon.pkg` 中导入 `"davsync/core/client" @client`。在异步函数里创建客户端，保留实例供后续刷新使用。

```mbt
let transport = @client.fetch_transport(
  authorization=@client.basic_auth(user, password),
  timeout_ms=15000,
)
let client = @client.Client::new(collection, transport~, concurrency=4)
let result = client.sync(progress=event => {
  match event {
    @client.Listed(page) => println("page \{page}")
    @client.Downloaded(done, total) => println("\{done}/\{total}")
    @client.Saving => println("saving")
  }
})
println(result.snapshot.resources.length())
```

`result.snapshot` 包含令牌与资源，`body` 是原始 GET 响应字节的 Base64。`full` 表示是否全量扫描，`pages` 包括令牌重置或协议回退所用的列表请求，`requests` 统计本轮列表与下载请求。`downloaded_bytes` 只计算成功下载的原始正文字节。`downloaded`、`reused` 和 `removed` 对应本轮下载、计划复用和移除的项数。增量响应未提到的旧资源仍会保留，不计入 `reused`。

调用 `client.cancel()` 可在下一次请求或保存之前停止本轮同步。取消采用协作方式，已经发出的请求可能继续到返回或超时。`Saving` 在调用存储之前触发，此时仍可取消。进入 `save` 后交由存储完成事务。下次 `sync` 会重新开始，同一客户端并行调用会收到 `Busy`。

## 替换 HTTP 和缓存

- `Transport` 的 `send` 接收 [Request](../client/pkg.generated.mbti)，返回状态码、ETag 和原始字节。REPORT 使用 `Depth: 0`，PROPFIND 使用 `Depth: 1`，GET 使用 `If-Match`。自定义传输应限制读取大小，避免跨源重定向转发凭据，并把非成功 HTTP 响应原样交回。默认实现拒绝重定向，每次请求超时 15 秒，列表上限 2 MiB，单项上限 1 MiB。并发下载默认 4，允许 1 至 32。
- `Store` 按日历地址提供异步 `load` 和 `save`。首次加载返回 `None`。自定义持久化应原子替换令牌和资源，失败时保留旧值，并在多个客户端或进程共享存储时自行串行化刷新。不同账号应使用不同存储。内存实现会复制快照的资源数组，调用者修改返回数组不会改变缓存。
- `ClientError` 可直接匹配。`Http(verb, url, status)` 保留 HTTP 状态，`Conflict(href)` 表示 GET 返回 412 或 ETag 已变化。`Network`、`Timeout`、`Limit`、`Protocol`、`InvalidResponse`、`Storage`、`InvalidConfig`、`Busy` 和 `Cancelled` 分别表示传输、时限、容量、根状态机、响应解析、存储、配置、重复调用和主动取消。客户端不自动重试。

执行 `moon test client --target js --target-dir _build/clienttest` 可离线验证下载并发、缓存隔离、回退、冲突、取消和失败路径。
