import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

test('发布入口在全新目录冷启动，工作区为空且数据文件不可访问',async()=>{
  const dir=await mkdtemp(fileURLToPath(new URL('../.open-test-',import.meta.url)));
  const probe=createServer();
  await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const child=spawn(process.execPath,[fileURLToPath(new URL('../desktop-service.mjs',import.meta.url)),dir,String(port)],{stdio:'ignore',windowsHide:true});
  const done=once(child,'close');
  try{
    let state;
    for(let attempt=0;attempt<80&&!state&&child.exitCode===null;attempt++){
      try{state=JSON.parse(await readFile(join(dir,'service.json'),'utf8'));}catch{await wait(50);}
    }
    assert.ok(state,'服务未就绪');
    assert.equal(state.app,'D2D-Hub-Open-1');
    const origin='http://127.0.0.1:'+port;
    const headers={'X-D2D-Local':state.key};
    assert.match(await (await fetch(origin)).text(),/<body data-desktop="1">/);
    const stateURL=origin+'/api/state?key=d2d-local-personal';
    assert.equal((await fetch(stateURL)).status,403);
    assert.deepEqual(await (await fetch(stateURL,{headers})).json(),{value:null,revision:0});
    for(const file of ['workspaces.sqlite','service.json','../package.json']){
      assert.equal((await fetch(origin+'/'+file,{headers})).status,404);
    }
  }finally{
    child.kill();
    await done;
    await rm(dir,{recursive:true,force:true});
  }
});
