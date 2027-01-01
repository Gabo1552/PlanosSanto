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
import {RAIL_CASES,placardRieles} from '../fixtures/rielesFixture';

// 0.9.4 · Herrajes: cada × saca lo que dice, lo que falta o sobra en el modelo se avisa, y una sola puerta sin tirador. UI empaquetada + controlador
// Ruby real con dobles; Piezas, lo guardado y lo dibujado de estos muebles SINTÉTICOS se responden acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
type Placement={kind:string;pieceId:string;side:string;spec?:string;codo?:number;heightMm?:number};type Row={furnitureId:string}&Record<string,unknown>;
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],owner='',status:Row[]=[],sent:Placement[][]=[],setups:Record<string,Record<string,unknown>>={},roles:Record<string,string>={},called='';
/** Como HardwareModel.status de Ruby. */
const drawn=(placements:Placement[]):Row[]=>{
 const of=(...kinds:string[])=>placements.filter(p=>kinds.includes(p.kind)),specs=(...kinds:string[])=>Object.fromEntries(of(...kinds).map(p=>[p.pieceId,p.spec||''])),doors=[...new Set(of('hinge').map(p=>p.pieceId))];
 return placements.length?[{furnitureId:owner,furnitureName:called,hinges:of('hinge').length,runners:of('runner').length,rails:of('rail').length,handles:of('handle').length,locks:of('lock').length,specs:specs('runner','rail','piston'),handleSpecs:specs('handle'),lockSpecs:specs('lock'),
  sides:Object.fromEntries(of('hinge').map(p=>[p.pieceId,p.side])),codos:Object.fromEntries(of('hinge').filter(p=>p.codo).map(p=>[p.pieceId,p.codo])),heights:Object.fromEntries(doors.map(id=>[id,of('hinge').filter(p=>p.pieceId===id).map(p=>p.heightMm)]))}]:[];
};
async function boot(page:Page,folder:string,f:Furniture){called=f.name;
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];status=[];sent=[];setups={};roles={};
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  if(action==='cutlist'){const pieces=rowsOf(f);return {version:1,id,error:null,result:{schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:owner,name:f.name}],sections:[],pieces,totals:{pieces:7,rows:7,furniture:1,areaM2:0,edgeMeters:0},warnings:[],edges:[]}};}
  if(action==='hardware_status')return {version:1,id,error:null,result:{status,roles,setups}};
  if(action==='hardware_role'){for(const piece of data.pieceIds)if(data.role)roles[piece]=data.role;else delete roles[piece];return {version:1,id,error:null,result:{roles}};}
  if(action==='hardware_setup'){
   for(const [piece,change] of Object.entries(data.changes as typeof setups)){const own=Object.fromEntries(Object.entries({...setups[piece],...change}).filter(([,value])=>value!=null));if(Object.keys(own).length)setups[piece]=own;else delete setups[piece];}
   return {version:1,id,error:null,result:{setups}};
  }
  if(action==='hardware_place'){const placements=data.furniture.flatMap((entry:{placements:Placement[]})=>entry.placements);sent.push(placements);status=drawn(placements);return {version:1,id,error:null,result:{placed:placements.length,status}};}
  const reply=await new Promise<Reply>(done=>{pending.set(id,done);if(!child.stdin.writableEnded)child.stdin.write(raw+'\n');});
  const document=action==='generate'?reply.result?.document:undefined;if(!document)return reply;owner=document.furniture[0].id;
  const group=new Matrix4().fromArray(f.referenceTransform||identity()),local=group.clone().invert();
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
/** Dos puertas iguales: en Piezas son una sola fila. */
const bajo=()=>furnitureOf('MU','Bajo mesada',[board('MU/li','Lateral',[18,560,720],[0,0,0]),board('MU/ld','Lateral',[18,560,720],[882,0,0]),board('MU/t','Techo',[864,560,18],[18,0,702]),board('MU/f','Fondo',[900,3,720],[0,560,0]),
 board('MU/p1','Puerta',[448,18,716],[2,-18,2]),board('MU/p2','Puerta',[448,18,716],[450,-18,2])]);
