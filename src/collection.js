import {channels,devices,statuses,status,active,mergedSources,sourceMatches,collectionStates,stats} from './domain.js';
import {esc,icon,channelIcon,stamp,button,select,section,title,queue,intro,workspace,drawing,sourceRef,sourceMatchLine,selectedDemand,outsideQueue} from './ui.js';
import {agentLink,agentPanel} from './agent-view.js';
import {inboxImageLink} from './inbox-view.js';
import {localSummary,evDemand} from './local-view.js';
import {quickInboxMarkup} from './quick-inbox.js';
export function collection(db,view) {
  if(!db.demands.length)return {id:undefined,html:quickInboxMarkup(true,view.workspace)};
  const f=view.filters;
  const matches=d=>sourceMatches(db,d,f.query);
  const candidates=db.demands.filter(d=>{
    if(f.state ? status(d)!==f.state : !active(d)||(!f.query.trim()&&d.tasks.length)) return false;
    const sources=mergedSources(db,d.id).flatMap(member=>member.sources);
    if(!f.query.trim()) return sources.some(s=>!f.device||s.device===f.device);
    return matches(d).some(s=>!f.device||s.device===f.device);
  });
  const sourceSet=d=>f.query.trim()?matches(d):mergedSources(db,d.id).flatMap(x=>x.sources);
  const byChannel=(d,c)=>sourceSet(d).some(s=>(!c||s.channel===c)&&(!f.device||s.device===f.device));
  const items=candidates.filter(d=>byChannel(d,f.channel));
  const d=selectedDemand(db,items,view);
  const tabs='<div class="channel-tabs" aria-label="渠道筛选">'+['','Alibaba','Email','Facebook','X','手工'].map(c=>'<button type="button" data-action="channel"'+(c?' data-arg="'+esc(c)+'"':'')+' aria-pressed="'+(f.channel===c)+'" title="'+esc(c||'全部渠道')+'">'+(c?channelIcon(c):icon('grid'))+'<span>'+esc(c||'全部')+'</span><small class="mono">'+candidates.filter(d=>byChannel(d,c)).length+'</small></button>').join('')+'</div>';
  const filters='<div class="filters"><label class="search"><span class="sr">搜索询盘</span>'+icon('search')+'<input name="query" placeholder="搜索编号、客户、标题或原话…" value="'+esc(f.query)+'"></label>'+tabs+'<div class="filter-row"><div class="compact-channel all-channels">'+select('channel','渠道',channels,f.channel,'全部渠道')+'</div>'+select('device','设备',devices,f.device,'全部设备')+select('state','状态',statuses,f.state,'收集队列')+'</div>'+(Object.values(f).some(Boolean)?'<div class="actions">'+button('clear-filters','清空筛选')+'</div>':'')+'</div>';
  const collecting=stats(db).collecting;
  const counts='<div class="state-counts">'+collectionStates.map(state=>'<button type="button" data-action="state-filter" data-arg="'+state+'" aria-pressed="'+(f.state===state)+'">'+state+' <strong class="mono">'+collecting.filter(x=>x.state===state).length+'</strong></button>').join('')+'</div>';
  return {id:d?.id,html:title('需求收集',counts,(['sample','event'].includes(view.workspace)?button('simulate','模拟新流入',{icon:'bolt'}):'')+button('local-import','表格导入')+button('local-export','导出筛选')+button('create','手工录入',{icon:'plus',primary:true}))+quickInboxMarkup(false,view.workspace)+workspace(filters+queue(items,d?.id,'需求队列',status,matches),d&&(outsideQueue(items,d)+collectionDetail(db,d,matches(d),view.agentRun)),view.mobile)};
}
function collectionDetail(db,d,matched,selectedRun){
  const family=mergedSources(db,d.id);
  const relations=db.relations.filter(r=>[r.from,r.to].includes(d.id));
  const editable=active(d)&&!d.tasks.length;
  const next=d.noise?button('restore','恢复到队列',{primary:true}):d.merged?button('open-collection','打开主需求',{arg:d.merged,primary:true}):
    d.state==='待确认'?button('collect','确认归集',{primary:true,icon:'arrow'}):
    d.state==='已挂起'?button('resume','恢复挂起',{primary:true}):
    button('open-collab',d.tasks.length?'查看协同':'进入拆解',{primary:true,icon:'arrow'});
  const actions=active(d)?
    (d.state==='已归集'&&editable?button('prepare','标为待拆解'):'')+
    (editable?(d.state==='已挂起'?'':button('hold','挂起',{icon:'pause'}))+button('noise','移入噪声')+button('merge','归并'):'')+button('relate','关联',{icon:'link'}):'';
  const sources=family.flatMap(member=>member.sources.map(s=>'<div class="source'+(matched.includes(s)?' hit':'')+'" tabindex="-1" id="'+esc(s.id)+'"><div class="source-head">'+channelIcon(s.channel)+'<b>'+esc(s.channel)+'</b><span>'+esc(s.device)+'</span><time class="mono">'+stamp(s.received)+'</time></div><div class="source-ref"><span class="mono">'+esc(sourceRef(s))+'</span><span>'+esc(member.client)+' · '+esc(member.title)+'</span></div><blockquote lang="'+(member.id==='DMD-0121'?'en':'zh-CN')+'">'+esc(s.text)+'</blockquote>'+inboxImageLink(s)+'</div>'));
  return intro(d,status(d),'<div class="summary">'+(d.id==='DMD-0121'&&evDemand(d)?drawing:'')+'<p>'+esc(d.summary)+'</p><div class="tags"><span class="priority">'+esc(d.priority)+'优先级</span>'+d.tags.map(x=>active(d)?'<span class="tag">'+esc(x)+button('untag','移除「'+x+'」',{arg:x,icon:'close'})+'</span>':'<span>'+esc(x)+'</span>').join('')+(active(d)?button('tag','加标签',{icon:'plus'}):'')+'</div></div>'+agentLink(d),next)+
    localSummary(d,db)+section('原始消息',sourceMatchLine(matched)+(active(d)&&!d.delivery?'<div class="actions">'+button('inbox-append','追加原话或截图',{icon:'plus'})+button('inbox-metadata','补充客户与渠道')+'</div>':'')+sources.join(''),'<span class="mono">'+sources.length+' 条来源</span>')+
    (d.specs.length?section('需求参数','<dl class="specs">'+d.specs.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'):'')+
    (d.checks.length?section('待核事项','<ul class="checks">'+d.checks.map(x=>'<li>'+icon('alert')+esc(x)+'</li>').join('')+'</ul>'):'')+
    (relations.length||family.length>1||d.merged?section('关系与归并',
      (d.merged?button('open-collection','主需求 '+d.merged,{arg:d.merged}):'')+
      family.slice(1).map(x=>button('open-collection','从需求 '+x.id,{arg:x.id})).join('')+
      relations.map(r=>{const id=r.from===d.id?r.to:r.from;return button('open-collection',r.type+' '+id,{arg:id});}).join('')):'')+
    section('其他操作',(d.hold?'<p>挂起原因 · '+esc(d.hold)+'</p>':'')+'<div class="actions">'+actions+button('open-track','查看完整轨迹')+'</div>')+agentPanel(db,d,selectedRun,evDemand(d));
}