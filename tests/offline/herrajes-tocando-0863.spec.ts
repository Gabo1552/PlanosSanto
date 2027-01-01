import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {cutPiece} from '../fixtures/hardwareFixture';

// 0.8.63 · La pantalla Herrajes prende la herramienta de SketchUp y muestra lo que dejó. UI empaquetada + controlador
// Ruby real con dobles; Piezas, la herramienta y lo dibujado (muebles SINTÉTICOS) se simulan acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],owner='',calls:string[]=[],refuse='';
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];calls=[];refuse='';
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action}=JSON.parse(raw),ok=(result:unknown)=>({version:1,id,error:null,result});
  if(action==='cutlist')return ok({schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:owner,name:'Bajo'}],sections:[],edgeSections:[],pieces:['Puerta','Tablero','Puerta corrediza'].map((name,i)=>cutPiece([`${owner}/${i+1}`],{name,code:`P0${i+1}`,furnitureId:owner,furnitureName:'Bajo'}))});
  if(action==='hardware_status')return ok({status:[],roles:{}});
  if(action==='hardware_pick_start'||action==='smart_tool_stop'){calls.push(action);return refuse?{version:1,id,error:refuse,result:null}:ok({toolState:{active:action==='hardware_pick_start',mode:'hardware'}});}
  const reply=await new Promise<Reply>(done=>{pending.set(id,done);if(!child.stdin.writableEnded)child.stdin.write(raw+'\n');});
  if(action==='generate'&&reply.result?.document)owner=reply.result.document.furniture[0].id;
  return reply;
 });
 await page.addInitScript({content:'window.sketchup={request(raw){window.planosRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({contentType:name.endsWith('html')?'text/html':name.endsWith('css')?'text/css':'text/javascript',body:await readFile(`sketchup_offline/build/planos_santo/ui/${name}`)});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await page.getByRole('checkbox',{name:/Otro mueble/}).uncheck();
 await page.getByRole('button',{name:'Generar guías (1)',exact:true}).click();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const send=(page:Page,name:string,detail:unknown)=>page.evaluate(([event,value])=>window.dispatchEvent(new CustomEvent(event as string,{detail:value})),[name,detail]);

test('prende la herramienta, muestra lo que puso y la apaga',async({page},info)=>{
 await boot(page,info.outputDir);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),toggle=view.getByRole('button',{name:'Poner tocando',exact:true}),hint=view.getByText('elegí Puerta, Cajón, Corrediza, Pistón, Tirador, Cerradura o LED arriba en la vista');
 await expect(toggle).toHaveAttribute('aria-pressed','false');await expect(hint).toHaveCount(0);
 await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','true');await expect(hint).toBeVisible();
 // Un clic en SketchUp: bisagras en la puerta y rieles en el tablero elegido como corrediza.
 await send(page,'planos-santo-hardware-changed',{status:[{furnitureId:owner,furnitureName:'Bajo',hinges:2,runners:0,rails:2,sides:{[`${owner}/1`]:'right'}}],roles:{[`${owner}/1`]:'door',[`${owner}/2`]:'sliding'}});
 await expect(view.locator('.hardware-placed')).toHaveText('En el modelo: 2 bisagras y 2 rieles');
 // La puerta dice lo mismo que su nombre: no se lista; el tablero sí.
 await expect(view.locator('.hardware-chips li')).toHaveText([/Tablero.*: puerta corrediza/]);
 await expect(view.getByText('Cambiaste el lado de alguna puerta')).toHaveCount(0);
 expect((await new AxeBuilder({page}).include('section.hardware').analyze()).violations).toEqual([]);
 await page.screenshot({path:info.outputPath('prendida.png')});
 await page.setViewportSize({width:440,height:900});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('angosta.png')});await page.setViewportSize({width:1280,height:800});
 // Esc en SketchUp; prendida otra vez, el mismo botón la apaga.
 await send(page,'planos-santo-smart-paint',{active:false,mode:'hardware'});await expect(toggle).toHaveAttribute('aria-pressed','false');await expect(hint).toHaveCount(0);
 await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','true');await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','false');
 expect(calls).toEqual(['hardware_pick_start','hardware_pick_start','smart_tool_stop']);
 // Prendida desde la barra de SketchUp (la ventana solo se entera) sigue al ir a otro módulo.
 await send(page,'planos-santo-smart-paint',{active:true,mode:'hardware'});await expect(hint).toBeVisible();
 await rail(page,'Muebles').click();await rail(page,'Herrajes').click();expect(calls).toHaveLength(3);
});
test('si no puede arrancar, dice por qué',async({page},info)=>{
 await boot(page,info.outputDir);await rail(page,'Herrajes').click();refuse='Terminá o cancelá la vista previa de importación antes de poner herrajes.';
 const view=page.locator('section.hardware'),toggle=view.getByRole('button',{name:'Poner tocando',exact:true});
 await toggle.click();await expect(view.getByRole('alert')).toContainText('Terminá o cancelá la vista previa');await expect(toggle).toHaveAttribute('aria-pressed','false');
});
