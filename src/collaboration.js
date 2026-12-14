import {active,status,roles,systems,duration,taskBrief} from './domain.js';
import {esc,badge,stamp,button,select,section,title,queue,intro,workspace,field,selectedDemand,outsideQueue,sourceRef,channelIcon} from './ui.js';
import {agentLink,agentPanel} from './agent-view.js';
import {demoSystem} from './local-query-adapter.js';
import {departmentPanel,inboxImageLink} from './inbox-view.js';
import {usableAgentDraft} from './agent-domain.js';
import {evDemand,localSummary} from './local-view.js';
const hasBlock = d => d.tasks.some(t=>t.state==='阻塞');
export function collaboration(db,view){
  const items=db.demands.filter(d=>active(d)&&['已归集','待拆解','已分发'].includes(d.state)&&
    (view.scope==='blocked'?hasBlock(d):view.scope==='failed'?Object.values(d.sync).some(s=>s.state==='失败'):true))
    .sort((a,b)=>Number(hasBlock(b))-Number(hasBlock(a)));
  const d=selectedDemand(db,items,view);
  const filters='<div class="filters">'+select('scope','协同筛选',['blocked'],view.scope,'全部协同').replace('>blocked<','>有阻塞<').replace('>failed<','>同步失败<')+'</div>';
  return {id:d?.id,html:title('拆解协同','自行处理或按需分工，记录进展、等待与回复。')+workspace(filters+queue(items,d?.id,'协同队列',d=>hasBlock(d)?'阻塞':status(d)),d&&(outsideQueue(items,d)+(active(d)&&['已归集','待拆解','已分发'].includes(d.state)?collabDetail(db,d,view.agentRun):intro(d,status(d),'<p>请在需求收集页完成归集，或查看该需求的事件轨迹。</p>')+section('相关操作','<div class="actions">'+button('open-collection','查看需求',{arg:d.id})+button('open-track','查看轨迹',{arg:d.id})+'</div>'))),view.mobile)};
}
function collabDetail(db,d,selectedRun){
  const head=intro(d,status(d),'<p>'+esc(d.summary)+'</p>'+agentLink(d));
  const brief=taskBrief(db,d);
  const customer=section('客户要求与补充来源','<div class="collab-sources">'+brief.sources.map(s=>
    '<div class="source"><div class="source-head">'+channelIcon(s.channel)+'<b>'+esc(s.channel)+'</b><span class="mono">'+esc(sourceRef(s))+'</span>'+
      button('open-source','查看原话',{arg:s.id})+'</div><blockquote>'+esc(s.text)+'</blockquote>'+inboxImageLink(s)+'</div>').join('')+ '</div><div class="actions">'+button('open-collection','查看收集详情',{arg:d.id})+(d.delivery?'':button('inbox-append','追加客户来源'))+'</div>');
  if(!d.tasks.length)return head+localSummary(d,db)+customer+agentPanel(db,d,selectedRun,evDemand(d));
  return head+localSummary(d,db)+customer+section('协作任务','<div class="actions">'+(!d.delivery?button('local-add-task','追加协作者'):'')+'</div><div class="task-grid">'+d.tasks.map(t=>{
    const arg=t.id;
    const action={待处理:button('start','开始执行',{arg,primary:true}),执行中:button('complete','填写结论',{arg,primary:true})+button('block','登记阻塞',{arg}),阻塞:button('unblock','解除阻塞',{arg,primary:true}),已完成:''}[t.state];
    return '<fieldset id="task-'+esc(t.id)+'" tabindex="-1"><legend>'+esc(t.role)+' · '+(t.required===false?'可选':'必需')+'</legend><div class="task-head"><span class="mono">'+esc(t.id)+'</span>'+badge(t.state)+'</div><p>负责人 · '+esc(t.owner)+'</p><p class="raw">'+esc(t.description)+'</p>'+
      (t.since?'<p class="wait">等待 '+esc(t.wait)+'<br>'+esc(t.reason)+'<br><time data-since="'+esc(t.since)+'">'+duration(t.since)+'</time></p>':'')+
      (t.conclusion?'<p class="raw">结论 · '+esc(t.conclusion)+'</p>':'')+'<div class="actions">'+(d.delivery?'':action+(t.state==='已完成'?'':button('assign','改派',{arg})))+button('local-share','审阅任务短稿',{arg})+(!d.delivery?button('local-return','退回补充',{arg})+(t.state==='已完成'?'':button('local-draft','模拟分工稿',{arg})+button('local-nudge','催办短稿',{arg})):'')+'</div></fieldset>';
  }).join('')+'</div>')+departmentPanel(d,evDemand(d))+section('下一步',button('open-track','查看交付轨迹',{primary:true,icon:'arrow'}))+agentPanel(db,d,selectedRun,evDemand(d));
}