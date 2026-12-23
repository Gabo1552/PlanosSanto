import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';

// 0.8.46 (UX-04) «Actualizar y conservar cambios»: después de corregir nombres, el modelo cambia en SketchUp (se borra
// una pieza y se agrega otra) y la guía se actualiza sin perder lo editado. Controlador Ruby real con el modelo
// sintético de nombres (dobles de la API): NO es SketchUp ni un modelo de cliente.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let scanFails=false,generateFails=false;
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:string[],errors:string[];
function raw(message:string):Promise<Reply>{
 return new Promise(done=>{const msg=JSON.parse(message);if(child.stdin.writableEnded){done({version:1,id:msg.id,result:null,error:'Driver cerrado.'});return;}calls.push(msg.action);if((scanFails&&msg.action==='scan')||(generateFails&&msg.action==='generate')){done({version:1,id:msg.id,result:null,error:'No se pudo leer el modelo.'});return;}pending.set(msg.id,done);child.stdin.write(message+'\n');});
}
const send=(action:string,data:unknown={})=>raw(JSON.stringify({version:1,id:randomUUID(),action,data}));
const count=(action:string)=>calls.filter(call=>call===action).length;
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];scanFails=false;generateFails=false;
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});
 createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply,done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
 await page.exposeFunction('keepNativeRequest',raw);
 await page.addInitScript({content:'window.sketchup={request:function(message){window.keepNativeRequest(message).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{
  const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw new Error('Recurso inesperado.');
  await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});
 });
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
const invalidate=(page:Page)=>page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));
const pieceNames=(page:Page)=>page.locator('[data-piece-row]').evaluateAll(rows=>rows.map(row=>row.getAttribute('data-piece-row')));
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

const busyGone=(page:Page)=>expect(page.locator('.ux-busy')).toHaveCount(0);
const banner=(page:Page)=>page.getByRole('status',{name:'Análisis desactualizado'});

// 0.8.47: el modelo cambia en SketchUp y la guía se actualiza sola, sin franja ni preguntas, con lo editado puesto.
test('con cambios sin guardar se actualiza sola: conserva lo editado, trae lo nuevo y no pide ningún clic',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral corregido');
 await page.getByLabel('Nombre del mueble',{exact:true}).fill('M02 Bajo mesada corregido');
 await page.locator('.ux-module-heading').click();
 expect(await pieceNames(page)).toEqual(['1/11','1/13/12']);
 // En SketchUp: se borra la base y se agrega un estante; la ventana se entera por el observador del modelo.
 await send('__names_remove_piece',{persistentId:12});await send('__names_add_piece',{name:'Estante agregado'});
 const scans=count('scan'),generates=count('generate');
 await invalidate(page);
 await expect.poll(()=>pieceNames(page)).toEqual(['1/11','1/15']);await busyGone(page);
 expect(count('scan')).toBe(scans+1);expect(count('generate')).toBe(generates+1);
 await expect(banner(page)).toHaveCount(0);await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Lateral corregido');
 await expect(page.getByLabel('Nombre del mueble',{exact:true})).toHaveValue('M02 Bajo mesada corregido');
 // El estante nuevo entra con el nombre de SketchUp y un código que la guía no usó (P02 era la base).
 await expect(page.getByLabel('Nombre P03',{exact:true})).toHaveValue('Estante agregado');
 await expect(page.getByLabel('Nombre P02',{exact:true})).toHaveCount(0);
 // Sigue sin guardar, nada se escribió en el modelo y no vuelve a leer sin otro cambio.
 await page.waitForTimeout(1600);expect(count('scan')).toBe(scans+1);expect(count('save')).toBe(0);
 await expect(page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name:'Muebles',exact:true})).toHaveAttribute('title',/Guía sin guardar/);
});

