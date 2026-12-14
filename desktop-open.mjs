import {spawn} from 'node:child_process';
import {access,mkdir,rename,unlink,writeFile} from 'node:fs/promises';
import {join,win32} from 'node:path';
import {randomBytes} from 'node:crypto';

const methods=new Set(['none','default','chrome-isolated','edge-isolated']);
const fields=['demands','sources','Alibaba','Email','rows'];
export const renderStats=data=>data?.state==='ready'&&fields.every(k=>Number.isSafeInteger(data[k])&&data[k]>=0)
  ?Object.fromEntries(fields.map(k=>[k,data[k]])):null;
export class LaunchFailure extends Error {}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function waitForRender(status,{timeout=10000,now=Date.now,wait=sleep}={}){
  const end=now()+timeout;
  while(now()<end){
    const data=await status();
    const stats=renderStats(data);
    if(stats)return stats;
    if(data?.state==='expired')break;
    await wait(Math.min(250,Math.max(0,end-now())));
  }
  return null;
}
export async function openWithFallback({attempts,register,status,onAttempt=()=>{},poll=waitForRender}){
  for(const {method,timeout,open} of attempts){
    const page=await register();
    onAttempt(method);
    try{await open(page.url);}catch{continue;}
    const stats=await poll(()=>status(page.id),{timeout});
    if(stats)return {method,stats};
  }
  throw new LaunchFailure(attempts.length===1
    ?'没有收到本次页面就绪回执，本机也未找到可用的 Chrome 或 Edge。请检查默认浏览器窗口后再双击。'
    :'没有收到本次页面就绪回执。默认浏览器和独立窗口均未在限时内确认，请查看浏览器窗口，再双击启动入口。已有数据保持原样。');
}
export async function writeLatestResult(directory,{success,method,stats}){
  const onlyStats=success===true?renderStats({state:'ready',...stats}):null;
  const successFlag=success===true&&onlyStats!==null;
  const result={time:new Date().toISOString(),success:successFlag,method:methods.has(method)?method:'none',stats:successFlag?onlyStats:null};
  const temporary=join(directory,'.launch-result-'+randomBytes(12).toString('hex')+'.tmp');
  try{
    await writeFile(temporary,JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});
    await rename(temporary,join(directory,'launch-result.json'));
  }finally{
    await unlink(temporary).catch(()=>{});
  }
}
export async function installedWindowsBrowsers(env=process.env){
  const directories=[env.ProgramFiles,env['ProgramFiles(x86)'],env.ProgramW6432,env.LOCALAPPDATA]
    .filter(value=>typeof value==='string'&&win32.isAbsolute(value)&&!value.startsWith('\\\\'));
  const browsers=[
    ['chrome-isolated','Google','Chrome','Application','chrome.exe'],
    ['edge-isolated','Microsoft','Edge','Application','msedge.exe']
  ];
  const available=[];
  for(const [method,...path] of browsers){
    for(const directory of new Set(directories)){
      const executable=win32.join(directory,...path);
      try {await access(executable);available.push({method,executable});break;}catch{}
    }
  }
  return available;
}
export function isolatedBrowserArgs({profile,origin,url}){
  const address=new URL(url), service=new URL(origin);
  if(service.protocol!=='http:'||service.hostname!=='127.0.0.1'||address.origin!==service.origin||
    service.pathname!=='/'||service.search||service.hash||address.username||address.password||
    address.pathname!=='/'||address.search)throw new LaunchFailure('独立窗口仅允许打开本机 D2D 页面。');
  return [
    '--user-data-dir='+profile,'--profile-directory=Default','--no-first-run','--no-default-browser-check',
    '--disable-extensions','--disable-sync','--disable-background-networking','--disable-component-update',
    '--disable-features=msEdgeFirstRunExperience,msEdgeSignin,MediaRouter',
    '--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--proxy-server='+service.origin,
    '--new-window',address.href
  ];
}
export async function openIsolatedWindow({executable,profile,origin,url}){
  await mkdir(profile,{recursive:true});
  const child=spawn(executable,isolatedBrowserArgs({profile,origin,url}),{detached:true,stdio:'ignore'});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  child.unref();
  return child;
}