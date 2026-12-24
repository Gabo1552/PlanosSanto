import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';

// 0.8.54: en Windows SketchUp tiene un solo modelo abierto. Con la guía editada sin guardar se abre otro archivo y se
// vuelve al primero: la ventana lo reconoce (ruta e ids) y ofrece seguir. Controlador Ruby real con modelos sintéticos.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:string[],errors:string[];
function raw(message:string):Promise<Reply>{
 return new Promise(done=>{const msg=JSON.parse(message);if(child.stdin.writableEnded){done({version:1,id:msg.id,result:null,error:'Driver cerrado.'});return;}calls.push(msg.action);pending.set(msg.id,done);child.stdin.write(message+'\n');});
}
const send=(action:string,data:unknown={})=>raw(JSON.stringify({version:1,id:randomUUID(),action,data}));
const count=(action:string)=>calls.filter(call=>call===action).length;
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});
 createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply,done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
 await page.exposeFunction('returnNativeRequest',raw);
 await page.addInitScript({content:'window.sketchup={request:function(message){window.returnNativeRequest(message).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{
  const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw new Error('Recurso inesperado.');
  await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});
 });
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

const COCINA='C:\\Obras\\Cocina.skp';
/** Abre el archivo en SketchUp y le pasa a la ventana el mismo aviso que manda la extensión. */
async function openFile(page:Page,path:string,offset?:number){
 const {result}=await send('__open_model',{path,...(offset?{offset}:{})});
 await page.evaluate(detail=>window.dispatchEvent(new CustomEvent('planos-santo-smart-paint',{detail})),result);
}
async function guide(page:Page,folder:string){
 await boot(page,folder);await send('__model_path',{path:COCINA});
 await page.getByRole('button',{name:'Actualizar desde el modelo',exact:true}).click();
 const generate=page.getByRole('button',{name:'Generar guías (2)',exact:true});await expect(generate).toBeEnabled();await generate.click();
 await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();await expect(page.locator('.ux-busy')).toHaveCount(0);
}
const inspect=async()=>(await send('__names_inspect')).result as {names:Record<string,string>;operations:unknown[];guide:{revision:number;furniture:{id:string;groupName?:string;pieces:{id:string;name:string}[]}[]}};
const question=(page:Page)=>page.getByRole('alertdialog',{name:'Volviste a «Cocina.skp»'});
const saveButton=(page:Page)=>page.getByRole('button',{name:'Guardar guía',exact:true});
const name=(page:Page)=>page.getByLabel('Nombre P01',{exact:true});

test('vuelve al archivo de la guía: ofrece seguir y guarda lo pendiente en el modelo reabierto',async({page},info)=>{
 await guide(page,info.outputDir);await name(page).fill('Lateral corregido');
 await openFile(page,'C:\\Obras\\Baño.skp');
 const alert=page.getByRole('alert');await expect(alert).toContainText('Cambió el modelo activo. Lo que no guardaste de la guía sigue en esta ventana: para guardarlo, volvé a abrir «Cocina.skp».');
 await expect(saveButton(page)).toBeDisabled();await expect(question(page)).toHaveCount(0);await expect(page.getByText('Guías listas.')).toHaveCount(0);
 for(const [width,height] of [[1536,864],[1100,700],[440,760]]){await page.setViewportSize({width,height});await page.screenshot({path:info.outputPath(`otro-modelo-${width}.png`)});}
 await openFile(page,COCINA);
 const confirm=question(page);await expect(confirm).toBeVisible();await expect(alert).toHaveCount(0);
 await expect(confirm.getByRole('button')).toHaveText(['Decidir después','Descartar y actualizar','Seguir con mis cambios']);
 await expect(confirm.getByRole('button',{name:'Seguir con mis cambios',exact:true})).toBeFocused();await expect(saveButton(page)).toBeDisabled();
 for(const [width,height] of [[440,760],[1100,700],[1536,864]]){
  await page.setViewportSize({width,height});await page.screenshot({path:info.outputPath(`volviste-${width}.png`)});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
 }
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
 expect(violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>v.id)).toEqual([]);
 // Preguntar no lee ni escribe el modelo.
 expect((await inspect()).operations).toEqual([]);
 await confirm.getByRole('button',{name:'Seguir con mis cambios',exact:true}).click();
 await expect(page.getByText('Se conservaron los cambios sin guardar.')).toBeVisible();await expect(page.getByText('Modelo cambiado',{exact:true})).toHaveCount(0);
 await expect(name(page)).toHaveValue('Lateral corregido');expect((await inspect()).operations).toEqual([]);
 await expect(saveButton(page)).toBeEnabled();await saveButton(page).click();
 await expect.poll(async()=>(await inspect()).names['11']).toBe('Lateral corregido');
 expect((await inspect()).guide.furniture.find(f=>f.id==='1')!.pieces.find(p=>p.id==='1/11')!.name).toBe('Lateral corregido');
});

