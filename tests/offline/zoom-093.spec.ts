import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openWindow} from './fixtures/window-093';
import release from '../../sketchup_offline/version.json';
import {planosTab} from './fixtures/modules';

// 0.9.3 · «Agrandar letras u opción de zoom»: A− / % / A+ agranda toda la ventana.
let win:Awaited<ReturnType<typeof openWindow>>|undefined;
test.beforeEach(()=>{win=undefined;});
test.afterEach(async()=>{win?.close();expect(win?.errors??[]).toEqual([]);});
const remembered=(value:number)=>{try{localStorage.setItem('planos-santo.text-zoom.v1',String(value));}catch{/* el marco del PDF no tiene */}};
const group=(page:Page)=>page.getByRole('group',{name:'Tamaño de letra'}),bigger=(page:Page)=>group(page).getByRole('button',{name:'A+: agrandar letra',exact:true});
const percent=(page:Page,value:number)=>expect(group(page)).toContainText(`${value} %`);
const height=async(page:Page)=>(await page.locator('.ux-module-heading').boundingBox())!.height;
const sent=()=>win!.calls.filter(call=>call.action==='text_zoom').map(call=>call.data.percent);

test('A+ agranda todo, se recuerda, llega a SketchUp y responde al teclado',async({page},info)=>{
 await page.setViewportSize({width:1500,height:900});win=await openWindow(page,info.outputDir,['1','2']);
 await percent(page,100);expect(await page.evaluate(()=>document.documentElement.getAttribute('style'))).toBeFalsy();const before=await height(page);
 for(let step=0;step<2;step++)await bigger(page).click();
 await percent(page,125);await expect.poll(async()=>(await height(page))/before).toBeCloseTo(1.25,1);expect(sent()).toEqual([110,125]);
 await page.reload();await win.idle();await percent(page,125);
 await page.keyboard.press('Control+-');await percent(page,110);await page.keyboard.press('Control+=');await page.keyboard.press('Control+=');await page.keyboard.press('Control+=');await percent(page,160);
 // En el tope el botón no hace nada ni pierde el foco.
 await bigger(page).focus();await page.keyboard.press('Enter');await percent(page,160);await expect(bigger(page)).toBeFocused();await expect(bigger(page)).toHaveAttribute('aria-disabled','true');
 await page.keyboard.press('Control+0');await percent(page,100);
 // Lo que se cambió en la ventana de pintar llega avisado por SketchUp, sin devolvérselo.
 const count=sent().length;await page.evaluate(()=>window.dispatchEvent(new CustomEvent('planos-santo-text-zoom',{detail:{percent:140}})));await percent(page,140);expect(sent()).toHaveLength(count);
 // Al imprimir no cuenta.
 expect(await page.evaluate(()=>{const read=()=>document.documentElement.style.zoom;window.dispatchEvent(new Event('beforeprint'));const printing=read();window.dispatchEvent(new Event('afterprint'));return [printing,read()];})).toEqual(['','1.4']);
});

test('SketchUp manda el tamaño guardado al abrir',async({page},info)=>{
 win=await openWindow(page,info.outputDir);await bigger(page).click();await percent(page,110);
 await page.evaluate(()=>localStorage.removeItem('planos-santo.text-zoom.v1'));await page.reload();await win.idle();await percent(page,110);
});

for(const [width,tall] of [[900,700],[1500,900]] as const)for(const zoom of [125,160])test(`${width}×${tall} al ${zoom} %: nada queda afuera de la ventana`,async({page},info)=>{
 await page.setViewportSize({width,height:tall});await page.addInitScript(remembered,zoom);
 win=await openWindow(page,info.outputDir,['1','2']);await percent(page,zoom);const found:string[]=[];
 for(const name of ['Inicio','Materiales','Muebles','Piezas','Herrajes','Maderera','Planos A4']){
  await win.rail(name);
  found.push(...await page.evaluate(name=>{const bad:string[]=[],root=document.documentElement;
   if(root.scrollWidth>root.clientWidth+1)bad.push(`${name}: se corre de costado`);
   for(const element of document.querySelectorAll<HTMLElement>('.offline-app button,.offline-app input,.offline-app select,.offline-app summary,.ux-topbar button,h1,h2,h3')){
    const r=element.getBoundingClientRect();if(!r.width||!r.height||element.closest('.sr-only,.ux-skip'))continue;
    let scrolls=false;for(let p=element.parentElement;p;p=p.parentElement)if(/auto|scroll/.test(getComputedStyle(p).overflowX))scrolls=true;
    if(!scrolls&&(r.right>innerWidth+2||r.left<-2))bad.push(`${name}: ${(element.innerText||element.getAttribute('aria-label')||element.tagName).slice(0,40)}`);
   }return bad;},name));
  await page.screenshot({path:info.outputPath(`${name}.png`)});
 }
 expect(found).toEqual([]);
 // El último botón de la barra lateral se alcanza.
 const last=page.locator('.ux-rail button').last();await last.scrollIntoViewIfNeeded();await expect(last).toBeInViewport({ratio:.9});
});

