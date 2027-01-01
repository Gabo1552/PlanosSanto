import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {listLeftOpen} from './fixtures/modules';

// 0.8.62 · Cantos desde la fila de la pieza en Muebles: qué canto lleva cada lado y cambiarlo ahí mismo. UI empaquetada + controlador Ruby real con
// un modelo sintético: NO es SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
type Item=Record<string,unknown>&{id:string;name:string};type Library={catalog:{revision:number;items:Item[]}};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],calls:string[],out='';
function raw(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);if(child.stdin.writableEnded){done({version:1,id:msg.id,result:null,error:'Driver cerrado.'});return;}calls.push(msg.action);pending.set(msg.id,done);child.stdin.write(message+'\n');});}
const send=async<T=unknown>(action:string,data:unknown={})=>{const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action,data}));if(reply.error)throw Error(reply.error);return reply.result as T;};
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const idle=(page:Page)=>expect(page.locator('.ux-busy')).toHaveCount(0);
async function boot(page:Page,folder:string){
 out=resolve(folder,'salida');await mkdir(out,{recursive:true});pending=new Map();calls=[];errors=[];
 child=spawn(ruby,['sketchup_offline/test/control_bridge_driver.rb',out,'cambio'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply&{event?:string;detail?:unknown};if(reply.event){void page.evaluate(([name,detail])=>window.dispatchEvent(new CustomEvent(name as string,{detail})),[reply.event,reply.detail]).catch(()=>{});return;}pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await send('scan');
 const board={widthMm:1830,lengthMm:2600,grain:false};
 const defs:[string,string,Record<string,unknown>][]=[['Blanco 18','sheet',{sku:'BLA-18',thicknessMm:18,...board}],['Roble 18','sheet',{sku:'ROB-18',thicknessMm:18,...board}],['Fondo 3','sheet',{sku:'FON-3',thicknessMm:3,...board}],['Canto Blanco','edge',{sku:'CBL-22',thicknessMm:.45,widthMm:22}],['Canto Roble','edge',{sku:'CRO-22',thicknessMm:.45,widthMm:22}]];
 let lib:Library|undefined;for(const [name,kind] of defs)lib=await send<Library>('catalog_add',{revision:lib?.catalog.revision??0,item:{name,kind}});
 const items=lib!.catalog.items;defs.forEach(([,,patch],i)=>Object.assign(items[i],patch,{supplier:'Prueba'}));items[1].compatibleIds=[items[4].id];
 await send('catalog_save',{revision:lib!.catalog.revision,items});for(const [i,[name]] of defs.entries())await send('__bind',{name,catalogId:items[i].id});
 await page.exposeFunction('nativeRequest62',raw);
 await page.addInitScript({content:'window.sketchup={request(raw){window.nativeRequest62(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
}
async function generate(page:Page){await rail(page,'Muebles').click();await page.getByRole('button',{name:/^Generar guías? /}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();await idle(page);}
const row=(page:Page,code:string)=>page.locator('tr[data-piece-row]').filter({has:page.getByLabel(`Nombre ${code}`,{exact:true})});
const lines=(page:Page,code:string)=>row(page,code).locator('.piece-edge-names [data-line]');
const menu=(page:Page)=>page.getByRole('dialog',{name:/^Cantos de /});
const open=async(page:Page,code:string)=>{await row(page,code).getByRole('button',{name:new RegExp(`Cambiar cantos de ${code}$`)}).click();await expect(menu(page).getByRole('combobox',{name:'Canto'})).toBeFocused();};
const furniture=async(page:Page,name:string)=>{await page.getByRole('button',{name:new RegExp(`^${name} \\d+ piezas$`)}).click();await idle(page);};
const codeOf=async(page:Page,name:string)=>{const inputs=page.locator('input[data-piece-name]');for(const input of await inputs.all())if((await input.inputValue()).includes(name))return ((await input.getAttribute('aria-label'))||'').replace('Nombre ','');throw Error(`No está ${name}`);};
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('la fila dice qué canto lleva cada lado y desde ahí se cambia, en una sola operación',async({page},info)=>{
 test.setTimeout(90_000);await boot(page,info.outputDir);await generate(page);
 await expect(lines(page,'P01')).toHaveText([/^(Largo|Ancho) .+: Canto Blanco$/]);const before=await lines(page,'P01').allTextContents();
 await open(page,'P01');const dialog=menu(page);
 await expect(dialog.getByRole('combobox',{name:'Canto'}).locator('option:checked')).toHaveText('Canto Blanco');
 await expect(dialog.getByRole('button',{name:'Aplicar',exact:true})).toBeDisabled();await expect(dialog.getByRole('status')).toHaveText('Cambia solo esta pieza.');await expect(dialog.getByRole('checkbox')).toHaveCount(0);
 await dialog.getByRole('combobox',{name:'Canto'}).selectOption({label:'Canto Roble'});
 await dialog.getByRole('button',{name:/^Ancho izquierdo:/}).click();await dialog.getByRole('button',{name:/^Ancho derecho:/}).click();
 await expect(dialog.getByRole('button',{name:'Ancho izquierdo: Canto Roble',exact:true})).toHaveAttribute('aria-pressed','true');
 for(const [width,height] of [[1536,864],[1100,700],[440,800]]){
  await page.setViewportSize({width,height});await page.evaluate(()=>window.dispatchEvent(new Event('resize')));
  await expect.poll(()=>dialog.evaluate(node=>{const box=node.getBoundingClientRect();return box.left>=0&&box.top>=0&&box.right<=innerWidth&&box.bottom<=innerHeight&&node.scrollWidth<=node.clientWidth;})).toBe(true);
  await page.screenshot({path:resolve(info.outputDir,`menu-${width}.png`)});
 }
 await page.setViewportSize({width:1536,height:864});
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include('.edge-menu').analyze();expect(violations.map(v=>v.id)).toEqual([]);
 await dialog.getByRole('button',{name:'Aplicar',exact:true}).click();await expect(dialog).toHaveCount(0);
 await expect(page.getByText('Cantos de P01 cambiados en 1 pieza. Ctrl+Z en SketchUp lo deshace.',{exact:true})).toBeVisible();
 // La tabla se relee sola y lo muestra; Ctrl+Z en SketchUp lo devuelve.
 await expect(lines(page,'P01')).toHaveText([...before,'Los 2 anchos: Canto Roble'],{timeout:15_000});await idle(page);
 await page.screenshot({path:resolve(info.outputDir,'tabla.png')});expect(calls.filter(action=>action==='piece_edges_apply')).toHaveLength(1);
 await send('__undo_model');await page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-analysis-state',{detail:{stale:true,message:'Cambió el modelo.'}})));
 await expect(lines(page,'P01')).toHaveText(before,{timeout:15_000});
});

test('por defecto cambia todas las iguales; «Solo esta pieza» deja las otras como estaban; tocar otra vez saca el canto',async({page},info)=>{
 test.setTimeout(90_000);await boot(page,info.outputDir);await generate(page);
 await furniture(page,'Alacena M02');const code=await codeOf(page,'Estante doble');await expect(lines(page,code)).toHaveText(['Sin canto']);
 await open(page,code);await expect(menu(page).getByRole('status')).toHaveText('Cambia en las 2 piezas iguales.');
 await menu(page).getByRole('button',{name:'Los 4 lados',exact:true}).click();await menu(page).getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(lines(page,code)).toHaveText([/^Los 4 lados: Canto /],{timeout:15_000});await idle(page);
 await furniture(page,'Alacena M03');const twin=await codeOf(page,'Estante doble');await expect(lines(page,twin)).toHaveText([/^Los 4 lados: Canto /]);
 // En esta, sin el largo superior, y solo en esta.
 await open(page,twin);await menu(page).getByRole('button',{name:/^Largo superior:/}).click();await expect(menu(page).getByRole('button',{name:'Largo superior: Sin canto',exact:true})).toBeVisible();
 await menu(page).getByRole('checkbox',{name:'Solo esta pieza'}).check();await expect(menu(page).getByRole('status')).toHaveText('Cambia solo esta pieza.');
 await menu(page).getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(lines(page,twin)).toHaveText([/^Largo inferior y los 2 anchos: Canto /],{timeout:15_000});await idle(page);
 await furniture(page,'Alacena M02');await expect(lines(page,code)).toHaveText([/^Los 4 lados: Canto /]);
 // Escape cierra sin cambiar nada y devuelve el foco a la fila.
 const writes=calls.filter(action=>action==='piece_edges_apply').length;await open(page,code);await page.keyboard.press('Escape');await expect(menu(page)).toHaveCount(0);
 await expect(row(page,code).locator('button.piece-edges')).toBeFocused();expect(calls.filter(action=>action==='piece_edges_apply')).toHaveLength(writes);
});
