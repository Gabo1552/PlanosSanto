import {test,expect,type Locator,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {parseObra} from '../../lib/obra';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

// Vista «Piezas» 0.8.18: listado de partes (resumen por material, secciones por placa y por canto) escrito de
// cero sobre la UI empaquetada y el controlador Ruby real con dobles de la API (names_bridge_driver.rb, modo
// materials-cutlist). No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
type Totals=Record<string,number|null>;type Cutlist={modelName:string;sections:{name:string;totals:Totals}[];edgeSections:{name:string;missing:string[];totals:Totals}[]};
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
async function openPieces(page:Page){
 await rail(page,'Piezas').click();await expect(rail(page,'Piezas')).toHaveAttribute('aria-current','page');
 await expect.poll(()=>replies.has('cutlist')?replies.get('cutlist')!.error:'pendiente').toBeNull();
 const view=page.locator('section.cutlist');await expect(view.getByRole('heading',{level:2,name:'Listado de piezas'})).toBeVisible();
 return {view,summary:view.getByRole('table',{name:'Resumen por material'}),groups:view.locator('section.cutlist-group'),result:replies.get('cutlist')!.result as Cutlist};
}
const cells=(row:Locator)=>row.locator('td');
// 0.8.41: Imprimir y Paquete de obra van en «Más»; ocultar una sección y volver al resumen, en su menú «⋮».
async function fromMore(view:Locator,item:string){
 await view.getByRole('button',{name:'Más',exact:true}).click();
 await view.page().getByRole('menu',{name:'Más acciones del listado'}).getByRole('menuitem',{name:item,exact:true}).click();
}
async function sectionMenu(group:Locator,item:string){
 await group.getByRole('button',{name:/^Más acciones de /}).click();
 await group.getByRole('menu').getByRole('menuitem',{name:item,exact:true}).click();
}

test('Piezas: resumen, secciones de placa y canto, plegar, ocultar, filtrar, resaltar y axe',async({page},info)=>{
 await boot(page,info.outputDir);const found:string[]=[];
 // Como el listado de OpenCutList: abrir Piezas alcanza. Sin guías, se generan solas para los muebles marcados.
 const {view,summary,groups,result}=await openPieces(page);
 expect(calls.filter(call=>call.action==='generate')).toHaveLength(1);
 // Encabezado: Generar (naranja), Exportar, «Más» (Imprimir y Paquete de obra), Opciones y ayuda; debajo, la pestaña del modelo con la unidad.
 for(const name of ['Actualizar desde el modelo','Exportar CSV','Más','Opciones','Ayuda: Listado de piezas'])await expect(view.getByRole('button',{name,exact:true})).toBeVisible();
 for(const name of ['Imprimir','Paquete de obra'])await expect(view.getByRole('button',{name,exact:true})).toHaveCount(0);
 await view.getByRole('button',{name:'Más',exact:true}).click();
 const listMenu=page.getByRole('menu',{name:'Más acciones del listado'});await expect(listMenu.getByRole('menuitem')).toHaveText(['Imprimir','Paquete de obra']);
 found.push(...await axe(page,'Menú Más del listado'));
 await page.keyboard.press('Escape');await expect(listMenu).toHaveCount(0);await expect(view.getByRole('button',{name:'Más',exact:true})).toBeFocused();
 // Sin herrajes en este modelo: no hay renglón de herrajes.
 await expect(view.locator('.cutlist-hardware-link')).toHaveCount(0);
 // 0.8.45 (DIS-01): el primario es azul marino en todos los módulos.
 await expect(view.getByRole('button',{name:'Actualizar desde el modelo',exact:true})).toHaveCSS('background-color','rgb(0, 0, 40)');
 await expect(view.locator('.cutlist-doc-tab')).toContainText('Milímetro');
 if(result.modelName)await expect(view.locator('.cutlist-doc-tab strong')).toHaveText(result.modelName);

 // Resumen: placa del modelo (sin ficha), dos cantos pintados y la mezcla de materiales («?», Σ rayadas).
 await expect(summary.locator('thead th')).toHaveText(['Tipo','Espesor / Material','Cantidad','Σ','Longitud','Área','Volumen']);
 const rows=summary.locator('tbody tr');await expect(rows).toHaveCount(4);
 await expect(rows.locator('td.type .sr-only')).toHaveText(['Placa','Canto','Canto','Sin tipo definido']);
 await expect(cells(rows.nth(0))).toHaveText(['Placa','Ir a la sección Jade synthetic / 19,05 mmSin ficha en la biblioteca','2','1,22 m','0,50 m²','0,009 m³']);
 await expect(cells(rows.nth(1))).toHaveText(['Canto','Ir a la sección Canto de prueba / 19,05 mmSin ficha en la biblioteca','3','1,83 m','0,03 m²','—Sin espesor en la ficha']);
 await expect(rows.nth(1).locator('.is-approx')).toHaveAttribute('title','Ancho aproximado: espesor de la pieza');
 await expect(cells(rows.nth(2))).toHaveText(['Canto','Ir a la sección Canto secundario de prueba / 19,05 mmSin ficha en la biblioteca','3','1,22 m','0,02 m²','—Sin espesor en la ficha']);
 await expect(rows.nth(3).locator('td.material')).toContainText('Jade synthetic / Placa sin aplicar / 19,05 mm');
 await expect(rows.nth(3).locator('td.is-hatched')).toHaveCount(3);
 await expect(rows.nth(3).locator('.cutlist-material-name')).toHaveCSS('font-style','italic');
 // 0.8.45 (DIS-05): «Sin ficha» es un aviso (ámbar suave), no un bloqueo en rojo.
 await expect(rows.nth(0).locator('.cutlist-warn')).toHaveCSS('background-color','rgb(255, 244, 220)');
 // Los Σ de la UI salen de las mismas cuentas que Ruby.
 expect(result.sections.map(s=>[s.name,s.totals])).toEqual([['Jade synthetic',{pieces:2,lengthM:1.219,areaM2:0.495,volumeM3:0.0094}],['Jade synthetic / Placa sin aplicar',{pieces:1,lengthM:0.61,areaM2:0.248,volumeM3:0.0047}]]);
 expect(result.edgeSections.map(s=>[s.name,s.missing,s.totals])).toEqual([['Canto de prueba',['ficha'],{strips:3,lengthM:1.829,areaM2:0.035,volumeM3:null}],['Canto secundario de prueba',['ficha'],{strips:3,lengthM:1.219,areaM2:0.023,volumeM3:null}]]);
 // 0.8.50: los m² son los de la tabla de abajo; lo que no es una placa definida («?») no suma.
 await expect(view.locator('.cutlist-totals')).toHaveText('3 piezas · 2 materiales · 0,50 m² · 3,05 m de canto');

 // Una sección por material en el orden del resumen, con borde izquierdo de color por tipo.
 await expect(groups).toHaveCount(4);
 await expect(groups.locator('h3')).toHaveText(['Jade synthetic / 19,05 mm','Canto de prueba / 19,05 mm','Canto secundario de prueba / 19,05 mm','Jade synthetic / Placa sin aplicar / 19,05 mm']);
 // 0.8.45 (DIS-18): color por tipo dentro de la paleta de marca (placa = madera, canto = azul pizarra).
 await expect(groups.nth(0)).toHaveCSS('border-left-color','rgb(138, 90, 43)');await expect(groups.nth(1)).toHaveCSS('border-left-color','rgb(59, 74, 122)');
 const board=view.getByRole('table',{name:'Piezas de Jade synthetic / 19,05 mm'});
 await expect(board.locator('thead th')).toHaveText(['No.','Designación','Cant.','Finales','L','A']);
 await expect(board.locator('tbody tr')).toHaveCount(2);
 await expect(board.locator('td.no')).toHaveText(['A','B']);// 0.8.45 (DIS-05): la letra de la pieza no es una alarma; va en el color de texto.
 await expect(board.locator('td.no').first()).toHaveCSS('color','rgb(36, 36, 55)');
 // 0.8.42: con los códigos de la guía de la ventana (P01, P02…, los del PDF) el listado va por código.
 await expect(board.locator('td.designation').nth(0)).toHaveText('Lateral - Blanco (P01 · Bajo Mesada · 609,6 × 406,4 × 19,05 · Jade synthetic)');
 await expect(cells(board.locator('tbody tr').nth(1)).locator('nth=2')).toHaveText('1');
 await expect(board.locator('tbody tr').nth(1).locator('td.num')).toHaveText(['1','609,6 mm','406,4 mm']);
 // Cantos: una fila por tira, «Pieza – Largo superior» o «Ancho izquierdo» (los lados de la tabla de Muebles), con su L.
 const tape=view.getByRole('table',{name:'Tiras de Canto de prueba'});
 await expect(tape.locator('thead th')).toHaveText(['No.','Designación','Cant.','Finales','L']);
 await expect(tape.locator('tbody td.designation button')).toHaveText(['Lateral - Blanco – Largo superior','Base – Largo superior','Base ajena – Largo superior']);
 await expect(tape.locator('tbody td.num:last-child')).toHaveText(['609,6 mm','609,6 mm','609,6 mm']);
 await expect(view.getByRole('table',{name:'Tiras de Canto secundario de prueba'}).locator('tbody td.designation button')).toHaveText(['Lateral - Blanco – Ancho izquierdo','Base – Ancho izquierdo','Base ajena – Ancho izquierdo']);
 // Sin tipo: L, A y E.
 await expect(view.getByRole('table',{name:'Piezas de Jade synthetic / Placa sin aplicar / 19,05 mm'}).locator('thead th')).toHaveText(['No.','Designación','Cant.','Finales','L','A','E']);
 found.push(...await axe(page,'Piezas'));
 await page.screenshot({path:info.outputPath('piezas-listado-SINTETICO.png'),fullPage:true});

 // Plegar una sección y todas; volver a desplegar.
 const fold=view.getByRole('button',{name:'Plegar Jade synthetic / 19,05 mm',exact:true});
 await expect(fold).toHaveAttribute('aria-expanded','true');await fold.click();
 const unfold=view.getByRole('button',{name:'Desplegar Jade synthetic / 19,05 mm',exact:true});
 await expect(unfold).toHaveAttribute('aria-expanded','false');await expect(board).toBeHidden();
 await unfold.click();await expect(board).toBeVisible();
 // Un solo botón: «Plegar todo» pasa a «Expandir todo».
 await view.getByRole('button',{name:'Plegar todo',exact:true}).click();
 await expect(groups.locator('button[aria-expanded="false"][aria-controls]')).toHaveCount(4);
 await expect(view.getByRole('button',{name:'Plegar todo',exact:true})).toHaveCount(0);
 found.push(...await axe(page,'Piezas plegadas'));
 await view.getByRole('button',{name:'Expandir todo',exact:true}).click();
 await expect(groups.locator('button[aria-expanded="true"][aria-controls]')).toHaveCount(4);
 await expect(view.getByRole('button',{name:'Plegar todo',exact:true})).toBeVisible();

 // La barra de cada sección queda limpia: plegar y «⋮» (sin ojo ni flecha sueltos).
 await expect(groups.nth(1).locator('.cutlist-group-bar button')).toHaveCount(2);
 // «Ocultar la sección» (menú «⋮») la saca del listado (la fila del resumen queda atenuada); un clic en la fila del resumen la trae de vuelta.
 await sectionMenu(groups.nth(1),'Ocultar la sección');
 await expect(groups).toHaveCount(3);await expect(rows.nth(1)).toHaveClass(/is-off/);
 await expect(summary.getByRole('button',{name:'Mostrar la sección Canto de prueba',exact:true})).toHaveAttribute('aria-pressed','false');
 await expect(view.locator('.cutlist-totals')).toHaveText('3 piezas · 2 materiales · 0,50 m² · 1,22 m de canto');
 await rows.nth(1).locator('td.qty').click();
 await expect(groups).toHaveCount(4);await expect(view.getByRole('heading',{level:3,name:'Canto de prueba / 19,05 mm'})).toBeFocused();
 await expect(summary.getByRole('button',{name:'Mostrar la sección Canto de prueba',exact:true})).toHaveAttribute('aria-pressed','true');
 // Menú «⋮»: teclado y Escape; «Ocultar la sección» desde el menú.
 const more=groups.nth(3).getByRole('button',{name:'Más acciones de Jade synthetic / Placa sin aplicar / 19,05 mm',exact:true});
 await more.click();const menu=page.getByRole('menu',{name:'Más acciones de Jade synthetic / Placa sin aplicar / 19,05 mm'});
 await expect(menu.getByRole('menuitem')).toHaveText(['Volver al resumen','Exportar CSV de esta sección','Ocultar la sección']);
 await expect(menu.getByRole('menuitem').first()).toBeFocused();await page.keyboard.press('ArrowDown');await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
 found.push(...await axe(page,'Menú de sección'));
 await page.keyboard.press('Escape');await expect(menu).toHaveCount(0);await expect(more).toBeFocused();
 await more.click();await menu.getByRole('menuitem',{name:'Ocultar la sección'}).click();
 await expect(groups).toHaveCount(3);await expect(view.locator('.cutlist-totals')).toHaveText('2 piezas · 1 material · 0,50 m² · 3,05 m de canto');
 await summary.getByRole('button',{name:'Mostrar la sección Jade synthetic / Placa sin aplicar / 19,05 mm',exact:true}).click();await expect(groups).toHaveCount(4);

 // Filtro por mueble y búsqueda por nombre: el resumen y los cantos siguen al filtro.
 await view.getByLabel('Mueble',{exact:true}).selectOption({label:'Otro mueble'});
 await expect(rows).toHaveCount(3);await expect(groups).toHaveCount(3);
 await expect(tape.locator('tbody td.designation button')).toHaveText(['Base ajena – Largo superior']);
 await view.getByLabel('Mueble',{exact:true}).selectOption({label:'Todos los muebles'});
 await view.getByLabel('Buscar',{exact:true}).fill('lateral');
 await expect(board.locator('tbody tr')).toHaveCount(1);await expect(view.locator('.cutlist-totals')).toContainText('1 pieza · 1 material');
 await view.getByLabel('Buscar',{exact:true}).fill('no existe');await expect(view.getByText('Ninguna pieza coincide con el filtro.')).toBeVisible();await expect(summary).toHaveCount(0);
 await view.getByLabel('Buscar',{exact:true}).fill('');

 // Clic en una fila: SketchUp selecciona y encuadra la pieza (todas las instancias de la fila); también desde una tira de canto.
 const highlights=()=>calls.filter(call=>call.action==='piece_highlight').map(call=>call.data);
 const row=board.locator('tbody tr').filter({hasText:'Lateral - Blanco'});
 await row.locator('td.num').first().click();
 await expect.poll(highlights).toEqual([{pieceIds:['1/11'],frame:true}]);
 await expect.poll(()=>replies.has('piece_highlight')?replies.get('piece_highlight')!.error:'pendiente').toBeNull();
 await expect(row).toHaveAttribute('aria-current','true');
 await expect(row.locator('.cutlist-look')).toContainText('Pieza resaltada y encuadrada en SketchUp.');
 await tape.locator('tbody tr').nth(2).locator('td.no').click();
 await expect.poll(()=>highlights().map(data=>data.pieceIds)).toEqual([['1/11'],['2/21']]);
 await expect(row).not.toHaveAttribute('aria-current','true');await expect(tape.locator('tbody tr').nth(2)).toHaveAttribute('aria-current','true');
 // También con teclado, desde el nombre.
 await view.getByRole('button',{name:'Base ajena',exact:true}).focus();await page.keyboard.press('Enter');
 await expect.poll(()=>calls.filter(call=>call.action==='piece_highlight').length).toBe(3);
 found.push(...await axe(page,'Piezas con fila resaltada'));

 // Opciones: columnas Σ y detalle de la designación (se recuerdan en el navegador).
 await view.getByRole('button',{name:'Opciones',exact:true}).click();
 const options=view.getByRole('group',{name:'Opciones del listado'});await expect(options).toBeVisible();await expect(options).toContainText('Milímetro (mm)');
 await options.getByLabel('Volumen').uncheck();await options.getByLabel('Detalle en la designación').uncheck();
 await expect(summary.locator('thead th')).toHaveText(['Tipo','Espesor / Material','Cantidad','Σ','Longitud','Área']);
 await expect(board.locator('td.designation').nth(0)).toHaveText('Lateral - Blanco');
 found.push(...await axe(page,'Opciones'));
 await page.keyboard.press('Escape');await expect(options).toBeHidden();await expect(view.getByRole('button',{name:'Opciones',exact:true})).toBeFocused();
 expect(JSON.parse(await page.evaluate(()=>localStorage.getItem('planos-santo.cutlist.options')||'{}'))).toMatchObject({volume:false,detail:false});

 // Imprimir (Más): la impresión del diálogo con la marca que deja solo el listado.
 await fromMore(view,'Imprimir');
 expect(await page.evaluate(()=>(window as unknown as {__prints:string[]}).__prints)).toEqual(['cutlist-printing']);
 await expect(page.locator('body')).not.toHaveClass(/cutlist-printing/);
 await page.emulateMedia({media:'print'});await page.evaluate(()=>document.body.classList.add('cutlist-printing'));
 await expect(view).toBeVisible();await expect(view.locator('.cutlist-actions')).toBeHidden();await expect(page.locator('.ux-rail')).toBeHidden();
 await page.evaluate(()=>document.body.classList.remove('cutlist-printing'));await page.emulateMedia({media:'screen'});

 // Solo lectura: la pestaña no escribió nada en el modelo.
 expect(calls.some(call=>['save','order_save','names_apply','catalog_save','paint_apply'].includes(call.action))).toBe(false);
 expect(found).toEqual([]);
});

test('Piezas: fichas vinculadas, «Ancho no definido», espesor fuera de la lista, lápiz a Materiales y CSV exportado',async({page},info)=>{
 await boot(page,info.outputDir);const found:string[]=[];
 // Biblioteca: placa completa y un canto sin ancho; se vinculan a los materiales pintados del doble.
 // Biblioteca v4: la placa solo trae 18 mm (las piezas miden 19,05) y el canto se quedó sin anchos estándar.
 let library=await send('catalog_add',{revision:0,item:{name:'Melamina Jade',kind:'sheet'}}) as {catalog:{revision:number;items:Record<string,unknown>[]}};
 library=await send('catalog_add',{revision:library.catalog.revision,item:{name:'Canto ABS sin ancho',kind:'edge'}}) as typeof library;
 const [sheet,edge]=library.catalog.items as {id:string}[];
 Object.assign(sheet,{sku:'MJ-18',supplier:'Prueba',thicknessesMm:[18],widthMm:1830,lengthMm:2750,grain:true,compatibleIds:[edge.id]});Object.assign(edge,{sku:'ABS-SA',supplier:'Prueba',thicknessMm:.8,widthsMm:[]});
 await send('catalog_save',{revision:library.catalog.revision,items:[sheet,edge]});
 await send('__bind_material',{materialName:'Jade synthetic',catalogId:sheet.id});await send('__bind_material',{materialName:'Canto de prueba',catalogId:edge.id});
 const {view,summary,groups,result}=await openPieces(page);
 const rows=summary.locator('tbody tr');
 // Con la placa vinculada, la pieza que mezclaba materiales también resuelve su placa: ya no queda «?».
 await expect(rows.locator('td.type .sr-only')).toHaveText(['Placa','Canto','Canto']);
 await expect(cells(rows.nth(0))).toHaveText(['Placa','Ir a la sección Melamina Jade / 19,05 mmVer optimización →','3','1,83 m','0,74 m²','0,014 m³']);
 // El canto sin ancho en la ficha: aviso rojo en la fila y en su sección, ancho aproximado en rojo.
 await expect(cells(rows.nth(1)).nth(1)).toHaveText('Ir a la sección Canto ABS sin ancho / 0,8 mm x 19,05 mmAncho no definido');
 await expect(rows.nth(1).locator('.cutlist-warn')).toHaveText('Ancho no definido');
 await expect(cells(rows.nth(1)).locator('nth=5')).toHaveText('0,000 m³');
 expect(result.edgeSections[0]).toMatchObject({name:'Canto ABS sin ancho',missing:['ancho'],totals:{strips:3,lengthM:1.829,areaM2:0.035,volumeM3:0.00003}});
 const tapeGroup=groups.filter({has:page.getByRole('heading',{level:3,name:'Canto ABS sin ancho / 0,8 mm x 19,05 mm'})});
 await expect(tapeGroup.locator('.cutlist-group-bar .cutlist-warn')).toHaveText('Ancho no definido');
 await expect(groups.nth(0).locator('.cutlist-grain')).toHaveText('La fibra sigue la longitud');
 // 19,05 mm no está en la lista de la ficha: se lista igual, marcado suave (no es un aviso rojo), con un clic para agregarlo.
 await expect(groups.nth(0).locator('.cutlist-group-bar .cutlist-flag')).toHaveText('Espesor fuera de la lista de la ficha');
 await expect(groups.nth(0).locator('.cutlist-group-bar .cutlist-warn')).toHaveCount(0);
 const addThickness=groups.nth(0).getByRole('button',{name:'Agregar 19,05 mm a la ficha',exact:true});await expect(addThickness).toBeVisible();
 found.push(...await axe(page,'Piezas con fichas'));
 await page.screenshot({path:info.outputPath('piezas-fichas-SINTETICO.png'),fullPage:true});

 // Exportar: CSV de lo que se ve (sin la sección oculta), guardado por Ruby con BOM UTF-8.
 await sectionMenu(groups.nth(2),'Ocultar la sección');await expect(groups).toHaveCount(2);
 await view.getByRole('button',{name:'Exportar CSV',exact:true}).click();
 await expect.poll(()=>replies.has('cutlist_csv')?replies.get('cutlist_csv')!.error:'pendiente').toBeNull();
 const saved=replies.get('cutlist_csv')!.result as {path:string;bytes:number};
 expect(saved.path).toBe(resolve(info.outputDir,'piezas-exportadas.csv'));
 await expect(view.locator('.cutlist-notice')).toHaveText('CSV guardado: piezas-exportadas.csv.');
 // UX-09: el aviso muestra solo el nombre y ofrece abrir el archivo o su carpeta.
 await expect(view.getByRole('group',{name:'Abrir piezas-exportadas.csv'}).getByRole('button')).toHaveText(['Abrir','Abrir carpeta']);
 const bytes=await readFile(saved.path);expect([...bytes.subarray(0,3)]).toEqual([0xef,0xbb,0xbf]);
 const lines=bytes.subarray(3).toString('utf8').split('\r\n');
 expect(lines[0]).toBe('Tipo;Material;Espesor material (mm);No.;Designación;Mueble;Código;Cant.;L (mm);A (mm);E (mm);Aproximada;Aviso de la ficha;ID mueble;SKU;Unidad;Veta;Canto largo sup;Canto largo inf;Canto ancho izq;Canto ancho der');
 expect(lines.slice(1,-1)).toEqual([
  // 0.8.44: ID mueble (el id del paquete de obra), SKU, Unidad, Veta y el canto de cada lado; la sección oculta no sale ni en
  // las tiras, pero su canto sí se nombra en el lado de la pieza. «Aproximada» ya no marca el ancho estimado: va como aviso.
  'Placa;Melamina Jade;19,05;A;Lateral - Blanco;Bajo Mesada;P01;1;609,6;406,4;19,05;No;;1;MJ-18;u;A lo largo (L);Canto ABS sin ancho;;Canto secundario de prueba;',
  'Placa;Melamina Jade;19,05;B;Base;Bajo Mesada;P02;1;609,6;406,4;19,05;No;;1;MJ-18;u;A lo largo (L);Canto ABS sin ancho;;Canto secundario de prueba;',
  'Placa;Melamina Jade;19,05;C;Base ajena;Otro mueble;P01;1;609,6;406,4;19,05;No;;2;MJ-18;u;A lo largo (L);Canto ABS sin ancho;;Canto secundario de prueba;',
  'Canto;Canto ABS sin ancho;0,8;A;Lateral - Blanco – Largo superior;Bajo Mesada;P01;1;609,6;19,05;0,8;No;Ancho no definido, A estimado con el espesor de la pieza;1;ABS-SA;u;;;;;',
  'Canto;Canto ABS sin ancho;0,8;B;Base – Largo superior;Bajo Mesada;P02;1;609,6;19,05;0,8;No;Ancho no definido, A estimado con el espesor de la pieza;1;ABS-SA;u;;;;;',
  'Canto;Canto ABS sin ancho;0,8;C;Base ajena – Largo superior;Otro mueble;P01;1;609,6;19,05;0,8;No;Ancho no definido, A estimado con el espesor de la pieza;2;ABS-SA;u;;;;;']);
 expect(lines.at(-1)).toBe('');

 // Un clic agrega 19,05 mm a los espesores de la ficha y el listado se vuelve a leer, sin la marca.
 await addThickness.click();
 await expect(view.locator('.cutlist-notice')).toHaveText('19,05 mm agregado a los espesores de «Melamina Jade».');
 expect(calls.filter(call=>call.action==='catalog_add_thickness').map(call=>call.data)).toEqual([{id:sheet.id,thicknessMm:19.05}]);
 await expect(view.locator('.cutlist-group-bar .cutlist-flag')).toHaveCount(0);

 // Lápiz: abre la ficha de la placa en Materiales.
 await summary.getByRole('button',{name:'Editar la ficha de Melamina Jade en Materiales',exact:true}).click();
 await expect(rail(page,'Materiales')).toHaveAttribute('aria-current','page');
 const panel=page.getByRole('dialog',{name:'Propiedades del material «Melamina Jade»'});await expect(panel).toBeVisible();
 await expect(panel.getByLabel('Nombre',{exact:true})).toHaveValue('Melamina Jade');
 expect(found).toEqual([]);
});

test('Piezas: el resumen lleva a cada sección y una fila de varias piezas se ve y se recorre en SketchUp',async({page},info)=>{
 // Doble: un segundo «Lateral - Blanco» en otro módulo del mismo mueble (misma fila, Cant. 2) y una cámara sintética.
 await boot(page,info.outputDir,'materials-cutlist-pair');const found:string[]=[];
 const {view,summary,groups}=await openPieces(page);await page.setViewportSize({width:1500,height:560});
 // axe arriba de todo: la barra de avisos fija de la ventana tapa lo que pasa por debajo al hacer scroll (no es de esta vista).
 const audit=async(label:string)=>{await page.evaluate(()=>window.scrollTo(0,0));found.push(...await axe(page,label));};
 const rows=summary.locator('tbody tr'),inspect=async()=>await send('__view_inspect') as {camera:Record<string,unknown>;transitions:(number|null)[];selection:number[];activePath:number[]};
 const before=await inspect();expect(before).toMatchObject({transitions:[],selection:[],activePath:[]});

 // Resumen → sección: clic en cualquier celda de la fila. Plegada se despliega, oculta se muestra, queda arriba y marcada un instante.
 const sheetTitle=view.getByRole('heading',{level:3,name:'Jade synthetic / 19,05 mm'});
 await view.getByRole('button',{name:'Plegar Jade synthetic / 19,05 mm',exact:true}).click();
 await sectionMenu(groups.nth(2),'Ocultar la sección');await expect(groups).toHaveCount(3);
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
 await rows.nth(0).locator('td.num').last().click();
 await expect(sheetTitle).toBeFocused();await expect(groups.nth(0)).toHaveClass(/is-flash/);
 await expect(view.getByRole('table',{name:'Piezas de Jade synthetic / 19,05 mm'})).toBeVisible();
 // Arriba, debajo de la barra de avisos fija de la ventana (no la tapa).
 const covered=async()=>{const bar=await page.locator('.ux-notices').boundingBox();return bar&&bar.height>0?bar.y+bar.height:0;};
 await expect.poll(async()=>Math.round((await groups.nth(0).boundingBox())!.y-await covered())).toBeLessThan(30);
 expect(Math.round((await groups.nth(0).boundingBox())!.y-await covered())).toBeGreaterThanOrEqual(8);
 await expect(groups.nth(0)).not.toHaveClass(/is-flash/);
 await rows.nth(2).locator('td.type').click();
 await expect(groups).toHaveCount(4);await expect(view.getByRole('heading',{level:3,name:'Canto secundario de prueba / 19,05 mm'})).toBeFocused();
 // Con teclado: el nombre del material es el botón; la flecha de la sección vuelve a su fila del resumen.
 const link=summary.getByRole('button',{name:'Ir a la sección Canto de prueba / 19,05 mm',exact:true});
 await expect(link).toHaveAccessibleDescription('Lleva a la sección con el detalle de este material.');
 await link.focus();await page.keyboard.press('Enter');
 await expect(view.getByRole('heading',{level:3,name:'Canto de prueba / 19,05 mm'})).toBeFocused();
 await sectionMenu(groups.nth(1),'Volver al resumen');await expect(link).toBeFocused();
 // Los botones de la fila (ojo, lápiz) no navegan: solo ocultan o editan.
 await summary.getByRole('button',{name:'Mostrar la sección Canto de prueba',exact:true}).click();await expect(groups).toHaveCount(3);await expect(link).not.toBeFocused();
 await summary.getByRole('button',{name:'Mostrar la sección Canto de prueba',exact:true}).click();await expect(groups).toHaveCount(4);
 await audit('Resumen navegable');

 // Clic en la pieza: una sola acción con TODAS las instancias de la fila, selección y encuadre.
 const board=view.getByRole('table',{name:'Piezas de Jade synthetic / 19,05 mm'});
 const row=board.locator('tbody tr').filter({hasText:'Lateral - Blanco'}),panel=row.locator('.cutlist-look');
 await expect(row.locator('td.qty')).toHaveText('2');
 const highlights=()=>calls.filter(call=>call.action==='piece_highlight').map(call=>call.data);
 await row.locator('td.no').click();
 await expect.poll(highlights).toEqual([{pieceIds:['1/11','1/13/14'],frame:true}]);
 await expect(panel).toContainText('2 piezas resaltadas y encuadradas en SketchUp. Están en módulos distintos: con ‹ › se seleccionan de a una.');
 await expect(panel.locator('.cutlist-look-count')).toHaveText('Todas (2)');
 let state=await inspect();
 // Cámara movida con transición; en módulos distintos la selección de Gabriel no se toca.
 expect(state.transitions).toEqual([0.4]);expect(state.camera).not.toEqual(before.camera);expect(state).toMatchObject({selection:[],activePath:[]});
 await audit('Pieza vista en SketchUp');
 await page.screenshot({path:info.outputPath('piezas-ver-en-sketchup-SINTETICO.png'),fullPage:true});
 // Otro clic en la misma fila: de a una («1 de 2»), con su grupo abierto y seleccionada.
 await row.locator('td.num').first().click();
 await expect(panel.locator('.cutlist-look-count')).toHaveText('1 de 2');await expect(panel).toContainText('Pieza resaltada y encuadrada en SketchUp.');
 expect(highlights().at(-1)).toEqual({pieceIds:['1/11','1/13/14'],focus:0,frame:true});
 state=await inspect();expect(state).toMatchObject({selection:[11],activePath:[1]});
 // Flechas desde el nombre: la siguiente, dentro de «Interior estructural».
 await row.getByRole('button',{name:'Lateral - Blanco',exact:true}).focus();await page.keyboard.press('ArrowRight');
 await expect(panel.locator('.cutlist-look-count')).toHaveText('2 de 2');
 await expect.poll(async()=>(await inspect()).selection).toEqual([14]);expect((await inspect()).activePath).toEqual([1,13]);
 await panel.getByRole('button',{name:'Instancia siguiente',exact:true}).click();await expect(panel.locator('.cutlist-look-count')).toHaveText('Todas (2)');
 await panel.getByRole('button',{name:'Instancia anterior',exact:true}).click();await expect(panel.locator('.cutlist-look-count')).toHaveText('2 de 2');
 await expect(page.locator('[role=dialog],[role=alertdialog]')).toHaveCount(0);

 // «Volver a la vista anterior»: la cámara, el grupo abierto y la selección de antes de mirar piezas.
 await panel.getByRole('button',{name:'Volver a la vista anterior',exact:true}).click();
 await expect.poll(()=>calls.filter(call=>call.action==='piece_highlight_restore').length).toBe(1);
 await expect(panel).toContainText('Volviste a la vista anterior en SketchUp.');
 await expect(view.getByRole('button',{name:'Volver a la vista anterior',exact:true})).toHaveCount(0);
 state=await inspect();expect(state.camera).toEqual(before.camera);expect(state).toMatchObject({selection:[],activePath:[]});
 expect(state.transitions.at(-1)).toBe(0.4);
 // Después de volver, otro clic empieza de nuevo por todas.
 await row.locator('td.no').click();await expect(panel.locator('.cutlist-look-count')).toHaveText('Todas (2)');
 expect(highlights().at(-1)).toEqual({pieceIds:['1/11','1/13/14'],frame:true});

 // Pieza borrada después de leer el listado: aviso en su fila, sin diálogos; «Volver a la vista anterior» sigue a mano.
 await send('__delete_instance',{persistentId:12});
 const base=board.locator('tbody tr').filter({hasText:/^[A-Z]?Base(?! ajena)/});
 await base.locator('td.num').first().click();
 await expect(base.locator('.cutlist-look.is-error')).toContainText('No se pudo mostrar en SketchUp: La pieza cambió o la ruta de instancia no es completa.');
 await expect(base.getByRole('button',{name:'Volver a la vista anterior',exact:true})).toBeVisible();
 await expect(page.locator('[role=dialog],[role=alertdialog]')).toHaveCount(0);
 await audit('Pieza borrada');
 expect(calls.some(call=>['save','order_save','names_apply','catalog_save','paint_apply'].includes(call.action))).toBe(false);
 expect(found).toEqual([]);
});

test('Piezas: el paquete de obra lleva todos los muebles con los mismos nombres que el CSV',async({page},info)=>{
 // 0.8.35: el JSON para el visor 3D de App Santo, armado por la UI y escrito por el controlador Ruby real (dobles de la API).
 await boot(page,info.outputDir,'materials-cutlist-pair');
 const {view}=await openPieces(page);
 // Exportar se habilita cuando terminó de leer lo elegido para los herrajes (hardware_status, solo lectura).
 await expect(view.getByRole('button',{name:'Exportar CSV',exact:true})).toBeEnabled();
 // La lectura de herrajes colocados (`hardware_status`) llega después del listado: se espera antes de contar, si no la carrera la cuenta como acción del export.
 await expect.poll(()=>calls.some(call=>call.action==='hardware_status')).toBe(true);
 const before=calls.filter(call=>!['cutlist','obra_json','cutlist_csv','ui_ready','ui_loading','quick_action_ack'].includes(call.action)).length;
 await view.getByRole('button',{name:'Exportar CSV',exact:true}).click();
 await expect.poll(()=>replies.has('cutlist_csv')?replies.get('cutlist_csv')!.error:'pendiente').toBeNull();
 await fromMore(view,'Paquete de obra');
 await expect.poll(()=>replies.has('obra_json')?replies.get('obra_json')!.error:'pendiente').toBeNull();
 const saved=replies.get('obra_json')!.result as {path:string;bytes:number};
 await expect(view.locator('.cutlist-notice')).toHaveText('Paquete de obra guardado: Modelo sintético de nombres.obra.json.');
 await expect(view.getByRole('group',{name:'Abrir Modelo sintético de nombres.obra.json'}).getByRole('button')).toHaveText(['Abrir carpeta']);
 expect(saved.path).toBe(resolve(info.outputDir,'Modelo sintético de nombres.obra.json'));
 const obra=parseObra(JSON.parse(await readFile(saved.path,'utf8')));
 expect(obra.muebles.map(m=>m.nombre)).toEqual(['Bajo Mesada','Otro mueble']);
 expect(obra.muebles.flatMap(m=>m.piezas).length).toBeGreaterThan(2);
 // Mismo modelo, mismo listado: cada fila de placa del CSV cae en el mueble del mismo nombre, con su cantidad de piezas.
 const csv=(await readFile((replies.get('cutlist_csv')!.result as {path:string}).path)).subarray(3).toString('utf8').split('\r\n').slice(1,-1).map(line=>line.split(';'));
 const plates=csv.filter(row=>row[0]==='Placa');expect(plates.length).toBeGreaterThan(0);
 for(const [,,,,designation,mueble,,quantity] of plates){
  const found=obra.muebles.find(m=>m.nombre===mueble);
  expect(found,`«${mueble}» del CSV no está en el paquete`).toBeDefined();
  expect(found!.piezas.filter(p=>p.nombre===designation)).toHaveLength(Number(quantity));
 }
 expect(new Set(csv.map(row=>row[5]))).toEqual(new Set(obra.muebles.map(m=>m.nombre)));
 // Solo lectura: exportar no pidió ninguna acción que escriba el modelo.
 expect(calls.filter(call=>!['cutlist','obra_json','cutlist_csv','ui_ready','ui_loading','quick_action_ack'].includes(call.action)).length).toBe(before);
});

test('Piezas: una pieza llamada Puerta suma bisagras y tirador, con la ficha de la biblioteca, al CSV y al paquete de obra',async({page},info)=>{
 // 0.8.36: herrajes calculados por nombre. La ficha de bisagra se crea en la biblioteca real (dobles de la API); el tirador no tiene ficha.
 // 0.8.41: el detalle se ve en el módulo Herrajes (herrajes.spec.ts); Piezas muestra un renglón y los suma al CSV y al paquete.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 const library=await send('catalog_load') as {catalog:{revision:number}};
 const added=await send('catalog_add',{revision:library.catalog.revision,item:{name:'Bisagra cazoleta codo 0',kind:'hardware'}}) as {catalog:{revision:number}};
 // Una segunda bisagra archivada no se usa ni vuelve ambigua la activa (catalog_load trae las archivadas).
 const old=await send('catalog_add',{revision:added.catalog.revision,item:{name:'Bisagra vieja',kind:'hardware'}}) as {catalog:{revision:number;items:{id:string;name:string}[]}};
 const extras=await send('material_extras') as {statesRevision:number};
 await send('material_archive',{catalogIds:[old.catalog.items.find(i=>i.name==='Bisagra vieja')!.id],archived:true,revision:old.catalog.revision,statesRevision:extras.statesRevision,confirmed:true});
 const {view}=await openPieces(page);
 // La tabla de herrajes ya no está en Piezas: queda un renglón con el total y el enlace al módulo.
 await expect(view.getByRole('table',{name:'Herrajes calculados'})).toHaveCount(0);
 const link=view.locator('.cutlist-hardware-link');
 await expect(link).toHaveText('Herrajes: 2 bisagras · 1 tirador. Suman al CSV.Ver herrajes');
 expect(await axe(page,'herrajes en Piezas')).toEqual([]);
 // Elegir el otro mueble deja el renglón afuera.
 await view.getByLabel('Mueble').selectOption({label:'Bajo Mesada'});
 await expect(link).toHaveCount(0);
 await view.getByLabel('Mueble').selectOption({label:'Todos los muebles'});
 await view.getByRole('button',{name:'Exportar CSV',exact:true}).click();
 await expect.poll(()=>replies.has('cutlist_csv')?replies.get('cutlist_csv')!.error:'pendiente').toBeNull();
 const csv=(await readFile((replies.get('cutlist_csv')!.result as {path:string}).path)).subarray(3).toString('utf8').split('\r\n').slice(1,-1).map(line=>line.split(';'));
 expect(csv.filter(row=>row[0]==='Herraje').map(row=>[row[1],row[4],row[5],row[7],row[12]])).toEqual([
  ['Bisagra cazoleta codo 0','Bisagra cazoleta codo 0 – Puerta','Otro mueble','2',''],['Tirador','Tirador – Puerta','Otro mueble','1','Sin ficha en la biblioteca']]);
 // 0.8.44 (SAL-04): SKU de la ficha (vacío sin ficha) y unidad de «Cant.»; ID mueble como el paquete.
 expect(csv.filter(row=>row[0]==='Herraje').map(row=>[row[13],row[14]!=='',row[15]])).toEqual([['2',true,'u'],['2',false,'u']]);
 await fromMore(view,'Paquete de obra');
 await expect.poll(()=>replies.has('obra_json')?replies.get('obra_json')!.error:'pendiente').toBeNull();
 const obra=parseObra(JSON.parse(await readFile((replies.get('obra_json')!.result as {path:string}).path,'utf8')));
 expect(obra.muebles.map(m=>[m.nombre,(m.herrajes||[]).map(h=>[h.nombre,h.cantidad,h.unidad])])).toEqual([
  ['Bajo Mesada',[]],['Otro mueble',[['Bisagra cazoleta codo 0',2,'u'],['Tirador',1,'u']]]]);
 expect(obra.muebles.map(m=>m.id)).toEqual(['1','2']);
 // «Ver herrajes» abre el módulo Herrajes.
 await link.getByRole('button',{name:'Ver herrajes',exact:true}).click();
 await expect(rail(page,'Herrajes')).toHaveAttribute('aria-current','page');
 await expect(page.getByRole('heading',{level:2,name:'Herrajes',exact:true})).toBeVisible();
});

test('Piezas: si no se puede leer lo elegido para los herrajes, se exporta igual con aviso',async({page},info)=>{
 // FUN-09 (antes 0.8.39 los dejaba desactivados): si `hardware_status` falla, el CSV y el paquete de obra salen con los
 // herrajes por el nombre de las piezas y un aviso. El aviso de confirmar el frente se ve en Herrajes (herrajes.spec.ts).
 await boot(page,info.outputDir,'materials-cutlist');
 fake.hardware_status=()=>({__error:'falla sintética'});
 const {view}=await openPieces(page);
 await expect(view.getByRole('alert')).toContainText('No se pudo leer lo elegido para los herrajes: falla sintética Podés exportar igual: los herrajes salen por el nombre de cada pieza, sin lo elegido por pieza.');
 await expect(view.getByRole('button',{name:'Exportar CSV',exact:true})).toBeEnabled();
 await view.getByRole('button',{name:'Exportar CSV',exact:true}).click();
 await expect.poll(()=>replies.has('cutlist_csv')?replies.get('cutlist_csv')!.error:'pendiente').toBeNull();
 await expect(view.locator('.cutlist-notice')).toContainText('Los herrajes elegidos por pieza no se pudieron leer: salen por el nombre de cada pieza.');
 await view.getByRole('button',{name:'Más',exact:true}).click();
 await expect(page.getByRole('menuitem',{name:'Paquete de obra',exact:true})).toBeEnabled();
 await page.getByRole('menuitem',{name:'Paquete de obra',exact:true}).click();
 await expect.poll(()=>replies.has('obra_json')?replies.get('obra_json')!.error:'pendiente').toBeNull();
 await expect(view.locator('.cutlist-notice')).toContainText('Paquete de obra guardado');
 await expect(view.locator('.cutlist-notice')).toContainText('Los herrajes elegidos por pieza no se pudieron leer');
 delete fake.hardware_status;
 await view.getByRole('button',{name:'Reintentar'}).click();
 await expect(view.getByText('No se pudo leer lo elegido para los herrajes',{exact:false})).toHaveCount(0);
 await expect(view.getByRole('button',{name:'Exportar CSV',exact:true})).toBeEnabled();
});

test('Piezas: si una relectura de lo elegido falla, los herrajes salen por el nombre y no con lo leído antes',async({page},info)=>{
 // Revisión del PR 41: lo elegido leído antes (la Puerta marcada «sin herrajes») no debe seguir mandando cuando la
 // relectura falla y el aviso dice que los herrajes salen por el nombre.
 await boot(page,info.outputDir,'materials-cutlist-hardware');
 fake.hardware_status=()=>{
  const pieces=((replies.get('cutlist')?.result as {pieces?:{name:string;ids:string[]}[]})?.pieces)||[];
  return {status:[],roles:Object.fromEntries(pieces.filter(piece=>/Puerta/.test(piece.name)).flatMap(piece=>piece.ids).map(id=>[id,'none']))};
 };
 const {view}=await openPieces(page);
 await expect(view.locator('.cutlist-hardware-link')).toHaveCount(0);
 fake.hardware_status=()=>({__error:'falla sintética'});
 await page.keyboard.press('Control+s');
 await expect(view.getByRole('alert')).toContainText('No se pudo leer lo elegido para los herrajes: falla sintética');
 await expect(view.locator('.cutlist-hardware-link')).toHaveText('Herrajes: 2 bisagras · 1 tirador. Suman al CSV.Ver herrajes');
 await view.getByRole('button',{name:'Exportar CSV',exact:true}).click();
 await expect.poll(()=>replies.has('cutlist_csv')?replies.get('cutlist_csv')!.error:'pendiente').toBeNull();
 const csv=(await readFile((replies.get('cutlist_csv')!.result as {path:string}).path)).subarray(3).toString('utf8').split('\r\n').slice(1,-1).map(line=>line.split(';'));
 expect(csv.filter(row=>row[0]==='Herraje').map(row=>[row[4],row[7]])).toEqual([['Bisagra cazoleta 35 mm – Puerta','2'],['Tirador – Puerta','1']]);
 delete fake.hardware_status;
});

// 0.8.42 (FUN-01/02): una sola fuente de nombres y códigos. El CSV y el paquete de obra llevan lo que muestra la ventana
// (lo mismo que el PDF), aunque la guía no se haya guardado, y Piezas vuelve a leer al guardar estando en el módulo.
const csvRows=async()=>(await readFile((replies.get('cutlist_csv')!.result as {path:string}).path)).subarray(3).toString('utf8').split('\r\n').slice(1,-1).map(line=>line.split(';'));
async function exportCsv(view:Locator){
 replies.delete('cutlist_csv');
 await view.getByRole('button',{name:'Exportar CSV',exact:true}).click();
 await expect.poll(()=>replies.has('cutlist_csv')?replies.get('cutlist_csv')!.error:'pendiente').toBeNull();
 return (await csvRows()).filter(row=>row[0]==='Placa'||row[0]==='Sin tipo').map(row=>[row[4],row[5],row[6]]);
}
test('Piezas: el CSV y el paquete de obra llevan los nombres y códigos de la ventana, sin guardar la guía',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');
 let {view}=await openPieces(page);
 // Abrir Piezas generó las guías y no hay guía guardada: el CSV ya trae los códigos que imprime el PDF (P01, P02…).
 const first=await exportCsv(view);
 expect(first.length).toBeGreaterThan(0);
 for(const [name,,code] of first)expect(code,`«${name}» sin código`).toMatch(/^P\d{2}$/);
 // Renombrar pieza y mueble en Muebles, sin guardar.
 await rail(page,'Muebles').click();
 await page.getByLabel('Nombre del mueble',{exact:true}).fill('Bajo Mesada M04');
 const piece=page.getByLabel('Nombre P01',{exact:true});const before=await piece.inputValue();
 await piece.fill('Lateral renombrado');
 replies.delete('cutlist');
 ({view}=await openPieces(page));
 const cutlist=calls.filter(call=>call.action==='cutlist').at(-1)!.data as {furniture?:{id:string;groupName?:string;pieces:{name:string;code:string}[]}[]};
 expect(cutlist.furniture?.some(f=>f.groupName==='Bajo Mesada M04'&&f.pieces.some(p=>p.name==='Lateral renombrado'&&p.code==='P01'))).toBe(true);
 await expect(view.locator('td.designation').filter({hasText:'Lateral renombrado'}).first()).toBeVisible();
 const renamed=await exportCsv(view);
 expect(renamed).toContainEqual(['Lateral renombrado','Bajo Mesada M04','M04·P01']);
 const ids=new Map((await csvRows()).map(row=>[row[5],row[13]]));
 expect(renamed.map(([name])=>name)).not.toContain(before);
 // El paquete de obra usa el mismo mueble renombrado (Ruby lo compara con la guía de la ventana).
 await fromMore(view,'Paquete de obra');
 await expect.poll(()=>replies.has('obra_json')?replies.get('obra_json')!.error:'pendiente').toBeNull();
 const obra=parseObra(JSON.parse(await readFile((replies.get('obra_json')!.result as {path:string}).path,'utf8')));
 const mueble=obra.muebles.find(m=>m.nombre==='Bajo Mesada M04')!;
 expect(mueble.codigo).toBe('M04');
 expect(mueble.piezas.find(p=>p.nombre==='Lateral renombrado')?.codigo).toBe('M04·P01');
 // SAL-02: la columna «ID mueble» del CSV es el muebles[].id del paquete, para emparejar sin depender del nombre.
 expect(new Map(obra.muebles.map(m=>[m.nombre,m.id]))).toEqual(ids);
 expect(calls.some(call=>call.action==='save')).toBe(false);
});

