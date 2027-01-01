import {test,expect,type Locator,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {parseObra} from '../../lib/obra';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

// Módulo «Herrajes» 0.8.41: lo calculado por el nombre (0.8.36) o elegido por la forma (0.8.39), colocado en 3D (0.8.37)
// y lo agregado a mano por mueble (se guarda con la guía y suma al CSV y al paquete de obra de Piezas). Corre sobre la UI
// empaquetada y el controlador Ruby real con dobles de la API (names_bridge_driver.rb, modos materials-cutlist*).
// No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
// 0.8.37: acciones que responde la prueba en lugar del controlador (el doble de Piezas no dibuja geometría).
let fake:Record<string,(data:Record<string,unknown>)=>unknown>={};
let child:ChildProcessWithoutNullStreams,pending:Map<string,{resolve:(r:Reply)=>void;reject:(e:Error)=>void}>,calls:{action:string;data:Record<string,unknown>}[],replies:Map<string,Reply>,errors:string[];
function native(message:string):Promise<Reply>{return new Promise((resolve,reject)=>{const msg=JSON.parse(message);if(child.stdin.writableEnded){resolve({version:1,id:msg.id,result:null,error:'Driver cerrado.'});return;}pending.set(msg.id,{resolve,reject});child.stdin.write(message+'\n');});}
async function send(action:string,data:unknown={}){const reply=await native(JSON.stringify({version:1,id:randomUUID(),action,data}));expect(reply.error).toBeNull();return reply.result;}
async function boot(page:Page,folder:string,mode='materials-cutlist'){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];fake={};replies=new Map();errors=[];await page.setViewportSize({width:1500,height:1100});
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,mode],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 let stderr='';child.stderr.on('data',chunk=>{stderr+=String(chunk);});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line),entry=pending.get(reply.id);if(entry){pending.delete(reply.id);entry.resolve(reply);}});child.on('exit',()=>{for(const entry of pending.values())entry.reject(new Error(stderr));pending.clear();});
 await page.exposeFunction('shellRequest',async(raw:string)=>{const msg=JSON.parse(raw),{action,data}=msg;calls.push({action,data});
  if(action==='ui_ready')return {version:1,id:msg.id,result:{},error:null};
  if(action==='ui_loading'||action==='quick_action_ack')return {version:1,id:msg.id,result:true,error:null};
  // Una respuesta {__error} de la prueba llega como error del controlador.
  if(fake[action]){const out=fake[action](data) as {__error?:string};return out&&typeof out==='object'&&'__error' in out?{version:1,id:msg.id,result:null,error:out.__error}:{version:1,id:msg.id,result:out,error:null};}
  const reply=await native(raw);replies.set(msg.id,reply);if(['piece_highlight','piece_highlight_restore','cutlist','cutlist_csv','obra_json'].includes(action))replies.set(action,reply);return reply;
 });
 await page.addInitScript({content:'window.sketchup={request:function(raw){window.shellRequest(raw).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};window.__prints=[];window.print=function(){window.__prints.push(document.body.className);};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected resource');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.clock.install();await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await expect.poll(()=>calls.filter(call=>call.action==='ui_ready').length).toBe(1);
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const axeSource=require.resolve('axe-core/axe.min.js');
type AxeResult={violations:{id:string;impact:string;help:string;nodes:{target:string[];failureSummary:string}[]}[]};
async function axe(page:Page,label:string){
 if(!await page.evaluate(()=>'axe' in window))await page.evaluate(await readFile(axeSource,'utf8'));
 const found=await page.evaluate(async()=>{const result:AxeResult=await (window as unknown as {axe:{run:(context:unknown,options:unknown)=>Promise<AxeResult>}}).axe.run({include:[['body']]},{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
  return result.violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>`${v.impact} ${v.id}: ${v.nodes.map(n=>n.target.join(' ')+' | '+n.failureSummary.replace(/\s+/g,' ')).join(' ;; ')}`);});
 return found.map(line=>`[${label}] ${line}`);
}
async function openHardware(page:Page){
 await rail(page,'Herrajes').click();await expect(rail(page,'Herrajes')).toHaveAttribute('aria-current','page');
 await expect.poll(()=>replies.has('cutlist')?replies.get('cutlist')!.error:'pendiente').toBeNull();
 const view=page.locator('section.hardware');await expect(view.getByRole('heading',{level:2,name:'Herrajes',exact:true})).toBeVisible();
 await expect(view.locator('.cutlist-totals')).not.toHaveText('');
 return {view,card:(name:string)=>view.getByRole('region',{name,exact:true})};
}
async function more(view:Locator,item:string){
 await view.getByRole('button',{name:'Más',exact:true}).click();
 await view.page().getByRole('menu',{name:'Más acciones de herrajes'}).getByRole('menuitem',{name:item,exact:true}).click();
}
async function addFicha(name:string,sku:string){
 const library=await send('catalog_load') as {catalog:{revision:number}};
 const added=await send('catalog_add',{revision:library.catalog.revision,item:{name,kind:'hardware'}}) as {catalog:{revision:number;items:Record<string,unknown>[]}};
 const item=added.catalog.items.find(i=>i.name===name)!;Object.assign(item,{sku});
 await send('catalog_save',{revision:added.catalog.revision,items:added.catalog.items});
 return item.id as string;
}
const csvRows=async()=>(await readFile((replies.get('cutlist_csv')!.result as {path:string}).path)).subarray(3).toString('utf8').split('\r\n').slice(1,-1).map(line=>line.split(';'));

test('Herrajes: módulo propio en la barra, sin guías lleva a Muebles',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 // En la barra, después de Piezas.
 const names=await page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button').allInnerTexts();
 const order=names.map(text=>text.split('\n')[0].trim());
 expect(order.indexOf('Herrajes')).toBe(order.indexOf('Piezas')+1);
 // Abrir Herrajes alcanza: como Piezas, genera las guías de los muebles marcados.
 const {view,card}=await openHardware(page);
 expect(calls.filter(call=>call.action==='generate')).toHaveLength(1);
 await expect(view.getByRole('button',{name:'Colocar en el modelo',exact:true})).toBeVisible();
 // 0.8.45 (DIS-01): el primario es azul marino en todos los módulos.
 await expect(view.getByRole('button',{name:'Poner tocando',exact:true})).toHaveCSS('background-color','rgb(0, 0, 40)');
 await expect(view.getByRole('button',{name:'Ayuda: Herrajes',exact:true})).toBeVisible();
 // 0.8.63: «Más» (Quitar del modelo) aparece cuando hay algo dibujado.
 await expect(view.getByRole('button',{name:'Más',exact:true})).toHaveCount(0);
 await expect(card('Bajo Mesada')).toContainText('Sin herrajes');
 await expect(card('Otro mueble').getByRole('table',{name:'Herrajes de Otro mueble'})).toBeVisible();
 expect(await axe(page,'Herrajes')).toEqual([]);
});

test('Herrajes: una pieza llamada Puerta suma bisagras y tirador con la ficha de la biblioteca',async({page},info)=>{
 // 0.8.36 (antes al pie de Piezas): la ficha de bisagra se crea en la biblioteca real; el tirador no tiene ficha.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const library=await send('catalog_load') as {catalog:{revision:number}};
 const added=await send('catalog_add',{revision:library.catalog.revision,item:{name:'Bisagra cazoleta codo 0',kind:'hardware'}}) as {catalog:{revision:number}};
 // Una segunda bisagra archivada no se usa ni vuelve ambigua la activa (catalog_load trae las archivadas).
 const old=await send('catalog_add',{revision:added.catalog.revision,item:{name:'Bisagra vieja',kind:'hardware'}}) as {catalog:{revision:number;items:{id:string;name:string}[]}};
 const extras=await send('material_extras') as {statesRevision:number};
 await send('material_archive',{catalogIds:[old.catalog.items.find(i=>i.name==='Bisagra vieja')!.id],archived:true,revision:old.catalog.revision,statesRevision:extras.statesRevision,confirmed:true});
 const {view,card}=await openHardware(page);
 const otro=card('Otro mueble'),rows=otro.getByRole('table',{name:'Herrajes de Otro mueble'}).locator('tbody tr');
 await expect(rows).toHaveCount(2);
 await expect(rows.nth(0).locator('.hardware-name')).toHaveText('Bisagra cazoleta codo 0');
 await expect(rows.nth(0).locator('td').nth(1)).toHaveText('2');
 await expect(rows.nth(0)).toContainText('Puerta: 2 c/u');
 await expect(rows.nth(0).locator('.hardware-tag')).toHaveCount(0); // 0.8.63: la marca es solo para lo puesto a mano.
 await expect(rows.nth(1)).toContainText('Tirador');
 await expect(rows.nth(1)).toContainText('Sin ficha en la biblioteca');
 await expect(view.locator('.cutlist-totals')).toHaveText('2 bisagras · 1 tirador');
 expect(await axe(page,'herrajes calculados')).toEqual([]);
 // Filtro por mueble.
 await view.getByLabel('Mueble',{exact:true}).selectOption({label:'Bajo Mesada'});
 await expect(otro).toHaveCount(0);await expect(card('Bajo Mesada')).toBeVisible();
 await view.getByLabel('Mueble',{exact:true}).selectOption({label:'Todos los muebles'});
 // El lápiz de la ficha lleva a Materiales.
 await otro.getByRole('button',{name:'Editar la ficha de Bisagra cazoleta codo 0 en Materiales'}).click();
 await expect(rail(page,'Materiales')).toHaveAttribute('aria-current','page');
 await expect(page.getByRole('dialog',{name:'Propiedades del material «Bisagra cazoleta codo 0»'})).toBeVisible();
});

test('Herrajes: en 3D, lado de las bisagras y colocar o quitar en el modelo',async({page},info)=>{
 // 0.8.37: el estado lo responde el controlador Ruby real (no hay herrajes); colocar y quitar los responde la prueba
 // (la geometría se prueba en hardware_model_test.rb). Se verifica lo que la UI manda a SketchUp.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {view,card}=await openHardware(page);
 // El estado se pide después de mostrar el listado: se espera el pedido, si no la prueba corre una carrera con la ventana.
 await expect.poll(()=>calls.some(call=>call.action==='hardware_status')).toBe(true);
 await expect(view.locator('.cutlist-totals')).not.toContainText('en el modelo');
 const door=card('Otro mueble').getByRole('radiogroup',{name:/^Bisagras de Puerta/});
 await expect(door.getByRole('radio',{name:/Izquierda/})).toBeChecked();
 await expect(door.getByRole('radio',{name:/Izquierda/})).toHaveAccessibleName('Izquierda (sugerida)');
 await door.getByRole('radio',{name:/Derecha/}).check();
 let sent:{id:string;placements:{pieceId:string;kind:string;side:string;lengthMm:number|null;matrix:number[];spec?:string}[]}[]=[];
 fake.hardware_place=data=>{sent=data.furniture as typeof sent;const piece=sent[0].placements[0].pieceId;
  return {placed:sent[0].placements.length,status:[{furnitureId:sent[0].id,furnitureName:'Otro mueble',hinges:2,runners:0,handles:1,handleSpecs:{[piece]:sent[0].placements[2].spec!},sides:{[piece]:'right'}}]};};
 await view.getByRole('button',{name:'Colocar en el modelo',exact:true}).click();
 await expect(view.locator('.cutlist-notice')).toHaveText('3 herrajes colocados en el modelo, en la etiqueta «Planos Santo · Herrajes». Ctrl+Z en SketchUp lo deshace.');
 expect(sent).toHaveLength(1);
 expect(sent[0].placements.map(p=>[p.kind,p.side,p.lengthMm,p.matrix.length])).toEqual([['hinge','right',null,16],['hinge','right',null,16],['handle','left',128,16]]);
 await expect(view.locator('.cutlist-totals')).toHaveText('2 bisagras · 1 tirador');
 await expect(card('Otro mueble').locator('.hardware-placed')).toHaveText('En el modelo: 2 bisagras y 1 tirador');
 await expect(view.getByRole('button',{name:'Volver a colocar',exact:true})).toBeEnabled();
 expect(await axe(page,'herrajes 3D')).toEqual([]);
 // Cambiar el lado después de colocar avisa que hay que volver a colocar.
 await door.getByRole('radio',{name:/Izquierda/}).check();
 await expect(view.getByText('Cambiaste el lado de alguna puerta: volvé a colocar.')).toBeVisible();
 let removed:string[]=[];
 fake.hardware_remove=data=>{removed=data.furnitureIds as string[];return {removed:2,status:[]};};
 await more(view,'Quitar del modelo');
 await expect(view.locator('.cutlist-notice')).toHaveText('2 herrajes quitados del modelo. Ctrl+Z en SketchUp lo deshace.');
 expect(removed).toEqual([sent[0].id]);
 // 0.8.63: sin nada dibujado el menú se va y el foco sigue en el botón principal.
 await expect(view.getByRole('button',{name:'Más',exact:true})).toHaveCount(0);
 await expect(view.getByRole('button',{name:'Colocar en el modelo',exact:true})).toBeEnabled();
 await expect(view.getByRole('button',{name:'Colocar en el modelo',exact:true})).toBeFocused();
});

test('Herrajes: el lado y la altura de una bisagra se guardan con la guía y vuelven al abrir',async({page},info)=>{
 // 0.8.61: guardado y lectura por el controlador Ruby real. La puerta del doble mide 720 mm de alto.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {view,card}=await openHardware(page),door=card('Otro mueble').locator('.hinge-door');
 await door.getByRole('radio',{name:/Derecha/}).check();await expect(view.locator('.hardware-unsaved')).toHaveCount(0);
 await door.getByRole('button',{name:/^Cambiar las alturas/}).click();
 const low=door.getByRole('textbox',{name:/^Bisagra 1 de/});await low.fill('120,5');
 await expect(view.locator('.hardware-unsaved')).toBeVisible();
 // Con el campo todavía en foco: lo escrito no se pierde.
 await page.keyboard.press('Control+s');await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 const saved=calls.filter(call=>call.action==='save').at(-1)!.data.furniture as {hingeHoles?:{side:string;heights:number[]}[]}[];
 expect(saved.flatMap(f=>f.hingeHoles||[]).map(h=>[h.side,h.heights[0]])).toEqual([['right',120.5]]);
 await page.reload();const again=(await openHardware(page)).card('Otro mueble').locator('.hinge-door');
 await expect(again.getByRole('radio',{name:/Derecha/})).toBeChecked();await expect(again).toContainText('Alturas: 120,5 ·');await expect(again).not.toContainText('automáticas');
});

test('Herrajes: los dibujados sin puertas ni cajones con nombre se pueden quitar, y Deshacer en SketchUp actualiza el estado',async({page},info)=>{
 // 0.8.37: el modelo de esta prueba no tiene piezas llamadas Puerta ni Fte; el estado (lo dibujado antes) lo responde la prueba.
 await boot(page,info.outputDir,'materials-cutlist');
 fake.hardware_status=()=>({status:[{furnitureId:'1',furnitureName:'Bajo Mesada',hinges:4,runners:0,sides:{}}]});
 const {view,card}=await openHardware(page);
 await expect(card('Bajo Mesada').locator('.hardware-placed')).toHaveText('En el modelo: 4 bisagras');
 await expect(card('Bajo Mesada')).toContainText('Sin herrajes');
 // 0.9.4: volver a colocar también lo limpia (antes quedaba apagado), y se avisa.
 await expect(view.getByRole('button',{name:'Volver a colocar',exact:true})).toBeEnabled();await expect(view.getByText('Bajo Mesada: en el modelo quedan herrajes que ya no lleva. Volvé a colocar.')).toBeVisible();
 await view.getByRole('button',{name:'Más',exact:true}).click();
 await expect(page.getByRole('menuitem',{name:'Quitar del modelo',exact:true})).toBeEnabled();
 await page.keyboard.press('Escape');
 expect(await axe(page,'herrajes sin nombres')).toEqual([]);
 // Ctrl+Z en SketchUp: Ruby avisa que ya no hay herrajes y el estado se va.
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-hardware-changed',{detail:{status:[]}})));
 await expect(card('Bajo Mesada').locator('.hardware-placed')).toHaveCount(0);
 await expect(view.getByRole('button',{name:'Colocar en el modelo',exact:true})).toBeDisabled();
});

test('Herrajes: una pieza elegida como puerta suma herrajes y la elección se puede quitar',async({page},info)=>{
 // 0.8.39: lo elegido por pieza llega con el estado de herrajes (acá lo responde la prueba) y se quita con `hardware_role`.
 await boot(page,info.outputDir,'materials-cutlist');
 const {view}=await openHardware(page);
 const piece=(replies.get('cutlist')!.result as {pieces:{ids:string[];name:string;furnitureId:string}[]}).pieces[0];
 await expect(view.locator('tr.is-calculated')).toHaveCount(0);
 // Deshacer en SketchUp devolvió una elección: la pieza pasa a contar como puerta.
 const owner=view.locator(`section.hardware-card[data-furniture="${piece.furnitureId}"]`);
 // El aviso real llega siempre después de la lectura inicial; acá se repite hasta que la ventana la haya recibido.
 await expect(async()=>{
  await page.evaluate(id=>window.dispatchEvent(new CustomEvent('planos-santo-hardware-changed',{detail:{status:[],roles:{[id]:'door'}}})),piece.ids[0]);
  await expect(owner.locator('tr.is-calculated').first()).toContainText('Bisagra cazoleta 35 mm',{timeout:500});
 }).toPass({timeout:10000});
 const chosen=owner.getByRole('group',{name:'Elegidos por pieza'});
 await expect(chosen).toContainText(`${piece.name}`);
 await expect(chosen).toContainText('puerta');
 expect(await axe(page,'herrajes elegidos')).toEqual([]);
 let sent:Record<string,unknown>={};
 fake.hardware_role=data=>{sent=data;return {roles:{}};};
 await chosen.getByRole('button',{name:/^Quitar la elección de /}).click();
 await expect(view.locator('.cutlist-notice')).toContainText('vuelve a decidir el nombre');
 expect(sent).toEqual({pieceIds:[piece.ids[0]],role:null});
 await expect(view.locator('tr.is-calculated')).toHaveCount(0);
 await expect(chosen).toHaveCount(0);
});

test('Herrajes 0.8.49: una pieza calculada se saca con «No lleva herrajes» y se vuelve atrás',async({page},info)=>{
 // Con el controlador Ruby real: la elección queda guardada en el modelo.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {view,card}=await openHardware(page),otro=card('Otro mueble'),rows=otro.locator('tr.is-calculated');
 await expect(rows).toHaveCount(2);
 // Un solo botón por pieza, en su primera fila, aunque también lleve tirador.
 const without=otro.getByRole('button',{name:/^Puerta.*: no lleva herrajes$/});
 await expect(without).toHaveCount(1);await expect(rows.nth(0).getByRole('button',{name:/no lleva herrajes$/})).toHaveCount(1);
 expect(await axe(page,'botón de sacar herrajes')).toEqual([]);
 await page.setViewportSize({width:1100,height:700});await page.screenshot({path:info.outputPath('herrajes-sacar-SINTETICA.png')});
 await without.click();
 await expect(rows).toHaveCount(0);await expect(otro).toContainText('Sin herrajes');
 await expect(view.locator('.cutlist-notice')).toContainText('no lleva herrajes');
 const sent=calls.filter(call=>call.action==='hardware_role');expect(sent).toHaveLength(1);expect(sent[0].data).toMatchObject({role:'none'});
 expect(Object.values((await send('hardware_status') as {roles:Record<string,string>}).roles)).toEqual(['none']);
 const chosen=otro.getByRole('group',{name:'Elegidos por pieza'}),back=chosen.getByRole('button',{name:/^Quitar la elección de Puerta/});
 await expect(chosen).toContainText('sin herrajes');await expect(back).toBeFocused();
 expect(await axe(page,'pieza sin herrajes')).toEqual([]);
 await page.keyboard.press('Enter');
 await expect(rows).toHaveCount(2);await expect(chosen).toHaveCount(0);
 expect((await send('hardware_status') as {roles:object}).roles).toEqual({});
});

test('Herrajes: hasta leer lo elegido no se coloca, y el aviso de confirmar el frente se ve sin herrajes',async({page},info)=>{
 // 0.8.39: si `hardware_status` falla, colocar quedaría sin lo elegido; las sugerencias por la forma necesitan el frente confirmado.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 fake.hardware_status=()=>({__error:'falla sintética'});
 const {view}=await openHardware(page);
 await expect(view.getByRole('alert')).toContainText('No se pudo leer lo elegido para los herrajes: falla sintética');
 await expect(view.getByRole('button',{name:'Colocar en el modelo',exact:true})).toBeDisabled();
 await expect(view.getByRole('note').filter({hasText:'confirmá el frente en Muebles'})).toBeVisible();
 expect(await axe(page,'herrajes con error')).toEqual([]);
 delete fake.hardware_status;
 await view.getByRole('button',{name:'Reintentar'}).click();
 await expect(view.getByText('No se pudo leer lo elegido para los herrajes',{exact:false})).toHaveCount(0);
 await expect(view.getByRole('button',{name:'Colocar en el modelo',exact:true})).toBeEnabled();
});

test('Herrajes: agregar a mano, editar y quitar; se guarda con la guía, vuelve al abrir y suma al CSV y al paquete de obra',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const shelf=await addFicha('Soporte de estante','SOP');
 const {view,card}=await openHardware(page);
 const otro=card('Otro mueble'),bajo=card('Bajo Mesada');
 // Plegado: un solo enlace por mueble.
 await expect(otro.getByRole('form')).toHaveCount(0);
 const toggle=otro.getByRole('button',{name:'Agregar herraje a Otro mueble',exact:true});
 await expect(toggle).toHaveText('+ Agregar herraje');await toggle.click();
 const form=otro.getByRole('form',{name:'Agregar herraje a Otro mueble'});
 const ficha=form.getByLabel('Herraje',{exact:true});await expect(ficha).toBeFocused();
 await expect(ficha.locator('option')).toHaveText(['Soporte de estante · SOP','Otro (escribir nombre)']);
 await form.getByLabel('Cant.',{exact:true}).fill('8');await form.getByRole('button',{name:'Agregar',exact:true}).click();
 await expect(view.locator('.cutlist-notice')).toHaveText('Soporte de estante ×8 agregado a Otro mueble.');
 // Nombre libre: «Otro».
 await ficha.selectOption({label:'Otro (escribir nombre)'});
 await form.getByRole('button',{name:'Agregar',exact:true}).click();
 await expect(form.getByRole('alert')).toHaveText('Escribí el nombre del herraje (hasta 80 caracteres).');
 await form.getByLabel('Nombre',{exact:true}).fill('  Tornillo   4 × 16 ');await form.getByLabel('Cant.',{exact:true}).fill('0');
 await form.getByRole('button',{name:'Agregar',exact:true}).click();
 await expect(form.getByRole('alert')).toHaveText('La cantidad va de 1 a 9999.');
 await form.getByLabel('Cant.',{exact:true}).fill('24');await form.getByRole('button',{name:'Agregar',exact:true}).click();
 await expect(view.locator('.cutlist-notice')).toHaveText('Tornillo 4 × 16 ×24 agregado a Otro mueble.');
 // La misma ficha otra vez suma a su renglón.
 await ficha.selectOption({label:'Soporte de estante · SOP'});await form.getByLabel('Cant.',{exact:true}).fill('2');
 await form.getByRole('button',{name:'Agregar',exact:true}).click();
 const manual=otro.locator('tr.is-manual');
 await expect(manual.locator('.hardware-name')).toHaveText(['Soporte de estante','Tornillo 4 × 16']);
 await expect(manual.locator('.hardware-tag')).toHaveText(['A mano','A mano']);
 await expect(otro.getByLabel('Cantidad de Soporte de estante',{exact:true})).toHaveValue('10');
 await expect(otro.locator('tr.is-calculated')).toHaveCount(2);
 expect(await axe(page,'agregar herraje')).toEqual([]);
 await page.keyboard.press('Escape');await expect(form).toHaveCount(0);await expect(toggle).toBeFocused();
 // Editar la cantidad y quitar (en otro mueble).
 await otro.getByLabel('Cantidad de Tornillo 4 × 16',{exact:true}).fill('30');
 await expect(view.locator('.cutlist-notice')).toHaveText('Tornillo 4 × 16: 30 en Otro mueble.');
 await bajo.getByRole('button',{name:'Agregar herraje a Bajo Mesada',exact:true}).click();
 const formBajo=bajo.getByRole('form',{name:'Agregar herraje a Bajo Mesada'});
 await formBajo.getByLabel('Herraje',{exact:true}).selectOption({label:'Otro (escribir nombre)'});
 await formBajo.getByLabel('Nombre',{exact:true}).fill('Pata regulable');await formBajo.getByLabel('Cant.',{exact:true}).fill('4');
 await formBajo.getByRole('button',{name:'Agregar',exact:true}).click();
 await formBajo.getByRole('button',{name:'Cerrar',exact:true}).click();
 await expect(bajo.locator('tr.is-manual .hardware-name')).toHaveText(['Pata regulable']);
 await bajo.getByRole('button',{name:'Quitar Pata regulable de Bajo Mesada',exact:true}).click();
 await expect(view.locator('.cutlist-notice')).toHaveText('Pata regulable quitado de Bajo Mesada.');
 await expect(bajo).toContainText('Sin herrajes');
 await expect(view.locator('.cutlist-totals')).toHaveText('2 bisagras · 1 tirador · 40 agregados a mano');
 await expect(view.getByRole('note').filter({hasText:'Herrajes agregados sin guardar: usá Guardar guía (Ctrl+S).'})).toBeVisible();
 expect(await axe(page,'herrajes a mano')).toEqual([]);
 await page.screenshot({path:info.outputPath('herrajes-a-mano-SINTETICO.png'),fullPage:true});
 // Nada se guarda en el modelo hasta Guardar guía.
 expect(calls.some(call=>call.action==='save')).toBe(false);

 // Guardar guía: va con la guía (campo nuevo, opcional) y Ruby no guarda la lista vacía de Bajo Mesada.
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();
 await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 const ids=Object.fromEntries((replies.get('cutlist')!.result as {furniture:{id:string;name:string}[]}).furniture.map(f=>[f.name,f.id]));
 const save=calls.filter(call=>call.action==='save').at(-1)!.data as {furniture:{id:string;hardware?:{id:string;name:string;quantity:number;catalogId?:string}[]}[]};
 const sent=Object.fromEntries(save.furniture.map(f=>[f.id,f.hardware?.map(({name,quantity,catalogId})=>({name,quantity,...(catalogId?{catalogId}:{})}))]));
 expect(sent).toEqual({[ids['Bajo Mesada']]:[],[ids['Otro mueble']]:[{name:'Soporte de estante',quantity:10,catalogId:shelf},{name:'Tornillo 4 × 16',quantity:30}]});
 const stored=(await send('scan') as {guide:{furniture:{id:string;hardware?:{id:string;name:string;quantity:number}[]}[]}}).guide.furniture;
 expect(stored.find(f=>f.id===ids['Bajo Mesada'])).not.toHaveProperty('hardware');
 expect(stored.find(f=>f.id===ids['Otro mueble'])!.hardware!.map(h=>[h.name,h.quantity])).toEqual([['Soporte de estante',10],['Tornillo 4 × 16',30]]);
 await expect(view.getByText('Herrajes agregados sin guardar',{exact:false})).toHaveCount(0);

 // Volver a abrir: la guía guardada trae lo agregado a mano.
 replies.delete('cutlist');await page.reload();
 await expect.poll(()=>calls.filter(call=>call.action==='ui_ready').length).toBe(2);
 const again=await openHardware(page);
 await expect(again.card('Otro mueble').locator('tr.is-manual .hardware-name')).toHaveText(['Soporte de estante','Tornillo 4 × 16']);
 await expect(again.card('Otro mueble').getByLabel('Cantidad de Tornillo 4 × 16',{exact:true})).toHaveValue('30');
 await expect(again.card('Bajo Mesada').locator('tr.is-manual')).toHaveCount(0);

 // Piezas: el renglón de herrajes cuenta lo agregado a mano, y el CSV y el paquete de obra lo llevan.
 await rail(page,'Piezas').click();
 const pieces=page.locator('section.cutlist:not(.hardware)');
 await expect(pieces.locator('.cutlist-hardware-link')).toHaveText('Herrajes: 2 bisagras · 1 tirador · 40 agregados a mano. Suman al CSV.Ver herrajes');
 await pieces.getByRole('button',{name:'Exportar CSV',exact:true}).click();
 await expect.poll(()=>replies.has('cutlist_csv')?replies.get('cutlist_csv')!.error:'pendiente').toBeNull();
 expect((await csvRows()).filter(row=>row[0]==='Herraje').map(row=>[row[1],row[3],row[4],row[5],row[7]])).toEqual([
  ['Bisagra cazoleta 35 mm','A','Bisagra cazoleta 35 mm – Puerta','Otro mueble','2'],['Tirador','A','Tirador – Puerta','Otro mueble','1'],
  ['Soporte de estante','A','Soporte de estante – agregado a mano','Otro mueble','10'],['Tornillo 4 × 16','A','Tornillo 4 × 16 – agregado a mano','Otro mueble','30']]);
 await pieces.getByRole('button',{name:'Más',exact:true}).click();
 await page.getByRole('menu',{name:'Más acciones del listado'}).getByRole('menuitem',{name:'Paquete de obra',exact:true}).click();
 await expect.poll(()=>replies.has('obra_json')?replies.get('obra_json')!.error:'pendiente').toBeNull();
 const obra=parseObra(JSON.parse(await readFile((replies.get('obra_json')!.result as {path:string}).path,'utf8')));
 const herrajes=obra.muebles.find(m=>m.nombre==='Otro mueble')!.herrajes||[];
 expect(herrajes.filter(h=>h.origen==='manual')).toEqual([
  {nombre:'Soporte de estante',sku:'SOP',cantidad:10,unidad:'u',largo:null,piezas:[],origen:'manual'},
  {nombre:'Tornillo 4 × 16',sku:null,cantidad:30,unidad:'u',largo:null,piezas:[],origen:'manual'}]);
 expect(herrajes.filter(h=>!h.origen).map(h=>h.nombre)).toEqual(['Bisagra cazoleta 35 mm','Tirador']);
 expect(obra.muebles.find(m=>m.nombre==='Bajo Mesada')!.herrajes||[]).toEqual([]);
});

