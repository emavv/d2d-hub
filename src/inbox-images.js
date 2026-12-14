import {imageRefValid} from './inbox-domain.js';
import {desktopStorage} from './desktop-client.js';
const imageBudget=24*1024*1024;
let imageDb;
function openImages(){
  return imageDb??=new Promise((resolve,reject)=>{
    const request=indexedDB.open('d2d-hub-images',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('images');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=request.onblocked=()=>reject(Error('无法打开本地图片存储'));
  }).catch(error=>{imageDb=null;throw error;});
}
async function imageTx(mode,operation){
  const desktop=desktopStorage();
  if(desktop){
    const pending=[];
    const io={get:id=>desktop.image('GET',id),add:(blob,id)=>{const write=desktop.image('PUT',id,blob);pending.push(write);return write;},delete:id=>desktop.image('DELETE',id)};
    const result=operation(io);
    if(pending.length)await Promise.all(pending);
    return result;
  }
  const db=await openImages();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('images',mode);
    const result=operation(tx.objectStore('images'));
    tx.oncomplete=()=>resolve(result?.result);
    tx.onabort=tx.onerror=()=>reject(Error('本地图片保存失败，请检查浏览器容量和权限'));
  });
}
export async function compressImage(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file?.type)||file.size>15*1024*1024)throw Error('请选择 15 MB 以内的 PNG、JPEG 或 WebP 图片');
  const h=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const type=h[0]===255&&h[1]===216?'image/jpeg':h[0]===137&&h[1]===80&&h[2]===78&&h[3]===71?'image/png':
    String.fromCharCode(...h.slice(0,4))==='RIFF'&&String.fromCharCode(...h.slice(8))==='WEBP'?'image/webp':'';
  if(type!==file.type)throw Error('图片内容与文件类型不符');
  let bitmap;
  try{bitmap=await createImageBitmap(file);}catch{throw Error('图片无法解码，请换一张');}
  try{
    const canvas=document.createElement('canvas');
    for(const limit of [1600,1200,900,650]){
      const ratio=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.82));
      if(blob?.size&&blob.size<=350000)return blob;
    }
  }finally{bitmap.close();}
  throw Error('图片压缩未达到容量限制，请裁剪后重试');
}
const attachmentRefs=db=>new Map(db.demands.flatMap(d=>d.sources.filter(s=>s.image).map(s=>[s.image.id,s.image])));
const readInboxImage=id=>imageTx('readonly',store=>store.get(id));
export const deleteInboxImage=id=>imageTx('readwrite',store=>store.delete(id));
export async function writeInboxImage(blob,db){
  if([...attachmentRefs(db).values()].reduce((n,r)=>n+r.size,blob.size)>imageBudget)throw Error('图片已达 24 MB 上限，请先备份');
  const ref={id:'IMG-'+crypto.randomUUID(),size:blob.size};
  await imageTx('readwrite',store=>store.add(blob,ref.id));return ref;
}
export async function readImageUrl(id){
  const blob=await readInboxImage(id);
  if(!blob)throw Error('截图在当前浏览器中缺失，请恢复备份');
  return URL.createObjectURL(blob);
}
export async function exportInboxBackup(db){
  const refs=attachmentRefs(db);
  if(!refs.size)return JSON.stringify(db,null,2);
  const images={};
  for(const ref of refs.values()){
    const blob=await readInboxImage(ref.id);
    if(!blob||blob.size!==ref.size)throw Error('截图缺失，无法生成完整备份：'+ref.id);
    const bytes=new Uint8Array(await blob.arrayBuffer());
    let binary='';
    for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
    images[ref.id]=btoa(binary);
  }
  return JSON.stringify({format:'d2d-inbox-1',db,images});
}
export async function restoreInboxBackup(raw,decodeData,commitData){
  const parsed=JSON.parse(raw);
  if(parsed?.format!=='d2d-inbox-1'){
    if(attachmentRefs(decodeData(raw)).size)throw Error('备份缺少截图数据');
    commitData(raw);return;
  }
  const encoded=JSON.stringify(parsed.db),refs=attachmentRefs(decodeData(encoded));
  if(!parsed.images||Object.keys(parsed.images).length!==refs.size||
    [...refs.values()].reduce((n,r)=>n+r.size,0)>imageBudget)throw Error('备份图片清单或容量不符');
  const incoming=[];
  for(const ref of refs.values()){
    const text=parsed.images[ref.id];
    if(!imageRefValid(ref)||typeof text!=='string'||text.length!==4*Math.ceil(ref.size/3))throw Error('截图备份格式不符');
    const bytes=Uint8Array.from(atob(text),c=>c.charCodeAt(0));
    if(bytes.length!==ref.size||bytes[0]!==255||bytes[1]!==216)throw Error('备份截图损坏');
    const blob=new Blob([bytes],{type:'image/jpeg'});
    try{const bitmap=await createImageBitmap(blob);bitmap.close();}catch{throw Error('备份截图无法解码');}
    const existing=await readInboxImage(ref.id);
    if(existing){
      const saved=new Uint8Array(await existing.arrayBuffer());
      if(saved.length!==bytes.length||saved.some((v,i)=>v!==bytes[i]))throw Error('备份截图编号与本地内容冲突');
    }else incoming.push([ref.id,blob]);
  }
  if(incoming.length)await imageTx('readwrite',store=>{for(const [id,blob] of incoming)store.add(blob,id);});
  try{commitData(encoded);}catch(error){await Promise.allSettled(incoming.map(([id])=>deleteInboxImage(id)));throw error;}
}