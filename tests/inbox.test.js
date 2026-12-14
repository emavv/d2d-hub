import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../src/seed.js';
import {command,mergedSources,stage} from '../src/domain.js';
import {inboxCommand,inboxData,todayRows,departmentDraft,customerDraft} from '../src/inbox-domain.js';
import {transactAgent,usableAgentDraft} from '../src/agent-domain.js';
import {simulateAgent} from '../src/agent-adapter.js';
import {decode} from '../src/repository.js';
const at='2030-04-12T13:00:00.000Z', id='DMD-0121', pic={id:'IMG-a932b0f5-eca1-417b-b347-468cd6d44e51',size:2320};
function setup(){
  let db=seed();
  return {get db(){return db;},get d(){return db.demands.find(d=>d.id===id);},
    apply(action,data={}){const r=command(db,action,{id,...data},at);db=r.db;return r.id;},
    inbox(action,data={}){db=inboxCommand(db,action,{id,...data},at);},
    agent(action,data={}){const r=transactAgent(db,action,{id,...data},at);db=r.db;return r.runId;},
    dispatch(){this.apply('collect');this.apply('dispatch',{owner0:'产品',owner1:'工厂',description0:'认证',description1:'配置'});},
    finish(){for(const role of ['产品经理','工厂']){this.apply('start',{role});this.apply('complete',{role,conclusion:'内部已完成'});}}
  };
}
test('图片或文字可建单，附加来源随归并可追溯',()=>{
  const s=setup();
  const newId=s.apply('create',{channel:'待补渠道',device:'手机',image:pic});
  assert.match(s.db.demands[0].title,/截图询盘/);
  s.inbox('append',{id:newId,text:'还需要 Type 2 接口',channel:'Email',device:'手机',time:at});
  s.apply('merge',{id:newId,target:id});
  assert.deepEqual(mergedSources(s.db,id).flatMap(x=>x.sources).find(x=>x.image).image,pic);
  assert.ok(mergedSources(s.db,id).flatMap(x=>x.sources).some(x=>x.text.includes('还需要')));
  assert.equal(decode(JSON.stringify(s.db)).version,1);
});
test('已采纳草稿仅本单可用，归集保留，客户来源变化使其失效',()=>{
  const s=setup();
  const runId=s.agent('request',{kind:'product'});
  const run=s.d.agent.runs[0];
  s.agent('receipt',{runId,result:simulateAgent(run.request,{attempt:1})});s.agent('accept',{runId});
  s.apply('collect');
  assert.ok(usableAgentDraft(s.db,s.d,'product',at));
  assert.equal(usableAgentDraft(s.db,s.db.demands.find(d=>d.id==='DMD-0122'),'product',at),null);
  assert.equal(usableAgentDraft(s.db,s.d,'product','2030-04-13T13:00:00.000Z'),null);
  s.inbox('append',{text:'更新配件清单',channel:'Email',device:'电脑',time:at});
  assert.equal(usableAgentDraft(s.db,s.d,'product',at),null);
});
test('采购可选与必需分开，回复和确认分开，客户文稿只用许可文本',()=>{
  for(const required of [false,true]){
    const s=setup();s.dispatch();s.finish();
    const taskId=id+'-P1';
    s.inbox('thread',{taskId,owner:'许工',due:at,text:'核对样件｜联系 test@example.org',required});
    const t=inboxData(s.d).threads[taskId];
    assert.doesNotMatch(departmentDraft(s.d,t),/test@example/);
    assert.equal(t.sent.length,0);
    assert.equal(stage(s.d),required?'生产／执行':'待交付');
    if(required)assert.throws(()=>s.apply('deliver',{evidence:'签收'}),/采购事项未确认/);
    s.inbox('sent',{taskId,time:at});
    assert.ok(todayRows(s.db,Date.parse(at)+1).some(row=>row.d.id===id&&row.entries[0].label.includes('逾期')));
    s.inbox('reply',{taskId,text:'内部样件估价 1000 元',source:'企微 · 许工',time:at});
    assert.equal(customerDraft(s.d),'');
    s.inbox('more',{taskId,text:'还需确认是否可对外'});
    s.inbox('reply',{taskId,text:'接口配置可以确认',source:'企微 · 许工',time:at});
    s.inbox('confirm',{taskId,text:'内部报价另核',publicText:'接口配置已确认'});
    assert.match(customerDraft(s.d),/接口配置已确认/);
    assert.doesNotMatch(customerDraft(s.d),/报价|1000/);
    assert.equal(stage(s.d),'待交付');
  }
});
test('分发后变更须人工复核，旧数据继续可读',()=>{
  const s=setup();s.dispatch();s.finish();
  s.inbox('append',{text:'改为新配置',channel:'Email',device:'电脑',time:at});
  assert.throws(()=>s.apply('deliver',{evidence:'凭证'}),/变更待复核/);
  s.inbox('review',{text:'已与两个部门复核'});
  s.apply('deliver',{evidence:'人工签收'});
  assert.equal(stage(s.d),'已交付客户');
  assert.equal(decode(JSON.stringify(seed())).version,1);
});