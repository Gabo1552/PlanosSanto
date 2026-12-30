import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,readdir,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {updateFromModel} from './fixtures/modules';

// 0.8.50 · Piezas y Maderera: «Está bien», pieza que entra girada, CSV sin piezas borradas y con los herrajes de lo que
// lleva, y Maderera que se actualiza sin cerrar el material abierto. Controlador Ruby real con dobles sintéticos de la API
// (names_bridge_driver.rb): no es SketchUp nativo ni un modelo de cliente.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};type Item=Record<string,unknown>&{id:string};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(r:Reply)=>void>,calls:string[],errors:string[],scanFails=false;
function native(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);
 if(child.stdin.writableEnded||(scanFails&&(msg.action==='scan'||msg.action==='cutlist'))){done({version:1,id:msg.id,result:null,error:'No se pudo leer el modelo (prueba).'});return;}
 pending.set(msg.id,done);child.stdin.write(message+'\n');});}
async function send(action:string,data:unknown={}){const reply=await native(JSON.stringify({version:1,id:randomUUID(),action,data}));expect(reply.error).toBeNull();return reply.result;}
const count=(action:string)=>calls.filter(call=>call===action).length;
async function boot(page:Page,folder:string,mode:string){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];scanFails=false;
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,mode],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply,done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
 await page.exposeFunction('piezasRequest',(raw:string)=>{calls.push(JSON.parse(raw).action);return native(raw);});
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
/** Las dos medidas pedidas del diálogo: 1536 × 864 y 1100 × 700. */
async function shots(page:Page,name:string,path:(file:string)=>string){
 const size=page.viewportSize()!;for(const [width,height] of [[1536,864],[1100,700]]){await page.setViewportSize({width,height});await page.screenshot({path:path(`${name}-${width}-SINTETICO.png`)});}
 await page.setViewportSize(size);
}

test('Piezas: «Está bien» deja fija la veta dudosa en una operación y cada fila muestra solo los botones que sirven',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-grain');await library({});
 await rail(page,'Piezas').click();const view=page.locator('section.cutlist'),row=view.locator('.cutlist-table tr[data-piece-id="1/11"]:not([data-side])').first();
 // En una fila automática sin dudas solo sirve girar. Después el mueble se acuesta en SketchUp y la ventana se entera.
 await expect(row.locator('.cutlist-grain-tools button')).toHaveText(['Girar veta 90°']);await send('__lay_furniture');await invalidate(page);
 await expect(row.locator('.cutlist-grain-review')).toContainText('El mueble está acostado');
 await expect(row.locator('.cutlist-grain-tools button')).toHaveText(['Está bien','Girar veta 90°']);
 const sizes=await row.locator('td.num').allTextContents(),before=(await send('__names_inspect') as {operations:unknown[][]}).operations.length;
 await row.scrollIntoViewIfNeeded();await shots(page,'veta-dudosa',file=>info.outputPath(file));
 await row.getByRole('button',{name:'Está bien la veta: Lateral - Blanco',exact:true}).click();
 await expect(view.locator('.cutlist-notice')).toHaveText('Veta confirmada en 1 pieza. Ctrl+Z en SketchUp lo deshace.');
 await expect(row.locator('.cutlist-grain-review')).toHaveCount(0);await expect(row.locator('.cutlist-grain-cell')).toContainText('manual');
 // La veta que tenía, sin tocar medidas; con la veta a mano, volver a automática ya sirve.
 expect(await row.locator('td.num').allTextContents()).toEqual(sizes);
 await expect(row.locator('.cutlist-grain-tools button')).toHaveText(['Girar veta 90°','Veta automática']);
 expect((await send('__names_inspect') as {operations:unknown[][]}).operations.slice(before).filter(o=>o[0]==='start').map(o=>o[1])).toEqual(['Confirmar veta Planos Santo']);
 // Una fila sin dudas y automática: solo girar.
 await expect(view.locator('.cutlist-table tr').filter({hasText:'Base ajena'}).locator('.cutlist-grain-tools button').first()).toHaveText('Girar veta 90°');
 await expect(view.locator('.cutlist-table tr').filter({hasText:'Base ajena'}).locator('.cutlist-grain-tools button')).toHaveCount(1);
 expect(await axe(page)).toEqual([]);
 const axis=async()=>(await send('__grain_inspect') as Record<string,{axis:number|null}>)['11'].axis;
 expect(await axis()).not.toBeNull();await send('__names_undo');expect(await axis()).toBeNull();
});

