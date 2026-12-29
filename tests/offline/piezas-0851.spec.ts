import {test,expect,type Page} from '@playwright/test';
import {spawn,execFileSync,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import AxeBuilder from '@axe-core/playwright';

// Piezas 0.8.51 (limpieza visual e impresión) sobre la UI empaquetada y el controlador Ruby real con dobles de la API
// (names_bridge_driver.rb). El listado de unas 34 piezas es sintético: lo responde la prueba. No es SketchUp nativo.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
let child:ChildProcessWithoutNullStreams,pending:Map<string,(reply:Reply)=>void>,errors:string[],fake:Record<string,()=>unknown>={};
async function boot(page:Page,folder:string){
 await mkdir(folder,{recursive:true});pending=new Map();errors=[];
 child=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line) as Reply,done=pending.get(reply.id);if(done){pending.delete(reply.id);done(reply);}});
 await page.exposeFunction('piezasRequest',(raw:string)=>{const message=JSON.parse(raw) as {id:string;action:string};
  // Una respuesta {__error} de la prueba llega como error del controlador.
  if(fake[message.action]){const out=fake[message.action]() as {__error?:string};return {version:1,id:message.id,result:out.__error?null:out,error:out.__error||null};}
  return new Promise<Reply>(done=>{pending.set(message.id,done);if(!child.stdin.writableEnded)child.stdin.write(raw+'\n');});});
 await page.addInitScript({content:'window.sketchup={request:function(raw){window.piezasRequest(raw).then(function(reply){window.PlanosSantoBridge.receive(reply);});}};window.print=function(){};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Recurso inesperado.');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});
const rail=(page:Page,name:string)=>page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true});

const LABELS={arr:'Largo superior',aba:'Largo inferior',izq:'Ancho izquierdo',der:'Ancho derecho'} as const;
type Side=keyof typeof LABELS;
/** Una cocina inventada: 34 piezas en 24 filas (blanco, fondo y roble con veta), 34 tiras de dos cantos y, si se pide, 2 piezas sin material. */
function kitchen(loose=false){
 const furniture=[{id:'1',name:'Bajo Mesada M1'},{id:'2',name:'Cajonera M2'}],pieces:Record<string,unknown>[]=[];
 const add=(name:string,sectionKey:string,sides:Side[],edgeKey:string,quantity=1,extra:Record<string,unknown>={})=>{
  const at=pieces.length+1,owner=furniture[at%2],codes=Array.from({length:quantity},(_,index)=>`M${owner.id}·P${String(at+index*30).padStart(2,'0')}`),ids=codes.map((_,index)=>`${owner.id}/${at}${index}`);
  const lengthMm=700+at,widthMm=300+at,strips=sides.map(side=>({side,label:LABELS[side],edgeKey,lengthMm:side==='arr'||side==='aba'?lengthMm:widthMm,widthMm:22,widthApprox:false,approximate:false}));
  pieces.push({id:ids[0],ids,code:codes[0],codes,name,furnitureId:owner.id,furnitureName:owner.name,quantity,lengthMm,widthMm,thicknessMm:18,thicknessInList:true,rectangular:true,mirrored:false,
   material:sectionKey==='none|18.0'?null:{source:'catalog',catalogId:sectionKey,name:sectionKey},sectionKey,strips,edges:(Object.keys(LABELS) as Side[]).map(side=>({side,status:sides.includes(side)?'catalog':'none',lengthMm:300,...(sides.includes(side)?{edgeKey,name:edgeKey}:{})})),grain:'none',notes:[],...extra});};
 for(let i=1;i<=16;i++)add(`Tablero ${i} de prueba`,'blanco|18.0',i<14?['aba']:[],'canto-blanco',i>12?3:1);
 for(let i=1;i<=2;i++)add(`Fondo ${i} de prueba`,'fondo|3.0',[],'',i===2?3:1);
 for(let i=1;i<=6;i++)add(`Frente ${i} de prueba`,'roble|18.0',['arr','aba','izq','der'].slice(0,i===6?1:4) as Side[],'canto-roble',1,{grain:'length',grainSource:i%2?'manual':'auto',grainDirection:'vertical'});
 if(loose)for(let i=1;i<=2;i++)add(`Suelta ${i} de prueba`,'none|18.0',[],'');
 const sheet=(key:string,name:string,grain:boolean)=>({key,source:'catalog',kind:'sheet',name,thicknessMm:18,sku:'X',catalogId:key,grain,missing:[],thicknessInList:true});
 const edge=(key:string,name:string)=>({key,source:'catalog',kind:'edge',name,thicknessMm:.45,widthMm:22,sku:'X',catalogId:key,missing:[]});
 return {schema:1,complete:true,readOnly:true,modelName:'Cocina inventada',unit:'mm',furniture,pieces,edgeSections:[edge('canto-blanco','Canto Blanco 22'),edge('canto-roble','Canto Roble 22')],
  sections:[sheet('blanco|18.0','Blanco 18',false),sheet('fondo|3.0','Fondo 3',false),sheet('roble|18.0','Roble 18',true),...(loose?[{key:'none|18.0',source:'none',kind:'unknown',name:'Sin material',thicknessMm:18,missing:[]}]:[])]};
}
async function open(page:Page,loose=false){
 fake={cutlist:()=>kitchen(loose)};await rail(page,'Piezas').click();const view=page.locator('section.cutlist');
 await expect(view.locator('.cutlist-table').first()).toBeVisible();await expect(view.getByRole('button',{name:'Exportar CSV',exact:true})).toBeEnabled();return view;
}
const overflow=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);

