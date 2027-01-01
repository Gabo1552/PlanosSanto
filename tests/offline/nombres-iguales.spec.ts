import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {listLeftOpen} from './fixtures/modules';
// 0.8.26 · Sugerencias agrupadas. Placard SINTÉTICO (iguales_bridge_driver.rb): P01 y P02 laterales iguales de
// definiciones distintas, P03 divisor que es otra instancia de la definición de P01, P04/P05 piso y tapa de una
// misma definición y P06/P07 estantes que comparten definición. Dobles Ruby, no SketchUp.
// 0.8.43: las propuestas van en las filas de «Grupos y piezas» (una por fila de la tabla). «Agrupar componentes iguales»
// junta solo instancias de un mismo componente: P06/P07 quedan en una fila ×2; P01/P02 (otras definiciones), separadas.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],calls:{action:string}[];
function raw(message:string):Promise<Reply>{return new Promise(resolve=>{const msg=JSON.parse(message);calls.push(msg);pending.set(msg.id,resolve);if(!child.stdin.writableEnded)child.stdin.write(message+'\n');});}
async function names(){const reply=await raw(JSON.stringify({version:1,id:randomUUID(),action:'__names_inspect',data:{}}));expect(reply.error).toBeNull();return (reply.result as {names:Record<string,string>}).names;}
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];calls=[];
 child=spawn(ruby,['sketchup_offline/test/iguales_bridge_driver.rb',folder,'safe'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('igualesRequest',async(message:string)=>raw(message));
 await page.addInitScript({content:'window.sketchup={request(raw){window.igualesRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await listLeftOpen(page);await page.goto('https://planos-santo.test/index.html');
 const generate=page.getByRole('button',{name:'Generar guías (2)',exact:true});await expect(generate).toBeEnabled();await generate.click();
 await page.getByRole('button',{name:'M01 Placard 7 piezas',exact:true}).click();
 await page.getByRole('button',{name:'Proponer nombres por geometría',exact:true}).click();
 const bar=page.getByRole('region',{name:'Propuestas de nombres',exact:true});await expect(bar).toBeVisible();return bar;
}
const input=(page:Page,code:string)=>page.getByLabel(`Nombre ${code}`,{exact:true});
const row=(page:Page,code:string)=>page.locator('tr[data-piece-row]').filter({has:input(page,code)});
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

test('una propuesta por fila: con «Agrupar componentes iguales» la fila ×2 recibe un nombre para sus dos piezas',async({page},info)=>{
 const bar=await boot(page,info.outputDir);
 // Sin agrupar: cada pieza su fila, con la propuesta geométrica completada; Lateral y Divisor no se juntan.
 await expect(input(page,'P01')).toHaveValue('Lateral');await expect(input(page,'P02')).toHaveValue('Lateral');await expect(input(page,'P03')).toHaveValue('Divisor');
 await expect(input(page,'P04')).toHaveValue('Piso');await expect(input(page,'P05')).toHaveValue('Tapa');
 await expect(row(page,'P01').locator('.name-proposal')).toHaveAttribute('data-confidence','high');
 // Agrupar componentes iguales junta instancias del mismo componente: los estantes (P06/P07) y el lateral P01 con el
 // divisor P03. Esa fila ya no es solo «Lateral»: queda para revisar y sin nombre propuesto, para no renombrar el divisor.
 await page.getByRole('checkbox',{name:'Agrupar componentes iguales',exact:true}).check();
 await expect(input(page,'P07')).toHaveCount(0);await expect(row(page,'P06')).toContainText('×2');await expect(input(page,'P02')).toHaveValue('Lateral');
 await expect(input(page,'P03')).toHaveCount(0);await expect(row(page,'P01')).toContainText('×2');
 await expect(row(page,'P01').locator('.name-proposal')).toHaveAttribute('data-state','review');await expect(input(page,'P01')).not.toHaveAttribute('data-proposal','chosen');
 const shelf=row(page,'P06');if(await shelf.getByRole('button',{name:'Usar propuesta P06',exact:true}).count())await shelf.getByRole('button',{name:'Usar propuesta P06',exact:true}).click();
 await input(page,'P06').fill('Estante móvil');
 await bar.getByRole('button',{name:/^Aplicar todas \(\d+\)$/}).click();await expect(bar).toHaveCount(0);
 await expect.poll(async()=>(await names())['16']).toBe('Estante móvil');
 const after=await names();expect([after['12'],after['16'],after['17']]).toEqual(['Lateral','Estante móvil','Estante móvil']);
 // La fila ×2 sin propuesta no recibió «Lateral» ni «Divisor»: lateral y divisor conservan el nombre que da la guía.
 expect(after['11']).toBe(after['13']);expect(after['11']).not.toMatch(/Lateral|Divisor/);
});

test('agrupar y desagrupar con propuestas abiertas conserva lo escrito en cada fila',async({page},info)=>{
 const bar=await boot(page,info.outputDir);const grouped=page.getByRole('checkbox',{name:'Agrupar componentes iguales',exact:true});
 await input(page,'P02').fill('Lateral derecho');
 await grouped.check();await expect(input(page,'P07')).toHaveCount(0);await expect(input(page,'P02')).toHaveValue('Lateral derecho');
 await grouped.uncheck();await expect(input(page,'P07')).toHaveCount(1);await expect(input(page,'P02')).toHaveValue('Lateral derecho');
 await expect(input(page,'P01')).toHaveValue('Lateral');
 // Descartar una fila la saca de las propuestas y deja su nombre como estaba.
 const before=await input(page,'P03').inputValue();
 await row(page,'P03').getByRole('button',{name:'Descartar propuesta P03',exact:true}).click();
 await expect(row(page,'P03').locator('input[data-proposal]')).toHaveCount(0);await expect(bar.locator('.name-proposals-notice')).toHaveText('P03: propuesta descartada.');
 await bar.getByRole('button',{name:/^Aplicar todas \(\d+\)$/}).click();await expect(bar).toHaveCount(0);
 await expect.poll(async()=>{const n=await names();return [n['11'],n['12']];}).toEqual(['Lateral','Lateral derecho']);
 expect(before).not.toBe('');
});
