import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {openOptions,optionsToggle,updateFromModel,listLeftOpen} from './fixtures/modules';

// 0.8.60 · Más simple: un botón oscuro por sección, «Actualizar desde el modelo» en un solo lugar y Planos A4 que arma la guía sola.
// UI empaquetada + controlador Ruby real con dobles de la API: NO es SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:string[],errors:string[],generateFails=false,scanFails=false,hold:Promise<void>|undefined;
function send(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);calls.push(msg.action);
 if(scanFails&&msg.action==='scan'){done({version:1,id:msg.id,result:null,error:'No se pudo leer el modelo.'});return;}
 if(generateFails&&msg.action==='generate'){done({version:1,id:msg.id,result:null,error:'No se pudo armar la guía (prueba).'});return;}
 const go=()=>{pending.set(msg.id,done);child.stdin.write(message+'\n');};if(hold&&msg.action==='generate')void hold.then(go);else go();});}
const act=async(action:string,data:unknown={})=>{const reply=await send(JSON.stringify({version:1,id:randomUUID(),action,data}));expect(reply.error).toBeNull();return reply.result;};
async function boot(page:Page,folder:string){
 pending=new Map();calls=[];errors=[];generateFails=false;scanFails=false;hold=undefined;await mkdir(folder,{recursive:true});
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply,done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
 await page.exposeFunction('simpleRequest',(raw:string)=>send(raw));
 await page.addInitScript({content:'window.sketchup={request:function(raw){window.simpleRequest(raw).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Recurso inesperado.');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const count=(action:string)=>calls.filter(call=>call===action).length;
const idle=(page:Page)=>expect(page.locator('.ux-busy')).toHaveCount(0);
/** Botones de acción oscuros a la vista; los que marcan una opción elegida (aria-pressed, solapas, códigos) no cuentan. */
const dark=(page:Page)=>page.evaluate(()=>[...document.querySelectorAll<HTMLButtonElement>('button')].filter(node=>node.getClientRects().length&&!node.hasAttribute('aria-pressed')&&!node.hasAttribute('aria-checked')&&!node.closest('nav,[role=tablist]')&&getComputedStyle(node).backgroundColor==='rgb(0, 0, 40)'&&!/^P\d+/.test(node.textContent||'')).map(node=>node.textContent?.trim()));

test('un solo botón oscuro por sección',async({page},info)=>{
 await boot(page,info.outputDir);
 await rail(page,'Muebles').click();expect(await dark(page)).toEqual(['Generar guías (2)']);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();await idle(page);
 expect((await dark(page)).filter(text=>text==='Guardar guía'||text==='Exportar PDF A4'||text?.startsWith('Generar'))).toEqual(['Guardar guía']);
 await rail(page,'Piezas').click();await expect(page.getByRole('button',{name:'Exportar CSV',exact:true})).toBeEnabled();await expect.poll(()=>dark(page)).toEqual(['Exportar CSV']);
 await rail(page,'Planos A4').click();await expect(page.locator('.a4-sheet-preview')).toBeVisible();await expect.poll(()=>dark(page)).toEqual(['Exportar PDF A4']);
 await rail(page,'Inicio').click();await expect.poll(()=>dark(page)).toEqual(['Continuar con los planos']);
 await rail(page,'Maderera').click();await expect(page.getByRole('region',{name:'Optimización de placas'})).toBeVisible();await idle(page);
 expect((await dark(page)).filter(text=>text==='Guardar guía'||text==='Exportar PDF A4')).toEqual([]);
});

test('Planos A4 arma la guía sola al abrirla',async({page},info)=>{
 await boot(page,info.outputDir);let release=()=>{};hold=new Promise(done=>{release=done;});
 await rail(page,'Planos A4').click();await expect(page.getByRole('heading',{level:2,name:'Armando las guías…'})).toBeVisible();await expect(page.getByText('Primero generá las guías',{exact:false})).toHaveCount(0);
 release();await expect(page.locator('.a4-sheet-preview')).toBeVisible();await expect(page.getByRole('button',{name:'Exportar PDF A4',exact:true})).toBeEnabled();expect(count('generate')).toBe(1);
});

test('si la guía no se puede armar, Planos A4 lo dice y deja probar de nuevo ahí mismo',async({page},info)=>{
 await boot(page,info.outputDir);generateFails=true;await rail(page,'Planos A4').click();
 await expect(page.getByRole('alert')).toContainText('No se pudo armar la guía (prueba).');await expect(page.getByRole('heading',{level:2,name:'Primero generá las guías en Muebles'})).toBeVisible();expect(count('generate')).toBe(1);
 generateFails=false;await page.getByRole('button',{name:'Generar 2 guías',exact:true}).click();await expect(page.locator('.a4-sheet-preview')).toBeVisible();await expect(rail(page,'Planos A4')).toHaveAttribute('aria-current','page');
});

test('«Actualizar desde el modelo» está solo en Opciones, vuelve a leer y devuelve el foco',async({page},info)=>{
 await boot(page,info.outputDir);const update=page.getByRole('button',{name:'Actualizar desde el modelo',exact:true});
 for(const name of ['Muebles','Piezas','Herrajes','Maderera','Planos A4','Inicio']){await rail(page,name).click();await expect(rail(page,name)).toHaveAttribute('aria-current','page');await idle(page);await expect(update).toHaveCount(0);await openOptions(page);await expect(update).toHaveCount(1);await optionsToggle(page).click();}
 await page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name:'Piezas',exact:true}).click();await idle(page);
 await act('__names_add_piece',{name:'Estante agregado'});const scans=count('scan'),reads=count('cutlist');
 await updateFromModel(page);await expect.poll(()=>count('scan')).toBe(scans+1);await expect.poll(()=>count('cutlist')).toBeGreaterThan(reads);
 await expect(page.locator('.cutlist')).toContainText('Estante agregado');await expect(optionsToggle(page)).toBeFocused();
});

test('con otro modelo activo el botón queda a la vista, porque es lo que toca hacer',async({page},info)=>{
 await boot(page,info.outputDir);await rail(page,'Planos A4').click();await expect(page.locator('.a4-sheet-preview')).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-smart-paint',{detail:{active:false,contextChanged:true,error:'Cambió el modelo activo.'}})));
 const update=page.locator('.ux-topbar').getByRole('button',{name:'Actualizar desde el modelo',exact:true});await expect(update).toBeVisible();await expect.poll(()=>dark(page)).toEqual(['Actualizar desde el modelo']);
 for(const width of [1100,700,440]){await page.setViewportSize({width,height:800});expect(await update.evaluate(node=>node.getBoundingClientRect().right<=innerWidth)).toBe(true);}
 const scans=count('scan');await update.click();await expect.poll(()=>count('scan')).toBe(scans+1);await idle(page);await expect(update).toHaveCount(0);
});

test('una lectura que falló frena el CSV de Piezas, y generar las guías de nuevo lo destraba',async({page},info)=>{
 await boot(page,info.outputDir);await rail(page,'Piezas').click();const csv=page.getByRole('button',{name:'Exportar CSV',exact:true});await expect(csv).toBeEnabled();
 scanFails=true;await updateFromModel(page);await expect(page.getByRole('alert').filter({hasText:'No se pudo leer el modelo.'})).toBeVisible();await expect(csv).toBeDisabled();
 scanFails=false;await rail(page,'Muebles').click();await page.getByRole('button',{name:/^Generar guías \(\d+\)$/}).click();await idle(page);
 await rail(page,'Piezas').click();await expect(csv).toBeEnabled();
});
