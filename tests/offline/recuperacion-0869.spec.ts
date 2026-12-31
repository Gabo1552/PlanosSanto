import {test,expect,type BrowserContext,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {listLeftOpen} from './fixtures/modules';

// 0.8.69 · No perder trabajo. UI empaquetada + controlador Ruby real; «cerrarse de golpe» es matar el proceso de Ruby y abrir otro con
// el modelo como quedó en su archivo. NO es SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams|undefined,pending=new Map<string,(reply:Reply)=>void>(),errors:string[]=[],calls:string[]=[];
const raw=(message:string):Promise<Reply>=>new Promise(done=>{const msg=JSON.parse(message);if(!child||child.stdin.writableEnded){done({version:1,id:msg.id,result:null,error:'SketchUp cerrado.'});return;}calls.push(msg.action);pending.set(msg.id,done);child.stdin.write(message+'\n');});
const send=async<T=unknown>(action:string,data:unknown={})=>{const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action,data}));if(reply.error)throw Error(reply.error);return reply.result as T;};
/** Un SketchUp nuevo con ese archivo. */
async function open(context:BrowserContext,folder:string,file='bajo.skp',model:'uno'|'tres'='uno',before?:()=>Promise<unknown>):Promise<Page>{
 await crash();await mkdir(folder,{recursive:true});pending=new Map();calls=[];
 child=spawn(ruby,['sketchup_offline/test/control_bridge_driver.rb',folder,model],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'datos'),PLANOS_SANTO_MODEL_FILE:resolve(folder,file)}});
 child.stderr.on('data',()=>{});const waiting=pending;createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply;waiting.get(reply.id)?.(reply);waiting.delete(reply.id);});
 await before?.();
 const page=await context.newPage();await page.setViewportSize({width:1280,height:800});await page.exposeFunction('nativeRequest69',raw);
 await page.addInitScript({content:'window.sketchup={request(raw){window.nativeRequest69(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.css')?'text/css':name.endsWith('.js')?'application/javascript':'text/html'});});
 await context.setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');await rail(page,'Muebles').click();return page;
}
async function crash(page?:Page){const old=child;child=undefined;if(old&&old.exitCode===null){const gone=new Promise(done=>old.once('exit',done));old.kill('SIGKILL');await gone;}await page?.close();}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const idle=(page:Page)=>expect(page.locator('.ux-busy')).toHaveCount(0);
const name=(page:Page)=>page.getByLabel('Nombre P01',{exact:true}),notice=(page:Page)=>page.getByRole('status',{name:'Cambios recuperados'});
const generate=async(page:Page)=>{await page.getByRole('button',{name:/^Generar guías? /}).click();await expect(name(page)).toBeVisible();await idle(page);};
const copied=(page:Page)=>expect(page.getByTitle(/Copia en esta computadora: \d\d:\d\d/).first()).toBeAttached();
const rename=async(page:Page,value:string)=>{await name(page).fill(value);await name(page).blur();await copied(page);};
const axe=async(page:Page,scope:string)=>(await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include(scope).analyze()).violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`);
test.beforeEach(()=>{errors=[];});
test.afterEach(async()=>{await crash();expect(errors).toEqual([]);});

test('si se cierra de golpe, al abrir vuelve lo editado; guardado el SKP ya no hay nada que traer',async({context},info)=>{
 let page=await open(context,info.outputDir);await generate(page);await rename(page,'Lateral corto');const typed=await name(page).inputValue();await crash(page);
 page=await open(context,info.outputDir);await expect(notice(page)).toContainText(/Volvió lo que no se había guardado el \d\d\/\d\d a las \d\d:\d\d\. Guardá la guía/);await expect(name(page)).toHaveValue(typed);await idle(page);
 expect(await axe(page,'.model-missing')).toEqual([]);
 for(const [width,height] of [[1280,800],[440,900]]){await page.setViewportSize({width,height});await page.screenshot({path:info.outputPath(`volvio-${width}.png`)});expect(await notice(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);}
 await page.setViewportSize({width:1280,height:800});
 // Se cierra otra vez sin guardar: sigue estando.
 await crash(page);page=await open(context,info.outputDir);await expect(name(page)).toHaveValue(typed);await expect(notice(page)).toBeVisible();await idle(page);
 await page.getByRole('button',{name:'Guardar guía',exact:true}).first().click();await expect(notice(page)).toHaveCount(0);await idle(page);await crash(page);
 page=await open(context,info.outputDir);await expect.poll(()=>calls.includes('recovery_find')).toBe(true);await idle(page);await expect(notice(page)).toHaveCount(0);
});

test('descartar lo que volvió deja el modelo como estaba y borra la copia',async({context},info)=>{
 let page=await open(context,info.outputDir);await generate(page);const before=await name(page).inputValue();await rename(page,'Lateral corto');await crash(page);
 page=await open(context,info.outputDir);await expect(notice(page)).toBeVisible();await idle(page);await notice(page).getByRole('button',{name:'Descartar',exact:true}).click();
 await page.getByRole('alertdialog').getByRole('button',{name:'Descartar',exact:true}).click();await expect(notice(page)).toHaveCount(0);await expect.poll(()=>calls.includes('recovery_drop')).toBe(true);await idle(page);
 await expect(name(page)).toHaveValue(before);await crash(page);
 page=await open(context,info.outputDir);await expect.poll(()=>calls.includes('recovery_find')).toBe(true);await idle(page);await expect(notice(page)).toHaveCount(0);
});

test('la guía guardada en el modelo abierto vuelve si el SKP no se llegó a guardar',async({context},info)=>{
 let page=await open(context,info.outputDir);await generate(page);await rename(page,'Lateral corto');const typed=await name(page).inputValue();
 await page.evaluate(()=>{const native=window.sketchup!.request;window.sketchup!.request=text=>{const msg=JSON.parse(text);if(msg.action==='save')msg.data.saveFile=false;native(JSON.stringify(msg));};});
 await page.getByRole('button',{name:'Guardar guía',exact:true}).first().click();await expect(page.getByText(/Falta guardar el archivo \.skp/)).toBeVisible();await crash(page);
 page=await open(context,info.outputDir);await expect(notice(page)).toContainText('Volvió lo que no se había guardado');await expect(name(page)).toHaveValue(typed);
});

test('si la guía se guardó después, o el archivo es otro, pregunta antes de traer nada',async({context},info)=>{
 let page=await open(context,info.outputDir);await generate(page);await rename(page,'Lateral corto');const typed=await name(page).inputValue();await crash(page);
 // Otro archivo con los mismos muebles: ofrece y no toca la copia del original.
 page=await open(context,info.outputDir,'AutoSave_bajo.skp');await expect(notice(page)).toContainText('de «bajo.skp», con estos mismos muebles.');
 expect(await axe(page,'.model-missing')).toEqual([]);await page.screenshot({path:info.outputPath('otro-archivo.png')});
 await notice(page).getByRole('button',{name:'No son de este archivo'}).click();await expect(notice(page)).toHaveCount(0);await expect.poll(()=>calls.includes('recovery_decline')).toBe(true);await crash(page);
 // En el original, con una guía más nueva que la copia.
 page=await open(context,info.outputDir);await expect(name(page)).toHaveValue(typed);await idle(page);await page.close();
 const data=resolve(info.outputDir,'datos','recuperacion'),{readdir,copyFile}=await import('node:fs/promises'),only=(await readdir(data)).find(file=>file.endsWith('-cambios.json'))!;await copyFile(resolve(data,only),resolve(info.outputDir,'copia.json'));
 const furniture=JSON.parse(JSON.parse(await readFile(resolve(data,only),'utf8')).body).furniture as {pieces:{name:string}[]}[];furniture[0].pieces[0].name='Otro nombre';
 await send('save',{furniture,revision:0,saveFile:true,syncNames:false,workCode:null});await copyFile(resolve(info.outputDir,'copia.json'),resolve(data,only));
 page=await open(context,info.outputDir);await expect(notice(page)).toContainText('pero la guía de este archivo se guardó después o en otra computadora.');await idle(page);
 // Lo que se edita mientras el aviso espera se copia aparte, y recuperar pregunta antes de reemplazarlo.
 await generate(page);await rename(page,'Recién escrito');await notice(page).getByRole('button',{name:'Recuperar',exact:true}).click();
 const ask=page.getByRole('alertdialog');await expect(ask).toContainText('Recuperar y descartar lo que editaste recién');await ask.getByRole('button',{name:'Seguir editando',exact:true}).click();await expect(name(page)).toHaveValue('Recién escrito');await expect(notice(page)).toBeVisible();
 await notice(page).getByRole('button',{name:'Recuperar',exact:true}).click();await ask.getByRole('button',{name:'Recuperar',exact:true}).click();await expect(name(page)).toHaveValue(typed);await expect(notice(page)).toContainText('Volvió lo que no se había guardado');
});

test('«Está bien» sigue valiendo después de guardar el SKP y volver a abrirlo',async({context},info)=>{
 const issues=(page:Page)=>page.getByRole('region',{name:'Medidas del taller'}).getByRole('list',{name:'Medidas para revisar'}).getByRole('listitem');
 let page=await open(context,info.outputDir);await generate(page);await expect(issues(page)).toHaveCount(1);await issues(page).getByRole('button',{name:/^Está bien/}).click();await expect(issues(page)).toHaveCount(0);
 await name(page).fill('Lateral corto');await name(page).blur();await page.getByRole('button',{name:'Guardar guía',exact:true}).first().click();await expect(page.getByText('Guía y archivo SketchUp guardados.')).toBeVisible();await idle(page);
 await expect(issues(page)).toHaveCount(0);await crash(page);
 page=await open(context,info.outputDir);await generate(page);await expect(page.getByRole('region',{name:'Medidas del taller'})).toBeVisible();await expect(issues(page)).toHaveCount(0);
});

// 0.8.72 · Los tres casos de la revisión.
const only=async(page:Page,names:string[])=>{for(const own of ['Bajo M01','Alacena M02','Torre M03'])await page.getByRole('checkbox',{name:new RegExp(`^${own} `)}).setChecked(names.includes(own));};
const kept=async(folder:string,slot:string)=>{const data=resolve(folder,'datos','recuperacion'),{readdir}=await import('node:fs/promises'),file=(await readdir(data)).find(item=>item.endsWith(`-${slot}.json`));return file?JSON.parse(JSON.parse(await readFile(resolve(data,file),'utf8')).body).furniture.map((f:{id:string})=>f.id) as string[]:[];};

test('un archivo de antes de dibujar el mueble avisa y no pisa la copia; el autoguardado la recupera',async({context},info)=>{
 let page=await open(context,info.outputDir,'bajo.skp','tres');await only(page,['Alacena M02']);await generate(page);await rename(page,'Lateral corto');const typed=await name(page).inputValue();await crash(page);
 page=await open(context,info.outputDir);await expect(notice(page)).toContainText('1 mueble que no está en este archivo: sigue en la copia. Probá abrir el autoguardado de SketchUp.');
 await expect(notice(page).getByRole('button',{name:'Recuperar'})).toHaveCount(0);expect(await axe(page,'.model-missing')).toEqual([]);await page.screenshot({path:info.outputPath('no-esta.png')});
 await generate(page);await rename(page,'Otra cosa');await notice(page).getByRole('button',{name:'Entendido'}).click();await expect(notice(page)).toHaveCount(0);await crash(page);
 page=await open(context,info.outputDir,'AutoSave_bajo.skp','tres');await expect(notice(page)).toContainText('con estos mismos muebles.');await notice(page).getByRole('button',{name:'Recuperar',exact:true}).click();await idle(page);
 await page.getByRole('tab',{name:/Alacena M02/}).or(page.getByRole('button',{name:/^Alacena M02/})).first().click();await expect(name(page)).toHaveValue(typed);
});

test('con «cambiaron de medidas» sin contestar, lo nuevo se copia y guardar la guía no lo da por contestado',async({context},info)=>{
 const pieces=['Lateral izq','Lateral der','Piso','Estante','Fondo','Puerta izq','Puerta der'];
 const smaller=async()=>{const id=(await send<Record<string,string>>('__ids'))['Bajo M01'];for(const [i,piece] of pieces.entries())await send('__resize',{id,name:piece,dims:[300+i,200,18]});};
 let page=await open(context,info.outputDir);await generate(page);await rename(page,'Lateral corto');await crash(page);
 page=await open(context,info.outputDir,'bajo.skp','uno',smaller);await expect(notice(page)).toContainText('pero los muebles cambiaron de medidas después.');
 await generate(page);await rename(page,'Recién escrito');await crash(page);
 page=await open(context,info.outputDir,'bajo.skp','uno',smaller);await expect(name(page)).toHaveValue('Recién escrito');await idle(page);
 await page.getByRole('button',{name:'Guardar guía',exact:true}).first().click();await idle(page);await crash(page);
 page=await open(context,info.outputDir,'bajo.skp','uno',smaller);await expect(notice(page)).toContainText('pero los muebles cambiaron de medidas después.');
});

test('un mueble borrado del modelo sigue en la copia mientras el archivo lo tenga',async({context},info)=>{
 let page=await open(context,info.outputDir,'bajo.skp','tres');await only(page,['Bajo M01','Alacena M02']);await generate(page);await rename(page,'Lateral corto');const typed=await name(page).inputValue(),ids=await send<Record<string,string>>('__ids');
 await send('__delete',{id:ids['Bajo M01']});await page.evaluate(()=>window.dispatchEvent(new Event('planos-santo-document-invalidated')));await expect(page.getByText(/ya no está en el modelo/).first()).toBeVisible();await idle(page);
 await rename(page,'De la alacena');await page.waitForTimeout(1500);expect((await kept(info.outputDir,'cambios')).sort()).toEqual([ids['Alacena M02'],ids['Bajo M01']].sort());await crash(page);
 page=await open(context,info.outputDir,'bajo.skp','tres');await expect(notice(page)).toContainText('Volvió lo que no se había guardado');await idle(page);await page.getByRole('navigation',{name:'Guías por mueble'}).getByRole('button').filter({hasText:'Bajo M01'}).click();await expect(name(page)).toHaveValue(typed);
});