test('una pieza que solo entra girada: lo dicen Piezas y Maderera, el botón lleva a la fila y girarla destraba el TXT',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-grain');await library({lengthMm:500});
 await rail(page,'Maderera').click();
 const optim=page.getByRole('region',{name:'Placas del proyecto'});await optim.getByRole('button',{name:/^Roble Jade · 19,05 mm/}).click();
 const problems=optim.getByRole('list',{name:'Problemas de Roble Jade · 19,05 mm'}),row=page.locator('.cutlist-table tr[data-piece-id="1/11"]:not([data-side])').first();
 const problem=problems.locator(':scope > li').filter({hasText:'Lateral - Blanco'});
 await expect(problem).toContainText('La pieza no entra en la placa: mide 609,6 × 406,4 mm y la placa es 500 × 1.830 mm. Girada sí entra: girá la veta en Piezas.');
 // Lo que ya está como problema no se repite como aviso de «no entran en la medida útil».
 await expect(optim.locator('.workshop-optim-warnings').getByText(/no entran? en la medida útil/)).toHaveCount(0);
 const exportTxt=optim.getByRole('button',{name:'Exportar TXT de Roble Jade · 19,05 mm',exact:true});await expect(exportTxt).toBeDisabled();
 await problem.scrollIntoViewIfNeeded();await shots(page,'maderera-girada-entra',file=>info.outputPath(file));expect(await axe(page)).toEqual([]);
 await problem.getByRole('button',{name:/^Girar la veta en Piezas/}).click();
 await expect(rail(page,'Piezas')).toHaveAttribute('aria-current','page');
 await expect(row).toBeInViewport();await expect(row.locator('.cutlist-row-button').first()).toBeFocused();
 await expect(row.locator('.cutlist-grain-turn')).toHaveText('No entra en la placa con la veta así. Girada sí entra.');
 // Nunca gira sola.
 expect(count('piece_grain')).toBe(0);await shots(page,'piezas-girada-entra',file=>info.outputPath(file));expect(await axe(page)).toEqual([]);
 for(const button of await page.locator('.cutlist-table').getByRole('button',{name:/^Girar veta 90°/}).evaluateAll(list=>list.map(item=>item.getAttribute('aria-label')!))){
  await page.getByRole('button',{name:button,exact:true}).first().click();await expect(page.locator('.cutlist-notice')).toHaveText(/^Veta girada 90°/);await expect(page.locator('.cutlist-grain-status')).toHaveCount(0);
 }
 await expect(page.locator('.cutlist-grain-turn')).toHaveCount(0);
 await rail(page,'Maderera').click();await optim.getByRole('button',{name:/^Roble Jade · 19,05 mm/}).click();
 await expect(problems).toHaveCount(0);await expect(exportTxt).toBeEnabled();
});

