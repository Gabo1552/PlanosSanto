import {test,expect,type Locator,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

// 0.8.55 «Compra y armado»: lista de compra, puerta sin tirador y herrajes dibujados de un mueble borrado. Corre sobre la
// UI empaquetada y el controlador Ruby real con dobles de la API (names_bridge_driver.rb). No es SketchUp nativo.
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
async function addFicha(name:string,sku:string,supplier=''){
 const library=await send('catalog_load') as {catalog:{revision:number}};
 const added=await send('catalog_add',{revision:library.catalog.revision,item:{name,kind:'hardware'}}) as {catalog:{revision:number;items:Record<string,unknown>[]}};
 const item=added.catalog.items.find(i=>i.name===name)!;Object.assign(item,{sku,supplier});
 await send('catalog_save',{revision:added.catalog.revision,items:added.catalog.items});
 return item.id as string;
}

async function addFree(card:Locator,name:string,quantity='1'){
 const form=card.getByRole('form');
 if(!await form.count())await card.getByRole('button',{name:/^Agregar herraje a /}).click();
 // Con fichas cargadas, el nombre libre va por «Otro».
 await form.getByLabel('Herraje',{exact:true}).selectOption({label:'Otro (escribir nombre)'});await form.getByLabel('Nombre',{exact:true}).fill(name);await form.locator('.hardware-add-qty input').fill(quantity);
 await form.getByRole('button',{name:'Agregar',exact:true}).click();
}
const cut=(page:Page)=>page.evaluate(()=>[...document.querySelectorAll('.ux-topbar *,section.hardware *')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>innerWidth+1).map(e=>e.className||e.tagName));

test('Herrajes 0.8.55: la lista de compra suma toda la obra, abre el detalle por mueble y sale en CSV',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const hinge=await addFicha('Bisagra codo 0','BIS-0','Herrajes Sur');
 const {view,card}=await openHardware(page),views=view.getByRole('group',{name:'Ver herrajes'});
 for(const [name,count] of [['Otro mueble','24'],['Bajo Mesada','10']])await addFree(card(name),'Tornillo 4 × 16',count);
 const form=card('Bajo Mesada').getByRole('form');await form.getByLabel('Herraje',{exact:true}).selectOption(hinge);await form.getByLabel('Cant.',{exact:true}).fill('3');await form.getByRole('button',{name:'Agregar',exact:true}).click();
 // La lista lleva un solo aviso además de lo sin guardar; lo que falta va en cada renglón.
 // Con un mueble filtrado, la lista sigue siendo de toda la obra.
 await view.getByLabel('Mueble',{exact:true}).selectOption({label:'Otro mueble'});
 await expect(views.getByRole('button',{name:'Por mueble'})).toHaveAttribute('aria-pressed','true');
 await views.getByRole('button',{name:'Lista de compra'}).click();
 const table=view.getByRole('table',{name:'Lista de compra de toda la obra'}),rows=table.locator('tr[data-item]');
 await expect.poll(()=>rows.evaluateAll(list=>list.map(row=>[...row.querySelectorAll('td')].map(cell=>(cell as HTMLElement).innerText.replace(/\s+/g,' ').trim())))).toEqual([
  ['Bisagra codo 0','5','BIS-0','Herrajes Sur','2 muebles'],['Tirador Sin ficha','1','','','1 mueble'],['Tornillo 4 × 16 Sin ficha','34','','','2 muebles'],
  // 0.8.70: los de las bisagras calculadas, 4 por cada una; las agregadas a mano no suman.
  ['Tornillo autoperforante cabeza 8 × 15 mm Sin ficha','8','','','1 mueble']]);
 await expect(view.locator('.cutlist-totals')).toHaveText('5 bisagras · 1 tirador · 34 agregados a mano · 3 por definir');
 await expect(view.getByLabel('Mueble',{exact:true})).toHaveCount(0);await expect(view.locator('.hardware-card')).toHaveCount(0);
 await expect(view.getByRole('note')).toHaveText(['Herrajes agregados sin guardar: usá Guardar guía (Ctrl+S).','Antes de comprar, mirá los avisos de Bajo Mesada y Otro mueble en «Por mueble».']);
 const generate=view.locator('.cutlist-generate');await expect(generate).toHaveCount(1);await expect(generate).toHaveText('Exportar lista');
 // El detalle por mueble, a un clic; desde ahí, a su tarjeta.
 const detail=rows.nth(0).getByRole('button',{name:'2 muebles con Bisagra codo 0'});await expect(detail).toHaveAttribute('aria-expanded','false');await detail.click();
 const list=table.getByRole('list',{name:'Muebles con Bisagra codo 0'});await expect(list.getByRole('listitem')).toHaveText(['Bajo Mesada 3','Otro mueble 2']);
 expect(await axe(page,'lista de compra')).toEqual([]);
 for(const [width,height] of [[1536,864],[1100,700],[440,760]]){await page.setViewportSize({width,height});await expect.poll(()=>cut(page)).toEqual([]);await page.screenshot({path:info.outputPath(`lista-compra-${width}-SINTETICA.png`)});}
 expect(await axe(page,'lista de compra a 440')).toEqual([]);
 await generate.click();
 await expect(view.locator('.cutlist-notice')).toContainText(/^Lista de compra guardada: Compra-.*\.csv\. 3 artículos quedan por definir\.$/);
 const reply=replies.get('cutlist_csv')!;expect(reply.error).toBeNull();expect(calls.find(call=>call.action==='cutlist_csv')!.data).toMatchObject({kind:'compra'});
 expect((await readFile((reply.result as {path:string}).path)).subarray(3).toString('utf8').split('\r\n')).toEqual(['Herraje;Cant.;Unidad;Largo (mm);SKU;Proveedor;Muebles;A definir',
  'Bisagra codo 0;5;u;;BIS-0;Herrajes Sur;Bajo Mesada (3) / Otro mueble (2);','Tirador;1;u;;;;Otro mueble (1);Sin ficha','Tornillo 4 × 16;34;u;;;;Bajo Mesada (10) / Otro mueble (24);Sin ficha','Tornillo autoperforante cabeza 8 × 15 mm;8;u;15;;;Otro mueble (8);Sin ficha','']);
 // Exportar no guarda la guía. Al ir a otro módulo y volver, sigue la lista.
 expect(calls.some(call=>call.action==='save')).toBe(false);
 await rail(page,'Piezas').click();await rail(page,'Herrajes').click();await expect(table).toBeVisible();
 await rows.nth(0).getByRole('button',{name:/muebles con/}).click();await list.getByRole('button',{name:'Bajo Mesada'}).click();
 await expect(card('Bajo Mesada').getByRole('heading',{level:3})).toBeFocused();await expect(card('Otro mueble')).toBeVisible();
});