test('al 160 % los globos quedan adentro y al lado de su botón, y girar sigue al mouse',async({page},info)=>{
 await page.setViewportSize({width:1500,height:900});win=await openWindow(page,info.outputDir,['1','2']);await win.rail('Muebles');
 const stage=page.locator('.piece-viewer-stage');
 const turn=async()=>{const yaw=Number(await stage.getAttribute('data-yaw')),box=(await stage.boundingBox())!,x=box.x+box.width/2,y=box.y+30;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+60,y,{steps:4});await page.mouse.up();return Number(await stage.getAttribute('data-yaw'))-yaw;};
 const plain=await turn();expect(Math.abs(plain)).toBeGreaterThan(1);
 for(let step=0;step<4;step++)await bigger(page).click();await percent(page,160);
 expect(await turn()).toBeCloseTo(plain,0);
 // Un clic sobre la pieza dibujada la elige donde se ve.
 const hit=await page.locator('.piece-viewer-stage polygon[data-piece]').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,id:document.elementFromPoint(x,y)?.getAttribute('data-piece')};}).find(point=>point.id));
 expect(hit).toBeTruthy();await page.mouse.click(hit!.x,hit!.y);await expect(page.locator(`[data-piece-row="${hit!.id}"]`)).toHaveAttribute('aria-selected','true');
 const help=page.locator('.parts-config .help-trigger').first();await help.click();const pop=page.locator('.help-popover');await expect(pop).toBeVisible();
 const at=(await help.boundingBox())!,box=(await pop.boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(1500);expect(box.y+box.height).toBeLessThanOrEqual(900);
 expect(Math.abs(box.x-at.x)).toBeLessThan(4);
 await page.keyboard.press('Escape');
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.impact} ${v.id}`)).toEqual([]);
});

test('al 160 % una cota de Planos A4 se arrastra lo mismo que el mouse',async({page},info)=>{
 await page.setViewportSize({width:1500,height:900});await page.addInitScript(remembered,160);
 win=await openWindow(page,info.outputDir,['1','2']);await win.rail('Planos A4');await planosTab(page,'Ajustar vistas');
 await page.getByRole('button',{name:'Mover cotas',exact:true}).click();
 const cota=page.getByRole('button',{name:/^Mover cota /}).first();await cota.scrollIntoViewIfNeeded();
 const from=(await cota.boundingBox())!,x=from.x+from.width/2,y=from.y+from.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+40,y+16,{steps:5});await page.mouse.up();
 const to=(await cota.boundingBox())!;expect(Math.abs(to.x-from.x-40)).toBeLessThan(6);expect(Math.abs(to.y-from.y-16)).toBeLessThan(6);
});

// La ventana de pintar, con respuestas de mentira: acá se mira el tamaño, no se pinta.
test('ventana de pintar: toma el tamaño de SketchUp y lo cambia desde «···»',async({page},info)=>{
 const calls:{action:string;data:Record<string,unknown>}[]=[],errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 const item=(id:string)=>({id,name:`Placa ${id}`,kind:'sheet',approved:true,sku:'',supplier:'',favorite:false,thicknessMm:18,widthMm:1200,lengthMm:2400,grain:false,compatibleIds:[],price:null,sourceHash:'0'.repeat(64),updatedAt:'2026-10-20',observed:{}});
 const tool={active:false,mode:'sheet',queuedCount:0};
 await page.exposeFunction('pintarRequest',(raw:string)=>{const {id,action,data}=JSON.parse(raw);calls.push({action,data});
  const result=action==='diagnostic'?{extensionVersion:release.version}:action==='palette_ready'?{ready:true,intent:{action:'paint'},toolState:tool,textZoom:125}:action==='smart_palette_load'?{catalog:{schema:1,revision:1,items:['a','b'].map(item)},visuals:{materials:['a','b'].map(id=>({id,designReady:true,name:`Placa ${id}`,hasTexture:false,color:[180,140,90],binding:{uuid:`${id}-u`,catalogId:id,kind:'sheet'},issues:[]}))},thumbnails:{},settings:{},toolState:tool}:action==='smart_tool_status'?{toolState:tool}:action==='text_zoom'?{percent:data.percent}:{};
  return {version:1,id,result,error:null};});
 await page.addInitScript({content:'window.sketchup={request(raw){window.pintarRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 await page.route('https://pintar.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.setViewportSize({width:850,height:400});await page.goto('https://pintar.test/palette.html');
 await expect(page.getByRole('button',{name:'Pintar pieza',exact:true})).toBeEnabled();await expect.poll(()=>page.evaluate(()=>document.documentElement.style.zoom)).toBe('1.25');
 await page.screenshot({path:info.outputPath('pintar-125.png')});
 await expect(page.getByRole('button',{name:/^Sin material/})).toBeInViewport({ratio:1});
 await page.locator('.immediate-more summary').click();await percent(page,125);await bigger(page).click();await percent(page,140);await page.screenshot({path:info.outputPath('pintar-140-menu.png')});
 expect(calls.filter(call=>call.action==='text_zoom').map(call=>call.data)).toEqual([{percent:140}]);
 const menu=(await page.locator('.immediate-menu').boundingBox())!;expect(menu.x).toBeGreaterThanOrEqual(0);expect(menu.y+menu.height).toBeLessThanOrEqual(400);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);expect(errors).toEqual([]);
});
