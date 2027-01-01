import {test,expect,type Page} from '@playwright/test';
import {build} from 'esbuild';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import release from '../../sketchup_offline/version.json';
// 0.9.3 · «Sin material» en la paleta: el pincel despinta (o quita el canto) solo si se elige a propósito.
// Doble de transporte: lo que escribe en el modelo lo prueban las pruebas Ruby.
type Call={action:string;data:Record<string,unknown>};
type Tool={active:boolean;mode?:string;queuedCount:number;options?:Record<string,unknown>;error?:string};
let calls:Call[],tool:Tool;
const item=(id:string,kind='sheet')=>({id,name:id==='photo'?'Roble foto QA':id==='edge'?'Canto QA':id==='skm'?'SKM diseño QA':id==='unready'?'SKM sin verificar QA':'Placa QA',kind,approved:!['photo','skm','unready'].includes(id),sku:'',supplier:'',favorite:false,thicknessMm:18,widthMm:1200,lengthMm:2400,grain:false,compatibleIds:[],price:null,sourceHash:'0'.repeat(64),updatedAt:'2026-10-20',observed:id==='photo'?{photo:{schema:1,designReady:true}}:{}});
async function boot(page:Page,folder:string,props:Record<string,unknown>={},active=false){
 calls=[];tool={active,mode:'sheet',queuedCount:0,...(active?{options:{mode:'sheet',catalogId:'sheet',materialUuid:'sheet-uuid',scope:'unique',immediate:true,immediatePiece:true,paintScope:'piece',side:'both'}}:{})};
 await mkdir(folder,{recursive:true});
 const temp=await mkdtemp(join(tmpdir(),'planos-despintar-entry-'));
 const entry=join(temp,'palette-entry.jsx');
 await writeFile(entry,`import React from ${JSON.stringify(resolve('node_modules/react'))};import {createRoot} from ${JSON.stringify(resolve('node_modules/react-dom/client'))};import Palette from ${JSON.stringify(resolve('sketchup_offline/ui/SmartPaintPalette.tsx'))};createRoot(document.getElementById('root')).render(React.createElement(Palette,{quickMode:true,initialCompact:true,...window.paletteProps,onClose:()=>{},onManage:()=>{},onApplied:()=>{},onCreateMaterial:()=>window.paletteCreate()}));`);
 await build({entryPoints:[entry],absWorkingDir:process.cwd(),outfile:resolve(folder,'app.js'),bundle:true,minify:true,format:'iife',platform:'browser',target:'chrome109',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}}).finally(()=>rm(temp,{recursive:true,force:true}));
 await page.exposeFunction('paletteCreate',()=>undefined);
 await page.exposeFunction('immediateRequest',(raw:string)=>{
  const message=JSON.parse(raw),{action,data}=message;calls.push({action,data});let result:unknown;
  if(action==='diagnostic')result={extensionVersion:release.version};
  else if(action==='smart_palette_load')result={catalog:{schema:1,revision:1,items:props.empty?[]:[item('photo'),item('sheet'),item('edge','edge'),item('skm'),item('unready')]},visuals:{materials:['photo','sheet','edge','skm'].map(id=>({id,designReady:id==='skm',name:id+' real QA',hasTexture:id==='photo'||id==='skm',color:[113,81,55],binding:{uuid:id+'-uuid',catalogId:id,kind:id==='edge'?'edge':'sheet'},issues:[]}))},thumbnails:{photo:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII='},settings:{scope:'all',axes:[0,1],batch:true,paintScope:'face',side:'front'},toolState:tool};
  else if(action==='smart_palette_compact')result={compact:data.compact};
  else if(action==='smart_quick_start'&&props.rejectPhoto&&data.catalogId==='photo')return {version:1,id:message.id,result:null,error:'El UUID cambió; no se aplicó el material.'};
  else if(action==='smart_quick_start'){tool={active:true,mode:data.mode as string,options:{...data},queuedCount:0};result={toolState:tool};}
  else if(action==='smart_tool_stop'){tool={...tool,active:false,queuedCount:0};result={toolState:tool};}
  else if(action==='smart_tool_status')result={toolState:tool};
  else if(action==='viewport_focus')result={focused:false,method:'unsupported'};
  else if(action==='material_extras')result={archivedIds:[],statesRevision:0};
  else throw Error('Unexpected action '+action);
  return {version:1,id:message.id,result,error:null};
 });
 await page.addInitScript(props=>{const w=window as unknown as {paletteProps:unknown;immediateRequest:(raw:string)=>Promise<unknown>;sketchup:{request:(raw:string)=>void};PlanosSantoBridge:{receive:(reply:unknown)=>void}};w.paletteProps=props;w.sketchup={request:raw=>{void w.immediateRequest(raw).then(reply=>w.PlanosSantoBridge.receive(reply));}};},props);
 await page.route('https://immediate.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);await route.fulfill(name==='index.html'?{contentType:'text/html',body:'<!doctype html><html lang="es"><meta charset="utf-8"><link rel="stylesheet" href="app.css"><div id="root"></div><script src="app.js"></script></html>'}:{contentType:name.endsWith('.js')?'text/javascript':'text/css',body:await readFile(resolve(folder,name))});});
 await page.context().setOffline(true);await page.setViewportSize({width:680,height:320});await page.goto('https://immediate.test/index.html');await expect(page.getByRole('button',{name:'Pintar pieza',exact:true})).toBeEnabled();
}
const requests=(action:string)=>calls.filter(call=>call.action===action);
const list=(page:Page)=>page.getByRole('region',{name:'Materiales disponibles para pintar'});
const current=(page:Page)=>page.getByRole('region',{name:'Material activo en la paleta'});
const none=(page:Page)=>list(page).getByRole('button',{name:/^Sin material/});
const push=(page:Page,state:Record<string,unknown>)=>page.evaluate(detail=>{window.dispatchEvent(new CustomEvent('planos-santo-smart-paint',{detail}));},state);

test('sin material: se elige en la lista, despinta y se ve claro',async({page},info)=>{
 await boot(page,info.outputDir,{},true);await expect(none(page)).toHaveAttribute('aria-pressed','false');await none(page).click();
 await expect.poll(()=>requests('smart_quick_start').length).toBe(1);
 expect(requests('smart_quick_start')[0].data).toMatchObject({mode:'sheet',catalogId:'',materialUuid:'',unpaint:true,scope:'unique',immediate:true,immediatePiece:true});
 await expect(current(page)).toContainText('Sin material');await expect(current(page)).toContainText('● Despintando');await expect(none(page)).toHaveAttribute('aria-pressed','true');
 await expect(page.getByText('Clic en las piezas para despintarlas.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Todas las iguales'}).click();await expect.poll(()=>requests('smart_quick_start').length).toBe(2);
 expect(requests('smart_quick_start')[1].data).toMatchObject({unpaint:true,scope:'all',allowShared:true});await expect(page.getByText('Despinta todas las copias; un Ctrl+Z las deshace.',{exact:true})).toBeVisible();
 tool={...tool,hover:{pieceId:'1/1',faceId:'9',name:'Puerta 1',verdict:{ok:true},current:{part:'sheet',state:'painted',name:'Placa QA'}}} as Tool;await push(page,tool);
 await expect(page.locator('.immediate-footer')).toContainText('Despinta: Puerta 1');
 await list(page).getByRole('button',{name:'Placa QA',exact:true}).click();await expect.poll(()=>requests('smart_quick_start').length).toBe(3);
 expect(requests('smart_quick_start')[2].data).not.toHaveProperty('unpaint');expect(requests('smart_quick_start')[2].data).toMatchObject({catalogId:'sheet',scope:'unique'});await expect(current(page)).toContainText('● Pintando');
});

test('sin material en cantos quita el canto y conserva los cantos por clic',async({page},info)=>{
 await boot(page,info.outputDir);await page.getByRole('button',{name:'Pintar canto',exact:true}).click();await expect(none(page)).toContainText('Quita el canto');await none(page).click();
 await expect.poll(()=>requests('smart_quick_start').length).toBe(1);expect(requests('smart_quick_start')[0].data).toMatchObject({mode:'edge',catalogId:'',unpaint:true,edgeCount:1});
 await expect(current(page)).toContainText('● Quitando cantos');await expect(page.getByText('Clic en el canto para quitarlo.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'4 cantos',exact:true}).click();await expect.poll(()=>requests('smart_quick_start').length).toBe(2);expect(requests('smart_quick_start')[1].data).toMatchObject({mode:'edge',unpaint:true,edgeCount:4});
 await page.getByRole('button',{name:'Terminar',exact:true}).click();await expect(current(page)).toContainText('○ Detenido');
 await current(page).getByRole('button',{name:'Quitar cantos',exact:true}).click();await expect.poll(()=>requests('smart_quick_start').length).toBe(3);expect(requests('smart_quick_start')[2].data).toMatchObject({unpaint:true,edgeCount:4});
});

test('un material que desaparece no despinta: la paleta pide elegir',async({page},info)=>{
 await boot(page,info.outputDir,{},true);
 await push(page,{...tool,materialLost:true});await expect(current(page)).toContainText('Falta material');await expect(current(page)).not.toContainText('Pintando');
 await expect(page.getByText('Elegí un material, o «Sin material» para despintar.',{exact:true})).toBeVisible();await expect(none(page)).toHaveAttribute('aria-pressed','false');
 // Desde la vista: «Sin material», y después una elección que falló (Ruby saca la marca).
 const options={mode:'sheet',scope:'unique',immediate:true,immediatePiece:true};
 await push(page,{active:true,mode:'sheet',queuedCount:0,options:{...options,unpaint:true}});await expect(current(page)).toContainText('● Despintando');await expect(list(page).getByRole('button',{name:'Placa QA',exact:true})).toHaveAttribute('aria-pressed','false');
 await push(page,{active:true,mode:'sheet',queuedCount:0,options,error:'Ese material no se pudo usar.'});await expect(current(page)).toContainText('Falta material');await expect(page.getByRole('alert')).toContainText('no se pudo usar');
 expect(requests('smart_quick_start')).toHaveLength(0);
});

test('la tarjeta «Sin material» entra en la paleta angosta',async({page},info)=>{
 await boot(page,info.outputDir,{},true);await none(page).click();await expect(current(page)).toContainText('● Despintando');
 for(const [width,height] of [[680,320],[360,320]]){await page.setViewportSize({width,height});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.screenshot({path:info.outputPath(`despintar-${width}.png`)});}
});

test('sin ninguna placa cargada también se puede despintar y volver a empezar',async({page},info)=>{
 await boot(page,info.outputDir,{empty:true});await expect(list(page)).toContainText('No hay materiales de este tipo');await none(page).click();
 await expect.poll(()=>requests('smart_quick_start').length).toBe(1);expect(requests('smart_quick_start')[0].data).toMatchObject({mode:'sheet',catalogId:'',unpaint:true});
 await expect(current(page)).toContainText('● Despintando');await page.getByRole('button',{name:'Terminar',exact:true}).click();await expect(current(page)).toContainText('○ Detenido');
 await current(page).getByRole('button',{name:'Despintar',exact:true}).click();await expect.poll(()=>requests('smart_quick_start').length).toBe(2);
});
