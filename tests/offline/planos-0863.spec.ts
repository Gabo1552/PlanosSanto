import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {toPlanos,planosTab} from './fixtures/modules';

// 0.8.63 · Planos A4: modo de ocultar piezas, contadores y desplegables. UI empaquetada +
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

test('ocultar piezas: la ayuda dice qué hace el toque, «Aplicar» va antes de la lista y las filas no muestran rutas',async({page},info)=>{
 await boot(page,info.outputDir);await planosTab(page,'Ajustar vistas');const hint=page.locator('.viewer-hint');
 await page.getByRole('radio',{name:'Interior',exact:true}).click();await expect(hint).toHaveText('Tocá una pieza o su código para encontrar su nombre en el listado.');
 await page.getByRole('button',{name:'Ocultar pieza en el dibujo',exact:true}).click();await expect(hint).toHaveText('Tocá una pieza para ocultarla. Al terminar, aplicá los cambios abajo.');
 const rows=page.locator('.guide-physical-pieces [data-piece-path]'),apply=page.getByRole('button',{name:'Aplicar visibilidad interior',exact:true});
 await expect(rows.first()).toBeVisible();await expect(rows.locator('small')).toHaveCount(0);
 expect((await apply.boundingBox())!.y).toBeLessThan((await rows.first().boundingBox())!.y);
 await page.locator('.guide-physical-pieces input').first().click();await apply.click();await expect(hint).toHaveText('Tocá una pieza o su código para encontrar su nombre en el listado.');
});
test('el contador de caracteres sale solo cerca del límite y los dos desplegables se ven iguales',async({page},info)=>{
 await boot(page,info.outputDir);await planosTab(page,'Ajustar vistas');const field=page.getByLabel('Observaciones de armado',{exact:true}),panel=page.locator('.guide-observations');
 await field.fill('Pegar con cola.');await expect(panel).not.toContainText('/2000');await field.fill('a'.repeat(1850));await expect(panel).toContainText('1850/2000');
 const look=(css:string)=>page.locator(css).evaluate(node=>{const s=getComputedStyle(node),t=getComputedStyle(node.querySelector('summary')!);return [s.borderColor,s.borderRadius,s.padding,t.fontSize,t.fontWeight,t.color];});
 expect(await look('details.dimension-controls')).toEqual(await look('details.view-adjustments'));
});