test('Herrajes 0.8.55: una puerta queda sin tirador y con sus bisagras, se guarda con la guía y se vuelve a poner',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 let {view,card}=await openHardware(page);const names=()=>card('Otro mueble').locator('tr.is-calculated .hardware-name');
 await expect(names()).toHaveText(['Bisagra cazoleta 35 mm','Tirador']);
 const off=card('Otro mueble').getByRole('button',{name:/^Puerta.*: sin tirador$/});await expect(off).toHaveCount(1);
 expect(await axe(page,'sacar tirador')).toEqual([]);
 await off.click();
 await expect(names()).toHaveText(['Bisagra cazoleta 35 mm']);await expect(view.locator('.cutlist-totals')).toHaveText('2 bisagras');
 await expect(view.locator('.cutlist-notice')).toContainText('sin tirador. Se vuelve a poner en «Elegidos por pieza».');
 let back=card('Otro mueble').getByRole('group',{name:'Elegidos por pieza'}).getByRole('button',{name:/^Volver a poner el tirador de Puerta/});
 await expect(back).toBeFocused();expect(await axe(page,'puerta sin tirador')).toEqual([]);
 await page.setViewportSize({width:1100,height:700});await page.screenshot({path:info.outputPath('sin-tirador-SINTETICA.png')});
 expect(calls.some(call=>['save','hardware_role'].includes(call.action))).toBe(false);
 await expect(view.getByRole('note').filter({hasText:'Herrajes sin guardar: usá Guardar guía (Ctrl+S).'})).toBeVisible();
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 type Stored={guide:{furniture:{id:string;withoutHandle?:string[]}[]}};
 const stored=async()=>(await send('scan') as Stored).guide.furniture.map(f=>f.withoutHandle?.length);
 expect((await stored()).filter(Boolean)).toEqual([1]);
 // Al volver a abrir sigue sin tirador; se vuelve a poner y la guía queda sin el campo.
 replies.delete('cutlist');await page.reload();await expect.poll(()=>calls.filter(call=>call.action==='ui_ready').length).toBe(2);
 ({view,card}=await openHardware(page));await expect(names()).toHaveText(['Bisagra cazoleta 35 mm']);
 back=card('Otro mueble').getByRole('button',{name:/^Volver a poner el tirador de Puerta/});await back.click();
 await expect(names()).toHaveText(['Bisagra cazoleta 35 mm','Tirador']);await expect(back).toHaveCount(0);
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 expect((await stored()).filter(Boolean)).toEqual([]);
});

test('Herrajes 0.8.55: los dibujados de un mueble borrado se listan y se quitan con confirmación',async({page},info)=>{
 // Ruby los marca (hardware_model_test.rb); acá el estado y el quitar los responde la prueba.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const other={furnitureId:'1',furnitureName:'Bajo Mesada',hinges:2,runners:0,sides:{}},gone={furnitureId:'77',furnitureName:'Alacena vieja',hinges:4,runners:2,sides:{},orphan:true};
 fake.hardware_status=()=>({status:[other,gone],roles:{}});fake.hardware_remove=()=>({removed:6,status:[other]});
 const {view}=await openHardware(page),box=view.getByRole('group',{name:'Herrajes sin mueble'});
 await expect(box).toContainText('Quedaron herrajes dibujados de muebles borrados o metidos en otro grupo: Alacena vieja (4 bisagras y 2 correderas).');
 const open=box.getByRole('button',{name:'Quitar del modelo…'});await open.click();
 const confirm=box.getByRole('alertdialog',{name:'¿Quitar 6 herrajes dibujados?'});await expect(confirm.getByRole('button',{name:'Cancelar'})).toBeFocused();
 expect(await axe(page,'quitar huérfanos')).toEqual([]);
 for(const [width,height] of [[1100,700],[440,760]]){await page.setViewportSize({width,height});await expect.poll(()=>cut(page)).toEqual([]);await page.screenshot({path:info.outputPath(`sin-mueble-${width}-SINTETICA.png`)});}
 await page.keyboard.press('Escape');await expect(confirm).toHaveCount(0);await expect(open).toBeFocused();expect(calls.some(call=>call.action==='hardware_remove')).toBe(false);
 await open.click();await confirm.getByRole('button',{name:'Quitar',exact:true}).click();
 await expect(view.locator('.cutlist-notice')).toHaveText('6 herrajes quitados del modelo. Ctrl+Z en SketchUp lo deshace.');await expect(box).toHaveCount(0);
 expect(calls.filter(call=>call.action==='hardware_remove').map(call=>call.data)).toEqual([{furnitureIds:['77']}]);
});
