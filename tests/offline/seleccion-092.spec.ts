import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {listLeftOpen} from './fixtures/modules';

// 0.9.2 · La ventana trabaja con lo seleccionado en SketchUp; sin nada seleccionado, con todo el modelo. UI empaquetada +
// controlador Ruby real con dobles de la API (names_bridge_driver.rb). La selección la dice la prueba: no es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:{action:string;data:Record<string,unknown>}[],errors:string[],selection:string[];
function native(message:string):Promise<Reply>{return new Promise(resolve=>{const msg=JSON.parse(message);pending.set(msg.id,resolve);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function boot(page:Page,folder:string,selected:string[]=[]){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];selection=selected;
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('seleccionRequest',async(raw:string)=>{const msg=JSON.parse(raw);calls.push({action:msg.action,data:msg.data});
  const reply=await native(raw);if(msg.action==='selection')reply.result={paths:selection,inside:false};if(msg.action==='scan'&&reply.result)(reply.result as {selected:string[]}).selected=selection;return reply;});
 await page.addInitScript({content:'window.sketchup={request(raw){window.seleccionRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');await opened(page);
}
const opened=async(page:Page)=>{await expect.poll(()=>calls.some(call=>call.action==='scan')).toBe(true);await expect(page.locator('.ux-busy')).toHaveCount(0);};
/** Lo que manda SketchUp al cambiar la selección (offline.rb notify_selection). */
const select=(page:Page,paths:string[],inside=false)=>{selection=paths;return page.evaluate(detail=>window.dispatchEvent(new CustomEvent('planos-santo-selection',{detail})),{paths,inside});};
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const notice=(page:Page)=>page.getByRole('status',{name:'Selección de SketchUp',exact:true});
const button=(page:Page,name:string)=>notice(page).getByRole('button',{name,exact:true});
const tabs=(page:Page)=>page.getByRole('navigation',{name:'Guías por mueble'}).getByRole('button');
const generated=()=>calls.filter(call=>call.action==='generate').map(call=>call.data.ids);
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('trabaja con lo seleccionado; con otra selección ofrece volver a generar y sigue en la misma sección',async({page},info)=>{
 await boot(page,info.outputDir,['1']);
 await rail(page,'Piezas').click();await expect.poll(generated).toEqual([['1']]);await expect(page.locator('.ux-busy')).toHaveCount(0);
 // Es a propósito: no avisa que falta el otro mueble ni ofrece nada.
 await expect(page.getByRole('status',{name:'Fuera de la guía'})).toHaveCount(0);await expect(notice(page)).toHaveCount(0);
 // Mirar una pieza del mismo mueble o deseleccionar no cambia nada.
 await select(page,['1/11']);await select(page,[]);await expect(notice(page)).toHaveCount(0);
 await select(page,['2']);await expect(notice(page)).toContainText('Seleccionaste algo distinto en SketchUp: «Otro mueble». La guía es de «Bajo Mesada».');
 expect(generated()).toEqual([['1']]);
 await page.screenshot({path:info.outputPath('aviso.png')});
 await button(page,'Volver a generar').click();
 await expect.poll(generated).toEqual([['1'],['2']]);await expect(notice(page)).toHaveCount(0);
 await expect(rail(page,'Piezas')).toHaveAttribute('aria-current','page');
 await rail(page,'Muebles').click();await expect(tabs(page)).toHaveCount(1);await expect(tabs(page)).toContainText('Otro mueble');
});

test('sin nada seleccionado va todo el modelo, y antes de generar lo elegido sigue a la selección',async({page},info)=>{
 await boot(page,info.outputDir);await rail(page,'Muebles').click();
 const generate=(count:number)=>page.getByRole('button',{name:`Generar guías (${count})`,exact:true}),chooser=page.locator('#furniture-chooser');
 await expect(generate(2)).toBeVisible();await expect(chooser).toContainText('Nada seleccionado en SketchUp: va todo el modelo');
 await select(page,['2']);await expect(generate(1)).toBeVisible();await expect(chooser).toContainText('1 en la selección de SketchUp');
 await expect(chooser.getByRole('checkbox',{name:'Otro mueble 1 pieza',exact:true})).toBeChecked();
 // Entrar a editar un grupo deja la selección vacía: no es «todo el modelo».
 await select(page,[],true);await expect(generate(1)).toBeVisible();
 await select(page,[]);await expect(generate(2)).toBeVisible();
 await select(page,['1/11']);await generate(1).click();await expect.poll(generated).toEqual([['1']]);
});

test('lo elegido a mano no lo pisa la selección que ya estaba, y «Seguir con esta guía» vale hasta seleccionar otra cosa',async({page},info)=>{
 await boot(page,info.outputDir,['2']);await rail(page,'Muebles').click();await expect(tabs(page)).toHaveCount(1);
 await page.getByRole('button',{name:'Marcar todos',exact:true}).click();await expect(tabs(page)).toHaveCount(2);await expect(notice(page)).toHaveCount(0);
 await select(page,['1']);await expect(notice(page)).toBeVisible();await button(page,'Seguir con esta guía').click();await expect(notice(page)).toHaveCount(0);
 await select(page,['2']);await expect(notice(page)).toBeVisible();await expect(tabs(page)).toHaveCount(2);
});

test('un mueble que no está en la guía también se puede sumar, con lo editado',async({page},info)=>{
 await boot(page,info.outputDir,['1']);await rail(page,'Muebles').click();const name=page.getByLabel('Nombre del mueble',{exact:true});await name.fill('Bajo pileta');
 await select(page,['2']);await button(page,'Sumarlo a la guía').click();await expect(page.getByText('«Otro mueble» se sumó a la guía.',{exact:true})).toBeVisible();
 await expect(tabs(page)).toHaveCount(2);await expect(name).toHaveValue('Bajo pileta');await expect(notice(page)).toHaveCount(0);
 // Con los dos en la guía, uno solo se puede volver a generar pero no sumar.
 await select(page,['1']);await expect(button(page,'Volver a generar')).toBeVisible();await expect(button(page,'Sumarlo a la guía')).toHaveCount(0);
});

test('con cambios sin guardar pregunta antes; guardando, lo editado vuelve al volver a generar ese mueble',async({page},info)=>{
 await boot(page,info.outputDir,['1']);await rail(page,'Muebles').click();
 const name=page.getByLabel('Nombre del mueble',{exact:true});await name.fill('Bajo pileta');
 await select(page,['2']);await button(page,'Volver a generar').click();
 const ask=page.getByRole('alertdialog',{name:'Tenés cambios sin guardar'});await expect(ask).toContainText('«Bajo pileta» sale de la guía.');
 await ask.getByRole('button',{name:'Seguir editando',exact:true}).click();await expect(name).toHaveValue('Bajo pileta');expect(generated()).toEqual([['1']]);
 await button(page,'Volver a generar').click();await ask.getByRole('button',{name:'Guardar y generar',exact:true}).click();
 await expect(tabs(page)).toContainText('Otro mueble');expect(calls.filter(call=>call.action==='save')).toHaveLength(1);
 await select(page,['1']);await button(page,'Volver a generar').click();await expect(name).toHaveValue('Bajo pileta');
 // Sin guardar: sale lo editado, no se guarda nada.
 await name.fill('Otra cosa');await select(page,['2']);await button(page,'Volver a generar').click();await ask.getByRole('button',{name:'Generar sin guardar',exact:true}).click();
 await expect(tabs(page)).toContainText('Otro mueble');expect(calls.filter(call=>call.action==='save')).toHaveLength(1);
});

test('«Usar selección de SketchUp» con cambios sin guardar lee la selección del momento, no la última avisada',async({page},info)=>{
 await boot(page,info.outputDir,['1']);await rail(page,'Muebles').click();
 await page.getByLabel('Nombre del mueble',{exact:true}).fill('Bajo pileta');
 // Se seleccionó otro mueble y SketchUp todavía no avisó.
 selection=['2'];await page.getByRole('button',{name:'Usar selección de SketchUp',exact:true}).click();
 const ask=page.getByRole('alertdialog',{name:'Tenés cambios sin guardar'});await expect(ask).toContainText('«Bajo pileta» sale de la guía.');
 await ask.getByRole('button',{name:'Generar sin guardar',exact:true}).click();await expect.poll(generated).toEqual([['1'],['2']]);
 await expect(tabs(page)).toHaveCount(1);await expect(tabs(page)).toContainText('Otro mueble');
});

test('una guía generada y sin guardar también se recuerda al volver a entrar',async({page},info)=>{
 await boot(page,info.outputDir,['1']);await rail(page,'Muebles').click();await expect(tabs(page)).toHaveCount(1);
 selection=['2'];await page.reload();await opened(page);
 await expect(notice(page)).toContainText('Seleccionaste algo distinto en SketchUp: «Otro mueble». La guía es de «Bajo Mesada».');
 await rail(page,'Muebles').click();await expect(tabs(page)).toHaveCount(1);await expect(tabs(page)).toContainText('Bajo Mesada');
 await button(page,'Volver a generar').click();await expect(tabs(page)).toContainText('Otro mueble');await expect(tabs(page)).toHaveCount(1);
 // Con lo mismo seleccionado no hay nada que ofrecer.
 await page.reload();await opened(page);await expect(notice(page)).toHaveCount(0);
 expect(calls.some(call=>call.action==='save')).toBe(false);
});

test('al volver a entrar abre la guía guardada y ofrece lo seleccionado o, sin nada, todo el modelo',async({page},info)=>{
 await boot(page,info.outputDir,['1']);await rail(page,'Muebles').click();await expect(tabs(page)).toHaveCount(1);
 await page.keyboard.press('Control+s');await expect.poll(()=>calls.some(call=>call.action==='save')).toBe(true);await expect(page.locator('.ux-busy')).toHaveCount(0);
 calls=[];selection=['2'];await page.reload();await opened(page);
 await expect(notice(page)).toContainText('Seleccionaste algo distinto en SketchUp: «Otro mueble». La guía es de «Bajo Mesada».');
 calls=[];selection=[];await page.reload();await opened(page);
 await expect(notice(page)).toContainText('No hay nada seleccionado en SketchUp. La guía es de «Bajo Mesada».');
 // Con un grupo abierto para editar no se ofrece, tampoco desde un botón de la barra con la ventana abierta.
 await select(page,[],true);await expect(notice(page)).toHaveCount(0);
 const toolbar=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-quick-action',{detail:{action:'furniture',sequence:Date.now(),selectionPaths:[]}})));
 await toolbar();await expect(page.getByRole('heading',{level:1,name:'Muebles',exact:true})).toBeVisible();await expect(notice(page)).toHaveCount(0);
 await select(page,[]);await expect(notice(page)).toBeVisible();
 await button(page,'Generar todo el modelo').click();await expect(tabs(page)).toHaveCount(2);await expect(rail(page,'Muebles')).toHaveAttribute('aria-current','page');
});
