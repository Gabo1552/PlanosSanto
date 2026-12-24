import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {build} from 'esbuild';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import type {DamagedFile,FichaItem} from '../../sketchup_offline/ui/materialLibraryModel';
// 0.8.54 · Materiales no deja sin salida: dos SketchUp con la misma biblioteca, biblioteca dañada y buscador.
// Contrato UI/puente con dobles en memoria: sin SketchUp ni datos reales. `items` y `revision` son lo guardado en el disco;
// cambiarlos desde la prueba es lo que hace el otro SketchUp.
type Call={action:string;data:Record<string,unknown>};
const uuid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const base=(n:number,patch:Partial<FichaItem>):FichaItem=>({id:uuid(n),name:'',kind:'sheet',sku:'',supplier:'',thicknessMm:null,widthMm:null,lengthMm:null,grain:null,compatibleIds:[],price:null,favorite:false,approved:false,updatedAt:'2026-10-22T00:00:00Z',sourceHash:'0'.repeat(64),observed:{},notes:'',variantOf:null,suggested:null,thicknessesMm:[15,18],...patch});
const savedAt=Date.UTC(2026,10,20,15,5);
let calls:Call[],items:FichaItem[],revision:number,damaged:DamagedFile[],restoreError:string|null,extrasRevision:number;
const requests=(action:string)=>calls.filter(call=>call.action===action);
const DAMAGED='La biblioteca está dañada; no se cambió nada. Abrí Materiales para restaurar la última copia.';
/** Lo que hace el otro SketchUp: guarda y sube la revisión. */
function other(n:number,patch:Partial<FichaItem>|null){items=patch?items.map(item=>item.id===uuid(n)?{...item,...patch}:item):items.filter(item=>item.id!==uuid(n));revision++;}
test.use({timezoneId:'America/Argentina/Buenos_Aires'});
test.beforeEach(()=>{
 calls=[];revision=5;damaged=[];restoreError=null;extrasRevision=0;
 items=[base(1,{name:'Melamina Roble Áspero 18mm',supplier:'Maderera QA',lengthMm:2750,widthMm:1830,grain:true}),base(2,{name:'Melamina Blanca'}),base(3,{name:'Canto Roble',kind:'edge',thicknessMm:0.45,thicknessesMm:[0.45,2],widthMm:22})];
});
async function harness(page:Page,folder:string){
 await mkdir(folder,{recursive:true});
 const temp=await mkdtemp(join(tmpdir(),'planos-archivos-entry-'));const entry=join(temp,'entry.jsx');
 await writeFile(entry,`import React from ${JSON.stringify(resolve('node_modules/react'))};import {createRoot} from ${JSON.stringify(resolve('node_modules/react-dom/client'))};${['style.css','tokens.css','ux-shell.css','ux-layout.css'].map(name=>`import ${JSON.stringify(resolve('sketchup_offline/ui',name))};`).join('')}import Library from ${JSON.stringify(resolve('sketchup_offline/ui/MaterialLibraryPanel.tsx'))};
createRoot(document.getElementById('root')).render(React.createElement(Library,{onEdit:()=>{},onPaint:()=>{},onApplied:()=>{},onClose:()=>{}}));`);
 await build({entryPoints:[entry],absWorkingDir:process.cwd(),outdir:folder,entryNames:'app',bundle:true,minify:true,format:'iife',platform:'browser',target:'chrome88',jsx:'automatic',loader:{'.css':'css','.woff2':'dataurl','.svg':'dataurl','.png':'dataurl'},define:{'process.env.NODE_ENV':'"production"'}}).finally(()=>rm(temp,{recursive:true,force:true}));
 await page.exposeFunction('archivosRequest',(raw:string)=>{
  const {id,action,data}=JSON.parse(raw) as {id:string;action:string;data:Record<string,unknown>};calls.push({action,data});
  const fail=(error:string)=>({version:1,id,result:null,error}),reply=(result:unknown)=>({version:1,id,result,error:null}),catalog=()=>({schema:4,revision,items});
  const broken=(kind:string)=>damaged.some(row=>row.kind===kind);
  if(action==='library_recovery')return reply({damaged});
  if(action==='library_restore'){
   if(restoreError)return fail(restoreError);
   const row=damaged.find(file=>file.kind===data.kind);damaged=damaged.filter(file=>file!==row);if(!row?.backup)items=[];
   return reply({kind:data.kind,count:row?.backup?.count??0,setAside:'catalog-danado-20261224-101500-a1b2c3.json'});
  }
  if(action==='material_extras')return broken('states')?fail('La lista de fichas archivadas está dañada; no se cambió nada. Abrí Materiales para restaurar la última copia.'):reply({archivedIds:[],statesRevision:extrasRevision});
  if(broken('catalog')||broken('assets'))return fail(DAMAGED);
  if(action==='skm_library')return reply({catalog:catalog(),rows:[],materials:[],visuals:[],assetRevision:1,ambiguous:[],autoLink:{changed:0}});
  if('revision' in data&&data.revision!==revision)return fail('La biblioteca cambió en otra ventana. Volvé a cargarla.');
  if(action==='catalog_save'){items=data.items as FichaItem[];revision++;return reply({catalog:catalog(),conflicts:[]});}
  if(action==='catalog_add'){const item=data.item as {name:string;kind:string};items=[...items,base(20+items.length,item)];revision++;return reply({catalog:catalog(),conflicts:[]});}
  throw Error('Unexpected action '+action);
 });
 await page.addInitScript(()=>{const w=window as unknown as {archivosRequest:(raw:string)=>Promise<unknown>;sketchup:{request:(raw:string)=>void};PlanosSantoBridge:{receive:(reply:unknown)=>void}};w.sketchup={request:raw=>{void w.archivosRequest(raw).then(reply=>w.PlanosSantoBridge.receive(reply));}};});
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://archivos.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);await route.fulfill(name==='index.html'?{contentType:'text/html',body:'<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Materiales</title><link rel="stylesheet" href="app.css"></head><body><div id="root" role="main"></div><script src="app.js"></script></body></html>'}:{contentType:name.endsWith('.js')?'text/javascript':'text/css',body:await readFile(resolve(folder,name)).catch(()=>'')});});
 await page.context().setOffline(true);await page.goto('https://archivos.test/index.html');
 await expect(page.getByRole('heading',{name:'Materiales del taller',exact:true})).toBeVisible();
 return errors;
}
const card=(page:Page,name:string)=>page.getByRole('article',{name:`Material ${name}`,exact:true});
const dialog=(page:Page)=>page.getByRole('dialog',{name:/^Propiedades del material/});
const notice=(page:Page)=>page.getByRole('alertdialog');
const nameField=(page:Page)=>dialog(page).getByRole('textbox',{name:'Nombre',exact:true});
async function open(page:Page,name:string){await card(page,name).locator('.material-card-select').click();await expect(dialog(page)).toBeVisible();}
async function axe(page:Page,label:string){
 const {violations,passes}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
 expect(passes.length).toBeGreaterThan(0);
 expect(violations.filter(violation=>['serious','critical'].includes(violation.impact||'')).map(violation=>`${label}: ${violation.id} ${violation.nodes.map(node=>node.target.join(' ')).join(', ')}`)).toEqual([]);
}
/** Capturas a los tres tamaños: nada cortado de costado y un solo botón oscuro en la sección. */
async function shots(page:Page,path:(name:string)=>string,label:string,section:string,primaries:number){
 for(const [width,height] of [[1536,864],[1100,700],[440,800]]){
  await page.setViewportSize({width,height});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),{message:`${label} a ${width}`}).toBeLessThanOrEqual(0);
  expect(await page.locator(section).evaluate(node=>[node,...node.querySelectorAll('button,p,li,strong')].filter(part=>{const box=part.getBoundingClientRect();return box.left<-1||box.right>window.innerWidth+1||part.scrollWidth>part.clientWidth+1&&part.tagName==='BUTTON';}).map(part=>part.textContent))).toEqual([]);
  await expect(page.locator(`${section} button.primary`)).toHaveCount(primaries);
  await page.screenshot({path:path(`${label}-${width}.png`)});
 }
 await page.setViewportSize({width:1280,height:800});
}

