import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {listLeftOpen} from './fixtures/modules';
// UX2 nombres: synthetic Ruby controllers (names and recognition doubles) drive the real
// guide/name engine and the offline UI; never SketchUp's desktop UI or a private SKP.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],calls:{action:string;data:Record<string,unknown>}[];
function raw(message:string):Promise<Reply>{return new Promise(resolve=>{const msg=JSON.parse(message);calls.push(msg);pending.set(msg.id,resolve);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function inspect(){const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action:'__names_inspect',data:{}}));expect(reply.error).toBeNull();return reply.result as {names:Record<string,string>;operations:unknown[][]};}
const count=(action:string)=>calls.filter(call=>call.action===action).length;
async function boot(page:Page,folder:string,driver:'names'|'recognition'){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];calls=[];
 child=spawn(ruby,[`sketchup_offline/test/${driver}_bridge_driver.rb`,folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('ux2NamesRequest',async(message:string)=>raw(message));
 await page.addInitScript({content:'window.sketchup={request(raw){window.ux2NamesRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
 const generate=page.getByRole('button',{name:'Generar guías (2)',exact:true});await expect(generate).toBeEnabled();await generate.click();
}
async function modules(page:Page,work=''){if(work)await page.getByLabel('Abreviatura de la obra').fill(work);await page.getByLabel('Módulo de este mueble').fill('M01');await page.getByRole('button',{name:'Otro mueble 1 pieza',exact:true}).click();await page.getByLabel('Módulo de este mueble').fill('M02');}
// 0.8.43: the proposals fill the rows of «Grupos y piezas»; there is no «Sugerencias de nombres» dialog.
async function openProposals(page:Page){await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});await expect(bar).toBeVisible();return bar;}
// Simplificación punto 20: no batch dialog; «Guardar guía» renames.
async function saveGuide(page:Page){await page.getByRole('button',{name:'Guardar guía',exact:true}).click();await expect(page.getByText(/Guía (guardada en el modelo abierto|y archivo SketchUp guardados)/)).toBeVisible();}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('sugerencias: nombres accesibles iguales al rótulo, nombre final con obra y módulo, una sola acción principal',async({page},info)=>{
 await boot(page,info.outputDir,'recognition');await modules(page,'VF');await page.getByRole('button',{name:'Bajo Mesada 2 piezas',exact:true}).click();
 const bar=await openProposals(page);await expect(page.getByLabel('Nombre P01',{exact:true})).toBeFocused();
 // WCAG 2.5.3: the accessible name is exactly the visible label (voice control says what it sees).
 await bar.getByText('Ajustar ejes',{exact:true}).click();await expect(bar.getByRole('combobox',{name:'Vertical local',exact:true})).toBeVisible();await expect(bar.getByRole('combobox',{name:'Frente local',exact:true})).toBeVisible();
 // Punto 21: the group axes are the default orientation (focus went to the first proposal, checked above).
 await expect(page.getByRole('checkbox',{name:'Confirmé frente y vertical en el dibujo',exact:true})).toHaveCount(0);
 const p01=page.getByLabel('Nombre P01',{exact:true});
 // The proposal stays in the row of its piece: choosing P02 in the table keeps every proposal in place.
 await page.getByRole('button',{name:'Elegir P02',exact:true}).click();await expect(page.locator('tr[data-piece-row][aria-selected="true"]')).toContainText('P02');
 await p01.fill('Estante medio');
 const hint=await p01.getAttribute('aria-describedby');expect(hint).toBeTruthy();await expect(page.locator(`[id="${hint}"]`)).toContainText('Quedará: VF M01 Estante medio');
 await expect(p01).toHaveAttribute('data-proposal','chosen');
 // TC-05: a single primary action; «Descartar» closes without saving and the button opens them again.
 const save=bar.getByRole('button',{name:/^Aplicar todas \(\d+\)$/});await expect(save).toHaveClass(/primary/);await expect(bar.locator('button.primary')).toHaveCount(1);
 await bar.getByRole('button',{name:'Descartar',exact:true}).click();await expect(bar).toHaveCount(0);expect(count('save')).toBe(0);
 await openProposals(page);await expect(p01).not.toHaveValue('Estante medio');
});

test('sugerencias: sin obra se aclara que no hay prefijo',async({page},info)=>{
 await boot(page,info.outputDir,'recognition');await openProposals(page);const p01=page.getByLabel('Nombre P01',{exact:true});await p01.fill('Lateral');
 await expect(page.locator(`[id="${await p01.getAttribute('aria-describedby')}"]`)).toContainText('Quedará: Lateral (sin prefijo de obra)');
});

test('sugerencias: reorientar e incluir piezas con nombre conservan las ediciones manuales',async({page},info)=>{
 await boot(page,info.outputDir,'recognition');const bar=await openProposals(page),front=bar.getByRole('combobox',{name:'Frente local',exact:true});
 const p01=page.getByLabel('Nombre P01',{exact:true});await p01.fill('Editado a mano');
 const notice=bar.locator('.name-proposals-notice');await expect(notice).toHaveAttribute('role','status');
 // Correcting the front: the manual edit survives, automatic proposals are recalculated.
 await bar.getByText('Ajustar ejes',{exact:true}).click();await front.selectOption('0,1');await expect(p01).toHaveValue('Editado a mano');await expect(notice).toContainText('Se conservó 1 nombre editado');
 await expect(bar.locator('.name-proposals-front')).toHaveAttribute('data-front-source','manual');
 await front.selectOption('1,-1');await expect(p01).toHaveValue('Editado a mano');await expect(p01).toHaveAttribute('data-proposal','chosen');
 await bar.getByRole('checkbox',{name:'Incluir piezas que ya tienen nombre o revisión guardada'}).check();await expect(p01).toHaveValue('Editado a mano');
 expect(count('save')).toBe(0);
});

test('lote: dos muebles se renombran al guardar en una sola operación, con su código compuesto en pantalla',async({page},info)=>{
 await boot(page,info.outputDir,'names');await modules(page);await page.getByLabel('Nombre P01',{exact:true}).fill('Base del otro');
 await page.getByRole('button',{name:'Bajo Mesada 2 piezas',exact:true}).click();await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral nuevo');await page.getByLabel('Nombre P02',{exact:true}).fill('Base nueva');
 const before=await inspect();await saveGuide(page);const after=await inspect();
 expect(after.names['11']).toBe('Lateral nuevo');expect(after.names['12']).toBe('Base nueva');expect(Object.values(after.names)).toContain('Base del otro');
 expect(after.operations.filter(op=>op[0]==='start').length).toBe(before.operations.filter(op=>op[0]==='start').length+1);
 expect(count('guide_names_preview')).toBe(0);
});

// Simplificación punto 22: with an obra, an empty module becomes M01, M02… in order; nothing blocks the save.
test('obra y módulo: los módulos vacíos se asignan M01, M02 por orden al guardar',async({page},info)=>{
 await boot(page,info.outputDir,'names');await page.getByLabel('Abreviatura de la obra').fill('VF');
 await page.getByLabel('Módulo de este mueble').fill('');await page.getByRole('button',{name:'Otro mueble 1 pieza',exact:true}).click();await page.getByLabel('Módulo de este mueble').fill('');
 await saveGuide(page);const names=Object.values((await inspect()).names);
 expect(names.filter(name=>/^VF M0[12] /.test(name)).length).toBeGreaterThanOrEqual(3);expect(names.some(name=>name.startsWith('VF M01 '))).toBe(true);expect(names.some(name=>name.startsWith('VF M02 '))).toBe(true);
 await page.getByLabel('Abreviatura de la obra').fill('V');await expect(page.getByText('La obra lleva dos o tres caracteres',{exact:false})).toBeVisible();
});

test('lote bloqueado: el aviso queda en la fila compartida, sin ruta interna',async({page},info)=>{
 await mkdir(info.outputDir,{recursive:true});pending=new Map();errors=[];calls=[];
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',info.outputDir,'shared'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(info.outputDir,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('ux2NamesRequest',async(message:string)=>{const msg=JSON.parse(message);if(msg.action==='ui_ready')return {version:1,id:msg.id,result:{intent:{sequence:1,action:'furniture',selectionPaths:['1']}},error:null};return raw(message);});
 await page.addInitScript({content:'window.sketchup={request(raw){window.ux2NamesRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral compartido');await saveGuide(page);
 // Punto 20: the blocked row carries its own notice instead of a dialog strip.
 const note=page.locator('tr[data-piece-row="1/11"]').getByRole('note');await expect(note).toContainText('No se renombró en SketchUp');await expect(note).not.toContainText('1/11:');
});
