import assert from 'node:assert/strict';
import {projectICS,makeICS} from '../host/calendar-view.mjs';
const wrap=lines=>`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:test\r\n${lines}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
const utc=projectICS(wrap('DTSTART:20261210T060000Z\r\nDTEND:20261210T070000Z\r\nSUMMARY:折行\\,测试\\;\\\\\r\n 第二行\\n新行'))[0];
assert.equal(utc.supported,true);assert.equal(utc.start,'2026-12-10T06:00:00.000Z');assert.equal(utc.title,'折行,测试;\\第二行\n新行');
const date=projectICS(wrap('DTSTART;VALUE=DATE:20261210\r\nSUMMARY:全天'))[0];assert.equal(date.allDay,true);assert.equal(date.end,'2026-12-11');
for(const lines of [
  'DTSTART;TZID=Asia/Shanghai:20261210T140000',
  'DTSTART:20261210T060000Z\r\nRRULE:FREQ=DAILY',
  'DTSTART:20261210T060000',
  'DTSTART;VALUE=DATE:20260230',
  'DTSTART:20261210T060000Z\r\nDTEND:20261210T050000Z',
  'DTSTART:20261210T060000Z\r\nDTSTART:20261210T070000Z',
  'DTSTART:20261210T060000Z\r\nDURATION:PT1H'
]) {const event=projectICS(wrap(lines))[0];assert.equal(event.supported,false,lines);assert.ok(event.warning);}
const generated=makeICS({id:'date',title:'全天,样例',allDay:true,start:'2026-12-10',end:'2026-12-11'});assert.equal(projectICS(generated)[0].supported,true);assert.match(generated,/DTSTAMP:\d{8}T\d{6}Z/);
assert.throws(()=>makeICS({id:'bad',title:'bad',allDay:true,start:'2026-02-30',end:'2026-03-04'}));
console.log('calendar-view: UTC / DATE / unfolding / escaping / unsupported-rule safeguards passed');
