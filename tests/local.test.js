import test from 'node:test';
import assert from 'node:assert/strict';
import {command,stage} from '../src/domain.js';
import {localCommand,localTotals,localRevision} from '../src/local-domain.js';
import {inboxCommand,customerDraft} from '../src/inbox-domain.js';
import {parseLocalTable,inspectLocalImport,importLocalRows,makeLocalCSV} from '../src/local-io.js';
import {localWorkspaces} from '../src/local-workspaces.js';
import {decode} from '../src/repository.js';
import {seed} from '../src/seed.js';
const time='2030-04-12T00:00:00.000Z',id='DMD-0001';
const one={role:'自办',owner:'我',required:true,text:'核查结果'};
function flow(){
  let db={version:1,next:1,demands:[],relations:[]};
  db=command(db,'create',{title:'本地需求',text:'原话',channel:'手工',device:'手机'},time).db;
  return {get db(){return db;},get d(){return db.demands[0];}, act(a,x={}){db=localCommand(db,a,{id,...x},time);},
    base(a,x={}){db=command(db,a,{id,...x},time).db;},inbox(a,x={}){db=inboxCommand(db,a,{id,...x},time);},
    dispatch(rows=[one]){this.act('dispatch',{rows});},
    finish(taskId=id+'-T1'){this.base('start',{taskId});this.base('complete',{taskId,conclusion:'人工完成'});}
  };
}
test('个人自办可直接分发，同角色任务按 ID 隔离，可选未结不阻塞',()=>{
  const f=flow();
  f.dispatch([one,{...one,owner:'另一人',required:false}]);
  f.finish();
  assert.equal(f.d.tasks[1].state,'待处理');
  assert.equal(stage(f.d),'待交付');
  f.base('deliver',{evidence:'答复已核'});
  assert.equal(decode(JSON.stringify(f.db)).demands[0].tasks.length,2);
  f.act('reopen',{reason:'收到追加反馈'});
  f.act('return',{taskId:id+'-T1',reason:'重新核对'});
  assert.match(f.d.events.at(-1).detail,/原结论/);
  assert.throws(()=>f.base('deliver',{evidence:'再次确认'}),/必需/);
});
test('目标变更保留前后记录、阻止旧稿和旧对外承诺',()=>{
  const f=flow();f.dispatch();
  const taskId=id+'-T1', previous=f.d.tasks[0].description,version=localRevision(f.d);
  f.inbox('thread',{taskId,due:time,text:'核实范围'});
  f.inbox('reply',{taskId,time,source:'同事',text:'范围已核'});
  f.inbox('confirm',{taskId,text:'范围确认',publicText:'原范围已核'});
  assert.match(customerDraft(f.d),/原范围/);
  f.act('plan',{title:'改动后',goal:'新的目标',result:'新结果',criteria:'新口径',kind:'文件交接'});
  assert.match(f.d.events.at(-1).detail,/本地需求.*改动后/);
  assert.throws(()=>f.act('task-draft',{taskId,previous,version,text:'过期内容'}),/已变化/);
  f.finish();
  assert.throws(()=>f.base('deliver',{evidence:'凭据'}),/变更待复核/);
  f.inbox('review',{text:'已对照影响'});
  assert.equal(customerDraft(f.d),'');
  f.inbox('public',{taskId,publicText:'新范围已核'});
  assert.match(customerDraft(f.d),/新范围/);
});
test('分两批并允许分次实签，禁止重复凭据、超额和提前验收',()=>{
  const f=flow();
  f.act('plan',{title:'物品交接',kind:'实物签收',total:5});f.dispatch();f.finish();
  for(const [code,quantity] of [['A',2],['B',3]])f.act('batch',{code,quantity,time,evidence:code});
  assert.throws(()=>f.act('batch',{code:'C',quantity:1,time,evidence:'C'}),/超额/);
  f.act('receipt',{code:'A',quantity:2,time,evidence:'收 A'});
  f.act('receipt',{code:'B',quantity:1,time,evidence:'收 B1'});
  assert.throws(()=>f.act('receipt',{code:'B',quantity:1,time,evidence:'收 A'}),/已登记/);
  assert.throws(()=>f.base('deliver',{evidence:'签收'}),/未达总量/);
  f.act('receipt',{code:'B',quantity:2,time,evidence:'收 B2'});
  assert.deepEqual(localTotals(f.d),{sent:5,received:5});
  f.base('deliver',{evidence:'五件实签'});
  assert.equal(decode(JSON.stringify(f.db)).demands[0].delivery.evidence,'五件实签');
});
test('模板修改不追改任务，CSV 去重、相似提醒和公式防注入',()=>{
  const f=flow();
  const template={name:'自己',rows:[one],goal:'原目标',result:'清单',criteria:'核准',kind:'文件交接'};
  f.act('template',template);f.act('dispatch',{rows:[one],templateId:'custom-1'});
  f.act('template',{...template,templateId:'custom-1',goal:'后来的目标'});
  assert.equal(f.d.plan.goal,'原目标');
  const table=parseLocalTable('标题,原话,渠道,消息号\n=SUM(1),原话,Email,1\n重复,拦截,Email,1\n独立,原话,Email,2');
  const mapping={title:'0',text:'1',channel:'2',externalId:'3',client:''};
  const preview=inspectLocalImport(f.db,table,mapping);
  assert.equal(preview.filter(r=>r.error).length,1);
  assert.ok(preview[0].similar&&preview[2].similar);
  const result=importLocalRows(f.db,table,mapping);
  assert.equal(result.count,2);
  assert.match(makeLocalCSV(result.db.demands),/"'=SUM\(1\)"/);
});
test('旧工作区和恢复副本各自隔离，示例切换不写入个人数据',()=>{
  const map=new Map([['d2d-hub-v1',JSON.stringify(seed())]]);
  globalThis.window={localStorage:{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
  try{
    const windows=localWorkspaces();
    assert.equal(windows.current,'legacy');
    const personal=windows.switchTo('personal');assert.equal(personal.value.demands.length,0);
    personal.save(flow().db);
    assert.ok(windows.switchTo('sample').value.demands.length>1);
    assert.equal(windows.addRestored(map.get('d2d-hub-v1'),'旧版文件').value.demands[0].id,'DMD-0121');
    assert.equal(windows.switchTo('personal').value.demands[0].id,id);
    assert.equal(windows.switchTo('legacy').value.demands[0].id,'DMD-0121');
  }finally{delete globalThis.window;}
});