// A deliberately bounded display projection. Raw ICS remains authoritative in the store.
const unescapeText = value => value.replace(/\\([nN,;\\])/g, (_, c) => /n/i.test(c) ? '\n' : c);
function temporal(prop) {
  if (!prop) return null;
  if (prop.params.some(p => p.startsWith('TZID='))) throw new Error('TZID 时区未展开');
  const date = prop.params.includes('VALUE=DATE');
  const m = prop.value.match(date ? /^(\d{4})(\d{2})(\d{2})$/ : /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) throw new Error('仅显示 UTC 时间与 DATE 全天事件；浮动时间未展开');
  const iso = `${m[1]}-${m[2]}-${m[3]}` + (date ? '' : `T${m[4]}:${m[5]}:${m[6]}Z`);
  const time = new Date(date ? iso+'T00:00:00Z' : iso);
  if (!Number.isFinite(+time) || time.toISOString().slice(0, date ? 10 : 19) !== iso.slice(0, date ? 10 : 19)) throw new Error('日期无效，未排入时间线');
  return {value: date ? iso : time.toISOString(), allDay: date};
}
export function projectICS(text, href = '', etag = '') {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events = []; let props = null, depth = 0;
  for (const line of lines) {
    if (line.toUpperCase() === 'BEGIN:VEVENT') {props = []; depth = 0; continue;}
    if (!props) continue;
    if (line.toUpperCase() === 'END:VEVENT') {
      const get = name => props.find(p => p.name === name);
      const item = {href, etag, uid: unescapeText(get('UID')?.value || ''), title: unescapeText(get('SUMMARY')?.value || '未命名日程'), description: unescapeText(get('DESCRIPTION')?.value || ''), location: unescapeText(get('LOCATION')?.value || ''), supported: false};
      try {
        if (props.some(p => ['RRULE','RDATE','EXDATE','RECURRENCE-ID'].includes(p.name))) throw new Error('重复规则或例外未展开');
        if (props.some(p => p.name === 'DURATION')) throw new Error('DURATION 时长未展开');
        if (['DTSTART','DTEND'].some(name => props.filter(p => p.name === name).length > 1)) throw new Error('重复日期属性，未排入时间线');
        if (get('STATUS')?.value.toUpperCase() === 'CANCELLED') throw new Error('已取消日程');
        const start = temporal(get('DTSTART')), end = temporal(get('DTEND'));
        if (!start) throw new Error('缺少 DTSTART');
        if (end && (start.allDay !== end.allDay || end.value <= start.value)) throw new Error('结束时间无效');
        item.start = start.value; item.end = end?.value || (start.allDay ? new Date(Date.parse(start.value)+86400000).toISOString().slice(0,10) : start.value);
        item.allDay = start.allDay; item.supported = true;
      } catch (e) {item.warning = e.message;}
      events.push(item); props = null; continue;
    }
    if (/^BEGIN:/i.test(line)) {depth++; continue;}
    if (/^END:/i.test(line)) {depth--; continue;}
    if (depth) continue;
    const colon = line.indexOf(':'); if (colon < 0) continue;
    const [name, ...params] = line.slice(0,colon).toUpperCase().split(';');
    props.push({name, params, value: line.slice(colon+1)});
  }
  if (!events.length) events.push({href, etag, title: '无法显示的日历资源', supported: false, warning: '未找到完整 VEVENT，原始 ICS 仍保留'});
  return events;
}
export function projectSnapshot(snapshot) {
  return snapshot.resources.flatMap(r => projectICS(Buffer.from(r.body, 'base64').toString('utf8'), r.href, r.etag));
}
export function makeICS({id, title, start, end, allDay = false, description = ''}) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error('日程 ID 无效');
  if (typeof title !== 'string' || !title.trim() || title.length > 200) throw new Error('请输入 1–200 字的标题');
  if (typeof description !== 'string' || description.length > 4000) throw new Error('说明过长');
  const escaped = text => text.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
  const value = input => {
    if (allDay) {
      if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input)) throw new Error('全天日期格式无效');
      const date = new Date(input+'T00:00:00Z');
      if (!Number.isFinite(+date) || date.toISOString().slice(0,10) !== input) throw new Error('全天日期无效');
      return input.replaceAll('-','');
    }
    const date = new Date(input);
    if (!Number.isFinite(+date)) throw new Error('时间无效');
    return date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  };
  const a = value(start), b = value(end);
  if (a >= b) throw new Error('结束必须晚于开始（全天结束日期不包含当天）');
  const suffix = allDay ? ';VALUE=DATE' : '';
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//DavSync Local Board//ZH\r\nBEGIN:VEVENT\r\nUID:${id}@davsync.local\r\nDTSTAMP:${new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')}\r\nDTSTART${suffix}:${a}\r\nDTEND${suffix}:${b}\r\nSUMMARY:${escaped(title)}\r\nDESCRIPTION:${escaped(description)}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
}
