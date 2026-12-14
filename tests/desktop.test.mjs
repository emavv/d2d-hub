import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {createServer} from 'node:net';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
import {seed} from '../src/seed.js';
import {openDeskStore,workspaceStats} from '../desktop-store.mjs';
import {desktopService} from '../desktop-server.mjs';

import {desktopLaunchRegistry} from '../desktop-ready.mjs';
const deskRecord='d2d-local-personal';
const key='a'.repeat(64);
const original=seed();
const raw=JSON.stringify(original);
const emptyHtml='<html><head><meta content="img-src data: blob:;"></head><body></body></html>';
async function port(){
  const server=createServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const result=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return result;
}
async function scratch(run){
  const dir=await mkdtemp(fileURLToPath(new URL('../.desk-test-',import.meta.url)));
  try{await run(join(dir,'data.sqlite'));}finally{await rm(dir,{recursive:true,force:true});}
}
test('SQLite 重启保留版本、草稿和附件',async()=>scratch(async database=>{
  const store=openDeskStore(database);
  assert.deepEqual(store.write(deskRecord,raw,0),{revision:1});
  const snapshot=store.read(deskRecord);
  const value=JSON.parse(snapshot.value);
  value.demands[0].summary='人工更新';
  assert.deepEqual(store.write(deskRecord,JSON.stringify(value),snapshot.revision),{revision:2});
  assert.equal(store.write(deskRecord,raw,snapshot.revision),null);
  const id='IMG-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const bytes=Buffer.from([255,216,255,217]);
  store.addImage(id,bytes);
  store.write('d2d-desktop-draft-quick-personal',JSON.stringify({id,size:bytes.length}),0);
  store.removeOrphan(id);
  store.write('d2d-quick-draft-personal','独立草稿',0);
  store.close();
  const fresh=openDeskStore(database);
  try{
    assert.equal(JSON.parse(fresh.read(deskRecord).value).demands[0].summary,'人工更新');
    assert.equal(fresh.read('d2d-quick-draft-personal').value,'独立草稿');
    assert.deepEqual(Buffer.from(fresh.getImage(id)),bytes);
    assert.throws(()=>fresh.write(deskRecord,'{}',2),/版本/);
  }finally{fresh.close();}
}));
test('回环入口拒绝错误 Host、外部 Origin、无票据和过期写入',async()=>scratch(async database=>{
  const service=desktopService({database,key,port:await port(),html:emptyHtml});
  await service.listen();
  const headers={'X-D2D-Local':key};
  const url=service.origin+'/api/state?key='+deskRecord;
  try{
    assert.equal((await fetch(url)).status,403);
    const badHost=await new Promise((resolve,reject)=>{
      const req=request(url,{headers:{...headers,Host:'localhost:'+service.server.address().port}},res=>{res.resume();resolve(res.statusCode);});
      req.on('error',reject);req.end();
    });
    assert.equal(badHost,403);
    assert.equal((await fetch(url,{headers:{...headers,Origin:'http://outside.invalid'}})).status,403);
    assert.equal((await fetch(url,{headers:{...headers,'Sec-Fetch-Site':'cross-site'}})).status,403);
    const challenge='b'.repeat(48);
    const proof=await (await fetch(service.origin+'/identity/'+challenge)).json();
    assert.equal(proof.proof,createHmac('sha256',key).update(challenge).digest('hex'));
    const root=await fetch(service.origin+'/');
    assert.match(await root.text(),/data-desktop/);
    assert.equal((await fetch(service.origin+'/workspaces.sqlite',{headers})).status,404);
    const first=await (await fetch(url,{headers})).json();
    assert.deepEqual(first,{value:null,revision:0});
    const change={method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({value:raw,revision:first.revision})};
    assert.equal((await fetch(url,change)).status,200);
    assert.equal((await fetch(url,change)).status,409);
    const saved=await (await fetch(url,{headers})).json();
    assert.equal(JSON.parse(saved.value).demands.length,original.demands.length);
    const endpoint=service.origin+'/api/launch';
    assert.equal((await fetch(endpoint,{method:'POST'})).status,403);
    const begin=async()=> (await (await fetch(endpoint,{method:'POST',headers})).json()).launch;
    const one=await begin(), two=await begin();
    assert.notEqual(one,two);
    const at=id=>endpoint+'/'+id;
    const post=(id,body)=>fetch(at(id),{method:'POST',headers,body:JSON.stringify(body)});
    assert.deepEqual(await (await fetch(at(one),{headers})).json(),{state:'pending'});
    const counts={workspace:'personal',...workspaceStats(original),rows:10};
    counts.rows=original.demands.filter(d=>!d.merged&&!d.noise&&!d.cancelled&&!d.tasks.length).length;
    assert.equal((await post(one,{...counts,content:'not accepted'})).status,409);
    assert.equal((await post(one,{...counts,rows:0})).status,409);
    assert.equal((await post(one,counts)).status,200);
    assert.equal((await post(one,counts)).status,200);
    assert.deepEqual(await (await fetch(at(one),{headers})).json(),{state:'ready',...counts});
    assert.deepEqual(await (await fetch(at(two),{headers})).json(),{state:'pending'});
  }finally{await new Promise(resolve=>service.server.close(resolve));}
}));
test('启动回执过期后不再接收，旧启动不能满足新启动',()=>{
  let tick=100;
  const registry=desktopLaunchRegistry({read:()=>({value:null})},{now:()=>tick,ttl:25});
  const first=registry.register();
  const stats={workspace:'personal',demands:0,sources:0,Alibaba:0,Email:0,rows:0};
  assert.deepEqual(registry.status(first),{state:'pending'});
  tick=126;
  assert.equal(registry.confirm(first,stats),410);
  assert.equal(registry.status(first),null);
  const second=registry.register();
  assert.notEqual(first,second);
  assert.equal(registry.confirm(second,stats),200);
  assert.equal(registry.status(second).state,'ready');
});