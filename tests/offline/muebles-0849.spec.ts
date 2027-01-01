import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {listLeftOpen} from './fixtures/modules';

// 0.8.49 · Muebles: no se pierde lo elegido ni el módulo escrito a mano; Ctrl+S desde una lista. UI empaquetada +
// controlador Ruby real con dobles de la API (names_bridge_driver.rb). No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
type Scan={selected:string[];guide:{selection:string[]};tree:{roots:unknown[]}};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:{action:string;data:Record<string,unknown>}[],errors:string[];
// The double has no selection and no saved guide: the test says what the scan answers.
let selection:string[]|undefined,stored:string[]|undefined;
function native(message:string):Promise<Reply>{return new Promise(resolve=>{const msg=JSON.parse(message);pending.set(msg.id,resolve);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function boot(page:Page,folder:string,selected?:string[],saved?:string[]){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];selection=selected;stored=saved;
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('mueblesRequest',async(raw:string)=>{const msg=JSON.parse(raw);calls.push({action:msg.action,data:msg.data});
  const reply=await native(raw);
  if(msg.action==='scan'&&selection&&reply.result)(reply.result as Scan).selected=selection;
  if(msg.action==='scan'&&stored&&reply.result)(reply.result as Scan).guide.selection=stored;
  return reply;});
 await page.addInitScript({content:'window.sketchup={request(raw){window.mueblesRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

const tabs=(page:Page)=>page.getByRole('navigation',{name:'Guías por mueble'}).getByRole('button');
const generated=()=>calls.filter(call=>call.action==='generate').map(call=>call.data.ids);

test('entrar a Muebles con algo seleccionado en SketchUp abre la guía guardada completa y muestra lo seleccionado',async({page},info)=>{
 await boot(page,info.outputDir,['2'],['1','2']);
 await rail(page,'Muebles').click();
 await expect(tabs(page)).toHaveCount(2);await expect(tabs(page).filter({hasText:'Otro mueble'})).toHaveClass(/active/);
 expect(generated()).toEqual([['1','2']]);
});

test('lo que se marcó a mano no lo cambia la selección de SketchUp',async({page},info)=>{
 await boot(page,info.outputDir,['2']);
 const chooser=page.locator('#furniture-chooser');
 await chooser.locator('details.tree-rest > summary').click();
 await chooser.getByRole('checkbox',{name:'Bajo Mesada 2 piezas',exact:true}).check();
 await chooser.getByRole('checkbox',{name:'Otro mueble 1 pieza',exact:true}).uncheck();
 await rail(page,'Materiales').click();await rail(page,'Muebles').click();
 await expect(tabs(page)).toHaveCount(1);expect(generated()).toEqual([['1']]);
});

test('el módulo escrito a mano queda en el nombre del mueble y sigue después de guardar; Ctrl+S con el foco en una lista',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await expect(rail(page,'Muebles')).toHaveAttribute('aria-current','page');
 const name=page.getByLabel('Nombre del mueble',{exact:true}),code=page.getByLabel('Módulo de este mueble');
 await page.getByLabel('Abreviatura de la obra').fill('SB');
 await name.fill('SB M7 Bajo');await expect(code).toHaveValue('M7');
 await code.fill('M08');await expect(name).toHaveValue('SB M08 Bajo');
 await page.evaluate(()=>{const list=document.createElement('select');list.id='lista';document.body.append(list);list.focus();});
 await page.keyboard.press('Control+s');
 await expect.poll(()=>calls.filter(call=>call.action==='save').length).toBe(1);
 await expect(code).toHaveValue('M08');await expect(name).toHaveValue('SB M08 Bajo');
 const saved=calls.find(call=>call.action==='save')!.data.furniture as {groupName:string;naming:{moduleCode:string}}[];
 expect(saved[0]).toMatchObject({groupName:'SB M08 Bajo',naming:{moduleCode:'M08'}});
});
