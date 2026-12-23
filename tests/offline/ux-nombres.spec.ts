import {toggleOptions} from './fixtures/modules';
import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
// Synthetic Ruby controllers (names and recognition doubles): they exercise the real
// guide/name engine and the offline UI, never SketchUp's desktop UI or a private SKP.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],calls:{action:string;data:Record<string,unknown>}[];
function raw(message:string):Promise<Reply>{return new Promise(resolve=>{const msg=JSON.parse(message);calls.push(msg);pending.set(msg.id,resolve);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function inspect(){const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action:'__names_inspect',data:{}}));expect(reply.error).toBeNull();return reply.result as {names:Record<string,string>;operations:unknown[][];geometryHash:string;definitions:string[]};}
const count=(action:string)=>calls.filter(call=>call.action===action).length;
async function boot(page:Page,folder:string,driver:'names'|'recognition',mode='safe'){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];calls=[];
 child=spawn(ruby,[`sketchup_offline/test/${driver}_bridge_driver.rb`,folder,mode],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('uxNamesRequest',async(message:string)=>{const msg=JSON.parse(message);if(driver==='names'&&msg.action==='ui_ready')return {version:1,id:msg.id,result:{intent:{sequence:1,action:'furniture',selectionPaths:['1']}},error:null};return raw(message);});
 await page.addInitScript({content:'window.sketchup={request(raw){window.uxNamesRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 if(driver==='recognition'){const generate=page.getByRole('button',{name:'Generar guías (2)',exact:true});await expect(generate).toBeEnabled();await generate.click();}
}
// Simplificación punto 20: there is no «Aplicar renombrado» dialog; saving the guide renames.
async function saveGuide(page:Page){await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText(/Guía (guardada en el modelo abierto|y archivo SketchUp guardados)/)).toBeVisible();}
// 0.8.43: the proposals fill the rows of «Grupos y piezas»; there is no «Sugerencias de nombres» dialog.
async function openProposals(page:Page){await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});await expect(bar).toBeVisible();return bar;}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('lote: guardar la guía renombra todo en una operación, sin vista previa ni paso intermedio',async({page},info)=>{
 await boot(page,info.outputDir,'names');await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral revisado solo');await page.getByLabel('Nombre P02',{exact:true}).fill('Base revisada sola');
 const before=await inspect();await expect(page.getByRole('button',{name:'Aplicar renombrado',exact:true})).toHaveCount(0);
 await saveGuide(page);await expect(page.getByRole('dialog')).toHaveCount(0);expect(count('guide_names_preview')).toBe(0);expect(count('save')).toBe(1);
 const after=await inspect();expect(after.names['11']).toBe('Lateral revisado solo');expect(after.names['12']).toBe('Base revisada sola');expect(after.geometryHash).toBe(before.geometryHash);expect(after.operations.filter(op=>op[0]==='start')).toHaveLength(1);
});

test('lote: con Sincronizar nombres apagado, guardar conserva los nombres de SketchUp y sólo guarda la guía',async({page},info)=>{
 await boot(page,info.outputDir,'names');await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral sólo en la guía');const before=await inspect();
 await toggleOptions(page);await page.getByRole('checkbox',{name:'Sincronizar nombres de grupos y piezas en SketchUp',exact:true}).uncheck();await toggleOptions(page);
 await saveGuide(page);const after=await inspect();expect(after.names).toEqual(before.names);await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Lateral sólo en la guía');
 await expect(page.getByRole('table',{name:'Piezas del mueble'}).getByRole('note')).toHaveCount(0);
});

test('lote vacío: guardar sin nombres nuevos no escribe nombres ni deja avisos',async({page},info)=>{
 await boot(page,info.outputDir,'names');await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();const before=await inspect();
 await saveGuide(page);const after=await inspect();expect(after.names).toEqual(before.names);
 await expect(page.getByRole('table',{name:'Piezas del mueble'}).getByRole('note')).toHaveCount(0);await expect(page.getByText(/no se cambi/)).toHaveCount(0);
});

