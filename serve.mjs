import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const html=await readFile(new URL('index.html',import.meta.url));
const port=Number(process.argv[2] || 4173);
createServer((req,res)=>{
  if (!['/','/index.html'].includes(req.url)) {
    res.writeHead(404).end(); return;
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(html);
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port));