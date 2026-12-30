import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';

// 0.8.68 · Medidas del taller en Muebles y Maderera. UI empaquetada + controlador Ruby real con un modelo sintético: NO es SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
type Item=Record<string,unknown>&{id:string};type Library={catalog:{revision:number;items:Item[]}};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],calls:string[],ids:Record<string,string>,sheetFails=false;
function raw(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);if(child.stdin.writableEnded){done({version:1,id:msg.id,result:null,error:'Driver cerrado.'});return;}calls.push(msg.action);
 if(sheetFails&&msg.action==='order_references_partial'){done({version:1,id:msg.id,result:null,error:'Falta vincular una placa.'});return;}
 pending.set(msg.id,done);child.stdin.write(message+'\n');});}
const send=async<T=unknown>(action:string,data:unknown={})=>{const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action,data}));if(reply.error)throw Error(reply.error);return reply.result as T;};
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const idle=(page:Page)=>expect(page.locator('.ux-busy')).toHaveCount(0);
/** Un cambio hecho en SketchUp: la ventana se entera y se actualiza sola. */
async function inModel(page:Page,action:string,data:unknown={}){const result=await send(action,data);await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));return result;}
async function boot(page:Page,folder:string,model:'uno'|'tres'|'cuarenta',library=true,env:Record<string,string>={}){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];sheetFails=false;
 child=spawn(ruby,['sketchup_offline/test/control_bridge_driver.rb',folder,model],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data'),...env}});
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
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
}
/** Muebles con las guías de todos los muebles del modelo. */
async function generate(page:Page){await page.getByRole('button',{name:/^Generar guías? /}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();await idle(page);}
const axe=async(page:Page,scope:string)=>(await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include(scope).analyze()).violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`);
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

const panel=(page:Page)=>page.getByRole('region',{name:'Medidas del taller'});
const notice=(page:Page)=>page.getByRole('status',{name:'Medidas del taller'});
const issues=(page:Page)=>panel(page).getByRole('list',{name:'Medidas para revisar'}).getByRole('listitem');

test('Muebles avisa lo que se pasa, lleva a la pieza y se actualiza solo con el modelo',async({page},info)=>{
 await boot(page,info.outputDir,'uno',false);await rail(page,'Muebles').click();await generate(page);
 // El mueble de prueba tiene sus dos puertas a 4 mm.
 await expect(issues(page)).toHaveText(['Frentes P06 y P07: 4 mm de luz; van 3.Está bien']);await expect(panel(page)).toContainText('1 para revisar');
 await inModel(page,'__resize',{id:ids['Bajo M01'],name:'Piso',dims:[764,560,25]});await idle(page);
 await expect(issues(page)).toHaveCount(2);await expect(issues(page).first()).toContainText('Pieza P03: 25 mm de espesor; se usa 18 o 36.');
 await issues(page).first().getByRole('button',{name:'Ver P03'}).click();
 await expect(page.locator('tr[data-piece-row][aria-selected=true]')).toContainText('P03');await expect(page.locator('tr[data-piece-row][aria-selected=true]')).toBeInViewport();await expect(page.getByLabel('Nombre P03',{exact:true})).not.toBeFocused();await expect(panel(page).getByRole('button',{name:'Ver P03'})).toHaveAttribute('aria-pressed','true');
 expect(await axe(page,'.measures')).toEqual([]);
 for(const [width,height] of [[1536,864],[1100,760],[440,900]]){await page.setViewportSize({width,height});await panel(page).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath(`medidas-${width}.png`)});
  expect(await panel(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);}
});

test('los límites se editan, un campo vacío no controla y quedan para la próxima vez',async({page},info)=>{
 await boot(page,info.outputDir,'uno',false);await rail(page,'Muebles').click();await generate(page);
 const edit=panel(page).getByRole('button',{name:'Límites',exact:true}),field=(name:string)=>panel(page).getByLabel(`${name} en mm`);
 await edit.click();await expect(field('Luz entre frentes')).toHaveValue('3');await expect(field('Espesores de placa')).toHaveValue('18 y 36');
 await field('Luz entre frentes').fill('4');await field('Luz entre frentes').press('Enter');await expect(issues(page)).toHaveCount(0);await expect(panel(page)).toContainText('Todo dentro de los límites');
 await field('Luz de un estante').fill('700');await field('Luz de un estante').blur();await expect(issues(page)).toHaveText(['Estante P04: 764 de luz sin apoyo; hasta 700.Está bien']);
 // Algo que no vale no se guarda y se marca.
 await field('Luz de un estante').fill('ocho');await expect(field('Luz de un estante')).toHaveAttribute('aria-invalid','true');await field('Luz de un estante').blur();await expect(field('Luz de un estante')).toHaveValue('700');
 await field('Luz de un estante').fill('');await field('Luz de un estante').press('Enter');await expect(issues(page)).toHaveCount(0);
 expect(await axe(page,'.measures')).toEqual([]);await page.setViewportSize({width:1536,height:864});await panel(page).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('limites-1536.png')});
 await page.setViewportSize({width:440,height:900});await panel(page).scrollIntoViewIfNeeded();await page.waitForTimeout(400);await page.screenshot({path:info.outputPath('limites-440.png')});
 await page.reload();await rail(page,'Muebles').click();await expect(page.getByLabel('Nombre P01',{exact:true}).or(page.getByRole('button',{name:/^Generar guías? /}))).toBeVisible();
 if(!await panel(page).isVisible())await generate(page);
 await expect(panel(page)).toContainText('Todo dentro de los límites');await edit.click();await expect(field('Luz de un estante')).toHaveValue('');await expect(field('Luz entre frentes')).toHaveValue('4');
 await panel(page).getByRole('button',{name:'Volver a los de fábrica'}).click();await expect(field('Luz de un estante')).toHaveValue('800');await expect(issues(page)).toHaveCount(1);
});

test('Maderera resume antes de cortar y «Está bien» saca el aviso hasta que la medida cambia',async({page},info)=>{
 await boot(page,info.outputDir,'uno');await inModel(page,'__copy',{name:'Bajo M02'});await rail(page,'Muebles').click();
 await generate(page);await rail(page,'Maderera').click();
 await expect(notice(page)).toContainText(/fuera de los límites del taller en /);await page.setViewportSize({width:1280,height:800});await page.screenshot({path:info.outputPath('maderera-1280.png')});
 await notice(page).getByRole('button',{name:'Revisar',exact:true}).click();await expect(issues(page)).toHaveCount(1);
 await issues(page).getByRole('button',{name:/^Está bien/}).click();await expect(issues(page)).toHaveCount(0);await expect(panel(page)).toContainText('1 aviso dado por bueno');
 await expect(panel(page).getByRole('button',{name:'Límites',exact:true})).toBeFocused();
 await inModel(page,'__resize',{id:ids['Bajo M01'],name:'Puerta izq',dims:[395,18,716]});await idle(page);
 await expect(issues(page)).toHaveText(['Frentes P06 y P07: 5 mm de luz; van 3.Está bien']);
 await panel(page).getByRole('button',{name:/^Está bien/}).click();await expect(issues(page)).toHaveCount(0);
 await panel(page).getByRole('button',{name:'Volver a mostrar',exact:true}).click();await expect(issues(page)).toHaveCount(1);
});

// 0.9.1
test('lo elegido en Herrajes cuenta: dos puertas marcadas como corredizas no se miden entre sí',async({page},info)=>{
 await boot(page,info.outputDir,'uno',false);await rail(page,'Muebles').click();await generate(page);await expect(issues(page)).toHaveCount(1);
 const pieces=(await send<{document:{furniture:{children?:unknown[]}[]}}>('generate',{ids:[ids['Bajo M01']]})).document.furniture[0].children as {id:string;name:string}[],doors=pieces.filter(p=>p.name.startsWith('Puerta')).map(p=>p.id);
 expect(doors).toHaveLength(2);await send('hardware_role',{pieceIds:doors,role:'sliding'});await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-hardware-changed')));await expect(issues(page)).toHaveCount(0);
 await send('hardware_role',{pieceIds:doors,role:null});await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-hardware-changed')));await expect(issues(page)).toHaveCount(1);
});

test('«Está bien» en un modelo nuevo sigue valiendo al guardarlo por primera vez',async({page},info)=>{
 await boot(page,info.outputDir,'uno',false,{PLANOS_SANTO_MODEL_FILE:''});await rail(page,'Muebles').click();await generate(page);
 await issues(page).getByRole('button',{name:/^Está bien/}).click();await expect(issues(page)).toHaveCount(0);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral corto');await page.getByLabel('Nombre P01',{exact:true}).blur();
 await page.getByRole('button',{name:'Guardar guía',exact:true}).first().click();await expect(page.getByText('Guía y archivo SketchUp guardados.')).toBeVisible();await idle(page);
 await expect(panel(page)).toContainText('1 aviso dado por bueno');await expect(issues(page)).toHaveCount(0);
});