test('otro SketchUp guardó otra ficha: la mía se guarda sola, sin preguntar y sin pisar la suya',async({page},info)=>{
 const errors=await harness(page,info.outputDir);
 await open(page,'Melamina Roble Áspero 18mm');await nameField(page).fill('Melamina Roble QA');
 other(2,{supplier:'Maderera Norte'});
 await dialog(page).getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(dialog(page)).toHaveCount(0);await expect(card(page,'Melamina Roble QA')).toBeVisible();
 expect(items.map(item=>[item.name,item.supplier])).toEqual([['Melamina Roble QA','Maderera QA'],['Melamina Blanca','Maderera Norte'],['Canto Roble','']]);
 expect(requests('catalog_save').map(call=>call.data.revision)).toEqual([5,6]);expect(errors).toEqual([]);
});

test('otro SketchUp cambió la misma ficha: se muestra, nada se guarda solo y se elige',async({page},info)=>{
 const errors=await harness(page,info.outputDir);
 await open(page,'Melamina Roble Áspero 18mm');await nameField(page).fill('Melamina Roble QA');
 other(1,{name:'Melamina Roble Norte',supplier:'Maderera Norte'});const theirs=structuredClone(items);
 const apply=dialog(page).getByRole('button',{name:'Aplicar',exact:true});await apply.click();
 await expect(notice(page)).toContainText('Otro SketchUp cambió esta ficha');
 await expect(notice(page).getByRole('listitem')).toHaveText(['Nombre: ahora «Melamina Roble Norte», vos escribiste «Melamina Roble QA»','Proveedor: ahora «Maderera Norte»']);
 await expect(notice(page).getByRole('button',{name:'Seguir editando',exact:true})).toBeFocused();expect(items).toEqual(theirs);
 await shots(page,name=>info.outputPath(name),'conflicto','.material-conflict',1);await axe(page,'conflicto');
 // Escape vuelve al formulario con lo escrito; insistir vuelve a preguntar.
 await page.keyboard.press('Escape');await expect(notice(page)).toHaveCount(0);await expect(apply).toBeFocused();await expect(nameField(page)).toHaveValue('Melamina Roble QA');
 await apply.click();await expect(notice(page)).toBeVisible();expect(items).toEqual(theirs);
 // Si lo cambia otra vez mientras se decide, se pregunta de nuevo con lo último.
 other(1,{name:'Melamina Roble Sur'});
 await notice(page).getByRole('button',{name:'Guardar lo mío',exact:true}).click();
 await expect(notice(page).getByRole('listitem')).toHaveText(['Nombre: ahora «Melamina Roble Sur», vos escribiste «Melamina Roble QA»']);expect(items[0].name).toBe('Melamina Roble Sur');
 await notice(page).getByRole('button',{name:'Guardar lo mío',exact:true}).click();
 await expect(dialog(page)).toHaveCount(0);expect(items[0]).toMatchObject({name:'Melamina Roble QA',supplier:'Maderera Norte'});expect(errors).toEqual([]);
});