test('espera a que se termine de escribir y devuelve el cursor al mismo campo',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 const name=page.getByLabel('Nombre P01',{exact:true});await name.fill('');
 const scans=count('scan');await invalidate(page);
 // Más de los 1,2 s de espera, tecla por tecla: no se lee el modelo ni se pierde una letra.
 await name.pressSequentially('Lateral escrito despacio',{delay:90});
 expect(count('scan')).toBe(scans);await expect(name).toHaveValue('Lateral escrito despacio');
 await expect.poll(()=>count('scan'),{timeout:8000}).toBe(scans+1);await busyGone(page);
 await expect(name).toHaveValue('Lateral escrito despacio');await expect(name).toBeFocused();
 await page.keyboard.type('!');await expect(name).toHaveValue('Lateral escrito despacio!');
});

test('si no puede leer el modelo prueba tres veces, avisa una sola vez y ofrece hacerlo a mano o descartar',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 const name=page.getByLabel('Nombre P01',{exact:true});await name.fill('Nombre editado');await page.locator('.ux-module-heading').click();
 const scans=count('scan');scanFails=true;await invalidate(page);
 await expect(banner(page)).toContainText('No se pudo actualizar sola',{timeout:12000});
 expect(count('scan')).toBe(scans+3);await page.waitForTimeout(1600);expect(count('scan')).toBe(scans+3);
 await expect(page.getByRole('alert')).toHaveCount(0);await expect(name).toHaveValue('Nombre editado');
 await expect(banner(page).getByRole('button')).toHaveText(['Descartar y actualizar','Actualizar y conservar cambios']);
 // Descartar sigue preguntando.
 await banner(page).getByRole('button',{name:'Descartar y actualizar',exact:true}).click();
 const confirm=page.getByRole('alertdialog',{name:'Descartar cambios y actualizar desde el modelo'});
 await expect(confirm).toContainText('Se pierden los nombres, notas, ajustes de vista y herrajes agregados que no guardaste en 2 muebles');
 await expect(confirm.getByRole('button',{name:'Seguir editando',exact:true})).toBeFocused();
 await confirm.getByRole('button',{name:'Seguir editando',exact:true}).click();
 // Otro cambio en SketchUp llega por el estado que publica Ruby (check_analysis): si sigue sin poder, prueba una sola vez
 // y la franja no parpadea.
 const changed=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-analysis-state',{detail:{stale:true,reason:'El modelo cambió en SketchUp (edición, Deshacer o Rehacer).',source:'model'}})));
 await changed();await expect(banner(page)).toBeVisible();await expect.poll(()=>count('scan')).toBe(scans+4);
 await page.waitForTimeout(1600);expect(count('scan')).toBe(scans+4);await expect(banner(page)).toBeVisible();
 // Se borró lo que no dejaba leer: el cambio siguiente la actualiza sin tocar nada y la franja se va.
 scanFails=false;await changed();
 await expect.poll(()=>count('scan')).toBe(scans+5);await expect(banner(page)).toHaveCount(0);await expect(name).toHaveValue('Nombre editado');
});

// PR 46: el modelo puede cambiar entre la lectura y la generación; la guía vieja no puede quedar como si estuviera al día.
test('si lee el modelo pero no puede generar, sigue desactualizada: reintenta, avisa y después se recupera',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 const name=page.getByLabel('Nombre P01',{exact:true});await name.fill('Nombre editado');await page.locator('.ux-module-heading').click();
 const scans=count('scan'),generates=count('generate');generateFails=true;await invalidate(page);
 await expect(banner(page)).toContainText('No se pudo actualizar sola',{timeout:12000});
 expect(count('scan')).toBe(scans+3);expect(count('generate')).toBe(generates+3);
 await page.waitForTimeout(1600);expect(count('scan')).toBe(scans+3);await expect(name).toHaveValue('Nombre editado');
 generateFails=false;await banner(page).getByRole('button',{name:'Actualizar y conservar cambios',exact:true}).click();
 await expect(banner(page)).toHaveCount(0);await busyGone(page);expect(count('generate')).toBe(generates+4);await expect(name).toHaveValue('Nombre editado');
});

