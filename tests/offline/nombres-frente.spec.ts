import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {planosTab,listLeftOpen} from './fixtures/modules';
// 0.8.43 · Frente y propuestas de nombres en la tabla de Muebles (antes, diálogo «Sugerencias de nombres» con
// «Ocultar frente» y «Girar 90°»). Placard SINTÉTICO con dos puertas al frente (frente_bridge_driver.rb): laterales,
// piso, tapa y dos estantes detrás de las puertas. Dobles Ruby, no SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[];
function raw(message:string):Promise<Reply>{return new Promise(resolve=>{const msg=JSON.parse(message);pending.set(msg.id,resolve);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function names(){const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action:'__names_inspect',data:{}}));expect(reply.error).toBeNull();return (reply.result as {names:Record<string,string>}).names;}
async function boot(page:Page,folder:string,open=false){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];
 child=spawn(ruby,['sketchup_offline/test/frente_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,...(open?{PLANOS_FRENTE_ABIERTO:'1'}:{}),PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('frenteRequest',async(message:string)=>raw(message));
 await page.addInitScript({content:'window.sketchup={request(raw){window.frenteRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
 const generate=page.getByRole('button',{name:'Generar guías (2)',exact:true});await expect(generate).toBeEnabled();await generate.click();
 await page.getByRole('button',{name:`M01 Placard ${open?7:8} piezas`,exact:true}).click();
 return page.locator('.piece-viewer-stage');
}
/** Clicks the biggest face drawn for a piece (the exterior face of a door in the initial view). */
async function piecePoint(page:Page,id:string){
 return page.locator(`.piece-viewer-stage svg.diagram polygon[data-piece="${id}"]`).evaluateAll(nodes=>{
  const faces=nodes.map(node=>{const box=(node as SVGPolygonElement).getBoundingClientRect();return {x:box.x+box.width/2,y:box.y+box.height/2,area:box.width*box.height};});
  return faces.sort((a,b)=>b.area-a.area)[0];
 });
}
async function clickPiece(page:Page,id:string){
 const point=await piecePoint(page,id);
 await page.mouse.click(point.x,point.y);
}
const doorIds=async(page:Page)=>page.locator('tr[data-piece-row]').filter({has:page.locator('.name-proposal',{hasText:'Sugerido: Puerta'})}).evaluateAll(rows=>rows.map(row=>row.getAttribute('data-piece-row')!));
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('marcar el frente en el visor de Muebles recalcula las propuestas; las puertas se aplican desde su fila',async({page},info)=>{
 const stage=await boot(page,info.outputDir);
 const propose=page.getByRole('button',{name:'Proponer nombres por geometría',exact:true});await propose.click();await expect(page.getByRole('dialog')).toHaveCount(0);
 const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true}),front=bar.locator('.name-proposals-front');
 await expect(front).not.toHaveAttribute('data-front-source','marcado');
 const doors=await doorIds(page);expect(doors).toHaveLength(2);
 // «Marcar frente» queda en el visor, sin abrir otra ventana; Escape lo cancela.
 const toggle=page.getByRole('button',{name:'Marcar frente',exact:true});await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','true');
 await expect(stage).toHaveClass(/is-picking-front/);await expect(page.locator('.mark-front-hint')).toBeVisible();
 await page.keyboard.press('Escape');await expect(toggle).toHaveAttribute('aria-pressed','false');
 await bar.getByRole('button',{name:'Marcar frente en el visor',exact:true}).click();await expect(toggle).toHaveAttribute('aria-pressed','true');
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include('.name-proposals').include('.parts-config table').analyze();
 expect(violations.map(v=>`${v.impact} ${v.id}`)).toEqual([]);
 // Revisión del PR 42: arrastrar desde una cara (girar para ver el frente) no la marca como frente.
 const yaw=await stage.getAttribute('data-yaw');
 const from=await piecePoint(page,doors[0]);
 await page.mouse.move(from.x,from.y);await page.mouse.down();
 await page.mouse.move(from.x+60,from.y,{steps:6});await page.mouse.up();
 await expect(stage).not.toHaveAttribute('data-yaw',yaw!);
 await expect(toggle).toHaveAttribute('aria-pressed','true');await expect(front).not.toHaveAttribute('data-front-source','marcado');
 await clickPiece(page,doors[0]);
 await expect(toggle).toHaveAttribute('aria-pressed','false');
 await expect(front).toHaveAttribute('data-front-source','marcado');await expect(front).toContainText('marcado en el visor. Las propuestas se recalcularon con este frente.');
 await expect(page.locator('.front-status')).not.toContainText('Frente sin marcar');
 await page.screenshot({path:info.outputPath('frente-marcado-0843.png'),fullPage:true});
 // Las puertas son propuestas «a revisar»: no vienen completadas. «Usar» las completa y «Aplicar todas» guarda y renombra.
 for(const id of doors){const row=page.locator(`tr[data-piece-row="${id}"]`);await row.getByRole('button',{name:/^Usar propuesta P\d+$/}).click();await expect(row.locator('input[data-piece-name]')).toHaveValue('Puerta');}
 await bar.getByRole('button',{name:/^Aplicar todas \(\d+\)$/}).click();await expect(bar).toHaveCount(0);await expect(propose).toBeFocused();
 await expect.poll(async()=>{const n=await names();return [n['17'],n['18']].every(name=>/Puerta/.test(name||''));}).toBe(true);
});

// «Marcar el frente en Muebles» desde Planos A4 y «Proponer nombres en Muebles» llevan al mismo lugar, sin diálogo.
test('desde Planos A4: «Marcar el frente en Muebles» abre el visor listo para marcar; la fila aplica solo en la guía',async({page},info)=>{
 const stage=await boot(page,info.outputDir);
 await page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name:'Planos A4',exact:true}).click();
 await planosTab(page,'Ajustar vistas');await page.getByRole('button',{name:'Marcar el frente en Muebles',exact:true}).click();
 await expect(page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name:'Muebles',exact:true})).toHaveAttribute('aria-current','page');
 await expect(page.getByRole('button',{name:'Marcar frente',exact:true})).toHaveAttribute('aria-pressed','true');await expect(stage).toHaveClass(/is-picking-front/);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(stage).not.toHaveClass(/is-picking-front/);
 // «Proponer nombres en Muebles» abre las propuestas en la tabla. Aplicar una fila cambia la guía; SketchUp, al guardar.
 await page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name:'Planos A4',exact:true}).click();
 await page.getByRole('button',{name:'Proponer nombres en Muebles',exact:true}).click();
 const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});await expect(bar).toBeVisible();
 const before=await names(),id=await page.locator('tr[data-piece-row]').filter({has:page.locator('input[data-proposal=chosen]')}).first().getAttribute('data-piece-row');
 const row=page.locator(`tr[data-piece-row="${id}"]`);
 const value=await row.locator('input[data-piece-name]').inputValue();
 await row.getByRole('button',{name:/^Aplicar nombre P\d+$/}).click();
 await expect(row.locator('input[data-piece-name]')).toHaveValue(value);await expect(row.locator('input[data-proposal]')).toHaveCount(0);
 await expect(bar.locator('.name-proposals-notice')).toHaveText(/^P\d+ aplicada en la guía\. Guardá la guía para renombrarla en SketchUp\.$/);
 expect(await names()).toEqual(before);
 // «Descartar» cierra sin tocar la guía ni SketchUp.
 await bar.getByRole('button',{name:'Descartar',exact:true}).click();await expect(bar).toHaveCount(0);expect(await names()).toEqual(before);
});

