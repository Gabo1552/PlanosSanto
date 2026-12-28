import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,execFileSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {existsSync} from 'node:fs';
import {identity,type Furniture} from '../../lib/model';
import {toPlanos,planosTab} from './fixtures/modules';
import {bajo,placard} from '../fixtures/armadoFixture';

// 0.8.57 · Estantes regulables: se marcan en Planos A4 y la hoja de perforado sale en el PDF. UI empaquetada + controlador
// Ruby real con dobles de la API; el mueble SINTÉTICO del doble se cambia por los de armadoFixture. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[];
async function boot(page:Page,folder:string,make:()=>Furniture){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  // The double does not know these pieces: the PDF the editor sends is kept as it is, without the check of the model.
  if(action==='pdf'){const path=resolve(folder,'PlanosSanto-A4.pdf');await writeFile(path,Buffer.from(data.base64,'base64'));return {version:1,id,error:null,result:{path}};}
  const reply=await new Promise<Reply>(done=>{pending.set(id,done);if(!child.stdin.writableEnded)child.stdin.write(raw+'\n');});
  const document=action==='generate'?reply.result?.document:undefined;if(!document)return reply;
  const f=make(),group=new Matrix4().fromArray(f.referenceTransform||identity()),local=group.clone().invert();
  return {...reply,result:{...reply.result,document:{...document,furniture:[{id:document.furniture[0].id,name:f.name,kind:'group',transform:group.toArray(),children:f.pieces.map(p=>({id:p.id,name:p.name,kind:'component',definition:p.definition,transform:local.clone().multiply(new Matrix4().fromArray(p.transform)).toArray(),mesh:p.mesh,children:[]}))}]}}};
 });
 await page.addInitScript({content:'window.sketchup={request(raw){window.planosRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await page.getByRole('checkbox',{name:/Otro mueble/}).uncheck();
 await page.getByRole('button',{name:'Generar guías (1)',exact:true}).click();await toPlanos(page);
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
async function exported(page:Page,folder:string){
 await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();await expect(page.getByText('PDF guardado:',{exact:false})).toBeVisible();
 return execFileSync('pdftotext',['-raw',resolve(folder,'PlanosSanto-A4.pdf'),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
}
async function shots(page:Page,path:(name:string)=>string,name:string){
 for(const [width,height] of [[1536,864],[1100,700],[440,800]]){await page.setViewportSize({width,height});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);
  await page.screenshot({path:path(`${name}-${width}.png`),fullPage:width===440});}
 await page.setViewportSize({width:1536,height:864});
}
const axe=async(page:Page)=>{const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.impact} ${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(' ; ')}`)).toEqual([]);};

const panel=(page:Page)=>page.getByRole('region',{name:'Estantes regulables',exact:true});
const choose=(page:Page,code:string)=>page.getByRole('button',{name:`Elegir ${code}`,exact:true}).click();
const field=(page:Page,name:string)=>panel(page).getByRole('textbox',{name,exact:true});
const both=()=>{const f=bajo();return {...f,pieces:f.pieces.map(p=>p.id==='BM/e2'?{...p,name:'Estante regulable'}:p)};};

test('elegir un estante, marcarlo regulable y tener las alturas en el PDF',async({page},info)=>{
 await boot(page,info.outputDir,bajo);
 await expect(panel(page)).toContainText('Elegí un estante de la lista.');
 expect(await exported(page,info.outputDir)).not.toContain('AGUJEROS PARA ESTANTES');
 await choose(page,'P13');const fixed=panel(page).getByRole('button',{name:'Fijo',exact:true}),adjustable=panel(page).getByRole('button',{name:'Regulable',exact:true});
 await expect(panel(page)).toContainText('P13 Estante');await expect(panel(page)).toContainText('a 440 mm de la base');await expect(fixed).toHaveAttribute('aria-pressed','true');
 await adjustable.click();await expect(adjustable).toHaveAttribute('aria-pressed','true');
 for(const [name,value] of [['Agujeros hacia arriba','2'],['Agujeros hacia abajo','2'],['Distancia entre alturas en mm','32'],['Distancia al frente y al fondo del estante en mm','37'],['Diámetro del agujero en mm','5'],['Profundidad del agujero en mm','10']])await expect(field(page,name)).toHaveValue(value);
 // A mano: 440 − 100 = 340 en el lateral y 440 − 118 = 322 en el divisor.
 const heights=panel(page).getByRole('list',{name:'Alturas de los agujeros'});await expect(heights).toContainText('P05: 5 alturas, de 276 a 404 cada 32');await expect(heights).toContainText('P12: 5 alturas, de 258 a 386 cada 32');
 await shots(page,name=>info.outputPath(name),'marcado');await axe(page);
 const text=await exported(page,info.outputDir);for(const value of ['AGUJEROS PARA ESTANTES REGULABLES','P13 276 a 404','P13 258 a 386',' 57 ',' 503 ','Soporte para estante Ø5 4 u','P13: mide lo mismo que el hueco.'])expect(text).toContain(value);
 await field(page,'Agujeros hacia arriba').fill('0');await field(page,'Agujeros hacia abajo').fill('1');await field(page,'Distancia entre alturas en mm').fill('25');
 await expect(heights).toContainText('P05: 2 alturas: 315 · 340');
 // Un valor que no vale se marca, no se usa y al salir vuelve el anterior.
 await field(page,'Distancia entre alturas en mm').fill('5');await expect(field(page,'Distancia entre alturas en mm')).toHaveAttribute('aria-invalid','true');await expect(heights).toContainText('315 · 340');
 await field(page,'Distancia entre alturas en mm').blur();await expect(field(page,'Distancia entre alturas en mm')).toHaveValue('25');
 await fixed.click();await expect(heights).toHaveCount(0);expect(await exported(page,info.outputDir)).not.toContain('AGUJEROS PARA ESTANTES');
 // Lo último usado queda para el próximo.
 await adjustable.click();await expect(field(page,'Distancia entre alturas en mm')).toHaveValue('25');await expect(field(page,'Agujeros hacia abajo')).toHaveValue('1');
});
test('usar en todos los estantes, la lista de marcados y el nombre «regulable» propuesto',async({page},info)=>{
 await boot(page,info.outputDir,both);
 await expect(panel(page)).toContainText('P14 se llama regulable.');await panel(page).getByRole('button',{name:'Marcarlo',exact:true}).click();
 const list=panel(page).getByRole('list',{name:'Estantes del mueble'}),none=panel(page).getByRole('button',{name:'Dejar todos fijos',exact:true});await expect(list.getByRole('button')).toHaveText(['✓ P14 a 380 regulable','P13 a 440']);await expect(none).toHaveCount(0);
 await list.getByRole('button',{name:/P14/}).click();await field(page,'Agujeros hacia arriba').fill('3');
 await panel(page).getByRole('button',{name:'Usar en todos los estantes del mueble',exact:true}).click();
 await expect(list.locator('[data-adjustable]')).toHaveCount(2);await expect(panel(page).getByRole('button',{name:'Usar en todos los estantes del mueble',exact:true})).toHaveCount(0);
 await choose(page,'P13');await expect(field(page,'Agujeros hacia arriba')).toHaveValue('3');
 await expect(panel(page).getByRole('status')).toContainText('P12: los agujeros de las dos caras se encuentran dentro de la placa. Usá 8 mm de profundidad o menos.');
 await field(page,'Profundidad del agujero en mm').fill('8');await expect(panel(page).getByRole('status')).not.toContainText('se encuentran');
 await shots(page,name=>info.outputPath(name),'todos');
 // 0.8.58: volver atrás con un solo clic.
 await none.click();await expect(list.locator('[data-adjustable]')).toHaveCount(0);await expect(none).toHaveCount(0);await expect(field(page,'Agujeros hacia arriba')).toHaveCount(0);
});
test('placard: tocar el estante en el dibujo lo elige; piso y techo no se ofrecen',async({page},info)=>{
 await boot(page,info.outputDir,placard);await choose(page,'P03');await expect(panel(page)).toContainText('Elegí un estante');
 await planosTab(page,'Ajustar vistas');await page.locator('.assembly-drawing [data-piece="PL/maletero"]').first().click({force:true});
 await expect(panel(page)).toContainText('P13 Estante maletero');await panel(page).getByRole('button',{name:'Regulable',exact:true}).click();
 await expect(panel(page)).toContainText('P07: 5 alturas, de 1838 a 1966 cada 32');
});
