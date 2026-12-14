import {apply,appendEvent,active,mergedSources} from './domain.js';
export const deliveryKinds=['信息答复','文件交接','实物签收'];
export const builtTemplates=[
  {id:'general',name:'通用／个人自办',goal:'',result:'',criteria:'',kind:'信息答复',rows:[{role:'自办',owner:'我',required:true,text:''}]},
  {id:'ev',name:'充电设备外贸',goal:'确认选型和交付条件',result:'分工确认稿',criteria:'技术与供货条件均经确认',kind:'信息答复',rows:[{role:'产品经理',owner:'',required:true,text:'核对技术适用条件和认证范围'},{role:'工厂',owner:'',required:true,text:'核对配置、供货及交期'},{role:'采购',owner:'',required:false,text:'协查配件可供性'}]},
  {id:'event',name:'活动筹备',goal:'完成活动准备与交接',result:'执行清单与场地确认',criteria:'负责人确认执行清单和场地安排',kind:'文件交接',rows:[{role:'统筹',owner:'我',required:true,text:'整理活动执行清单'},{role:'场地方',owner:'',required:false,text:'确认出入场和场地布置'}]}
];
const localCheck=(ok,message)=>{if(!ok)throw Error(message);};
const localText=(v,label)=>{localCheck(typeof v==='string'&&v.trim()&&v.length<=4000,'请填写'+label);return v.trim();};
const localDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export const localPlan=d=>d.plan??{goal:'',result:'',criteria:'',due:'',kind:'信息答复',total:0,batches:[],revision:0};
export const neededTasks=d=>d.tasks.filter(t=>t.required!==false);
export const localBatches=d=>localPlan(d).batches;
export const batchReceipts=b=>b.receipts??(b.receipt?[b.receipt]:[]);
export const batchReceived=b=>batchReceipts(b).reduce((n,r)=>n+r.quantity,0);
export const localTotals=d=>localBatches(d).reduce((r,b)=>({sent:r.sent+b.quantity,received:r.received+batchReceived(b)}),{sent:0,received:0});
export function localDeliveryIssues(d){
  const p=localPlan(d),issues=[];
  if(!d.tasks.length||neededTasks(d).some(t=>t.state!=='已完成'))issues.push('必需任务未完成');
  if(p.kind==='实物签收'&&p.total>0&&localTotals(d).received<p.total)issues.push('实际签收未达总量');
  return issues;
}
export const localRevision=d=>localPlan(d).revision+'/' +d.sources.length;
export function localCommand(db,action,data,now=new Date().toISOString()){
  const next=structuredClone(db);
  if(action==='template'){
    const name=localText(data.name,'模板名称'), rows=localTaskRows(data.rows,false);
    localCheck(deliveryKinds.includes(data.kind),'请选择验收类型');
    next.templates??=[];
    const old=next.templates.find(t=>t.id===data.templateId);
    if(data.templateId)localCheck(old,'模板不存在');
    const value={id:old?.id||'custom-'+String(next.templates.length+1),name,rows,goal:data.goal||'',result:data.result||'',criteria:data.criteria||'',kind:data.kind};
    if(old)Object.assign(old,value);else next.templates.push(value);
    return next;
  }
  const d=next.demands.find(x=>x.id===data.id);
  localCheck(d&&active(d),'请选择有效的主需求');
  const log=(name,note,object=d.id)=>appendEvent(d,name,note,object,now);
  if(action==='reopen'){
    localCheck(d.delivery,'只有已验收的需求可以重开');
    const why=localText(data.reason,'重开理由');
    log('重开已验收需求',why+' · 原凭据：'+d.delivery.evidence);
    delete d.delivery;
    return next;
  }
  localCheck(!d.delivery,'请先重开此需求');
  if(action==='cancel'){
    d.cancelled={time:now,reason:localText(data.reason,'取消理由')};log('取消需求',d.cancelled.reason);return next;
  }
  const hadPlan=Boolean(d.plan);
  const p=d.plan??=localPlan(d);
  if(action==='plan'){
    const title=localText(data.title,'需求标题'), total=data.kind==='实物签收'?Number(data.total||0):0;
    localCheck(deliveryKinds.includes(data.kind)&&Number.isSafeInteger(total)&&total>=0,'请检查验收类型和总量');
    localCheck(!data.due||localDate(data.due),'截止时间无效');
    localCheck(!p.batches.length||data.kind==='实物签收'&&p.total===total,'已有发货记录，不能改验收类型或总量');
    const previous={title:d.title,goal:p.goal,result:p.result,criteria:p.criteria,due:p.due,kind:p.kind,total:p.total};
    const revised={title,goal:data.goal||'',result:data.result||'',criteria:data.criteria||'',due:data.due||'',kind:data.kind,total};
    const material=Object.keys(revised).some(k=>k!=='due'&&revised[k]!==previous[k]);
    d.title=title;Object.assign(p,revised);delete p.title;
    if(material){
      p.revision++;
      if(d.tasks.length){d.inbox??={threads:{}};d.inbox.review={sourceId:d.sources.at(-1).id,time:now};}
    }
    log('更新统一口径','原：'+JSON.stringify(previous)+'；新：'+JSON.stringify(revised));
  }else if(action==='dispatch'){
    localCheck(!d.tasks.length&&!['已挂起'].includes(d.state),'当前不可重复分发或处于挂起状态');
    const rows=localTaskRows(data.rows,true);
    if(d.state==='待确认') apply(next,'collect',{id:d.id},now);
    if(d.state==='已归集') apply(next,'prepare',{id:d.id},now);
    d.tasks=rows.map((t,i)=>({id:d.id+'-T'+(i+1),demandId:d.id,role:t.role,owner:t.owner,required:t.required,description:t.text,state:'待处理'}));
    d.state='已分发';
    d.template=data.templateId||'general';
    const chosen=[...builtTemplates,...(next.templates||[])].find(t=>t.id===d.template);
    if(!hadPlan&&chosen)for(const key of ['goal','result','criteria','kind'])p[key]=chosen[key];
    log('拆解分发',d.tasks.map(t=>t.role+' · '+t.owner).join(' / '));
  }else if(action==='add-task'){
    localCheck(d.tasks.length&&d.tasks.length<24,'请先分发，且一单最多 24 项任务');
    const [t]=localTaskRows([data],true);
    localCheck(t.role!=='采购'||!t.required||!d.inbox?.threads[d.id+'-P1']?.required,'已有必需采购协查，请复用原事项或将新增任务设为可选');
    const taskId=d.id+'-T'+(d.tasks.length+1);
    d.tasks.push({id:taskId,demandId:d.id,role:t.role,owner:t.owner,description:t.text,required:t.required,state:'待处理'});
    log('追加协作者',t.role+' · '+t.owner,taskId);
  }else if(action==='batch'){
    const code=localText(data.code,'批次编号'),quantity=Number(data.quantity);
    localCheck(p.kind==='实物签收'&&p.total>0,'请先设置实物总量');
    localCheck(Number.isSafeInteger(quantity)&&quantity>0&&localTotals(d).sent+quantity<=p.total,'发货数量超额或无效');
    localCheck(!p.batches.some(b=>b.code===code)&&localDate(data.time),'批次已存在或发货日期无效');
    p.batches.push({code,quantity,time:data.time,evidence:localText(data.evidence,'发货凭据')});
    log('登记批次发货',code+' · '+quantity);
  }else if(action==='receipt'){
    const b=p.batches.find(x=>x.code===data.code),quantity=Number(data.quantity);
    const evidence=localText(data.evidence,'签收凭据');
    localCheck(b&&Number.isSafeInteger(quantity)&&quantity>0&&batchReceived(b)+quantity<=b.quantity&&localDate(data.time)&&Date.parse(data.time)>=Date.parse(b.time),'签收超过本批发货量，或日期无效');
    localCheck(!p.batches.some(batch=>batchReceipts(batch).some(r=>r.evidence===evidence)),'签收凭据已登记');
    b.receipts=[...batchReceipts(b),{quantity,time:data.time,evidence}];
    delete b.receipt;
    log('登记实际签收',b.code+' · '+quantity+' · '+evidence);
  }else if(action==='return'){
    const task=d.tasks.find(t=>t.id===data.taskId);
    localCheck(task,'请选择本单需要重做的任务');
    const reason=localText(data.reason,'退回理由');
    log('退回任务补充',reason+(task.conclusion?' · 原结论：'+task.conclusion:''),task.id);
    task.state='待处理';
    delete task.conclusion;delete task.since;delete task.wait;delete task.reason;
    p.revision++;
    if(d.inbox?.threads[task.id]?.state==='已确认'){
      const t=d.inbox.threads[task.id];t.state='待补充';t.more=reason;
    }
  }else if(action==='follow'){
    localCheck(!data.due||localDate(data.due),'跟进时间无效');
    const note=localText(data.reason,'回复或改期记录');
    p.follow={due:data.due||'',note,time:now,kind:data.kind==='延期'?'延期':'已回复',revision:localRevision(d),eventCount:d.events.length};
    log(p.follow.kind,note+(p.follow.due?' · 下次 '+p.follow.due:''));
  }else if(action==='task-draft'){
    const task=d.tasks.find(t=>t.id===data.taskId);
    localCheck(task&&task.state!=='已完成'&&data.version===localRevision(d)&&task.description===data.previous,'任务、原分工或需求版本已变化');
    task.description=localText(data.text,'分工稿');
    log('人工采纳本地模拟分工',task.description,task.id);
  }else throw Error('未知的本地工作项操作');
  return next;
}
export function localTaskRows(rows,fill){
  localCheck(Array.isArray(rows)&&rows.length>0&&rows.length<=24,'需要 1 至 24 项协作任务');
  return rows.map(r=>({
    role:localText(r.role,'角色'),owner:fill?localText(r.owner||'我','负责人'):String(r.owner||''),
    required:r.required!==false,text:fill?localText(r.text,'要求的结果'):String(r.text||'')
  }));
}
export function genericDraft(db,d,t){
  const refs=mergedSources(db,d.id).flatMap(x=>x.sources);
  const p=localPlan(d);
  return [d.id+' ｜ '+t.role+' · '+t.owner,'任务：'+t.description,
    p.goal?'目标：'+p.goal:'',p.result?'要求结果：'+p.result:'',p.criteria?'验收：'+p.criteria:'',
    '依据来源：'+refs.map(s=>s.id).join('、'),'请列出已确认事项、依据及尚需补充的信息。'].filter(Boolean).join('\n');
}
export function validLocalPlan(p){
  if(p===undefined)return true;
  return p&&deliveryKinds.includes(p.kind)&&['goal','result','criteria','due'].every(k=>typeof p[k]==='string')&&(!p.due||localDate(p.due))&&
    Number.isSafeInteger(p.revision)&&p.revision>=0&&Number.isSafeInteger(p.total)&&p.total>=0&&Array.isArray(p.batches)&&
    new Set(p.batches.map(b=>b?.code)).size===p.batches.length&&p.batches.every(b=>typeof b?.code==='string'&&typeof b.evidence==='string'&&localDate(b.time)&&Number.isSafeInteger(b.quantity)&&b.quantity>0&&
      (b.receipts===undefined||Array.isArray(b.receipts))&&batchReceipts(b).every(r=>Number.isSafeInteger(r?.quantity)&&r.quantity>0&&localDate(r.time)&&typeof r.evidence==='string')&&batchReceived(b)<=b.quantity)&&
    p.batches.reduce((n,b)=>n+b.quantity,0)<=p.total&&(!p.follow||['已回复','延期'].includes(p.follow.kind)&&typeof p.follow.note==='string'&&localDate(p.follow.time)&&(!p.follow.due||localDate(p.follow.due)));
}
export function validLocalTemplates(items){
  if(items===undefined)return true;
  return Array.isArray(items)&&items.every(t=>typeof t?.id==='string'&&typeof t.name==='string'&&deliveryKinds.includes(t.kind)&&
    ['goal','result','criteria'].every(k=>typeof t[k]==='string')&&Array.isArray(t.rows)&&t.rows.length>0&&t.rows.length<=24&&
    t.rows.every(r=>typeof r?.role==='string'&&typeof r.owner==='string'&&typeof r.text==='string'&&typeof r.required==='boolean'));
}