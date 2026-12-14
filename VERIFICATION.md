# 实际验证记录


## 固定环境

- Windows；Node `v22.23.5`。
- 隔离 `MOON_HOME=C:\path\to\moonbit`；moon `0.1.20261126 (ccd306a)`，moonc `1.0.0-rc1+3c0520448`。
- Python3.12 项目 `.venv`，Radicale `3.5.10`、Xandikos `0.4.11`。
- WebDAV `0.4.2` 项目本地依赖、SHA256 固定，未修改第三方源代码。
- 没有升级全局 `.moon`、全局pip或其他项目；没有运行 moon fmt。

## 一条完整验证命令

先完成 bootstrap、Python venv 和测试依赖安装（见README），然后：

```powershell
$env:MOON_HOME='C:\path\to\moonbit'
$env:PATH="$env:MOON_HOME\bin;$env:PATH"
node tools/verify.mjs --interop
```

Linux相同入口：

```sh
export MOON_HOME=/your/isolated/moon-rc1
export PATH="$MOON_HOME/bin:$PATH"
node tools/bootstrap.mjs
python3.12 -m venv .venv
.venv/bin/python -m pip install -r tests/requirements.txt
node tools/verify.mjs --interop
```


## 实际执行结果

| 命令 | 本机结果 |
|---|---|
| `node tools/bootstrap.mjs` | PASS；固定项目内依赖，归档下载SHA匹配 |
| `moon check . cmd/bridge --target js` | PASS；第三方和部分本项目旧derive语法有deprecation warnings，无错误 |
| `moon test . --target js` | **16/16 PASS** |
| `moon build cmd/bridge --target js --release` | PASS；实际JS产物位于workspace `_build/js/release/build/davsync/core/cmd/bridge/bridge.js` |
| `moon run examples/consumer --target js` | PASS；独立MoonBit module输出Resources1、opaque-demo |
| `node tests/faults.mjs` | **15场景 PASS**；peer随机loopback端口，finally关闭 |
| `node tools/interop.mjs` | **Radicale + Xandikos 均PASS**，runner finally关闭18542/18543服务 |
| `node host/cli.mjs sync/inspect/export ...` | 作为互通测试内真实子进程执行，对两个服务器均退出0；export逐字节等于快照原始GET内容 |

## 1,000 条日历资源

`node tools/verify.mjs --interop --scale` 会在 Radicale 导入合成日历并检查原始正文。下表为 Linux 和 Windows 各一次本机运行，计时不含导入和清理。请求数包含列表和 GET。

| 场景 | 总请求 | GET | Linux | Windows |
|---|---:|---:|---:|---:|
| 首次同步 | 1,001 | 1,000 | 11,703 ms | 117,628 ms |
| 修改 3 条 | 4 | 3 | 229 ms | 1,540 ms |
| 令牌失效，另改 1 条 | 3 | 1 | 1,025 ms | 3,888 ms |
| 无变化 | 1 | 0 | 206 ms | 1,366 ms |

恢复时复用 999 条。测试还会故意把请求上限调到 3，检查超限后的快照与原文件逐字节相同。Windows 测试为慢磁盘预留了 180 秒单请求时限，命令行默认仍为 15 秒。

## MoonBit 核心单测

1. DAV expanded name、伪namespace token忽略、opaque token实体解码。
2. 集合507 continuation与资源response404删除。
3. getetag的propstat404不是资源删除。
4. 完整扫描删除屏障、缺GET、ETag race、成功替换旧集合。
5. namespace-safe valid-sync-token、强条件ETag与XML请求转义。
6. DTD/外部实体拒绝。
7. invalid-token403和Xandikos实测412的状态转移；普通403失败。
8. 继续分页不可commit、opaque token仅比较是否相同而不排序。
9. 缺根token的REPORT、重复href拒绝。
10. 405 fallback保持旧数据，完整空PROPFIND结束才清空。
11. 同origin绝对URI/路径、unreserved percent、Unicode identity一致。
12. encoded separator、nested escape、dot traversal、跨origin拒绝。
13. absolute collection507和canonical duplicate拒绝。

14. 拒绝冲突的响应状态和 ETag。
15. 初始列表含删除记录时重新核对集合成员。
16. 恢复时按规范化地址和强 ETag 复用资源。

另有 5 项客户端测试和 7 项日程读取测试。设置 `DAVSYNC_TEST_CLIENT=1` 后，互通脚本还会在两台服务器上各运行两轮独立 MoonBit 网络示例。

## Scripted peer 的15个独立故障断言

- 分页第一批后HTTP500，保留整个旧snapshot。
- GET成功但ETag与REPORT不同，保留旧snapshot。
- GET503，保留旧snapshot。
- 普通403不触发token fallback。
- REPORT207缺token，保留旧snapshot。
- 两页207/507完整合并，增量保留未触及旧资源。
- rename前注入异常，旧snapshot保持。
- rename后注入异常，下次读完整新bytes+checkpoint。
- REPORT405→完整PROPFIND fallback，安全移除未见旧资源。
- 实际子进程exit86发生在rename前，核对stale PID锁后重启成功。
- 实际子进程exit86发生在rename后，核对stale PID锁后重启成功。
- 第二个OS进程被writer.lock拒绝。
- `/c/a.ics`→同源absoluteURI`%61.ics`更新仅一份→变体404删除后零份。
- 超过XML预算拒绝。
- namespace伪造拒绝。

这些是scripted故障证据，不构成独立服务器兼容性证明。

## 两独立服务器相同互通验收

| 行为 | Radicale3.5.10 | Xandikos0.4.11 |
|---|---|---|
| MKCALENDAR + PUT两资源 + 首次sync | 2资源、full=true | 2资源、full=true |
| 外部PUT修改A + DELETE B + sync | 1资源、full=false | 1资源、full=false |
| 使用旧ETag PUT/DELETE | 两者412冲突、未覆盖 | 两者412冲突、未覆盖 |
| 重启空增量 | 1资源、1HTTP请求 | 1资源、1HTTP请求 |
| 注入opaque失效token | 403+DAV valid-sync-token→全量恢复 | 412+DAV valid-sync-token→全量恢复 |
| 原始GET字节、SEQUENCE | bytes完全一致，SEQUENCE0不变 | bytes完全一致，SEQUENCE0不变 |
| 真实CLI sync/inspect/export | 退出0、导出bytes一致 | 退出0、导出bytes一致 |

未强制这些真实服务器产生507；507及中断只由单独peer确定性注入。

## 已解决的环境失败与保留限制

- 全局旧compiler无法解析WebDAV中的tuple for语法；改用隔离RC1，不修改用户全局安装。
- registry update挂起，终止后使用已发布归档+SHA固定的项目内workspace依赖。
- Radicale3.7.5启动发生WinError1314 symlink权限探测失败；降到未修改的3.5.10后正常运行。没有假称3.7.5已互通。
- Xandikos失效token返回412而非Radicale403；仅明确DAV valid-sync-token错误允许fallback。
- Windows与Linux进程退出恢复已测，Linux验证执行了Unix目录fsync路径；断电持久性、网络文件系统、跨机排他锁未验证。
- native/Wasm、Nextcloud/iCloud/Google OAuth/无限资源规模均未验证；无自动双向合并。
- 测试覆盖自建的 Radicale 与 Xandikos 实例。托管 CI 结果见 [GitHub Actions](https://github.com/BertRepo/davsync/actions)。

