import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {showIds} from './ids';

// 0.8.49: Muebles → aviso de cantos → Materiales → ficha de canto → Muebles → Maderera, con la guía SIN guardar.
// UI empaquetada + controlador Ruby real con dobles de la API, incluidos los avisos que Ruby manda a la ventana
// (materiales_guia_driver.rb). No es SketchUp nativo ni un modelo de cliente.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
type Call={action:string;data:Record<string,unknown>;error?:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:Call[],errors:string[];
function raw(message:string):Promise<Reply>{
 return new Promise(done=>{const msg=JSON.parse(message),call:Call={action:msg.action,data:msg.data};calls.push(call);pending.set(msg.id,reply=>{call.error=reply.error;done(reply);});child.stdin.write(message+'\n');});
}
async function send<T>(action:string,data:unknown={}):Promise<T>{const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action,data}));expect(reply.error,action).toBeNull();return reply.result as T;}
type Item={id:string;name:string;kind:string;price:{amount:number}|null;thicknessesMm:number[];widthsMm:number[]};
type Library={catalog:{revision:number;items:Item[]};materials:{name:string;binding:{catalogId:string}|null}[]};
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];let loaded=false;
 child=spawn(ruby,['sketchup_offline/test/materiales_guia_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});
 createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);if(reply.push){if(loaded)void page.evaluate(reply.push).catch(()=>{});return;}const done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
 // La placa ya tiene su ficha completa y vinculada: lo único que falta es el canto.
 await send('scan');
 const added=await send<Library>('catalog_add',{revision:0,item:{name:'Blanco Nature 18',kind:'sheet'}}),board=added.catalog.items[0];
 await send('catalog_save',{revision:added.catalog.revision,items:[{...board,sku:'BLA-18',thicknessesMm:[18],lengthMm:2600,widthMm:1830,grain:false}]});
 await send('__bind_material',{catalogId:board.id,materialName:'Blanco Nature 18'});
 await page.exposeFunction('guiaRequest',raw);
 await page.addInitScript({content:'window.sketchup={request:function(message){window.guiaRequest(message).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Recurso inesperado.');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);loaded=true;await page.goto('https://planos-santo.test/index.html');
 await page.getByRole('button',{name:'Generar guías (1)',exact:true}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const notice=(page:Page)=>page.locator('.piece-edges-notice');
const red=(page:Page)=>page.locator('.piece-edges line[data-state=edge]');
/** Desde el aviso de Muebles hasta la ficha abierta, con tipo Canto elegido. */
async function openEdgeFicha(page:Page){
 await notice(page).getByRole('button',{name:'Abrir Materiales'}).click();
 await page.getByRole('button',{name:'Revisar materiales del modelo'}).click();await page.getByRole('button',{name:'Crear ficha desde material'}).click();
 const dialog=page.getByRole('dialog',{name:'Crear ficha desde «Blanco pintado a mano»'});
 await dialog.getByLabel('Tipo',{exact:true}).selectOption('edge');return dialog;
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('guía recién generada y editada → ficha de canto → canto en rojo, nada editado se pierde y Maderera sin bloqueo',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral corregido');
 await page.getByLabel('Módulo de este mueble',{exact:true}).fill('M09');
 await page.getByLabel('Nombre del mueble',{exact:true}).fill('Sobre bajo mesada');
 await page.locator('.ux-module-heading').click();
 await expect(notice(page)).toContainText('«Blanco pintado a mano» está pintado en cantos, pero no es un material de tipo canto.');
 await expect(red(page)).toHaveCount(0);
 // Una nota y una pieza oculta en la vista interior, también sin guardar.
 await rail(page,'Planos A4').click();await page.getByRole('tab',{name:'Ajustar vistas',exact:true}).click();
 const visibility=page.getByRole('button',{name:'Editar visibilidad interior',exact:true});if(!await visibility.isVisible())await page.getByText(/^Piezas visibles en la vista interior ·/).click();await visibility.click();
 await page.getByLabel('Visible en interior 1/12',{exact:true}).uncheck();await page.getByRole('button',{name:'Aplicar visibilidad interior',exact:true}).click();
 await showIds(page);await page.getByRole('button',{name:'Agregar nota',exact:true}).click();await page.getByRole('button',{name:'Seleccionar P01',exact:true}).click();await page.getByLabel('Texto de la nota').fill('Revisar la fijación');
 await rail(page,'Muebles').click();
 const dialog=await openEdgeFicha(page);
 await expect(dialog.getByLabel('Ancho estándar 1 (mm)')).toHaveValue('22');await expect(dialog.getByLabel('Ancho estándar 2 (mm)')).toHaveValue('45');
 await expect(dialog.getByLabel('Espesor estándar 1 (mm)')).toHaveValue('0,45');await expect(dialog.getByLabel('Espesor estándar 2 (mm)')).toHaveValue('2');
 await dialog.getByRole('tab',{name:'Precio',exact:true}).click();const price=dialog.getByLabel('Precio (opcional)');
 await price.fill('1,500');await dialog.getByRole('button',{name:'Guardar ficha y vincular'}).click();
 await expect(dialog.getByText('Precio: escribí un importe como 1500,50 o 1.500,50.')).toBeVisible();await expect(price).toBeFocused();expect(calls.some(call=>call.action==='material_model_commit')).toBe(false);
 await price.fill('1500.50');await dialog.getByRole('button',{name:'Guardar ficha y vincular'}).click();await expect(dialog).toHaveCount(0);
 expect(calls.filter(call=>call.action==='material_model_commit').map(call=>call.error)).toEqual([null]);
 const library=await send<Library>('skm_library'),edge=library.catalog.items.find(item=>item.name==='Blanco pintado a mano')!;
 expect(edge).toMatchObject({kind:'edge',thicknessesMm:[0.45,2],widthsMm:[22,45],price:{amount:1500.5}});
 expect(library.materials.find(material=>material.name===edge.name)?.binding?.catalogId).toBe(edge.id);
 // De vuelta: relee sola, el canto se ve en rojo y lo editado sigue, sin guardar.
 await rail(page,'Muebles').click();await expect(red(page)).toHaveCount(2);await expect(notice(page)).toHaveCount(0);
 await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Lateral corregido');
 await expect(page.getByLabel('Módulo de este mueble',{exact:true})).toHaveValue('M09');
 await expect(page.getByLabel('Nombre del mueble',{exact:true})).toHaveValue('Sobre bajo mesada');
 await expect(rail(page,'Muebles')).toHaveAttribute('title',/Guía sin guardar/);await expect(page.getByRole('alertdialog')).toHaveCount(0);
 expect(calls.some(call=>call.action==='save')).toBe(false);
 // Maderera: el TXT no tiene nada pendiente.
 await rail(page,'Maderera').click();await expect(page.getByText('TXT listo',{exact:true})).toHaveCount(1);await expect(page.locator('main')).toContainText('Blanco pintado a mano');
 // Y la guía se guarda con todo lo editado.
 await page.keyboard.press('Control+s');await expect.poll(()=>calls.filter(call=>call.action==='save').map(call=>call.error)).toEqual([null]);
 const [saved]=calls.find(call=>call.action==='save')!.data.furniture as {groupName:string;naming:{moduleCode:string};notes:{pieceId:string;text:string}[];pieces:{id:string;name:string}[];presentation:{guide:{hiddenPieceIds:string[]}}}[];
 expect(saved).toMatchObject({groupName:'Sobre bajo mesada',naming:{moduleCode:'M09'},notes:[{pieceId:'1/11',text:'Revisar la fijación'}],presentation:{guide:{hiddenPieceIds:['1/12']}}});
 expect(saved.pieces.find(piece=>piece.id==='1/11')!.name).toContain('Lateral corregido');
});

test('sin ediciones la guía recién generada sigue sin guardar; sin ancho, el aviso final dice qué falta',async({page},info)=>{
 await boot(page,info.outputDir);
 await expect(rail(page,'Muebles')).toHaveAttribute('title',/Guía sin guardar/);
 const dialog=await openEdgeFicha(page);
 await dialog.getByRole('button',{name:'Quitar ancho 22 mm'}).click();await dialog.getByRole('button',{name:'Quitar ancho 45 mm'}).click();
 await expect(dialog.getByText(/para Maderera falta: ancho/)).toBeVisible();
 await dialog.getByRole('button',{name:'Guardar ficha y vincular'}).click();await expect(dialog).toHaveCount(0);
 await expect(page.getByText('Ficha «Blanco pintado a mano» guardada y vinculada. Para Maderera falta: ancho.',{exact:true})).toBeInViewport();
 await rail(page,'Muebles').click();await expect(red(page)).toHaveCount(2);
 await expect(rail(page,'Muebles')).toHaveAttribute('title',/Guía sin guardar/);
 expect(calls.filter(call=>call.action==='dirty').pop()!.data).toEqual({value:true});expect(calls.some(call=>call.action==='save')).toBe(false);
});

test('Deshacer el vínculo en SketchUp no toca lo editado en la guía',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral corregido');await page.locator('.ux-module-heading').click();
 const dialog=await openEdgeFicha(page);await dialog.getByRole('button',{name:'Guardar ficha y vincular'}).click();await expect(dialog).toHaveCount(0);
 await rail(page,'Muebles').click();await expect(red(page)).toHaveCount(2);
 await send('__names_undo');await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));
 await expect(red(page)).toHaveCount(0);await expect(notice(page)).toContainText('no es un material de tipo canto');
 await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Lateral corregido');
 await expect(rail(page,'Muebles')).toHaveAttribute('title',/Guía sin guardar/);
});
