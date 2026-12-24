import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {toPlanos,planosTab} from './fixtures/modules';

// 0.8.51 · Planos A4: una franja baja (cada dato una vez, sin botón oscuro) y un solo aviso con «Ir a corregir». UI empaquetada +
// controlador Ruby real con dobles de la API. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[];
function native(message:string):Promise<Reply>{return new Promise(done=>{pending.set(JSON.parse(message).id,done);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];
 child=spawn(ruby,['sketchup_offline/test/a4_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('planosRequest',async(raw:string)=>{return native(raw);});
 await page.addInitScript({content:'window.sketchup={request(raw){window.planosRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await toPlanos(page);
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const sheet=(page:Page)=>page.getByRole('region',{name:'Vista previa del PDF A4',exact:true});
const zoom=(page:Page)=>page.getByRole('slider',{name:'Zoom',exact:true});

test('la franja de la hoja es baja, dice cada cosa una vez y no tiene botón oscuro',async({page},info)=>{
 await boot(page,info.outputDir);const preview=sheet(page),header=preview.locator('header');
 await expect(preview.getByRole('status')).toHaveText('Hoja lista');
 for(const once of ['ueble. «Exportar PDF A4» junta los 2 muebles.','Placa y cantos','Hoja lista'])expect((await header.innerText()).split(once)).toHaveLength(2);
 expect(await header.innerText()).not.toMatch(/297 × 210|\d (KB|MB)/);
 // Los textos cortos conservan el nombre completo para el lector de pantalla.
 await expect(preview.getByRole('link',{name:'Abrir solo este mueble',exact:true})).toHaveText('Abrir');await expect(preview.getByRole('link',{name:'Descargar solo este mueble',exact:true})).toHaveText('Descargar');
 const dark=await header.locator('a,button').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).backgroundColor));expect(new Set(dark)).toEqual(new Set(['rgb(255, 255, 255)']));
 for(const [width,height,limit] of [[1536,864,70],[1100,700,90],[440,760,190]]){
  await page.setViewportSize({width,height});
  const box=await preview.evaluate(node=>{const right=node.getBoundingClientRect().right,header=node.querySelector('header')!,frame=node.querySelector('iframe')!.getBoundingClientRect();
   return {header:header.getBoundingClientRect().height,ratio:frame.width/frame.height,page:document.documentElement.scrollWidth-document.documentElement.clientWidth,over:[...node.querySelectorAll('header *:not(.sr-only)')].filter(e=>e.getBoundingClientRect().right>right).length,small:[...header.querySelectorAll('a,button')].filter(e=>e.getBoundingClientRect().height<24).length};});
  expect(box.header).toBeLessThanOrEqual(limit);expect(box).toMatchObject({page:0,over:0,small:0});
  // La hoja se ve entera: el recuadro no es más chato que la A4 salvo que no entre en la ventana.
  if(width<1536)expect(box.ratio).toBeLessThan(1.42);
  await page.screenshot({path:info.outputPath(`franja-${width}.png`)});
 }
});

test('el problema del dibujo sale una vez en la hoja, con «Ir a corregir»',async({page},info)=>{
 await boot(page,info.outputDir);await planosTab(page,'Ajustar vistas');await zoom(page).fill('1.4');await planosTab(page,'Hoja A4');
 const alert=sheet(page).getByRole('alert');await expect(alert).toContainText('La vista queda fuera de la hoja. Reducí el zoom.');await expect(alert).not.toContainText('Corregí lo indicado');
 await expect(sheet(page).getByRole('status')).toHaveText('La hoja no se actualizó');expect((await page.locator('main').innerText()).split('Reducí el zoom')).toHaveLength(2);
 await alert.getByRole('button',{name:'Ir a corregir',exact:true}).click();await expect(zoom(page)).toBeFocused();await zoom(page).fill('1');await planosTab(page,'Hoja A4');await expect(alert).toHaveCount(0);
});
