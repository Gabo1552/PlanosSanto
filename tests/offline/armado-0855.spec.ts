import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,execFileSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {existsSync} from 'node:fs';
import {identity,type Furniture} from '../../lib/model';
import {idsBox} from './ids';
import {toPlanos,planosTab} from './fixtures/modules';
import {bajo,placard,place,vestidor} from '../fixtures/armadoFixture';

// 0.8.55 · Alturas, posiciones y códigos en la hoja A4: la pantalla y el PDF dicen lo mismo. UI empaquetada + controlador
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
const codes=(page:Page)=>page.locator('[data-label]');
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

test('placard: los códigos del Interior salen solos, la casilla lo dice y el PDF trae los mismos con alturas y posiciones',async({page},info)=>{
 await boot(page,info.outputDir,placard);
 await expect(page.locator('.a4-sheet-preview img, .a4-sheet-preview canvas, .a4-sheet-preview embed, .a4-sheet-preview iframe').first()).toBeVisible();
 await shots(page,name=>info.outputPath(name),'placard-hoja');
 await planosTab(page,'Ajustar vistas');await expect(codes(page)).toHaveCount(10);
 const ids=await idsBox(page);await expect(ids).toBeChecked();
 const shown=await codes(page).allTextContents();await shots(page,name=>info.outputPath(name),'placard-ajustar');await axe(page);
 const text=await exported(page,info.outputDir);
 for(const code of shown)expect(text).toContain(code.replace(/\s+/g,' ').trim());
 for(const value of ['Altura 450, 850, 1250 y 1650','Altura 450 y 1200','Altura 2000','Desde la izquierda 600 y 1300','TRAZOS: PIEZA TAPADA'])expect(text).toContain(value);
 await ids.uncheck();await expect(codes(page)).toHaveCount(0);
 expect(await exported(page,info.outputDir)).not.toContain('P09 ×4');
});
test('bajo mesada con patas girado 37°: mismas medidas que derecho',async({page},info)=>{
 await boot(page,info.outputDir,()=>bajo(place.girado));await planosTab(page,'Ajustar vistas');await expect(codes(page)).toHaveCount(9);
 await shots(page,name=>info.outputPath(name),'girado-ajustar');
 const text=await exported(page,info.outputDir);for(const value of ['Altura 100','Altura 802','Altura 440','Altura 380','Desde la izquierda 580'])expect(text).toContain(value);
});
test('vestidor de 53 piezas: códigos apagados y la casilla sin tildar; se pueden prender',async({page},info)=>{
 await boot(page,info.outputDir,vestidor);await planosTab(page,'Ajustar vistas');
 const ids=await idsBox(page);await expect(ids).not.toBeChecked();await expect(codes(page)).toHaveCount(0);
 const text=await exported(page,info.outputDir);expect(text).toContain('Cant. Altura Desde la izq.');expect(text).not.toContain('Corte');expect(text).toContain('P12 Estante 2 501 432 18 1 260 468');
});
