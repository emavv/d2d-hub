import {spawn} from 'node:child_process';
import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
import {mkdir,readFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {LaunchFailure,installedWindowsBrowsers,openIsolatedWindow,openWithFallback,writeLatestResult} from './desktop-open.mjs';
const recovery=process.argv.includes('--recovery');
const port=recovery?48884:48883;
const messages={
  PORT_BUSY:'D2D 使用的回环端口被其他程序占用。D2D 没有打开该端口上的页面。',
  MISSING_FILE:'启动文件不存在，请先构建 index.html。',
  DATABASE_INVALID:'本机数据库校验未通过。请保留原数据目录，再双击「恢复 D2D」进入独立恢复服务。',
  ACCESS_DENIED:'无法写入当前 Windows 用户的数据目录。请联系管理员确认目录可用。',
  START_FAILED:'无法启动 D2D。请检查数据目录、磁盘容量、备份格式和 Node.js 版本。'
};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function health(data){
  try{
    const state=JSON.parse(await readFile(join(data,'service.json'),'utf8'));
    if(state.port!==port||state.app!=='D2D-Hub-Open-1'||!(/^[a-f0-9]{64}$/.test(state.key)))return null;
    const nonce=randomBytes(24).toString('hex');
    const res=await fetch('http://127.0.0.1:'+port+'/identity/'+nonce,{signal:AbortSignal.timeout(600),redirect:'error'});
    if(!res.ok)return null;
    const reply=await res.json(), expected=createHmac('sha256',state.key).update(nonce).digest('hex');
    return reply.app===state.app&&/^[a-f0-9]{64}$/.test(reply.proof)&&timingSafeEqual(Buffer.from(reply.proof),Buffer.from(expected))?state:null;
  }catch{return null;}
}
function popup(message){
  const safe=message.replaceAll("'","''");
  const code="Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show('"+safe+"','D2D Hub')";
  spawn('powershell.exe',['-NoProfile','-WindowStyle','Hidden','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{windowsHide:true,detached:true,stdio:'ignore'}).unref();
}
async function launch(data,onAttempt){
  let ready=await health(data);
  if(!ready){
    const child=spawn(process.execPath,['--preserve-symlinks-main',fileURLToPath(new URL('./desktop-service.mjs',import.meta.url)),data,String(port)],
      {windowsHide:true,detached:true,stdio:'ignore'});
    child.on('error',()=>{});
    child.unref();
    const stopAt=Date.now()+18000;
    const errorPath=join(data,'start-error-'+child.pid+'.txt');
    let errorCode;
    while(Date.now()<stopAt){
      ready=await health(data);
      if(ready)break;
      try{errorCode=await readFile(errorPath,'utf8');await unlink(errorPath);}catch{}
      if(errorCode&&errorCode!=='PORT_BUSY')break;
      if(errorCode==='PORT_BUSY'&&Date.now()>stopAt-15000)break;
      await wait(250);
    }
    if(!ready)throw new LaunchFailure(messages[errorCode]||'等待 D2D 就绪超时，请重新启动。');
  }
  const origin='http://127.0.0.1:'+port;
  const headers={'X-D2D-Local':ready.key};
  const register=async()=>{
    const response=await fetch(origin+'/api/launch',{method:'POST',headers,signal:AbortSignal.timeout(2000),redirect:'error'}).catch(()=>null);
    if(response?.status===404)throw new LaunchFailure('当前服务版本过早。请由主机择时更新 D2D 服务，再双击入口。');
    if(!response?.ok)throw new LaunchFailure('无法登记本次页面启动，请稍后双击入口。');
    const {launch}=await response.json();
    if(typeof launch!=='string'||!(/^[a-f0-9]{48}$/.test(launch)))throw new LaunchFailure('本机服务未能确认启动编号。');
    return {id:launch,url:origin+'/#d2d='+ready.key+'&launch='+launch};
  };
  const status=async id=>{
    const response=await fetch(origin+'/api/launch/'+id,{headers,signal:AbortSignal.timeout(1000),redirect:'error'}).catch(()=>null);
    if(response?.status===410)return {state:'expired'};
    return response?.ok?response.json().catch(()=>null):null;
  };
  const attempts=[{method:'default',timeout:10000,open:openDefaultBrowser}];
  for(const {method,executable} of await installedWindowsBrowsers()){
    attempts.push({method,timeout:14000,
      open:url=>openIsolatedWindow({executable,profile:join(data,'browser-profile-'+method),origin,url})});
  }
  return openWithFallback({register,status,onAttempt,attempts});
}
async function openDefaultBrowser(url){
  const code="Start-Process '"+url+"'";
  const child=spawn('powershell.exe',['-NoProfile','-WindowStyle','Hidden','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{windowsHide:true,stdio:'ignore',timeout:5000});
  await new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('exit',code=>code===0?resolve():reject(new LaunchFailure('默认浏览器未能打开。')));
  });
}
const data=process.env.LOCALAPPDATA?join(process.env.LOCALAPPDATA,recovery?'D2D-Hub-Open-Recovery':'D2D-Hub-Open'):null;
let method='none',canRecord=false;
try{
  if(!data)throw new LaunchFailure(messages.ACCESS_DENIED);
  try{await mkdir(data,{recursive:true});canRecord=true;}catch{throw new LaunchFailure(messages.ACCESS_DENIED);}
  const result=await launch(data,value=>{method=value;});
  try{await writeLatestResult(data,{success:true,...result});}
  catch{throw new LaunchFailure('页面已就绪，但无法保存本次启动结果。请检查本机数据目录权限。');}
}catch(error){
  let message=error instanceof LaunchFailure?error.message:'本机 D2D 启动失败，请重新双击入口。';
  if(canRecord){
    try{await writeLatestResult(data,{success:false,method});}
    catch{message+=' 最新启动结果也未能写入。';}
  }
  console.error(message);popup(message);process.exitCode=1;
}