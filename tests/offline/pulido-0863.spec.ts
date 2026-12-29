import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';

// 0.8.63 · Pulido de Inicio, Muebles y Piezas: menos renglones, sin datos repetidos y nada cortado en la ventana angosta.
// UI empaquetada + controlador Ruby real con dobles de la API: NO es SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[];
function send(message:string):Promise<Reply>{return new Promise(done=>{const msg=JSON.parse(message);pending.set(msg.id,done);child.stdin.write(message+'\n');});}
async function boot(page:Page,folder:string){
 pending=new Map();errors=[];await mkdir(folder,{recursive:true});
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply,done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
 await page.exposeFunction('polishRequest',(raw:string)=>send(raw));
 await page.addInitScript({content:'window.sketchup={request:function(raw){window.polishRequest(raw).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Recurso inesperado.');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
const idle=(page:Page)=>expect(page.locator('.ux-busy')).toHaveCount(0);
const widths=[[1536,864],[1100,700],[440,760]] as const;
const axe=async(page:Page,area:string)=>expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include(area).analyze()).violations.map(v=>v.id)).toEqual([]);
const generate=async(page:Page)=>{await rail(page,'Muebles').click();await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await expect(page.getByLabel('Nombre P01',{exact:true})).toBeVisible();await idle(page);};

test('Inicio nombra la obra, no el mueble abierto',async({page},info)=>{
 await boot(page,info.outputDir);await rail(page,'Inicio').click();const title=page.locator('.ux-current-job strong'),before=await title.textContent();
 await generate(page);await rail(page,'Inicio').click();await expect(title).toHaveText(before!);await expect(title).toHaveText((await page.locator('.ux-project-name>span').textContent())!);
 for(const [width,height] of widths){await page.setViewportSize({width,height});await page.screenshot({path:resolve(info.outputDir,`inicio-${width}.png`)});}
 await axe(page,'#module-content');
});

test('Muebles: medidas en un renglón, sin «×1», y las barras del visor alineadas',async({page},info)=>{
 await boot(page,info.outputDir);await generate(page);const row=page.locator('tr[data-piece-row]').first(),edges=row.locator('button.piece-edges');
 await expect(row.locator('td').first()).not.toContainText('×1');await expect(edges).toBeVisible();
 for(const [width,height] of widths){
  await page.setViewportSize({width,height});await row.scrollIntoViewIfNeeded();
  const tops=await row.locator('.piece-measures dt,.piece-measures dd').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return Math.round(box.top+box.height/2);}));
  expect(tops).toHaveLength(6);expect(Math.max(...tops)-Math.min(...tops)).toBeLessThanOrEqual(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  // «Cambiar» queda entero dentro de la fila.
  expect(await row.evaluate(node=>node.querySelector('.piece-edges-change')!.getBoundingClientRect().right<=node.getBoundingClientRect().right)).toBe(true);
  await page.screenshot({path:resolve(info.outputDir,`muebles-${width}.png`)});
 }
 // Las dos barras del visor arrancan en la misma línea y no se tocan.
 await page.setViewportSize({width:1536,height:864});
 const bars=await page.evaluate(()=>{const box=(q:string)=>document.querySelector(q)!.getBoundingClientRect(),a=box('.view-toolbar .highlight-toggle'),b=box('.piece-viewer-mode');return {left:Math.abs(a.left-b.left),gap:b.top-a.bottom};});
 expect(bars.left).toBeLessThanOrEqual(1);expect(bars.gap).toBeGreaterThanOrEqual(6);
 await axe(page,'.parts-config');
});

test('Muebles: sin nada para proponer no ofrece «Aplicar todas»',async({page},info)=>{
 await boot(page,info.outputDir);await generate(page);const panel=page.getByRole('region',{name:'Propuestas de nombres'}),all=panel.getByRole('button',{name:/^Aplicar todas/});
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();await expect(panel).toBeVisible();
 const include=panel.getByRole('checkbox',{name:/Incluir piezas/});await include.check();await expect(all).toHaveCount(1);await include.uncheck();
 const empty=await panel.getByText('No hay piezas sin nombre para proponer.').count();await expect(all).toHaveCount(empty?0:1);
 await panel.getByRole('button',{name:'Descartar',exact:true}).click();await expect(panel).toHaveCount(0);
});

test('Piezas: un renglón de encabezado, la unidad una vez y salida cuando el filtro no encuentra nada',async({page},info)=>{
 await boot(page,info.outputDir);await generate(page);await rail(page,'Piezas').click();const view=page.locator('section.cutlist');
 await expect(view.getByRole('button',{name:'Exportar CSV',exact:true})).toBeEnabled();
 const table=view.locator('.cutlist-table').first();await expect(table.locator('thead tr')).toHaveCount(1);await expect(view.locator('.cutlist-summary thead tr')).toHaveCount(1);
 await expect(table.locator('thead th').filter({hasText:'Largo · mm'})).toHaveCount(1);
 for(const text of await table.locator('tbody td.num:not(.qty)').allTextContents())expect(text).toMatch(/^(~ )?[\d.,]+$/);
 for(const [width,height] of widths){
  await page.setViewportSize({width,height});
  expect(await view.locator('.cutlist-table-wrap').evaluateAll(nodes=>nodes.filter(node=>node.scrollWidth>node.clientWidth+1).length)).toBe(0);
  await page.screenshot({path:resolve(info.outputDir,`piezas-${width}.png`),fullPage:true});
 }
 await axe(page,'section.cutlist');
 await view.getByRole('searchbox',{name:'Buscar',exact:true}).fill('zzz');await expect(view.locator('.cutlist-table')).toHaveCount(0);
 await view.getByRole('button',{name:'Mostrar todas las piezas',exact:true}).click();await expect(view.locator('.cutlist-table')).not.toHaveCount(0);await expect(view.getByRole('searchbox',{name:'Buscar',exact:true})).toHaveValue('');
});
