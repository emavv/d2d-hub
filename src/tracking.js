import {active,status,stage,duration,mergedSources,sourceMatches} from './domain.js';
import {esc,icon,badge,stamp,button,select,section,title,queue,intro,workspace,sourceRef,sourceMatchLine,selectedDemand,outsideQueue} from './ui.js';
import {inboxBlockers} from './inbox-domain.js';
import {localAcceptance,localSummary} from './local-view.js';
const phases=['需求接入','拆解分发','生产／执行','待交付','已交付客户'];
export function tracking(db,view){
  const matches=d=>sourceMatches(db,d,view.trackQuery);
  const query=view.trackQuery.trim();
  const items=db.demands.filter(d=>(active(d)||(query&&(d.noise||d.cancelled||d.merged)))&&
    (view.scope==='ready'?stage(d)==='待交付':view.scope==='delivered'?Boolean(d.delivery):true)&&(!query||matches(d).length));
  const d=selectedDemand(db,items,view);
  const filters='<div class="filters"><label><span>搜索交付</span><input name="trackQuery" placeholder="输入新旧编号、消息号或原话" value="'+esc(view.trackQuery)+'"></label>'+select('scope','交付阶段',['ready','delivered'],view.scope,'全部阶段').replace('>ready<','>待交付<').replace('>delivered<','>已交付客户<')+'</div>';
  return {id:d?.id,html:title('交付追踪','按需求编号核对原话、执行结果与交付凭据。')+workspace(filters+queue(items,d?.id,'交付队列',x=>active(x)?(stage(x)==='生产／执行'?'执行中':stage(x)):status(x),matches),d&&(outsideQueue(items,d)+trackingDetail(db,d,matches(d))),view.mobile)};
}
function trackingDetail(db,d,matched){
  const current=stage(d);
  const family=mergedSources(db,d.id);
  const events=family.flatMap(x=>x.events).sort((a,b)=>a.time.localeCompare(b.time));
  const index=phases.indexOf(current);
  const archived=!active(d);
  const links=family.flatMap(x=>x.sources).map(s=>button('open-source','查看原话 '+sourceRef(s),{arg:s.id,icon:'mail'}));
  return intro(d,archived?status(d):current==='生产／执行'?'执行中':current,'',d.tasks.length?button('open-collab','返回协同单',{arg:d.id,primary:true,icon:'arrow'}):'')+
    section('来源追溯',sourceMatchLine(matched)+'<div class="actions">'+links.join('')+
      (d.merged?button('open-track','追踪主需求 '+d.merged,{arg:d.merged,icon:'arrow'}):'')+'</div>')+
    (archived?section('归档状态','<p>'+esc(d.cancelled?'取消原因：'+d.cancelled.reason:d.merged?'该记录已归并，主需求承接后续流转。':'该记录已移入噪声，可回到收集详情恢复。')+'</p>'):
      section('流转阶段','<ol class="phases">'+phases.map((p,i)=>'<li'+(i===index?' aria-current="step"':i<index?' class="phase-done"':'')+'><span class="mono">0'+(i+1)+'</span><b>'+(p==='生产／执行'?'执行中':esc(p))+'</b><span class="phase-label">'+(i<index||d.delivery&&i===index?icon('check')+'已完成':i===index?'当前阶段':'待进入')+'</span></li>').join('')+'</ol>')+
      section('前置校验','<div class="validation">'+(inboxBlockers(d).length?'<p class="wait">'+esc(inboxBlockers(d).join(' · '))+'</p>':'')+(d.tasks.length?d.tasks.map(t=>'<p>'+esc(t.role)+' '+badge(t.state)+(t.since?' · 等待 '+esc(t.wait)+' · '+esc(t.reason)+' · <time data-since="'+esc(t.since)+'">'+duration(t.since)+'</time>':t.conclusion?' · '+esc(t.conclusion):'')+'</p>').join(''):'<p>等待安排处理任务。</p>')+'</div>')+
      localAcceptance(d))+
    section('事件记录','<ol class="events">'+events.map(e=>'<li><time class="mono">'+stamp(e.time)+'</time><div><b>' +esc(({同步已同步:'模拟同步成功',同步失败:'模拟同步失败'})[e.name]||e.name)+'</b><span class="mono">'+esc(e.object)+'</span><p>'+esc(e.detail)+'</p></div></li>').join('')+'</ol>','<span class="mono">'+events.length+' 条事件</span>');
}