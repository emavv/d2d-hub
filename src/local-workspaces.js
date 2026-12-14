import {repository} from './repository.js';
import {seed} from './seed.js';
import {command} from './domain.js';
import {d2dStorage} from './desktop-client.js';
const workspaceIndex='d2d-local-workspaces-v1';
const workspaceChoice='d2d-local-workspace-active';
const workspaceBuilt=[['personal','个人工作区'],['sample','充电设备示例'],['event','活动筹备示例'],['legacy','旧版收件箱']];
function blankWorkspace(){return {version:1,next:1,demands:[],relations:[]};}
function eventWorkspace(){
  return command(blankWorkspace(),'create',{title:'街区分享会 · 执行清单',client:'示例活动',text:'请核对场地、签到台和最终执行清单。',channel:'手工',device:'电脑'},'2030-04-12T09:00:00+08:00').db;
}
export function localWorkspaces(){
  let storage;
  try{storage=d2dStorage();}catch{}
  const read=key=>{try{return storage?.getItem(key);}catch{return null;}};
  const restored=()=>{try{return (JSON.parse(read(workspaceIndex))||[]).filter(x=>typeof x?.name==='string'&&/^restore-[a-f\d-]{36}$/.test(x.id));}catch{return [];}};
  const choices=()=>[...workspaceBuilt.filter(([id])=>id!=='legacy'||read('d2d-hub-v1')!=null),...restored().map(x=>[x.id,x.name])];
  let current=read(workspaceChoice);
  if(!choices().some(([id])=>id===current))current=choices().some(([id])=>id==='legacy')?'legacy':'personal';
  const pool=new Map();
  function store(id){return repository(id==='sample'?seed:id==='event'?eventWorkspace:blankWorkspace,id==='legacy'?'d2d-hub-v1':'d2d-local-'+id);}
  function get(){
    if(!pool.has(current))pool.set(current,store(current));
    return pool.get(current);
  }
  function switchTo(id){
    if(!choices().some(([key])=>key===id))throw Error('工作区不存在');
    current=id;
    try{storage?.setItem(workspaceChoice,id);}catch{}
    return get();
  }
  function addRestored(raw,name){
    if(!storage)throw Error('无法保存独立的恢复工作区');
    const id='restore-'+crypto.randomUUID();
    const target=store(id);
    target.recover(raw);
    if(target.saveState!=='saved')throw Error('恢复未写入，当前数据保持原样');
    try{storage.setItem(workspaceIndex,JSON.stringify([...restored(),{id,name}]));}
    catch(error){storage.removeItem('d2d-local-'+id);throw Error('工作区索引写入失败');}
    pool.set(id,target);
    return switchTo(id);
  }
  return {choices,get,switchTo,addRestored,get current(){return current;}};
}