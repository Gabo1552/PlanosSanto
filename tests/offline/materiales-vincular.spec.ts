import {test,expect,type Page} from '@playwright/test';
import {build} from 'esbuild';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
// RB-06 (0.8.46): abrir Materiales no vincula nada; muestra lo que se vincularía y el botón «Vincular» lo hace.
test.setTimeout(20_000);
type Call={action:string;data:Record<string,unknown>};let calls:Call[],errors:string[];
test.afterEach(()=>expect(errors).toEqual([]));
const item={id:'qa-roble',name:'Roble QA',kind:'sheet',sku:'',supplier:'',thicknessMm:18,widthMm:null,lengthMm:null,grain:null,compatibleIds:[],price:null,favorite:false,approved:false,updatedAt:'',sourceHash:'',observed:{},thicknessesMm:[18],widthsMm:[]};
async function mount(page:Page,folder:string){
 errors=[];page.on('pageerror',error=>errors.push(error.message));calls=[];let linked=false;
 await mkdir(folder,{recursive:true});const entry=join(folder,'entry.tsx');await writeFile(entry,`import React from ${JSON.stringify(resolve('node_modules/react'))};import{createRoot}from ${JSON.stringify(resolve('node_modules/react-dom/client'))};import Library from ${JSON.stringify(resolve('sketchup_offline/ui/MaterialLibraryPanel.tsx'))};createRoot(document.getElementById('root')).render(<Library onEdit={()=>{}} onPaint={()=>{}}/>);`);
 await build({entryPoints:[entry],nodePaths:[resolve('node_modules')],bundle:true,outfile:join(folder,'app.js'),jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},format:'iife',platform:'browser'});
 await page.exposeFunction('modelRequest',(raw:string)=>{const {action,data,id}=JSON.parse(raw);calls.push({action,data});let result:unknown;
  if(action==='skm_library')result={catalog:{schema:4,revision:1,items:[item]},rows:[],assetRevision:1,ambiguous:[],
   materials:[{id:'901',name:'Roble QA',color:[135,100,60],hasTexture:false,binding:linked?{catalogId:item.id,kind:'sheet',uuid:'uuid-qa'}:null}],
   autoLink:linked?{changed:0,pending:0,proposed:[]}:{changed:0,pending:2,proposed:[{type:'bind',materialId:'901',name:'Roble QA',catalogId:item.id,message:'se vincula por nombre'},{type:'relink',materialId:'902',name:'Blanco oficina',catalogId:'qa-blanco',message:'su ficha no está en esta biblioteca (puede ser de otra PC); se vuelve a vincular por nombre'}]}};
  else if(action==='material_extras')result={archivedIds:[]};
  else if(action==='material_link_auto'){linked=true;result={changed:2,linked:[],stale:true};}
  else throw Error('Unexpected action '+action);
  return {version:1,id,result,error:null};});
 await page.addInitScript(()=>{const w=window as unknown as {modelRequest:(s:string)=>Promise<unknown>;sketchup:unknown;PlanosSantoBridge:{receive:(v:unknown)=>void}};w.sketchup={request:(s:string)=>w.modelRequest(s).then(v=>w.PlanosSantoBridge.receive(v))};});
 await page.route('https://materiales-vincular.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);await route.fulfill(name==='index.html'?{contentType:'text/html',body:'<html lang="es"><head><meta charset="utf-8"><title>Vincular QA</title></head><body><main id="root"></main><script src="app.js"></script></body></html>'}:{body:await readFile(join(folder,name)),contentType:'text/javascript'});});
 await page.goto('https://materiales-vincular.test/index.html');await expect(page.getByRole('heading',{name:'Materiales del taller',exact:true})).toBeVisible();
}
test('abrir Materiales no vincula: avisa lo pendiente y «Vincular» lo hace en un paso',async({page},info)=>{
 await mount(page,info.outputDir);
 const pending=page.getByRole('heading',{name:'2 materiales del modelo pueden vincularse con su ficha'});await expect(pending).toBeVisible();
 await expect(page.getByText('«Blanco oficina»: su ficha no está en esta biblioteca (puede ser de otra PC); se vuelve a vincular por nombre.')).toBeVisible();
 expect(calls.map(call=>call.action)).not.toContain('material_link_auto');
 await page.getByRole('button',{name:'Vincular 2 materiales'}).click();
 await expect(page.getByText('2 materiales del modelo quedaron vinculados con su ficha. Ctrl+Z en SketchUp lo deshace.')).toBeVisible();
 await expect(pending).toHaveCount(0);
 expect(calls.filter(call=>call.action==='material_link_auto')).toHaveLength(1);
});
