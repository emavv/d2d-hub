import test from 'node:test';
import assert from 'node:assert/strict';
import {command,duplicateSource,stage} from '../src/domain.js';
import {localCommand,localTotals} from '../src/local-domain.js';
import {inboxCommand,customerDraft} from '../src/inbox-domain.js';
import {localAgenda,localToday,localSummary} from '../src/local-view.js';
import {parseLocalTable,inspectLocalImport,localExampleCSV} from '../src/local-io.js';
const at='2030-04-12T06:00:00.000Z',id='DMD-0001';
function fixture(){
  let state={version:1,next:1,demands:[],relations:[]};
  const f={get db(){return state;},get d(){return state.demands.find(x=>x.id===id);},
    core(a,x={}){return (state=command(state,a,{id,...x},at).db);},
    local(a,x={}){state=localCommand(state,a,{id,...x},at);},
    reply(a,x={}){state=inboxCommand(state,a,{id,...x},at);},
    tasks(rows){f.local('dispatch',{rows});},
    finish(taskId=id+'-T1'){f.core('start',{taskId});f.core('complete',{taskId,conclusion:'人工完成'});}};
  f.core('create',{text:'请核对资料',channel:'会议',externalId:'MEET-1',device:'电脑'});
  return f;
}
const jobs=[{role:'协调',owner:'我',required:true,text:'核对资料'},{role:'协调',owner:'林同事',required:false,text:'辅助核对'}];
test('手录和追加都按渠道与消息号去重，跨渠道及归并来源仍可追溯',()=>{
 const f=fixture(), before=JSON.stringify(f.db);
 assert.equal(duplicateSource(f.db,'会议',' MEET-1 ').id,id);
 f.core('create',{channel:'会议',device:'手机',text:'同一来源',externalId:' MEET-1 '});
 assert.equal(JSON.stringify(f.db),before);
 assert.throws(()=>f.reply('append',{channel:'会议',device:'手机',text:'同一来源',externalId:' MEET-1 ',time:at}),/已记录/);
 f.reply('append',{channel:'企微',device:'手机',text:'新来源',externalId:'MEET-1',time:at});
 f.core('create',{channel:'电话',device:'电脑',text:'补充话音'});
 f.core('merge',{id:'DMD-0002',target:id});
 assert.match(localSummary(f.d,f.db),/3 条（原始消息/);
});
test('同角色可选回复事项仍可选，回复确认后的工作保持在待办',()=>{
 const f=fixture();f.tasks(jobs);
 const taskId=id+'-T2';
 f.reply('thread',{taskId,due:at,text:'归档',required:true});
 assert.equal(f.d.inbox.threads[taskId].required,false);
 f.reply('reply',{taskId,time:at,source:'会议',text:'已确认'});
 f.reply('confirm',{taskId,text:'回复核验完成'});
 const items=localAgenda(f.db,'全部',Date.parse(at)+60000)[0].items;
 assert.ok(items.some(x=>x.label==='回复已确认 · 任务未完'&&x.target==='task-'+taskId));
 assert.equal(localAgenda(f.db,'逾期',Date.parse(at)+60000).length,0);
 assert.match(localToday(f.db,'全部',Date.parse(at),'我来处理'),/我来处理 <span class="mono">1/);
 f.finish();assert.equal(stage(f.d),'待交付');
});
test('延期后新回复和复核仍可定位，旧对外许可不会从空白确认恢复',()=>{
 const f=fixture();f.tasks(jobs);const taskId=id+'-T1';
 f.reply('thread',{taskId,due:at,text:'确认'});
 f.local('follow',{kind:'延期',due:'2030-04-15T06:00:00.000Z',reason:'等待通知'});
 f.reply('reply',{taskId,time:at,source:'会议',text:'初稿'});
 let items=localAgenda(f.db,'全部',Date.parse(at))[0].items;
 assert.ok(items.some(x=>x.bucket==='等我确认'));
 f.local('plan',{title:'新增验证',criteria:'不同口径',kind:'信息答复'});
 items=localAgenda(f.db,'全部',Date.parse(at))[0].items;
 assert.ok(items.some(x=>x.label.includes('待复核')));
 assert.throws(()=>f.reply('confirm',{taskId,text:'旧要求的确认'}),/当前要求/);
 f.reply('review',{text:'已复核要求改动'});
 f.reply('reply',{taskId,time:at,source:'会议',text:'新答复'});
 f.reply('confirm',{taskId,text:'内部核实',publicText:'允许对外的新答复'});
 assert.match(customerDraft(f.d),/允许对外/);
 f.local('return',{taskId,reason:'再核'});
 f.reply('reply',{taskId,time:at,source:'会议',text:'另外记录'});
 f.reply('confirm',{taskId,text:'仅内部'});
 assert.equal(customerDraft(f.d),'');
});
test('一批十件先签到六，待签仍在，重复凭证被拦，四件补齐方可验收',()=>{
 const f=fixture();f.local('plan',{title:'移交资料',kind:'实物签收',total:10});f.tasks(jobs.slice(0,1));f.finish();
 assert.equal(localAgenda(f.db)[0].items.some(x=>x.label==='待发货'),true);
 f.local('batch',{code:'一批',quantity:10,time:at,evidence:'交接单 A'});
 f.local('receipt',{code:'一批',quantity:6,time:at,evidence:'实到六'});
 assert.ok(localAgenda(f.db)[0].items.some(x=>x.label==='待签收'&&x.next.includes('4 件')));
 assert.throws(()=>f.core('deliver',{evidence:'验收'}),/未达总量/);
 assert.throws(()=>f.local('receipt',{code:'一批',quantity:4,time:at,evidence:'实到六'}),/已登记/);
 f.local('receipt',{code:'一批',quantity:4,time:at,evidence:'实到四'});
 assert.equal(localTotals(f.d).received,10);
 f.core('deliver',{evidence:'实到十'});
 assert.throws(()=>f.core('assign',{taskId:id+'-T1',owner:'另一人'}),/重开/);
});
test('挂起、取消和既有采购事项守卫，未设期限不算逾期',()=>{
 const f=fixture();f.core('hold',{reason:'等待'});
 assert.throws(()=>f.tasks(jobs),/挂起/);
 f.core('resume');
 f.tasks([{...jobs[0],role:'采购'}]);
 assert.throws(()=>f.reply('thread',{taskId:id+'-P1',owner:'同事',due:at,text:'确认'}),/已有采购任务/);
 f.core('start',{taskId:id+'-T1'});
 f.core('block',{taskId:id+'-T1',wait:'同事',reason:'需要回复'});
 assert.equal(localAgenda(f.db,'逾期',Date.parse(at)+86400000).length,0);
 f.local('cancel',{reason:'已撤回'});
 assert.throws(()=>f.core('unblock',{taskId:id+'-T1'}),/有效需求/);
 assert.equal(localAgenda(f.db).length,0);
});
test('中文非外贸样例三行有效，一行重复',()=>{
 const table=parseLocalTable(localExampleCSV);
 const rows=inspectLocalImport(fixture().db,table,{title:'0',text:'1',client:'2',channel:'3',externalId:'4'});
 assert.equal(rows.filter(r=>!r.error).length,3);
 assert.equal(rows.filter(r=>/已存在/.test(r.error)).length,1);
});