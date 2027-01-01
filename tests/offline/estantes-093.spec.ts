import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,execFileSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {identity,type Furniture,type ShelfHoles} from '../../lib/model';
import {toMuebles,toPlanos} from './fixtures/modules';
import {bajo,placard} from '../fixtures/armadoFixture';
import {cutPiece} from '../fixtures/hardwareFixture';

// 0.9.3 · Fijo o regulable desde Muebles, con los mismos datos que Planos A4, Herrajes y la hoja. UI empaquetada + controlador Ruby
// con dobles; el mueble SINTÉTICO se cambia por el de armadoFixture, que el doble no conoce: lo guardado queda acá, después de pasar por
// la lectura de GuideStore real. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||'ruby';
type Reply={version:1;id:string;result:Record<string,unknown>|null;error:string|null};
type Stored=Record<string,unknown>&{shelfHoles?:ShelfHoles};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],furniture:Stored[],revision:number,owner='';
const CHECK=`require 'json';module PlanosSanto;class ExportError < StandardError;end unless const_defined?(:ExportError);end
require File.expand_path('sketchup_offline/guide_store.rb');raw=STDIN.read;model=Object.new;model.define_singleton_method(:get_attribute){|*_|raw};print JSON.generate(PlanosSanto::GuideStore.new(model).read)`;
const guide=()=>JSON.parse(execFileSync(ruby,['-e',CHECK],{encoding:'utf8',input:JSON.stringify({version:1,revision,selection:furniture.map(f=>f.id),furniture})}));
async function boot(page:Page,folder:string,make:()=>Furniture,saved?:ShelfHoles){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];furniture=[];revision=0;
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 let document:Record<string,unknown>|undefined;
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  if(action==='pdf'){const path=resolve(folder,'PlanosSanto-A4.pdf');await writeFile(path,Buffer.from(data.base64,'base64'));return {version:1,id,error:null,result:{path}};}
  if(action==='save'){furniture=data.furniture;revision++;return {version:1,id,error:null,result:{guide:guide(),modelSaved:false,path:'',fingerprint:'sintetica',document}};}
  if(action==='cutlist'){const pieces=make().pieces.map(p=>cutPiece([p.id],{name:p.name,code:p.code,codes:[p.code],idCodes:[p.code],furnitureId:owner,furnitureName:'Bajo',lengthMm:p.dimensions[0],widthMm:p.dimensions[1],thicknessMm:p.dimensions[2]}));
   return {version:1,id,error:null,result:{schema:1,complete:true,readOnly:true,modelName:'Obra SINTÉTICA',unit:'mm',furniture:[{id:owner,name:'Bajo'}],sections:[],pieces,totals:{pieces:pieces.length,rows:pieces.length,furniture:1,areaM2:0,edgeMeters:0},warnings:[],edges:[]}};}
  if(action==='hardware_status')return {version:1,id,error:null,result:{status:[],roles:{}}};
  const reply=await new Promise<Reply>(done=>{pending.set(id,done);if(!child.stdin.writableEnded)child.stdin.write(raw+'\n');});
  const read=action==='generate'?reply.result?.document as Record<string,unknown>&{furniture:{id:string}[]}:undefined;if(!read)return reply;owner=read.furniture[0].id;
  const f=make(),group=new Matrix4().fromArray(f.referenceTransform||identity()),local=group.clone().invert();
  document={...read,furniture:[{id:read.furniture[0].id,name:f.name,kind:'group',transform:group.toArray(),children:f.pieces.map(p=>({id:p.id,name:p.name,kind:'component',definition:p.definition,transform:local.clone().multiply(new Matrix4().fromArray(p.transform)).toArray(),mesh:p.mesh,children:[]}))}]};
  if(saved&&!furniture.length){furniture=[{id:read.furniture[0].id,explosion:.25,zoom:1,pieces:f.pieces.map((p,i)=>({id:p.id,name:p.name,code:`P${String(i+1).padStart(2,'0')}`})),notes:[],shelfHoles:saved}];revision=1;}
  return {...reply,result:{...reply.result,document,...(furniture.length?{guide:guide()}:{})}};
 });
 await page.addInitScript({content:'window.sketchup={request(raw){window.planosRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});});
 await open(page);
}
async function open(page:Page){
 await page.goto('https://planos-santo.test/index.html');await page.getByRole('checkbox',{name:/Otro mueble/}).uncheck();
 await page.getByRole('button',{name:'Generar guías (1)',exact:true}).click();await expect(page.getByRole('table',{name:'Piezas del mueble'})).toBeVisible();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
async function exported(page:Page,folder:string){
 await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();await expect(page.getByText('PDF guardado:',{exact:false})).toBeVisible();
 return execFileSync('pdftotext',['-raw',resolve(folder,'PlanosSanto-A4.pdf'),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
}
const axe=async(page:Page)=>{const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.impact} ${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`)).toEqual([]);};
async function shots(page:Page,path:(name:string)=>string,name:string){
 for(const [width,height] of [[1536,864],[440,800]]){await page.setViewportSize({width,height});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);
  await page.locator('.shelf-holes').first().scrollIntoViewIfNeeded();await page.waitForTimeout(300);await page.screenshot({path:path(`${name}-${width}.png`)});}
 await page.setViewportSize({width:1536,height:864});
}
const table=(page:Page)=>page.getByRole('table',{name:'Piezas del mueble'}),row=(page:Page,id:string)=>table(page).locator(`tr[data-piece-row="${id}"]`);
const pick=(page:Page,code:string)=>table(page).getByRole('button',{name:`Elegir ${code}`,exact:true}).click();
const press=(page:Page,name:string)=>page.locator('.shelf-holes').getByRole('button',{name,exact:true}).click();
const heights=(page:Page)=>page.locator('.shelf-holes').getByRole('list',{name:'Alturas de los agujeros'}).getByRole('button',{name:/^Cambiar/});
const field=(page:Page,name:string)=>page.locator('.shelf-holes').getByRole('textbox',{name,exact:true});

test('marcarlo y cambiar una altura en Muebles se ve en Planos, Herrajes y la hoja, y vuelve al reabrir',async({page},info)=>{
 await page.addInitScript(()=>{if(location.hostname==='planos-santo.test')localStorage.setItem('planos-santo.a4.shelfHoles.v1','{"up":2,"down":2,"stepMm":32,"edgeMm":37,"diameterMm":5,"depthMm":8}');});
 await boot(page,info.outputDir,bajo);
 // Solo los estantes tienen el control.
 await pick(page,'P05');await expect(page.locator('.shelf-holes')).toHaveCount(0);
 await pick(page,'P13');await expect(row(page,'BM/e1').getByRole('button',{name:'Fijo',exact:true})).toHaveAttribute('aria-pressed','true');
 await press(page,'Regulable');await expect(heights(page)).toHaveText(['221','285','349','413','477']);
 await expect(page.locator('.shelf-holes')).toContainText('P05 y P12: columnas a 70 y 490 del frente.');
 await expect(page.locator('[data-adjustable="true"]').first()).toBeAttached();
 await shots(page,name=>info.outputPath(name),'muebles');await axe(page);
 // Cambiar una, sacar otra y agregar.
 await heights(page).nth(1).click();const input=page.locator('.shelf-heights-edit input');await expect(input).toBeFocused();await expect(input).toHaveValue('285');
 await input.fill('9999');await expect(input).toHaveAttribute('aria-invalid','true');await expect(heights(page)).toHaveCount(5);
 await input.fill('300,5');await expect(heights(page)).toHaveText(['221','300,5','349','413','477']);await input.press('Enter');
 await heights(page).nth(4).click();await press(page,'Sacar');await expect(heights(page)).toHaveText(['221','300,5','349','413']);
 await press(page,'+ Agregar');await input.fill('560 mm');await press(page,'Listo');await expect(heights(page)).toHaveText(['221','300,5','349','413','560']);
 // Escape deja la que estaba.
 await heights(page).nth(0).click();await input.fill('250');await expect(heights(page).nth(0)).toHaveText('250');await input.press('Escape');await expect(heights(page).nth(0)).toHaveText('221');
 await shots(page,name=>info.outputPath(name),'a-mano');
 await pick(page,'P05');await expect(row(page,'BM/e1')).toContainText('Regulable');
 // Lo mismo en Planos A4 y en el PDF.
 await toPlanos(page);const panel=page.getByRole('region',{name:'Estantes regulables',exact:true});
 await panel.getByRole('list',{name:'Estantes del mueble'}).getByRole('button',{name:/P13/}).click();await expect(heights(page)).toHaveText(['221','300,5','349','413','560']);
 await expect(field(page,'Profundidad del agujero en mm')).toHaveValue('8');await expect(field(page,'Distancia entre alturas en mm')).toHaveValue('64');
 await shots(page,name=>info.outputPath(name),'planos');await axe(page);
 const text=await exported(page,info.outputDir);for(const value of ['221 · 300,5 · 349 · 413 · 560',' 70 ',' 490 ','Agujeros de Ø5 y 8 mm de profundidad, a 50 mm del borde del estante','Soporte para estante Ø5 4 u'])expect(text).toContain(value);
 await page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name:'Herrajes',exact:true}).click();await expect(page.getByText(/Soporte para estante Ø5/).first()).toBeVisible();
 // Guardar, cerrar y abrir.
 await toMuebles(page);await page.getByRole('button',{name:/^Guardar guía/}).first().click();await expect.poll(()=>revision).toBe(1);
 expect(furniture[0].shelfHoles).toEqual({rule:'middle',stepMm:64,diameterMm:5,depthMm:8,shelves:[{pieceId:'BM/e1',heights:[221,300.5,349,413,560],gap:[18,702]}]});
 // La guía guardada se abre sola.
 await page.goto('https://planos-santo.test/index.html');await expect(page.getByText('1 mueble · 16 piezas en revisión')).toBeVisible();await toMuebles(page);await pick(page,'P13');await expect(heights(page)).toHaveText(['221','300,5','349','413','560']);
 await toPlanos(page);expect(await exported(page,info.outputDir)).toContain('221 · 300,5 · 349 · 413 · 560');
 // Volver a lo calculado, y fijo de nuevo desde Muebles.
 await toMuebles(page);await pick(page,'P13');await press(page,'Volver a las automáticas');await expect(heights(page)).toHaveText(['221','285','349','413','477']);
 await press(page,'Fijo');await expect(heights(page)).toHaveCount(0);await toPlanos(page);expect(await exported(page,info.outputDir)).not.toContain('AGUJEROS PARA ESTANTES');
});
test('una guía anterior abre igual y pasa a la regla nueva con un botón',async({page},info)=>{
 await boot(page,info.outputDir,bajo,{stepMm:32,edgeMm:37,diameterMm:5,depthMm:10,shelves:[{pieceId:'BM/e1',up:2,down:2}]});
 await pick(page,'P13');const box=page.locator('.shelf-holes');await expect(box).toContainText('de 276 a 404 cada 32');
 await toPlanos(page);const before=await exported(page,info.outputDir);for(const value of ['276 a 404','258 a 386',' 57 ',' 503 '])expect(before).toContain(value);
 await toMuebles(page);await pick(page,'P13');await shots(page,name=>info.outputPath(name),'anterior');await press(page,'Usar la regla nueva');await expect(heights(page)).toHaveText(['221','285','349','413','477']);
 await box.getByText('Más medidas',{exact:true}).click();await field(page,'Distancia al frente y al fondo del estante en mm').fill('60');await expect(box).toContainText('columnas a 80 y 480 del frente');
 await box.getByRole('button',{name:'Automático (50)',exact:true}).click();await expect(box).toContainText('columnas a 70 y 490 del frente');
 await toPlanos(page);expect(await exported(page,info.outputDir)).toContain('221 a 477');
});
test('una fila de estantes iguales los marca a todos, y desde Planos se puede dejar uno fijo',async({page},info)=>{
 await boot(page,info.outputDir,placard);await page.getByRole('checkbox',{name:'Agrupar componentes iguales',exact:true}).check();
 const shelves=table(page).getByRole('row').filter({hasText:'×4'}).filter({hasNotText:'Lateral'}).first(),code=(await shelves.locator('.piece-code-button').textContent())!;
 await pick(page,code);await press(page,'Regulable');const box=page.locator('.shelf-holes');
 await expect(box.getByRole('list',{name:'Estantes de esta fila'}).locator('[data-adjustable]')).toHaveCount(4);
 await shots(page,name=>info.outputPath(name),'iguales');await axe(page);
 await toPlanos(page);const text=await exported(page,info.outputDir);expect(text).toContain(`${code} ×4 `);expect(text).toContain('Soporte para estante Ø5 16 u');
 await box.getByRole('list',{name:'Estantes del mueble'}).getByRole('button',{name:new RegExp(code)}).first().click();await press(page,'Fijo');
 await toMuebles(page);await expect(box).toContainText('3 de 4 regulables');
});

// 0.9.4: se prueba tecleando: `fill` pega el número entero y no pasa por los valores del medio.
test('una medida que no vale, tecleada, deja la que había',async({page},info)=>{
 await boot(page,info.outputDir,bajo);await pick(page,'P13');await press(page,'Regulable');
 const before=['221','285','349','413','477'],box=page.locator('.shelf-heights-edit').getByRole('textbox'),write=async(target:ReturnType<typeof field>,text:string)=>{await target.press('ControlOrMeta+a');await target.pressSequentially(text);};
 await expect(heights(page)).toHaveText(before);
 // «3000» pasa por 300: no queda 300, el motivo sigue a la vista y «Listo» no lo da por bueno.
 await press(page,'Cambiar la altura 221');await write(box,'3000');await box.press('Enter');
 await expect(heights(page)).toHaveText(before);await expect(box).toHaveAttribute('aria-invalid','true');await expect(page.locator('.shelf-heights-edit .shelf-holes-range')).toBeVisible();
 await press(page,'Listo');await expect(box).toBeVisible();await box.press('Escape');await expect(box).toHaveCount(0);await expect(heights(page)).toHaveText(before);
 // Un error de tipeo corregido no deja el hueco «a mano».
 await expect(page.getByRole('button',{name:'Volver a las automáticas',exact:true})).toHaveCount(0);
 // Uno nuevo que no vale no se agrega, y al corregirlo sí.
 await press(page,'+ Agregar');await write(box,'1850');await expect(heights(page)).toHaveText(before);await write(box,'100');await box.press('Enter');
 await expect(box).toHaveCount(0);await expect(heights(page)).toHaveText(['100',...before]);
 await press(page,'Volver a las automáticas');await expect(heights(page)).toHaveText(before);
 // Las de todo el mueble: «500» pasa por 50 y «450», por 45.
 await page.locator('.shelf-holes-more summary').click();
 for(const [name,typed] of [['Distancia entre alturas en mm','500'],['Distancia al frente y al fondo del estante en mm','4500']] as const){
  const input=field(page,name),was=await input.inputValue();await write(input,typed);await expect(input).toHaveValue(typed);await expect(input).toHaveAttribute('aria-invalid','true');
  await input.press('Tab');await expect(input).toHaveValue(was);await expect(heights(page)).toHaveText(before);
 }
 // Lo que vale se sigue usando al escribirlo.
 const step=field(page,'Distancia entre alturas en mm');await write(step,'32');await expect(heights(page)).not.toHaveText(before);await expect(step).toHaveValue('32');
});
