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

// 0.8.65 · Cierre, telescópica u oculta, altura de correderas y puertas con pistones, en Herrajes. UI empaquetada + controlador Ruby
// real con dobles; Piezas, lo guardado y lo dibujado de este mueble SINTÉTICO se responden acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
type Placement={kind:'hinge'|'runner'|'piston'|'handle';spec?:string;type?:string;pieceId:string;side:string;heightMm:number;matrix:number[]};type Placed={furnitureId:string;furnitureName:string;hinges:number;runners:number;pistons:number;handles:number;handleSpecs:Record<string,string>;specs:Record<string,string>;sides:Record<string,string>;heights:Record<string,number[]>};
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
   sent=data.furniture[0].placements;const row:Placed={furnitureId:owner,furnitureName:'Bajo',hinges:0,runners:0,pistons:0,handles:0,handleSpecs:{},sides:{},heights:{},specs:{}};
   for(const p of sent){row[({hinge:'hinges',runner:'runners',piston:'pistons',handle:'handles'} as const)[p.kind]]++;if(p.spec)(p.kind==='handle'?row.handleSpecs:row.specs)[p.pieceId]=p.spec;if(p.kind==='hinge'&&p.side!=='top'){row.sides[p.pieceId]=p.side;(row.heights[p.pieceId]||=[]).push(p.heightMm);}}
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
/** Una rebatible arriba y dos cajones abajo. */
const mueble=()=>furnitureOf('MU','Bajo',[board('MU/li','Lateral',[18,560,900],[0,0,0]),board('MU/ld','Lateral',[18,560,900],[582,0,0]),board('MU/t','Techo',[564,560,18],[18,0,882]),board('MU/f','Fondo',[600,3,900],[0,560,0]),
 board('MU/p','Puerta',[596,18,400],[2,-18,498]),...[0,1].map(i=>board(`MU/c${i}`,'Frente cajón',[596,18,240],[2,-18,5+i*245]))],place.recto);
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

