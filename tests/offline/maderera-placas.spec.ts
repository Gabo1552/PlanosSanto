import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,spawnSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,readdir,mkdir} from 'node:fs/promises';
import {basename,join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {updateFromModel} from './fixtures/modules';

// 0.8.20 «Maderera» (pedido de Gabriel): la sección queda solo con la optimización de las placas de todo el proyecto
// (material + espesor real de la pieza) y un TXT por placa en el formato que acepta la maderera. Sin perfil de maderera,
// biblioteca ni pedido pieza por pieza. Controlador Ruby real con dobles sintéticos de SketchUp (names_bridge_driver.rb,
// modo materials-cutlist): placas, cantos y SKU inventados. No es SketchUp real.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
type Item=Record<string,unknown>&{id:string};type Library={catalog:{revision:number;items:Item[]}};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(r:Reply)=>void>,errors:string[],actions:string[],boardRotations:boolean[];
function raw(message:string):Promise<Reply>{return new Promise(done=>{pending.set(JSON.parse(message).id,done);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function send(action:string,data:unknown={}){const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action,data}));expect(reply.error).toBeNull();return reply.result;}
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];actions=[];boardRotations=[];
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});
 createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line),done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
 await page.exposeFunction('namesNativeRequest',(message:string)=>{const request=JSON.parse(message);actions.push(request.action);if(request.action==='maderera_boards')boardRotations.push(request.data.rotate===true);return raw(message);});
 await page.addInitScript({content:'window.sketchup={request:function(message){window.namesNativeRequest(message).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};'});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://planos-santo.test/**',async route=>{
  const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw new Error('Recurso inesperado.');
  await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});
 });
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
/** Biblioteca sintética vinculada a los materiales pintados del doble (sin UI de pintado). */
async function library(sheet:Record<string,unknown>,extraSheet=false){
 let lib=await send('catalog_add',{revision:0,item:{name:'Melamina Jade',kind:'sheet'}}) as Library;
 lib=await send('catalog_add',{revision:lib.catalog.revision,item:{name:'Canto Jade',kind:'edge'}}) as Library;
 if(extraSheet)lib=await send('catalog_add',{revision:lib.catalog.revision,item:{name:'Placa gris',kind:'sheet'}}) as Library;
 const [board,edge,gray]=lib.catalog.items;
 Object.assign(board,{sku:'JADE-SINT',supplier:'Prueba',thicknessMm:19.05,widthMm:1830,lengthMm:2750,grain:true,...sheet});Object.assign(edge,{sku:'CJ-SINT',supplier:'Prueba',thicknessMm:.8,widthMm:22});
 if(gray)Object.assign(gray,{sku:'GRIS-SINT',supplier:'Prueba',thicknessMm:19.05,widthMm:1830,lengthMm:2750,grain:false});
 await send('catalog_save',{revision:lib.catalog.revision,items:lib.catalog.items});
 await send('__bind_material',{materialName:'Jade synthetic',catalogId:board.id});await send('__bind_material',{materialName:'Canto de prueba',catalogId:edge.id});
 if(gray)await send('__bind_material',{materialName:'Placa sin aplicar',catalogId:gray.id});
 return {board,edge};
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
async function openMaderera(page:Page){
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await page.getByRole('button',{name:'Guardar guía',exact:true}).click();
 await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 await rail(page,'Maderera').click();
 const region=page.getByRole('region',{name:'Optimización de placas'});await expect(region.getByRole('list',{name:'Materiales y espesores del proyecto'})).toBeVisible();return region;
}
const validate=(path:string)=>['scripts/validar_txt_maderera.py','scripts/validar_pedido_txt.py'].map(script=>{const run=spawnSync('python3',[script,path],{encoding:'utf8'});return `${basename(script)}:${run.status}:${run.stderr.trim()}`;});
const ok=['validar_txt_maderera.py:0:','validar_pedido_txt.py:0:'];
async function axe(page:Page){
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include('.ux-order-content').analyze();
 return violations.map(v=>`${v.impact} ${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`);
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('maderera: solo la optimización por placa, corte simple recordado y un TXT por placa validado',async({page},info)=>{
 await boot(page,info.outputDir);await library({});
 const region=await openMaderera(page);
 // Lo que se quitó: perfil, biblioteca, pedido pieza por pieza, problemas del pedido, presupuesto y OpenCutList.
 for(const name of ['Biblioteca','Pedido maderera','Perfil de maderera','Optimización y presupuesto'])await expect(region.getByRole('button',{name,exact:true})).toHaveCount(0);
 for(const text of ['Problemas del pedido','Ver detalle por pieza','Presupuesto','Perfil del archivo','Pieza del pedido'])await expect(region.getByText(text)).toHaveCount(0);
 // 0.8.41: ajustes de corte plegados; el botón resume método, disco y refilado.
 const settings=region.getByRole('button',{name:/^Ajustes de corte/});
 await expect(settings).toHaveAttribute('aria-expanded','false');await expect(settings).toContainText('General · disco 4 mm · refilado 10 mm');
 await expect(region.getByRole('group',{name:'Corte de la seccionadora'})).toHaveCount(0);await expect(region.getByLabel('Método de optimización')).toHaveCount(0);
 await settings.click();await expect(settings).toHaveAttribute('aria-expanded','true');
 // Corte de la seccionadora: tres campos simples con los sugeridos.
 const cut=region.getByRole('group',{name:'Corte de la seccionadora'});
 await expect(cut.getByLabel('Disco (kerf) mm')).toHaveValue('4');await expect(cut.getByLabel('Refilado por lado mm')).toHaveValue('10');
 await expect(cut.getByRole('checkbox',{name:'Girar piezas en placas sin veta (rota 1)'})).not.toBeChecked();
 const optim=region.getByRole('region',{name:'Placas del proyecto'});
 const card=optim.getByRole('button',{name:/^Melamina Jade · 19,05 mm/});
 await expect(card).toContainText('JADE-SINT · con veta');await expect(card).toContainText('2.750 × 1.830 mm');
 // 0.8.44 (FUN-08): el canto secundario de prueba no está vinculado y va con 0 en el TXT: el distintivo avisa y el total
 // de cantos lo muestra en «Sin vincular» con los mismos metros que Piezas.
 await expect(card.locator('.workshop-badge')).toHaveText('TXT listo · 3 cantos sin vincular');await expect(card.locator('.workshop-badge')).toHaveClass(/is-warning/);
 const totals=region.getByRole('region',{name:'Total de cantos del proyecto'});await expect(totals.locator('tbody tr')).toHaveCount(2);
 await expect(totals.locator('tbody tr').nth(1)).toContainText('Sin vincular');await expect(totals.locator('tbody tr').nth(1).locator('td').first()).toHaveText('1,219 m');
 // 0.8.44 (SAL-07): General suma 30 mm por tira (3 lados con canto): 1,829 m netos → 1,919 m con sobrante → 2 metros.
 await expect(totals.locator('tbody tr').first().locator('td')).toHaveText(['1,829 m','1,919 m','2 metros','3','3']);await expect(totals).toContainText('Con sobrante: +30 mm por tira');
 await expect(optim.getByRole('img')).toHaveCount(0);await card.click();
 // Una sección por placa: cifras, cantos para el portal, diagrama y su botón de TXT.
 const board=optim.getByRole('region',{name:'Melamina Jade · 19,05 mm'});
 await expect(board.getByRole('img',{name:/^Placa 1 de 1: 3 piezas, aprovechamiento \d+,\d\s?%\. Placa 2\.750 × 1\.830 mm, veta a lo largo\.$/})).toBeVisible();
 await expect(board.getByRole('list',{name:'Cantos de Melamina Jade · 19,05 mm'})).toContainText('Canto 1 Canto Jade · CJ-SINT · ancho 22 mm');
 // 0.8.44 (SAL-06): General refila por lado: zona útil de 10 a 2.740 mm.
 await expect(board.locator('.workshop-sheet-usable')).toHaveAttribute('x','10');await expect(board.locator('.workshop-sheet-usable')).toHaveAttribute('width','2730');await expect(board).toContainText('Refilado 10 mm por lado');
 const fileName=(await board.locator('.workshop-board-export small').textContent())!.replace(/^Archivo: /,'');
 expect(fileName).toMatch(/^.+-Melamina Jade-19,05mm\.txt$/);
 expect(await axe(page)).toEqual([]);
 await page.screenshot({path:info.outputPath('maderera-placas-SINTETICO.png'),fullPage:true});

 // TXT de la placa: diálogo de guardado nativo con obra-material-espesor.txt; medidas de las piezas, no del diagrama.
 await board.getByRole('button',{name:'Exportar TXT de Melamina Jade · 19,05 mm',exact:true}).click();
 const status=region.getByRole('status').first();
 // UX-09: el aviso dice el nombre del archivo (no la ruta) y ofrece abrir su carpeta.
 await expect(status).toContainText(`TXT guardado: ${fileName} (3 piezas).`);await expect(status).not.toContainText(info.outputDir);
 await expect(region.getByRole('group',{name:`Abrir ${fileName}`}).getByRole('button')).toHaveText(['Abrir carpeta']);
 // 0.8.63: el aviso y su botón van en la misma franja, verde porque no queda nada por mirar; la leyenda cuenta una sola vez.
 const strip=region.locator('.workshop-notice');await expect(strip).toHaveClass(/is-ok/);await expect(strip.getByRole('status')).toHaveCount(1);await expect(strip.getByRole('button')).toHaveText(['Abrir carpeta']);
 await expect(board.locator('.workshop-legend-count').first()).toHaveText(/^\d+ piezas?$/);expect(await axe(page)).toEqual([]);
 await expect(status).toContainText('En el portal elegí Melamina Jade de 19,05 mm, canto 1 CJ-SINT.');
 const single=join(info.outputDir,fileName),bytes=await readFile(single);
 expect([...bytes.subarray(0,3)]).not.toEqual([0xef,0xbb,0xbf]);expect(validate(single)).toEqual(ok);
 const lines=bytes.toString('utf8').split('\r\n');expect(lines.at(-1)).toBe('');
 const cells=lines.slice(0,-1).map(line=>line.split('\t'));expect(cells.every(c=>c.length===9&&c[4]==='0')).toBe(true);
 expect(cells.reduce((sum,c)=>sum+Number(c[0]),0)).toBe(3);expect(new Set(cells.map(c=>`${c[1]}×${c[2]}`))).toEqual(new Set(['609.6×406.4']));

 // Disco, refilado y giro se recuerdan en esta computadora: al volver a la sección siguen los elegidos.
 // 0.8.49: coma o punto; se aplica al salir del campo o con Enter, nunca a medio escribir.
 const kerf=cut.getByLabel('Disco (kerf) mm'),trim=cut.getByLabel('Refilado por lado mm'),stored=async()=>JSON.parse(await page.evaluate(()=>localStorage.getItem('planos-santo.maderera.corte.v1'))||'{}');
 await kerf.fill('4,4');await expect(settings).toContainText('disco 4 mm');expect(await stored()).toEqual({});
 await kerf.press('Enter');await expect(settings).toContainText('disco 4,4 mm');expect((await stored()).kerfMm).toBe(4.4);
 await kerf.fill('3.2');await trim.fill('15');await expect(kerf).toHaveValue('3,2');
 // Lo inválido vuelve al último valor válido con un mensaje corto y sin mover los campos.
 await trim.press('Enter');const box=await trim.boundingBox();await trim.fill('99');await trim.press('Tab');
 await expect(cut.getByRole('alert')).toHaveText('Refilado: entre 0 y 50 mm. Sigue en 15 mm.');await expect(trim).toHaveValue('15');expect(await trim.boundingBox()).toEqual(box);expect((await stored()).trimMm).toBe(15);
 await kerf.fill('');await kerf.press('Enter');await expect(cut.getByRole('alert')).toHaveText('Disco: entre 0 y 10 mm. Sigue en 3,2 mm.');await expect(kerf).toHaveValue('3,2');
 await kerf.fill('3,20');await expect(cut.getByRole('alert')).toHaveText('');await kerf.press('Enter');await expect(kerf).toHaveValue('3,2');
 await cut.getByRole('checkbox',{name:'Girar piezas en placas sin veta (rota 1)'}).check();
 await expect(cut.getByLabel('Disco (kerf) mm')).toHaveValue('3,2');
 expect(JSON.parse(await page.evaluate(()=>localStorage.getItem('planos-santo.maderera.corte.v1'))||'{}')).toEqual({kerfMm:3.2,trimMm:15,edgeExtraMm:30,allowRotate:true});
 await expect(settings).toContainText('General · disco 3,2 mm · refilado 15 mm · gira sin veta');
 // Al volver a la sección, los ajustes siguen abiertos (se recuerda en esta computadora) con los valores elegidos.
 await rail(page,'Inicio').click();await rail(page,'Maderera').click();
 await expect(page.getByRole('region',{name:'Optimización de placas'}).getByRole('button',{name:/^Ajustes de corte/})).toHaveAttribute('aria-expanded','true');
 await expect(page.getByRole('region',{name:'Optimización de placas'}).getByLabel('Disco (kerf) mm')).toHaveValue('3,2');
 await expect(page.getByRole('region',{name:'Optimización de placas'}).getByLabel('Refilado por lado mm')).toHaveValue('15');

 // «Exportar todos»: un TXT por placa en una carpeta nueva. Placa con veta: aunque se pida girar, rota 0.
 const again=page.getByRole('region',{name:'Optimización de placas'});
 await again.getByRole('button',{name:'Exportar todos los TXT…',exact:true}).click();
 await expect(again.getByRole('status').first()).toContainText('1 TXT guardado en la carpeta ');
 const folder=(await readdir(info.outputDir)).find(name=>/-maderera-\d{8}-\d{4}$/.test(name))!;expect(folder).toBeTruthy();
 await expect(again.getByRole('status').first()).toContainText(`1 TXT guardado en la carpeta ${folder}: ${fileName}.`);
 await expect(again.getByRole('group',{name:`Abrir ${folder}`}).getByRole('button')).toHaveText(['Abrir carpeta']);
 expect(await readdir(join(info.outputDir,folder))).toEqual([fileName]);
 const all=join(info.outputDir,folder,fileName);expect(validate(all)).toEqual(ok);expect(await readFile(all)).toEqual(bytes);
 // Ni pedido, ni perfil: nada se guardó en el modelo ni en los perfiles.
 expect(actions.filter(a=>/^order_|^maderera_profile/.test(a))).toEqual([]);
 expect(actions).toEqual(expect.arrayContaining(['maderera_boards','maderera_txt']));
});

test('maderera: una pieza que no entra en la medida útil avisa, una que no entra en la placa frena su TXT y las piezas sin placa se listan',async({page},info)=>{
 await boot(page,info.outputDir);const {board:sheet}=await library({lengthMm:620,widthMm:420,grain:false},true);
 const region=await openMaderera(page),optim=region.getByRole('region',{name:'Placas del proyecto'});
 // La pieza que lleva dos placas pintadas no va a ninguna placa: se lista con las placas que muestra (0.8.53, en la lista de materiales).
 await expect(region.getByRole('list',{name:'Piezas fuera de las placas'})).toHaveText('1 pieza muestra placas distintas: Base ajena (Melamina Jade / Placa gris). Pintalas con una sola.');
 await optim.getByRole('button',{name:/^Melamina Jade · 19,05 mm/}).click();
 // El detalle de un material muestra solo esa placa: cantos del proyecto y piezas fuera quedan en la lista.
 await expect(region.getByRole('list',{name:'Piezas fuera de las placas'})).toHaveCount(0);await expect(region.getByRole('region',{name:'Total de cantos del proyecto'})).toHaveCount(0);
 const board=optim.getByRole('region',{name:'Melamina Jade · 19,05 mm'});
 // 620 × 420 con 10 mm de refilado deja 600 × 400: la pieza de 609,6 × 406,4 entra en la placa pero no en la medida útil.
 await expect(board.getByRole('list',{name:'Avisos de Melamina Jade · 19,05 mm'})).toContainText('2 piezas no entran en la medida útil de 600 × 400 mm (después del refilado)');
 // 0.8.49: la cifra dice que faltan piezas (nunca un 0 solo), el neto es de lo ubicado y el aviso se repite al exportar.
 await expect(board.locator('.workshop-board-figures dd').first()).toContainText('0 + 2 piezas sin ubicar');await expect(board.locator('.workshop-board-figures dd').nth(1)).toContainText('0,000 m² netos');
 await board.getByRole('button',{name:'Exportar TXT de Melamina Jade · 19,05 mm',exact:true}).click();
 await expect(region.getByRole('status').first()).toContainText(/2 piezas\)\. Atención: 2 piezas sin ubicar \(.+\)\. Confirmá con la maderera cuántas placas comprar\./);
 await optim.getByRole('button',{name:'Volver a materiales'}).click();
 await expect(optim.locator('.workshop-project-totals dd').first()).toContainText('0 + 2 piezas sin ubicar');await expect(optim.getByRole('button',{name:/^Melamina Jade/})).toContainText('+ 2 piezas sin ubicar');
 await optim.getByRole('button',{name:/^Melamina Jade · 19,05 mm/}).click();
 // Con una placa más chica que la pieza, Ruby frena ese TXT y dice por qué; se puede ver la pieza en el modelo.
 const lib=await send('catalog_load') as Library,items=lib.catalog.items.map(item=>item.id===sheet.id?{...item,lengthMm:600,widthMm:400}:item);
 await send('catalog_save',{revision:lib.catalog.revision,items});
 await updateFromModel(page);
 const problems=board.getByRole('list',{name:'Problemas de Melamina Jade · 19,05 mm'});await expect(problems.locator(':scope > li')).toHaveCount(2);
 await expect(problems).toContainText('La pieza no entra en la placa: mide 609,6 × 406,4 mm y la placa es 600 × 400 mm.');
 await expect(board.getByRole('button',{name:'Exportar TXT de Melamina Jade · 19,05 mm',exact:true})).toBeDisabled();
 await expect(region.getByRole('button',{name:'Exportar todos los TXT…',exact:true})).toBeDisabled();
 await expect(board.getByText('No se puede exportar: resolvé los problemas de abajo.')).toBeVisible();
 await problems.getByRole('button',{name:/^Ver en el modelo/}).first().click();await expect(region.getByRole('status').first()).toHaveText('Pieza resaltada en SketchUp. Volvé a esta ventana para seguir.');
 expect(await axe(page)).toEqual([]);
 expect(actions.filter(a=>a==='maderera_txt')).toHaveLength(1);
});


test('0.8.49: el canto pintado sin vincular se nombra con sus piezas y su botón abre la ficha en Materiales',async({page},info)=>{
 await boot(page,info.outputDir);await library({});const region=await openMaderera(page);
 const card=region.getByRole('button',{name:/^Melamina Jade · 19,05 mm/});await expect(card).toContainText('«Canto secundario de prueba» en 3 piezas: van sin canto en el TXT.');
 await expect(region.getByText('en Piezas')).toHaveCount(0);
 await expect(region.getByRole('region',{name:'Total de cantos del proyecto'}).getByRole('button',{name:'Abrir en Materiales Canto secundario de prueba'})).toBeVisible();
 await card.click();const notes=region.getByRole('list',{name:'Avisos de Melamina Jade · 19,05 mm'});
 await expect(notes).toContainText(/«Canto secundario de prueba» no está vinculado a un canto de Materiales: 3 piezas \(.+\)\. Esos lados van sin canto en el TXT\./);
 expect(await axe(page)).toEqual([]);
 await notes.getByRole('button',{name:'Abrir en Materiales Canto secundario de prueba'}).click();
 await expect(page.getByRole('dialog').getByLabel('Nombre',{exact:false}).first()).toHaveValue('Canto secundario de prueba');
});

test('girar una placa sin veta revalida los botones y el TXT; volver a bloquear giro impide exportar',async({page},info)=>{
 await boot(page,info.outputDir);await library({lengthMm:500,widthMm:700,grain:false});
 const region=await openMaderera(page);
 // El doble mide 609,6 × 406,4: entra en 500 × 700 solamente girado. Para aislar este caso, el borrador
 // de ensayo tiene todas las piezas sin cantos (con cantos asimétricos Ruby debe seguir bloqueando).
 const {plan}=await send('order_plan') as {plan:{rows:Record<string,unknown>[]}};
 plan.rows.forEach(row=>Object.assign(row,{principalId:null,secondaryId:null,edgeMap:[0,0,0,0]}));
 await send('order_save',{plan});
 await updateFromModel(page);
 await region.getByRole('button',{name:/^Melamina Jade · 19,05 mm/}).click();
 const board=region.getByRole('region',{name:'Melamina Jade · 19,05 mm'});
 const button=board.getByRole('button',{name:'Exportar TXT de Melamina Jade · 19,05 mm',exact:true});
 const all=region.getByRole('button',{name:'Exportar todos los TXT…',exact:true});
 await region.getByRole('button',{name:/^Ajustes de corte/}).click();
 const rotate=region.getByRole('checkbox',{name:'Girar piezas en placas sin veta (rota 1)'});
 await expect(button).toBeDisabled();await expect(all).toBeDisabled();
 await expect(board.getByRole('list',{name:'Problemas de Melamina Jade · 19,05 mm'})).toContainText('no entra en la placa');
 await rotate.check();
 await expect(button).toBeEnabled();await expect(all).toBeEnabled();
 await expect(board.getByRole('list',{name:'Problemas de Melamina Jade · 19,05 mm'})).toHaveCount(0);
 expect(boardRotations.at(-1)).toBe(true);
 await button.click();await expect(region.getByRole('status').first()).toContainText('TXT guardado: Modelo sintético de nombres-Melamina Jade-19,05mm.txt (');
 const file=(await board.locator('.workshop-board-export small').textContent())!.replace(/^Archivo: /,'');
 const cells=(await readFile(join(info.outputDir,file),'utf8')).trim().split('\r\n').map(line=>line.split('\t'));
 expect(cells.every(row=>row.length===9&&row[4]==='1')).toBe(true);
 expect(validate(join(info.outputDir,file))).toEqual(ok);
 await rotate.uncheck();
 await expect(button).toBeDisabled();await expect(all).toBeDisabled();
 await expect(board.getByRole('list',{name:'Problemas de Melamina Jade · 19,05 mm'})).toContainText('no entra en la placa');
 expect(boardRotations.at(-1)).toBe(false);
});

test('Experto: ficha real, giro con canto asimétrico, compra +15 %, método persistido y regreso a General',async({page},info)=>{
 await boot(page,info.outputDir);const {edge}=await library({grain:false});
 const region=await openMaderera(page);await region.getByRole('button',{name:/^Ajustes de corte/}).click();const method=region.getByLabel('Método de optimización');await expect(method).toHaveValue('general');
 const cut=region.getByRole('group',{name:'Corte de la seccionadora'});await cut.getByLabel('Disco (kerf) mm').fill('3.2');await cut.getByLabel('Refilado por lado mm').fill('15');
 const data=await send('maderera_boards',{method:'general',rotate:false}) as {boards:{rowIds:string[]}[]};
 const {plan}=await send('order_plan') as {plan:{rows:Record<string,unknown>[]}};const included=new Set(data.boards[0].rowIds);
 plan.rows.forEach(row=>Object.assign(row,{include:included.has(String(row.id)),excludeReason:included.has(String(row.id))?'':'Fuera del ensayo',principalId:edge.id,secondaryId:null,edgeMap:[1,0,0,0]}));await send('order_save',{plan});await updateFromModel(page);
 const edges=region.getByRole('region',{name:'Total de cantos del proyecto'});await expect(edges.locator('tbody tr td').nth(2)).toHaveText('2 metros');
 // Sobrante por tira configurable: 100 mm × 3 tiras lleva la compra a 3 metros; se vuelve al sugerido.
 await cut.getByLabel('Sobrante de canto por tira mm').fill('100');await page.keyboard.press('Enter');await expect(edges.locator('tbody tr td').nth(2)).toHaveText('3 metros');await expect(edges).toContainText('+100 mm por tira');
 await cut.getByLabel('Sobrante de canto por tira mm').fill('30');await page.keyboard.press('Enter');await expect(edges.locator('tbody tr td').nth(2)).toHaveText('2 metros');
 await method.selectOption('experto');await expect(cut).toHaveCount(0);await expect(region.getByText('Valores fijos: lado mínimo 50 mm · giro automático sin veta.')).toBeVisible();
 await expect(region.getByRole('button',{name:/^Ajustes de corte/})).toContainText('Experto · disco 4,4 mm · refilado 10 mm total');
 await expect(edges.locator('tbody tr td').nth(2)).toHaveText('3 metros');await expect(edges).toContainText('Con sobrante: +15 %');
 const open=region.getByRole('button',{name:/^Melamina Jade · 19,05 mm/});await expect(open).toContainText('2.750 × 1.830 mm');await open.click();
 const board=region.getByRole('region',{name:'Melamina Jade · 19,05 mm',exact:true});await expect(board.getByRole('img')).toHaveCount(1);await expect(board).toContainText('Recorrido de sierra estimado');await expect(board.getByRole('img')).toHaveAttribute('aria-label',/2\.750 × 1\.830 mm/);
 // 0.8.44 (SAL-06): Experto refila 10 mm solo arriba y a la izquierda: la zona útil llega al borde final de la placa.
 const zone=board.locator('.workshop-sheet-usable');await expect(zone).toHaveAttribute('x','10');await expect(zone).toHaveAttribute('y','10');await expect(zone).toHaveAttribute('width','2740');await expect(zone).toHaveAttribute('height','1820');
 await expect(board).toContainText('Refilado 10 mm arriba e izquierda');
 await board.getByRole('button',{name:'Exportar TXT de Melamina Jade · 19,05 mm'}).click();await expect(region.getByRole('status').first()).toContainText('TXT guardado: Modelo sintético de nombres-Melamina Jade-19,05mm.txt (');
 const file=(await board.locator('.workshop-board-export small').textContent())!.replace(/^Archivo: /,'');const rows=(await readFile(join(info.outputDir,file),'utf8')).trim().split('\r\n').map(row=>row.split('\t'));expect(rows.every(row=>row.length===9&&row[4]==='1')).toBe(true);expect(validate(join(info.outputDir,file))).toEqual(ok);
 expect(rows.every(row=>row.slice(5).filter(value=>value==='1').length===1)).toBe(true);
 expect(await axe(page)).toEqual([]);await page.screenshot({path:info.outputPath('experto-detalle-SINTETICO.png'),fullPage:true});
 await rail(page,'Inicio').click();await rail(page,'Maderera').click();await expect(method).toHaveValue('experto');await expect(cut).toHaveCount(0);
 await method.selectOption('general');await expect(cut.getByLabel('Disco (kerf) mm')).toHaveValue('3,2');await expect(cut.getByLabel('Refilado por lado mm')).toHaveValue('15');await expect(cut.getByRole('checkbox',{name:'Girar piezas en placas sin veta (rota 1)'})).not.toBeChecked();await expect(edges.locator('tbody tr td').nth(2)).toHaveText('2 metros');
 await region.getByRole('button',{name:/^Melamina Jade · 19,05 mm/}).click();await board.getByRole('button',{name:'Exportar TXT de Melamina Jade · 19,05 mm'}).click();await expect(region.getByRole('status').first()).toContainText('TXT guardado: Modelo sintético de nombres-Melamina Jade-19,05mm.txt (');const general=(await readFile(join(info.outputDir,file),'utf8')).trim().split('\r\n').map(row=>row.split('\t'));expect(general.every(row=>row[4]==='0')).toBe(true);
});

test('Piezas abre directamente la optimización del material y espesor y permite ampliar el plano',async({page},info)=>{
 await boot(page,info.outputDir);await library({});await openMaderera(page);
 await rail(page,'Piezas').click();
 await page.getByRole('button',{name:/Ver optimización de Melamina Jade/}).click();
 const region=page.getByRole('region',{name:'Optimización de placas'});
 await expect(region.getByRole('region',{name:'Melamina Jade · 19,05 mm',exact:true})).toBeVisible();
 await region.getByLabel('Ampliación del diagrama').selectOption('1.5');
 await expect(region.locator('.workshop-sheets')).toHaveAttribute('style',/150%/);
 await region.getByLabel('Ampliación del diagrama').selectOption('1');
 expect(await axe(page)).toEqual([]);
 await page.screenshot({path:info.outputPath('maderera-0825.png'),fullPage:true});
});

test('con la guía sin guardar, Maderera optimiza igual y el TXT usa los nombres que muestra la ventana',async({page},info)=>{
 await boot(page,info.outputDir);await library({});
 // Guías generadas y sin guardar: antes Ruby frenaba con «Guardá los cambios de la guía antes de leer las placas de Maderera».
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 await expect(page.getByRole('button',{name:'Guardar guía',exact:true})).toBeEnabled();
 // 0.8.42 (FUN-01): un nombre cambiado sin guardar llega al TXT, como al PDF.
 await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral de la ventana');
 await rail(page,'Maderera').click();
 const region=page.getByRole('region',{name:'Optimización de placas'});
 await expect(region.getByRole('list',{name:'Materiales y espesores del proyecto'})).toBeVisible();
 await expect(page.getByText('Guardá los cambios de la guía antes de leer las placas de Maderera.')).toHaveCount(0);
 await expect(region.getByText('La guía tiene cambios sin guardar',{exact:false})).toHaveCount(0);
 const optim=region.getByRole('region',{name:'Placas del proyecto'});
 await optim.getByRole('button',{name:/^Melamina Jade · 19,05 mm/}).click();
 const board=optim.getByRole('region',{name:'Melamina Jade · 19,05 mm'});
 await expect(board.getByRole('img',{name:/^Placa 1 de 1: 3 piezas/})).toBeVisible();
 const fileName=(await board.locator('.workshop-board-export small').textContent())!.replace(/^Archivo: /,'');
 await board.getByRole('button',{name:'Exportar TXT de Melamina Jade · 19,05 mm',exact:true}).click();
 const status=region.getByRole('status').first();
 await expect(status).toContainText(`TXT guardado: ${fileName} (3 piezas).`);
 await expect(status).not.toContainText('última guía guardada');
 expect(validate(join(info.outputDir,fileName))).toEqual(ok);
 expect(readFileSync(join(info.outputDir,fileName),'utf8').split('\r\n').map(line=>line.split('\t')[3])).toContain('Lateral de la ventana');
 expect(await axe(page)).toEqual([]);
 // El pedido viejo, que escribe su borrador en el modelo, sigue pidiendo guardar la guía.
 const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action:'order_plan',data:{}}));
 expect(reply.error).toContain('Guardá los cambios de la guía antes de leer las placas de Maderera.');
});