test('Herrajes: el lado de las bisagras elegido sigue al ir a Piezas y volver',async({page},info)=>{
 // FUN-06: el lado era estado del panel y se perdía al cambiar de módulo; ahora dura la sesión del diálogo.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {card}=await openHardware(page);
 const door=()=>card('Otro mueble').getByRole('radiogroup',{name:/^Bisagras de Puerta/});
 await expect(door().getByRole('radio',{name:/Izquierda/})).toBeChecked();
 await door().getByRole('radio',{name:/Derecha/}).check();
 await rail(page,'Piezas').click();
 await expect(rail(page,'Piezas')).toHaveAttribute('aria-current','page');
 await expect(page.locator('section.hardware')).toHaveCount(0);
 await rail(page,'Herrajes').click();
 await expect(rail(page,'Herrajes')).toHaveAttribute('aria-current','page');
 await expect(door().getByRole('radio',{name:/Derecha/})).toBeChecked();
 await expect(door().getByRole('radio',{name:/Izquierda/})).not.toBeChecked();
 // Y es lo que se coloca.
 let sent:{placements:{side:string}[]}[]=[];
 fake.hardware_place=data=>{sent=data.furniture as typeof sent;return {placed:2,status:[]};};
 await page.locator('section.hardware').getByRole('button',{name:'Colocar en el modelo',exact:true}).click();
 await expect.poll(()=>sent.length).toBe(1);
 expect(sent[0].placements.map(p=>p.side)).toEqual(['right','right','left']); // 0.9.3: el tirador, del otro lado
 // 0.8.63: si mientras tanto la herramienta Herrajes puso esa puerta del otro lado, vale lo último: lo dibujado.
 const id=(sent[0].placements[0] as unknown as {pieceId:string}).pieceId;
 fake.hardware_status=()=>({status:[{furnitureId:id.split('/')[0],furnitureName:'Otro mueble',hinges:2,runners:0,sides:{[id]:'left'}}],roles:{}});
 await rail(page,'Piezas').click();await expect(page.locator('section.hardware')).toHaveCount(0);await rail(page,'Herrajes').click();
 await expect(door().getByRole('radio',{name:/Izquierda/})).toBeChecked();
 await expect(page.getByText('Cambiaste el lado de alguna puerta')).toHaveCount(0);
});

