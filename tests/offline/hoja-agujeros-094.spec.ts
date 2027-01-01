import {test,expect,type Page} from '@playwright/test';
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

// 0.9.4 · Un placard que solo tiene corredizas puede pedir la hoja de agujeros, y sale con el tirador de cada hoja. UI empaquetada + controlador
// Ruby real con dobles; Piezas, lo dibujado y el PDF de este mueble SINTÉTICO se responden acá. No es SketchUp nativo.
const placard=()=>furnitureOf('PC','Bajo',[board('PC/li','Lateral',[18,600,2000],[0,0,0]),board('PC/ld','Lateral',[18,600,2000],[1782,0,0]),board('PC/s','Piso',[1764,600,18],[18,0,0]),board('PC/t','Techo',[1764,600,18],[18,0,1982]),board('PC/f','Fondo',[1800,3,2000],[0,600,0]),
 board('PC/h1','Puerta corrediza',[900,18,1900],[18,20,50]),board('PC/h2','Puerta corrediza',[900,18,1900],[882,45,50])]);
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
type Placement={kind:string;spec?:string;pieceId:string;side:string;heightMm:number;matrix:number[]};type Placed={furnitureId:string;furnitureName:string;hinges:number;runners:number;handles:number;handleSpecs:Record<string,string>;sides:Record<string,string>;heights:Record<string,number[]>};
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
   // 0.9.3: con las bisagras van los tiradores, que se informan aparte.
   const all=data.furniture[0].placements as Placement[],handles=all.filter(p=>p.kind==='handle');sent=all.filter(p=>p.kind==='hinge');const row:Placed={furnitureId:owner,furnitureName:'Bajo',hinges:sent.length,runners:0,handles:handles.length,handleSpecs:Object.fromEntries(handles.map(p=>[p.pieceId,p.spec||''])),sides:{},heights:{}};
   for(const p of sent){row.sides[p.pieceId]=p.side;(row.heights[p.pieceId]||=[]).push(p.heightMm);}
   status=[row];return {version:1,id,error:null,result:{placed:all.length,status}};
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
const read=()=>placard().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Bajo',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
async function exported(page:Page,folder:string){
 await toPlanos(page);await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();await expect(page.getByText('PDF guardado:',{exact:false})).toBeVisible();
 return execFileSync('pdftotext',['-raw',resolve(folder,'guia.pdf'),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
}


test('un placard solo con corredizas: se ofrece la hoja de agujeros y sale en el PDF',async({page},info)=>{
 await boot(page,info.outputDir,placard,read);
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const front=bar.getByLabel('Frente local',{exact:true});await front.selectOption('0,1');await front.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
 await rail(page,'Herrajes').click();const view=page.locator('section.hardware'),sheet=view.getByRole('checkbox',{name:/Sumar a la guía la hoja de agujeros/});
 await expect(sheet).toHaveCount(1);await expect(sheet).not.toBeChecked();await sheet.check();await expect(sheet).toBeChecked();await sheet.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('hoja-pedida.png')});
 const text=await exported(page,info.outputDir);expect(text).toContain('AGUJEROS PARA HERRAJES');expect(text).toContain('del canto izquierdo');expect(text).toContain('del canto derecho');expect(text).not.toContain('cazoletas');
 // Al volver sigue pedida, y se puede sacar.
 await rail(page,'Herrajes').click();await expect(sheet).toBeChecked();await sheet.uncheck();expect(await exported(page,info.outputDir)).not.toContain('AGUJEROS PARA');
});
