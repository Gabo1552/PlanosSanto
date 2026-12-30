import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,execFileSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {existsSync} from 'node:fs';
import {identity,type Furniture} from '../../lib/model';
import {board,furnitureOf} from '../fixtures/armadoFixture';
import {cutPiece} from '../fixtures/hardwareFixture';
import {toPlanos} from './fixtures/modules';

// 0.8.70 · Tornillos en Herrajes y en la compra, hoja de armado y hoja de agujeros con correderas en el PDF. UI empaquetada + controlador
// Ruby real con dobles; Piezas, lo dibujado y el PDF de este mueble SINTÉTICO se responden acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
type Placement={pieceId:string;side:string;heightMm:number;matrix:number[]};type Placed={furnitureId:string;furnitureName:string;hinges:number;runners:number;sides:Record<string,string>;heights:Record<string,number[]>};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],owner='',status:Placed[]=[],sent:Placement[]=[];
async function boot(page:Page,folder:string,make:()=>Furniture,cuts:()=>unknown){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];status=[];sent=[];
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  if(action==='cutlist'){const pieces=cuts();return pieces?{version:1,id,error:null,result:{schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:owner,name:'Bajo'}],sections:[],pieces,totals:{pieces:7,rows:7,furniture:1,areaM2:0,edgeMeters:0},warnings:[],edges:[]}}:{version:1,id,result:null,error:'No se pudo leer el modelo.'};}
  if(action==='hardware_status')return {version:1,id,error:null,result:{status,roles:{}}};
  if(action==='hardware_place'){
   sent=data.furniture[0].placements;const row:Placed={furnitureId:owner,furnitureName:'Bajo',hinges:sent.length,runners:0,sides:{},heights:{}};
   for(const p of sent){row.sides[p.pieceId]=p.side;(row.heights[p.pieceId]||=[]).push(p.heightMm);}
   status=[row];return {version:1,id,error:null,result:{placed:sent.length,status}};
  }
  if(action==='pdf'){const path=resolve(folder,'guia.pdf');await writeFile(path,Buffer.from(data.base64,'base64'));return {version:1,id,error:null,result:{path}};}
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
/** 600 × 560 × 900: un cajón abajo (caja de 500) y una puerta arriba, con estante entre los dos. */
const torre=()=>furnitureOf('T','Torre',[board('T/li','Lateral',[18,560,900],[0,0,0]),board('T/ld','Lateral',[18,560,900],[582,0,0]),board('T/p','Piso',[564,560,18],[18,0,0]),board('T/t','Techo',[564,560,18],[18,0,882]),board('T/e','Estante',[564,560,18],[18,0,212]),
 board('T/f','Frente cajón',[596,18,217],[2,-18,2]),...[0,1].map(s=>board(`T/c${s}`,'Lateral cajón',[15,500,140],[s?554.5:30.5,0,40])),board('T/a','Puerta',[596,18,674],[2,-18,222])]);
const read=()=>torre().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Bajo',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
async function exported(page:Page,folder:string){
 await toPlanos(page);await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();await expect(page.getByText('PDF guardado:',{exact:false})).toBeVisible();
 return execFileSync('pdftotext',['-raw',resolve(folder,'guia.pdf'),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
}


test('tornillos en la tarjeta y en la compra; la hoja de armado y la de agujeros salen en el PDF si se piden',async({page},info)=>{
 await boot(page,info.outputDir,torre,read);
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const front=bar.getByLabel('Frente local',{exact:true});await front.selectOption('0,1');await front.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
 const before=await exported(page,info.outputDir);expect(before).not.toContain('TORNILLOS POR UNIÓN');expect(before).not.toContain('AGUJEROS PARA');
 await rail(page,'Herrajes').click();const view=page.locator('section.hardware');
 // Laterales × piso, techo y estante: 12 de 50. Herrajes: 2 bisagras × 4 y un par de correderas, 12.
 await expect(view.locator('.hardware-screws')).toHaveText('Tornillos: 12 de 50 mm · 20 de 15 mm');
 const sheet=view.getByRole('checkbox',{name:/Sumar a la guía la hoja de agujeros/});await expect(sheet).toHaveCount(1);await sheet.check();
 expect((await new AxeBuilder({page}).include('section.hardware').analyze()).violations.map(v=>v.id)).toEqual([]);
 for(const [width,height] of [[1366,768],[440,760]]){await page.setViewportSize({width,height});await view.locator('.hardware-screws').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath(`tornillos-${width}-SINTETICA.png`)});}
 await page.setViewportSize({width:1366,height:768});
 await view.getByRole('button',{name:'Lista de compra',exact:true}).click();
 await expect(view.locator('tr[data-item]').filter({hasText:'Tornillo autoperforante cabeza 8 × 50 mm'})).toContainText('12');
 await page.getByRole('button',{name:/^Opciones/}).click();const option=page.getByLabel(/Sumar la hoja de armado/);await expect(option).not.toBeChecked();await option.check();
 await page.screenshot({path:info.outputPath('opciones-SINTETICA.png')});await page.getByRole('button',{name:/^Opciones/}).click();
 const text=await exported(page,info.outputDir);
 // Corredera a 2 + 30 + 17,5; bases a 222 + 110 y 222 + 564.
 for(const value of ['AGUJEROS PARA HERRAJES','49,5','332','786','ARMADO: TORNILLOS POR UNIÓN','2 de 50','12 de 50 mm'])expect(text).toContain(value);
 // Queda en este equipo; se puede sacar.
 expect(await page.evaluate(()=>localStorage.getItem('planos-santo.a4.assembly.v1'))).toBe('1');
 await page.getByRole('button',{name:/^Opciones/}).click();await option.uncheck();await page.getByRole('button',{name:/^Opciones/}).click();
 const after=await exported(page,info.outputDir);expect(after).not.toContain('TORNILLOS POR UNIÓN');expect(after).toContain('AGUJEROS PARA HERRAJES');
});