test('Piezas impresa: unas 34 piezas entran en 3 hojas, sin perder filas, con el encabezado repetido y sin títulos sueltos al pie',async({page},info)=>{
 await boot(page,info.outputDir);await open(page);const data=kitchen();
 await page.evaluate(()=>document.body.classList.add('cutlist-printing'));
 for(const format of ['A4','Letter'] as const){
  const file=info.outputPath(`piezas-${format}-SINTETICO.pdf`);await writeFile(file,await page.pdf({format,margin:{top:'10mm',bottom:'10mm',left:'10mm',right:'10mm'}}));
  const sheets=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8'}).split('\f').slice(0,-1).map(text=>text.split('\n').map(line=>line.trim()).filter(Boolean));
  expect(sheets.length,format).toBeLessThanOrEqual(3);const lines=sheets.flat();
  // El papel dice qué es y de qué proyecto, una vez.
  expect(lines.filter(line=>/Listado de piezas/.test(line))).toHaveLength(1);expect(lines.filter(line=>/Cocina inventada/.test(line))).toHaveLength(1);
  // Cada pieza y cada tira, en un renglón y una sola vez, con su cantidad y sus medidas.
  for(const piece of data.pieces as {name:string;quantity:number;lengthMm:number;widthMm:number;strips:{label:string;lengthMm:number}[]}[]){
   const rows=lines.filter(line=>line.includes(`${piece.name} (`));expect(rows,piece.name).toHaveLength(1);
   expect(rows[0]).toMatch(new RegExp(`\\s${piece.quantity}\\s+${piece.lengthMm}\\s+${piece.widthMm}(\\s+↕.*)?$`));
   for(const strip of piece.strips){const tape=lines.filter(line=>line.includes(`${piece.name} – ${strip.label} (`));expect(tape,`${piece.name} ${strip.label}`).toHaveLength(1);expect(tape[0]).toMatch(new RegExp(`\\s${piece.quantity}\\s+${strip.lengthMm}$`));}
  }
  // La hoja termina siempre en una fila (nunca en un título o un encabezado) y la tabla que sigue repite el suyo.
  sheets.forEach((sheet,index)=>{expect(sheet.at(-1),`pie de la hoja ${index+1}`).toMatch(/\(M\d.*\)\s+\d+(\s+~?\s?[\d.,]+){1,2}(\s+↕.*)?$/);if(index)expect(sheet.slice(0,4).join(' '),`arriba de la hoja ${index+1}`).toMatch(/Designación · (Blanco 18|Fondo 3|Roble 18|Canto Blanco 22|Canto Roble 22)/);});
 }
 await page.evaluate(()=>document.body.classList.remove('cutlist-printing'));
});

