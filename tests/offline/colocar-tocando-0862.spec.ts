import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {existsSync} from 'node:fs';
import {identity,type Furniture} from '../../lib/model';
import {bajo} from '../fixtures/armadoFixture';
import {cutPiece} from '../fixtures/hardwareFixture';

// 0.8.62 · «Colocar tocando»: cada pieza tocada en SketchUp coloca solo lo suyo. UI empaquetada + controlador
// Ruby real con dobles; Piezas, la herramienta, los clics y lo dibujado de este mueble SINTÉTICO se simulan acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
type Placement={pieceId:string;side:string;heightMm:number;matrix:number[]};type Placed={furnitureId:string;furnitureName:string;hinges:number;runners:number;sides:Record<string,string>;heights:Record<string,number[]>};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],owner='',status:Placed[]=[],sent:{id:string;pieceIds?:string[];placements:Placement[]}[][]=[],roles:Record<string,string>={},calls:string[]=[];
async function boot(page:Page,folder:string,make:()=>Furniture,cuts:()=>unknown){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];status=[];sent=[];roles={};calls=[];
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  if(action==='cutlist'){const pieces=cuts();return pieces?{version:1,id,error:null,result:{schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:owner,name:'Bajo'}],sections:[],pieces,totals:{pieces:7,rows:7,furniture:1,areaM2:0,edgeMeters:0},warnings:[],edges:[]}}:{version:1,id,result:null,error:'No se pudo leer el modelo.'};}
  if(action==='hardware_status')return {version:1,id,error:null,result:{status,roles}};
  if(action==='hardware_pick_start'||action==='smart_tool_stop'){calls.push(action);return {version:1,id,error:null,result:{toolState:{active:action==='hardware_pick_start',mode:'hardware'}}};}
  if(action==='hardware_role'){for(const piece of data.pieceIds)roles[piece]=data.role;return {version:1,id,error:null,result:{roles:{...roles}}};}
  if(action==='hardware_place'){
   sent.push(data.furniture);const row:Placed={furnitureId:owner,furnitureName:'Bajo',hinges:0,runners:0,sides:{},heights:{}};
   for(const p of sent.flatMap(list=>list.flatMap(f=>f.placements))){row.sides[p.pieceId]=p.side;(row.heights[p.pieceId]||=[]).push(p.heightMm);row.hinges+=1;}
   status=[row];return {version:1,id,error:null,result:{placed:data.furniture[0].placements.length,status}};
  }
  const reply=await new Promise<Reply>(done=>{pending.set(id,done);if(!child.stdin.writableEnded)child.stdin.write(raw+'\n');});
  const document=action==='generate'?reply.result?.document:undefined;if(!document)return reply;owner=document.furniture[0].id;
  const f=make(),group=new Matrix4().fromArray(f.referenceTransform||identity()),local=group.clone().invert();
  return {...reply,result:{...reply.result,document:{...document,furniture:[{id:document.furniture[0].id,name:f.name,kind:'group',transform:group.toArray(),children:f.pieces.map(p=>({id:p.id,name:p.name,kind:'component',definition:p.definition,transform:local.clone().multiply(new Matrix4().fromArray(p.transform)).toArray(),mesh:p.mesh,children:[]}))}]}}};
 });
 await page.addInitScript({content:'window.sketchup={request(raw){window.planosRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await page.getByRole('checkbox',{name:/Otro mueble/}).uncheck();
 await page.getByRole('button',{name:'Generar guías (1)',exact:true}).click();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const read=()=>bajo().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Bajo',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
/** Lo que manda la herramienta de SketchUp con cada clic. */
const tool=(page:Page,detail:Record<string,unknown>)=>page.evaluate(value=>window.dispatchEvent(new CustomEvent('planos-santo-smart-paint',{detail:{active:true,mode:'hardware',pick:null,pickSequence:0,...value}})),detail);
const click=(page:Page,sequence:number,pieceId:string)=>tool(page,{pick:{pieceId,name:'Pieza'},pickSequence:sequence});

test('tocar una puerta coloca solo sus bisagras; si no se sabe qué es, pregunta',async({page},info)=>{
 // La segunda puerta no tiene nombre de puerta.
 await boot(page,info.outputDir,bajo,()=>read().map(row=>row.ids[0]==='BM/p2'?{...row,name:'Tablero'}:row));
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const front=bar.getByLabel('Frente local',{exact:true});await front.selectOption('0,1');await front.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
 await rail(page,'Herrajes').click();const view=page.locator('section.hardware'),toggle=view.getByRole('button',{name:'Colocar tocando',exact:true}),strip=view.getByRole('group',{name:'Colocar tocando',exact:true});
 await expect(strip).toHaveCount(0);await toggle.click();
 await expect(toggle).toHaveAttribute('aria-pressed','true');await expect(strip).toContainText('Tocá una puerta o un frente de cajón en SketchUp.');
 await tool(page,{});await click(page,1,'BM/p1');
 await expect(strip).toContainText('2 bisagras del lado izquierdo');
 expect(sent.map(list=>list.map(f=>[f.id,f.pieceIds,f.placements.length]))).toEqual([[[owner,['BM/p1'],2]]]);
 // Mover el mouse después del clic repite el mismo aviso: no se coloca otra vez.
 await click(page,1,'BM/p1');
 await click(page,2,'BM/p2');await expect(strip).toContainText('¿Qué es Tablero');expect(sent).toHaveLength(1);
 await page.screenshot({path:info.outputPath('pregunta.png')});
 expect((await new AxeBuilder({page}).include('section.hardware').analyze()).violations).toEqual([]);
 await strip.getByRole('button',{name:'Es una puerta',exact:true}).click();
 await expect(strip).toContainText('2 bisagras del lado derecho');expect(roles).toEqual({'BM/p2':'door'});
 expect(sent[1].map(f=>[f.id,f.pieceIds,f.placements.length])).toEqual([[owner,['BM/p2'],2]]);
 await expect(view.locator('.hardware-placed')).toHaveText('En el modelo: 4 bisagras y 0 correderas');
 await page.screenshot({path:info.outputPath('colocada.png')});
 await click(page,3,'BM/li');await expect(strip).toContainText('¿Qué es Lateral');
 await click(page,4,'otra/pieza');await expect(strip.getByRole('alert')).toContainText('no está en las guías');
 await page.setViewportSize({width:440,height:900});await expect(strip).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('angosta.png')});await page.setViewportSize({width:1280,height:800});
 // Esc en SketchUp la apaga; prendida, salir de Herrajes también.
 await tool(page,{active:false});await expect(toggle).toHaveAttribute('aria-pressed','false');
 await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','true');
 await rail(page,'Muebles').click();await expect.poll(()=>calls).toEqual(['hardware_pick_start','hardware_pick_start','smart_tool_stop']);
});
