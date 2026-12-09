# 来源、复用与许可边界

## 项目代码

DavSync 采用 [MIT](LICENSE)。

## 运行依赖

| 项目 | 版本与许可 | 实际使用 |
|---|---|---|
| [liu-fang38/webdav](https://github.com/liu-fang38/moonbit-webdav) | 0.4.2, MIT | 未修改依赖；复用 namespace-aware XmlElement、parse_xml、text_content，不复用或冒称已有同步引擎 |
| [MoonBit core](https://github.com/moonbitlang/core) | RC1 配套 core, Apache-2.0 | JSON、UTF8、基本类型/集合 |
| [Node.js](https://nodejs.org/) | 本机 v22.23.5, Node 本体 MIT（分发含其他第三方许可） | fetch、Buffer、vm、fs、process；不在仓库分发 runtime |

WebDAV 精确下载来源：`https://download.mooncakes.io/user/liu-fang38/webdav/0.4.2.zip`。SHA256 `87a0d71a14724f11f894ace1db95915488e629a49e88fb798e28c66d8fe3e7c7`。归档解压保留第三方 LICENSE，位于项目 `.mooncakes`，不会覆盖其署名。Bootstrap 校验下载内容；已存在的提取目录视为开发者本地依赖。

[WebDAV 发布元数据](https://assets.mooncakes.io/assets/liu-fang38/webdav@0.4.2/resource.json) 声明 MIT，并公开 XML 的 namespace/DTD 边界。本项目新增根级 token 与同步恢复合同，不声称基础库缺少 HTTP/ETag/WebDAV 支持。

## 仅测试服务，不是库链接依赖

| 服务 | 固定版本 | 安装元数据中的许可 | 边界 |
|---|---|---|---|
| [Radicale](https://radicale.org/) | 3.5.10 | GNU GPL v3 | 项目 venv 独立进程；不复制其源码进本库；未修改服务 |
| [Xandikos](https://www.xandikos.org/) | 0.4.11 | GNU GPLv3 or later | 项目 venv 独立进程；不复制其源码进本库；未修改服务 |

测试依赖由 pip 下载，安装包保留自身许可。完整依赖树可由 `.venv` 内 `pip freeze` 审计；只固定两个服务器直接版本，不声称所有传递依赖逐项锁死。

## 协议与已有解决方案

- [RFC 6578](https://www.rfc-editor.org/rfc/rfc6578.html)：collection synchronization、opaque token、response 404、507 continuation。实现按协议语义编写，未复制其示例算法文本作为项目代码。
- [RFC 4918](https://www.rfc-editor.org/rfc/rfc4918.html)：WebDAV multistatus、href 与 propstat 语义。
- [RFC 4791](https://www.rfc-editor.org/rfc/rfc4791.html)：CalDAV 日历 collection 与 calendar 资源。
- [Python CalDAV how-to](https://caldav.readthedocs.io/stable/howtos.html)：作为成熟替代与同步注意事项参考；本项目没有移植其源代码。
- [moon-ical](https://mooncakes.io/docs/justinwongcn/moon-ical)：近邻日历内容/服务器能力；本项目不重写 ICS 内容引擎，未将其作为运行依赖。

已有 Python CalDAV、DAVx5 等成熟同步客户端。本项目价值限定为可嵌入 MoonBit 的同步状态与恢复合同，不声称行业首创、生态唯一、第三方采用或全厂商兼容。
