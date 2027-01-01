import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {listLeftOpen} from './fixtures/modules';

// 0.8.58 · Dos muebles con el mismo módulo: Maderera lo dice antes de exportar y lleva a Muebles. Controlador Ruby real con dobles
// sintéticos de la API (names_bridge_driver.rb): no es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};type Item=Record<string,unknown>&{id:string};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(r:Reply)=>void>,errors:string[];
function native(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);
 pending.set(msg.id,done);child.stdin.write(message+'\n');});}
async function send(action:string,data:unknown={}){const reply=await native(JSON.stringify({version:1,id:randomUUID(),action,data}));expect(reply.error).toBeNull();return reply.result;}
function start(folder:string,mode:string){
 pending=new Map();
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,mode],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply,done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
}
async function boot(page:Page,folder:string,mode:string){
 await mkdir(folder,{recursive:true});errors=[];start(folder,mode);
 await page.exposeFunction('piezasRequest',(raw:string)=>native(raw));
 await page.addInitScript({content:'window.sketchup={request:function(raw){window.piezasRequest(raw).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Recurso inesperado.');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
/** Placa y cantos de prueba vinculados a los materiales pintados del doble. */
async function library(sheet:Record<string,unknown>){
 let revision=0,items:Item[]=[];
 for(const item of [{name:'Roble Jade',kind:'sheet'},{name:'Canto Jade',kind:'edge'},{name:'Canto Dos',kind:'edge'},{name:'Placa gris',kind:'sheet'}]){const lib=await send('catalog_add',{revision,item}) as {catalog:{revision:number;items:Item[]}};revision=lib.catalog.revision;items=lib.catalog.items;}
 const [board,edge,second,gray]=items;
 Object.assign(board,{sku:'JADE-SINT',supplier:'Prueba',thicknessMm:19.05,widthMm:1830,lengthMm:2750,grain:true,...sheet});
 for(const [item,sku] of [[edge,'CJ-SINT'],[second,'CD-SINT']] as const)Object.assign(item,{sku,supplier:'Prueba',thicknessMm:.8,widthMm:22});
 Object.assign(gray,{sku:'GRIS-SINT',supplier:'Prueba',thicknessMm:19.05,widthMm:1830,lengthMm:2750,grain:false});
 await send('catalog_save',{revision,items});
 for(const [materialName,item] of [['Jade synthetic',board],['Canto de prueba',edge],['Canto secundario de prueba',second]] as const)await send('__bind_material',{materialName,catalogId:item.id});
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});

test('módulo repetido: el aviso nombra los muebles, lleva a Muebles y se va al cambiar uno',async({page},info)=>{
 await boot(page,info.outputDir,'materials-cutlist');await library({});
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await expect(page.locator('.ux-busy')).toHaveCount(0);
 const code=page.getByLabel('Módulo de este mueble');
 await rail(page,'Muebles').click();await code.fill('M03');await page.getByRole('button',{name:'Otro mueble 1 pieza',exact:true}).click();await code.fill('M03');
 await rail(page,'Maderera').click();const notice=page.getByRole('note').filter({hasText:'M03 está en 2 muebles'});
 await expect(notice).toContainText('sus piezas salen en el TXT sin código. Cambiale el módulo a uno en Muebles.');await expect(notice).toContainText('Otro mueble');
 await expect(page.getByRole('button',{name:/^Exportar todos los TXT/})).toBeEnabled();
 for(const [width,height] of [[1536,864],[440,800]]){await page.setViewportSize({width,height});await notice.scrollIntoViewIfNeeded();await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);await page.screenshot({path:info.outputPath(`modulo-${width}.png`)});}
 await page.setViewportSize({width:1536,height:864});
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>v.id)).toEqual([]);
 await notice.getByRole('button',{name:'Ir a Muebles',exact:true}).click();await expect(rail(page,'Muebles')).toHaveAttribute('aria-current','page');
 await code.fill('M04');await rail(page,'Maderera').click();await expect(page.getByRole('button',{name:/^Exportar todos los TXT/})).toBeEnabled();await expect(notice).toHaveCount(0);
});
