import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

// 0.9.3: «Cargar herrajes sugeridos» en Materiales y los tramos de LED en Herrajes, con su compra. Corre sobre la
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
const cut=(page:Page)=>page.evaluate(()=>[...document.querySelectorAll('main *')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>innerWidth+1).map(e=>e.className||e.tagName));

test('Materiales 0.9.3: cargar herrajes sugeridos suma las elegidas una sola vez y marca lo que falta confirmar',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 await rail(page,'Materiales').click();await expect(page.getByRole('heading',{name:'Materiales del taller',exact:true})).toBeVisible();
 await page.getByRole('navigation',{name:'Filtrar biblioteca'}).getByRole('button',{name:/^Herrajes/}).click();
 const open=page.getByRole('button',{name:'Cargar herrajes sugeridos',exact:true});await open.click();
 const dialog=page.getByRole('dialog',{name:'Herrajes sugeridos'}),load=dialog.getByRole('button',{name:/^Cargar/});
 await expect(dialog.locator('legend')).toHaveText(['Tiradores','Golas y perfiles','Bisagras','Correderas','Rieles de corredizas','Pistones','Soportes','LED']);
 await expect(load).toBeDisabled();expect(await axe(page,'sugeridos')).toEqual([]);await page.screenshot({path:info.outputPath('sugeridos.png')});
 await dialog.getByRole('checkbox',{name:/^Tirador Grupo Euro Class negro 70 mm, cc 50 mm/}).check();
 await dialog.getByRole('checkbox',{name:'Pistones',exact:true}).check();
 await dialog.getByRole('checkbox',{name:/^Perfil gola intermedia Grupo Euro GMN negro/}).check();
 await dialog.getByRole('button',{name:'Cargar 7',exact:true}).click();
 await expect(dialog).toHaveCount(0);await expect(page.getByText('7 herrajes cargados en la biblioteca, sin precio.')).toBeVisible();await expect(open).toBeFocused();
 await expect(page.getByRole('article',{name:/^Material /})).toHaveCount(7);
 const gola=page.getByRole('article',{name:/^Material Perfil gola intermedia/});await expect(gola).toContainText('A confirmar');await expect(page.getByRole('article',{name:/^Material Pistón/}).first()).not.toContainText('A confirmar');
 const saved=await send('catalog_load') as {catalog:{revision:number;items:{name:string;sku:string;price:unknown;lengthMm:number|null;notes:string}[]}};
 expect(saved.catalog.items.find(item=>item.sku==='GMN')).toMatchObject({price:null,lengthMm:3000,notes:expect.stringMatching(/^A confirmar: el ancho[^]*Fuente: /)});
 // Otra vez: lo cargado ya no se puede elegir.
 await open.click();await expect(dialog.getByRole('checkbox',{name:'Pistones',exact:true})).toBeDisabled();await expect(dialog.getByText('Ya está',{exact:true})).toHaveCount(7);
 await page.setViewportSize({width:760,height:700});expect(await cut(page)).toEqual([]);
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(open).toBeFocused();
 expect(calls.filter(call=>call.action==='catalog_add_hardware')).toHaveLength(1);
});

test('Materiales 0.9.4: el largo de un herraje se ve en su ficha, sigue al nombre y no se guarda si no coinciden',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const {catalog}=await send('catalog_load') as {catalog:{revision:number}};
 // Como quedaba en la 0.9.3 una ficha cargada de 3 m y corregida por su nombre.
 await send('catalog_add_hardware',{revision:catalog.revision,items:[{name:'Riel superior placard 6 m',sku:'',lengthMm:3000,notes:''}]});
 await rail(page,'Materiales').click();await page.getByRole('navigation',{name:'Filtrar biblioteca'}).getByRole('button',{name:/^Herrajes/}).click();
 await page.getByRole('article',{name:/^Material Riel superior placard/}).getByRole('button',{name:/Editar/}).click();
 const dialog=page.getByRole('dialog'),field=dialog.getByLabel('Largo (mm)'),name=dialog.getByLabel('Nombre',{exact:true}),stored=async()=>(await send('catalog_load') as {catalog:{items:{name:string;lengthMm:number|null}[]}}).catalog.items.filter(item=>item.name.startsWith('Riel')).map(item=>[item.name,item.lengthMm]);
 await expect(field).toHaveValue('6000');await field.fill('3000');await expect(dialog.getByText('El nombre dice 6000 mm: cambiá el nombre o este largo.')).toBeVisible();expect(await axe(page,'largo')).toEqual([]);
 await dialog.getByRole('button',{name:'Aplicar',exact:true}).click();await expect(dialog).toBeVisible();expect(await stored()).toEqual([['Riel superior placard 6 m',3000]]);
 await name.fill('Riel superior placard 4 m');await expect(field).toHaveValue('4000');
 await dialog.getByRole('button',{name:'Aplicar',exact:true}).click();await expect(dialog).toHaveCount(0);expect(await stored()).toEqual([['Riel superior placard 4 m',4000]]);
});

