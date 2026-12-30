import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {existsSync} from 'node:fs';
import {identity,type Furniture} from '../../lib/model';
import {board,furnitureOf} from '../fixtures/armadoFixture';
import {cutPiece} from '../fixtures/hardwareFixture';

// 0.8.71 · Barras de 3 m con sus cortes y patas en Herrajes, la compra y su CSV. UI empaquetada + controlador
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
/** Vestidor de 2000 × 580 × 2300 sobre 4 patas de 100, con tres barrales de 25. */
const vestidor=()=>furnitureOf('V','Vestidor',[board('V/li','Lateral',[18,580,2200],[0,0,100]),board('V/ld','Lateral',[18,580,2200],[1982,0,100]),board('V/p','Piso',[1964,580,18],[18,0,100]),board('V/t','Techo',[1964,580,18],[18,0,2282]),
 ...[[20,40],[1930,40],[20,490],[1930,490]].map(([x,y],i)=>board(`V/pt${i}`,'Pata',[50,50,100],[x,y,0])),
 ...[[1964,1900],[1000,1100],[900,500]].map(([mm,z],i)=>board(`V/b${i}`,'Barral',[mm,25,25],[18,280,z]))]);
const read=()=>vestidor().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Vestidor',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));

test('los barrales se compran por barra, con los cortes de cada una, y las patas se cuentan',async({page},info)=>{
 await boot(page,info.outputDir,vestidor,read);
 await page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name:'Herrajes',exact:true}).click();const view=page.locator('section.hardware');
 await expect(view.locator('.cutlist-totals')).toHaveText('4 patas · 3 tramos de barra');
 await expect(view.locator('tr[data-hardware^="leg:"]')).toContainText('Pata 100 mm');await expect(view.locator('tr[data-hardware^="bar:"]')).toHaveCount(3);
 await expect(view.locator('.hardware-no-ficha-note')).toContainText('Pata 100 mm y Barral 25 × 25 mm.');
 await page.screenshot({path:info.outputPath('mueble-SINTETICA.png')});
 await view.getByRole('button',{name:'Lista de compra',exact:true}).click();
 const row=view.locator('tr[data-item^="barra:"]');await expect(row).toHaveCount(1);await expect(row.locator('td').first()).toContainText('Barral 25 × 25 mm 3000 mm');await expect(row.locator('.qty')).toHaveText('2 barras');
 const more=row.getByRole('button',{name:'1 mueble y cortes de Barral 25 × 25 mm'});await more.click();
 // 1964 + 1000 entran en una, con dos cortes; la de 900 va en otra.
 await expect(view.getByRole('list',{name:'Cortes de Barral 25 × 25 mm'}).getByRole('listitem')).toHaveText(['Barra 1 1964 · 1000 (sobran 28)','Barra 2 900 (sobran 2096)']);
 expect((await new AxeBuilder({page}).include('section.hardware').analyze()).violations.map(v=>v.id)).toEqual([]);
 for(const [width,height] of [[1366,768],[440,760]]){await page.setViewportSize({width,height});await more.scrollIntoViewIfNeeded();expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);await page.screenshot({path:info.outputPath(`cortes-${width}-SINTETICA.png`)});}
 // 0.8.72: con barras de 6 m y 3,2 de corte entra todo en una; queda guardado al volver a la sección.
 await page.setViewportSize({width:1366,height:768});await view.getByRole('button',{name:'Cantidades del taller',exact:true}).click();
 const amounts=view.getByRole('group',{name:'Cantidades del taller'}),mm=amounts.getByRole('textbox',{name:'Largo de la barra, en mm'}),kerf=amounts.getByRole('textbox',{name:'Lo que come cada corte, en mm'});
 await mm.fill('6000');await mm.press('Enter');await kerf.fill('3,2');await kerf.press('Tab');await expect(row.locator('.qty')).toHaveText('1 barra');
 await expect(view.getByRole('list',{name:'Cortes de Barral 25 × 25 mm'}).getByRole('listitem')).toHaveText(['Barra 1 1964 · 1000 · 900 (sobran 2126)']);
 expect((await new AxeBuilder({page}).include('section.hardware').analyze()).violations.map(v=>v.id)).toEqual([]);await page.screenshot({path:info.outputPath('cantidades-SINTETICA.png')});
 await page.setViewportSize({width:440,height:760});expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);await page.screenshot({path:info.outputPath('cantidades-440-SINTETICA.png')});
 // Una pata que no se compra: la × la saca de la cuenta.
 await page.setViewportSize({width:1366,height:768});await view.getByRole('button',{name:'Por mueble',exact:true}).click();
 await expect(view.locator('tr[data-hardware^="leg:"]').getByRole('button',{name:/no lleva herrajes/})).toHaveCount(4);
 // Lo que ya se había agregado a mano se avisa: con el dibujado contado, sumaría dos veces.
 await view.getByRole('button',{name:/^Agregar herraje a /}).click();const form=view.getByRole('form',{name:/^Agregar herraje a /});
 await form.locator('.hardware-add-name input').fill('Barral cromado');await form.getByRole('button',{name:'Agregar',exact:true}).click();
 await expect(view.getByRole('list',{name:/^Avisos de /})).toContainText('Barral cromado: agregado a mano, y ya se cuenta por lo dibujado.');
});