test('«Actualizar desde el modelo» con cambios pregunta y la opción principal los conserva',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 const name=page.getByLabel('Nombre P01',{exact:true});await name.fill('Lateral conservado');
 await send('__names_external',{name:'Alacena renombrada en SketchUp'});
 const update=page.getByRole('button',{name:'Actualizar desde el modelo',exact:true}),scans=count('scan');
 await update.click();
 const confirm=page.getByRole('alertdialog',{name:'Tenés cambios sin guardar'});
 const keep=confirm.getByRole('button',{name:'Actualizar y conservar cambios',exact:true});
 await expect(keep).toBeFocused();await expect(keep).toHaveClass(/primary/);
 await page.keyboard.press('Enter');
 await expect(confirm).toHaveCount(0);
 await expect(page.getByText('Actualizado desde el modelo. Se conservaron los cambios sin guardar.',{exact:true})).toBeVisible();
 expect(count('scan')).toBe(scans+1);await expect(name).toHaveValue('Lateral conservado');
 // La confirmación no es modal: lo que se escribe con ella abierta también se conserva.
 await update.click();await expect(confirm).toBeVisible();
 await name.fill('Lateral escrito con la pregunta abierta');
 await keep.click();
 await expect(confirm).toHaveCount(0);
 await expect.poll(()=>count('scan')).toBe(scans+2);await expect(page.locator('.ux-busy')).toHaveCount(0);
 await expect(name).toHaveValue('Lateral escrito con la pregunta abierta');
 // El nombre del mueble que no se editó en la ventana se lee de nuevo del modelo.
 await expect(page.getByLabel('Nombre del mueble',{exact:true})).toHaveValue('Alacena renombrada en SketchUp');
 await expect(update).toBeFocused();
});

// Los ID son de cada modelo: con otro modelo activo, conservar mezclaría los nombres de una obra con los muebles de otra.
const switchModel=(page:Page)=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-smart-paint',{detail:{active:false,contextChanged:true,error:'Cambió el modelo activo.'}})));
test('con otro modelo activo no ofrece conservar los cambios: solo descartarlos y analizar',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 const name=page.getByLabel('Nombre P01',{exact:true});await name.fill('Nombre de la otra obra');
 await switchModel(page);
 const scans=count('scan'),generates=count('generate');
 await page.getByRole('button',{name:'Actualizar desde el modelo',exact:true}).click();
 const confirm=page.getByRole('alertdialog',{name:'Descartar cambios y actualizar desde el modelo'});
 await expect(confirm.getByRole('button')).toHaveText(['Seguir editando','Descartar y actualizar']);
 expect(count('scan')).toBe(scans);
 await confirm.getByRole('button',{name:'Descartar y actualizar',exact:true}).click();
 await expect.poll(()=>count('scan')).toBe(scans+1);expect(count('generate')).toBe(generates);
 // El modelo nuevo queda utilizable: se generan sus guías con sus propios nombres.
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 await expect(name).toHaveValue('Lateral - Blanco');
 await expect(page.getByText('Modelo cambiado',{exact:true})).toHaveCount(0);
});

test('si el modelo cambia con la pregunta abierta, conservar no lee el otro modelo y pide descartar',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 const name=page.getByLabel('Nombre P01',{exact:true});await name.fill('Nombre de la otra obra');
 await page.getByRole('button',{name:'Actualizar desde el modelo',exact:true}).click();
 const keep=page.getByRole('alertdialog',{name:'Tenés cambios sin guardar'}).getByRole('button',{name:'Actualizar y conservar cambios',exact:true});
 await expect(keep).toBeVisible();
 const scans=count('scan');
 await switchModel(page);
 await keep.click();
 const discard=page.getByRole('alertdialog',{name:'Descartar cambios y actualizar desde el modelo'});
 await expect(discard).toBeVisible();expect(count('scan')).toBe(scans);
 await discard.getByRole('button',{name:'Seguir editando',exact:true}).click();
 await expect(name).toHaveValue('Nombre de la otra obra');expect(count('scan')).toBe(scans);
});