test('correderas: tipo, cierre y altura cambian la compra y lo que se dibuja',async({page},info)=>{
 await boot(page,info.outputDir,mueble,read);await front(page);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),drawers=view.locator('[data-drawer]'),first=drawers.nth(0),names=view.locator('.is-calculated .hardware-name'),stale=view.getByText('Cambió un codo, una corredera, un riel o un pistón: volvé a colocar.');
 await expect(drawers).toHaveCount(2);await expect(first).toContainText('Altura: 30 mm (automática)');
 await view.getByRole('button',{name:'Colocar en el modelo',exact:true}).click();await expect(view.locator('.hardware-placed')).toHaveText('En el modelo: 2 bisagras, 4 correderas y 3 tiradores');await expect(stale).toHaveCount(0);
 await first.getByLabel(/^Tipo de corredera/).selectOption('hidden');await expect(stale).toBeVisible();await expect(first).toContainText('Altura: 10 mm (automática)');
 await expect(names.filter({hasText:'ocultas'})).toHaveCount(1);await expect(names.filter({hasText:'telescópicas'})).toHaveCount(1);
 await view.getByLabel(/^Cierre de todos/).selectOption('soft');await expect(names.filter({hasText:'cierre suave'})).toHaveCount(3);
 await drawers.nth(1).getByLabel(/^Cierre de las correderas/).selectOption('common');await expect(view.getByLabel(/^Cierre de todos/)).toHaveValue('mixed');
 // La altura se guarda al salir; lo que no entra en el frente se marca y vuelve lo anterior.
 await first.getByRole('button',{name:/^Cambiar la altura/}).click();const height=first.getByRole('textbox');
 await height.fill('300');await expect(height).toHaveAttribute('aria-invalid','true');await height.press('Enter');await expect(height).toHaveValue('10');
 // 208 mm entra con oculta y no con telescópica: se copia igual, porque el otro cajón también pasa a oculta.
 await height.fill('208');await height.press('Enter');await expect.poll(()=>setups['MU/c0']?.height).toBe(208);
 await first.getByRole('button',{name:'Dejar igual el otro cajón'}).click();await expect.poll(()=>setups['MU/c1']).toEqual({runner:'hidden',close:'soft',height:208});
 await height.fill('45,5');await height.press('Enter');await expect.poll(()=>setups['MU/c0']).toEqual({runner:'hidden',close:'soft',height:45.5});
 await settled(page,info,'correderas');
 await first.getByRole('button',{name:'Dejar igual el otro cajón'}).click();await expect.poll(()=>setups['MU/c1']).toEqual({runner:'hidden',close:'soft',height:45.5});
 await view.getByRole('button',{name:'Volver a colocar',exact:true}).click();await expect(stale).toHaveCount(0);
 expect(sent.filter(p=>p.kind==='runner').map(p=>[p.type,p.spec,p.matrix[14]])).toEqual([['hidden','hidden 45,5 a 4',50.5],['hidden','hidden 45,5 a 4',50.5],['hidden','hidden 45,5 a 4',295.5],['hidden','hidden 45,5 a 4',295.5]]);
 await first.getByRole('button',{name:'Automática',exact:true}).click();await expect(stale).toBeVisible();
 // Si SketchUp no lo pudo guardar, lo dice y vuelve lo que hay en el modelo.
 refuse='Se rompió algo.';await first.getByLabel(/^Tipo de corredera/).selectOption('telescopic');await expect(view.getByRole('alert')).toContainText('Se rompió algo.');await expect(first.getByLabel(/^Tipo de corredera/)).toHaveValue('hidden');
});
test('una puerta que abre hacia arriba lleva pistones y se puede volver atrás',async({page},info)=>{
 await boot(page,info.outputDir,mueble,read);await front(page);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),door=view.locator('[data-door]'),names=view.locator('.is-calculated .hardware-name');
 await door.getByRole('radio',{name:'Arriba',exact:true}).check();await expect(door).toContainText('Pistón: a 254 mm en el lateral y 80 en la puerta (automático)');
 await expect(names.filter({hasText:'Pistón a gas'})).toHaveCount(1);await expect(view.locator('.cutlist-totals')).toContainText('2 pistones');
 // 0.8.67: la fuerza sale del peso y va a la compra; una a mano que no alcanza lo dice, sin tocar lo dibujado.
 const force=door.getByLabel(/^Fuerza de los pistones/),issues=door.getByRole('list',{name:/^Avisos de los pistones/});
 const auto=(await force.locator('option:checked').textContent())!.match(/^Automática \((\d+) N\)$/)![1];await expect(names.filter({hasText:`Pistón a gas ${auto} N`})).toHaveCount(1);await expect(door).toContainText(/Puerta de unos [\d,]+ kg con tirador; los dos pistones sostienen hasta [\d,]+ kg/);await expect(issues).toHaveCount(0);
 await force.selectOption('60');await expect.poll(()=>setups['MU/p']).toEqual({lift:true,pistons:'both',force:60});await expect(names.filter({hasText:'Pistón a gas 60 N'})).toHaveCount(1);await expect(issues).toContainText(`dos pistones de 60 N sostienen hasta`);await expect(issues).toContainText(`va de ${auto} N`);await expect(door.getByText(/con tirador/)).toHaveCount(0);
 await settled(page,info,'fuerza');await force.selectOption('');await expect.poll(()=>setups['MU/p']).toEqual({lift:true,pistons:'both'});
 await door.getByLabel(/^Pistones de/).selectOption('left');await expect(view.locator('.cutlist-totals')).toContainText('1 pistón');
 await door.getByRole('button',{name:/^Cambiar los pistones/}).click();const side=door.getByRole('textbox',{name:'En el lateral'}),own=door.getByRole('textbox',{name:'En la puerta'});
 await side.fill('120');await expect(side).toHaveAttribute('aria-invalid','true');await own.fill('20');await own.press('Enter');await expect.poll(()=>setups['MU/p']).toEqual({lift:true,pistons:'left',pistonAt:[120,20]});
 await settled(page,info,'pistones');
 await view.getByRole('button',{name:'Colocar en el modelo',exact:true}).click();await expect(view.locator('.hardware-placed')).toHaveText('En el modelo: 2 bisagras, 4 correderas, 1 pistón y 3 tiradores');
 expect(sent.filter(p=>p.pieceId==='MU/p').map(p=>[p.kind,p.side])).toEqual([['hinge','top'],['hinge','top'],['piston','left'],['handle','center']]);
 await door.getByRole('radio',{name:/^Derecha/}).check();await expect(door).toContainText('Alturas: ');await expect(door.getByRole('radio',{name:/^Derecha/})).toBeChecked();expect(setups).toEqual({});
 await expect(view.getByText('Cambió un codo, una corredera, un riel o un pistón: volvé a colocar.')).toBeVisible();
});
