import {createServer} from 'node:http';
import {timingSafeEqual,createHmac} from 'node:crypto';
import {openDeskStore,validDeskKey,validDeskImage} from './desktop-store.mjs';
import {desktopLaunchRegistry,launchIdPattern} from './desktop-ready.mjs';
const maxBody=42*1024*1024;
function equalKey(a,b){
  if(typeof a!=='string'||!(/^[a-f0-9]{64}$/.test(a))||a.length!==b.length)return false;
  return timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
async function readBody(req,limit){
  if(Number(req.headers['content-length']||0)>limit)throw Error('请求超过容量限制');
  const chunks=[];
  let size=0;
  for await(const bytes of req){
    size+=bytes.length;
    if(size>limit)throw Error('请求超过容量限制');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}
export function desktopService({database,key,port=48883,html}){
  const store=openDeskStore(database);
  const launches=desktopLaunchRegistry(store);
  const origin='http://127.0.0.1:'+port;
  const served=html.replace("img-src data: blob:;","img-src data: blob:; connect-src 'self';")
    .replace('<body>','<body data-desktop="1">');
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Frame-Options','DENY');
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
    if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!=='127.0.0.1:'+port||
      req.headers.origin&&req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site'||
      req.headers['sec-fetch-site']==='same-site'||req.method==='OPTIONS')return send(403,{error:'请求来源无效'});
    if(req.method==='GET'&&req.url==='/'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(served);
    }
    const challenge=req.method==='GET'&&/^\/identity\/([a-f0-9]{48})$/.exec(req.url);
    if(challenge)return send(200,{app:'D2D-Hub-Open-1',proof:createHmac('sha256',key).update(challenge[1]).digest('hex')});
    if(!equalKey(req.headers['x-d2d-local'],key))return send(403,{error:'请从 D2D 桌面入口打开'});
    try{
      if(req.url==='/health'&&req.method==='GET')return send(200,{app:'D2D-Hub-Open-1'});
      const url=new URL(req.url,origin);
      if(url.pathname==='/api/launch'&&req.method==='POST'){
        const launch=launches.register();
        return launch?send(201,{launch}):send(503,{error:'当前无法登记启动，请稍后重试'});
      }
      if(url.pathname.startsWith('/api/launch/')){
        const launch=url.pathname.slice('/api/launch/'.length);
        if(!launchIdPattern.test(launch))return send(404,{error:'启动编号无效'});
        if(req.method==='GET'){
          const status=launches.status(launch);
          return status?send(200,status):send(410,{error:'本次启动已过期'});
        }
        if(req.method==='POST'){
          const input=JSON.parse(await readBody(req,512));
          const code=launches.confirm(launch,input);
          return send(code,code===200?{ready:true}:{error:'页面统计尚未确认'});
        }
      }
      if(url.pathname==='/api/state'){
        const name=url.searchParams.get('key')||'';
        if(!validDeskKey(name))return send(400,{error:'存储键无效'});
        if(req.method==='GET')return send(200,store.read(name));
        if(req.method==='PUT'){
          const input=JSON.parse(await readBody(req,maxBody));
          const saved=store.write(name,input.value,input.revision);
          return saved?send(200,saved):send(409,{error:'另一窗口已保存更新。请复制当前未保存内容，刷新后合并重试。'});
        }
      }
      if(url.pathname.startsWith('/api/image/')){
        const id=url.pathname.slice(11);
        if(!validDeskImage(id))return send(400,{error:'附件编号无效'});
        if(req.method==='GET'){
          const image=store.getImage(id);
          if(!image)return send(404,{error:'本机附件未找到'});
          res.writeHead(200,{'Content-Type':'image/jpeg'});return res.end(image);
        }
        if(req.method==='PUT'){store.addImage(id,await readBody(req,350000));return send(201,{});}
        if(req.method==='DELETE'){store.removeOrphan(id);return send(200,{});}
      }
      return send(404,{error:'入口不存在'});
    }catch(error){
      if(!res.headersSent)send(400,{error:error instanceof SyntaxError?'数据格式无效':'本地保存或读取失败，请检查容量、备份及数据格式。'});
      else res.end();
    }
  });
  server.requestTimeout=30000;
  server.once('close',()=>store.close());
  return {server,store,origin,listen:()=>new Promise((resolve,reject)=>{
    server.once('error',error=>{store.close();reject(error);});
    server.listen(port,'127.0.0.1',resolve);
  })};
}