test('decidir después deja todo como está y «Actualizar desde el modelo» vuelve a preguntar; descartar lee el archivo',async({page},info)=>{
 await guide(page,info.outputDir);await name(page).fill('Lateral corregido');
 await openFile(page,'C:\\Obras\\Baño.skp');await openFile(page,COCINA);
 await question(page).getByRole('button',{name:'Decidir después',exact:true}).click();await expect(question(page)).toHaveCount(0);
 await expect(name(page)).toHaveValue('Lateral corregido');await expect(saveButton(page)).toBeDisabled();
 await page.getByRole('button',{name:'Actualizar desde el modelo',exact:true}).click();
 await question(page).getByRole('button',{name:'Descartar y actualizar',exact:true}).click();
 await expect(name(page)).toHaveValue('Lateral - Blanco');await expect(page.getByText('Modelo cambiado',{exact:true})).toHaveCount(0);
});

test('otro archivo, o la misma ruta con otros muebles, nunca recibe la guía',async({page},info)=>{
 await guide(page,info.outputDir);await name(page).fill('Lateral corregido');
 await openFile(page,COCINA,500);await expect(page.getByRole('alert')).toContainText('Cambió el modelo activo');await expect(question(page)).toHaveCount(0);
 // Con la pregunta abierta se vuelve a cambiar de archivo: la pregunta se va y nada se aplica.
 await openFile(page,COCINA);await expect(question(page)).toBeVisible();
 await openFile(page,'D:\\Copias\\Cocina.skp');await expect(question(page)).toHaveCount(0);
 const scans=count('scan');await page.getByRole('button',{name:'Actualizar desde el modelo',exact:true}).click();
 await expect(page.getByRole('alertdialog',{name:'Descartar cambios y actualizar desde el modelo'}).getByRole('button')).toHaveText(['Seguir editando','Descartar y actualizar']);
 expect(count('scan')).toBe(scans);expect((await inspect()).operations).toEqual([]);
});

test('sin nada pendiente, al volver la guía se lee sola',async({page},info)=>{
 await guide(page,info.outputDir);
 await openFile(page,'C:\\Obras\\Baño.skp');await expect(page.getByRole('alert')).toContainText('Actualizá desde el modelo');
 await openFile(page,COCINA);await expect(page.getByText('Modelo cambiado',{exact:true})).toHaveCount(0);
 await expect(name(page)).toHaveValue('Lateral - Blanco');await expect(page.getByRole('alertdialog')).toHaveCount(0);await expect(page.getByRole('alert')).toHaveCount(0);
});

test('la guía guardada sin guardar el SKP también está pendiente: el archivo reabierto no la tiene',async({page},info)=>{
 await guide(page,info.outputDir);await name(page).fill('Lateral corregido');await saveButton(page).click();
 await expect.poll(async()=>(await inspect()).guide.revision).toBe(1);await expect(page.locator('.ux-busy')).toHaveCount(0);
 await openFile(page,'C:\\Obras\\Baño.skp');await openFile(page,COCINA);expect((await inspect()).guide.revision).toBe(0);
 await question(page).getByRole('button',{name:'Seguir con mis cambios',exact:true}).click();
 await expect(page.getByText('Se conservaron los cambios sin guardar.')).toBeVisible();await expect(name(page)).toHaveValue('Lateral corregido');
 await saveButton(page).click();await expect.poll(async()=>(await inspect()).names['11']).toBe('Lateral corregido');
});

test('un nombre de más de 80 caracteres se avisa en su fila y guardar no lo toca en SketchUp',async({page},info)=>{
 const piece='Lateral de bajo mesada para lavavajillas con recorte de zócalo y pasacables para el lado izquierdo',root='Bajo mesada de cocina con cajonera a la izquierda y lugar para lavavajillas de 60, módulo M5';
 await boot(page,info.outputDir);await send('__names_rename',{persistentId:11,name:piece});await send('__names_rename',{persistentId:1,name:root});
 await page.getByRole('button',{name:'Actualizar desde el modelo',exact:true}).click();
 const generate=page.getByRole('button',{name:'Generar guías (2)',exact:true});await expect(generate).toBeEnabled();await generate.click();
 await expect(name(page)).toHaveValue(/^Lateral de bajo mesada .*….*lado izquierdo$/);
 await expect(page.getByLabel('Nombre del mueble',{exact:true})).toHaveValue(/^Bajo mesada de cocina .*….*módulo M5$/);
 await expect(page.getByText(`En SketchUp es «${piece}».`)).toBeVisible();
 await expect(page.getByText(`En SketchUp es «${root}».`)).toBeVisible();
 for(const [width,height] of [[1536,864],[1100,700],[440,760]]){
  await page.setViewportSize({width,height});await name(page).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath(`nombre-largo-${width}.png`)});
  await page.getByLabel('Nombre del mueble',{exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath(`mueble-largo-${width}.png`)});
 }
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
 expect(violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>v.id)).toEqual([]);
 await saveButton(page).click();await expect.poll(async()=>(await inspect()).guide.revision).toBe(1);
 const after=await inspect();expect(after.names['11']).toBe(piece);expect(after.names['1']).toBe(root);
});