test('Herrajes: al quitar uno agregado a mano el foco va a la fila siguiente y el aviso ofrece Deshacer',async({page},info)=>{
 // UX-17: antes el foco quedaba en el body.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {view,card}=await openHardware(page);
 const otro=card('Otro mueble');
 await otro.getByRole('button',{name:'Agregar herraje a Otro mueble',exact:true}).click();
 const form=otro.getByRole('form',{name:'Agregar herraje a Otro mueble'});
 for(const name of ['Tornillo','Tarugo','Escuadra']){
  const withFichas=await form.locator('select').count()>0;
  if(withFichas)await form.getByLabel('Herraje',{exact:true}).selectOption({label:'Otro (escribir nombre)'});
  await form.getByLabel(withFichas?'Nombre':'Herraje',{exact:true}).fill(name);await form.getByRole('button',{name:'Agregar',exact:true}).click();
 }
 await form.getByRole('button',{name:'Cerrar',exact:true}).click();
 const names=otro.locator('tr.is-manual .hardware-name');
 await expect(names).toHaveText(['Tornillo','Tarugo','Escuadra']);
 // La del medio: el foco va a la siguiente.
 await otro.getByRole('button',{name:'Quitar Tarugo de Otro mueble',exact:true}).click();
 await expect(names).toHaveText(['Tornillo','Escuadra']);
 await expect(otro.getByRole('button',{name:'Quitar Escuadra de Otro mueble',exact:true})).toBeFocused();
 await expect(view.locator('.cutlist-notice')).toHaveText('Tarugo quitado de Otro mueble.');
 // Deshacer la devuelve en su lugar, con el foco en ella.
 await view.getByRole('button',{name:'Deshacer',exact:true}).click();
 await expect(names).toHaveText(['Tornillo','Tarugo','Escuadra']);
 await expect(view.locator('.cutlist-notice')).toHaveText('Tarugo vuelve a Otro mueble.');
 await expect(view.getByRole('button',{name:'Deshacer',exact:true})).toHaveCount(0);
 await expect(otro.getByRole('button',{name:'Quitar Tarugo de Otro mueble',exact:true})).toBeFocused();
 // La última: el foco va a la anterior; sin ninguna, a Agregar herraje.
 await otro.getByRole('button',{name:'Quitar Escuadra de Otro mueble',exact:true}).click();
 await expect(otro.getByRole('button',{name:'Quitar Tarugo de Otro mueble',exact:true})).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(otro.getByRole('button',{name:'Quitar Tornillo de Otro mueble',exact:true})).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(otro.locator('tr.is-manual')).toHaveCount(0);
 await expect(otro.getByRole('button',{name:'Agregar herraje a Otro mueble',exact:true})).toBeFocused();
 expect(await axe(page,'quitar herraje a mano')).toEqual([]);
});

