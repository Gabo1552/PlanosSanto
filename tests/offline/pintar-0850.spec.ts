import {test,expect,type Locator,type Page} from '@playwright/test';
import {build} from 'esbuild';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
// 0.8.50 · Pintar (hallazgos H2 y H4 a H9). Doble de transporte: no afirma nada del foco real de SketchUp
// ni del dibujo en la vista; eso queda para las suites Ruby y la validación en SketchUp.
type Call={action:string;data:Record<string,unknown>};
type Tool={active:boolean;mode?:string;queuedCount:number;options?:Record<string,unknown>;[key:string]:unknown};
type Row={id:string;name:string;kind?:string;thicknessesMm?:number[]};
let calls:Call[],tool:Tool,dirty:string,errors:string[];
const DEFAULT:Row[]=[{id:'blanco',name:'Blanco Nature 18'},{id:'roble18',name:'Roble Kendal 18'},{id:'roble25',name:'Roble Kendal 25'},{id:'nordica',name:'Melamina Línea Madera Nórdica Texturada 07',thicknessesMm:[15,18]},{id:'nordica2',name:'Melamina Línea Madera Nórdica Texturada 08'},{id:'mayus',name:'MELAMINA HAMMAM MATE 18'},{id:'canto',name:'Canto Blanco 22',kind:'edge'}];
const optionsFor=(id:string,mode='sheet')=>({mode,catalogId:id,materialUuid:id+'-uuid',scope:'unique',immediate:true,immediatePiece:mode==='sheet',paintScope:'piece',side:'both',edgeCount:1});
async function boot(page:Page,folder:string,{rows=DEFAULT,active,size={width:680,height:320},project}:{rows?:Row[];active?:Record<string,unknown>;size?:{width:number;height:number};project?:string[]}={}){
 calls=[];dirty='';errors=[];tool=active?{active:true,mode:String(active.mode),queuedCount:0,options:active}:{active:false,mode:'sheet',queuedCount:0};
 page.on('pageerror',error=>errors.push(error.message));
 await mkdir(folder,{recursive:true});const temp=await mkdtemp(join(tmpdir(),'planos-pintar50-')),entry=join(temp,'entry.jsx');
 await writeFile(entry,`import React from ${JSON.stringify(resolve('node_modules/react'))};import {createRoot} from ${JSON.stringify(resolve('node_modules/react-dom/client'))};import Palette from ${JSON.stringify(resolve('sketchup_offline/ui/SmartPaintPalette.tsx'))};import ${JSON.stringify(resolve('sketchup_offline/ui/components.css'))};createRoot(document.getElementById('root')).render(React.createElement(Palette,{quickMode:true,initialCompact:true,onClose:()=>{},onManage:()=>{},onApplied:()=>{},onCreateMaterial:()=>{}}));`);
 await build({entryPoints:[entry],absWorkingDir:process.cwd(),outfile:resolve(folder,'app.js'),bundle:true,minify:true,format:'iife',platform:'browser',target:'chrome88',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}}).finally(()=>rm(temp,{recursive:true,force:true}));
 const items=rows.map(row=>({kind:'sheet',approved:true,sku:'',supplier:'',favorite:false,thicknessMm:null,widthMm:1200,lengthMm:2400,grain:false,compatibleIds:[],price:null,sourceHash:'0'.repeat(64),updatedAt:'2026-12-20',observed:{},...row}));
 await page.exposeFunction('pintarRequest',(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);calls.push({action,data});let result:unknown;
  if(action==='smart_palette_load')result={catalog:{schema:1,revision:1,items},visuals:{materials:items.map(item=>({id:item.id,name:item.name,hasTexture:false,color:[150,120,90],binding:project?null:{uuid:item.id+'-uuid',catalogId:item.id,kind:item.kind},issues:[]}))},paintStates:Object.fromEntries(items.map(item=>[item.id,{state:'ready',message:''}])),...(project?{projectMaterials:{ids:project}}:{}),settings:{scope:'unique'},toolState:tool};
  else if(action==='smart_palette_compact')result={compact:true};
  else if(action==='material_extras')result={archivedIds:[]};
  else if(action==='viewport_focus')result={focused:false,method:'unsupported'};
  else if(action==='smart_quick_start'){if(dirty)return {version:1,id,result:null,error:dirty};tool={active:true,mode:data.mode,options:data,queuedCount:0};result={toolState:tool};}
  else if(action==='smart_sample_start'){tool={active:true,mode:'sample',queuedCount:0,sampleSequence:0,sample:null};result={toolState:tool};}
  else if(action==='smart_tool_stop'){tool={active:false,mode:tool.mode,queuedCount:0};result={toolState:tool};}
  else if(action==='smart_tool_status')result={toolState:tool};
  else return {version:1,id,result:null,error:'Acción inesperada '+action};
  return {version:1,id,result,error:null};
 });
 await page.addInitScript(()=>{const w=window as unknown as {pintarRequest:(raw:string)=>Promise<unknown>;sketchup:{request:(raw:string)=>void};PlanosSantoBridge:{receive:(reply:unknown)=>void}};w.sketchup={request:raw=>{void w.pintarRequest(raw).then(reply=>w.PlanosSantoBridge.receive(reply));}};});
 await page.route('https://pintar.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);await route.fulfill(name==='index.html'?{contentType:'text/html',body:'<!doctype html><html lang="es"><meta charset="utf-8"><link rel="stylesheet" href="app.css"><body class="standalone-paint-body"><div id="root"></div><script src="app.js"></script></body></html>'}:{contentType:name.endsWith('.js')?'text/javascript':'text/css',body:await readFile(resolve(folder,name))});});
 await page.context().setOffline(true);await page.setViewportSize(size);await page.goto('https://pintar.test/index.html');await expect(page.getByRole('button',{name:'Pintar pieza',exact:true})).toBeEnabled();
}
const requests=(action:string)=>calls.filter(call=>call.action===action);
const library=(page:Page)=>page.getByRole('region',{name:'Materiales disponibles para pintar'});
const card=(page:Page,name:string)=>library(page).getByTitle(name,{exact:true});
const search=(page:Page)=>page.getByLabel('Buscar material de pintado directo',{exact:true});
const current=(page:Page)=>page.getByRole('region',{name:'Material activo en la paleta'});
const menu=(page:Page)=>page.getByLabel('Más herramientas de pintura',{exact:true});
async function push(page:Page,state:Tool){tool=state;await page.evaluate(detail=>{window.dispatchEvent(new CustomEvent('planos-santo-smart-paint',{detail}));},state);}
// Visible sin bajar: adentro de la ventana y sin nada encima.
async function onScreen(target:Locator){
 await expect(target).toBeVisible();
 await expect.poll(()=>target.evaluate(node=>{const box=node.getBoundingClientRect(),top=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);return box.top>=0&&box.bottom<=window.innerHeight&&window.scrollY===0&&!!top&&(node.contains(top)||top.contains(node));})).toBe(true);
}
test.afterEach(()=>{expect(errors).toEqual([]);});

