import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {toMuebles,toPlanos,planosTab,openOptions,toggleOptions} from './fixtures/modules';

// 0.8.50 · Planos A4: «Guardar y exportar», notas de piezas que no se ven, «Ir a corregir» en cada error y qué PDF trae
// un mueble. UI empaquetada + controlador Ruby real con dobles de la API; placas SINTÉTICAS. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:string[],errors:string[];
let respond:((action:string,reply:Reply)=>Reply)|undefined;
function native(message:string):Promise<Reply>{return new Promise(done=>{pending.set(JSON.parse(message).id,done);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];respond=undefined;
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{const {action}=JSON.parse(raw);calls.push(action);const reply=await native(raw);return respond?respond(action,reply):reply;});
 await page.addInitScript({content:'window.sketchup={request(raw){window.planosRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await toPlanos(page);
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const sheet=(page:Page)=>page.getByRole('region',{name:'Vista previa del PDF A4',exact:true});
const times=(action:string)=>calls.filter(call=>call===action).length;
async function shots(page:Page,path:(name:string)=>string,name:string){
 for(const [width,height] of [[1536,864],[1100,700]]){await page.setViewportSize({width,height});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);
  await page.screenshot({path:path(`${name}-${width}.png`)});}
}

test('2 · placa y cantos con la guía sin guardar: el aviso la guarda y exporta con un clic, nunca solo',async({page},info)=>{
 await boot(page,info.outputDir);
 respond=(action,reply)=>action==='order_references_partial'&&!/^Guardá los cambios/.test(reply.error||'')?{...reply,error:null,result:{references:{},pending:[],excluded:[]}}:reply;
 await openOptions(page);await page.getByLabel(/Imprimir placa y cantos/).check();await toggleOptions(page);
 await expect(sheet(page).locator('.a4-order-pill')).toHaveText('! Placa y cantos: sin leer');
 await expect(page.locator('.ux-sheet-notice')).toContainText('Para imprimir placa y cantos, guardá la guía.');
 await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();
 const alert=page.locator('.ux-notices').getByRole('alert');await expect(alert).toContainText('El PDF no se exportó: para imprimir placa y cantos hay que guardar la guía.');
 expect(times('save')).toBe(0);expect(times('pdf')).toBe(0);
 await shots(page,name=>info.outputPath(name),'guardar-y-exportar');
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.impact} ${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`)).toEqual([]);
 await alert.getByRole('button',{name:'Guardar y exportar',exact:true}).click();
 const done=page.locator('.ux-notices').getByRole('status');await expect(done).toContainText('PDF guardado:');
 await expect(alert).toHaveCount(0);expect(times('save')).toBe(1);expect(times('pdf')).toBe(1);
 // The save left the .skp pending: the final notice keeps it, with its action.
 await expect(done).toContainText('Falta guardar el archivo .skp');await expect(done.getByRole('button',{name:'Guardar SKP',exact:true})).toBeVisible();
 await expect(done.getByRole('button',{name:'Abrir carpeta',exact:true})).toBeVisible();
 await expect(page.locator('.ux-sheet-notice')).toHaveCount(0);await expect(sheet(page).locator('.a4-order-pill')).toHaveText(/^✓ Con placa y cantos de Maderera/);
 await shots(page,name=>info.outputPath(name),'exportado');
});

test('2 · si no se puede guardar, no exporta',async({page},info)=>{
 await boot(page,info.outputDir);respond=(action,reply)=>action==='save'?{...reply,result:null,error:'No se pudo guardar la guía.'}:reply;
 await openOptions(page);await page.getByLabel(/Imprimir placa y cantos/).check();await toggleOptions(page);
 await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();
 const alert=page.locator('.ux-notices').getByRole('alert');await alert.getByRole('button',{name:'Guardar y exportar',exact:true}).click();
 await expect(alert).toContainText('No se pudo guardar la guía.');expect(times('pdf')).toBe(0);
});

test('4 y 6 · el cartel dice que la opción está apagada y queda claro qué PDF es de un mueble',async({page},info)=>{
 await boot(page,info.outputDir);const preview=sheet(page);
 await expect(preview.locator('.a4-order-state')).toHaveText('Placa y cantos: no se imprimen. Se activan en Opciones.');
 await expect(preview.getByRole('link',{name:'Abrir solo este mueble',exact:true})).toBeVisible();
 await expect(preview).toContainText('«Exportar PDF A4» junta los 2 muebles.');await expect(page.locator('.piece-count')).toHaveText(/ · mueble 1 de 2$/);
 await expect(preview.getByRole('status')).toHaveText('Hoja lista');
 const [download]=await Promise.all([page.waitForEvent('download'),preview.getByRole('link',{name:'Descargar solo este mueble',exact:true}).click()]);expect(await download.path()).toBeTruthy();
 await shots(page,name=>info.outputPath(name),'hoja-un-mueble');
});

test('0.8.52: Enter en un nombre pasa a la pieza siguiente, pero no le roba el foco a otro campo',async({page},info)=>{
 await boot(page,info.outputDir);await toMuebles(page);const name=page.getByLabel('Nombre P01',{exact:true}),next=page.getByLabel('Nombre P02',{exact:true}),furniture=page.getByLabel('Nombre del mueble',{exact:true});
 await name.focus();await name.press('Enter');await expect(next).toBeFocused();
 // En el mismo cuadro: Enter y enseguida el nombre del mueble.
 await name.focus();await furniture.evaluate(node=>{document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));(node as HTMLElement).focus();return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));});
 await expect(furniture).toBeFocused();
});

test('5 · «Ir a corregir» lleva a la nota, al nombre de la pieza y al del mueble',async({page},info)=>{
 await boot(page,info.outputDir);const preview=sheet(page),alert=preview.getByRole('alert'),fix=alert.getByRole('button',{name:'Ir a corregir',exact:true});
 await planosTab(page,'Ajustar vistas');await page.getByRole('radio',{name:'Exterior',exact:true}).click();
 await page.locator('details.view-adjustments').evaluate(node=>{(node as HTMLDetailsElement).open=true;});await page.getByRole('checkbox',{name:'Mostrar IDs en el dibujo',exact:true}).check();
 await page.getByRole('button',{name:'Agregar nota',exact:true}).click();await page.getByRole('button',{name:'Seleccionar P01',exact:true}).click();
 const note=page.getByLabel('Texto de la nota');await note.fill('Cortar 漢');await planosTab(page,'Hoja A4');
 await expect(alert).toHaveAttribute('data-fit-kind','glyph');await shots(page,name=>info.outputPath(name),'ir-a-corregir');
 await fix.click();await expect(note).toBeFocused();await note.fill('Cortar');await expect(alert).toHaveCount(0);
 await toMuebles(page);const name=page.getByLabel('Nombre P01',{exact:true});await name.fill('Lateral 漢');await name.press('Enter');
 await toPlanos(page);await planosTab(page,'Hoja A4');await expect(alert).toHaveAttribute('data-fit-kind','glyph');await fix.click();
 await expect(name).toBeFocused();await name.fill('Lateral');await name.press('Enter');
 const furniture=page.getByLabel('Nombre del mueble',{exact:true});await furniture.fill('MUEBLE '.repeat(12).slice(0,80));await furniture.press('Enter');
 await toPlanos(page);await planosTab(page,'Hoja A4');await expect(alert).toHaveAttribute('data-fit-kind','header');await fix.click();await expect(furniture).toBeFocused();
});
