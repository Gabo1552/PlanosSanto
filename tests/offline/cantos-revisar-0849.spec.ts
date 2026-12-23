import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';

// 0.8.49 · Cantos que no se saben: «Revisar» en Piezas (y al imprimir) y «?» contado en Planos A4. UI empaquetada +
// controlador Ruby real con dobles de la API; las respuestas de lectura se cambian acá. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:{action:string;data:Record<string,unknown>}[],errors:string[];
// The test can also change a reply (a failed reading, other paint).
let respond:((action:string,reply:Reply)=>Reply)|undefined;
function native(message:string):Promise<Reply>{return new Promise(resolve=>{const msg=JSON.parse(message);pending.set(msg.id,resolve);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];respond=undefined;
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('revisarRequest',async(raw:string)=>{const msg=JSON.parse(raw);calls.push({action:msg.action,data:msg.data});
  const reply=await native(raw);
  return respond?respond(msg.action,reply):reply;});
 await page.addInitScript({content:'window.sketchup={request(raw){window.revisarRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

type Piece={id:string;ids:string[];strips:unknown[];edges:Record<string,unknown>[]};
/** Pieza 1: un lado con material genérico y otro con canto en una parte. Las demás, sin pintar. */
const paint=(action:string,reply:Reply)=>{
 if(action==='cutlist'&&reply.result){const result=reply.result as {pieces:Piece[];edgeSections:unknown[]};result.edgeSections=[];
  result.pieces.forEach((piece,index)=>{piece.strips=[];piece.edges=(['arr','aba','izq','der'] as const).map(side=>({side,status:'unknown',lengthMm:500,
   ...(index===0&&side==='arr'?{reason:'untyped',paintedNames:['Blanco Nature']}:index===0&&side==='izq'?{reason:'partial',paintedNames:['Canto A']}:{reason:'unpainted'})}));});}
 return reply;
};

test('Piezas: avisa el material que no es de tipo canto, marca la fila, no suma metros y lo imprime',async({page},info)=>{
 await boot(page,info.outputDir);respond=paint;
 await rail(page,'Piezas').click();const view=page.locator('section.cutlist'),notice=view.locator('.cutlist-untyped'),marks=view.locator('.cutlist-edge-review');
 await expect(notice).toContainText('«Blanco Nature» está pintado en cantos, pero no es un material de tipo canto.');
 await expect(marks).toHaveText(['Revisar largo superior: Blanco Nature (no es de tipo canto)','Revisar ancho izquierdo: Canto A (canto en una parte del lado, o más de uno)']);
 await expect(view.locator('.cutlist-totals')).toContainText('0,00 m de canto');
 for(const width of [1536,1100]){
  await page.setViewportSize({width,height:width===1536?864:700});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);
  await page.screenshot({path:info.outputPath(`piezas-revisar-${width}.png`),fullPage:true});
 }
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include('section.cutlist').analyze();
 expect(violations.map(v=>`${v.impact} ${v.id}`)).toEqual([]);
 // Al imprimir quedan el aviso y las marcas, sin el botón.
 await page.evaluate(()=>document.body.classList.add('cutlist-printing'));await page.emulateMedia({media:'print'});
 await expect(notice.locator('span')).toBeVisible();await expect(marks.first()).toBeVisible();await expect(notice.locator('button')).toBeHidden();
 await page.emulateMedia({media:'screen'});await page.evaluate(()=>document.body.classList.remove('cutlist-printing'));
 await notice.getByRole('button',{name:'Abrir Materiales',exact:true}).click();await expect(rail(page,'Materiales')).toHaveAttribute('aria-current','page');
});

test('Planos A4: los lados con «?» se cuentan en el cartel, que deja de estar en verde',async({page},info)=>{
 await boot(page,info.outputDir);let review=true,ids:string[]=[];
 respond=(action,reply)=>{
  if(action==='cutlist'&&reply.result)ids=(reply.result as {pieces:Piece[]}).pieces.flatMap(piece=>piece.ids);
  if(action!=='order_references_partial')return reply;
  return {...reply,error:null,result:{pending:[],excluded:[],references:Object.fromEntries(ids.map(id=>[id,{text:'',board:'MEL-18 / 18 mm',edgeMap:[0,0,0,0],principal:null,secondary:null,base:700,height:450,...(review?{reviewSides:[1]}:{})}]))}};
 };
 await rail(page,'Piezas').click();await expect.poll(()=>ids.length).toBeGreaterThan(0);
 await rail(page,'Planos A4').click();
 const options=page.getByRole('button',{name:/^Opciones/});await options.click();const box=page.getByLabel(/Imprimir placa y cantos/);await box.check();
 const state=page.locator('.a4-order-state'),pill=state.locator('.a4-order-pill');
 await expect(state).toHaveAttribute('data-order','partial');await expect(pill).toHaveText(/^! Con placa y cantos de Maderera · \d+ de \d+ piezas · \d+ cantos? para revisar$/);
 await expect(state).toContainText('Salen con «?»: sin vincular o sin leer. Miralos en Piezas.');
 review=false;await box.uncheck();await box.check();
 await expect(state).toHaveAttribute('data-order','complete');await expect(pill).toHaveText(/^✓ Con placa y cantos de Maderera · \d+ de \d+ piezas$/);
});
