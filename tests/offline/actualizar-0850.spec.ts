import {test,expect,type Locator,type Page} from '@playwright/test';
import {updateFromModel,listLeftOpen} from './fixtures/modules';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';

// 0.8.50 · «Actualizar desde el modelo» y «Generar guías» conservan la guía en todas las secciones, y un nombre cambiado en
// SketchUp no se pisa en silencio. UI empaquetada + controlador Ruby real con dobles de la API: NO es SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:string[],errors:string[],scanFails=false;
function raw(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);if(child.stdin.writableEnded){done({version:1,id:msg.id,result:null,error:'Driver cerrado.'});return;}calls.push(msg.action);
 if(scanFails&&msg.action==='scan'){done({version:1,id:msg.id,result:null,error:'No se pudo leer el modelo.'});return;}
 pending.set(msg.id,done);child.stdin.write(message+'\n');});}
const send=async(action:string,data:unknown={})=>{const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action,data}));if(reply.error)throw Error(reply.error);return reply.result;};
const count=(action:string)=>calls.filter(call=>call===action).length;
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];scanFails=false;
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply;pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('nativeRequest50',raw);
 await page.addInitScript({content:'window.sketchup={request(raw){window.nativeRequest50(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const rows=(page:Page)=>page.locator('tr[data-piece-row]').evaluateAll(list=>list.map(row=>row.getAttribute('data-piece-row')));
const update=(alert:Locator)=>alert.getByRole('button',{name:'Actualizar desde el modelo',exact:true});
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('Muebles: Actualizar, Marcar todos y Usar selección no cierran la guía ni preguntan si no se editó nada',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Otro mueble 1 pieza',exact:true}).click();
 await send('__names_add_piece',{name:'Estante agregado'});
 await updateFromModel(page);
 await expect(page.getByText('Actualizado desde el modelo.',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Otro mueble 1 pieza',exact:true})).toHaveClass(/active/);
 await page.getByRole('navigation',{name:'Guías por mueble'}).getByRole('button').first().click();
 await expect.poll(()=>rows(page)).toContain('1/15');
 await page.getByRole('button',{name:'Marcar todos',exact:true}).click();await expect(page.locator('.ux-busy')).toHaveCount(0);
 await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Usar selección de SketchUp',exact:true}).click();
 await expect(page.getByText('No hay muebles seleccionados en SketchUp: se tomó todo el modelo.',{exact:false})).toBeVisible();
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();
 await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('Generar guías con cambios sin guardar los conserva sin preguntar',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral editado');
 await send('__names_add_piece',{name:'Estante agregado'});
 // El modelo cambió y la actualización sola todavía no corrió: antes daba «Actualizá desde el modelo antes de generar».
 await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 await expect(page.getByText('Guías listas. Se conservaron los cambios sin guardar.',{exact:true})).toBeVisible();
 await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Lateral editado');expect(await rows(page)).toContain('1/15');
 await expect(page.getByRole('alertdialog')).toHaveCount(0);await expect(page.getByRole('alert')).toHaveCount(0);
});

for(const section of ['Piezas','Herrajes','Maderera'] as const)
 test(`${section}: «Actualizar desde el modelo» vuelve a leer el modelo, trae la pieza nueva y conserva lo editado`,async({page},info)=>{
  await boot(page,info.outputDir);await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral editado');
  await rail(page,section).click();await expect(page.locator('.ux-busy')).toHaveCount(0);
  const reads=()=>count(section==='Maderera'?'maderera_boards':'cutlist');await expect.poll(reads).toBeGreaterThan(0);
  await send('__names_add_piece',{name:'Estante agregado'});
  // Falla la lectura: lo dice, con el botón para probar de nuevo en el aviso (0.8.60).
  scanFails=true;await updateFromModel(page);await page.getByRole('alertdialog').getByRole('button',{name:'Actualizar y conservar cambios',exact:true}).click();
  const alert=page.getByRole('alert').filter({hasText:'No se pudo leer el modelo.'});await expect(alert).toBeVisible();
  scanFails=false;const before=reads(),scans=count('scan');
  await update(alert).click();await page.getByRole('alertdialog').getByRole('button',{name:'Actualizar y conservar cambios',exact:true}).click();
  await expect.poll(()=>count('scan')).toBe(scans+1);await expect.poll(reads).toBeGreaterThan(before);
  await expect(page.getByText('generá las guías',{exact:false})).toHaveCount(0);
  if(section==='Piezas')await expect(page.locator('.cutlist')).toContainText('Estante agregado');
  await rail(page,'Muebles').click();expect(await rows(page)).toContain('1/15');await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Lateral editado');
 });

test('un nombre cambiado en SketchUp después de guardar entra a la guía con aviso y se puede volver atrás',async({page},info)=>{
 await boot(page,info.outputDir);
 const first=page.getByLabel('Nombre P01',{exact:true});await first.fill('Lateral izquierdo');
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();
 await send('__names_rename',{persistentId:11,name:'Lateral perforado'});
 await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));
 const notice=page.locator('.renamed-notice');
 await expect(notice).toContainText('1 pieza cambió de nombre en SketchUp y la guía tomó el nuevo: «Lateral izquierdo» → «Lateral perforado».');
 await expect(first).toHaveValue('Lateral perforado');
 await notice.getByRole('button',{name:'Volver a los de la guía',exact:true}).click();
 await expect(first).toHaveValue('Lateral izquierdo');await expect(notice).toHaveCount(0);
 // Volver a leer no lo cambia de nuevo; al guardar, SketchUp queda con el nombre elegido.
 await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));
 const generates=count('generate');await expect.poll(()=>count('generate')).toBeGreaterThan(generates);await expect(page.locator('.ux-busy')).toHaveCount(0);
 await expect(first).toHaveValue('Lateral izquierdo');await expect(notice).toHaveCount(0);
 await page.getByRole('button',{name:'Guardar guía',exact:true}).click();
 await expect.poll(async()=>((await send('__names_inspect')) as {names:Record<string,string>}).names['11']).toBe('Lateral izquierdo');
});
