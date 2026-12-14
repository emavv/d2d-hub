import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {isolatedBrowserArgs,openWithFallback,waitForRender,writeLatestResult} from '../desktop-open.mjs';

const stats={demands:3,sources:5,Alibaba:1,Email:1,rows:2};
test('默认浏览器收到自己的回执时不启动后备',async()=>{
  const seen=[];
  const result=await openWithFallback({
    register:async()=>({id:'first',url:'local'}),
    attempts:[{method:'default',open:async()=>seen.push('default')},{method:'chrome-isolated',open:async()=>seen.push('chrome')}],
    status:async id=>{assert.equal(id,'first');return {state:'ready',...stats};}
  });
  assert.deepEqual(seen,['default']);
  assert.deepEqual(result,{method:'default',stats});
});
test('默认打开但不渲染后，独立窗口使用新编号，不采纳迟到的旧回执',async()=>{
  const seen=[];
  let count=0,clock=0;
  const result=await openWithFallback({
    register:async()=>({id:++count,url:'local'}),
    attempts:[
      {method:'default',timeout:500,open:async()=>{}},
      {method:'chrome-isolated',timeout:500,open:async()=>{throw Error('fixture spawn denied');}},
      {method:'edge-isolated',timeout:500,open:async()=>{}}
    ],
    status:async id=>{seen.push(id);return id===3?{state:'ready',...stats}:{state:'pending'};},
    poll:(status,{timeout})=>waitForRender(status,{timeout,now:()=>clock,wait:async ms=>{clock+=ms;}})
  });
  assert.deepEqual(seen,[1,1,3]);
  assert.equal(count,3);
  assert.deepEqual(result,{method:'edge-isolated',stats});
});
test('所有页面都没有真实回执时，明确失败',async()=>{
  let clock=0;
  await assert.rejects(openWithFallback({
    register:async()=>({id:'fixture',url:'local'}),
    attempts:[{method:'default',timeout:25,open:async()=>{}},{method:'chrome-isolated',timeout:25,open:async()=>{}}],
    status:async()=>({state:'pending'}),
    poll:(status,{timeout})=>waitForRender(status,{timeout,now:()=>clock,wait:async ms=>{clock+=ms;}})
  }),/没有收到本次页面就绪回执/);
});
test('最新启动结果原子替换，只保留时间、状态、方式和数值',async()=>{
  const dir=await mkdtemp(fileURLToPath(new URL('../.desk-open-test-',import.meta.url)));
  try{
    await writeLatestResult(dir,{success:true,method:'chrome-isolated',stats:{...stats,extra:'not retained'}});
    const first=JSON.parse(await readFile(join(dir,'launch-result.json'),'utf8'));
    assert.deepEqual(Object.keys(first),['time','success','method','stats']);
    assert.deepEqual(first.stats,stats);
    await writeLatestResult(dir,{success:false,method:'edge-isolated',stats});
    const next=JSON.parse(await readFile(join(dir,'launch-result.json'),'utf8'));
    assert.equal(next.success,false);
    assert.equal(next.stats,null);
    assert.deepEqual(await readdir(dir),['launch-result.json']);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('可见后备使用单独配置、回环目标、无调试端口',()=>{
  const origin='http://127.0.0.1:48883';
  const args=isolatedBrowserArgs({profile:'fixture-profile',origin,url:origin+'/#fixture'});
  assert.ok(args.includes('--user-data-dir=fixture-profile'));
  assert.ok(args.includes('--disable-extensions'));
  assert.deepEqual(args.slice(-2),['--new-window',origin+'/#fixture']);
  assert.ok(args.includes('--proxy-server='+origin));
  assert.ok(!args.some(arg=>/debugging|headless/.test(arg)));
  assert.throws(()=>isolatedBrowserArgs({profile:'fixture-profile',origin,url:'https://outside.invalid/'}),/仅允许/);
});