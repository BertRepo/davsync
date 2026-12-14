# 从缓存读取日程

在 `moon.pkg` 中导入 `"davsync/core/ical" @ical`。该包只用 MoonBit 标准库，不访问服务器，也不修改快照。

```mbt
fn agenda(body : String) -> Array[@ical.Event] raise @ical.IcalError {
  let events = @ical.parse_base64(body)
  @ical.between(events, "20261201", "20270101")
}
```

将 `Resource.body` 直接传给 `agenda` 即可查找与 2026 年 12 月重叠的事件。已有 ICS 文本时使用 `@ical.parse(text)`。两种入口都读取一个 `VCALENDAR`，按文件顺序返回其中的 `VEVENT`。单个资源的 UTF-8 原文上限为 1 MiB。Base64 使用标准字母表，不含空白。

## 字段和时间范围

- `uid` 和 `start` 来自必填的 `UID` 与 `DTSTART`。缺少 `SUMMARY`、`DESCRIPTION` 或 `LOCATION` 时，`summary`、`description` 或 `location` 返回空字符串。
- UTC 时间使用 `20261201T093000Z` 这样的格式。省略 `DTEND` 时，`end` 等于 `start`，表示瞬时事件。
- 全天事件必须指定 `VALUE=DATE`，如 `DTSTART;VALUE=DATE:20261201`。`all_day` 为真，`start` 和 `end` 均为八位日期。结束日期不计入事件，省略时取次日。
- `between(events, from, until)` 使用左闭右开区间。参数可用上述任一格式，比较时将日期视为 UTC 零点。刚好在 `from` 结束的日程不计入，在 `from` 发生的瞬时事件计入。区间起点必须早于终点。

读取器在 UTF-8 解码前展开 CRLF 或 LF 后以空格或制表符续写的行。文本支持 `\,`、`\;`、`\\` 和 `\n` 或 `\N`。跳过 `VALARM` 内部属性和事件中无需展示的其他字段。

## 错误处理

任一事件失败时，整个资源抛出 `IcalError`。应用可按资源捕获错误并保留原始正文。

- `Invalid(reason)` 表示编码错误、组件不完整、缺少必填项、日期无效、开始与结束类型不一致、重复时间字段或区间非法等。
- `Unsupported(reason)` 表示存在 `RRULE`、`RDATE`、`EXDATE`、`EXRULE`、`RECURRENCE-ID`、`TZID`、`VTIMEZONE`、浮动时间、`DURATION`、已取消事件或无法解释的字段参数。需要重复规则展开等能力时，可将原始 ICS 交给 [moon-ical](https://mooncakes.io/docs/justinwongcn/moon-ical) 或 [MoonCal](https://mooncakes.io/docs/ciqingweiyang/mooncal) 等专用库。

此接口只提取展示字段，不验证完整的 RFC 5545 文档。请保留原始 ICS 用于导出，避免写回时丢失其他属性。

```sh
moon test ical --target js --target-dir _build/icaltest
```