// 0.8.42 (FUN-01, FUN-13): Herrajes lee los nombres de la ventana (una pieza renombrada «Puerta» sin guardar ya suma
// bisagras), y el aviso y el punto del riel de herrajes sin guardar siguen al volver al módulo, solo por herrajes.
test('Herrajes: nombres sin guardar de la ventana y aviso de herrajes sin guardar al volver al módulo',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');
 let {view,card}=await openHardware(page);
 await expect(view.locator('.cutlist-totals')).toHaveText('Sin herrajes');
 const badge=rail(page,'Herrajes').locator('.ux-rail-badge');
 // Renombrar una pieza en Muebles (sin guardar): la guía queda sin guardar, pero no hay herrajes sin guardar.
 await rail(page,'Muebles').click();
 await page.getByLabel('Nombre P01',{exact:true}).fill('Puerta');
 await expect(page.locator('.ux-project-chip')).toContainText('Sin guardar');
 await expect(badge).toHaveCount(0);
 replies.delete('cutlist');
 ({view,card}=await openHardware(page));
 await expect(view.locator('.cutlist-totals')).toHaveText('2 bisagras');
 // 0.9.4: esa pieza está acostada (19 mm de alto): ahí no entra un tirador, no se cuenta y se dice.
 await expect(view.getByText('el tirador de 128 mm no entra en 19 mm y no se pone',{exact:false})).toBeVisible();
 await expect(view.getByText('Herrajes agregados sin guardar',{exact:false})).toHaveCount(0);
 // Agregar a mano: aviso y punto del riel. Siguen al ir a Piezas y volver.
 const otro=card('Otro mueble');
 await otro.getByRole('button',{name:'Agregar herraje a Otro mueble',exact:true}).click();
 const form=otro.getByRole('form',{name:'Agregar herraje a Otro mueble'});
 // Sin fichas de herraje en la biblioteca, el campo es el nombre libre.
 await form.getByLabel('Herraje',{exact:true}).fill('Pata regulable');await form.getByLabel('Cant.',{exact:true}).fill('4');
 await form.getByRole('button',{name:'Agregar',exact:true}).click();
 const note=()=>page.locator('section.hardware').getByRole('note').filter({hasText:'Herrajes agregados sin guardar: usá Guardar guía (Ctrl+S).'});
 await expect(note()).toBeVisible();await expect(badge).toHaveCount(1);
 await expect(rail(page,'Herrajes')).toHaveAttribute('title',/Herrajes sin guardar/);
 await rail(page,'Piezas').click();await expect(page.locator('section.hardware')).toHaveCount(0);
 await openHardware(page);
 await expect(note()).toBeVisible();await expect(badge).toHaveCount(1);
 // Guardar guía apaga los dos.
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();
 await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 await expect(note()).toHaveCount(0);await expect(badge).toHaveCount(0);
});

