import {active,stage,mergedSources} from './domain.js';
import {todayRows} from './inbox-domain.js';
import {localPlan,localTotals,localRevision,localDeliveryIssues,batchReceipts,batchReceived} from './local-domain.js';
import {esc,button,badge,stamp,section,select} from './ui.js';
export const evDemand=d=>d.template==='ev'||d.tasks.some(t=>t.role==='产品经理')&&d.tasks.some(t=>t.role==='工厂')||/^DMD-012[12]$/.test(d.id)&&d.title.includes('DEMO-A');
export function localSummary(d,db){
  const p=localPlan(d);
  const values=[['来源',(db?mergedSources(db,d.id).reduce((n,x)=>n+x.sources.length,0):d.sources.length)+' 条（原始消息可追溯）'],['需求',d.title],['目标',p.goal||'待补'],['协作',d.tasks.length?d.tasks.map(t=>t.role+' · '+t.owner).join('、'):'由我处理或按需分工'],['时间',p.due?stamp(p.due):'未设截止'],['验收',p.kind+' · '+(p.criteria||'待补')]];
  const list='<dl class="specs">'+values.map(([key,value])=>'<div><dt>'+key+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>';
  const result=p.result?'<p>要求的结果 · '+esc(p.result)+'</p>':'';
  return section('统一口径',list+result+(active(d)&&!d.delivery?'<div class="actions local-actions">'+button('local-plan','编辑目标、时间和验收')+(!d.tasks.length&&d.state!=='已挂起'?button('local-self','开始自己办理',{primary:true})+button('local-dispatch','安排协作'):'')+button('local-cancel','取消需求')+'</div>':''));
}
export function localAcceptance(d){
  const p=localPlan(d);
  const totals=localTotals(d);
  const blocked=localDeliveryIssues(d);
  const batch=d.plan?.kind==='实物签收'&&p.total>0;
  return '<div id="local-acceptance" tabindex="-1">'+section('验收与交接',
    '<p>'+esc(p.kind)+' · '+esc(p.criteria||'按人工记录凭据判断')+'</p>'+
    (p.result?'<p>要求的结果 · '+esc(p.result)+'</p>':'')+
    (batch?'<p class="mono">约定 '+p.total+' · 已发 '+totals.sent+' · 已签收 '+totals.received+'</p>'+
      p.batches.map(b=>'<div class="department"><b>'+esc(b.code)+'</b><p>发货 '+b.quantity+' · '+stamp(b.time)+' · '+esc(b.evidence)+'</p>'+
        batchReceipts(b).map(r=>'<p>实签 '+r.quantity+' · '+stamp(r.time)+' · '+esc(r.evidence)+'</p>').join('')+(!d.delivery&&batchReceived(b)<b.quantity?button('local-receipt','登记实际签收',{arg:b.code}):'')+'</div>').join('')+
      (!d.delivery&&totals.sent<p.total?button('local-batch','登记一批发货'):''):'')+
    (d.delivery?'<p class="raw">'+esc(d.delivery.evidence)+'</p><time>'+stamp(d.delivery.time)+'</time><div class="actions">'+button('local-reopen','重开验收')+'</div>':
      '<div class="actions local-actions">'+button('deliver','人工确认验收',{primary:true,disabled:stage(d)!=='待交付'})+button('local-follow','记录已回复／安排跟进')+'</div>'+
      (blocked.length?'<p class="muted">'+esc(blocked.join('、'))+'</p>':'')))+'</div>';
}
const localBuckets=['我来处理','我在等谁','等我确认'];
function agendaBucket(label){
  if(/回复待确认|待验收|待复核/.test(label))return '等我确认';
  if(/等回复|待补充|待签收/.test(label))return '我在等谁';
  return '我来处理';
}
export function localAgenda(db,scope='全部',now=Date.now()){
  const old=new Map(todayRows(db,now).map(x=>[x.d.id,x.entries]));
  const day=v=>new Date(v+8*3600000).toISOString().slice(0,10);
  return db.demands.filter(d=>active(d)&&!d.delivery).flatMap(d=>{
    const p=localPlan(d), threads=d.inbox?.threads||{};
    const follow=p.follow?.revision===localRevision(d)?p.follow:null;
    let items=[...(old.get(d.id)||[])];
    if(d.state==='待确认')items.push({label:'待确认',next:'确认来源和目标',page:'collect'});
    for(const t of d.tasks.filter(t=>(!threads[t.id]||threads[t.id].state==='已确认')&&['待处理','执行中'].includes(t.state))){
      items.push({label:threads[t.id]?'回复已确认 · 任务未完':t.state==='待处理'?'待开始':'处理中',
        target:'task-'+t.id,who:t.owner,next:t.state==='待处理'?'打开并启动任务':'记录进展或完成结论'});
    }
    if(stage(d)==='待交付')items.push({label:'待验收',next:'核对目标和凭据',page:'track',target:'local-acceptance'});
    if(d.tasks.length&&p.kind==='实物签收'&&p.total>0){
      const totals=localTotals(d);
      if(totals.sent<p.total)items.push({label:'待发货',next:'登记剩余 '+(p.total-totals.sent)+' 件发货',page:'track',target:'local-acceptance'});
      if(totals.received<totals.sent)items.push({label:'待签收',next:'跟进 '+(totals.sent-totals.received)+' 件实际签收',page:'track',target:'local-acceptance'});
    }
    if(follow){
      const changed=d.events.slice(follow.eventCount??d.events.length).some(e=>['收到同事回复','人工确认部门结论','重新核准对外内容'].includes(e.name));
      const delayed=follow.kind==='延期'&&follow.due&&Date.parse(follow.due)>now;
      items=items.filter(x=>(!x.customer||changed)&&(!delayed||agendaBucket(x.label)==='等我确认'||changed&&x.label.includes('回复已确认')));
      if(follow.due)items.push({label:Date.parse(follow.due)<=now?'跟进到期':'后续跟进',time:follow.due,next:'核对回复或调整跟进',page:'track'});
    }
    items=items.map(x=>{
      const thread=x.task&&threads[x.task];
      const due=thread&&thread.state!=='已确认'?thread.due:null;
      const deadline=due||(x.label.includes('跟进')?x.time:p.due)||'';
      return {...x,deadline,bucket:agendaBucket(x.label)};
    }).filter(x=>{
      if(scope==='逾期')return x.deadline&&Date.parse(x.deadline)<now;
      if(scope==='今天')return !x.deadline||day(Date.parse(x.deadline))===day(now);
      if(scope==='后续')return x.deadline&&day(Date.parse(x.deadline))>day(now);
      return true;
    });
    return items.length?[{d,items}]:[];
  });
}
export function localToday(db,scope='全部',now=Date.now(),bucket=''){
  const groups=localAgenda(db,scope,now);
  const counts=localBuckets.map(name=>'<button type="button" data-action="local-bucket" data-arg="'+name+'" aria-pressed="'+(name===bucket)+'">'+name+' <span class="mono">'+groups.filter(g=>g.items.some(x=>x.bucket===name)).length+'</span></button>').join('');
  const visible=groups.map(({d,items})=>({d,items:items.filter(x=>!bucket||x.bucket===bucket)})).filter(g=>g.items.length);
  const heading='<div class="section-title"><h2>今日待办</h2>'+select('localScope','时间范围',['全部','今天','逾期','后续'],scope)+'</div><div class="actions agenda-tabs" aria-label="待办分类">'+counts+'</div>';
  return '<section class="blocked-overview local-today">'+heading+(visible.length?visible.map(({d,items})=>'<article><h3><span class="mono">'+esc(d.id)+'</span> '+esc(d.title)+'</h3><ul class="inbox-today">'+items.map(x=>{
    const label=(x.deadline&&Date.parse(x.deadline)<now&&!x.label.startsWith('逾期')?'逾期 · ':'')+x.label;
    return '<li>'+badge(x.bucket)+'<span>'+esc(label+' · '+(x.who?x.who+' · ':'')+x.next)+' <time>'+stamp(x.deadline||x.time)+'</time></span>'+
      button('local-locate','打开',{arg:[d.id,x.page||'collab',x.target||(x.customer?'inbox-customer':x.task||'')].join('|')})+'</li>';
  }).join('')+'</ul></article>').join(''):'<p>此范围没有待处理事项。</p>')+'</section>';
}