test('0.8.52 · Piezas impresa con secciones plegadas: salen con todas sus filas, lo oculto no sale y la pantalla queda igual',async({page},info)=>{
 await boot(page,info.outputDir);const view=await open(page),data=kitchen();
 const toggle=(name:string)=>view.getByRole('button',{name,exact:true}),wraps=()=>view.locator('.cutlist-table-wrap').evaluateAll(list=>list.map(item=>getComputedStyle(item).display));
 await toggle('Plegar Blanco 18 / 18 mm').click();await toggle('Plegar Canto Roble 22').click();await toggle('Mostrar la sección Fondo 3 / 18 mm').click();
 expect(await wraps()).toEqual(['none','block','block','none']);
 // Imprimir desde el menú no despliega nada en pantalla, ni durante ni después.
 await page.evaluate(()=>{window.print=()=>{(window as unknown as {__folded:number}).__folded=document.querySelectorAll('.cutlist-table-wrap[hidden]').length;};});
 await view.getByRole('button',{name:'Más',exact:true}).click();await view.getByRole('menuitem',{name:'Imprimir',exact:true}).click();
 expect(await page.evaluate(()=>(window as unknown as {__folded:number}).__folded)).toBe(2);await expect(page.locator('body')).not.toHaveClass(/cutlist-printing/);
 await page.evaluate(()=>document.body.classList.add('cutlist-printing'));const file=info.outputPath('piezas-plegadas-SINTETICO.pdf');
 await writeFile(file,await page.pdf({format:'A4',margin:{top:'10mm',bottom:'10mm',left:'10mm',right:'10mm'}}));await page.evaluate(()=>document.body.classList.remove('cutlist-printing'));
 const lines=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8'}).split('\n');
 for(const piece of data.pieces as {name:string;sectionKey:string;strips:{label:string}[]}[]){
  expect(lines.filter(line=>line.includes(`${piece.name} (`)),piece.name).toHaveLength(piece.sectionKey==='fondo|3.0'?0:1);
  for(const strip of piece.strips)expect(lines.filter(line=>line.includes(`${piece.name} – ${strip.label} (`)),`${piece.name} ${strip.label}`).toHaveLength(1);
 }
 // El papel dice que falta una sección; en pantalla no aparece.
 expect(lines.join(' ')).toMatch(/Listado parcial:\s+sin Fondo 3 \/ 18 mm\./);await expect(view.locator('.cutlist-print-partial')).toBeHidden();
 await toggle('Mostrar la sección Fondo 3 / 18 mm').click();await expect(view.locator('.cutlist-print-partial')).toHaveCount(0);await toggle('Mostrar la sección Fondo 3 / 18 mm').click();
 expect(await wraps()).toEqual(['none','block','block','none']);await expect(toggle('Desplegar Blanco 18 / 18 mm')).toHaveAttribute('aria-expanded','false');
});