// 0.8.50. Mueble con una fila larga de herrajes a mano para que la tarjeta no entre en la ventana.
async function addFree(card:Locator,name:string,quantity='1'){
 const form=card.getByRole('form');
 if(!await form.count())await card.getByRole('button',{name:/^Agregar herraje a /}).click();
 await form.getByLabel('Herraje',{exact:true}).fill(name);await form.locator('.hardware-add-qty input').fill(quantity);
 await form.getByRole('button',{name:'Agregar',exact:true}).click();
}
test('Herrajes 0.8.50: «Deshacer» queda a la vista dentro de la tarjeta y el aviso se va al guardar',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');await page.setViewportSize({width:1100,height:700});
 const {view,card}=await openHardware(page),otro=card('Otro mueble');
 for(let i=1;i<=18;i++)await addFree(otro,`Herraje ${i}`);
 await expect(otro.locator('tr.is-manual')).toHaveCount(18);
 await otro.getByRole('button',{name:'Quitar Herraje 2 de Otro mueble',exact:true}).click();
 const undo=otro.getByRole('button',{name:'Deshacer',exact:true});
 await expect(undo).toBeInViewport({ratio:1});await expect(view.locator('.cutlist-notice')).toHaveCount(1);
 expect(await axe(page,'Deshacer en la tarjeta')).toEqual([]);
 await page.screenshot({path:info.outputPath('herrajes-deshacer-SINTETICA.png')});
 await undo.click();await expect(otro.locator('tr.is-manual')).toHaveCount(18);
 await otro.getByRole('button',{name:'Quitar Herraje 18 de Otro mueble',exact:true}).click();
 await expect(undo).toBeInViewport({ratio:1});
 // Al cambiar una cantidad el aviso sale debajo: el campo no se corre mientras se escribe.
 const field=otro.getByLabel('Cantidad de Herraje 9',{exact:true});
 await field.scrollIntoViewIfNeeded();const top=()=>field.evaluate(e=>Math.round(e.getBoundingClientRect().top+window.scrollY));
 const at=await top();await field.fill('7');await expect(view.locator('.cutlist-notice')).toHaveText('Herraje 9: 7 en Otro mueble.');expect(await top()).toBe(at);
 // Guardada la guía, ya no hay nada pendiente: ni aviso ni Deshacer.
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();
 await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 await expect(view.locator('.hardware-notice')).toHaveCount(0);await expect(undo).toHaveCount(0);
 await expect(otro.locator('tr.is-manual')).toHaveCount(17);
});

