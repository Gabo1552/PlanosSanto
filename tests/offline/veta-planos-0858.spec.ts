import {test,expect,type Page} from '@playwright/test';
import {spawn,execFileSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Matrix4} from 'three';
import {existsSync} from 'node:fs';
import {identity,type Furniture} from '../../lib/model';
import {toPlanos} from './fixtures/modules';
import {board,furnitureOf} from '../fixtures/armadoFixture';

// 0.8.58 · Largo y Ancho en el orden del corte en Muebles, Planos A4 y el PDF. UI empaquetada + controlador Ruby real con dobles;
// la lectura de Piezas de este mueble SINTÉTICO se responde acá (el cálculo en Ruby lo prueba piezas-veta). No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:{document?:{furniture:{id:string}[]}}|null;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[];
async function boot(page:Page,folder:string,make:()=>Furniture,cuts:()=>unknown){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{
  const {id,action,data}=JSON.parse(raw);
  if(action==='cutlist'){const pieces=cuts();return pieces?{version:1,id,error:null,result:{pieces}}:{version:1,id,result:null,error:'No se pudo leer el modelo.'};}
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
 await page.getByRole('button',{name:'Generar guías (1)',exact:true}).click();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
async function exported(page:Page,folder:string){
 await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();await expect(page.getByText('PDF guardado:',{exact:false})).toBeVisible();
 return execFileSync('pdftotext',['-raw',resolve(folder,'PlanosSanto-A4.pdf'),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
}
const cajonera=()=>furnitureOf('CJ','Cajonera M5',[
 board('CJ/li','Lateral',[18,500,700],[0,0,0]),board('CJ/ld','Lateral',[18,500,700],[582,0,0]),board('CJ/piso','Piso',[564,500,18],[18,0,0]),board('CJ/techo','Techo',[564,500,18],[18,0,682]),
 board('CJ/f1','Frente cajón',[596,18,200],[2,-18,20])]);
const read=()=>cajonera().pieces.map(p=>({id:p.id,ids:[p.id],code:p.code,name:p.name,lengthMm:p.id==='CJ/f1'?200:p.dimensions[0],widthMm:p.id==='CJ/f1'?596:p.dimensions[1],thicknessMm:18,rectangular:true,quantity:1,edges:[],strips:[],grain:'length',notes:[]}));
const measures=(page:Page)=>page.getByRole('row').filter({has:page.locator('[data-piece-name="CJ/f1"]')}).locator('.piece-measures dd');

test('un frente con la veta a lo alto se lee 200 × 596 en Muebles, en Planos A4 y en el PDF',async({page},info)=>{
 await boot(page,info.outputDir,cajonera,read);
 await expect(measures(page)).toHaveText(['200','596','18']);
 await toPlanos(page);await expect(measures(page)).toHaveText(['200','596','18']);
 await expect(page.getByRole('link',{name:'Descargar vista previa',exact:true})).toHaveAttribute('href',/^blob:/);
 const text=await exported(page,info.outputDir);expect(text).toContain('Frente cajón 200 596 18 1');expect(text).toContain('564 500 18');
 await expect(page.getByText('No se pudo leer la veta',{exact:false})).toHaveCount(0);
});
test('si la lectura falla, la hoja y el aviso del PDF lo dicen y se puede reintentar',async({page},info)=>{
 let fail=true;await boot(page,info.outputDir,cajonera,()=>fail?undefined:read());await toPlanos(page);
 const notice=page.locator('.ux-sheet-notice').filter({hasText:'No se pudo leer la veta de las piezas'});await expect(notice).toBeVisible();
 expect(await exported(page,info.outputDir)).toContain('Frente cajón 596 200 18 1');
 await expect(page.getByText('PDF guardado:',{exact:false})).toContainText('Para cortar, usá Piezas o el TXT.');
 fail=false;await notice.getByRole('button',{name:'Reintentar',exact:true}).click();await expect(notice).toHaveCount(0);await expect(measures(page)).toHaveText(['200','596','18']);
});
