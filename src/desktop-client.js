let desktopConnection,desktopLaunch='';
const launchPattern=/^[a-f0-9]{48}$/;
export const isDesktop=()=>typeof document!=='undefined'&&document.body?.dataset.desktop==='1';
function desktopKey(){
  const params=new URLSearchParams(location.hash.slice(1));
  const key=params.get('d2d')||'';
  if(/^[a-f0-9]{64}$/.test(key)){
    const launch=params.get('launch')||'';
    desktopLaunch=launchPattern.test(launch)?launch:'';
    try{
      sessionStorage.setItem('d2d-desktop-ticket',key);
      if(desktopLaunch)sessionStorage.setItem('d2d-desktop-launch',desktopLaunch);
      else sessionStorage.removeItem('d2d-desktop-launch');
    }catch{}
    history.replaceState(null,'',location.pathname);
    return key;
  }
  try{
    const launch=sessionStorage.getItem('d2d-desktop-launch')||'';
    desktopLaunch=launchPattern.test(launch)?launch:'';
    return sessionStorage.getItem('d2d-desktop-ticket')||'';
  }catch{return '';}
}
export function desktopStorage(){
  if(!isDesktop())return null;
  if(desktopConnection)return desktopConnection;
  const key=desktopKey();
  if(!key)throw Error('请双击「启动 D2D」获取本机访问授权。');
  const cache=new Map();
  const sync=(method,path,body)=>{
    const xhr=new XMLHttpRequest();
    xhr.open(method,path,false);
    xhr.setRequestHeader('X-D2D-Local',key);
    if(body)xhr.setRequestHeader('Content-Type','application/json');
    try{xhr.send(body?JSON.stringify(body):null);}catch{throw Error('本地服务不可用，请保留编辑内容并重新启动 D2D。');}
    let data;
    try{data=JSON.parse(xhr.responseText);}catch{throw Error('无法确认本地服务，未保存。');}
    if(xhr.status<200||xhr.status>=300)throw Error(data.error||'本机存储失败');
    return data;
  };
  if(sync('GET','/health').app!=='D2D-Hub-Open-1')throw Error('服务身份不匹配。');
  const access=name=>'/api/state?key='+encodeURIComponent(name);
  const read=name=>{
    if(!cache.has(name))cache.set(name,sync('GET',access(name)));
    return cache.get(name);
  };
  const write=(name,value)=>{
    const {revision}=read(name);
    const result=sync('PUT',access(name),{value,revision});
    cache.set(name,{value,revision:result.revision});
  };
  desktopConnection={
    getItem:name=>read(name).value,
    setItem:(name,value)=>write(name,String(value)),
    removeItem:name=>write(name,null),
    async confirmPage(launch,stats){
      const res=await fetch('/api/launch/'+launch,{method:'POST',headers:{'X-D2D-Local':key,'Content-Type':'application/json'},body:JSON.stringify(stats),cache:'no-store'});
      return res.ok||res.status===410;
    },
    async image(method,id,body){
      const res=await fetch('/api/image/'+encodeURIComponent(id),{method,body,headers:{'X-D2D-Local':key},cache:'no-store'});
      if(method==='GET'&&res.status===404)return undefined;
      if(!res.ok)throw Error('本机附件读写失败，请从备份恢复或稍后重试');
      return method==='GET'?res.blob():undefined;
    }
  };
  return desktopConnection;
}
let deskReadyPending=false;
export function confirmDeskPage(root,workspace,repo){
  if(!desktopLaunch||deskReadyPending||repo.corrupt||repo.saveState==='error')return;
  const launch=desktopLaunch;
  const panel=root.querySelector('.queue')||root.querySelector('.quick-empty');
  const selector=document.querySelector('#top [data-action="local-space"]');
  if(!panel?.getClientRects().length||!selector?.getClientRects().length)return;
  const demands=repo.value.demands;
  const stats={workspace,demands:demands.length,sources:0,Alibaba:0,Email:0,rows:panel.querySelectorAll('.row').length};
  for(const demand of demands){
    stats.sources+=demand.sources.length;
    const channel=demand.sources[0].channel;
    if(channel==='Alibaba'||channel==='Email')stats[channel]++;
  }
  deskReadyPending=true;
  requestAnimationFrame(()=>requestAnimationFrame(async()=>{
    try{
      if(panel.isConnected&&await desktopStorage().confirmPage(launch,stats)){
        desktopLaunch='';
        try{sessionStorage.removeItem('d2d-desktop-launch');}catch{}
      }
    }catch{
      // The launcher owns the deadline and displays an explicit recovery message.
    }finally{deskReadyPending=false;}
  }));
}
export const d2dStorage=()=>desktopStorage()||window.localStorage;