test('sugerencias: foco útil, motivos pendientes, Enter avanza, Esc deshace la fila y Ctrl+Enter aplica todas',async({page},info)=>{
 await boot(page,info.outputDir,'recognition');const bar=await openProposals(page),apply=bar.getByRole('button',{name:/^Aplicar todas \(\d+\)$/});
 // Punto 21: no «Confirmé frente y vertical»; the group axes are the default and focus goes to the first proposal.
 await expect(page.getByRole('checkbox',{name:'Confirmé frente y vertical en el dibujo',exact:true})).toHaveCount(0);
 const p01=page.getByLabel('Nombre P01',{exact:true}),p02=page.getByLabel('Nombre P02',{exact:true});await expect(p01).toBeFocused();
 await expect(bar).toContainText('Frente −Y · arriba +Z · tomado de los ejes del grupo.');
 // El doble tiene dos piezas iguales en la misma posición: dos filas «para revisar», sin propuesta completada.
 await expect(bar).toContainText('0 listas para aplicar · 2 para revisar');await expect(apply).toHaveText('Aplicar todas (0)');await expect(apply).toBeDisabled();
 // Enter only moves between rows: walking through them never accepts a proposal, not even on the last row.
 await p01.press('Enter');await expect(p02).toBeFocused();await p02.press('Enter');await expect(p02).toBeFocused();await p02.press('Shift+Enter');await expect(p01).toBeFocused();
 await expect(p01).toHaveAttribute('data-proposal','review');await expect(p02).toHaveAttribute('data-proposal','review');
 await p01.fill('Estante por teclado');await p01.press('Enter');await expect(p02).toBeFocused();await expect(apply).toHaveText('Aplicar todas (1)');await expect(p01).toHaveAttribute('data-proposal','chosen');
 await p02.fill('Borrador descartado');await p02.press('Escape');await expect(bar).toBeVisible();await expect(p02).not.toHaveValue('Borrador descartado');await expect(apply).toHaveText('Aplicar todas (1)');
 await p02.press('Shift+Enter');await expect(p01).toBeFocused();await expect(p01).toHaveValue('Estante por teclado');
 const reasons=bar.getByRole('list',{name:'Falta para aplicar'});
 await p02.fill('');await expect(reasons).toContainText('Completá o descartá 1 propuesta vacía.');await expect(apply).toBeDisabled();await expect(apply).toHaveAttribute('aria-describedby','name-proposals-pending');
 await p02.fill('Piso por teclado');await expect(reasons).toHaveCount(0);await expect(apply).toHaveText('Aplicar todas (2)');
 await p02.press('Control+Enter');await expect(bar).toHaveCount(0);await expect(page.getByText('Guía guardada en el modelo abierto.',{exact:false})).toBeVisible();expect(count('save')).toBe(1);
});

test('sugerencias: «Con propuesta» filtra la tabla, la propuesta vacía oculta se alcanza y Descartar no guarda',async({page},info)=>{
 await boot(page,info.outputDir,'recognition');const bar=await openProposals(page);
 const filter=page.getByRole('group',{name:'Filtrar piezas'}),withProposal=filter.getByRole('button',{name:'Con propuesta',exact:true});
 await withProposal.click();await expect(withProposal).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('tr[data-piece-row]')).toHaveCount(await page.locator('input[data-proposal]').count());
 await filter.getByRole('button',{name:'Todas',exact:true}).click();
 // An empty proposal hidden by the search can still be reached from the pending reason.
 const p02=page.getByLabel('Nombre P02',{exact:true});await page.getByRole('button',{name:'Usar propuesta P02',exact:true}).click();await p02.fill('');
 await page.getByRole('searchbox',{name:'Buscar piezas'}).fill('P01');await expect(p02).toHaveCount(0);
 const reasons=bar.getByRole('list',{name:'Falta para aplicar'});await expect(reasons).toContainText('Completá o descartá 1 propuesta vacía.');
 await reasons.getByRole('button',{name:'Ir a la propuesta vacía',exact:true}).click();await expect(p02).toBeFocused();
 await bar.getByRole('button',{name:'Descartar',exact:true}).click();await expect(bar).toHaveCount(0);expect(count('save')).toBe(0);
 await expect(page.getByRole('button',{name:'Proponer nombres por geometría',exact:true})).toBeFocused();
});

test('lote bloqueado: la fila compartida queda con aviso y su nombre en SketchUp; la guía se guarda igual',async({page},info)=>{
 await boot(page,info.outputDir,'names','shared');await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral compartido');const before=await inspect();
 await saveGuide(page);await expect(page.getByText(/no se cambi(ó|aron) en SketchUp: mirá el aviso/)).toBeVisible();
 const note=page.locator('tr[data-piece-row="1/11"]').getByRole('note');await expect(note).toContainText('No se renombró en SketchUp');await expect(note).toContainText(/compartida/);
 const after=await inspect();expect(after.names['11']).toBe(before.names['11']);await expect(page.getByLabel('Nombre P01',{exact:true})).toHaveValue('Lateral compartido');
});