test('Herrajes 0.9.3: los tramos de LED se ven por mueble, se quitan y arman la compra con la fuente',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 let leds:{pieceId:string;side:string;lengthMm:number}[]=[];
 fake={hardware_status:()=>({status:[],roles:{},setups:{}}),hardware_led_remove:()=>{leds=[];return {removed:2,status:[]};}};
 const {view,card}=await openHardware(page),own=card('Bajo Mesada'),row=own.locator('tr[data-hardware="led:864"]');
 // La herramienta puso LED en las dos caras de una pieza: Ruby avisa el estado nuevo.
 const list=replies.get('cutlist')!.result as {furniture:{id:string;name:string}[];pieces:{furnitureId:string;ids:string[]}[]},owner=list.furniture.find(f=>f.name==='Bajo Mesada')!,piece=list.pieces.find(p=>p.furnitureId===owner.id)!;
 leds=['bottom','top'].map(side=>({pieceId:piece.ids[0],side,lengthMm:864}));
 await page.evaluate(status=>window.dispatchEvent(new CustomEvent('planos-santo-hardware-changed',{detail:{status,roles:{},setups:{}}})),[{furnitureId:owner.id,furnitureName:owner.name,hinges:0,runners:0,sides:{},leds}]);
 await expect(own.getByText('En el modelo: 2 tramos de LED')).toBeVisible();await expect(row).toContainText('Perfil LED 17 × 8 mm, tramo de 864 mm');await expect(row.locator('.qty')).toHaveText('2');
 await view.getByRole('button',{name:'Lista de compra',exact:true}).click();
 const item=(name:string)=>view.locator('tr[data-item]').filter({hasText:name});
 await expect(item('Perfil LED 17 × 8 mm').locator('.qty')).toHaveText('1 barra');await expect(item('Tira LED 12 V, 10 W/m').locator('.qty')).toHaveText('1 rollo');await expect(item('Tira LED')).toContainText('1,7 m en total');
 await expect(item('Tapa para perfil LED').locator('.qty')).toHaveText('4');await expect(item('Fuente LED 12 V, 24 W')).toContainText('17,3 W + 20 % = 20,7 W');
 await item('Tira LED').getByRole('button').click();await expect(view.getByRole('list',{name:/^Cortes de Tira LED/})).toContainText('Rollo 1');
 // Los supuestos se cambian en el mismo lugar que las otras cantidades.
 const watts=view.getByLabel(/Consumo de la tira LED/);if(!await watts.isVisible())await view.getByText('Cantidades del taller').first().click();
 await watts.fill('20');await watts.press('Tab');await expect(item('Fuente LED 12 V, 60 W').locator('.qty')).toHaveText('1');
 expect(await axe(page,'led')).toEqual([]);await page.screenshot({path:info.outputPath('led.png'),fullPage:true});
 await view.getByRole('button',{name:'Por mueble',exact:true}).click();
 await row.getByRole('button',{name:/quitar el LED$/}).click();await expect(row).toHaveCount(0);await expect(own.getByText(/sin LED\. Ctrl\+Z/)).toBeVisible();
 expect(calls.find(call=>call.action==='hardware_led_remove')!.data).toEqual({pieceIds:[piece.ids[0]]});
});