test('0.8.51: cada dato una vez, un botón principal por vista y la tabla de cantos entera a 440 px',async({page},info)=>{
 await boot(page,info.outputDir);const {edge}=await library({},true);
 const lib=await send('catalog_load') as Library;lib.catalog.items.find(item=>item.id===edge.id)!.widthsMm=[22,45];await send('catalog_save',{revision:lib.catalog.revision,items:lib.catalog.items});
 const region=await openMaderera(page),optim=region.getByRole('region',{name:'Placas del proyecto'});
 // El método se lee en «Ajustes de corte» y en ningún otro lado; el título queda para lectores de pantalla.
 expect((await region.innerText()).match(/General/g)).toHaveLength(1);
 await expect(optim.getByRole('heading',{name:'Placas del proyecto'})).toHaveClass(/workshop-sr-only/);
 await expect(region.locator('.workshop-project-totals')).not.toContainText('materiales y espesores');
 // Canto: nombre y SKU una vez, en el mismo renglón.
 const edges=region.getByRole('region',{name:'Total de cantos del proyecto'});
 expect((await edges.innerText()).match(/CJ-SINT/g)).toHaveLength(1);
 await expect(edges.getByRole('rowheader').first()).toHaveText('Canto Jade CJ-SINT');await expect(edges.getByRole('rowheader').nth(1)).toHaveText('22 mm');
 await expect(region.locator('.workshop-primary')).toHaveText(['Exportar todos los TXT…']);
 await optim.getByRole('button',{name:/^Melamina Jade · 19,05 mm/}).click();
 await expect(region.locator('.workshop-primary')).toHaveText(['Exportar TXT…']);await expect(region.getByRole('button',{name:'Exportar todos los TXT…'})).toBeEnabled();
 await region.getByRole('button',{name:'Volver a materiales'}).click();await expect(region.locator('.workshop-primary')).toHaveText(['Exportar todos los TXT…']);
 // A 440 px la tabla de cantos no se corre de costado.
 await page.setViewportSize({width:440,height:760});
 await expect.poll(()=>region.evaluate(section=>[...section.querySelectorAll('*')].filter(item=>item.getClientRects().length&&(item.getBoundingClientRect().right>innerWidth+1||item.matches('.material-review-table')&&item.scrollWidth>item.clientWidth+1)).map(item=>`${item.tagName} ${item.className} ${item.textContent!.slice(0,60)}`))).toEqual([]);
 expect(await axe(page)).toEqual([]);await page.screenshot({path:info.outputPath('maderera-0851-440-SINTETICO.png'),fullPage:true});
});