test('«Descartar lo mío» deja la ficha como la guardó el otro y no escribe',async({page},info)=>{
 await harness(page,info.outputDir);
 await open(page,'Melamina Blanca');await nameField(page).fill('Blanco mío');other(2,{name:'Blanco del otro'});
 await dialog(page).getByRole('button',{name:'Aplicar',exact:true}).click();
 await notice(page).getByRole('button',{name:'Descartar lo mío',exact:true}).click();
 await expect(notice(page)).toHaveCount(0);await expect(nameField(page)).toHaveValue('Blanco del otro');expect(items[1].name).toBe('Blanco del otro');
 expect(requests('catalog_save')).toHaveLength(1);
});

test('otro SketchUp quitó la ficha: lo escrito sigue y se puede guardar de nuevo',async({page},info)=>{
 await harness(page,info.outputDir);
 await open(page,'Melamina Blanca');await nameField(page).fill('Blanco QA');other(2,null);
 await dialog(page).getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(notice(page)).toContainText('Esta ficha ya no está en la biblioteca');await expect(nameField(page)).toHaveValue('Blanco QA');expect(items).toHaveLength(2);
 await notice(page).getByRole('button',{name:'Guardarla de nuevo',exact:true}).click();
 await expect(dialog(page)).toHaveCount(0);await expect(card(page,'Blanco QA')).toBeVisible();expect(items).toHaveLength(3);
});

test('favorito y ficha nueva también se guardan sobre lo que dejó el otro SketchUp',async({page},info)=>{
 await harness(page,info.outputDir);
 other(1,{supplier:'Maderera Norte'});
 await card(page,'Melamina Blanca').getByRole('button',{name:/favorit/i}).click();
 await expect.poll(()=>items.map(item=>[item.supplier,item.favorite])).toEqual([['Maderera Norte',false],['',true],['',false]]);
 other(1,{supplier:'Maderera Sur'});
 await page.getByRole('button',{name:'Crear',exact:true}).click();await page.getByRole('button',{name:'Ficha nueva…',exact:true}).click();
 const fresh=page.getByRole('dialog',{name:/^Nueva ficha/});await fresh.getByRole('textbox',{name:'Nombre',exact:true}).fill('Pino QA');
 await fresh.getByRole('button',{name:'Crear ficha',exact:true}).click();
 await expect(fresh).toHaveCount(0);expect(items.map(item=>item.name)).toContain('Pino QA');expect(items.filter(item=>item.name==='Pino QA')).toHaveLength(1);expect(items[0].supplier).toBe('Maderera Sur');
});