// 0.8.44 (SAL-02): App Santo empareja por nombre; con dos muebles iguales, Piezas avisa antes de exportar (sin frenar),
// el CSV distingue los muebles por «ID mueble» y «Ir a nombrar» lleva al mueble en Muebles.
test('Piezas: nombres de mueble repetidos avisan antes de exportar, el CSV los separa por ID y «Ir a nombrar» lleva a Muebles',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');
 let {view}=await openPieces(page);
 await expect(view.locator('.cutlist-checks')).toHaveCount(0);
 await rail(page,'Muebles').click();
 const group=page.getByLabel('Nombre del mueble',{exact:true});
 const shown=await group.inputValue();
 await group.fill(shown==='Otro mueble'?'Bajo Mesada':'Otro mueble');
 replies.delete('cutlist');
 ({view}=await openPieces(page));
 const checks=view.locator('.cutlist-checks');
 await expect(checks).toContainText('Revisá antes de exportar: App Santo empareja los muebles por nombre.');
 await expect(checks.locator('li')).toHaveText([/^Hay 2 muebles llamados «(Otro mueble|Bajo Mesada)»\.$/]);
 expect(await axe(page,'avisos de salida en Piezas')).toEqual([]);
 const rows=await exportCsv(view);
 expect(new Set(rows.map(([,mueble])=>mueble)).size).toBe(1);
 expect(new Set((await csvRows()).map(row=>row[13]))).toEqual(new Set(['1','2']));
 await expect(view.locator('.cutlist-notice')).toContainText('Hay 2 muebles llamados');
 await expect(view.locator('.cutlist-notice')).toContainText('nombralos en Muebles.');
 await checks.getByRole('button',{name:'Ir a nombrar',exact:true}).click();
 await expect(rail(page,'Muebles')).toHaveAttribute('aria-current','page');
 await expect(page.getByLabel('Nombre del mueble',{exact:true})).toHaveValue(/^(Otro mueble|Bajo Mesada)$/);
});

test('Piezas: guardar la guía estando en Piezas vuelve a leer el listado y el CSV siguiente trae los códigos',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');
 const {view}=await openPieces(page);
 await expect(view.getByRole('button',{name:'Exportar CSV',exact:true})).toBeEnabled();
 const loads=calls.filter(call=>call.action==='cutlist').length;
 await page.keyboard.press('Control+s');
 await expect(page.getByText('Guía guardada',{exact:false})).toBeVisible();
 // Guardar cambia la revisión de la guía: Piezas pide el listado de nuevo (antes se quedaba con el anterior).
 await expect.poll(()=>calls.filter(call=>call.action==='cutlist').length).toBe(loads+1);
 await expect.poll(()=>replies.get('cutlist')?.error).toBeNull();
 const rows=await exportCsv(view);
 expect(rows.length).toBeGreaterThan(0);
 for(const [name,,code] of rows)expect(code,`«${name}» sin código`).toMatch(/^P\d{2}$/);
});