// 281 = la ventana inicial de 680x320 menos la barra de título de Windows.
for(const height of [320,281])test(`H2: en 680x${height} el error, el motivo y la ayuda se ven sin bajar`,async({page},info)=>{
 await boot(page,info.outputDir,{size:{width:680,height}});dirty='Guardá los cambios de la guía antes de pintar o vincular materiales.';
 await card(page,'Roble Kendal 18').click();const alert=page.getByRole('alert');await expect(alert).toHaveText(dirty);
 await onScreen(alert);await onScreen(card(page,'Roble Kendal 18'));await onScreen(page.getByText('Tab alterna pieza/canto',{exact:false}));await onScreen(page.getByRole('button',{name:'Ayuda: Atajos del pincel',exact:true}));
 await page.screenshot({path:info.outputPath('error.png')});
 dirty='';await card(page,'Roble Kendal 18').click();await expect(alert).toHaveCount(0);await card(page,'Roble Kendal 25').click();await onScreen(page.getByRole('region',{name:'Materiales usados recientemente'}));
 // La pieza bloqueada: el motivo va en el pie, una sola vez (la lista no salta con cada pieza).
 const reason='La pieza o un contenedor está bloqueado.';
 await push(page,{active:true,mode:'sheet',queuedCount:0,options:optionsFor('roble25'),error:reason,hover:{pieceId:'1',faceId:'2',name:'Lateral',verdict:{ok:false,reason}}});
 await expect(page.getByText(reason,{exact:true})).toHaveCount(1);await onScreen(page.getByText(reason,{exact:true}));
 // El rechazo de un clic, sin pieza bajo el cursor, sí es un error.
 await push(page,{active:true,mode:'sheet',queuedCount:0,options:optionsFor('roble25'),error:reason,hover:null});await onScreen(page.getByRole('alert'));
});

