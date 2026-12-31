import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {existsSync} from 'node:fs';
import {identity,type Furniture} from '../../lib/model';
import {board,furnitureOf,place} from '../fixtures/armadoFixture';
import {body,caja} from '../fixtures/cajonesFixture';
import {RAIL_CASES} from '../fixtures/rielesFixture';
import {cutPiece} from '../fixtures/hardwareFixture';

// 0.9.3 · Ficha de cada cajón, altura de sus correderas y rieles por hueco, en Herrajes. UI empaquetada + controlador Ruby real con
// dobles; Piezas, lo guardado y lo dibujado de estos muebles SINTÉTICOS se responden acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
type Placement={kind:'hinge'|'runner'|'piston'|'rail'|'handle';lengthMm:number|null;spec?:string;type?:string;pieceId:string;side:string;heightMm:number;matrix:number[]};type Placed={furnitureId:string;furnitureName:string;hinges:number;runners:number;pistons:number;handles:number;handleSpecs:Record<string,string>;rails:number;specs:Record<string,string>;sides:Record<string,string>;heights:Record<string,number[]>};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],owner='',status:Placed[]=[],sent:Placement[]=[],setups:Record<string,Record<string,unknown>>={};
async function boot(page:Page,folder:string,make:()=>Furniture,cuts:()=>unknown){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  if(action==='cutlist'){const pieces=cuts();return pieces?{version:1,id,error:null,result:{schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:owner,name:'Bajo'}],sections:[],pieces,totals:{pieces:7,rows:7,furniture:1,areaM2:0,edgeMeters:0},warnings:[],edges:[]}}:{version:1,id,result:null,error:'No se pudo leer el modelo.'};}
  if(action==='hardware_status')return {version:1,id,error:null,result:{status,roles:{},setups}};
  if(action==='hardware_setup'){
   for(const [piece,change] of Object.entries(data.changes as typeof setups)){const own=Object.fromEntries(Object.entries({...setups[piece],...change}).filter(([,value])=>value!=null));if(Object.keys(own).length)setups[piece]=own;else delete setups[piece];}
   return {version:1,id,error:null,result:{setups}};
  }
  if(action==='hardware_place'){
   sent=data.furniture[0].placements;const row:Placed={furnitureId:owner,furnitureName:'Bajo',hinges:0,runners:0,pistons:0,handles:0,handleSpecs:{},rails:0,sides:{},heights:{},specs:{}};
   for(const p of sent){row[({hinge:'hinges',runner:'runners',piston:'pistons',rail:'rails',handle:'handles'} as const)[p.kind]]++;if(p.spec)(p.kind==='handle'?row.handleSpecs:row.specs)[p.pieceId]=p.spec;if(p.kind==='hinge'&&p.side!=='top'){row.sides[p.pieceId]=p.side;(row.heights[p.pieceId]||=[]).push(p.heightMm);}}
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
test.beforeEach(()=>{status=[];sent=[];setups={};});
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const rowsOf=(make:()=>Furniture)=>()=>make().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Bajo',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
async function open(page:Page,folder:string,make:()=>Furniture){
 await boot(page,folder,make,rowsOf(make));
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const axis=bar.getByLabel('Frente local',{exact:true});await axis.selectOption('0,1');await axis.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
 await page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name:'Herrajes',exact:true}).click();return page.locator('section.hardware');
}
const settled=async(page:Page,info:{outputPath:(name:string)=>string},name:string,at:string)=>{
 for(const [width,height] of [[1536,864],[440,900]]){await page.setViewportSize({width,height});await page.locator(at).first().scrollIntoViewIfNeeded();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);await page.screenshot({path:info.outputPath(`${name}-${width}.png`)});}
 await page.setViewportSize({width:1536,height:864});
 const {violations}=await new AxeBuilder({page}).include('section.hardware').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`)).toEqual([]);
};
const STALE='Cambió un codo, una corredera, un riel o un pistón: volvé a colocar.';
/** Tres cajones; el del medio, con la caja 10 mm más ancha de lo que va. */
const cajones=()=>furnitureOf('C','Bajo',[...body(),...[0,1,2].flatMap(i=>[board(`C/f${i}`,'Frente cajón',[596,18,226],[2,-18,5+i*230]),...caja({at:`k${i}/`,z:40+i*230,outer:i===1?548.6:538.6})])],place.recto);

test('cajones: la ficha dice lo que mide cada uno y qué corregir; la altura se cambia, se dibuja y vuelve al reabrir',async({page},info)=>{
 let view=await open(page,info.outputDir,cajones);
 const card=view.locator('.drawer-specs'),second=view.locator('[data-drawer-specs="C/f1"]');
 await expect(card.locator('summary')).toHaveText('Medidas de sus 3 cajones en mm · 1 para corregir');await expect(second).toBeHidden();
 await card.locator('summary').click();await expect(second).toContainText('Caja548,6 × 150 × 450, lateral de 15 → va de 538,6 de ancho');await expect(view.locator('[data-drawer-specs="C/f0"] .is-off')).toHaveCount(0);
 await settled(page,info,'cajones','.drawer-specs');
 const place=view.getByRole('button',{name:/olocar/}).first();await place.click();await expect(view.locator('.hardware-placed')).toContainText('6 correderas');await expect(view.getByText(STALE)).toHaveCount(0);
 const bottom=()=>sent.find(p=>p.pieceId==='C/f0')!.matrix[14],was=bottom(),first=view.locator('[data-drawer="C/f0"]');
 await first.getByRole('button',{name:/^Cambiar la altura/}).click();const height=first.getByRole('textbox');await height.fill('60');await height.press('Enter');
 await expect.poll(()=>setups['C/f0']).toEqual({height:60});await expect(view.getByText(STALE)).toBeVisible();
 await view.getByRole('button',{name:'Volver a colocar',exact:true}).click();await expect(view.getByText(STALE)).toHaveCount(0);expect(bottom()-was).toBe(30);
 // Al reabrir la ventana, la escrita sigue.
 child.stdin.end();const other=await page.context().newPage();view=await open(other,`${info.outputDir}/otra`,cajones);
 await expect(view.locator('[data-drawer="C/f0"]')).toContainText('Altura: 60 mm');await expect(view.locator('[data-drawer="C/f1"]')).toContainText('Altura: 30 mm (automática)');await expect(view.getByText(STALE)).toHaveCount(0);
});

test('corredizas: un par de rieles por hueco, de placard o de oficina, en el modelo y en la compra',async({page},info)=>{
 const make=()=>furnitureOf('R','Bajo',RAIL_CASES.find(c=>c.name==='sin lugar arriba')!.nodes,place.recto),view=await open(page,info.outputDir,make);
 const rails=view.locator('[data-rails]'),type=rails.getByRole('combobox');
 await expect(rails).toHaveCount(1);await expect(rails).toContainText('1764 mm, arriba y abajo');await expect(type).toHaveValue('closet');await expect(rails).toContainText('Arriba de la hoja quedan 10 mm y el riel mide 30: faltan 20.');
 await view.getByRole('button',{name:'Colocar en el modelo',exact:true}).click();await expect(view.locator('.hardware-placed')).toContainText('2 rieles');
 expect(sent.filter(p=>p.kind==='rail').map(p=>[p.kind,p.pieceId,p.side,p.lengthMm,p.type])).toEqual([['rail','R/h1','top',1764,'closet'],['rail','R/h1','bottom',1764,'closet']]);
 await type.selectOption('office');await expect.poll(()=>setups).toEqual({'R/h1':{rail:'office'}});await expect(view.getByText(STALE)).toBeVisible();
 await view.getByRole('button',{name:'Volver a colocar',exact:true}).click();await expect(view.getByText(STALE)).toHaveCount(0);expect(sent.filter(p=>p.kind==='rail').map(p=>p.type)).toEqual(['office','office']);
 await settled(page,info,'rieles','[data-rails]');
 await view.getByRole('button',{name:'Lista de compra',exact:true}).click();
 for(const name of ['Riel superior oficina','Riel inferior oficina'])await expect(view.locator(`tr[data-item*="${name}"] .qty`)).toHaveText('1 barra');
});
