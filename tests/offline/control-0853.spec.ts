import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,readdir,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {listLeftOpen} from './fixtures/modules';

// 0.8.53 · Que no falte ninguna pieza: muebles del modelo fuera de la guía, un mueble que desaparece y vuelve, y la cuenta
// de piezas de Maderera. UI empaquetada + controlador Ruby real con un modelo sintético: NO es SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
type Item=Record<string,unknown>&{id:string};type Library={catalog:{revision:number;items:Item[]}};
type Guide={selection:string[];furniture:{id:string;pieces:{name:string}[]}[]};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],calls:string[],ids:Record<string,string>,sheetFails=false;
function raw(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);if(child.stdin.writableEnded){done({version:1,id:msg.id,result:null,error:'Driver cerrado.'});return;}calls.push(msg.action);
 if(sheetFails&&msg.action==='order_references_partial'){done({version:1,id:msg.id,result:null,error:'Falta vincular una placa.'});return;}
 pending.set(msg.id,done);child.stdin.write(message+'\n');});}
const send=async<T=unknown>(action:string,data:unknown={})=>{const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action,data}));if(reply.error)throw Error(reply.error);return reply.result as T;};
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const idle=(page:Page)=>expect(page.locator('.ux-busy')).toHaveCount(0);
/** Un cambio hecho en SketchUp: la ventana se entera y se actualiza sola. */
async function inModel(page:Page,action:string,data:unknown={}){const result=await send(action,data);await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));return result;}
async function boot(page:Page,folder:string,model:'uno'|'tres'|'cuarenta',library=true){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];sheetFails=false;
 child=spawn(ruby,['sketchup_offline/test/control_bridge_driver.rb',folder,model],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply;pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 if(library){
  await send('scan');
  const defs:[string,string,Record<string,unknown>][]=[['Blanco 18','sheet',{sku:'BLA-18',thicknessMm:18,widthMm:1830,lengthMm:2600,grain:false}],['Roble 18','sheet',{sku:'ROB-18',thicknessMm:18,widthMm:1830,lengthMm:2600,grain:false}],['Fondo 3','sheet',{sku:'FON-3',thicknessMm:3,widthMm:1830,lengthMm:2600,grain:false}],['Canto Blanco','edge',{sku:'CBL-22',thicknessMm:.45,widthMm:22}]];
  let lib:Library|undefined;for(const [name,kind] of defs)lib=await send<Library>('catalog_add',{revision:lib?.catalog.revision??0,item:{name,kind}});
  const items=lib!.catalog.items;defs.forEach(([,,patch],i)=>Object.assign(items[i],patch,{supplier:'Prueba'}));
  await send('catalog_save',{revision:lib!.catalog.revision,items});for(const [i,[name]] of defs.entries())await send('__bind',{name,catalogId:items[i].id});
 }
 ids=await send<Record<string,string>>('__ids');
 await page.exposeFunction('nativeRequest53',raw);
 await page.addInitScript({content:'window.sketchup={request(raw){window.nativeRequest53(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
}
/** Muebles con las guías de todos los muebles del modelo. */
async function generate(page:Page){await page.getByRole('button',{name:/^Generar guías? /}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();await idle(page);}
const missing=(page:Page)=>page.getByRole('status',{name:'Fuera de la guía'});
const tabs=(page:Page)=>page.getByRole('navigation',{name:'Guías por mueble'}).getByRole('button');
const control=(page:Page)=>page.locator('.piece-control');
const axe=async(page:Page,scope:string)=>(await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include(scope).analyze()).violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`);
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('un mueble nuevo en el modelo se dice en Maderera, Piezas, Herrajes y Planos, y se suma sin perder lo editado',async({page},info)=>{
 await boot(page,info.outputDir,'uno');await rail(page,'Muebles').click();await generate(page);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Costado editado');await page.getByLabel('Nombre P01',{exact:true}).blur();
 await inModel(page,'__copy',{name:'Bajo M02'});
 for(const name of ['Planos A4','Piezas','Herrajes','Maderera']){await rail(page,name).click();await expect(missing(page)).toContainText('Falta 1 mueble del modelo: Bajo M02 (7 piezas).');}
 // Lo mismo se cuenta en Maderera: 7 en el TXT y las 7 del nuevo afuera.
 await expect(control(page)).toContainText('14 piezas en el modelo: 7 en el TXT y 7 afuera.');expect(await axe(page,'#module-content')).toEqual([]);
 await missing(page).getByRole('button',{name:'Sumarlo',exact:true}).click();
 await expect(page.getByText('«Bajo M02» se sumó a la guía.',{exact:true})).toBeVisible();await expect(missing(page)).toHaveCount(0);
 await expect(control(page)).toHaveText('14 piezas en el modelo, las 14 en el TXT.');await expect(page.getByRole('heading',{level:1,name:'Maderera',exact:true})).toBeVisible();
 await rail(page,'Muebles').click();await expect(tabs(page)).toHaveCount(2);await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Costado editado');
});

test('«Dejar afuera» saca el aviso, pero el control de Maderera los sigue contando; otro mueble nuevo vuelve a avisar',async({page},info)=>{
 await boot(page,info.outputDir,'tres');await rail(page,'Muebles').click();await generate(page);
 // Los tres muebles están: queda la pieza suelta, que no se suma como mueble.
 await rail(page,'Piezas').click();await expect(missing(page)).toContainText('Hay 1 pieza suelta fuera de los muebles: Regla suelta.');await expect(missing(page).getByRole('button',{name:/^Sumarl/})).toHaveCount(0);
 await missing(page).getByRole('button',{name:'Dejar afuera'}).click();await expect(missing(page)).toHaveCount(0);
 await rail(page,'Herrajes').click();await expect(missing(page)).toHaveCount(0);
 await rail(page,'Maderera').click();await expect(missing(page)).toHaveCount(0);await expect(control(page)).toContainText('15 piezas en el modelo: 9 en el TXT y 6 afuera.');
 await inModel(page,'__copy',{name:'Bajo M04'});await expect(missing(page)).toContainText('Falta 1 mueble del modelo: Bajo M04 (7 piezas).');await expect(missing(page)).not.toContainText('Regla');
 await expect(control(page)).toContainText('22 piezas en el modelo: 9 en el TXT y 13 afuera.');
});

test('Maderera: la cuenta cierra, la lista dice por qué y la exportación lo repite',async({page},info)=>{
 await boot(page,info.outputDir,'tres');await rail(page,'Muebles').click();await generate(page);
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 await rail(page,'Maderera').click();
 // Bajo 7, Alacena 3, Torre 4 y una regla suelta = 15. En el TXT: 4+3+1 blancas y 1 fondo = 9.
 await expect(control(page)).toContainText('15 piezas en el modelo: 9 en el TXT y 6 afuera.');await expect(page.getByRole('table').filter({hasText:'Motivo'})).toHaveCount(0);
 await control(page).getByRole('button',{name:'Ver cuáles'}).click();
 const rows=await control(page).locator('tbody tr').evaluateAll(list=>list.map(row=>[...row.children].map(cell=>cell.textContent?.trim()).slice(1).join(' | ')));
 expect(rows.sort()).toEqual(['Bajo M01 | Otra pieza frena el TXT de su placa','Bajo M01 | Otra pieza frena el TXT de su placa','Torre M03 | No entra en la placa','Torre M03 | No rectangular','Torre M03 | Sin placa','— | Pieza suelta'].sort());
 expect(await axe(page,'.ux-order-content')).toEqual([]);await control(page).getByRole('button',{name:'Ocultar la lista'}).click();
 // Una placa lista no dice «TXT listo» a secas si en la obra hay una pieza sin placa.
 await expect(page.getByRole('list',{name:'Materiales y espesores del proyecto'}).getByText('TXT listo · 1 pieza sin placa',{exact:true})).toHaveCount(2);
 await expect(page.getByText('TXT listo',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Exportar todos los TXT…'}).click();
 await expect(page.locator('.workshop-live')).toContainText('Faltan 6 piezas: no van en ningún TXT.');await expect(page.getByRole('alertdialog')).toHaveCount(0);
 const texts=await Promise.all((await readdir(info.outputDir,{recursive:true})).filter(name=>String(name).endsWith('.txt')).map(name=>readFile(resolve(info.outputDir,String(name)),'utf8')));expect(texts).toHaveLength(2);
 await page.getByRole('button',{name:'Ver qué falta',exact:true}).click();await expect(control(page).getByRole('button',{name:'Ocultar la lista'})).toBeFocused();await expect(control(page).locator('tbody tr')).toHaveCount(6);
 // El TXT de una sola placa también lo repite.
 await page.getByRole('list',{name:'Materiales y espesores del proyecto'}).getByRole('button',{name:/Fondo 3/}).click();await page.getByRole('button',{name:/^Exportar (el )?TXT/}).first().click();
 await expect(page.locator('.workshop-live')).toContainText('(1 pieza). Faltan 6 piezas: no van en ningún TXT.');
});

test('con todo adentro la línea es corta y nada más',async({page},info)=>{
 await boot(page,info.outputDir,'uno');await rail(page,'Muebles').click();await generate(page);await rail(page,'Maderera').click();
 await expect(control(page)).toHaveText('7 piezas en el modelo, las 7 en el TXT.');await expect(control(page).getByRole('button')).toHaveCount(0);await expect(missing(page)).toHaveCount(0);
 await expect(page.getByText('TXT listo',{exact:true})).toHaveCount(3);
 await page.getByRole('button',{name:'Exportar todos los TXT…'}).click();await expect(page.locator('.workshop-live')).toContainText('3 TXT guardados');
 await expect(page.locator('.workshop-live')).not.toContainText('Falta');await expect(page.getByRole('button',{name:'Ver qué falta'})).toHaveCount(0);
});

test('cuarenta muebles con uno solo elegido: un renglón, y «Sumarlos» los agrega a todos',async({page},info)=>{
 test.setTimeout(120_000);await boot(page,info.outputDir,'cuarenta');await rail(page,'Muebles').click();
 for(let i=2;i<=40;i++)await page.getByRole('checkbox',{name:new RegExp(`^Alacena ${String(i).padStart(2,'0')} `)}).uncheck();
 await generate(page);await rail(page,'Maderera').click();
 await expect(missing(page)).toContainText('Faltan 39 muebles del modelo: Alacena 02 (3 piezas), Alacena 03 (3 piezas), Alacena 04 (3 piezas) y 36 más.');
 await expect(control(page)).toContainText('120 piezas en el modelo: 3 en el TXT y 117 afuera.');
 expect((await missing(page).boundingBox())!.height).toBeLessThan(70);
 await missing(page).getByRole('button',{name:'Sumarlos',exact:true}).click();await expect(page.getByText('39 muebles se sumaron a la guía.',{exact:true})).toBeVisible({timeout:30_000});
 await expect(control(page)).toHaveText('120 piezas en el modelo, las 120 en el TXT.');
});

test('agrupar y Deshacer: los muebles vuelven solos con lo que no se había guardado y el aviso se va',async({page},info)=>{
 await boot(page,info.outputDir,'tres');await rail(page,'Muebles').click();await generate(page);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Costado sin guardar');await page.getByLabel('Nombre P01',{exact:true}).blur();
 await inModel(page,'__group',{ids:[ids['Bajo M01'],ids['Torre M03']],name:'Conjunto'});
 await expect(page.getByText('«Bajo M01» y «Torre M03» ya no están en el modelo. Si vuelven, entran solos con lo que editaste.',{exact:false})).toBeVisible();await expect(tabs(page)).toHaveCount(1);
 // Guardar mientras faltan: no pisa nada en silencio.
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();
 await expect(page.getByText('Lo que editaste en «Bajo M01» y «Torre M03» no se guardó',{exact:false})).toBeVisible();
 await inModel(page,'__undo');await expect(tabs(page)).toHaveCount(3);
 await expect(page.getByText(/ya no están? en el modelo/)).toHaveCount(0);
 await tabs(page).filter({hasText:'Bajo M01'}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Costado sin guardar');
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 const guide=await send<Guide>('__guide');expect(guide.selection).toEqual([ids['Bajo M01'],ids['Alacena M02'],ids['Torre M03']]);
 expect(guide.furniture.find(f=>f.id===ids['Bajo M01'])!.pieces.some(piece=>piece.name.includes('Costado sin guardar'))).toBe(true);
 // Si después se destilda, otro cambio del modelo no lo vuelve a sumar: se avisa, como cualquier otro.
 await page.getByRole('checkbox',{name:/^Bajo M01 /}).uncheck();await expect(tabs(page)).toHaveCount(2);
 await inModel(page,'__add_piece',{id:ids['Alacena M02'],name:'Estante nuevo'});await expect(tabs(page).filter({hasText:'Alacena M02'})).toContainText('4 piezas');await expect(tabs(page)).toHaveCount(2);
 await rail(page,'Piezas').click();await expect(missing(page)).toContainText('Falta 1 mueble del modelo: Bajo M01 (7 piezas).');
});

test('lo ya guardado de un mueble que falta sigue en el modelo al guardar los otros, y vuelve entero',async({page},info)=>{
 await boot(page,info.outputDir,'tres');await rail(page,'Muebles').click();await generate(page);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Costado guardado');await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 await inModel(page,'__delete',{id:ids['Bajo M01']});await expect(page.getByText('«Bajo M01» ya no está en el modelo. Si vuelve, entra solo.',{exact:false})).toBeVisible();
 await page.getByLabel('Nombre P01',{exact:true}).fill('Otra edición');await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 expect((await send<Guide>('__guide')).furniture.find(f=>f.id===ids['Bajo M01'])!.pieces.some(piece=>piece.name.includes('Costado guardado'))).toBe(true);
 await inModel(page,'__undo');await expect(tabs(page)).toHaveCount(3);await tabs(page).filter({hasText:'Bajo M01'}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Costado guardado');
 // La guía se guardó sin él: queda para guardar otra vez, así vuelve a abrir elegido.
 await expect(page.locator('.ux-project-status')).toContainText(/sin guardar/i);
});

test('el único mueble desaparece y vuelve: la guía se arma sola',async({page},info)=>{
 await boot(page,info.outputDir,'uno');await rail(page,'Muebles').click();await generate(page);
 await inModel(page,'__group',{ids:[ids['Bajo M01']],name:'Conjunto'});await expect(page.getByText('Los muebles de la guía ya no están en el modelo.',{exact:false})).toBeVisible();
 await inModel(page,'__undo');await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();await expect(page.getByText(/ya no están? en el modelo/)).toHaveCount(0);
 // Con algo editado, la guía queda en pantalla mientras falta y sigue igual al volver.
 await page.getByLabel('Nombre P01',{exact:true}).fill('Costado editado');await page.getByLabel('Nombre P01',{exact:true}).blur();
 const reads=calls.filter(call=>call==='scan').length;await inModel(page,'__delete',{id:ids['Bajo M01']});await expect.poll(()=>calls.filter(call=>call==='scan').length).toBeGreaterThan(reads);await idle(page);
 await inModel(page,'__undo');const generated=calls.filter(call=>call==='generate').length;await expect.poll(()=>calls.filter(call=>call==='generate').length).toBeGreaterThan(generated);await idle(page);
 await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Costado editado');await expect(page.locator('.ux-stale-banner')).toHaveCount(0);
});

test('Piezas: el CSV filtrado avisa que es parcial; sin filtro no',async({page},info)=>{
 await boot(page,info.outputDir,'tres');await rail(page,'Muebles').click();await generate(page);await rail(page,'Piezas').click();
 const csv=page.getByRole('button',{name:/^Exportar CSV/}).first(),notice=page.locator('.cutlist-notice, .cutlist [role=status]').filter({hasText:'CSV guardado'}).first();
 await csv.click();await expect(notice).toBeVisible();await expect(notice).not.toContainText('Listado parcial');
 await page.getByRole('searchbox').first().fill('Fondo');await csv.click();await expect(notice).toContainText('Listado parcial: búsqueda «Fondo».');
});

test('la Maderera abierta desde Planos se relee cuando cambia el modelo',async({page},info)=>{
 await boot(page,info.outputDir,'tres');await rail(page,'Muebles').click();await generate(page);await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 await rail(page,'Planos A4').click();sheetFails=true;await page.getByRole('button',{name:/^Opciones/}).click();await page.getByLabel(/Imprimir placa y cantos/).setChecked(true);await page.getByRole('button',{name:/^Opciones/}).click();
 await page.getByRole('button',{name:'Abrir Maderera',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Optimización de placas'});await expect(dialog.locator('.piece-control')).toContainText('15 piezas en el modelo');
 await inModel(page,'__add_piece',{id:ids['Alacena M02'],name:'Estante nuevo'});
 await expect(dialog.locator('.piece-control')).toContainText('16 piezas en el modelo: 10 en el TXT y 6 afuera.');
});

test('achicar una pieza con nota: la nota va al borde, se dice cuál y se puede guardar y ver Piezas',async({page},info)=>{
 await boot(page,info.outputDir,'uno');await rail(page,'Muebles').click();await generate(page);
 const save=page.getByRole('button',{name:'Guardar guía',exact:true}),saved=page.getByText('Guía guardada en el modelo abierto.',{exact:false}),id=ids['Bajo M01'];
 await save.click();await expect(saved).toBeVisible();
 await send('__note',{id,name:'Estante',anchor:[700,200,18],text:'Perforar acá'});await inModel(page,'__resize',{id,name:'Estante',dims:[600,500,18]});
 const notice=page.getByText('Una nota quedó fuera de su pieza porque se achicó: se llevó al borde. Revisá P04 ',{exact:false});await expect(notice).toBeVisible();await idle(page);
 // Cerrado el aviso, otro cambio del modelo no lo repite.
 await page.getByRole('button',{name:'Cerrar aviso',exact:true}).click();await expect(notice).toHaveCount(0);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Costado editado');await page.getByLabel('Nombre P01',{exact:true}).blur();
 const before=calls.filter(call=>call==='generate').length;await inModel(page,'__resize',{id,name:'Piso',dims:[764,540,18]});await expect.poll(()=>calls.filter(call=>call==='generate').length).toBeGreaterThan(before);await idle(page);await expect(notice).toHaveCount(0);
 await rail(page,'Piezas').click();await expect(page.locator('.cutlist')).toContainText('600');await expect(page.getByText('quedó fuera de',{exact:false})).toHaveCount(0);
 await rail(page,'Muebles').click();await save.click();await expect(saved).toBeVisible();
 const guide=await send<{furniture:{id:string;notes:{anchor:number[]}[]}[]}>('__guide');expect(guide.furniture.find(f=>f.id===id)!.notes[0].anchor.map(Math.round)).toEqual([600,200,18]);
});

test('Maderera: una pieza que muestra dos placas cuenta afuera con ese motivo',async({page},info)=>{
 await boot(page,info.outputDir,'uno');await inModel(page,'__two_boards',{id:ids['Bajo M01'],name:'Estante'});
 await rail(page,'Muebles').click();await generate(page);await rail(page,'Maderera').click();
 await expect(control(page)).toContainText('7 piezas en el modelo: 6 en el TXT y 1 afuera.');await page.getByRole('button',{name:'Ver cuál',exact:true}).click();
 await expect(page.getByRole('group',{name:'Piezas afuera'}).getByRole('row').nth(1)).toHaveText(/Estante.*Bajo M01.*Muestra placas distintas/);
 await expect(page.getByText('TXT listo · 1 pieza sin placa',{exact:true}).first()).toBeVisible();
});
