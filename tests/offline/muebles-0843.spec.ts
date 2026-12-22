import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';

// 0.8.43 · Muebles: lista de elección partida (selección de SketchUp arriba, el resto plegado; grupos y piezas sueltas)
// y cantos de cada pieza en «02 Grupos y piezas». UI empaquetada + controlador Ruby real con dobles de la API
// (names_bridge_driver.rb, modo materials-cutlist: piezas con cantos pintados). No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
type Scan={selected:string[];tree:{roots:unknown[]}};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,calls:{action:string;data:Record<string,unknown>}[],errors:string[];
// The test can change what the scan says is selected in SketchUp (the double has no selection).
let selection:string[]|undefined;
function native(message:string):Promise<Reply>{return new Promise(resolve=>{const msg=JSON.parse(message);pending.set(msg.id,resolve);child.stdin.write(message+'\n');});}
async function boot(page:Page,folder:string,selected?:string[]){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];selection=selected;
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('mueblesRequest',async(raw:string)=>{const msg=JSON.parse(raw);calls.push({action:msg.action,data:msg.data});
  const reply=await native(raw);
  if(msg.action==='scan'&&selection&&reply.result)(reply.result as Scan).selected=selection;
  return reply;});
 await page.addInitScript({content:'window.sketchup={request(raw){window.mueblesRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
}
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('elegir muebles: lo seleccionado en SketchUp arriba, el resto plegado; grupos y piezas sueltas por separado',async({page},info)=>{
 // SketchUp tiene elegidos «Otro mueble» y, dentro de «Bajo Mesada», el lateral suelto.
 await boot(page,info.outputDir,['2','1/11']);
 const chooser=page.locator('#furniture-chooser'),top=chooser.getByRole('region',{name:'Seleccionados',exact:true});
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
 await expect(top).toContainText('2 en la selección de SketchUp al analizar');
 const groups=top.getByRole('group',{name:'Grupos seleccionados',exact:true}),loose=top.getByRole('group',{name:'Piezas sueltas seleccionados',exact:true});
 await expect(groups.getByRole('heading',{level:4})).toHaveText('Grupos (1)');await expect(groups.getByRole('checkbox')).toHaveCount(1);
 await expect(groups.getByRole('checkbox',{name:'Otro mueble 1 pieza',exact:true})).toBeChecked();
 await expect(loose.getByRole('heading',{level:4})).toHaveText('Piezas sueltas (1)');
 await expect(loose.getByRole('checkbox',{name:'Lateral - Blanco 1 pieza · pieza aislada · en Bajo Mesada',exact:true})).toBeChecked();
 // El resto del modelo está plegado: «Bajo Mesada» sin el lateral que ya está arriba (no aparece dos veces).
 const rest=chooser.locator('details.tree-rest');await expect(rest).not.toHaveAttribute('open','');
 await expect(rest.locator(':scope > summary')).toHaveText('Resto del modelo (1)');
 const parent=chooser.getByRole('checkbox',{name:'Bajo Mesada 2 piezas',exact:true});await expect(parent).toBeHidden();
 await rest.locator(':scope > summary').click();await expect(parent).toBeVisible();await expect(parent).not.toBeChecked();
 const restGroups=rest.getByRole('group',{name:'Grupos del resto del modelo',exact:true});
 await restGroups.getByText('Ver contenido',{exact:true}).first().click();
 await expect(restGroups.getByRole('checkbox',{name:'Interior estructural 1 pieza',exact:true})).toBeVisible();
 await expect(rest.getByRole('checkbox',{name:/^Lateral - Blanco/})).toHaveCount(0);
 // Con teclado: la casilla elegida no salta de lista (el foco sigue ahí) y el resumen del resto cuenta lo elegido.
 await parent.focus();await page.keyboard.press('Space');await expect(parent).toBeChecked();await expect(parent).toBeFocused();
 await expect(rest.locator(':scope > summary')).toHaveText('Resto del modelo (1) · 1 elegido');
 // Padre y descendiente no se eligen a la vez: el lateral de arriba se destilda solo.
 await expect(loose.getByRole('checkbox')).not.toBeChecked();
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include('#furniture-chooser').analyze();
 expect(violations.map(v=>`${v.impact} ${v.id}`)).toEqual([]);
 await page.screenshot({path:info.outputPath('elegir-muebles-0843.png'),fullPage:true});
});

test('cantos en «Grupos y piezas»: rectángulo con los lados con canto y el nombre del canto, leído una vez',async({page},info)=>{
 await boot(page,info.outputDir);
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();await expect(rail(page,'Muebles')).toHaveAttribute('aria-current','page');
 const table=page.getByRole('table',{name:'Piezas del mueble'}),row=table.locator('tr').filter({has:page.getByLabel('Nombre P01',{exact:true})});
 const mark=row.getByRole('img',{name:'Canto en: largo superior, ancho izquierdo. Canto de prueba, Canto secundario de prueba',exact:true});
 await expect(mark).toBeVisible();
 await expect(row.locator('.piece-edges line[data-state=edge]')).toHaveCount(2);
 expect(await row.locator('.piece-edges line[data-state=edge]').evaluateAll(lines=>lines.map(line=>line.getAttribute('data-side')))).toEqual(['top','left']);
 const names=row.locator('.piece-edge-names');await expect(names).toHaveAttribute('title','Canto de prueba · Canto secundario de prueba');await expect(names).toContainText('Canto de prueba');
 // Las medidas siguen como antes, junto al dibujo.
 await expect(row.locator('.piece-measures dt')).toHaveText(['Largo','Ancho','Espesor']);
 // Una lectura por guía: escribir nombres no vuelve a pedir la lista de corte.
 const reads=()=>calls.filter(call=>call.action==='cutlist').length;await expect.poll(reads).toBe(1);
 await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral revisado');await page.getByLabel('Nombre P01',{exact:true}).fill('Lateral');
 await rail(page,'Planos A4').click();await rail(page,'Muebles').click();await expect(mark).toBeVisible();expect(reads()).toBe(1);
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include('.parts-config').analyze();
 expect(violations.map(v=>`${v.impact} ${v.id}`)).toEqual([]);
 await page.screenshot({path:info.outputPath('cantos-tabla-0843.png'),fullPage:true});
});
