import test from 'node:test';
import assert from 'node:assert/strict';
import {command,mergedSources,stage,stats,roles,sourceMatches,taskBrief} from '../src/domain.js';
import {seed} from '../src/seed.js';
import {inbound} from '../src/adapters.js';
const id='DMD-0121';
const time='2030-04-12T12:00:00.000Z';
const dispatch={owner0:'甲',owner1:'乙',description0:'核对配置',description1:'复核交期'};
function scenario(){
  let db=seed();
  return {
    get db(){return db;},
    get demand(){return db.demands.find(d=>d.id===id);},
    run(action,data={},now=time){const result=command(db,action,{id,...data},now);db=result.db;return result.id;}
  };
}
test('接入重放、打标和恢复保留原始状态',()=>{
  const s=scenario();
  const data=inbound('Email','手机',1);
  const item=s.run('create',data);
  assert.equal(s.run('create',data),item);
  assert.equal(s.db.demands[0].sources[0].device,'手机');
  s.run('tag',{tag:'试装'});
  s.run('collect');
  s.run('prepare');
  s.run('hold',{reason:'待确认'});
  assert.throws(()=>s.run('dispatch',dispatch),/解除挂起/);
  s.run('noise',{reason:'重复推广'});
  s.run('restore');
  assert.equal(s.demand.state,'已挂起');
  s.run('resume');
  assert.equal(s.demand.state,'待拆解');
  assert.ok(s.demand.tags.includes('试装'));
});
test('关联保持统计，归并保留来源、标签和历史，拒绝环',()=>{
  const s=scenario();
  const target='DMD-0122';
  const n=stats(s.db).valid.length;
  s.run('tag',{id:target,tag:'补充'});
  s.run('relate',{target});
  assert.throws(()=>s.run('relate',{id:target,target:id}),/已存在/);
  assert.equal(stats(s.db).valid.length,n);
  assert.equal(s.run('merge',{id:target,target:id}),id);
  assert.equal(stats(s.db).valid.length,n-1);
  assert.equal(mergedSources(s.db,id).flatMap(d=>d.sources).length,2);
  assert.ok(s.demand.tags.includes('补充'));
  assert.throws(()=>s.run('merge',{target}),/主需求/);
  for(const query of ['0122','DEMO-MAIL-02','虚构布展组','展台补充','台架预留两个孔位']){
    assert.deepEqual(sourceMatches(s.db,s.demand,query).map(source=>source.id),['DMD-0122-S1']);
  }
  s.run('untag',{tag:'补充'});
  assert.ok(!s.demand.tags.includes('补充'));
  assert.equal(s.demand.events.at(-1).name,'移除标签');
});
test('双任务、阻塞、独立同步与交付的完整守卫',()=>{
  const s=scenario();
  s.run('collect');
  const before=s.db;
  assert.throws(()=>s.run('dispatch',{...dispatch,owner1:''}),/工厂负责人/);
  assert.deepEqual(before,s.db);
  s.run('dispatch',dispatch);
  assert.equal(stage(s.demand),'拆解分发');
  assert.throws(()=>s.run('dispatch',dispatch),/仅可分发一次/);
  for(const role of roles) s.run('start',{role});
  s.run('block',{role:'工厂',wait:'采购',reason:'待到料'});
  assert.throws(()=>s.run('complete',{role:'工厂',conclusion:'完成'}),/解除阻塞/);
  assert.throws(()=>s.run('deliver',{evidence:'测试'}),/均完成/);
  s.run('sync',{system:'ERP',ok:false});
  s.run('sync',{system:'CRM',ok:true});
  s.run('sync',{system:'ERP',ok:false});
  assert.equal(s.demand.sync.CRM.attempts,1);
  assert.equal(s.demand.tasks.length,2);
  s.run('unblock',{role:'工厂'},'2030-04-12T14:20:00.000Z');
  assert.match(s.demand.events.at(-1).detail,/2 小时 20 分钟/);
  for(const role of roles) s.run('complete',{role,conclusion:'已核对'});
  assert.equal(stage(s.demand),'待交付');
  s.run('deliver',{evidence:'模拟签收凭证'});
  assert.equal(s.demand.sync.ERP.state,'失败');
  s.run('sync',{system:'ERP',ok:true});
  assert.equal(s.demand.sync.ERP.attempts,3);
  assert.equal(stage(s.demand),'已交付客户');
  assert.throws(()=>s.run('deliver',{evidence:'重复登记'}),/仅可确认一次/);
});
test('拆解资料归类技术、制造、跨角色与补充来源',()=>{
  const s=scenario();
  s.run('merge',{id:'DMD-0122',target:id});
  const {drafts:[product,factory],sources}=taskBrief(s.db,s.demand);
  assert.match(product,/接口兼容/);
  assert.doesNotMatch(factory,/接口兼容/);
  assert.match(factory,/确认两批样件/);
  assert.doesNotMatch(product,/确认两批样件/);
  assert.match(product,/配件接口：演示支架/);
  assert.match(factory,/配件接口：演示支架/);
  assert.match(product,/\[DMD-0122\].*接口图纸/);
  assert.deepEqual(sources.map(s=>s.id),['DMD-0121-S1','DMD-0122-S1']);
  const added=s.run('create',{client:'演练客户',title:'风机联动',channel:'手工',device:'手机',text:'请确认夜间联动的使用条件。'});
  const brief=taskBrief(s.db,s.db.demands.find(d=>d.id===added));
  for(const draft of brief.drafts) assert.match(draft,/请确认夜间联动的使用条件/);
  assert.notEqual(brief.drafts[0],brief.drafts[1]);
});
test('同一需求的双角色阻塞按两种口径计数',()=>{
  const s=scenario();
  const id=s.db.demands.find(d=>d.tasks.some(t=>t.state==='阻塞')).id;
  s.run('block',{id,role:'产品经理',wait:'测试实验室',reason:'等待试验记录'});
  const counts=stats(s.db);
  assert.deepEqual(counts.blocked.map(d=>d.id),[id]);
  assert.equal(counts.blockedTasks,2);
});