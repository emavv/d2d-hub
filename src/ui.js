import {status} from './domain.js';
export const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const paths={
  logo:'M3 4h4l8 8-8 8H3m6-16h4l8 8-8 8H9M3 12h9',
  search:'M15 15l5 5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  plus:'M12 5v14M5 12h14', bolt:'m13 2-8 12h6l-1 8 9-12h-6z',
  arrow:'M4 12h15m-6-6 6 6-6 6', mail:'M3 5h18v14H3zm0 1 9 7 9-7',
  box:'m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',
  link:'M10 13l4-4m-7 6-2 2a3 3 0 0 0 4 4l4-4m-2-10 4-4a3 3 0 0 1 4 4l-2 2',
  clock:'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  check:'m4 12 5 5L20 6', pause:'M9 5v14m6-14v14',
  alert:'M12 8v5m0 3v1M12 3l10 17H2z', inbox:'M4 4h16l2 11v5H2v-5zm-2 11h6l2 2h4l2-2h6',
  grid:'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z',
  alibaba:'M3 16c4-7 9-11 14-10 3 1 2 4-2 6l-6 3c-3 2-2 4 2 4 3 0 7-2 10-5M9 10l2-2',facebook:'M14 21v-8h3l1-4h-4V7c0-1 1-2 2-2h2V2h-3c-3 0-5 2-5 5v2H7v4h3v8',x:'M4 4h5l11 16h-5zM20 4 4 20',manual:'M13 4H4v16h16v-8M9 15l1-4 8-8 3 3-8 8z',
  down:'M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4', close:'m5 5 14 14M19 5 5 19'
};
export const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
export const channelIcon = channel => icon(({Alibaba:'alibaba',Email:'mail',Facebook:'facebook',X:'x',手工:'manual'})[channel] || 'inbox');
const tone = name => ['已归集','已完成','已同步','已交付客户','模拟成功','已采纳'].includes(name) ? 'ok' : ['阻塞','失败','已挂起','模拟失败','待补充'].includes(name) ? 'warn' : ['待拆解','已分发','执行中','生产／执行','待交付'].includes(name) ? 'info' : 'neutral';
export const badge = name => '<span class="badge" data-tone="'+tone(name)+'">'+icon(({待确认:'clock',已归集:'check',已挂起:'pause',待拆解:'box',已分发:'arrow',噪声:'alert',已归并:'link',阻塞:'alert',失败:'alert',已同步:'check',已完成:'check',已交付客户:'check',待交付:'box',模拟成功:'check',已采纳:'check',模拟失败:'alert',待补充:'alert',已驳回:'close'})[name] || 'clock')+esc(name)+'</span>';
const beijing = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const stamp = value => value && Number.isFinite(Date.parse(value)) ? beijing.format(new Date(value)) : '—';
export const button = (action,label,options={}) => '<button type="button" data-action="'+esc(action)+'"'+(options.arg?' data-arg="'+esc(options.arg)+'"':'')+(options.primary?' class="primary"':'')+(options.disabled?' disabled':'')+'>'+(options.icon?icon(options.icon):'')+esc(label)+'</button>';
export const select = (name,label,values,current='',all='') => '<label><span>'+esc(label)+'</span><select name="'+esc(name)+'">'+(all?'<option value="">'+esc(all)+'</option>':'')+values.map(v=>option(v,v,current)).join('')+'</select></label>';
export const option = (value,label,current) => '<option value="'+esc(value)+'"'+(current===value?' selected':'')+'>'+esc(label)+'</option>';
export const field = (name,label,{multi=false,value='',optional=false}={}) => '<label><span>'+esc(label)+'</span>'+(multi?'<textarea name="'+name+'" maxlength="4000"'+(optional?'':' required')+'>'+esc(value)+'</textarea>':'<input name="'+name+'" value="'+esc(value)+'" maxlength="160"'+(optional?'':' required')+'>')+'</label>';
export const section = (name,body,meta='') => '<section class="section"><div class="section-title"><h3>'+name+'</h3>'+meta+'</div>'+body+'</section>';
export const title = (name,subtitle,actions='') => '<div class="page-title"><div><h1>'+name+'</h1>'+(subtitle.startsWith('<')?subtitle:'<p>'+subtitle+'</p>')+'</div><div class="actions">'+actions+'</div></div>';
export const empty = message => '<div class="empty">'+icon('inbox')+'<p>'+esc(message)+'</p></div>';
export function queue(items,selected,label='询盘队列',labelFor=status,matchFor=()=>[]) {
  return '<div class="queue-head"><h2>'+label+'</h2><span class="mono">'+String(items.length).padStart(2,'0')+' 条</span></div><div id="queue" class="queue">'+
    (items.length?items.map(d=>'<button type="button" class="row'+(d.id===selected?' selected':'')+'" aria-pressed="'+(d.id===selected)+'" data-action="pick" data-arg="'+esc(d.id)+'"><span class="row-meta"><span>'+esc(d.id)+'</span><span>'+channelIcon(d.sources[0].channel)+esc(d.sources[0].channel)+' · '+esc(d.sources[0].device)+'</span></span><strong>'+esc(d.title)+'</strong><span class="row-end"><span>'+esc(d.client)+'</span>'+badge(labelFor(d))+'</span>'+sourceMatchLine(matchFor(d))+'</button>').join(''):empty('暂无匹配记录')+'<div class="clear-empty">'+button('clear-filters','清空筛选')+'</div>')+'</div>';
}
export const intro = (d,label,extra='',action='') => '<div class="detail-head">'+(action?'<div class="detail-primary">'+action+'</div>':'')+'<div class="detail-meta"><span class="mono">'+esc(d.id)+'</span>'+badge(label)+'</div><h2>'+esc(d.title)+'</h2><div class="client">'+esc(d.client)+' <span>／</span> <time class="mono">'+stamp(d.created)+'</time></div>'+extra+'</div>';
export const workspace = (sidebar,detail,mobile) => '<div class="workspace'+(mobile?' show-detail':'')+'"><aside>'+sidebar+'</aside><article class="detail">'+(detail?'<div class="back">'+button('back','返回队列')+'</div>'+detail:empty('从队列选择一条需求'))+'</article></div>';
export const sourceRef = s => s.id + (s.externalId ? ' / '+s.externalId : '');
export const sourceMatchLine = matches => matches.length ? '<span class="match-line">命中 '+esc(matches.map(sourceRef).join('、'))+'</span>' : '';
export function selectedDemand(db,items,view){
  return items.find(x=>x.id===view.id) || (view.pin ? db.demands.find(x=>x.id===view.id) : null) || items[0];
}
export function outsideQueue(items,d){
  return d && !items.includes(d) ? '<div class="outside">当前需求在筛选队列之外，详情已保留。 '+button('clear-filters','清空筛选')+'</div>' : '';
}
export const drawing = '<svg class="drawing" role="img" aria-label="DEMO-A 控制盒、线缆及接口示意" viewBox="0 0 180 109" fill="none" stroke="currentColor" stroke-width="1"><path opacity=".38" d="M8 19h164M8 91h164M28 9v92m124-92v92M8 55h164M41 96h100m-100-4v8m100-8v8M162 23v64m-4-64h8m-8 64h8"/><path d="M43 53H31a12 12 0 0 0 0 24h24a8 8 0 0 0 8-8v-4m56-14h15a10 10 0 0 1 10 10v9m-3 0h6v9h-6zM60 25h49l11 10v29l-8 10H63L51 63V35zm3 7h43l7 6v23l-5 6H67l-9-7V39zM51 47h-8v12h8m69-13h7v12h-7M70 42h30v13H70zm5 5h7m4 0h9m-20 4h20m-22 9h4m5 0h4m5 0h4"/><circle cx="63" cy="38" r="1.5"/><circle cx="107" cy="61" r="1.5"/><path d="M17 26h18l8 11m100 0 8-10h13M92 80v8m-4-4h8M18 30h12m124 1h10"/><text x="62" y="19" fill="currentColor" stroke="none" font-size="7" font-family="monospace">DEMO-A / IC-CPD</text></svg>';