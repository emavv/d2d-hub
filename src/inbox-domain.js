import {active,appendEvent,channels,devices,duplicateSource} from './domain.js';
export const inboxData=d=>d.inbox??{threads:{}};
export const inboxDate=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
export const imageRefValid=r=>typeof r?.id==='string'&&/^IMG-[a-f\d-]{36}$/.test(r.id)&&Number.isInteger(r.size)&&r.size>0&&r.size<=350000;
export const inboxBlockers=d=>[inboxData(d).review?'有客户变更待复核':'',...Object.values(inboxData(d).threads).filter(t=>t.required&&t.state!=='已确认').map(t=>t.role+'事项未确认')].filter(Boolean);
const guardInbox=(ok,msg)=>{if(!ok)throw Error(msg);};
const inboxText=(s,label)=>{guardInbox(typeof s==='string'&&s.trim()&&s.length<=4000,'请填写'+label+'（最多 4000 字）');return s.trim();};
export function inboxCommand(db,action,data,now=new Date().toISOString()){
  const next=structuredClone(db), d=next.demands.find(x=>x.id===data.id);
  guardInbox(d&&active(d)&&!d.delivery,'请选择尚未交付的有效主需求');
  const box=d.inbox??=inboxData(d);
  const log=(name,detail,object=d.id)=>appendEvent(d,name,detail,object,now);
  if(action==='append'){
    const text=data.text?.trim()||'';
    guardInbox(!data.image||imageRefValid(data.image),'截图引用无效');
    guardInbox((text||imageRefValid(data.image))&&text.length<=4000,'请填写客户原话或添加截图');
    guardInbox(channels.includes(data.channel)&&devices.includes(data.device)&&inboxDate(data.time),'来源渠道、设备或时间无效');
    const duplicate=duplicateSource(next,data.channel,data.externalId);
    guardInbox(!duplicate,'来源与消息号已记录在 '+duplicate?.id);
    const s={id:d.id+'-S'+(d.sources.length+1),demandId:d.id,text,channel:data.channel,device:data.device,received:data.time,externalId:data.externalId?.trim()||''};
    if(data.image)s.image=data.image;
    d.sources.push(s);
    log('追加客户来源',s.channel+' · '+(s.image?'截图':'原话'),s.id);
    if(d.tasks.length){box.review={sourceId:s.id,time:now};log('客户变更待复核','人工复核后才可交付',s.id);}
    return next;
  }
  if(action==='metadata'){
    const s=d.sources.find(s=>s.id===data.sourceId);
    guardInbox(s&&channels.includes(data.channel),'来源或渠道无效');
    guardInbox(!duplicateSource(next,data.channel,s.externalId,s.id),'该渠道与消息号已归档，请回查来源');
    s.channel=data.channel;
    if(data.client?.trim())d.client=data.client.trim();
    log('补充客户与渠道',d.client+' · '+s.channel,s.id);
    return next;
  }
  if(action==='review'){
    guardInbox(box.review,'当前没有待复核的变更');
    log('人工复核客户变更',inboxText(data.text,'复核结论'),box.review.sourceId);
    delete box.review;return next;
  }
  guardInbox(d.tasks.length>0,'请先安排处理任务');
  if(action==='thread'){
    const task=d.tasks.find(t=>t.id===data.taskId);
    guardInbox(task||data.taskId===d.id+'-P1','事项不属于当前需求');
    guardInbox(!Object.hasOwn(box.threads,data.taskId),'该事项已存在');
    guardInbox(task||!d.tasks.some(t=>t.role==='采购'),'已有采购任务，请在该任务下登记回复事项');
    guardInbox(inboxDate(data.due),'请填写截止时间');
    const owner=task?.owner||inboxText(data.owner,'采购负责人'),role=task?.role||'采购';
    const required=task?task.required!==false:data.required===true;
    box.threads[data.taskId]={id:data.taskId,role,owner,due:data.due,text:inboxText(data.text?.trim()||task?.description,'确认事项'),required,state:'待发出',sent:[],replies:[]};
    log('建立部门协查',role+' · '+owner+' · '+(required?'必需':'可选'),data.taskId);return next;
  }
  const t=Object.hasOwn(box.threads,data.taskId)&&box.threads[data.taskId];
  guardInbox(t,'该事项不属于当前需求');
  if(action==='public'){
    guardInbox(t.state==='已确认'&&!box.review,'请先确认部门结论并复核客户变更');
    t.publicText=data.publicText?.trim()?redactContact(inboxText(data.publicText,'可对外内容')):'';
    t.publicRevision=d.sources.length;t.publicPlanRevision=d.plan?.revision||0;
    log('重新核准对外内容',t.publicText||'撤回对外许可',t.id);
    return next;
  }
  guardInbox(t.state!=='已确认','该事项已经确认');
  if(action==='sent'){
    guardInbox(inboxDate(data.time)&&['待发出','待补充','等回复'].includes(t.state),'请核对发出时间及当前状态');
    t.sent.push(data.time);t.state='等回复';log('人工登记发出',t.role+' · '+data.time,t.id);
  }else if(action==='reply'){
    guardInbox(inboxDate(data.time),'请填写实际收到时间');
    const reply={text:inboxText(data.text,'同事回复'),source:inboxText(data.source,'回复来源'),time:data.time,version:d.sources.length+'/'+(d.plan?.revision||0)};
    t.replies.push(reply);t.state='回复待确认';log('收到同事回复',reply.source+' · '+reply.time+' · '+reply.text,t.id);
  }else if(action==='confirm'||action==='more'){
    guardInbox(t.state==='回复待确认','请先登记同事回复');
    const text=inboxText(data.text,action==='more'?'待补充事项':'确认结论');
    const last=t.replies.at(-1);
    const version=d.sources.length+'/'+(d.plan?.revision||0);
    const receivedIndex=d.events.findLastIndex(e=>e.object===t.id&&e.name==='收到同事回复');
    const changedSinceLegacy=receivedIndex>=0&&d.events.slice(receivedIndex+1).some(e=>e.name==='客户变更待复核'||e.name==='更新统一口径');
    guardInbox(last?.version?last.version===version:!changedSinceLegacy,'需求已变更，请先登记针对当前要求的回复');
    if(action==='more'){t.state='待补充';t.more=text;log('同事回复待补充',text,t.id);}
    else{
      t.state='已确认';t.conclusion=text;
      if(t.publicText)log('留存原对外许可',t.publicText,t.id);
      delete t.publicText;
      if(data.publicText?.trim()){
        t.publicText=redactContact(inboxText(data.publicText,'可对外内容'));
        t.publicRevision=d.sources.length;t.publicPlanRevision=d.plan?.revision||0;
      }
      log('人工确认部门结论',text,t.id);
    }
  }else throw Error('未知收件箱操作');
  return next;
}
export function redactContact(text){
  return text.split('\n').filter(line=>!/(联系方式|客户电话|手机号码|微信号|WhatsApp|WeChat|telephone|phone number)/i.test(line)).join('\n')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[联系方式已省略]')
    .replace(/(?<!\w)\+?\d(?:[ ()-]*\d){8,14}(?!\d)/g,'[联系方式已省略]');
}
export function departmentDraft(d,t){
  const lead=({产品经理:'请核对技术适用条件及文件覆盖，列明依据。',工厂:'请核对可供配置、样件及出厂条件。',采购:'请确认供方、可供配件与样件窗口，注明已确认和待回项。'})[t.role]||'请回复结果、依据及需要补充的事项。';
  return redactContact('【'+d.id+'｜'+t.role+'】\n'+d.title+'\n'+lead+'\n'+t.text+(t.more?'\n补充确认：'+t.more:''));
}
export function customerDraft(d){
  const facts=Object.values(inboxData(d).threads).filter(t=>t.state==='已确认'&&t.publicText&&t.publicRevision===d.sources.length&&(t.publicPlanRevision||0)===(d.plan?.revision||0)).map(t=>t.publicText);
  return facts.length&&!inboxBlockers(d).length?'您好，关于 '+d.id+'，目前已确认的信息如下：\n\n'+facts.map(x=>'• '+x).join('\n')+'\n\n谢谢。':'';
}
export function todayRows(db,now=Date.now()){
  return db.demands.filter(d=>active(d)&&!d.delivery).flatMap(d=>{
    const box=inboxData(d);
    const entries=Object.values(box.threads).filter(t=>t.state!=='已确认').map(t=>({
      label:(Date.parse(t.due)<now?'逾期 · ':'')+t.state,task:t.id,who:t.owner,time:t.due,
      next:({待发出:'整理短稿或登记发出',等回复:'跟进同事回复',待补充:'补发确认事项',回复待确认:'审核回复并确认结论'})[t.state]
    }));
    if(['已归集','待拆解'].includes(d.state))entries.push({label:'待分发',time:d.updated,next:'确认自行处理或分工'});
    if(box.review)entries.unshift({label:'客户变更待复核',time:box.review.time,next:'核对最新原话与影响'});
    for(const t of d.tasks.filter(t=>t.state==='阻塞'&&(!box.threads[t.id]||box.threads[t.id].state==='已确认')))entries.push({label:'等回复',task:t.id,who:t.wait,time:t.since,next:t.reason});
    if(customerDraft(d))entries.push({label:'可以回客户',time:d.updated,next:'整理客户回复草稿',customer:true});
    return entries.length?[{d,entries}]:[];
  });
}
export function validInbox(value,d){
  if(value===undefined)return true;
  const threads=value?.threads;
  if(!threads||typeof threads!=='object'||Array.isArray(threads))return false;
  if(value.review&&(!inboxDate(value.review.time)||!d.sources.some(s=>s.id===value.review.sourceId)))return false;
  return Object.entries(threads).every(([id,t])=>id===t?.id&&(d.tasks.some(task=>task.id===id&&task.role===t.role)||id===d.id+'-P1'&&t.role==='采购')&&
    typeof t.owner==='string'&&typeof t.text==='string'&&typeof t.required==='boolean'&&inboxDate(t.due)&&
    ['待发出','等回复','待补充','回复待确认','已确认'].includes(t.state)&&Array.isArray(t.sent)&&t.sent.every(inboxDate)&&
    Array.isArray(t.replies)&&t.replies.every(r=>typeof r?.text==='string'&&typeof r.source==='string'&&inboxDate(r.time))&&
    ['more','conclusion','publicText'].every(k=>t[k]===undefined||typeof t[k]==='string'));
}