import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../src/seed.js';
import {command} from '../src/domain.js';
import {agentState,transactAgent,validAgentState} from '../src/agent-domain.js';
import {simulateAgent} from '../src/agent-adapter.js';
import {queryLocalDemo} from '../src/local-query-adapter.js';
import {repository} from '../src/repository.js';
const mainId='DMD-0121';
const now='2030-04-12T10:00:00.000Z';
function exercise(){
  let db=seed();
  return {get db(){return db;}, get d(){return db.demands.find(d=>d.id===mainId);},
    run(action,data={},time=now){const out=transactAgent(db,action,{id:mainId,...data},time);db=out.db;return out.runId;},
    business(action,data={}){db=command(db,action,{id:mainId,...data},now).db;},
    request(id){return this.d.agent.runs.find(r=>r.request.requestId===id);},
    result(id,scenario='return',note=''){
      const run=this.request(id);
      return simulateAgent(run.request,{scenario,note,attempt:run.attempts+1});
    }
  };
}
test('DEMO-A 角色请求去重、保留补充来源并返回差异化建议',()=>{
  const f=exercise();
  f.business('merge',{id:'DMD-0122',target:mainId});
  const product=f.run('request',{kind:'product'});
  assert.equal(f.run('request',{kind:'product'}),product);
  const factory=f.run('request',{kind:'factory'});
  const q=f.request(product).request;
  assert.equal(q.taskId,'DMD-0121-T1');
  assert.equal(f.request(factory).request.taskId,'DMD-0121-T2');
  assert.equal(q.planned,true);
  assert.deepEqual(q.sourceRefs.map(s=>s.sourceId),['DMD-0121-S1','DMD-0122-S1']);
  assert.equal(q.payload.client,undefined);
  assert.match(f.result(product).suggestion,/接口兼容/);
  assert.doesNotMatch(f.result(factory).suggestion,/接口兼容/);
  assert.match(f.result(factory).suggestion,/分档报价/);
});
test('失败重试、待补充、回执重放拒绝、人工驳回',()=>{
  const f=exercise();
  const runId=f.run('request',{kind:'product'});
  const failure=f.result(runId,'error');
  f.run('receipt',{runId,result:failure});
  assert.equal(f.request(runId).state,'模拟失败');
  assert.throws(()=>f.run('receipt',{runId,result:failure}),/不匹配/);
  f.run('receipt',{runId,result:f.result(runId,'missing')});
  assert.equal(f.request(runId).state,'待补充');
  assert.throws(()=>f.run('receipt',{runId,result:f.result(runId)}),/补充说明/);
  const note='待核对 DoC 版次';
  f.run('receipt',{runId,note,result:f.result(runId,'return',note)});
  assert.equal(f.request(runId).attempts,3);
  f.run('reject',{runId,reason:'证据不足'});
  assert.throws(()=>f.run('accept',{runId}),/仅可采纳/);
  assert.equal(f.d.agent.drafts.product,undefined);
  assert.match(f.d.events.at(-1).detail,/证据不足/);
});
test('人工采纳隔离单据和业务字段，拒绝重复和伪造回执',()=>{
  const f=exercise();
  const raw=structuredClone(f.d.sources);
  const runId=f.run('request',{kind:'factory'});
  assert.throws(()=>f.run('receipt',{runId,result:{...f.result(runId),taskId:'DMD-0121-T1'}}),/不匹配/);
  f.run('receipt',{runId,result:f.result(runId)});
  assert.throws(()=>f.run('accept',{id:'DMD-0122',runId}),/找不到/);
  f.run('accept',{runId});
  assert.throws(()=>f.run('accept',{runId}),/仅可采纳一次/);
  const draft=f.d.agent.drafts.factory;
  f.run('save-draft',{runId,kind:'factory',revision:draft.revision,text:'样件交期待采购确认'});
  assert.equal(f.d.agent.drafts.factory.text,'样件交期待采购确认');
  assert.deepEqual(f.d.sources,raw);
  assert.equal(f.d.tasks.length,0);
  assert.throws(()=>f.business('complete',{role:'工厂',conclusion:'模拟结论'}),/启动/);
  assert.throws(()=>f.business('deliver',{evidence:'模拟证据'}),/均完成/);
});
test('新草稿、业务变更与到期时间阻止旧建议覆盖',()=>{
  const f=exercise();
  let runId=f.run('request',{kind:'organize'});
  f.run('receipt',{runId,result:f.result(runId)});
  f.business('tag',{tag:'新情况'});
  assert.throws(()=>f.run('accept',{runId}),/已变更/);
  runId=f.run('request',{kind:'factory'});
  f.run('receipt',{runId,result:f.result(runId)});
  f.run('accept',{runId});
  const initial=f.d.agent.drafts.factory;
  const replacement=f.run('request',{kind:'factory'});
  f.run('receipt',{runId:replacement,result:f.result(replacement)});
  assert.throws(()=>f.run('accept',{runId:replacement}),/确认替换/);
  f.run('save-draft',{kind:'factory',runId,revision:initial.revision,text:'人工新稿'});
  assert.throws(()=>f.run('accept',{runId:replacement,replaceRevision:initial.revision}),/已变更/);
  assert.equal(f.d.agent.drafts.factory.text,'人工新稿');
  const old=f.run('request',{kind:'product'});
  assert.throws(()=>f.run('receipt',{runId:old,result:f.result(old)},'2030-04-13T10:00:00.000Z'),/已过期/);
});
test('旧数据和新草稿均能经仓储恢复，模拟库存查询只读且明确未连接',()=>{
  const map=new Map([['d2d-hub-v1',JSON.stringify(seed())]]);
  globalThis.window={localStorage:{getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)}};
  try {
    const old=repository(seed);
    assert.equal(old.corrupt,false);
    assert.deepEqual(agentState(old.value.demands[0]),{runs:[],drafts:{}});
    const f=exercise();
    const runId=f.run('request',{kind:'product'});
    f.run('receipt',{runId,result:f.result(runId)});
    f.run('accept',{runId});
    assert.equal(validAgentState(f.d.agent,mainId),true);
    old.save(f.db);
    assert.equal(repository(seed).value.demands[0].agent.drafts.product.runId,runId);
  } finally {delete globalThis.window;}
  for(const [kind,key] of [['material','DEMO-A-KIT'],['delivery','DEMO-HANDOFF-01']]){
    const query=queryLocalDemo({kind,key});
    assert.equal(query.connected,false);
    assert.equal(query.scope,'read-only');
    assert.ok(query.fields);
  }
  assert.equal(queryLocalDemo({kind:'delivery',key:'UNKNOWN'}).error.code,'SIM_QUERY_NOT_FOUND');
  assert.throws(()=>queryLocalDemo({kind:'write',key:'DEMO-A-KIT'}),/只读/);
});