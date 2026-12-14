import {active,mergedSources,taskBrief,appendEvent} from './domain.js';
export const agentKinds={
  organize:{label:'需求整理',role:'销售',scope:'选中需求的消息摘录、规格与待核项',slot:null},
  product:{label:'产品核对',role:'产品经理',scope:'选中需求的技术与认证确认项',slot:0},
  factory:{label:'工厂／采购协查',role:'工厂',scope:'选中需求的制造、配件与交期确认项',slot:1}
};
const agentLifespan=24*60*60*1000;
const agentCheck=(ok,reason)=>{if(!ok) throw new Error(reason);};
const agentKind=kind=>Object.hasOwn(agentKinds,kind)?agentKinds[kind]:null;
const agentText=(value,label,max)=>{
  agentCheck(typeof value==='string'&&value.trim()&&value.trim().length<=max,label+'须为 1–'+max+' 字');
  return value.trim();
};
export const agentState=d=>d.agent??{runs:[],drafts:{}};
function agentVersion(db,d,kind){
  const family=mergedSources(db,d.id);
  const revision=agentState(d).drafts[kind]?.revision??0;
  return 'v1/'+family.map(member=>member.id+':'+member.events.filter(e=>!e.name.startsWith('Agent · ')).length).join('/')+'/D'+revision;
}
export function agentStale(db,d,run,now=new Date().toISOString()){
  return !active(d)||Date.parse(now)>=Date.parse(run.request.expiresAt)||
    run.request.inputVersion!==agentVersion(db,d,run.request.kind);
}
export function usableAgentDraft(db,d,kind,now=new Date().toISOString()){
  const draft=agentState(d).drafts[kind];
  const origin=agentState(d).runs.find(r=>r.request.requestId===draft?.runId);
  if(!draft||!origin||!active(d)||Date.parse(now)>=Date.parse(origin.request.expiresAt)||
    (origin.request.planRevision??0)!==(d.plan?.revision??0))return null;
  const refs=mergedSources(db,d.id).flatMap(member=>member.sources);
  const same=refs.length===origin.request.sourceRefs.length&&refs.every((s,i)=>{
    const old=origin.request.sourceRefs[i];
    return s.id===old.sourceId&&s.channel===old.channel&&s.externalId===old.externalId;
  });
  return same?draft:null;
}
function agentRequest(db,d,kind,now,id){
  const meta=agentKind(kind);
  const {sources,drafts}=taskBrief(db,d);
  const task=meta.slot===null?null:d.tasks.find(t=>t.role===meta.role);
  const sourceRefs=sources.map(s=>({demandId:s.demandId,sourceId:s.id,channel:s.channel,externalId:s.externalId}));
  return {schema:1,requestId:id,demandId:d.id,kind,role:meta.role,
    taskId:meta.slot===null?null:task?.id??d.id+'-T'+(meta.slot+1),planned:meta.slot!==null&&!task,
    inputVersion:agentVersion(db,d,kind),planRevision:d.plan?.revision??0,scope:meta.scope,sourceRefs,
    payload:meta.slot===null?{title:d.title,excerpts:sources.slice(0,4).map(s=>({sourceId:s.id,text:s.text.slice(0,500)||(s.image?'仅附截图，需人工核读':'')})),
      specs:d.specs,checks:d.checks}:{title:d.title,confirmation:drafts[meta.slot].slice(0,3600)},
    createdAt:now,expiresAt:new Date(Date.parse(now)+agentLifespan).toISOString()};
}
export function transactAgent(db,action,data,now=new Date().toISOString()){
  const next=structuredClone(db);
  const d=next.demands.find(x=>x.id===data.id);
  agentCheck(d&&active(d)&&!d.delivery,'Agent 操作仅适用于当前有效需求');
  const state=d.agent??=agentState(d);
  const event=(name,detail,object)=>appendEvent(d,'Agent · '+name,detail,object,now);
  if(action==='request'){
    const {kind}=data;
    agentCheck(agentKind(kind),'Agent 任务类型无效');
    const existing=state.runs.find(x=>x.request.kind===kind&&!['已采纳','已驳回'].includes(x.state)&&!agentStale(next,d,x,now));
    if(existing) return {db:next,runId:existing.request.requestId};
    const id=d.id+'-A'+String(state.runs.length+1).padStart(2,'0');
    const request=agentRequest(next,d,kind,now,id);
    state.runs.unshift({request,state:'待运行',attempts:0,note:''});
    event('建立请求',agentKind(kind).label+' · '+(request.taskId??d.id),id);
    return {db:next,runId:id};
  }
  if(action==='save-draft'){
    agentCheck(agentKind(data.kind),'草稿角色无效');
    const draft=state.drafts[data.kind];
    agentCheck(draft&&draft.runId===data.runId&&draft.revision===data.revision,'草稿已变更，请重新打开');
    draft.text=agentText(data.text,'草稿',4000);
    draft.revision++;
    draft.updatedAt=now;
    event('编辑建议草稿',agentKind(data.kind).label,draft.runId);
    return {db:next,runId:draft.runId};
  }
  const run=state.runs.find(x=>x.request.requestId===data.runId);
  agentCheck(run&&run.request.demandId===d.id,'找不到该需求的 Agent 请求');
  const request=run.request;
  switch(action){
    case 'receipt': {
      agentCheck(['待运行','模拟失败','待补充'].includes(run.state),'该请求不能重复执行');
      agentCheck(!agentStale(next,d,run,now),'输入已变更或请求已过期，请重新发起');
      const result=data.result;
      agentCheck(validAgentReply(result,run),'模拟回执与当前需求、任务或请求版本不匹配');
      if(run.state==='待补充'&&result.status==='建议返回') agentText(data.note||run.note,'补充说明',500);
      run.attempts++;
      run.note=data.note?agentText(data.note,'补充说明',500):run.note;
      run.result=structuredClone(result);
      run.state=result.status;
      event('模拟'+({模拟失败:'失败',待补充:'待补充',建议返回:'返回建议'})[run.state],'第 '+run.attempts+' 次 · '+(result.error?result.error.code+' · '+result.error.message:result.gaps.join(' / ')||'建议已返回'),request.requestId);
      break;
    }
    case 'accept': {
      agentCheck(run.state==='建议返回','仅可采纳一次已返回的建议');
      agentCheck(!agentStale(next,d,run,now),'输入已变更或请求已过期，请重新发起');
      agentCheck(validAgentReply(run.result,{...run,attempts:run.attempts-1}),'建议回执与当前请求不一致');
      const draft=state.drafts[request.kind];
      agentCheck(!draft||data.replaceRevision===draft.revision,'已有草稿，请先核对并确认替换');
      state.drafts[request.kind]={runId:request.requestId,text:agentText(run.result.suggestion,'建议',4000),revision:(draft?.revision??0)+1,updatedAt:now};
      run.state='已采纳';
      event('人工采纳到草稿',agentKind(request.kind).label,request.requestId);
      break;
    }
    case 'reject':
      agentCheck(['建议返回','模拟失败','待补充','待运行'].includes(run.state),'该请求已经处理');
      run.state='已驳回';
      run.reason=agentText(data.reason,'驳回原因',500);
      event('人工驳回',run.reason,request.requestId);
      break;
    default: throw new Error('未知的 Agent 操作');
  }
  return {db:next,runId:request.requestId};
}
function validAgentReply(result,run){
  const q=run.request;
  return result?.schema===1&&result.mode==='local-simulation'&&result.requestId===q.requestId&&
    result.demandId===q.demandId&&result.kind===q.kind&&result.role===q.role&&result.taskId===q.taskId&&
    result.inputVersion===q.inputVersion&&result.attempt===run.attempts+1&&
    ['模拟失败','待补充','建议返回'].includes(result.status)&&typeof result.suggestion==='string'&&
    Array.isArray(result.basis)&&result.basis.every(id=>q.sourceRefs.some(ref=>ref.sourceId===id))&&
    Array.isArray(result.gaps)&&result.gaps.every(x=>typeof x==='string')&&
    (result.status!=='模拟失败'||typeof result.error?.code==='string'&&typeof result.error?.message==='string')&&
    (result.status!=='建议返回'||Boolean(result.suggestion.trim()));
}
export function validAgentState(value,id){
  if(value===undefined) return true;
  const validPayload=(value,kind)=>typeof value?.title==='string'&&(kind==='organize'?
    Array.isArray(value.excerpts)&&value.excerpts.every(x=>typeof x?.text==='string'&&typeof x.sourceId==='string')&&
    Array.isArray(value.specs)&&Array.isArray(value.checks):typeof value.confirmation==='string');
  const validTime=t=>typeof t==='string'&&Number.isFinite(Date.parse(t));
  if(!Array.isArray(value?.runs)||!value.drafts||typeof value.drafts!=='object'||Array.isArray(value.drafts)) return false;
  if(!value.runs.every(run=>{
    const q=run?.request;
    return q?.schema===1&&q.demandId===id&&typeof q.requestId==='string'&&q.requestId.startsWith(id+'-A')&&
      Boolean(agentKind(q.kind))&&agentKind(q.kind).role===q.role&&(q.taskId===null||typeof q.taskId==='string')&&
      typeof q.scope==='string'&&typeof q.inputVersion==='string'&&validTime(q.createdAt)&&validTime(q.expiresAt)&&
      validPayload(q.payload,q.kind)&&Array.isArray(q.sourceRefs)&&q.sourceRefs.every(ref=>typeof ref?.sourceId==='string')&&
      Number.isSafeInteger(run.attempts)&&run.attempts>=0&&typeof run.note==='string'&&
      ['待运行','模拟失败','待补充','建议返回','已采纳','已驳回'].includes(run.state)&&
      (run.result?validAgentReply(run.result,{...run,attempts:run.attempts-1}):['待运行','已驳回'].includes(run.state));
  })) return false;
  return Object.entries(value.drafts).every(([kind,draft])=>agentKind(kind)&&
    typeof draft?.text==='string'&&validTime(draft.updatedAt)&&Number.isSafeInteger(draft.revision)&&
    value.runs.some(run=>run.request.kind===kind&&run.request.requestId===draft.runId&&run.state==='已采纳'));
}