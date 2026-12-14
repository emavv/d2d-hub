import {DatabaseSync} from 'node:sqlite';
import {decode} from './src/repository.js';

const deskIndex='d2d-local-workspaces-v1';
export const deskChoice='d2d-local-workspace-active';
const imagePattern=/^IMG-[a-f\d-]{36}$/;
const kvPattern=/^(d2d-hub-v1|d2d-local-(?:personal|sample|event|workspaces-v1|workspace-active|restore-[a-f\d-]{36})|d2d-quick-draft-[a-z\d-]{1,60}|d2d-desktop-draft-[a-z\d-]{1,90})$/;
export const validDeskKey=key=>kvPattern.test(key);
export const validDeskImage=id=>imagePattern.test(id);
export function workspaceStats(db){
  const counts={Alibaba:0,Email:0};
  let sources=0;
  for(const d of db.demands){
    sources+=d.sources.length;
    const c=d.sources[0].channel;
    if(Object.hasOwn(counts,c))counts[c]++;
  }
  return {demands:db.demands.length,sources,...counts};
}
export function openDeskStore(path){
  const db=new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok'){db.close();throw Error('数据库校验失败');}
  db.exec(`
    CREATE TABLE IF NOT EXISTS state(key TEXT PRIMARY KEY, value TEXT, revision INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS versions(key TEXT NOT NULL, revision INTEGER NOT NULL, value TEXT, PRIMARY KEY(key,revision));
  `);
  const get=db.prepare('SELECT value,revision FROM state WHERE key=?');
  const set=db.prepare('INSERT INTO state VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision');
  const saveVersion=db.prepare('INSERT OR IGNORE INTO versions VALUES(?,?,?)');
  const trim=db.prepare('DELETE FROM versions WHERE key=? AND revision < ?');
  const imageGet=db.prepare('SELECT bytes FROM images WHERE id=?');
  const imageAdd=db.prepare('INSERT INTO images VALUES(?,?)');
  const transaction=fn=>{
    db.exec('BEGIN IMMEDIATE');
    try {const result=fn();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  const read=key=>get.get(key)||{value:null,revision:0};
  function write(key,value,expected){
    if(!validDeskKey(key)||!Number.isSafeInteger(expected)||expected<0||value!==null&&typeof value!=='string')throw Error('保存参数无效');
    if(key.startsWith('d2d-quick-draft-')&&value?.length>4000)throw Error('草稿超过长度');
    const business=key==='d2d-hub-v1'||/^d2d-local-(personal|sample|event|restore-)/.test(key);
    const model=business&&value!==null?decode(value):null;
    if(key.startsWith('d2d-desktop-draft-')&&value?.length>50000)throw Error('草稿超过容量');
    if(key===deskIndex&&value===null)throw Error('不能清空业务工作区或索引');
    return transaction(()=>{
      const previous=read(key);
      if(previous.revision!==expected)return null;
      if(model)for(const d of model.demands)for(const s of d.sources)if(s.image&&imageGet.get(s.image.id)?.bytes.length!==s.image.size)throw Error('附件不完整');
      const revision=expected+1;
      if(business&&previous.value!==null){saveVersion.run(key,expected,previous.value);trim.run(key,Math.max(0,expected-7));}
      set.run(key,value,revision);
      return {revision};
    });
  }
  function addImage(id,bytes){
    if(!validDeskImage(id)||!bytes.length||bytes.length>350000||bytes[0]!==255||bytes[1]!==216)throw Error('附件格式或容量无效');
    imageAdd.run(id,bytes);
  }
  return {read,write,getImage:id=>imageGet.get(id)?.bytes,addImage,
    removeOrphan(id){
      const needle='"'+id+'"';
      const used=db.prepare('SELECT 1 FROM state WHERE instr(value,?)>0 UNION SELECT 1 FROM versions WHERE instr(value,?)>0 LIMIT 1').get(needle,needle);
      if(!used)db.prepare('DELETE FROM images WHERE id=?').run(id);
    },close:()=>db.close()};
}