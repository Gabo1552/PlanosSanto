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

// 0.8.58 · Herrajes: puertas que parecen corredizas. UI empaquetada + controlador Ruby real con dobles; Piezas y lo elegido
// por pieza de este mueble SINTÉTICO se responden acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],roles:Record<string,string>,owner='';
async function boot(page:Page,folder:string,make:()=>Furniture,cuts:()=>unknown){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];roles={};
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  if(action==='cutlist'){const pieces=cuts();return pieces?{version:1,id,error:null,result:{schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:owner,name:'Placard M6'}],sections:[],pieces,totals:{pieces:7,rows:7,furniture:1,areaM2:0,edgeMeters:0},warnings:[],edges:[]}}:{version:1,id,result:null,error:'No se pudo leer el modelo.'};}
  if(action==='hardware_status')return {version:1,id,error:null,result:{status:[],roles}};
  if(action==='hardware_role'){for(const piece of data.pieceIds)if(data.role)roles[piece]=data.role;else delete roles[piece];return {version:1,id,error:null,result:{roles}};}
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
const placard=()=>furnitureOf('CO','Placard M6',[
 board('CO/li','Lateral',[18,600,2400],[0,0,0]),board('CO/ld','Lateral',[18,600,2400],[1782,0,0]),board('CO/piso','Piso',[1764,600,18],[18,0,80]),board('CO/techo','Techo',[1764,600,18],[18,0,2382]),board('CO/fondo','Fondo',[1800,3,2400],[0,600,0]),
 board('CO/p1','Puerta',[910,18,2270],[20,5,105]),board('CO/p2','Puerta',[910,18,2270],[870,45,105])]);
const read=()=>placard().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Placard M6',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));

test('dos «Puerta» que se pisan: el aviso aparece con el frente marcado, un clic las deja como corredizas, sin bisagras y con sus rieles',async({page},info)=>{
 await boot(page,info.outputDir,placard,read);
 const rail=(name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const front=bar.getByLabel('Frente local',{exact:true});await front.selectOption('0,1');await front.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
 await rail('Herrajes').click();const view=page.locator('section.hardware'),off=view.getByRole('button',{name:'Son corredizas',exact:true});
 await expect(view.getByText('P06 y P07 parecen corredizas.')).toBeVisible();await expect(view).toContainText('Bisagra');
 await page.setViewportSize({width:1536,height:864});await page.screenshot({path:info.outputPath('aviso-1536.png')});
 await page.setViewportSize({width:440,height:800});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);await page.screenshot({path:info.outputPath('aviso-440.png'),fullPage:true});
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>v.id)).toEqual([]);
 await off.click();await expect(off).toHaveCount(0);await expect(view.getByText('Listo: corredizas, sin bisagras.',{exact:false})).toBeVisible();expect(Object.entries(roles).sort()).toEqual([['CO/p1','sliding'],['CO/p2','sliding']]);
 await expect(view.getByText('parecen corredizas',{exact:false})).toHaveCount(0);await expect(view).toContainText('Elegidos por pieza');
 // 0.8.72: los rieles entran solos en la compra, por barra; con 0 en Cantidades del taller, no.
 await expect(view.locator('tr[data-hardware^="hinge:"]')).toHaveCount(0);await expect(view.locator('tr[data-hardware^="rail:"]')).toHaveCount(2);
 await page.setViewportSize({width:1366,height:768});await view.getByRole('button',{name:'Lista de compra',exact:true}).click();
 await expect(view.locator('tr[data-item*="Riel superior"] .qty')).toHaveText('1 barra');await expect(view.locator('tr[data-item*="Riel inferior"] .qty')).toHaveText('1 barra');
 const toggle=view.getByRole('button',{name:'Cantidades del taller',exact:true});await toggle.click();const rails=view.getByRole('textbox',{name:'Rieles por hueco corredizo',exact:true});
 await rails.fill('0');await rails.press('Enter');await expect(view.locator('tr[data-item*="Riel"]')).toHaveCount(0);
 await rails.fill('3');await expect(rails).toHaveAttribute('aria-invalid','true');await rails.blur();await expect(rails).toHaveValue('0');
 await view.getByRole('button',{name:'Volver a los de fábrica'}).click();await expect(rails).toHaveValue('2');await expect(view.locator('tr[data-item*="Riel"]')).toHaveCount(2);
});
