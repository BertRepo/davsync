const $ = id => document.getElementById(id);
const cacheKey = 'davsync-board-v1';
let state = {events:[],lastSuccess:null}, range = 1, busy = false, localOnly = false;
const dateKey = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const node = (tag,text,className) => {const e=document.createElement(tag);e.textContent=text;if(className)e.className=className;return e;};
const clock = iso => new Date(iso).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
function render() {
  const now=new Date(), begin=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  $('date').replaceChildren(node('b',String(now.getDate()).padStart(2,'0')),node('span',now.toLocaleDateString('zh-CN',{month:'long',weekday:'long'})));
  $('zone').textContent='显示时区：'+Intl.DateTimeFormat().resolvedOptions().timeZone;
  $('heading').textContent=range===1 ? '今天的日程' : '未来 7 天的日程';
  $('today').setAttribute('aria-pressed',String(range===1));$('week').setAttribute('aria-pressed',String(range===7));
  $('status').textContent=busy || state.running ? '正在同步…' : localOnly ? '离线浏览 · 浏览器缓存' : state.lastError ? '同步失败 · 本机缓存可读' : state.lastSuccess ? '本机缓存已就绪' : '尚无缓存 · 请先同步';
  $('freshness').textContent='上次成功：'+(state.lastSuccess ? new Date(state.lastSuccess).toLocaleString('zh-CN',{hour12:false}) : '尚未同步');
  $('summary').hidden=!state.lastSummary;$('summary').textContent=state.lastSummary ? `最近一次同步：新增 ${state.lastSummary.added} · 更新 ${state.lastSummary.updated} · 删除 ${state.lastSummary.deleted}（本次运行）` : '';
  $('error').hidden=!state.lastError;$('error').textContent=state.lastError || '';$('sync').disabled=busy || state.running;
  const list=$('events');list.replaceChildren();let count=0;
  for(let offset=0;offset<range;offset++) {
    const day=new Date(begin);day.setDate(begin.getDate()+offset);const next=new Date(day);next.setDate(day.getDate()+1);
    const events=state.events.filter(e=>e.supported && (e.allDay ? e.start<dateKey(next) && e.end>dateKey(day) : new Date(e.start)<next && (e.end===e.start ? new Date(e.start)>=day : new Date(e.end)>day))).sort((a,b)=>Number(b.allDay)-Number(a.allDay)||a.start.localeCompare(b.start));
    if(!events.length)continue;
    list.append(node('h2',day.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'}),'day-heading'));
    for(const e of events) {
      count++;const article=node('article','','event');article.append(node('div',e.allDay ? '全天' : clock(e.start)+'\n'+clock(e.end),'event-time'));
      const detail=node('div','');detail.append(node('h3',e.title));if(e.location)detail.append(node('p',e.location));if(e.description)detail.append(node('p',e.description));
      if(!e.allDay && dateKey(new Date(e.start))!==dateKey(new Date(e.end)))detail.append(node('p',new Date(e.start).toLocaleString('zh-CN')+' 至 '+new Date(e.end).toLocaleString('zh-CN')));
      article.append(detail);list.append(article);
    }
  }
  if(!count)list.append(node('p',state.lastSuccess ? '这个时间范围没有日程。可在外部日历客户端新增，再回到这里同步。' : '点“立即同步”，将测试日历保存到本机。','empty'));
  const unsupported=state.events.filter(e=>!e.supported);$('unsupported').hidden=!unsupported.length;$('warnings').replaceChildren();
  for(const e of unsupported){const box=node('article','','warning');box.append(node('strong',e.title),node('p',e.warning));$('warnings').append(box);}
}
async function load() {
  try {const r=await fetch('/api/state',{cache:'no-store'});if(!r.ok)throw new Error('读取缓存 HTTP '+r.status);state=await r.json();localOnly=false;try{localStorage.setItem(cacheKey,JSON.stringify({version:1,state}));}catch{}render();}
  catch(e) {localOnly=true;state.running=false;state.lastError='本地宿主暂不可达，当前显示浏览器上次缓存。启动服务后可重新同步。';render();}
}
$('today').onclick=()=>{range=1;render();};$('week').onclick=()=>{range=7;render();};
$('sync').onclick=async()=>{
  busy=true;render();
  try {const r=await fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const result=await r.json();if(!r.ok)state.lastError=result.error;}
  catch(e) {state.lastError='无法连接本地宿主：'+e.message;}
  finally {busy=false;await load();}
};
try {const cached=JSON.parse(localStorage.getItem(cacheKey));if(cached?.version===1 && Array.isArray(cached.state.events))state=cached.state;}catch{}
render();load();
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