// 0.8.56 (cambio a propósito): en vez de «quedó viejo», Maderera dice qué cambió desde el TXT, y «Igual…» cuando nada cambió.
const EQUAL=/^Igual al TXT del \d\d\/\d\d\.$/,changedText=(what:string)=>new RegExp(`^Cambió desde el TXT del \\d\\d/\\d\\d: ${what}\\.$`);
test('Maderera se actualiza sola sin cerrar el material ni borrar «TXT guardado», y dice qué cambió desde el TXT',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');const {gray}=await library({});
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await page.getByRole('button',{name:'Guardar guía',exact:true}).click();
 await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 await rail(page,'Maderera').click();
 const region=page.getByRole('region',{name:'Optimización de placas'}),optim=region.getByRole('region',{name:'Placas del proyecto'}),since=region.locator('.sent-changes'),line=since.locator('strong').first();
 await optim.getByRole('button',{name:/^Roble Jade · 19,05 mm/}).click();
 const board=optim.getByRole('region',{name:'Roble Jade · 19,05 mm'}),status=region.getByRole('status').filter({hasText:'TXT guardado'}),folder=region.getByRole('button',{name:'Abrir carpeta',exact:true});
 await board.getByRole('button',{name:'Exportar TXT de Roble Jade · 19,05 mm',exact:true}).click();
 await expect(status).toBeVisible();await expect(folder).toBeVisible();
 // El modelo avisó un cambio que no toca las piezas: todo sigue igual.
 let reads=count('maderera_boards');await invalidate(page);await expect.poll(()=>count('maderera_boards')).toBeGreaterThan(reads);
 await expect(region.locator('.workshop-loading')).toHaveCount(0);
 await expect(board).toBeVisible();await expect(status).toBeVisible();await expect(folder).toBeVisible();await expect(line).toHaveText(EQUAL);await expect(since.getByRole('button')).toHaveCount(0);
 // Se borra una pieza de esa placa: sigue abierta, el aviso y la carpeta siguen, y se dice qué falta de ese TXT.
 await send('__names_remove_piece',{persistentId:12});reads=count('maderera_boards');await invalidate(page);await expect.poll(()=>count('maderera_boards')).toBeGreaterThan(reads);
 await expect(line).toHaveText(changedText('1 sacada'));
 await expect(board).toBeVisible();await expect(folder).toBeVisible();
 await shots(page,'maderera-txt-viejo',file=>info.outputPath(file));expect(await axe(page)).toEqual([]);
 // Al exportar de nuevo vuelve a estar igual.
 await board.getByRole('button',{name:'Exportar TXT de Roble Jade · 19,05 mm',exact:true}).click();await expect.poll(()=>count('maderera_txt')).toBe(2);await expect(line).toHaveText(EQUAL);
 // Sin piezas de ese material se vuelve a la lista y se dice.
 await send('__bind_material',{materialName:'Jade synthetic',catalogId:gray.id});reads=count('maderera_boards');await invalidate(page);await expect.poll(()=>count('maderera_boards')).toBeGreaterThan(reads);
 await expect(optim.getByText('Roble Jade · 19,05 mm ya no tiene piezas en el proyecto.')).toBeVisible();await expect(board).toHaveCount(0);
 await expect(line).toHaveText(changedText('\\d+ pas(ó|aron) a otra placa'));await since.getByRole('button',{name:'Ver qué cambió'}).click();await expect(since.getByRole('table')).toContainText('Pasó a Placa gris · 19,05 mm');
});