test('Herrajes 0.8.50: el herraje a medio escribir sigue al ir a otro módulo y volver',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {card}=await openHardware(page),form=()=>card('Otro mueble').getByRole('form',{name:'Agregar herraje a Otro mueble'});
 await card('Otro mueble').getByRole('button',{name:'Agregar herraje a Otro mueble',exact:true}).click();
 await form().getByLabel('Herraje',{exact:true}).fill('Pata regula');await form().getByLabel('Cant.',{exact:true}).fill('6');
 await rail(page,'Piezas').click();await expect(page.locator('section.hardware')).toHaveCount(0);
 await openHardware(page);
 await expect(form().getByLabel('Herraje',{exact:true})).toHaveValue('Pata regula');await expect(form().getByLabel('Cant.',{exact:true})).toHaveValue('6');
 await expect(form().getByLabel('Herraje',{exact:true})).not.toBeFocused();
 await expect(card('Bajo Mesada').getByRole('form')).toHaveCount(0);
 // Cerrado a propósito, no vuelve.
 await form().getByRole('button',{name:'Cerrar',exact:true}).click();
 await rail(page,'Piezas').click();await expect(page.locator('section.hardware')).toHaveCount(0);await openHardware(page);
 await expect(form()).toHaveCount(0);
});

test('Herrajes 0.8.50: la misma corredera va en un solo renglón y por par',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');
 let {view,card}=await openHardware(page);
 await rail(page,'Muebles').click();await page.getByLabel('Nombre P01',{exact:true}).fill('Frente cajón');
 replies.delete('cutlist');({view,card}=await openHardware(page));
 const bajo=card('Bajo Mesada'),rows=bajo.locator('tbody tr:not(.hardware-notice-row)'),runner=rows.filter({hasText:'correderas'});
 await expect(runner).toHaveCount(1);await expect(runner.locator('td').nth(1)).toHaveText('1 par');
 const name=(await runner.locator('.hardware-name').innerText()).trim(),count=await rows.count();
 await addFree(bajo,name,'2');
 await expect(view.locator('.cutlist-notice')).toHaveText(`${name} ×2 pares agregado a Bajo Mesada.`);
 await expect(rows).toHaveCount(count);await expect(runner.locator('td').nth(1)).toHaveText('3 pares');
 await expect(view.locator('.cutlist-totals')).toHaveText('3 pares de correderas · 1 tirador');
 // Lo puesto a mano se cambia y se quita en el mismo renglón.
 await runner.getByLabel(`Cantidad de ${name}`,{exact:true}).fill('3');await expect(runner.locator('td').nth(1)).toHaveText('4 pares');
 // Otra corredera va aparte, también por par.
 await addFree(bajo,'Corredera oculta 270','1');
 await expect(rows).toHaveCount(count+1);await expect(rows.last().locator('td').nth(1)).toHaveText('par');
 expect(await axe(page,'correderas por par')).toEqual([]);
 await runner.getByRole('button',{name:`Quitar ${name} de Bajo Mesada`,exact:true}).click();
 await expect(runner.first().locator('td').nth(1)).toHaveText('1 par');
});