test('H2: en la ventana mínima (360x260) se ven el material activo, las muestras y el pie, sin desborde',async({page},info)=>{
 await boot(page,info.outputDir,{size:{width:360,height:260},active:optionsFor('roble18')});
 await onScreen(current(page));await onScreen(page.locator('.immediate-footer p'));await onScreen(card(page,'Blanco Nature 18').locator('.immediate-swatch'));
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);await page.screenshot({path:info.outputPath('minima.png')});
});

test('H4: «Tomar material» no dice «Pintando» hasta que pinta, y al tomarlo pasa a pintar con él',async({page},info)=>{
 await boot(page,info.outputDir,{active:optionsFor('roble18')});
 await menu(page).click();await page.getByRole('button',{name:'Tomar material',exact:true}).click();
 await expect(current(page)).toContainText('● Tomando material');await expect(current(page)).toContainText('Tomá un material del modelo');await expect(page.getByText('● Pintando',{exact:true})).toHaveCount(0);
 await onScreen(page.getByText('Clic en una pieza para tomar su material; no pinta.',{exact:true}));
 await push(page,{active:true,mode:'sample',queuedCount:0,sampleSequence:1,sample:{selectable:true,catalogId:'canto',kind:'edge',materialUuid:'canto-uuid',name:'Canto Blanco 22'}});
 await expect.poll(()=>requests('smart_quick_start').length).toBe(1);
 expect(requests('smart_quick_start')[0].data).toMatchObject({mode:'edge',catalogId:'canto',materialUuid:'canto-uuid',scope:'unique',immediate:true,immediatePiece:false,edgeCount:1});
 await expect(current(page)).toContainText('● Pintando');await expect(current(page)).toContainText('Canto Blanco 22');await expect(page.getByRole('button',{name:'Pintar canto',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.waitForTimeout(1200);expect(requests('smart_quick_start')).toHaveLength(1);
});
test('H4: si no se puede pintar con el material tomado, lo dice y no aparenta pintar; con Alt sostenido tampoco',async({page},info)=>{
 await boot(page,info.outputDir,{active:optionsFor('roble18')});
 await push(page,{active:true,mode:'sheet',queuedCount:0,options:optionsFor('roble18'),sampling:true});await expect(current(page)).toContainText('● Tomando material');
 await push(page,{active:true,mode:'sheet',queuedCount:0,options:optionsFor('roble18'),sampling:false});await expect(current(page)).toContainText('● Pintando');
 await menu(page).click();await page.getByRole('button',{name:'Tomar material',exact:true}).click();await expect(current(page)).toContainText('● Tomando material');
 dirty='Guardá los cambios de la guía antes de pintar o vincular materiales.';
 await push(page,{active:true,mode:'sample',queuedCount:0,sampleSequence:1,sample:{selectable:true,catalogId:'canto',kind:'edge',materialUuid:'canto-uuid'}});
 await expect(page.getByRole('alert')).toHaveText(dirty);await expect(current(page)).toContainText('● Tomando material');
});

test('H5: elegir una muestra devuelve el teclado al modelo; Esc y Tab responden si quedó en la paleta',async({page},info)=>{
 await boot(page,info.outputDir);
 await card(page,'Roble Kendal 18').click();await expect.poll(()=>requests('viewport_focus').length).toBe(1);
 expect(calls.map(call=>call.action).lastIndexOf('viewport_focus')).toBeGreaterThan(calls.map(call=>call.action).indexOf('smart_quick_start'));
 // Mientras se aplica el material, la paleta no toma Tab: se espera a que las muestras se puedan tocar.
 const ready=(name:string)=>expect(card(page,name)).toBeEnabled();
 // Tab: sin canto usado todavía, lo explica y sigue pintando con la placa.
 await ready('Roble Kendal 18');await page.keyboard.press('Tab');await expect(page.getByRole('alert')).toHaveText('Elegí un canto en la paleta para usar Tab.');await expect(current(page)).toContainText('● Pintando');expect(requests('smart_quick_start')).toHaveLength(1);
 await page.getByRole('button',{name:'Pintar canto',exact:true}).click();await card(page,'Canto Blanco 22').click();await expect.poll(()=>requests('smart_quick_start').length).toBe(2);await expect(current(page)).toContainText('Canto Blanco 22');
 await ready('Canto Blanco 22');await page.keyboard.press('Control+Tab');await expect.poll(()=>requests('smart_quick_start').length).toBe(3);expect(requests('smart_quick_start')[2].data).toMatchObject({mode:'edge',edgeCount:2});await expect(page.getByRole('button',{name:'2 cantos opuestos',exact:true})).toBeEnabled();
 await page.keyboard.press('Tab');await expect.poll(()=>requests('smart_quick_start').length).toBe(4);expect(requests('smart_quick_start')[3].data).toMatchObject({mode:'sheet',catalogId:'roble18'});await expect(current(page)).toContainText('Roble Kendal 18');await expect(current(page)).toContainText('● Pintando');
 const stops=requests('smart_tool_stop').length;await page.keyboard.press('Escape');await expect(current(page)).toContainText('○ Detenido');expect(requests('smart_tool_stop')).toHaveLength(stops+1);
 await page.keyboard.press('Escape');await page.waitForTimeout(150);expect(requests('smart_tool_stop')).toHaveLength(stops+1);
});
test('H5 (0.8.56): un Tab en el instante en que termina de aplicar no se pierde',async({page},info)=>{
 await boot(page,info.outputDir);
 await card(page,'Roble Kendal 18').click();await expect.poll(()=>requests('smart_quick_start').length).toBe(1);await expect(card(page,'Roble Kendal 18')).toBeEnabled();
 await page.getByRole('button',{name:'Pintar canto',exact:true}).click();await expect(card(page,'Canto Blanco 22')).toBeEnabled();
 // El observador corre apenas la muestra se vuelve a habilitar, antes de que la ventana haga otra cosa.
 await card(page,'Canto Blanco 22').evaluate(node=>{let off=false;const watch=new MutationObserver(()=>{const now=(node as HTMLButtonElement).disabled;if(off&&!now){watch.disconnect();node.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));}off=now;});watch.observe(node,{attributes:true,attributeFilter:['disabled']});});
 await card(page,'Canto Blanco 22').click();
 await expect.poll(()=>requests('smart_quick_start').map(call=>call.data.mode)).toEqual(['sheet','edge','sheet']);await expect(current(page)).toContainText('Roble Kendal 18');
});
test('H5: con el teclado solo, Tab y Mayús+Tab siguen recorriendo los botones',async({page},info)=>{
 await boot(page,info.outputDir);
 await card(page,'Blanco Nature 18').focus();await page.keyboard.press('Enter');await expect(current(page)).toContainText('● Pintando');await expect(card(page,'Blanco Nature 18')).toBeEnabled();
 await card(page,'Blanco Nature 18').focus();await page.keyboard.press('Tab');await expect(card(page,'Roble Kendal 18')).toBeFocused();expect(requests('smart_quick_start')).toHaveLength(1);
 // Escribir en el buscador después de elegir con el mouse también recupera el Tab normal.
 await card(page,'Roble Kendal 18').click();await expect.poll(()=>requests('smart_quick_start').length).toBe(2);await search(page).click();await page.keyboard.press('Tab');await expect(menu(page)).toBeFocused();expect(requests('smart_quick_start')).toHaveLength(2);
});

test('H6: buscar perdona acentos y espacios, dice qué no encontró y se limpia al cambiar de modo',async({page},info)=>{
 await boot(page,info.outputDir);const cards=library(page).locator('.immediate-material');
 for(const [query,count] of [['nordica',2],['NÓRDICA 07',1],['madera 07',1],['  roble ',2],['kendal roble',2],['nordica 15 mm',1]] as const){await search(page).fill(query);await expect(cards,query).toHaveCount(count);}
 await search(page).fill('roble azul');await expect(library(page)).toHaveText('Nada coincide con “roble azul”.');
 await search(page).press('Escape');await expect(search(page)).toHaveValue('');await expect(cards).toHaveCount(7);// 0.9.3: los 6 materiales y «Sin material».
 await search(page).fill('roble');await page.getByRole('button',{name:'Pintar canto',exact:true}).click();await expect(search(page)).toHaveValue('');await expect(card(page,'Canto Blanco 22')).toBeVisible();
});

test('H7: el final del nombre (el espesor) siempre se lee',async({page},info)=>{
 await boot(page,info.outputDir,{active:optionsFor('nordica')});
 for(const row of DEFAULT.filter(row=>row.kind!=='edge')){
  const name=card(page,row.name).locator('.immediate-name');await expect(name).toHaveText(row.name);
  const fits=await name.evaluate(node=>{const end=node.querySelector('.name-tail')||node;return end.scrollWidth<=end.clientWidth&&node.scrollHeight<=node.clientHeight+1&&end.getBoundingClientRect().bottom<=node.getBoundingClientRect().bottom+1;});expect(fits,row.name).toBe(true);
 }
 await expect(card(page,'Melamina Línea Madera Nórdica Texturada 07').locator('.name-tail')).toHaveText('Texturada 07');
 await page.setViewportSize({width:360,height:320});const tail=current(page).locator('.name-tail');await onScreen(tail);await expect(tail).toHaveText('Texturada 07');
 expect(await tail.evaluate(node=>node.getBoundingClientRect().right<=node.closest('strong')!.getBoundingClientRect().right+1)).toBe(true);await page.screenshot({path:info.outputPath('nombres.png')});
});

test('H9: el menú «···» se cierra al elegir, con clic afuera y con Esc, y entra en la ventana',async({page},info)=>{
 await boot(page,info.outputDir,{active:optionsFor('roble18'),size:{width:680,height:281}});const details=page.locator('details.immediate-more');
 await menu(page).click();await expect(details).toHaveAttribute('open','');
 const box=(await page.locator('.immediate-menu').boundingBox())!;expect(box.y+box.height).toBeLessThanOrEqual(281);expect(box.x).toBeGreaterThanOrEqual(0);await page.screenshot({path:info.outputPath('menu.png')});
 await page.keyboard.press('Escape');await expect(details).not.toHaveAttribute('open','');await expect(menu(page)).toBeFocused();expect(requests('smart_tool_stop')).toHaveLength(0);
 await menu(page).click();await current(page).click({position:{x:5,y:5}});await expect(details).not.toHaveAttribute('open','');
 await menu(page).click();await page.getByRole('button',{name:'Quitar canto',exact:true}).click();await expect(details).not.toHaveAttribute('open','');await expect.poll(()=>requests('smart_quick_start').length).toBe(1);
 await expect(page.getByRole('button',{name:/^Todas las iguales/})).toHaveAttribute('title',/^Quita el canto/);
});

test('H9: sin nada que falte no hay alarma roja, y lo neutro de Quitar canto tampoco es un error',async({page},info)=>{
 await boot(page,info.outputDir,{active:optionsFor('roble18')});const missing=page.locator('.immediate-missing');
 const color=()=>missing.evaluate(node=>getComputedStyle(node).color);
 await push(page,{active:true,mode:'sheet',queuedCount:0,options:optionsFor('roble18'),missing:{enabled:true,withoutSheet:2}});await expect(missing).toHaveText('Sin placa: 2 piezas');const red=await color();
 await push(page,{active:true,mode:'sheet',queuedCount:0,options:optionsFor('roble18'),missing:{enabled:true,withoutSheet:0}});await expect(missing).toHaveText('Sin placa: 0 piezas');expect(await color()).not.toBe(red);
 await push(page,{active:true,mode:'remove_edge',queuedCount:0,options:{...optionsFor('','remove_edge'),materialUuid:''},hover:{pieceId:'1',faceId:'2',verdict:{ok:false,neutral:true,reason:'Este borde no tiene canto.'}}});
 await expect(page.getByText('Este borde no tiene canto.',{exact:true})).toBeVisible();await expect(page.locator('.immediate-verdict.blocked')).toHaveCount(0);
});

test('H9: con la biblioteca vacía hay un solo cartel',async({page},info)=>{
 await boot(page,info.outputDir,{rows:[],project:[]});
 await expect(library(page)).toContainText('No hay materiales de este tipo listos para pintar.');await expect(page.locator('.paint-project-invite')).toHaveCount(0);
});

// ---- 0.8.51: la paleta con el mayor lugar posible para las muestras, un solo botón oscuro y sin datos repetidos.
const MANY:Row[]=[{id:'roble18',name:'Roble Kendal 18'},{id:'roble25',name:'Roble Kendal 25'},...Array.from({length:22},(_,index)=>({id:`m${index+1}`,name:`Melamina Línea Madera Nórdica Texturada ${String(index+1).padStart(2,'0')}`})),{id:'canto',name:'Canto Blanco 22',kind:'edge'}];
const dark=(page:Page)=>page.evaluate(()=>[...document.querySelectorAll('button')].filter(node=>node.getClientRects().length&&getComputedStyle(node).backgroundColor==='rgb(0, 0, 40)').map(node=>node.textContent));
// Muestras enteras a la vista, con el pie y los controles fijos.
const wholeCards=(page:Page)=>library(page).locator('.immediate-material').evaluateAll(all=>all.filter(node=>{const box=node.getBoundingClientRect(),list=node.closest('.immediate-scroll')!.getBoundingClientRect();return box.top>=list.top-1&&box.bottom<=list.bottom+1&&box.right<=list.right+1;}).length);
for(const [width,height,least] of [[680,320,10],[680,281,5],[360,260,3],[440,760,24]] as const)test(`0.8.51: en ${width}x${height} se ven ${least} muestras enteras o más, con el final de cada nombre`,async({page},info)=>{
 await boot(page,info.outputDir,{rows:MANY,active:optionsFor('m2'),size:{width,height}});
 await expect.poll(()=>wholeCards(page)).toBeGreaterThanOrEqual(least);
 await onScreen(current(page));await onScreen(page.locator('.immediate-footer p'));await onScreen(page.getByRole('button',{name:'Ayuda: Atajos del pincel',exact:true}));
 const measures=await page.evaluate(()=>{
  const shown=[...document.querySelectorAll<HTMLElement>('.immediate-palette *')].filter(node=>node.getClientRects().length&&node.getBoundingClientRect().width>2);
  return {wide:document.documentElement.scrollWidth-innerWidth,tall:document.documentElement.scrollHeight-innerHeight,
   low:shown.filter(node=>node.matches('button,summary,input')&&node.getBoundingClientRect().height<24).map(node=>node.textContent),
   small:shown.filter(node=>[...node.childNodes].some(child=>child.nodeType===3&&child.textContent!.trim())&&parseFloat(getComputedStyle(node).fontSize)<12).map(node=>node.className),
   cut:[...document.querySelectorAll('.immediate-library .immediate-name')].filter(node=>{const end=node.querySelector('.name-tail')||node;return end.scrollWidth>end.clientWidth||end.getBoundingClientRect().bottom>node.getBoundingClientRect().bottom+1;}).map(node=>node.textContent)};
 });
 expect(measures).toEqual({wide:0,tall:0,low:[],small:[],cut:[]});
 // Elegir uno del final lo deja a la vista sin mover el resto de la ventana.
 await push(page,{active:true,mode:'sheet',queuedCount:0,options:optionsFor('m22')});await expect(card(page,MANY[23].name)).toBeInViewport({ratio:.9});await onScreen(current(page));
 await page.screenshot({path:info.outputPath('muestras.png')});
});
test('0.8.51: un solo botón oscuro, el que sigue: «Pintar» en pausa, «+ Material» sin materiales',async({page},info)=>{
 await boot(page,info.outputDir,{active:optionsFor('roble18')});
 await menu(page).click();expect(await dark(page)).toEqual([]);await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Terminar',exact:true}).click();await expect(current(page)).toContainText('○ Detenido');
 // 0.8.64: «Pintar» aparece donde estaba «Terminar», debajo del cursor: se tiene que leer igual.
 const paint=page.getByRole('button',{name:'Pintar',exact:true});await paint.hover();await expect(paint).toHaveCSS('background-color','rgb(26, 26, 74)');await expect(paint).toHaveCSS('color','rgb(255, 255, 255)');
 await page.mouse.move(2,2);await expect.poll(()=>dark(page)).toEqual(['Pintar']);
 await expect(page.getByRole('button',{name:'Pintar pieza',exact:true})).toHaveAttribute('aria-pressed','true');
});
test('0.8.51: sin materiales hay un solo cartel y no ofrece elegir lo que no existe',async({page},info)=>{
 await boot(page,info.outputDir,{rows:[],project:[]});
 // 0.9.3: «Sin material» no pide ninguna ficha: se puede despintar igual.
 await expect(library(page).getByRole('button')).toHaveText([/^Sin material/]);await expect(library(page).getByRole('paragraph')).toHaveText('No hay materiales de este tipo listos para pintar. Agregá uno con «+ Material».');
 await expect(page.getByText(/Eleg[íi]|pulsá Pintar/)).toHaveCount(0);await expect(current(page)).toHaveCount(0);await expect(page.getByRole('group',{name:'Alcance del clic'})).toHaveCount(0);
 await expect.poll(()=>dark(page)).toEqual(['+ Material']);await page.screenshot({path:info.outputPath('vacia.png')});
});
test('0.8.51: nada se dice dos veces: «Esc termina», el material activo y el cuentagotas',async({page},info)=>{
 await boot(page,info.outputDir);
 await card(page,'Roble Kendal 18').click();await expect(current(page)).toContainText('● Pintando');await expect(page.getByText(/Esc termina/)).toHaveCount(1);
 const recents=page.getByRole('region',{name:'Materiales usados recientemente'});await expect(recents).toHaveCount(0);
 await card(page,'Roble Kendal 25').click();await expect(recents.getByRole('button')).toHaveCount(1);await expect(recents).toContainText('Roble Kendal 18');
 await push(page,{active:true,mode:'sample',queuedCount:0,options:optionsFor('roble25'),sampling:true,hover:null});await expect(page.getByText(/hacé clic en una cara|Clic en una pieza para tomar/)).toHaveCount(1);
});
test('0.8.51: la ayuda del pincel se abre como una ventanita adentro de la paleta',async({page},info)=>{
 await boot(page,info.outputDir,{active:optionsFor('roble18')});await page.getByRole('button',{name:'Ayuda: Atajos del pincel',exact:true}).click();
 const box=(await page.getByRole('dialog').boundingBox())!;expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(320);expect(box.width).toBeLessThanOrEqual(420);await page.screenshot({path:info.outputPath('ayuda.png')});
});
test('0.8.51: el buscador usa el estilo común',async({page},info)=>{
 await boot(page,info.outputDir);const box=await search(page).evaluate(node=>{const style=getComputedStyle(node);return [node.getBoundingClientRect().height,style.borderTopWidth,style.borderTopColor,style.borderRadius,style.fontSize];});
 expect(box).toEqual([36,'1px','rgb(123, 127, 146)','7px','13px']);
});

test('0.8.63: al terminar el cuentagotas la paleta ya no pide tomar un material',async({page},info)=>{
 await boot(page,info.outputDir,{active:optionsFor('roble18')});
 await menu(page).click();await page.getByRole('button',{name:'Tomar material',exact:true}).click();await expect(current(page)).toContainText('● Tomando material');
 // Mientras toma, los atajos de pintar no van: solo Esc.
 await expect(page.locator('.immediate-keys')).toHaveText('Esc termina');
 await page.getByRole('button',{name:'Terminar',exact:true}).click();await expect(current(page)).toContainText('○ Detenido');
 // «Pintar» aparece donde estaba «Terminar», debajo del mouse: se corre para mirar su color y no el de «cursor encima».
 await page.mouse.move(0,0);
 await expect(page.getByText(/Tomá un material|tomar su material/)).toHaveCount(0);await expect(current(page)).toContainText('Roble Kendal 18');await expect.poll(()=>dark(page)).toEqual(['Pintar']);
});
test('0.8.63: «Recientes» nunca queda sin ninguno al lado',async({page},info)=>{
 await boot(page,info.outputDir,{rows:MANY,size:{width:440,height:520}});
 for(const row of [MANY[2],MANY[3]]){await card(page,row.name).click();await expect(card(page,row.name)).toBeEnabled();}
 await page.getByRole('button',{name:/^Todas las iguales/}).click();
 const recents=page.getByRole('region',{name:'Materiales usados recientemente'}),box=(await recents.boundingBox())!,first=(await recents.getByRole('button').first().boundingBox())!;
 expect(first.y+first.height).toBeLessThanOrEqual(box.y+box.height+1);
});
