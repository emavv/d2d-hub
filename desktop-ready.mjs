import {randomBytes} from 'node:crypto';
import {active} from './src/domain.js';
import {decode} from './src/repository.js';
import {seed} from './src/seed.js';
import {workspaceStats,deskChoice} from './desktop-store.mjs';

const expiryMs=60000;
const counts=['demands','sources','Alibaba','Email','rows'];
export const launchIdPattern=/^[a-f0-9]{48}$/;
const stateKey=workspace=>workspace==='legacy'?'d2d-hub-v1':'d2d-local-'+workspace;
const category=workspace=>workspace.startsWith('restore-')?'restored':workspace;
function expectedStats(store,workspace){
  const raw=store.read(stateKey(workspace)).value;
  const db=raw?decode(raw):workspace==='sample'?seed():null;
  if(!db){
    if(workspace==='legacy'||workspace.startsWith('restore-'))return null;
    const n=workspace==='event'?1:0;
    return {demands:n,sources:n,Alibaba:0,Email:0,rows:n};
  }
  return {...workspaceStats(db),rows:db.demands.filter(d=>active(d)&&d.tasks.length===0).length};
}

export function desktopLaunchRegistry(store,{now=Date.now,ttl=expiryMs}={}){
  const entries=new Map();
  function prune(){
    for(const [id,entry] of entries)if(entry.expires<=now())entries.delete(id);
  }
  function register(){
    prune();
    if(entries.size>=128)return null;
    const workspace=store.read(deskChoice).value||'personal';
    if(!/^(personal|sample|event|legacy|restore-[a-f\d-]{36})$/.test(workspace))return null;
    const id=randomBytes(24).toString('hex');
    entries.set(id,{workspace,expires:now()+ttl,result:null});
    return id;
  }
  function get(id){prune();return entries.get(id);}
  function confirm(id,input){
    const entry=get(id);
    if(!entry)return 410;
    if(input?.workspace!==entry.workspace||Object.keys(input).length!==counts.length+1||
      counts.some(k=>!Number.isSafeInteger(input[k])||input[k]<0))return 409;
    if(entry.result)return counts.every(k=>input[k]===entry.result[k])?200:409;
    const expected=expectedStats(store,entry.workspace);
    if(!expected||counts.some(k=>input[k]!==expected[k]))return 409;
    entry.result={workspace:category(entry.workspace),...expected};
    return 200;
  }
  return {register,confirm,status(id){
    const entry=get(id);
    return entry?entry.result?{state:'ready',...entry.result}:{state:'pending'}:null;
  }};
}