test('Herrajes 0.8.50: a 440 px nada queda cortado de costado',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {card}=await openHardware(page),otro=card('Otro mueble');
 await addFree(otro,'Pata regulable','4');
 await page.setViewportSize({width:440,height:760});
 const cut=()=>page.evaluate(()=>[...document.querySelectorAll('.ux-topbar *,section.hardware *')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>innerWidth+1).map(e=>e.className||e.tagName));
 await expect.poll(cut).toEqual([]);
 // El origen se ve entero debajo del nombre, sin pisarlo.
 const row=otro.locator('tr.is-calculated').first(),source=await row.locator('.hardware-sources').boundingBox(),title=await row.locator('.hardware-name').boundingBox(),box=await row.boundingBox();
 expect(source!.y).toBeGreaterThanOrEqual(title!.y+title!.height);expect(source!.y+source!.height).toBeLessThanOrEqual(box!.y+box!.height+1);
 expect(await axe(page,'herrajes a 440')).toEqual([]);
 await otro.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('herrajes-440-SINTETICA.png')});
});

test('Herrajes 0.8.51: una franja, «Sin ficha» una vez con el camino, y un renglón para el mueble sin herrajes',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {view,card}=await openHardware(page),otro=card('Otro mueble'),bajo=card('Bajo Mesada'),marks=otro.locator('.hardware-no-ficha');
 // El título queda para lectores de pantalla; el filtro, el resumen y las acciones van en la misma línea.
 const head=view.locator('header.page-header');await expect(head).toHaveClass(/is-quiet/);
 const middle=async(item:Locator)=>{const box=(await item.boundingBox())!;return box.y+box.height/2;};
 const strip=[head.getByLabel('Mueble',{exact:true}),head.locator('.cutlist-totals'),head.getByRole('button',{name:'Colocar en el modelo',exact:true})];
 for(const item of strip)expect(Math.abs(await middle(item)-await middle(strip[0]))).toBeLessThan(8);
 // La explicación se ve una sola vez y nombra cuáles son; cada renglón conserva su marca con nombre.
 const note=view.getByRole('note').filter({hasText:'Sin ficha en la biblioteca'});
 await expect(note).toContainText('Sin ficha en la biblioteca: Bisagra cazoleta 35 mm y Tirador.');
 await expect(marks).toHaveText(['Sin ficha en la biblioteca','Sin ficha en la biblioteca']);
 for(const box of await marks.evaluateAll(list=>list.map(item=>item.getBoundingClientRect().width)))expect(box).toBeLessThanOrEqual(24);
 // Sin herrajes: un renglón, con «+ Agregar herraje» al lado.
 await expect(bajo).toContainText('Sin herrajes');expect((await bajo.boundingBox())!.height).toBeLessThan(52);
 expect(await axe(page,'herrajes 0.8.51')).toEqual([]);await page.screenshot({path:info.outputPath('herrajes-0851-SINTETICO.png'),fullPage:true});
 // Al agregar, el formulario sigue abierto para sumar otro.
 await addFree(bajo,'Pata regulable','4');await expect(bajo.getByRole('form')).toBeVisible();await expect(view.locator('.cutlist-totals')).toContainText('4 agregados a mano');
 // Un solo botón principal en la sección, también con el formulario abierto.
 await expect(view.locator('.cutlist-generate')).toHaveText('Poner tocando');
 await note.getByRole('button',{name:'Cargar en Materiales',exact:true}).click();
 await expect(rail(page,'Materiales')).toHaveAttribute('aria-current','page');await expect(page.getByRole('alert')).toHaveCount(0);
 // Con la ficha cargada, deja de nombrarse y su renglón queda sin marca.
 await addFicha('Tirador barra','TIR');await rail(page,'Herrajes').click();
 await expect(note).toContainText('Sin ficha en la biblioteca: Bisagra cazoleta 35 mm.');await expect(marks).toHaveCount(1);
});

