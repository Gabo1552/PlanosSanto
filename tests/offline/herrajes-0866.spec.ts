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
import {cutPiece} from '../fixtures/hardwareFixture';

// 0.8.66 · Codo de las bisagras y control de la caja del cajón, en Herrajes. UI empaquetada + controlador Ruby
// real con dobles; Piezas, lo guardado y lo dibujado de este mueble SINTÉTICO se responden acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
type Placement={kind:'hinge'|'runner'|'piston'|'handle';codo?:number;spec?:string;type?:string;pieceId:string;side:string;heightMm:number;matrix:number[]};type Placed={furnitureId:string;furnitureName:string;hinges:number;runners:number;pistons:number;handles:number;handleSpecs:Record<string,string>;specs:Record<string,string>;sides:Record<string,string>;heights:Record<string,number[]>;codos:Record<string,number>};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],owner='',status:Placed[]=[],sent:Placement[]=[],setups:Record<string,Record<string,unknown>>={},refuse='';
async function boot(page:Page,folder:string,make:()=>Furniture,cuts:()=>unknown){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];status=[];sent=[];setups={};refuse='';
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  if(action==='cutlist'){const pieces=cuts();return pieces?{version:1,id,error:null,result:{schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:owner,name:'Bajo'}],sections:[],pieces,totals:{pieces:7,rows:7,furniture:1,areaM2:0,edgeMeters:0},warnings:[],edges:[]}}:{version:1,id,result:null,error:'No se pudo leer el modelo.'};}
  if(action==='hardware_status')return {version:1,id,error:null,result:{status,roles:{},setups}};
  if(action==='hardware_setup'){
   if(refuse)return {version:1,id,result:null,error:refuse};
   for(const [piece,change] of Object.entries(data.changes as typeof setups)){const own=Object.fromEntries(Object.entries({...setups[piece],...change}).filter(([,value])=>value!=null));if(Object.keys(own).length)setups[piece]=own;else delete setups[piece];}
   return {version:1,id,error:null,result:{setups}};
  }
  if(action==='hardware_place'){
   sent=data.furniture[0].placements;const row:Placed={furnitureId:owner,furnitureName:'Bajo',hinges:0,runners:0,pistons:0,handles:0,handleSpecs:{},sides:{},heights:{},specs:{},codos:{}};
   for(const p of sent){row[({hinge:'hinges',runner:'runners',piston:'pistons',handle:'handles'} as const)[p.kind]]++;if(p.codo)row.codos[p.pieceId]=p.codo;if(p.spec)(p.kind==='handle'?row.handleSpecs:row.specs)[p.pieceId]=p.spec;if(p.kind==='hinge'&&p.side!=='top'){row.sides[p.pieceId]=p.side;(row.heights[p.pieceId]||=[]).push(p.heightMm);}}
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
/** Dos puertas que comparten un divisor (media solapa del lado del divisor) y un cajón con la caja más ancha de lo que va. */
const mueble=()=>furnitureOf('MU','Bajo',[board('MU/li','Lateral',[18,560,900],[0,0,0]),board('MU/ld','Lateral',[18,560,900],[882,0,0]),board('MU/d','Divisor',[18,560,640],[441,0,0]),board('MU/f','Fondo',[900,3,900],[0,560,0]),
 board('MU/p1','Puerta',[446,18,640],[2,-18,2]),board('MU/p2','Puerta',[446,18,640],[452,-18,2]),board('MU/c','Frente cajón',[896,18,240],[2,-18,650]),
 ...[0,1].map(i=>board(`MU/b${i}`,'Lateral cajón',[18,450,150],[i?442+418-18+10:30,0,690]))],place.recto);
const read=()=>mueble().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Bajo',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});

async function front(page:Page){
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const axis=bar.getByLabel('Frente local',{exact:true});await axis.selectOption('0,1');await axis.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
}
const settled=async(page:Page,info:{outputPath:(name:string)=>string},name:string)=>{
 for(const [width,height] of [[1536,864],[1100,700],[440,900]]){await page.setViewportSize({width,height});await page.locator('.hinge-door').first().scrollIntoViewIfNeeded();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);await page.screenshot({path:info.outputPath(`${name}-${width}.png`)});}
 await page.setViewportSize({width:1536,height:864});
 const {violations}=await new AxeBuilder({page}).include('section.hardware').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`)).toEqual([]);
};


test('el codo sale de la puerta, se cambia por puerta y separa la compra',async({page},info)=>{
 await boot(page,info.outputDir,mueble,read);await front(page);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),doors=view.locator('[data-door]'),names=view.locator('.is-calculated .hardware-name'),stale=view.getByText(/: volvé a colocar\.$/);
 const elbow=doors.nth(0).getByLabel(/^Codo de las bisagras/);await expect(elbow.locator('option:checked')).toHaveText('Automático (0)');
 await view.getByRole('button',{name:'Colocar en el modelo',exact:true}).click();await expect(stale).toHaveCount(0);expect(sent.some(p=>p.codo)).toBe(false);
 // Del lado del divisor tapa media: cambia el codo, la compra y lo dibujado queda viejo.
 await doors.nth(0).getByRole('radio',{name:/^Derecha/}).check();await expect(elbow.locator('option:checked')).toHaveText('Automático (9)');await expect(stale).toBeVisible();
 await expect(names.filter({hasText:'codo 9'})).toHaveCount(1);await expect(names.filter({hasText:'codo 0'})).toHaveCount(1);
 await elbow.selectOption('18');await expect.poll(()=>setups['MU/p1']).toEqual({codo:18});await expect(names.filter({hasText:'codo 18'})).toHaveCount(1);
 await settled(page,info,'codo');
 await view.getByRole('button',{name:'Volver a colocar',exact:true}).click();await expect(stale).toHaveCount(0);
 expect([...new Set(sent.filter(p=>p.kind==='hinge').map(p=>`${p.pieceId} ${p.codo??0}`))]).toEqual(['MU/p1 18','MU/p2 0']);
 await elbow.selectOption('');await expect.poll(()=>setups).toEqual({});await expect(stale).toBeVisible();
});
test('la caja que no da para la corredera se avisa, y la oculta dice dónde se atornilla',async({page},info)=>{
 await boot(page,info.outputDir,mueble,read);await front(page);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),drawer=view.locator('[data-drawer]').first(),issues=drawer.getByRole('list',{name:/^Avisos de las correderas/});
 await expect(issues).toContainText('La caja mide 840 mm de ancho y para esta corredera va de 838,6: le sobran 1,4.');
 await expect(drawer.getByText(/Tornillos en el lateral/)).toHaveCount(0);
 await drawer.getByLabel(/^Tipo de corredera/).selectOption('hidden');await expect(issues).toContainText('va de 850: le faltan 10.');await expect(issues).toContainText('hace falta una oculta para caja de 19');
 await expect(drawer).toContainText('Altura: 30 mm (automática)');await expect(drawer).toContainText('Tornillos en el lateral: a 717 mm de su canto de abajo, el primero a 37 del frente (Häfele Dynapro; en otro modelo cambia)');
 await settled(page,info,'caja');
});