test('0.8.52 y 0.8.56: los cambios desde el TXT siguen al ir a otra sección, volver y analizar de nuevo; un nombre no alarma',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');await library({});
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await page.getByRole('button',{name:'Guardar guía',exact:true}).click();
 await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 const region=page.getByRole('region',{name:'Optimización de placas'}),optim=region.getByRole('region',{name:'Placas del proyecto'}),since=region.locator('.sent-changes'),line=since.locator('strong').first();
 const board=optim.getByRole('button',{name:/^Roble Jade · 19,05 mm/}),removed=changedText('1 sacada');
 // Va a otra sección y vuelve: Maderera ya leyó las placas cuando están en la lista.
 const visit=async(name:string)=>{await rail(page,name).click();await expect(rail(page,name)).toHaveAttribute('aria-current','page');};
 const back=async()=>{await visit('Maderera');await expect(board).toBeVisible();await expect(region.locator('.workshop-live')).not.toHaveClass(/workshop-busy/);};
 await back();await board.click();await optim.getByRole('button',{name:'Exportar TXT de Roble Jade · 19,05 mm',exact:true}).click();
 await expect(region.getByRole('status').filter({hasText:'TXT guardado'})).toBeVisible();
 // Ida y vuelta sin cambios: no hay falsa alarma.
 await visit('Muebles');await back();await expect(line).toHaveText(EQUAL);
 // Un nombre cambiado en Muebles no cambia el pedido: se dice aparte, sin alarma, y deja de decirse si vuelve el exportado.
 const name=page.getByLabel('Nombre P01',{exact:true});await visit('Muebles');const before=await name.inputValue();await name.fill('Lateral cambiado');await back();await expect(line).toHaveText(EQUAL);await expect(since).toContainText('1 nombre o código cambió: no cambia el pedido.');
 await visit('Muebles');await name.fill(before);await back();await expect(line).toHaveText(EQUAL);await expect(since).not.toContainText('no cambia el pedido');
 // La veta de la ficha decide si se puede girar: exportado con veta y ahora sin veta, avisa.
 const grain=async(value:boolean)=>{const {catalog}=await send('catalog_load') as {catalog:{revision:number;items:Item[]}};await send('catalog_save',{revision:catalog.revision,items:catalog.items.map(item=>item.name==='Roble Jade'?{...item,grain:value}:item)});};
 await visit('Muebles');await grain(false);await back();await expect(line).toHaveText(changedText('la veta de Roble Jade · 19,05 mm'));await visit('Muebles');await grain(true);await back();await expect(line).toHaveText(EQUAL);
 // Se borra una pieza en SketchUp con la ventana en Muebles.
 await visit('Muebles');const reads=count('generate');await send('__names_remove_piece',{persistentId:12});await invalidate(page);await expect.poll(()=>count('generate')).toBeGreaterThan(reads);await expect(page.locator('.ux-busy')).toHaveCount(0);
 await back();await expect(line).toHaveText(removed);
 const size=page.viewportSize()!;await page.setViewportSize({width:1100,height:700});await line.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('maderera-txt-viejo-al-volver-1100-SINTETICO.png')});await page.setViewportSize(size);
 await visit('Piezas');await back();await expect(line).toHaveText(removed);
 // Mirar otro modelo y volver no lo borra; volver a analizar el mismo archivo tampoco (otro archivo: cambios-txt-0856.spec.ts).
 const context=(detail:Record<string,unknown>)=>page.evaluate(value=>window.dispatchEvent(new CustomEvent('planos-santo-smart-paint',{detail:value})),detail);
 await visit('Muebles');await context({active:false,contextChanged:true,error:'Cambió el modelo activo.'});await expect(page.getByText('Modelo cambiado',{exact:true})).toBeVisible();
 await context({active:false,contextChanged:false,contextRestored:true});await expect(page.getByText('Modelo cambiado',{exact:true})).toHaveCount(0);
 await back();await expect(line).toHaveText(removed);
 await visit('Muebles');await context({active:false,contextChanged:true,error:'Cambió el modelo activo.'});
 const scans=count('scan');await updateFromModel(page);
 await page.getByRole('button',{name:'Descartar y actualizar',exact:true}).click();
 await expect.poll(()=>count('scan')).toBeGreaterThan(scans);await expect(page.locator('.ux-busy')).toHaveCount(0);
 await back();await expect(line).toHaveText(removed);
 // Nada en el almacenamiento del navegador.
 expect(await page.evaluate(()=>JSON.stringify({...localStorage}))).not.toContain('Roble Jade');
});

test('Maderera: una ficha incompleta se dice una vez y el botón abre esa ficha en Materiales',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');const {board:sheet}=await library({name:'Roble Ártico',supplier:'Prueba',grain:null});
 await rail(page,'Maderera').click();const optim=page.getByRole('region',{name:'Placas del proyecto'});
 await optim.getByRole('button',{name:/^Roble Ártico · 19,05 mm/}).click();
 const fichas=optim.getByRole('list',{name:'Fichas incompletas de Roble Ártico · 19,05 mm'});
 await expect(fichas.locator('li')).toHaveCount(1);await expect(fichas).toContainText(/^Completá la ficha de la placa «Roble Ártico»: falta .*veta\. Frena a \d+ piezas?\./);
 await expect(optim.getByRole('list',{name:'Problemas de Roble Ártico · 19,05 mm'})).toHaveCount(0);
 await shots(page,'maderera-ficha',file=>info.outputPath(file));expect(await axe(page)).toEqual([]);
 await fichas.getByRole('button',{name:'Completar la ficha de Roble Ártico',exact:true}).click();
 await expect(rail(page,'Materiales')).toHaveAttribute('aria-current','page');await expect(page.getByRole('textbox',{name:'SKU',exact:true})).toHaveValue(String(sheet.sku));
});

