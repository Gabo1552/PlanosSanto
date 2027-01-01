import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {build} from 'esbuild';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import type {FichaItem} from '../../sketchup_offline/ui/materialLibraryModel';
import {listLeftOpen} from './fixtures/modules';

// 0.8.50 · Materiales. Dos montajes sintéticos, sin SketchUp: el panel solo con dobles en memoria (ficha) y la interfaz
// empaquetada con el controlador Ruby real (aviso de cantos y «Traer materiales del modelo»).
type Call={action:string;data:Record<string,unknown>};
type Reply={version:1;id:string;result:unknown;error:string|null};
const uuid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const base=(id:string,patch:Partial<FichaItem>):FichaItem=>({id,name:'',kind:'sheet',sku:'',supplier:'',thicknessMm:null,widthMm:null,lengthMm:null,grain:null,compatibleIds:[],price:null,favorite:false,approved:false,updatedAt:'2026-10-22T00:00:00Z',sourceHash:'0'.repeat(64),observed:{},notes:'',variantOf:null,suggested:null,thicknessesMm:[],widthsMm:[],...patch});
let calls:Call[],items:FichaItem[],errors:string[],failSave='',child:ChildProcessWithoutNullStreams|undefined;
const requests=(action:string)=>calls.filter(call=>call.action===action);
const savedItem=(id:string)=>(requests('catalog_save').at(-1)!.data.items as FichaItem[]).find(row=>row.id===id)!;
test.beforeEach(({page})=>{calls=[];errors=[];failSave='';child=undefined;page.on('pageerror',error=>errors.push(error.message));});
test.afterEach(()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

type Options={painted?:string;proposed?:boolean;project?:string[]};
async function mount(page:Page,folder:string,{painted,proposed,project}:Options={}){
 let revision=5;
 items=[base(uuid(1),{name:'Caju 18mm',thicknessesMm:[18],sku:'CJ18',lengthMm:2750,widthMm:1830,grain:true}),base(uuid(2),{name:'Camellia',thicknessesMm:[18]}),
  base(uuid(3),{name:'Canto Caju',kind:'edge',thicknessMm:0.45,thicknessesMm:[0.45],widthsMm:[22]}),base(uuid(4),{name:'Canto blanco',kind:'edge',thicknessMm:0.45,thicknessesMm:[0.45],widthsMm:[22]})];
 await mkdir(folder,{recursive:true});const temp=await mkdtemp(join(tmpdir(),'planos-0850-')),entry=join(temp,'entry.jsx');
 await writeFile(entry,`import React from ${JSON.stringify(resolve('node_modules/react'))};import {createRoot} from ${JSON.stringify(resolve('node_modules/react-dom/client'))};import Library from ${JSON.stringify(resolve('sketchup_offline/ui/MaterialLibraryPanel.tsx'))};
createRoot(document.getElementById('root')).render(React.createElement(Library,{initialModelMaterialId:${painted?JSON.stringify('canto:'+painted):'undefined'},navigationRequestKey:1,onEdit:()=>{},onPaint:()=>{},onChanged:text=>window.changed(text||'')}));`);
 await build({entryPoints:[entry],absWorkingDir:process.cwd(),outdir:folder,entryNames:'app',bundle:true,format:'iife',platform:'browser',target:'chrome88',jsx:'automatic',loader:{'.css':'css'},define:{'process.env.NODE_ENV':'"production"'}}).finally(()=>rm(temp,{recursive:true,force:true}));
 await page.exposeFunction('changed',(text:string)=>{calls.push({action:'__changed',data:{text}});});
 await page.exposeFunction('nativeRequest',(raw:string)=>{
  const {id,action,data}=JSON.parse(raw) as {id:string;action:string;data:Record<string,unknown>};calls.push({action,data});let result:unknown;
  const catalog=()=>({schema:4,revision,items}),reply=(error:string)=>({version:1,id,result:null,error});
  if(action==='skm_library')result={catalog:catalog(),rows:[],visuals:[],assetRevision:1,ambiguous:[],standardThicknessesMm:{sheet:[18],edge:[0.45,2]},standardWidthsMm:{edge:[22,45]},
   ...(project?{projectMaterials:{ids:project,revision:1,status:'ok'}}:{}),
   autoLink:proposed?{changed:0,proposed:[{materialId:'902',name:'Canto blanco',catalogId:uuid(4),catalogName:'Canto blanco',type:'bind'}]}:{changed:0},
   materials:[{id:'901',name:'Blanco pintado a mano',hasTexture:false,color:[240,240,240],binding:null,issues:[]},{id:'902',name:'Canto blanco',hasTexture:false,color:[250,250,250],binding:null,issues:[]}]};
  else if(action==='material_extras')result={archivedIds:[],statesRevision:0};
  else if(action==='material_model_preview')result={token:'t',revision,assetRevision:1,materialId:data.materialId,item:base('nuevo',{name:'Blanco pintado a mano',kind:'unknown'}),color:[240,240,240],warnings:['Elegí Placa, Canto o Herraje: el material no tiene un tipo OpenCutList reconocido.','La ficha conserva la apariencia actual. Guardarla no pinta ni cambia superficies del modelo.']};
  else if(action==='material_model_cancel')result={cancelled:true};
  else if(action==='material_model_commit'){const item=base(uuid(30),{...(data.item as FichaItem),id:uuid(30)});items=[...items,item];revision++;result={catalogId:item.id};}
  else if(action==='catalog_save'){if(failSave)return reply(failSave);items=data.items as FichaItem[];revision++;result={catalog:catalog(),conflicts:[]};}
  else if(action==='catalog_add'){const item=data.item as {name:string;kind:string};items=[...items,base(uuid(20+items.length),item)];revision++;result={catalog:catalog(),conflicts:[]};}
  else return reply('Acción no prevista: '+action);
  return {version:1,id,result,error:null};
 });
 await page.addInitScript({content:'window.sketchup={request(raw){window.nativeRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 await page.route('https://m0850.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);await route.fulfill(name==='index.html'?{contentType:'text/html',body:'<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Materiales</title><link rel="stylesheet" href="app.css"></head><body><main><div id="root"></div></main><script src="app.js"></script></body></html>'}:{contentType:name.endsWith('.js')?'text/javascript':'text/css',body:await readFile(resolve(folder,name)).catch(()=>'')});});
 await page.context().setOffline(true);await page.goto('https://m0850.test/index.html');await expect(page.getByRole('heading',{name:'Materiales del taller',exact:true})).toBeVisible();
}
const card=(page:Page,name:string)=>page.getByRole('article',{name:`Material ${name}`,exact:true});
const ficha=(page:Page)=>page.getByRole('dialog',{name:/^(Propiedades del material|Nueva ficha|Crear ficha desde)/});
const openFicha=async(page:Page,name:string)=>{await card(page,name).getByRole('button',{name:`Editar ficha ${name}`,exact:true}).click();await expect(ficha(page)).toBeVisible();return ficha(page);};

test('M1: desde el aviso se abre la creación de ese material, ya como canto y sin preguntar al salir',async({page},info)=>{
 await mount(page,info.outputDir,{painted:'Blanco pintado a mano'});
 const dialog=page.getByRole('dialog',{name:'Crear ficha desde «Blanco pintado a mano»'});await expect(dialog).toBeVisible();
 await expect(dialog.getByLabel('Tipo',{exact:true})).toHaveValue('edge');await expect(dialog.getByLabel('Ancho estándar 1 (mm)')).toHaveValue('22');
 expect(requests('material_model_preview')[0].data).toEqual({materialId:'901'});
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
});
test('M1: si el material ya tiene una ficha para vincular, lleva a ese aviso y no propone otra ficha',async({page},info)=>{
 await mount(page,info.outputDir,{painted:'[Canto blanco]',proposed:true});
 await expect(page.locator('section.material-link-choices')).toBeFocused();await expect(ficha(page)).toHaveCount(0);expect(requests('material_model_preview')).toEqual([]);
});
test('M1: un material que ya no está en el modelo se dice, después de volver a leer',async({page},info)=>{
 await mount(page,info.outputDir,{painted:'Borrado'});
 await expect(page.getByRole('alert')).toContainText('«Borrado» ya no está en el modelo.');expect(requests('skm_library')).toHaveLength(2);
});

test('M3: los cantos compatibles se tildan en la ficha de la placa; el canto no los tiene',async({page},info)=>{
 await page.setViewportSize({width:1100,height:700});await mount(page,info.outputDir);
 let dialog=await openFicha(page,'Caju 18mm');const edges=dialog.getByRole('group',{name:'Cantos compatibles',exact:true});
 await expect(edges.getByRole('checkbox')).toHaveCount(2);await edges.getByRole('checkbox',{name:'Canto Caju',exact:true}).check();
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag22aa']).analyze();expect(violations.filter(row=>['serious','critical'].includes(row.impact||'')).map(row=>row.id)).toEqual([]);
 await page.screenshot({path:info.outputPath('cantos-compatibles.png')});
 await dialog.getByRole('button',{name:'Aplicar',exact:true}).click();await expect(dialog).toHaveCount(0);
 expect(savedItem(uuid(1)).compatibleIds).toEqual([uuid(3)]);
 dialog=await openFicha(page,'Caju 18mm');await expect(edges.getByRole('checkbox',{name:'Canto Caju',exact:true})).toBeChecked();await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
 dialog=await openFicha(page,'Canto Caju');await expect(edges).toHaveCount(0);
});

test('M5: Enter en Descripción se guarda y vuelve igual al editar',async({page},info)=>{
 await mount(page,info.outputDir);let dialog=await openFicha(page,'Caju 18mm');
 await dialog.getByLabel('Descripción',{exact:true}).fill('Pedir con tiempo\nCortar con disco fino');await dialog.getByRole('button',{name:'Aplicar',exact:true}).click();await expect(dialog).toHaveCount(0);
 const notes=savedItem(uuid(1)).notes!;expect([...notes].some(letter=>letter<' ')).toBe(false);expect(notes.split(String.fromCharCode(0x2028))).toEqual(['Pedir con tiempo','Cortar con disco fino']);
 dialog=await openFicha(page,'Caju 18mm');await expect(dialog.getByLabel('Descripción',{exact:true})).toHaveValue('Pedir con tiempo\nCortar con disco fino');
 await expect(dialog.getByRole('button',{name:'Aplicar',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
});

test('M6: Escape, Cancelar y × preguntan solo si hay cambios',async({page},info)=>{
 await mount(page,info.outputDir);const ask=page.getByRole('alertdialog',{name:'Hay cambios sin guardar. ¿Descartarlos?'});
 let dialog=await openFicha(page,'Camellia');await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
 dialog=await openFicha(page,'Camellia');const supplier=dialog.getByRole('textbox',{name:'Proveedor',exact:true});await supplier.fill('Maderera');
 await page.keyboard.press('Escape');await expect(ask).toBeVisible();await expect(ask.getByRole('button',{name:'Seguir editando'})).toBeFocused();
 await page.screenshot({path:info.outputPath('salir-con-cambios.png')});
 await page.keyboard.press('Escape');await expect(ask).toHaveCount(0);await expect(supplier).toBeFocused();await expect(supplier).toHaveValue('Maderera');
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(ask).toBeVisible();await ask.getByRole('button',{name:'Seguir editando'}).click();await expect(supplier).toHaveValue('Maderera');
 await dialog.getByRole('button',{name:'Cerrar propiedades'}).click();await ask.getByRole('button',{name:'Descartar',exact:true}).click();await expect(dialog).toHaveCount(0);expect(requests('catalog_save')).toEqual([]);
 // Ficha nueva: intacta se cierra; con un nombre escrito, pregunta.
 for(const typed of [false,true]){
  await page.getByRole('button',{name:'Crear',exact:true}).click();await page.getByRole('button',{name:'Ficha nueva…',exact:true}).click();dialog=ficha(page);await expect(dialog).toBeVisible();
  if(typed)await dialog.getByRole('textbox',{name:'Nombre',exact:true}).fill('Pino');
  await page.keyboard.press('Escape');if(typed)await ask.getByRole('button',{name:'Descartar',exact:true}).click();await expect(dialog).toHaveCount(0);
 }
});

test('B1, B2 y B4: la ficha creada queda a la vista, el error no pasa a otra ficha y no se repite el aviso',async({page},info)=>{
 await mount(page,info.outputDir,{project:[uuid(1)]});
 const library=page.getByRole('button',{name:/^Biblioteca del taller/});await expect(library).toHaveAttribute('aria-expanded','false');
 await page.getByRole('button',{name:'Crear',exact:true}).click();await page.getByRole('button',{name:'Ficha nueva…',exact:true}).click();
 await ficha(page).getByRole('textbox',{name:'Nombre',exact:true}).fill('Nogal nuevo');await ficha(page).getByRole('button',{name:'Crear ficha',exact:true}).click();
 await expect(card(page,'Nogal nuevo')).toBeVisible();await expect(library).toHaveAttribute('aria-expanded','true');
 expect(requests('__changed')).toEqual([]);
 failSave='Texto inválido en biblioteca.';let dialog=await openFicha(page,'Camellia');await dialog.getByRole('textbox',{name:'Proveedor',exact:true}).fill('X');
 await dialog.getByRole('button',{name:'Aplicar',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Texto inválido');
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await dialog.getByRole('button',{name:'Descartar',exact:true}).click();
 await expect(page.getByText('Texto inválido')).toHaveCount(0);dialog=await openFicha(page,'Canto Caju');await expect(dialog.getByRole('alert')).toHaveCount(0);await page.keyboard.press('Escape');
 await page.getByLabel('Buscar materiales del taller').fill('Nogal');await expect(page.getByText('1 material',{exact:true})).toBeVisible();
});

test('0.8.51: la tarjeta dice solo lo que la distingue y un filtro despliega la biblioteca si hay resultados ahí',async({page},info)=>{
 await mount(page,info.outputDir,{project:[uuid(1)]});
 const filters=page.getByRole('navigation',{name:'Filtrar biblioteca'}),pick=(name:string)=>filters.getByRole('button',{name,exact:true}),library=page.getByRole('button',{name:/^Biblioteca del taller/});
 const meta=(name:string)=>card(page,name).locator('.material-tile-meta');
 await expect(meta('Caju 18mm')).toHaveText('18 mm · CJ18');await expect(card(page,'Caju 18mm').getByRole('button',{name:/^Caju 18mm: Placa · 18 mm, ficha completa/})).toBeVisible();
 await expect(library).toHaveAttribute('aria-expanded','false');
 await pick('Cantos').click();await expect(library).toHaveAttribute('aria-expanded','true');await expect(meta('Canto Caju')).toHaveText('0,45 × 22 mm');
 // Plegarla con un filtro vale para ese filtro; al volver a «Todos» queda como estaba.
 await library.click();await expect(card(page,'Canto Caju')).toHaveCount(0);await pick('Por completar').click();await expect(meta('Camellia')).toHaveText(/^18 mm\s*Incompleta$/);
 await pick('Todos').click();await expect(library).toHaveAttribute('aria-expanded','false');
 // Los filtros en cero siguen en su lugar y se pueden elegir, pero sin recuadro.
 await expect(pick('Herrajes')).toHaveClass(/is-empty/);await expect(pick('Cantos')).not.toHaveClass(/is-empty/);await pick('Herrajes').click();await expect(pick('Herrajes')).not.toHaveClass(/is-empty/);await expect(page.getByText('No hay herrajes con estos filtros')).toBeVisible();
});
test('0.8.51: «Elegí Placa, Canto o Herraje» sale solo si falta elegir el tipo',async({page},info)=>{
 await mount(page,info.outputDir,{painted:'Blanco pintado a mano'});const dialog=ficha(page),ask=dialog.getByText(/^Elegí Placa, Canto o Herraje:/);
 await expect(dialog.getByLabel('Tipo',{exact:true})).toHaveValue('edge');await expect(ask).toHaveCount(0);
 await dialog.getByLabel('Tipo',{exact:true}).selectOption('unknown');await expect(ask).toBeVisible();
 await dialog.getByLabel('Tipo',{exact:true}).selectOption('sheet');await expect(ask).toHaveCount(0);await expect(dialog.getByText('La ficha conserva la apariencia actual',{exact:false})).toHaveCount(0);
});

const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Piece={edges:Record<string,unknown>[];strips:unknown[]};
async function boot(page:Page,folder:string,painted:string[]){
 await mkdir(folder,{recursive:true});const pending=new Map<string,(reply:Reply)=>void>();
 const native=child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 native.stderr.on('data',()=>{});createInterface({input:native.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('nativeRequest',async(raw:string)=>{
  const message=JSON.parse(raw);calls.push({action:message.action,data:message.data});
  const reply=await new Promise<Reply>(done=>{pending.set(message.id,done);native.stdin.write(raw+'\n');});
  if(message.action==='cutlist'&&reply.result)(reply.result as {pieces:Piece[]}).pieces.forEach((piece,index)=>{piece.strips=[];piece.edges=(['arr','aba','izq','der'] as const).map((side,at)=>({side,status:'unknown',lengthMm:500,...(index===0&&painted[at]?{reason:'untyped',paintedNames:[painted[at]]}:{reason:'unpainted'})}));});
  return reply;
 });
 await page.addInitScript({content:'window.sketchup={request(raw){window.nativeRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});

test('M1 en la ventana: el aviso de Piezas y el de Muebles abren ese material',async({page},info)=>{
 await boot(page,info.outputDir,['Canto de prueba','Canto secundario de prueba']);
 await rail(page,'Piezas').click();await page.locator('.cutlist-untyped').getByRole('button',{name:'Abrir el primero',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Crear ficha desde «Canto de prueba»'});await expect(rail(page,'Materiales')).toHaveAttribute('aria-current','page');await expect(dialog).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Cancelar',exact:true})).toBeEnabled();await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
 await rail(page,'Muebles').click();await page.getByRole('button',{name:/^Generar guías/}).click();
 await page.locator('.piece-edges-notice').getByRole('button',{name:'Abrir el primero',exact:true}).click();await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'Guardar ficha y vincular'}).click();
});

test('M2, M3 y B3 en el editor del taller: trae solo los que faltan, lo dice y permite tildar cantos',async({page},info)=>{
 await boot(page,info.outputDir,[]);await rail(page,'Materiales').click();
 await page.locator('.ux-material-tools summary').click();await page.getByRole('button',{name:/^Compatibilidades y variantes/}).click();
 const bring=page.getByRole('button',{name:'Traer materiales del modelo',exact:true});
 await bring.click();await expect(page.getByText(/^\d+ materiales traídos del modelo\. Completá sus fichas\.$/)).toBeVisible();
 const list=page.locator('.workshop-list button'),count=await list.count();expect(count).toBeGreaterThan(1);
 await bring.click();await expect(page.getByText(new RegExp(`^No faltaba ninguno: los ${count} materiales del modelo ya tienen ficha\\.$`))).toBeVisible();await expect(list).toHaveCount(count);
 // Placa con cantos compatibles: se tildan acá también.
 await list.filter({hasNotText:'Canto'}).first().click();await page.getByLabel('Tipo de material de biblioteca').selectOption('sheet');const edges=page.getByRole('group',{name:'Cantos compatibles',exact:true});
 await edges.getByRole('checkbox').first().check();await expect(edges.getByRole('checkbox').first()).toBeChecked();
 // Con muchas fichas la lista se desplaza; los renglones no se encogen ni se enciman.
 expect(await list.first().evaluate(node=>getComputedStyle(node).flexShrink)).toBe('0');
 await edges.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('taller-cantos.png')});
});

test('0.8.51 en la ventana: un solo título principal, un menú de herramientas y nada se sale a 440 px',async({page},info)=>{
 await boot(page,info.outputDir,[]);await rail(page,'Materiales').click();const library=page.locator('.visual-material-library');
 await expect(page.getByRole('heading',{level:2,name:'Materiales del taller',exact:true})).toBeVisible();await expect(page.locator('h1')).toHaveCount(1);
 await expect(library).toHaveAttribute('aria-busy','false');await expect(library.locator('.primary')).toHaveText(['Crear']);await expect(library.getByRole('button',{name:'Más acciones',exact:true})).toHaveCount(0);
 const outside=()=>library.evaluate(root=>[root,...root.querySelectorAll('*')].filter(node=>{const box=node.getBoundingClientRect();return box.width>0&&(box.left<0||box.right>document.documentElement.clientWidth+1);}).map(node=>`${node.tagName} ${node.className}`));
 for(const width of [440,640,1100]){
  await page.setViewportSize({width,height:760});await expect.poll(outside,`cerrado a ${width}`).toEqual([]);
  for(const name of ['Crear','Importar']){await library.getByRole('button',{name,exact:true}).click();await expect(library.locator('.material-menu-list')).toBeVisible();expect(await outside(),`${name} a ${width}`).toEqual([]);await page.keyboard.press('Escape');await expect(library.locator('.material-menu-list')).toHaveCount(0);}
  await library.locator('.ux-material-tools summary').click();await expect(library.getByRole('button',{name:'Informe de materiales y cantos',exact:true})).toBeVisible();expect(await outside(),`Herramientas a ${width}`).toEqual([]);await page.keyboard.press('Escape');
 }
 await library.locator('.ux-material-tools summary').click();await library.getByRole('button',{name:'Actualizar biblioteca',exact:true}).click();
 await expect(library.getByText('Biblioteca actualizada.',{exact:true})).toBeVisible();await expect(library.locator('.ux-material-tools details')).not.toHaveAttribute('open');await expect(library.getByRole('button',{name:'Exportar paquete .zip…',exact:true})).toBeHidden();
});