const rowsOf=(f:Furniture)=>{const rows=new Map<string,Furniture['pieces']>();for(const p of f.pieces)rows.set(`${p.name} ${p.dimensions}`,[...(rows.get(`${p.name} ${p.dimensions}`)||[]),p]);
 return [...rows.values()].map(own=>cutPiece(own.map(p=>p.id),{name:own[0].name,code:own[0].code,codes:own.map(p=>p.code),idCodes:own.map(p=>p.code),furnitureId:owner,furnitureName:f.name,lengthMm:own[0].dimensions[0],widthMm:own[0].dimensions[1],thicknessMm:own[0].dimensions[2]}));};
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});

async function front(page:Page){
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const axis=bar.getByLabel('Frente local',{exact:true});await axis.selectOption('0,1');await axis.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
}
const settled=async(page:Page,info:{outputPath:(name:string)=>string},name:string)=>{
 for(const [width,height,zoom] of [[1536,864,100],[1536,864,160],[440,900,100],[440,900,160]]){await page.setViewportSize({width,height});await page.evaluate(percent=>window.dispatchEvent(new CustomEvent('planos-santo-text-zoom',{detail:{percent}})),zoom);await page.locator('.hardware-card').first().scrollIntoViewIfNeeded();
  // Nada de lo de acá sale de la tarjeta (a 440 con letra de 160 % hay otros avisos de la ventana que no entran).
  await expect.poll(()=>page.evaluate(()=>{const edge=(document.querySelector('.hardware-card') as HTMLElement).getBoundingClientRect().right;return [...document.querySelectorAll('.hardware-sheet>.cutlist-warning,.fronts,.fronts *,.hardware-source *')].filter(n=>n.getBoundingClientRect().right>edge+1).map(n=>`${n.tagName} ${n.textContent}`);})).toEqual([]);await page.screenshot({path:info.outputPath(`${name}-${width}-${zoom}.png`),fullPage:true});}
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-text-zoom',{detail:{percent:100}})));await page.setViewportSize({width:1536,height:864});
 const {violations}=await new AxeBuilder({page}).include('section.hardware').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`)).toEqual([]);
};

const names=(page:Page)=>page.locator('.is-calculated .hardware-name');

test('corredizas: la × de «Tirador» y la de «Cerradura» sacan solo eso; la del riel, todo lo de ese hueco, y el modelo se limpia',async({page},info)=>{
 await boot(page,info.outputDir,placardRieles(RAIL_CASES[2]));await front(page);setups={'R/h2':{lock:true}};await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),row=(text:string)=>view.locator('tr.is-calculated').filter({hasText:text}),place=view.getByRole('button',{name:/^(Colocar en el modelo|Volver a colocar)$/});
 await expect(names(page)).toHaveText(['Tirador','Cerradura','Riel superior oficina, tramo de 1764 mm','Riel inferior oficina, tramo de 1764 mm'].map(text=>text.replace('oficina','placard')));
 // Un solo botón por renglón, cada uno con lo suyo.
 const words=()=>view.locator('tr.is-calculated').evaluateAll(list=>list.map(tr=>[...tr.querySelectorAll('.hardware-without')].map(b=>b.getAttribute('title'))));
 expect(await words()).toEqual([['Sin tirador'],['Sin cerradura'],['Estas corredizas no llevan herrajes'],[]]);
 await place.click();await expect(view.locator('.hardware-placed')).toContainText('2 rieles');await expect(view.locator('.cutlist-warning')).toHaveCount(0);
 await settled(page,info,'corredizas');
 await row('Tirador').getByRole('button',{name:/: sin tirador$/}).click();
 await expect(row('Tirador')).toHaveCount(0);await expect(row('Riel')).toHaveCount(2);await expect(row('Cerradura')).toHaveCount(1);expect(roles).toEqual({});
 await expect(view.getByText('Cambió un tirador o una cerradura: volvé a colocar.')).toBeVisible();
 await row('Cerradura').getByRole('button',{name:/: sin cerradura$/}).click();await expect(row('Cerradura')).toHaveCount(0);await expect(row('Riel')).toHaveCount(2);await expect.poll(()=>setups).toEqual({});
 await expect(view.locator('.cutlist-notice')).toContainText('sin cerradura. Se vuelve a poner en «Tiradores y cerraduras».');
 // El riel es de las tres hojas: se sacan juntas.
 await row('Riel superior').getByRole('button',{name:/ ×3: no lleva herrajes$/}).click();await expect.poll(()=>roles).toEqual({'R/h1':'none','R/h2':'none','R/h3':'none'});
 await expect(view.locator('.hardware-empty')).toHaveText('Sin herrajes');await expect(view.locator('.hardware-placed')).toContainText('En el modelo:');
 const left=view.getByText('en el modelo quedan herrajes que ya no lleva. Volvé a colocar.',{exact:false});await expect(left).toBeVisible();await settled(page,info,'sobran');
 await expect(place).toHaveText('Volver a colocar');await expect(place).toBeEnabled();await place.click();
 await expect(view.locator('.hardware-placed')).toHaveCount(0);await expect(left).toHaveCount(0);expect(sent[sent.length-1]).toEqual([]);await expect(view.locator('.cutlist-notice')).toContainText('se sacaron del modelo los herrajes que ya no van');
});
test('falta colocar: de «No» a «Sí», con una cerradura y con una sola puerta sin tirador, que sigue al volver a abrir',async({page},info)=>{
 await boot(page,info.outputDir,bajo());await front(page);await rail(page,'Herrajes').click();
 const view=page.locator('section.hardware'),lead=view.getByRole('group',{name:'La obra lleva tiradores'}),place=view.getByRole('button',{name:/^(Colocar en el modelo|Volver a colocar)$/}),warnings=view.locator('.cutlist-warning'),fronts=view.locator('.fronts'),count=(kind:string)=>sent[sent.length-1].filter(p=>p.kind===kind).map(p=>p.pieceId);
 // Sin nada colocado no falta nada: el botón ya lo dice.
 await expect(names(page)).toHaveText(['Bisagra cazoleta 35 mm','Tirador'].map(text=>new RegExp(`^${text}`)));await expect(warnings).toHaveCount(0);
 await lead.getByRole('button',{name:'No'}).click();await place.click();await expect(view.locator('.hardware-placed')).toHaveText('En el modelo: 4 bisagras');await expect(warnings).toHaveCount(0);
 await lead.getByRole('button',{name:'Sí'}).click();await expect(warnings).toHaveText(['Falta colocar 2 tiradores.']);
 await fronts.getByRole('button',{name:/^Cambiar tiradores/}).click();await fronts.getByRole('checkbox',{name:/^Cerradura en/}).first().check();await expect(warnings).toHaveText(['Falta colocar 2 tiradores y 1 cerradura.']);
 // Una de las dos, sin tirador: lo mismo que deja la herramienta.
 const where=fronts.locator('[data-front="MU/p2"]').getByLabel(/^Posición del tirador/);await where.selectOption({label:'Sin tirador'});await expect.poll(()=>setups['MU/p2']).toEqual({handle:'none'});
 await expect(warnings).toHaveText(['Falta colocar 1 tirador y 1 cerradura.']);await expect(view.locator('tr.is-calculated').filter({hasText:'Tirador'}).locator('.qty')).toHaveText('1');await expect(fronts).toContainText('1 tirador · 1 cerradura');
 await settled(page,info,'falta');
 await place.click();await expect(warnings).toHaveCount(0);expect([count('handle'),count('lock'),count('hinge').length]).toEqual([['MU/p1'],['MU/p1'],4]);
 await page.reload();await rail(page,'Herrajes').click();
 await expect(view.locator('tr.is-calculated').filter({hasText:'Tirador'}).locator('.qty')).toHaveText('1');await expect(warnings).toHaveCount(0);await fronts.getByRole('button',{name:/^Cambiar tiradores/}).click();await expect(where).toHaveValue('none');
 // A mano arranca del medio; y de «Sin tirador» se vuelve a la automática.
 await where.selectOption('hand');await expect.poll(()=>setups['MU/p2']).toEqual({handle:358});await where.selectOption('none');await where.selectOption('auto');await expect.poll(()=>setups['MU/p2']).toBeUndefined();await expect(warnings).toHaveText(['Falta colocar 1 tirador.']);
 // Lo sacado con la × del renglón se ve igual.
 await view.getByRole('button',{name:/^Puerta.*: sin tirador$/}).click();await expect(where).toHaveValue('none');await where.selectOption('auto');await expect.poll(()=>setups['MU/p2']).toEqual({handle:'auto'});
});