test('Piezas: el CSV lleva los herrajes de las piezas que incluye y no sale con un listado sin releer',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist-hardware');await rail(page,'Piezas').click();
 const view=page.locator('section.cutlist'),csvButton=view.getByRole('button',{name:'Exportar CSV',exact:true}),search=view.getByRole('searchbox');
 // Sin el temporal («.planos-santo-…») que existe un instante mientras se guarda.
 const files=async()=>(await readdir(info.outputDir)).filter(name=>name.endsWith('.csv')&&!name.startsWith('.')),rows=async()=>(await readFile(info.outputPath((await files())[0]))).toString('utf8').split('\r\n').filter(line=>line.startsWith('Herraje'));
 await expect(csvButton).toBeEnabled();await search.fill('Lateral');await csvButton.click();
 await expect.poll(()=>count('cutlist_csv')).toBe(1);await expect(view.locator('.cutlist-notice')).toBeVisible();expect(await rows()).toEqual([]);
 await search.fill('Puerta');await csvButton.click();await expect.poll(()=>count('cutlist_csv')).toBe(2);await expect.poll(async()=>(await rows()).length).toBeGreaterThan(0);
 await search.fill('zzz');await expect(csvButton).toBeDisabled();await search.fill('');await expect(csvButton).toBeEnabled();
 // El CSV de una sección avisa en esa sección, a la vista.
 const group=view.locator('section.cutlist-group').last();await group.getByRole('button',{name:/^Más acciones de /}).click();await group.getByRole('menuitem',{name:'Exportar CSV de esta sección',exact:true}).click();
 await expect(group.locator('.cutlist-notice')).toBeInViewport();await expect(group.getByRole('button',{name:'Abrir carpeta',exact:true})).toBeVisible();await expect(view.locator('.cutlist-notice')).toHaveCount(1);
 await shots(page,'piezas-csv-seccion',file=>info.outputPath(file));
 // En una ventana angosta el resumen se desplaza dentro de su recuadro, sin ensanchar la sección.
 const wide=page.viewportSize()!;await page.setViewportSize({width:440,height:760});
 await expect.poll(()=>view.evaluate(section=>{const right=section.getBoundingClientRect().right;return [...section.querySelectorAll('.cutlist-summary,.cutlist-table-wrap')].every(item=>item.getBoundingClientRect().right<=right+1);})).toBe(true);
 await page.screenshot({path:info.outputPath('piezas-440-SINTETICO.png')});await page.setViewportSize(wide);
 // El mueble elegido sigue al volver de otra sección.
 await view.getByLabel('Mueble').selectOption({label:'Otro mueble'});await rail(page,'Maderera').click();await expect(rail(page,'Maderera')).toHaveAttribute('aria-current','page');
 await rail(page,'Piezas').click();await expect(view.getByLabel('Mueble').locator('option:checked')).toHaveText('Otro mueble');
 await view.getByLabel('Mueble').selectOption({label:'Todos los muebles'});
 // Pieza borrada sin que la ventana se haya enterado: SketchUp lo detecta y no se guarda nada.
 const written=count('cutlist_csv');await expect(csvButton).toBeEnabled();await send('__names_remove_piece',{persistentId:12});await csvButton.click();
 await expect.poll(()=>count('cutlist_csv')).toBe(written+1);await expect(view.getByRole('alert').first()).toBeVisible();await expect(view.locator('.cutlist-notice')).toHaveCount(0);
 // Si releer falla, el CSV queda apagado hasta que el listado sea el del modelo.
 scanFails=true;await updateFromModel(page);await expect(page.getByRole('alert').first()).toContainText('No se pudo leer el modelo (prueba).');await expect(csvButton).toBeDisabled();
 // 0.8.52: tampoco se imprime un listado viejo.
 await view.getByRole('button',{name:'Más',exact:true}).click();await expect(view.getByRole('menuitem',{name:'Imprimir',exact:true})).toBeDisabled();await page.keyboard.press('Escape');
 scanFails=false;await invalidate(page);await expect(csvButton).toBeEnabled();
});
