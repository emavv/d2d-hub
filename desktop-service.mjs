import {readFile,writeFile,rename} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {desktopService} from './desktop-server.mjs';
const data=process.argv[2], port=Number(process.argv[3]||48883);
if(!data||!Number.isInteger(port)||port<1024||port>65535)process.exit(1);
const state=join(data,'service.json');
const key=randomBytes(32).toString('hex');
const database=join(data,'workspaces.sqlite');
try{
  const html=await readFile(new URL('./index.html',import.meta.url),'utf8');
  const active=desktopService({database,key,port,html});
  await active.listen();
  await writeFile(state+'.'+process.pid,JSON.stringify({port,key,pid:process.pid,app:'D2D-Hub-Open-1'}),{mode:0o600});
  await rename(state+'.'+process.pid,state);
}catch(error){
  const reason=error.code==='EADDRINUSE'?'PORT_BUSY':error.code==='ENOENT'?'MISSING_FILE':error.code==='EACCES'||error.code==='EPERM'?'ACCESS_DENIED':error.message==='数据库校验失败'?'DATABASE_INVALID':'START_FAILED';
  try{await writeFile(join(data,'start-error-'+process.pid+'.txt'),reason);}catch{}
  process.exit(1);
}