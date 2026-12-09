# 中文入门：从空目录到可恢复日历缓存

## 1. 准备环境

固定 MoonBit `1.0.0-rc1+3c0520448` 和 Node 22。Windows 本次验证使用隔离工具链：

```powershell
$env:MOON_HOME='C:\path\to\moonbit'
$env:PATH="$env:MOON_HOME\bin;$env:PATH"
moon version
moonc -v
node --version
```


## 2. 构建与离线验证

```powershell
node tools/bootstrap.mjs
moon check . cmd/bridge --target js
moon test . --target js
moon build cmd/bridge --target js --release
moon run examples/consumer --target js
node tests/faults.mjs
```

消费者预期输出 `Resources: 1`、`Checkpoint: opaque-demo`。这一步用 fixture 讲解库 API；下一步使用独立服务器。

## 3. 自动启动两个真实测试服务器

项目内建立 Python 3.12 venv，不用全局 pip：

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r tests/requirements.txt
node tools/interop.mjs
```

runner 在 18542 与 18543 监听临时服务、创建独立测试日历，完成后关闭服务并删测试 collection。预期每个服务器输出 first=2、second=1、restart=1、invalidToken.full=true、rawBytes/put412/delete412=true。磁盘测试缓存保留在 `.test-data` 便于复查。

如需手动体验持续 CLI，可启动本项目 Radicale 测试配置：

```powershell
.venv\Scripts\python.exe -m radicale --config tests/radicale.conf
```

在另一终端运行 `node tests/radicale.mjs` 验证已启动的 18532 服务。脚本会自行新建并删除测试 collection，不需要个人日历。手工使用 CLI 前，先通过 CalDAV 客户端创建自己的专用测试 collection，并把完整 URL 作为 sync 的第一个参数。

## 4. 同步、检查与导出

```powershell
$env:DAVSYNC_USER='demo'
$env:DAVSYNC_PASSWORD='test-only'
node host/cli.mjs sync http://127.0.0.1:18532/demo/calendar/ .test-data/cache
node host/cli.mjs inspect .test-data/cache
node host/cli.mjs export .test-data/cache /demo/calendar/a.ics saved.ics
```

每个缓存目录绑定一个 collection URL。检查输出只展示 href、ETag、字节数与 token；导出按原始 GET 字节写文件。不同 collection 使用不同目录。不要把账号密码写在 URL、仓库或共享日志中。

## 5. 理解故障与重启

普通失败会释放锁但不提交。进程在 atomic rename 前退出，重启读旧 snapshot；rename 后退出，重启读完整新 snapshot。两个快照都包含对应的 token 与正文，不存在“新 token + 旧正文”的拆分提交。

真正异常退出可能遗留 writer.lock。查看其中 PID 并确认该进程已退出，再执行：

```powershell
node host/cli.mjs unlock .test-data/cache 12345
node host/cli.mjs sync http://127.0.0.1:18532/demo/calendar/ .test-data/cache
```

命令核对锁内 PID，并用 OS 进程探测拒绝删除活跃进程的锁。PID 重用会保守拒绝，需要人工检查。恢复只读 snapshot.json；遗留临时文件可在确认没有 writer 后手动清理，不会自动当成已提交数据。

## 6. 条件写回

从 inspect 取当前强 ETag；PUT/DELETE 显式发送 If-Match。另一个客户端已修改时得到 412 conflict，不覆盖。解决策略由应用决定，本库不自动合并。成功写回后再次 sync 刷新缓存。

详细的支持范围、命令结果和 Windows durability 边界见 [验证记录](../VERIFICATION.md)。
