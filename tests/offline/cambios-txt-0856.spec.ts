import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

// 0.8.56 · Cambios desde el TXT: lo que se mandó sigue al cerrar y volver a abrir el modelo, se compara pieza por pieza y no se
// mezcla con otro archivo. Controlador Ruby real con dobles sintéticos de la API (names_bridge_driver.rb): no es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};type Item=Record<string,unknown>&{id:string};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(r:Reply)=>void>,errors:string[];
function native(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);
 pending.set(msg.id,done);child.stdin.write(message+'\n');});}
async function send(action:string,data:unknown={}){const reply=await native(JSON.stringify({version:1,id:randomUUID(),action,data}));expect(reply.error).toBeNull();return reply.result;}
function start(folder:string,mode:string){
 pending=new Map();
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,mode],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply,done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
}
async function boot(page:Page,folder:string,mode:string){
 await mkdir(folder,{recursive:true});errors=[];start(folder,mode);
 await page.exposeFunction('piezasRequest',(raw:string)=>native(raw));
 await page.addInitScript({content:'window.sketchup={request:function(raw){window.piezasRequest(raw).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Recurso inesperado.');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
/** Placa y cantos de prueba vinculados a los materiales pintados del doble. */
async function library(sheet:Record<string,unknown>){
 let revision=0,items:Item[]=[];
 for(const item of [{name:'Roble Jade',kind:'sheet'},{name:'Canto Jade',kind:'edge'},{name:'Canto Dos',kind:'edge'},{name:'Placa gris',kind:'sheet'}]){const lib=await send('catalog_add',{revision,item}) as {catalog:{revision:number;items:Item[]}};revision=lib.catalog.revision;items=lib.catalog.items;}
 const [board,edge,second,gray]=items;
 Object.assign(board,{sku:'JADE-SINT',supplier:'Prueba',thicknessMm:19.05,widthMm:1830,lengthMm:2750,grain:true,...sheet});
 for(const [item,sku] of [[edge,'CJ-SINT'],[second,'CD-SINT']] as const)Object.assign(item,{sku,supplier:'Prueba',thicknessMm:.8,widthMm:22});
 Object.assign(gray,{sku:'GRIS-SINT',supplier:'Prueba',thicknessMm:19.05,widthMm:1830,lengthMm:2750,grain:false});
 await send('catalog_save',{revision,items});
 for(const [materialName,item] of [['Jade synthetic',board],['Canto de prueba',edge],['Canto secundario de prueba',second]] as const)await send('__bind_material',{materialName,catalogId:item.id});
 return {board,edge,second,gray};
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const invalidate=(page:Page)=>page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));
async function axe(page:Page){const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();return violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`);}
/** 1536 × 864, 1100 × 700 y 440 de ancho: nada se sale de la ventana. */
async function shots(page:Page,name:string,path:(file:string)=>string){
 const size=page.viewportSize()!;for(const [width,height] of [[1536,864],[1100,700],[440,800]]){await page.setViewportSize({width,height});await page.locator('.sent-changes').scrollIntoViewIfNeeded();await page.screenshot({path:path(`${name}-${width}-SINTETICO.png`)});
  await expect.poll(()=>page.evaluate(()=>[...document.querySelectorAll('.sent-changes,.sent-changes *')].filter(item=>item.getBoundingClientRect().right>innerWidth+1).map(item=>`${item.className||item.tagName} ${Math.round(item.getBoundingClientRect().right)}`))).toEqual([]);}
 await page.setViewportSize(size);
}

const FILE='C:\\Obras\\Cocina sintética.skp';
test('los cambios desde el TXT siguen al reabrir el modelo, con el detalle a un clic, y no se mezclan con otro archivo',async({page},info)=>{
 const folder=info.outputDir,mode='materials-cutlist';
 await boot(page,folder,mode);const {gray}=await library({});await send('__model_path',{path:FILE});
 const region=page.getByRole('region',{name:'Optimización de placas'}),since=region.locator('.sent-changes'),line=since.locator('strong').first(),show=since.getByRole('button',{name:'Ver qué cambió'});
 const guide=async()=>{await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await expect(rail(page,'Maderera')).toBeEnabled();await expect(page.locator('.ux-busy')).toHaveCount(0);};
 const order=async()=>{await rail(page,'Maderera').click();await expect(region.getByRole('button',{name:/^Exportar todos los TXT/})).toBeEnabled();};
 await guide();await order();
 // Sin ningún TXT no hay nada que decir.
 await expect(since).toHaveCount(0);await expect(readdir(resolve(folder,'catalog-data','pedidos'))).rejects.toThrow();
 await region.getByRole('button',{name:/^Exportar todos los TXT/}).click();await expect(line).toHaveText(/^Igual al TXT del \d\d\/\d\d\.$/);await expect(show).toHaveCount(0);
 expect(await axe(page)).toEqual([]);await shots(page,'txt-igual',file=>info.outputPath(file));

 // Se cierra SketchUp y se abre otra vez el mismo archivo, con una pieza menos y una nueva.
 const reopen=async(path:string)=>{child.stdin.end();child.kill();start(folder,mode);await send('__model_path',{path});await send('scan');
  const {catalog}=await send('catalog_load') as {catalog:{items:Item[]}};
  for(const [materialName,name] of [['Jade synthetic','Roble Jade'],['Canto de prueba','Canto Jade'],['Canto secundario de prueba','Canto Dos']])await send('__bind_material',{materialName,catalogId:catalog.items.find(item=>item.name===name)!.id});};
 await reopen(FILE.toUpperCase());await send('__names_remove_piece',{persistentId:12});await send('__names_add_piece',{name:'Estante agregado con un nombre largo para el lavadero de la planta alta'});
 await page.reload();await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();await guide();await order();
 await expect(line).toHaveText(/^Cambió desde el TXT del \d\d\/\d\d: 1 nueva y 1 sacada\.$/);await expect(since.getByRole('table')).toHaveCount(0);
 await show.focus();await page.keyboard.press('Enter');const rows=since.getByRole('table').locator('tbody tr');
 await expect(rows.first()).toContainText(/Roble Jade · 19,05 mm TXT del \d\d\/\d\d/);await expect(rows).toHaveCount(3);
 await expect(rows.nth(1)).toContainText('Estante agregado');await expect(rows.nth(1).locator('td').first()).toHaveText('Nueva');await expect(rows.nth(2).locator('td').first()).toHaveText('Sacada');
 // El único botón oscuro sigue siendo exportar.
 await expect(region.locator('button.workshop-primary:visible')).toHaveCount(1);
 expect(await axe(page)).toEqual([]);await shots(page,'txt-cambio',file=>info.outputPath(file));

 // Toda la placa a otro material: las piezas pasan, no se borran y crean.
 await send('__bind_material',{materialName:'Jade synthetic',catalogId:gray.id});await invalidate(page);
 await expect(line).toContainText(/pas(ó|aron) a otra placa/);await expect(since.getByRole('table')).toContainText('Pasó a Placa gris · 19,05 mm');await expect(since).toContainText('Ya no está en el proyecto.');
 await shots(page,'txt-otra-placa',file=>info.outputPath(file));

 // «Guardar como»: es otro archivo. Se dice y no se compara.
 await send('__model_path',{path:'C:\\Obras\\Cocina copia.skp'});await rail(page,'Muebles').click();await order();
 await expect(since).toHaveText('Los TXT de estos muebles salieron de otro archivo (Cocina sintética.skp): no se comparan.');
 // El registro dañado del primero no frena nada y se aparta al volver a exportar.
 const orders=resolve(folder,'catalog-data','pedidos'),[name]=(await readdir(orders)).filter(file=>file.endsWith('.json'));await writeFile(resolve(orders,name),'cortado');
 await send('__model_path',{path:FILE});await rail(page,'Muebles').click();await order();
 await expect(since).toHaveText('No se pudo leer qué se mandó en el último TXT: no se compara.');await shots(page,'txt-danado',file=>info.outputPath(file));
 await region.getByRole('button',{name:/^Exportar todos los TXT/}).click();await expect(line).toHaveText(/^Igual al TXT del/);
 await expect(region.getByRole('status').filter({hasText:'El registro del TXT anterior estaba dañado: quedó aparte.'})).toBeVisible();
 expect((await readdir(orders)).filter(file=>file.includes('.danado-'))).toHaveLength(1);
});
