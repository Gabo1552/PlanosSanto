import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,execFileSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {existsSync} from 'node:fs';
import {identity,type Furniture} from '../../lib/model';
import {bajo} from '../fixtures/armadoFixture';
import {cutPiece} from '../fixtures/hardwareFixture';
import {toPlanos} from './fixtures/modules';

// 0.8.61 · Altura de las bisagras: se escribe en Herrajes, se manda a dibujar y suma su hoja en el PDF. UI empaquetada + controlador
// Ruby real con dobles; Piezas, lo dibujado y el PDF de este mueble SINTÉTICO se responden acá. No es SketchUp nativo.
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
const read=()=>bajo().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Bajo',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
async function exported(page:Page,folder:string){
 await toPlanos(page);await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();await expect(page.getByText('PDF guardado:',{exact:false})).toBeVisible();
 return execFileSync('pdftotext',['-raw',resolve(folder,'guia.pdf'),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
}

test('cambiar una altura: se dibuja ahí, avisa si después cambia y la hoja de agujeros sale en el PDF',async({page},info)=>{
 await boot(page,info.outputDir,bajo,read);
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});
 await bar.locator('.name-proposals-axes summary').click();const front=bar.getByLabel('Frente local',{exact:true});await front.selectOption('0,1');await front.selectOption('1,-1');await bar.getByRole('button',{name:'Descartar',exact:true}).click();
 expect(await exported(page,info.outputDir)).not.toContain('AGUJEROS PARA BISAGRAS');
 await rail(page,'Herrajes').click();const view=page.locator('section.hardware'),doors=view.locator('.hinge-door'),first=doors.nth(0),second=doors.nth(1),sheet=view.getByRole('checkbox',{name:/Sumar a la guía la hoja de agujeros/});
 await expect(doors).toHaveCount(2);await expect(first).toContainText('Alturas: 110 · 606 mm (automáticas)');await expect(sheet).not.toBeChecked();
 const place=view.getByRole('button',{name:/^(Colocar en el modelo|Volver a colocar)$/}),moved=view.getByText('Cambió la altura de alguna bisagra: volvé a colocar.');
 await place.click();await expect(view.getByText('6 herrajes colocados',{exact:false})).toBeVisible();await expect(moved).toHaveCount(0);
 await first.getByRole('button',{name:/^Cambiar las alturas de Puerta/}).click();
 const low=first.getByRole('textbox',{name:/^Bisagra 1 de/}),high=first.getByRole('textbox',{name:/^Bisagra 2 de/});
 await low.fill('150');await expect(moved).toBeVisible();await expect(sheet).toBeChecked();await expect(sheet).toBeDisabled();
 // Lo que no entra en la puerta se marca, no se usa y al salir vuelve lo anterior.
 await high.fill('700');await expect(high).toHaveAttribute('aria-invalid','true');await high.blur();await expect(high).toHaveValue('606');
 // El estante de 440 choca con una bisagra a 345.
 await high.fill('345');await expect(first.getByRole('list')).toContainText('La bisagra a 345 mm choca con');
 // Escrita más abajo que la primera, al salir quedan en orden.
 await high.fill('80,5');await high.press('Enter');await expect(low).toHaveValue('80,5');await expect(high).toHaveValue('150');await high.fill('500');await low.fill('150');
 await expect(first.getByRole('list')).toHaveCount(0);
 for(const [width,height] of [[1536,864],[1100,700],[440,800]]){await page.setViewportSize({width,height});await first.scrollIntoViewIfNeeded();await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);await page.screenshot({path:info.outputPath(`alturas-${width}.png`),fullPage:width===440});}
 await page.setViewportSize({width:1536,height:864});
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`)).toEqual([]);
 await place.click();await expect(moved).toHaveCount(0);
 const drawn=(id:string)=>sent.filter(p=>p.pieceId===id).map(p=>[p.heightMm,p.matrix[14]]);
 expect(drawn('BM/p1')).toEqual([[150,252],[500,602]]);expect(drawn('BM/p2')).toEqual([[110,212],[606,708]]);
 const text=await exported(page,info.outputDir);for(const value of ['AGUJEROS PARA BISAGRAS','150','500','152','502'])expect(text).toContain(value);
 // Las mismas en la otra puerta y volver a las automáticas; la hoja se puede sacar.
 await rail(page,'Herrajes').click();await first.getByRole('button',{name:/^Cambiar las alturas/}).click();await first.getByRole('button',{name:'Usar en la otra puerta igual de alta',exact:true}).click();
 await expect(second).toContainText('Alturas: 150 · 500 mm');await expect(second).not.toContainText('automáticas');
 await first.getByRole('button',{name:'Automáticas',exact:true}).click();await expect(low).toHaveValue('110');await first.getByRole('button',{name:'Usar en la otra puerta igual de alta',exact:true}).click();
 await expect(second).toContainText('Alturas: 110 · 606 mm (automáticas)');await expect(sheet).toBeEnabled();await sheet.uncheck();
 expect(await exported(page,info.outputDir)).not.toContain('AGUJEROS PARA BISAGRAS');
});