test('biblioteca dañada: Materiales ofrece la última copia con fecha y cantidad, y restaura solo al confirmar',async({page},info)=>{
 damaged=[{kind:'catalog',backup:{name:'catalog-4-abcdef.json',savedAt,count:3}}];
 const errors=await harness(page,info.outputDir),region=page.getByRole('region',{name:'Biblioteca dañada'});
 await expect(region).toContainText('La biblioteca de materiales está dañada.');await expect(region).toContainText(/20\/11\/2026,? 12:05/);await expect(region).toContainText('3 fichas');
 await expect(region).toContainText('El archivo dañado queda aparte, no se borra.');
 await expect(page.getByRole('button',{name:'Crear',exact:true})).toBeDisabled();
 await shots(page,name=>info.outputPath(name),'danada','.material-recovery',0);await axe(page,'dañada');
 await region.getByRole('button',{name:'Restaurar esta copia…',exact:true}).click();
 await expect(region.getByRole('button',{name:/^Sí, restaurar la copia del 20\/11\/2026/})).toBeFocused();expect(requests('library_restore')).toHaveLength(0);
 await shots(page,name=>info.outputPath(name),'confirmar','.material-recovery',1);await axe(page,'confirmar');
 await region.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(region.getByRole('button',{name:'Restaurar esta copia…',exact:true})).toBeVisible();expect(requests('library_restore')).toHaveLength(0);
 // Si falla, se dice por qué y la opción sigue.
 restoreError='No se pudo restaurar la copia: no queda espacio en el disco. El archivo dañado sigue en su lugar.';
 await region.getByRole('button',{name:'Restaurar esta copia…',exact:true}).click();await region.getByRole('button',{name:/^Sí, restaurar/}).click();
 await expect(region).toContainText('no queda espacio en el disco');restoreError=null;
 await region.getByRole('button',{name:/^Sí, restaurar/}).click();
 await expect(region).toHaveCount(0);await expect(card(page,'Melamina Blanca')).toBeVisible();
 await expect(page.getByText('El archivo dañado quedó en la carpeta de copias como «catalog-danado-20261224-101500-a1b2c3.json».',{exact:false})).toBeVisible();
 expect(requests('library_restore').map(call=>call.data)).toEqual([1,2].map(()=>({kind:'catalog',backup:'catalog-4-abcdef.json',confirmed:true})));expect(errors).toEqual([]);
});

test('sin copia buena se puede empezar vacía, y la lista de archivadas dañada no tapa la biblioteca',async({page},info)=>{
 damaged=[{kind:'states',backup:null}];
 await harness(page,info.outputDir);const region=page.getByRole('region',{name:'Biblioteca dañada'});
 await expect(card(page,'Melamina Blanca')).toBeVisible();await expect(region).toContainText('La lista de fichas archivadas está dañada.');await expect(region).toContainText('No hay ninguna copia buena');
 await region.getByRole('button',{name:'Empezar vacía…',exact:true}).click();await region.getByRole('button',{name:'Sí, empezar vacía',exact:true}).click();
 await expect(region).toHaveCount(0);expect(requests('library_restore')[0].data).toEqual({kind:'states',backup:null,confirmed:true});
});

test('la biblioteca se daña con una ficha abierta: lo escrito queda, se restaura desde ahí y se guarda',async({page},info)=>{
 await harness(page,info.outputDir);
 await open(page,'Melamina Blanca');await nameField(page).fill('Blanco QA');
 damaged=[{kind:'catalog',backup:{name:'catalog-4-abcdef.json',savedAt,count:3}}];
 await dialog(page).getByRole('button',{name:'Aplicar',exact:true}).click();
 const region=dialog(page).getByRole('region',{name:'Biblioteca dañada'});await expect(region).toBeVisible();await expect(nameField(page)).toHaveValue('Blanco QA');
 await shots(page,name=>info.outputPath(name),'danada-ficha','.material-recovery',0);
 await region.getByRole('button',{name:'Restaurar esta copia…',exact:true}).click();await region.getByRole('button',{name:/^Sí, restaurar/}).click();
 await expect(region).toHaveCount(0);await expect(nameField(page)).toHaveValue('Blanco QA');
 await dialog(page).getByRole('button',{name:'Aplicar',exact:true}).click();await expect(dialog(page)).toHaveCount(0);expect(items[1].name).toBe('Blanco QA');
});

test('el buscador encuentra palabras en cualquier orden y sin acentos',async({page},info)=>{
 await harness(page,info.outputDir);
 const search=page.getByRole('searchbox').first();await search.fill('aspero melamina');
 await expect(page.getByRole('article',{name:/^Material /})).toHaveCount(1);await expect(card(page,'Melamina Roble Áspero 18mm')).toBeVisible();
 await search.fill('roble');await expect(page.getByRole('article',{name:/^Material /})).toHaveCount(2);
});
