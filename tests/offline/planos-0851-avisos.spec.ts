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

test('un solo aviso: en «Ajustar vistas» arriba del dibujo, y al exportar no se repite el motivo',async({page},info)=>{
 await boot(page,info.outputDir);await planosTab(page,'Ajustar vistas');await zoom(page).fill('1.4');
 const adjust=page.getByRole('tabpanel',{name:'Ajustar vistas'}),reason='La vista queda fuera de la hoja. Reducí el zoom.';
 await expect(adjust.locator('.planos-sheet-alert')).toContainText(reason);await expect.poll(async()=>(await page.locator('main').innerText()).split(reason).length).toBe(2);
 await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();
 await expect(page.locator('.ux-notices').getByRole('alert')).toContainText('El PDF no se exportó: revisá el aviso de la hoja.');
 await expect(sheet(page).getByRole('alert')).toContainText(reason);await expect(sheet(page).getByRole('button',{name:'Ir a corregir',exact:true})).toBeVisible();
 expect((await page.locator('body').innerText()).split(reason)).toHaveLength(2);
});
