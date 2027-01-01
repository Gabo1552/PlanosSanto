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
import {tres} from '../fixtures/tiradores094';

// 0.9.3 · Tiradores y cerraduras en Herrajes: si la obra lleva, cuál, dónde va el de cada pieza y qué se coloca. UI empaquetada + controlador Ruby
// real con dobles; Piezas, lo guardado y lo dibujado de este mueble SINTÉTICO se responden acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
type Placement={kind:string;lengthMm:number|null;spec?:string;type?:string;pieceId:string;side:string;heightMm:number;matrix:number[]};type Placed={furnitureId:string;furnitureName:string;hinges:number;runners:number;handles:number;locks:number;handleSpecs:Record<string,string>;lockSpecs:Record<string,string>;specs:Record<string,string>;sides:Record<string,string>};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],owner='',status:Placed[]=[],sent:Placement[]=[],setups:Record<string,Record<string,unknown>>={},refuse='',told:unknown[]=[];
const send=async(action:string,data:unknown={})=>{const id=`t${Math.random()}`,reply=await new Promise<Reply>(done=>{pending.set(id,done);child.stdin.write(JSON.stringify({version:1,id,action,data})+'\n');});if(reply.error)throw Error(reply.error);return reply.result as unknown;};
const addFicha=async(name:string)=>{const library=await send('catalog_load') as {catalog:{revision:number}};await send('catalog_add',{revision:library.catalog.revision,item:{name,kind:'hardware'}});};
async function boot(page:Page,folder:string,make:()=>Furniture,cuts:()=>unknown){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];status=[];sent=[];setups={};refuse='';told=[];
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
  if(action==='hardware_handles')told.push(data);
  if(action==='hardware_place'){
   sent=data.furniture[0].placements;const row:Placed={furnitureId:owner,furnitureName:'Bajo',hinges:0,runners:0,handles:0,locks:0,handleSpecs:{},lockSpecs:{},specs:{},sides:{}};
   for(const p of sent){row[({hinge:'hinges',runner:'runners',handle:'handles',lock:'locks'} as Record<string,string>)[p.kind] as 'hinges']++;if(p.spec)(p.kind==='handle'?row.handleSpecs:p.kind==='lock'?row.lockSpecs:row.specs)[p.pieceId]=p.spec;if(p.kind==='hinge')row.sides[p.pieceId]=p.side;}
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
/** Una puerta y un cajón de un bajo mesada. */
const mueble=()=>furnitureOf('MU','Bajo',[board('MU/li','Lateral',[18,560,720],[0,0,0]),board('MU/ld','Lateral',[18,560,720],[582,0,0]),board('MU/t','Techo',[564,560,18],[18,0,702]),board('MU/f','Fondo',[600,3,720],[0,560,0]),
 board('MU/p','Puerta',[596,18,500],[2,-18,2]),board('MU/c','Frente cajón',[596,18,200],[2,-18,505])],place.recto);
const read=()=>mueble().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Bajo',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});

async function front(page:Page){
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const axis=bar.getByLabel('Frente local',{exact:true});await axis.selectOption('0,1');await axis.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
}
const settled=async(page:Page,info:{outputPath:(name:string)=>string},name:string)=>{
 for(const [width,height] of [[1536,864],[1100,700],[440,900]]){await page.setViewportSize({width,height});await page.locator('.fronts').scrollIntoViewIfNeeded();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);await page.screenshot({path:info.outputPath(`${name}-${width}.png`)});}
 await page.setViewportSize({width:1536,height:864});
 const {violations}=await new AxeBuilder({page}).include('section.hardware').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`)).toEqual([]);
};

test('la obra lleva tiradores: cuál, dónde y qué se coloca; con «No», nada',async({page},info)=>{
 await boot(page,info.outputDir,mueble,read);await addFicha('Tirador barra 128 mm negro');await addFicha('Tirador barra 128 mm aluminio');await addFicha('Tirador barra 160 mm negro');await front(page);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),bar=view.getByRole('group',{name:'Tiradores',exact:true}),lead=bar.getByRole('group',{name:'La obra lleva tiradores'}),colors=bar.getByRole('group',{name:'Color de los tiradores'}),which=bar.getByLabel('Tirador de la obra'),names=view.locator('.is-calculated .hardware-name'),stale=view.getByText('Cambió un tirador o una cerradura: volvé a colocar.');
 await expect(lead.getByRole('button',{name:'Sí'})).toHaveAttribute('aria-pressed','true');await expect(colors.getByRole('button',{name:'Negro'})).toHaveAttribute('aria-pressed','true');
 // Dos negras: hay que elegir. Solo se ofrecen las de ese color.
 await expect(which.locator('option')).toHaveText(['Elegí uno','Tirador barra 128 mm negro','Tirador barra 160 mm negro']);await which.selectOption({label:'Tirador barra 128 mm negro'});
 await expect(names.filter({hasText:'Tirador barra 128 mm negro'})).toHaveCount(1);
 await colors.getByRole('button',{name:'Aluminio'}).click();await expect(names.filter({hasText:'Tirador barra 128 mm aluminio'})).toHaveCount(1);
 await expect.poll(()=>told[told.length-1]).toEqual({centers:128,color:'aluminio',handles:true});
 await view.getByRole('button',{name:'Colocar en el modelo',exact:true}).click();await expect(view.locator('.hardware-placed')).toHaveText('En el modelo: 2 bisagras, 2 correderas y 2 tiradores');await expect(stale).toHaveCount(0);
 // Puerta de 500 en un bajo: agujeros a 60 y 188 de arriba. Cajón: al medio, a 60 de arriba.
 expect(sent.filter(p=>p.kind==='handle').map(p=>[p.pieceId,p.lengthMm,p.type,p.matrix[14]]).sort()).toEqual([['MU/c',128,'aluminio',505+140],['MU/p',128,'aluminio',2+500-124]]);
 // Por pieza: abajo, y una cerradura con su altura.
 const fronts=view.locator('.fronts');await expect(fronts).toContainText('2 tiradores · sin cerraduras');await fronts.getByRole('button',{name:/^Cambiar tiradores/}).click();
 const door=fronts.locator('[data-front="MU/p"]');await door.getByLabel(/^Posición del tirador/).selectOption('bottom');await expect.poll(()=>setups['MU/p']).toEqual({handle:'bottom'});await expect(stale).toBeVisible();
 await door.getByLabel(/^Posición del tirador/).selectOption('hand');await expect.poll(()=>setups['MU/p']).toEqual({handle:124});
 const at=door.getByRole('textbox',{name:/^Altura del tirador/});await at.fill('20');await expect(at).toHaveAttribute('aria-invalid','true');await at.press('Enter');await expect(at).toHaveValue('124');await at.fill('300');await at.press('Enter');await expect.poll(()=>setups['MU/p']).toEqual({handle:300});
 await door.getByRole('checkbox',{name:/^Cerradura en/}).check();await expect.poll(()=>setups['MU/p']).toEqual({handle:300,lock:true});await expect(names.filter({hasText:'Cerradura'})).toHaveCount(1);
 const lock=door.getByRole('textbox',{name:/^Altura de la cerradura/});await lock.fill('150');await lock.press('Enter');await expect.poll(()=>setups['MU/p']).toEqual({handle:300,lock:150});
 await settled(page,info,'tiradores');
 await view.getByRole('button',{name:'Volver a colocar',exact:true}).click();await expect(stale).toHaveCount(0);await expect(view.locator('.hardware-placed')).toContainText('1 cerradura');
 expect(sent.filter(p=>p.kind==='lock').map(p=>p.matrix[14])).toEqual([152]);
 // «No»: ni compra ni modelo; la cerradura sigue. Se recuerda al volver.
 await lead.getByRole('button',{name:'No'}).click();await expect(names.filter({hasText:'Tirador'})).toHaveCount(0);await expect(names.filter({hasText:'Cerradura'})).toHaveCount(1);await expect(stale).toBeVisible();await expect(which).toHaveCount(0);
 await expect.poll(()=>told[told.length-1]).toMatchObject({handles:false});
 await view.getByRole('button',{name:'Volver a colocar',exact:true}).click();await expect(stale).toHaveCount(0);expect(sent.some(p=>p.kind==='handle')).toBe(false);
 await rail(page,'Muebles').click();await rail(page,'Herrajes').click();await expect(lead.getByRole('button',{name:'No'})).toHaveAttribute('aria-pressed','true');
});
test('el color elegido en la barra de SketchUp llega a la ventana; sin fichas también anda',async({page},info)=>{
 await boot(page,info.outputDir,mueble,read);await front(page);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),colors=view.getByRole('group',{name:'Color de los tiradores'});await expect(view.getByText('Sin ficha: se dibuja uno de 128 mm entre agujeros.')).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-handle-color',{detail:{color:'aluminio'}})));
 await expect(colors.getByRole('button',{name:'Aluminio'})).toHaveAttribute('aria-pressed','true');await expect(view.locator('.is-calculated .hardware-name').filter({hasText:'Tirador aluminio'})).toHaveCount(1);
});
// 0.9.4: lo que se cuenta, lo que se coloca y lo que se avisa dicen lo mismo.
test('tres hojas corredizas: la del medio va sin tirador y se dice por qué',async({page},info)=>{
 const closet=()=>tres(),rows=()=>closet().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Placard',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
 await boot(page,info.outputDir,closet,rows);await front(page);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware');await expect(view).toContainText('la hoja del medio va sin tirador: uno que sobresale choca con la vecina; usá uno embutido.');
 await expect(view.locator('.fronts')).toContainText('2 tiradores');
 await view.getByRole('button',{name:'Colocar en el modelo',exact:true}).click();await expect(view.locator('.hardware-placed')).toContainText('2 tiradores');
 expect(sent.filter(p=>p.kind==='handle').map(p=>[p.pieceId,p.matrix[12],p.matrix[14]]).sort()).toEqual([['T3/h1',48,1050],['T3/h3',1752,1050]]);
 await view.screenshot({path:info.outputPath('hoja-del-medio.png')});
});
