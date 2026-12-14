import {readFile,writeFile} from 'node:fs/promises';
const root = new URL('./',import.meta.url);
const read = file => readFile(new URL('src/'+file,root),'utf8');
const modules=['domain.js','local-domain.js','inbox-domain.js','inbox-images.js','agent-domain.js','agent-adapter.js','local-query-adapter.js','desktop-client.js','repository.js','adapters.js','seed.js','local-workspaces.js','local-io.js','ui.js','local-view.js','agent-view.js','inbox-view.js','overview.js','collection.js','collaboration.js','tracking.js','inbox-ui.js','quick-inbox.js','task-rows.js','local-ui.js','app.js'];
const scripts = await Promise.all(modules.map(read));
// 源文件使用静态具名导入，构建时按依赖顺序拼接为离线闭包。
const js = scripts.map(source=>source.replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'')).join('\n');
const css = await read('style.css');
const html = (await read('shell.html')).replace('/*CSS*/',()=>css).replace('/*JS*/',()=>'(()=>{\n"use strict";\n'+js+'\n})();');
await writeFile(new URL('index.html',root),html);
console.log('已构建 index.html');