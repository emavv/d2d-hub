import {imageRefValid,inboxBlockers} from './inbox-domain.js';
import {localDeliveryIssues} from './local-domain.js';
export const channels = ['Alibaba','Email','Facebook','X','手工','待补渠道','企微','会议','电话'];
export const devices = ['电脑','手机','平板'];
export const roles = ['产品经理','工厂'];
export const systems = ['ERP','CRM'];
export const statuses = ['待确认','已归集','已挂起','待拆解','已分发','噪声','已归并','已取消'];
const requireThat = (condition, message) => { if (!condition) throw new Error(message); };
const required = (value, label) => {
  requireThat(typeof value === 'string' && value.trim(), '请填写'+label);
  return value.trim();
};
export const active = d => !d.noise && !d.merged && !d.cancelled;
export const status = d => d.cancelled ? '已取消' : d.merged ? '已归并' : d.noise ? '噪声' : d.state;
export const stage = d => d.delivery ? '已交付客户' : !d.tasks.length ? '需求接入' :
  !localDeliveryIssues(d).length && !inboxBlockers(d).length ? '待交付' :
  d.tasks.some(t => t.state !== '待处理') ? '生产／执行' : '拆解分发';
export const duration = (from, to = new Date().toISOString()) => {
  const minutes = Math.max(0, Math.floor((Date.parse(to)-Date.parse(from))/60000));
  return Math.floor(minutes/60)+' 小时 '+minutes%60+' 分钟';
};
export function duplicateSource(db,channel,externalId,except){
  const key=externalId?.trim();
  return key?db.demands.find(d=>d.sources.some(s=>s.id!==except&&s.channel===channel&&s.externalId.trim()===key)):null;
}
export function appendEvent(target,name,detail,object,now){
  target.updated=now;
  target.events.push({id:target.id+'-E'+(target.events.length+1),demandId:target.id,time:now,name,object,detail});
}
export function apply(db, action, data = {}, now = new Date().toISOString()) {
  const records = db.demands;
  const d = records.find(r => r.id === data.id);
  const record=(target,name,detail='',object=target.id)=>appendEvent(target,name,detail,object,now);
  if (action === 'create') {
    const {channel, device, externalId} = data;
    requireThat(channels.includes(channel) && devices.includes(device), '请选择有效渠道和设备');
    const previous = duplicateSource(db,channel,externalId);
    if (previous) return previous.id;
    requireThat(Boolean(data.text?.trim())||imageRefValid(data.image),'请填写客户原话或添加截图');
    requireThat(!data.image||imageRefValid(data.image),'截图引用无效');
    const id = 'DMD-'+String(db.next++).padStart(4,'0');
    const demand = {id, client:data.client?.trim()||'待补客户', title:data.title?.trim()||data.text?.trim().split('\n')[0].slice(0,45)||'截图询盘 '+id,
      summary:data.summary?.trim() || '', priority:data.priority === '高' ? '高' : '普通',
      tags:[], specs:data.specs || [], checks:data.checks || [], state:'待确认', created:now,
      sources:[{id:id+'-S1',demandId:id,channel,device,text:data.text||'',...(data.image?{image:data.image}:{}),received:data.received || now,externalId:externalId?.trim() || ''}],
      tasks:[], sync:{}, events:[]};
    records.unshift(demand);
    record(demand,'需求接入',channel+' · '+device);
    return id;
  }
  requireThat(d, '找不到该需求');
  const editable = active(d) && !d.tasks.length;
  const target = records.find(r => r.id === data.target);
  const t = d.tasks.find(task => data.taskId?task.id===data.taskId:task.role===data.role);
  if(['assign','start','block','unblock','complete'].includes(action))requireThat(active(d)&&!d.delivery,'请先重开或选择有效需求');
  switch (action) {
    case 'collect':
      requireThat(editable && d.state === '待确认','当前需求无法归集');
      d.state = '已归集'; record(d,'确认归集'); break;
    case 'prepare':
      requireThat(editable && d.state === '已归集','请先归集需求');
      d.state = '待拆解'; record(d,'进入待拆解'); break;
    case 'hold':
      requireThat(editable && d.state !== '已挂起','当前需求无法挂起');
      d.beforeHold = d.state; d.hold = required(data.reason,'挂起原因');
      d.state = '已挂起'; record(d,'挂起',d.hold); break;
    case 'resume':
      requireThat(editable && d.state === '已挂起','需求未挂起');
      d.state = d.beforeHold; record(d,'恢复挂起',d.state);
      delete d.beforeHold; delete d.hold; break;
    case 'noise':
      requireThat(editable,'仅未分发的有效需求可去噪');
      d.noise = true; record(d,'移入噪声',required(data.reason,'去噪原因')); break;
    case 'restore':
      requireThat(d.noise,'该需求不在噪声中');
      d.noise = false; record(d,'恢复噪声',d.state); break;
    case 'tag': {
      requireThat(active(d),'请选择有效主需求');
      const tag = required(data.tag,'标签');
      requireThat(!d.tags.includes(tag),'标签已存在');
      d.tags.push(tag); record(d,'添加标签',tag); break;
    }
    case 'untag': {
      requireThat(active(d) && d.tags.includes(data.tag),'该标签已移除或需求已归档');
      d.tags = d.tags.filter(tag => tag !== data.tag);
      record(d,'移除标签',data.tag); break;
    }
    case 'relate':
      requireThat(active(d) && target && active(target) && target !== d,'请选择另一条有效需求');
      requireThat(!db.relations.some(r => [r.from,r.to].includes(d.id) && [r.from,r.to].includes(target.id)),'关联已存在');
      db.relations.push({from:d.id,to:target.id,type:'相关项目'});
      record(d,'关联需求',target.title,target.id); record(target,'关联需求',d.title,d.id); break;
    case 'merge':
      requireThat(editable && target && active(target) && !target.tasks.length && target !== d,'请选择另一条未分发的主需求');
      d.merged = target.id;
      target.tags = [...new Set([...target.tags,...d.tags])];
      record(d,'归并为从需求','原文、标签与历史仍可追溯',target.id);
      record(target,'接收归并来源',d.title,d.id); break;
    case 'dispatch': {
      requireThat(editable && ['已归集','待拆解'].includes(d.state),'请先归集并解除挂起，且仅可分发一次');
      const tasks = roles.map((role,i) => ({
        id:d.id+'-T'+(i+1), demandId:d.id, role, state:'待处理',
        owner:required(data['owner'+i],role+'负责人'), description:required(data['description'+i],role+'任务说明')
      }));
      if (d.state === '已归集') record(d,'进入待拆解');
      d.tasks = tasks;
      d.sync = Object.fromEntries(systems.map(system => [system,{state:'待同步',attempts:0}]));
      d.state = '已分发'; record(d,'拆解分发',tasks.map(x=>x.role+' · '+x.owner).join(' / ')); break;
    }
    case 'assign':
      requireThat(t && t.state !== '已完成','已完成任务无法改派');
      t.owner = required(data.owner,'负责人'); record(d,'更新指派',t.owner,t.id); break;
    case 'start':
      requireThat(t?.state === '待处理','任务尚不可启动');
      t.state = '执行中'; record(d,'启动任务',t.role,t.id); break;
    case 'block':
      requireThat(t?.state === '执行中','仅执行中任务可阻塞');
      t.wait = required(data.wait,'等待对象'); t.reason = required(data.reason,'阻塞原因');
      t.since = now; t.state = '阻塞'; record(d,'登记阻塞',t.wait+' · '+t.reason,t.id); break;
    case 'unblock':
      requireThat(t?.state === '阻塞','任务未阻塞');
      t.state = '执行中'; record(d,'解除阻塞',t.wait+' · '+t.reason+' · '+duration(t.since,now),t.id);
      delete t.wait; delete t.reason; delete t.since; break;
    case 'complete':
      requireThat(t?.state === '执行中','请先启动或解除阻塞');
      t.conclusion = required(data.conclusion,'实际结论'); t.state = '已完成';
      record(d,'任务完成',t.conclusion,t.id);
      if (stage(d) === '待交付') record(d,'进入待交付');
      break;
    case 'sync': {
      const sync = systems.includes(data.system) && d.sync[data.system];
      requireThat(sync && sync.state !== '已同步','该同步目标不可操作');
      requireThat(typeof data.ok === 'boolean','同步结果无效');
      if (sync.attempts) record(d,'重试同步','第 '+(sync.attempts+1)+' 次尝试',data.system);
      sync.attempts++; sync.last = now;
      sync.state = data.ok ? '已同步' : '失败';
      sync.error = data.ok ? '' : '模拟接口暂不可用';
      sync.receipt = data.ok ? 'SIM-'+data.system+'-'+d.id+'-'+sync.attempts : '';
      record(d,data.ok?'模拟同步成功':'模拟同步失败',sync.receipt || sync.error,data.system); break;
    }
    case 'deliver':
      requireThat(active(d),'已取消或归档的需求不可验收');
      requireThat(!localDeliveryIssues(d).length,localDeliveryIssues(d).join('；')+'，必需任务均完成后才可登记');
      requireThat(!inboxBlockers(d).length,inboxBlockers(d).join('；'));
      requireThat(stage(d) === '待交付','必需任务均完成后才可登记，且仅可确认一次');
      d.delivery = {demandId:d.id, evidence:required(data.evidence,'交付说明或凭据'), time:now};
      record(d,'已交付客户',d.delivery.evidence); break;
    default: throw new Error('未知操作');
  }
  return action === 'merge' ? target.id : d.id;
}
export function command(db, action, data, now) {
  const next = structuredClone(db);
  return {db:next,id:apply(next,action,data,now)};
}
const sourceIndex=new WeakMap();
export function mergedSources(db,id) {
  // Published snapshots are immutable. Domain commands edit a fresh clone.
  let index=sourceIndex.get(db);
  if(!index||index.size!==db.demands.length){
    const rows=new Map(), children=new Map();
    for(const d of db.demands){rows.set(d.id,d);if(d.merged){if(!children.has(d.merged))children.set(d.merged,[]);children.get(d.merged).push(d);}}
    index={rows,children,size:db.demands.length};sourceIndex.set(db,index);
  }
  const family=[index.rows.get(id)].filter(Boolean);
  for(const member of family)family.push(...(index.children.get(member.id)||[]));
  return family;
}
export function sourceMatches(db,d,query) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  return mergedSources(db,d.id).flatMap(member => member.sources.filter(s =>
    [member.id, member.client, member.title, member.summary, ...member.tags,
      s.id, s.externalId, s.channel, s.text].some(value => String(value ?? '').toLowerCase().includes(term))
  ));
}
const productTerms = /技术|兼容|适用|合规|认证|文件|证书|\bDoC\b|\bIEC\b|限流|漏电|温度|监测|阈值|接地|协议|试验|报告|防护|负载|功率|电流|载流|电压|接口|接线|识别|离线|导出|RFID|CEE|Type J|Type 2/i;
const factoryTerms = /制造|排产|产能|可供|供期|交期|报价|交付|起订|库存|样[品件机]|备货|出库|包装|随箱|套装|到料|数量|标签|标记|外径|线径|配件|供货|价格|采购|^转接头[：:]|^电源输入[：:]/i;
export function taskBrief(db,demand) {
  const family=mergedSources(db,demand.id);
  const groups=[[],[]];
  for(const member of family){
    const points=[...member.specs.map(([name,value])=>name+'：'+value),...member.checks];
    for(const point of points){
      const technical=productTerms.test(point);
      const supply=factoryTerms.test(point);
      const prefix=member===demand?'':'['+member.id+'] ';
      if(technical||!supply) groups[0].push(prefix+point);
      if(supply||!technical) groups[1].push(prefix+point);
    }
  }
  const sources=family.flatMap(member=>member.sources);
  const instructions=[
    '请复核技术兼容、接口与保护条件，注明认证文件的适用范围及仍需补充的证据。',
    '请确认可制造或可供的配置、配件及随箱清单，回复样件可用性、分档报价和预计交期。'
  ];
  return {sources,drafts:groups.map((points,i)=>{
    const basis=points.length?points.map(point=>'• '+point).join('\n'):
      sources.slice(0,2).map(s=>'• ['+s.id+'] '+(s.text.slice(0,350)||(s.image?'仅附截图，需人工核读':''))+(s.text.length>350?'…':'')).join('\n');
    return [demand.id+' · '+demand.title,instructions[i],points.length?'本角色确认项':'原话摘录（完整内容见客户要求）',basis].join('\n');
  })};
}
export const collectionStates = ['待确认','已归集','已挂起','待拆解'];
export function stats(db) {
  const valid = db.demands.filter(active);
  const collecting = valid.filter(d=>!d.tasks.length);
  const blocked = valid.filter(d=>d.tasks.some(t=>t.state==='阻塞'));
  return {valid, collecting, blocked, blockedTasks:blocked.flatMap(d=>d.tasks.filter(t=>t.state==='阻塞')).length,
    failed:valid.filter(d=>Object.values(d.sync).some(s=>s.state==='失败')),
    ready:valid.filter(d=>stage(d)==='待交付'), delivered:valid.filter(d=>d.delivery)};
}