test('Piezas: resumen y acciones en un renglón, CSV como botón principal y ningún dato repetido',async({page},info)=>{
 await boot(page,info.outputDir);await page.setViewportSize({width:1536,height:864});const view=await open(page,true),head=view.locator('.page-header');
 // El título queda para lectores de pantalla y no hay solapa con el nombre del proyecto, que ya está en la barra.
 await expect(view.getByRole('heading',{level:2,name:'Listado de piezas'})).toHaveCount(1);expect((await view.getByRole('heading',{level:2}).boundingBox())!.height).toBeLessThanOrEqual(1);
 await expect(view.locator('.cutlist-doc-tabs')).toHaveCount(0);await expect(view.getByText('Cocina inventada')).toBeHidden();
 await expect(head.locator('.cutlist-totals')).toHaveText(/^36 piezas · 3 materiales · \d,\d\d m² · \d+,\d\d m de canto · 2 sin material$/);expect((await head.boundingBox())!.height).toBeLessThanOrEqual(40);
 const area=kitchen(true).pieces.filter(piece=>piece.material).reduce((sum,piece)=>sum+(piece.lengthMm as number)*(piece.widthMm as number)*(piece.quantity as number)/1e6,0);
 await expect(head.locator('.cutlist-totals')).toContainText(` ${area.toFixed(2).replace('.',',')} m² `);
 // Un solo botón oscuro: Exportar CSV. 0.8.60: Actualizar está en Opciones.
 const dark=view.locator('button').filter({visible:true});
 expect(await dark.evaluateAll(list=>list.filter(item=>getComputedStyle(item).backgroundColor==='rgb(0, 0, 40)').map(item=>item.textContent))).toEqual(['Exportar CSV']);
 await expect(view.getByRole('button',{name:'Actualizar desde el modelo',exact:true})).toHaveCount(0);
 // La fila dice código y mueble; medidas y material, en su columna y en el título. El volumen de los cantos es «—».
 await expect(view.locator('td.designation').first()).toHaveText('Tablero 1 de prueba (M2·P01 · Cajonera M2)');
 for(const row of await view.locator('.cutlist-summary tr.is-edge').all())await expect(row.locator('td').last()).toHaveText(/^—/);
 await expect(view.getByText('0,000 m³')).toHaveCount(0);await expect(view.locator('.cutlist-summary')).toContainText('Sin material');
 // Los m² de arriba son la suma de las placas de la tabla.
 const areas=await view.locator('.cutlist-summary tr.is-sheet td:nth-child(5)').allTextContents(),sum=areas.reduce((total,text)=>total+Number(text.replace(',','.').replace(/[^\d.]/g,'')),0);
 expect(Math.abs(sum-Number((await head.locator('.cutlist-totals').textContent())!.match(/([\d,]+) m²/)![1].replace(',','.')))).toBeLessThan(.02);
 // Con la veta a mano hay dos botones, en el mismo renglón: la fila no crece.
 for(const width of [1536,1100]){await page.setViewportSize({width,height:800});await expect(view.locator('.cutlist-grain-tools button').filter({hasText:'Veta automática'})).toHaveCount(3);
  expect(Math.max(...await view.locator('tr:not([data-side]) td.grain').evaluateAll(list=>list.map(cell=>cell.getBoundingClientRect().height))),`${width}`).toBeLessThanOrEqual(40);expect(await overflow(page)).toBe(0);}
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).include('section.cutlist').analyze();expect(violations.map(item=>`${item.impact} ${item.id}`)).toEqual([]);
 // El recuadro tiene los cuatro bordes, acá y en Herrajes.
 for(const section of ['Piezas','Herrajes']){await rail(page,section).click();await expect(page.locator('.cutlist-sheet')).toHaveCSS('border-top-width','1px');}
});

test('Piezas a 440 px: nada desborda y cantidades y medidas se leen sin correr la tabla',async({page},info)=>{
 await boot(page,info.outputDir);await page.setViewportSize({width:440,height:760});const view=await open(page,true);
 expect(await overflow(page)).toBe(0);
 const cut=(selector:string)=>view.locator(selector).evaluateAll(list=>list.filter(item=>item.getBoundingClientRect().right>item.closest('.cutlist-table-wrap,.cutlist-summary-wrap')!.getBoundingClientRect().right+1).map(item=>item.textContent));
 // Resumen: cantidad, longitud y área. Listado: cantidad, largo y ancho (en las placas con veta, la veta queda al costado).
 expect(await cut('.cutlist-summary td.num:not(.is-volume)')).toEqual([]);expect(await cut('.cutlist-table td.num:not(.is-thickness)')).toEqual([]);
 // El espesor de las piezas sin material se deja de repetir en la fila: está en el título de su sección.
 await expect(view.getByRole('heading',{level:3,name:'Sin material / 18 mm'})).toBeVisible();
 await page.screenshot({path:info.outputPath('piezas-440-SINTETICO.png'),fullPage:true});
});

test('Piezas: si falla el CSV de una sección, el error sale en esa sección y no arriba de todo',async({page},info)=>{
 await boot(page,info.outputDir);const view=await open(page);await page.setViewportSize({width:1100,height:700});
 const group=view.locator('section.cutlist-group').last();fake.cutlist_csv=()=>({__error:'No se pudo escribir el archivo (prueba).'});
 await group.getByRole('button',{name:/^Más acciones de /}).click();await group.getByRole('menuitem',{name:'Exportar CSV de esta sección',exact:true}).click();
 await expect(group.getByRole('alert')).toContainText('No se pudo escribir el archivo (prueba).');await expect(group.getByRole('alert')).toBeInViewport();await expect(view.getByRole('alert')).toHaveCount(1);
});
