import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,readdir,mkdir,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';

// 0.8.56 · «Cambiar por otro…»: Blanco → Roble en toda la obra, de punta a punta. UI empaquetada + controlador Ruby real con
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
 await page.exposeFunction('nativeRequest56',raw);
 await page.addInitScript({content:'window.sketchup={request(raw){window.nativeRequest56(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
}
async function generate(page:Page){await rail(page,'Muebles').click();await page.getByRole('button',{name:/^Generar guías? /}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();await idle(page);}
const boards=(page:Page)=>page.getByRole('list',{name:'Materiales y espesores del proyecto'});
/** Los TXT que exporta la pantalla de Maderera, por nombre de archivo. */
async function txts(page:Page){
 await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
 await page.getByRole('button',{name:'Exportar todos los TXT…'}).click();
 const files=async()=>(await readdir(out,{recursive:true})).map(String).filter(name=>name.endsWith('.txt')&&!name.includes('.planos-santo-'));
 await expect(page.locator('.workshop-live')).toContainText('TXT guardados');await expect.poll(async()=>(await files()).length).toBeGreaterThan(0);await idle(page);
 return Object.fromEntries(await Promise.all((await files()).sort().map(async name=>[name.split('/').pop()!,await readFile(resolve(out,name),'utf8')] as const)));
}
const ficha=(page:Page)=>page.getByRole('dialog',{name:/^Propiedades del material/});
const dialog=(page:Page)=>page.getByRole('dialog',{name:/^Cambiar «/});
async function openChange(page:Page,name:string,folder=''){
 await rail(page,'Materiales').click();await page.getByRole('article',{name:`Material ${name}`,exact:true}).locator('.material-card-select').click();
 if(folder)await shots(page,folder,'ficha','.material-properties');
 await ficha(page).getByRole('button',{name:'Cambiar por otro…',exact:true}).click();await expect(dialog(page)).toBeVisible();
}
const status=(page:Page)=>dialog(page).getByRole('status');
const axe=async(page:Page,scope:string)=>(await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include(scope).analyze()).violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`);
/** A los tres tamaños: nada cortado de costado ni fuera de la ventana y un solo botón oscuro. */
async function shots(page:Page,folder:string,label:string,section:string){
 const size=page.viewportSize()!;
 for(const [width,height] of [[1536,864],[1100,700],[440,800]]){
  await page.setViewportSize({width,height});
  await expect.poll(()=>page.locator(section).evaluate(node=>{const all=node.getBoundingClientRect();return [all.top<0||all.bottom>innerHeight+1?'alto':'',...[node,...node.querySelectorAll('button,select,p,li,strong,label')].filter(part=>{const box=part.getBoundingClientRect();return box.left<-1||box.right>innerWidth+1||(part.tagName==='BUTTON'&&part.scrollWidth>part.clientWidth+1);}).map(part=>part.textContent)].filter(Boolean);}),{message:`${label} a ${width}`}).toEqual([]);
  await expect(page.locator(`${section} button.primary`)).toHaveCount(1);
  await page.screenshot({path:resolve(folder,`${label}-${width}.png`)});
 }
 await page.setViewportSize(size);
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('Blanco → Roble en toda la obra: se ve antes, se cambia de una vez, y Piezas, Maderera, Planos y el TXT siguen solos',async({page},info)=>{
 test.setTimeout(120_000);await boot(page,info.outputDir);await generate(page);await rail(page,'Maderera').click();
 await expect(boards(page).getByRole('button',{name:/Blanco 18/})).toBeVisible();const before=await txts(page);
 const named=(files:Record<string,string>,name:string)=>Object.entries(files).find(([file])=>file.includes(name))?.[1];
 expect(Object.keys(before)).toHaveLength(3);
 const pieces=(text='')=>text.trim().split(/\r?\n/).filter(Boolean);
 // Antes de aplicar: cuántas, de qué muebles, qué cantos quedan y qué no se puede.
 await openChange(page,'Blanco 18',info.outputDir);await expect(status(page)).toHaveText('9 piezas en 3 muebles. Ctrl+Z en SketchUp lo deshace.');
 await expect(dialog(page).getByRole('list',{name:'Muebles con este material'}).getByRole('listitem')).toHaveText(['Bajo M014 piezas','Alacena M023 piezas','Alacena M033 piezas']);
 const apply=dialog(page).locator('button.primary');await expect(apply).toBeDisabled();
 const target=dialog(page).getByLabel('Placa nueva',{exact:true});await expect(target).toBeFocused();
 await expect(target.locator('option')).toHaveText(['Elegí una placa','Fondo 3','Roble 18']);await target.selectOption({label:'Roble 18'});
 await expect(dialog(page)).toContainText('No cambia: 1 pieza');await expect(dialog(page)).toContainText('Zócalo (Alacena M03)');await expect(dialog(page)).toContainText('Bloqueadas en SketchUp');
 const edge=dialog(page).getByLabel(/^Canto Blanco/);await expect(edge).toHaveValue('');await expect(edge.locator('option:checked')).toHaveText('Dejar «Canto Blanco»');
 await expect(edge.locator('optgroup').first()).toHaveAttribute('label','Compatibles con Roble 18');await edge.selectOption({label:'Canto Roble'});
 await expect(apply).toBeEnabled();await expect(apply).toHaveText('Cambiar 9 piezas');expect(await axe(page,'.material-change')).toEqual([]);await shots(page,info.outputDir,'cambiar','.material-change');
 expect(calls).not.toContain('material_change_apply');
 await apply.click();await expect(dialog(page)).toHaveCount(0);
 await expect(page.getByText('9 piezas pasaron de «Blanco 18» a «Roble 18». 1 pieza no cambió. Ctrl+Z en SketchUp lo deshace.',{exact:true})).toBeVisible();
 // Nadie toca «Actualizar»: cada módulo ya muestra la placa nueva.
 await rail(page,'Piezas').click();const group=(name:string)=>page.locator('.cutlist-group').filter({has:page.getByRole('heading',{name:new RegExp(name)})});
 await expect(group('Roble 18')).toContainText('Estante doble',{timeout:30_000});await expect(group('Blanco 18')).toContainText('Zócalo');await expect(group('Blanco 18')).not.toContainText('Estante');
 await rail(page,'Maderera').click();await expect(boards(page).getByRole('button',{name:/Roble 18/})).toBeVisible();await idle(page);
 const after=await txts(page);
 // Las 9 están en el TXT de Roble con las mismas medidas y cantos; en el de Blanco queda la bloqueada; el fondo, idéntico.
 expect([...pieces(named(after,'Blanco')),...pieces(named(after,'Roble'))].sort()).not.toEqual([]);
 const total=(text?:string)=>pieces(text).reduce((sum,line)=>sum+Number(line.split('\t')[0]),0);
 expect([total(named(before,'Blanco')),total(named(before,'Roble'))]).toEqual([10,2]);expect([total(named(after,'Blanco')),total(named(after,'Roble'))]).toEqual([1,11]);expect(named(after,'Fondo')).toBe(named(before,'Fondo'));
 const units=(text?:string)=>pieces(text).flatMap(line=>{const cells=line.split('\t');return Array.from({length:Number(cells[0])},()=>cells.slice(1).join('\t'));});
 expect([...units(named(after,'Blanco')),...units(named(after,'Roble'))].sort()).toEqual([...units(named(before,'Blanco')),...units(named(before,'Roble'))].sort());
 await rail(page,'Planos A4').click();await expect(page.locator('#module-content')).toContainText('Roble 18');
 // Un solo Deshacer: los TXT vuelven idénticos.
 await send('__undo_model');await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));
 await rail(page,'Piezas').click();await expect(group('Blanco 18')).toContainText('Estante doble',{timeout:30_000});
 await rail(page,'Maderera').click();await idle(page);expect(await txts(page)).toEqual(before);
});

test('solo algunos muebles: el estante compartido con otro mueble no se cambia a escondidas; un canto se cambia aparte',async({page},info)=>{
 await boot(page,info.outputDir);await openChange(page,'Blanco 18');await dialog(page).getByLabel('Placa nueva',{exact:true}).selectOption({label:'Roble 18'});
 await dialog(page).getByRole('radio',{name:'Solo algunos muebles'}).check();
 for(const name of ['Bajo M01','Alacena M03'])await dialog(page).getByRole('checkbox',{name:new RegExp(`^${name}`)}).uncheck();
 await expect(status(page)).toHaveText('2 piezas en 1 mueble. Ctrl+Z en SketchUp lo deshace.');await expect(dialog(page)).toContainText('Son el mismo componente que hay en «Alacena M03», que no elegiste.');
 await shots(page,info.outputDir,'algunos','.material-change');
 await dialog(page).getByRole('checkbox',{name:/^Alacena M02/}).uncheck();await expect(status(page)).toHaveText('Elegí al menos un mueble.');await expect(dialog(page).locator('button.primary')).toBeDisabled();
 await dialog(page).getByRole('checkbox',{name:/^Alacena M02/}).check();await dialog(page).getByRole('button',{name:'Cambiar 2 piezas',exact:true}).click();
 await expect(page.getByText(/^2 piezas pasaron de «Blanco 18» a «Roble 18»\. 1 pieza no cambió\./)).toBeVisible();
 // Un canto se cambia solo por otro canto.
 await openChange(page,'Canto Blanco');await expect(dialog(page).getByRole('heading',{level:2})).toHaveText('Cambiar «Canto Blanco» por otro canto');
 await expect(dialog(page).getByLabel('Canto nuevo',{exact:true}).locator('option')).toHaveText(['Elegí un canto','Canto Roble']);
 // Escape cierra sin escribir y el foco vuelve a la tarjeta.
 const writes=calls.filter(call=>call==='material_change_apply').length;await page.keyboard.press('Escape');await expect(dialog(page)).toHaveCount(0);
 await expect(page.getByRole('article',{name:'Material Canto Blanco',exact:true}).locator('.material-card-select')).toBeFocused();expect(calls.filter(call=>call==='material_change_apply')).toHaveLength(writes);
});

test('si el modelo cambió después de mirar, no se cambia nada, se dice y se vuelve a contar',async({page},info)=>{
 await boot(page,info.outputDir);await openChange(page,'Blanco 18');await dialog(page).getByLabel('Placa nueva',{exact:true}).selectOption({label:'Roble 18'});
 const button=dialog(page).locator('button.primary');await expect(button).toHaveText('Cambiar 9 piezas');await expect(button).toBeEnabled();
 const ids=await send<Record<string,string>>('__ids');await send('__delete',{id:ids['Alacena M02']});await button.click();
 await expect(dialog(page).getByRole('alert')).toContainText('no se cambió nada');await expect(button).toHaveText('Cambiar 6 piezas');await expect(button).toBeEnabled();
 await button.click();await expect(page.getByText(/^6 piezas pasaron de/)).toBeVisible();
});
