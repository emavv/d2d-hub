import {channels,devices,statuses,roles,systems} from './domain.js';
import {validAgentState} from './agent-domain.js';
import {validInbox,imageRefValid} from './inbox-domain.js';
import {validLocalPlan,validLocalTemplates,neededTasks} from './local-domain.js';
import {d2dStorage,isDesktop} from './desktop-client.js';
const strings = (obj, keys) => obj && keys.every(k=>typeof obj[k]==='string');
const date = value => typeof value==='string' && Number.isFinite(Date.parse(value));
const list = (value,check) => Array.isArray(value) && value.every(check);
const notes = value => typeof value==='string';
export function decode(raw) {
  const db=JSON.parse(raw);
  if(db?.version!==1 || !validLocalTemplates(db.templates) || !Number.isSafeInteger(db.next) || db.next<1 ||
    !list(db.demands,d=>strings(d,['id','client','title','summary','priority','state']) && /^DMD-\d+$/.test(d.id) &&
      statuses.slice(0,5).includes(d.state) && date(d.created) && date(d.updated) && validAgentState(d.agent,d.id) &&
      (d.state!=='已挂起'||(statuses.slice(0,4).filter(s=>s!=='已挂起').includes(d.beforeHold)&&notes(d.hold))) &&
      list(d.tags,notes) && list(d.checks,notes) && list(d.specs,p=>Array.isArray(p)&&p.length===2&&p.every(notes)) &&
      d.sources?.length>0 && list(d.sources,s=>strings(s,['id','demandId','text','externalId'])&&s.demandId===d.id&&channels.includes(s.channel)&&devices.includes(s.device)&&date(s.received)&&(!s.image||imageRefValid(s.image))) &&
      list(d.events,e=>strings(e,['id','demandId','name','object','detail'])&&e.demandId===d.id&&date(e.time)) &&
      list(d.tasks,t=>strings(t,['id','demandId','role','owner','description','state'])&&t.demandId===d.id&&t.role.trim()&&(t.required===undefined||typeof t.required==='boolean')&&['待处理','执行中','阻塞','已完成'].includes(t.state)&&
        (t.state!=='阻塞'||(date(t.since)&&strings(t,['wait','reason'])))&&(t.state!=='已完成'||notes(t.conclusion))) &&
      d.sync && typeof d.sync==='object' && (!d.tasks.length || (d.state==='已分发'&&d.tasks.length<=24&&new Set(d.tasks.map(t=>t.id)).size===d.tasks.length&&
        systems.every(system=>{const r=d.sync[system];return !r||['待同步','已同步','失败'].includes(r.state)&&Number.isSafeInteger(r.attempts); }))) &&
      (d.state!=='已分发'||d.tasks.length>0) &&
      validLocalPlan(d.plan) && (!d.cancelled||date(d.cancelled.time)&&notes(d.cancelled.reason)) && validInbox(d.inbox,d) && (!d.delivery || (date(d.delivery.time)&&notes(d.delivery.evidence)&&d.tasks.length>0&&neededTasks(d).every(t=>t.state==='已完成')))
    )) throw new Error('备份格式或数据版本无效');
  const records=new Map(db.demands.map(d=>[d.id,d]));
  if(records.size!==db.demands.length || db.demands.some(d=>Number(d.id.slice(4))>=db.next) ||
    !list(db.relations,r=>strings(r,['from','to','type'])&&r.from!==r.to&&records.has(r.from)&&records.has(r.to))) throw new Error('备份中的编号或关联无效');
  for(const d of db.demands) {
    const seen=new Set([d.id]);
    let member=d;
    while(member.merged){
      if(seen.has(member.merged)||!records.has(member.merged)||member.tasks.length) throw new Error('备份中的归并关系无效');
      seen.add(member.merged);
      member=records.get(member.merged);
    }
  }
  return db;
}
export function repository(seed,key='d2d-hub-v1') {
  let storage, raw='';
  let warning='', saveState='ready', corrupt=false;
  let value=seed();
  try {
    storage=d2dStorage();
    const stored=storage.getItem(key);
    raw=stored ?? '';
    if(stored!==null){
      try {value=decode(raw);saveState='saved';}
      catch {corrupt=true;saveState='error';warning='检测到损坏的本地数据，原始内容已保留。当前为只读演示，请恢复备份或确认重置。';}
    }
  } catch {
    saveState='error';
    warning='本地存储读取失败，当前显示演示数据。';
  }
  try {
    if(!isDesktop()){
      storage.setItem(key+'-probe','1');
      storage.removeItem(key+'-probe');
    }
  } catch {
    saveState='error';
    warning+=' 本地存储不可写，刷新会丢失本次修改。';
  }
  function persist(next,replace=false){
    if(corrupt&&!replace) throw new Error('请先恢复数据或确认重置');
    try {
      storage.setItem(key,JSON.stringify(next));
      saveState='saved';
      warning='';
      corrupt=false;
      raw='';
      value=next;
    } catch(error) {
      saveState='error';
      if(isDesktop()){warning=error.message;throw error;}
      if(replace&&corrupt) throw new Error('本地存储不可写，原始数据仍已保留');
      value=next;
      warning='本地存储写入失败，刷新会丢失本次修改。请导出备份。';
    }
  }
  return {get value(){return value;},get warning(){return warning;},get raw(){return raw;},get corrupt(){return corrupt;},
    get saveState(){return saveState;},get saveLabel(){return corrupt?'数据待恢复':({ready:'演示数据',saved:'已保存',error:'未保存'})[saveState];},
    save: persist, reset(){persist(seed(),true);},recover(content){persist(decode(content),true);}};
}