// 0.8.61 · Pedido del taller: un mueble abierto no tiene una pieza al frente para tocar. Se toca el fondo.
test('mueble abierto: «Marcar fondo» deja el frente del lado opuesto, tocando el panel por atrás o por adentro',async({page},info)=>{
 const stage=await boot(page,info.outputDir,true),status=page.locator('.front-status'),hint=page.locator('.mark-front-hint');
 await expect(status).toHaveText('Frente sin marcar');const before=Number(await stage.getAttribute('data-yaw'));
 // Los ejes proponen como frente el lado del fondo: el mueble se ve de atrás.
 const front=page.getByRole('button',{name:'Marcar frente',exact:true}),back=page.getByRole('button',{name:'Marcar fondo',exact:true});
 await front.click();await expect(hint).toContainText('un frente de cajón');
 await hint.getByRole('button',{name:'Es abierto: marcar el fondo',exact:true}).click();
 await expect(front).toHaveAttribute('aria-pressed','false');await expect(back).toHaveAttribute('aria-pressed','true');await expect(hint).toContainText('Tocá el panel del fondo');
 await page.screenshot({path:info.outputPath('marcar-fondo-0861.png'),fullPage:true});
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include('.assembly-drawing').analyze();
 expect(violations.map(v=>`${v.impact} ${v.id}`)).toEqual([]);
 await clickPiece(page,'1/19');
 await expect(status).toHaveText('Frente marcado');await expect(back).toHaveAttribute('aria-pressed','false');
 await expect(page.getByText('Fondo marcado: el frente es el lado opuesto. Guardá la guía para conservarlo.')).toBeVisible();
 const after=Number(await stage.getAttribute('data-yaw'));expect(Math.abs(Math.abs(after-before)-180)).toBeLessThan(2);
 await page.screenshot({path:info.outputPath('fondo-marcado-0861.png'),fullPage:true});
 // Ahora se ve de frente y los estantes tapan el fondo: tocar el canto de uno no da vuelta el frente, lo explica.
 await back.click();
 const edge=await page.locator('.piece-viewer-stage svg.diagram polygon[data-piece="1/14"]').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {x:box.x+box.width/2,y:box.y+box.height/2};}).find(point=>document.elementFromPoint(point.x,point.y)?.getAttribute('data-piece')==='1/14')!);
 await page.mouse.click(edge.x,edge.y);await expect(page.locator('.mark-front-error')).toBeVisible();await expect(back).toHaveAttribute('aria-pressed','true');expect(Number(await stage.getAttribute('data-yaw'))).toBe(after);
 // Con «Atrás» se ve el panel: tocarlo deja el mismo frente.
 await page.getByRole('button',{name:'Atrás',exact:true}).click();await clickPiece(page,'1/19');
 await expect(back).toHaveAttribute('aria-pressed','false');await expect(page.locator('.mark-front-error')).toHaveCount(0);
 await page.getByRole('button',{name:'Frente',exact:true}).click();expect(Number(await stage.getAttribute('data-yaw'))).toBe(after);
 // Escape cancela sin tocar el frente marcado.
 await back.click();await expect(back).toHaveAttribute('aria-pressed','true');await page.keyboard.press('Escape');await expect(back).toHaveAttribute('aria-pressed','false');
});