test('Herrajes 0.8.63: mismas columnas en todas las tarjetas, cantidad bajo su título y cada puerta en un renglón',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {view,card}=await openHardware(page),otro=card('Otro mueble'),bajo=card('Bajo Mesada');await page.setViewportSize({width:1280,height:800});
 await addFree(bajo,'Pata regulable de nombre bastante más largo','4');
 const edges=(target:Locator)=>target.locator('th').evaluateAll(list=>list.map(item=>Math.round(item.getBoundingClientRect().left)));
 expect(await edges(otro)).toEqual(await edges(bajo));
 for(const cell of await otro.locator('th.qty,td.qty').all())await expect(cell).toHaveCSS('text-align','right');
 const y=async(target:Locator)=>{const box=(await target.boundingBox())!;return box.y+box.height/2;},door=otro.locator('.hinge-door');
 expect(Math.abs(await y(door.getByRole('radio',{name:/Derecha/}))-await y(door.getByRole('button',{name:/^Cambiar las alturas/})))).toBeLessThan(4);
 // «Sin ficha» acompaña en gris, con la misma marca de los renglones; el único bloque amarillo es lo sin guardar.
 await expect(view.locator('.cutlist-warning')).toHaveCount(0);await expect(view.locator('.hardware-unsaved')).toHaveCount(1);
 expect(await axe(page,'herrajes 0.8.63')).toEqual([]);
});
