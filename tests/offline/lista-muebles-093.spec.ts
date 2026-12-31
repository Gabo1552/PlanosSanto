import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {openWindow} from './fixtures/window-093';

// 0.9.3 · «En la sección para seleccionar muebles desde la lista debe ser desplegable en la parte de muebles».
let win:Awaited<ReturnType<typeof openWindow>>;
test.afterEach(async()=>{win?.close();expect(win?.errors).toEqual([]);});
const toggle=(page:Page)=>page.getByRole('button',{name:/^Elegir muebles: /}),panel=(page:Page)=>page.locator('#furniture-chooser');
const item=(page:Page,name:string)=>panel(page).getByRole('navigation',{name:'Guías por mueble'}).getByRole('button',{name:new RegExp('^'+name)});
const viewer=async(page:Page)=>(await page.locator('.piece-viewer-stage').boundingBox())!.width;

test('ventana ancha: cerrada muestra el mueble y cuántos hay, y deja más lugar; abierta es la lista de siempre y se recuerda',async({page},info)=>{
 await page.setViewportSize({width:1500,height:900});win=await openWindow(page,info.outputDir,['1','2']);await win.rail('Muebles');
 await expect(toggle(page)).toHaveAttribute('aria-expanded','false');await expect(toggle(page)).toContainText('Bajo Mesada');await expect(toggle(page)).toContainText('1 de 2');
 await expect(panel(page)).toBeHidden();const closed=await viewer(page);await page.screenshot({path:info.outputPath('cerrada.png')});
 await toggle(page).focus();await page.keyboard.press('Enter');await expect(toggle(page)).toHaveAttribute('aria-expanded','true');
 await expect(item(page,'Bajo Mesada')).toBeFocused();expect(closed-await viewer(page)).toBeGreaterThan(100);
 // Todo lo que tenía: abreviatura, marcar, usar selección, tildes y generar.
 for(const name of ['Marcar todos','Usar selección de SketchUp','Generar guías (2)'])await expect(panel(page).getByRole('button',{name,exact:true})).toBeVisible();
 await expect(panel(page).getByLabel('Abreviatura de la obra')).toBeVisible();await expect(panel(page).getByRole('checkbox',{name:'Otro mueble 1 pieza',exact:true})).toBeChecked();
 // Elegir otro mueble no la cierra: es una columna, no tapa nada.
 await item(page,'Otro mueble').click();await expect(toggle(page)).toContainText('Otro mueble');await expect(toggle(page)).toContainText('2 de 2');await expect(panel(page)).toBeVisible();
 await page.locator('.ux-module-heading').click();await expect(panel(page)).toBeVisible();
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(violations.map(v=>`${v.impact} ${v.id}`)).toEqual([]);
 await page.screenshot({path:info.outputPath('abierta.png')});
 await win.rail('Piezas');await win.rail('Muebles');await expect(panel(page)).toBeVisible();
 await page.reload();await win.idle();await win.rail('Muebles');await expect(toggle(page)).toHaveAttribute('aria-expanded','true');
 await item(page,'Bajo Mesada').focus();await page.keyboard.press('Escape');await expect(panel(page)).toBeHidden();await expect(toggle(page)).toBeFocused();
 await page.reload();await win.idle();await win.rail('Muebles');await expect(toggle(page)).toHaveAttribute('aria-expanded','false');
 // En Planos A4 los muebles siguen a la vista.
 await win.rail('Planos A4');await expect(toggle(page)).toHaveCount(0);await expect(page.getByRole('navigation',{name:'Guías por mueble'}).getByRole('button')).toHaveCount(2);
});

test('ventana angosta: se abre encima, entra en la ventana y se cierra al elegir, con Escape o afuera',async({page},info)=>{
 await page.setViewportSize({width:900,height:700});win=await openWindow(page,info.outputDir,['1','2']);await win.rail('Muebles');
 const before=await viewer(page);await toggle(page).click();await expect(panel(page)).toBeVisible();expect(await viewer(page)).toBe(before);
 const box=(await panel(page).boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(72);expect(box.x+box.width).toBeLessThanOrEqual(900);expect(box.y+box.height).toBeLessThanOrEqual(700);
 await page.screenshot({path:info.outputPath('angosta.png')});
 await item(page,'Otro mueble').click();await expect(panel(page)).toBeHidden();await expect(toggle(page)).toContainText('Otro mueble');await expect(toggle(page)).toBeFocused();
 await toggle(page).click();await page.keyboard.press('Escape');await expect(panel(page)).toBeHidden();await expect(toggle(page)).toBeFocused();
 await toggle(page).click();await page.locator('.ux-module-heading').click();await expect(panel(page)).toBeHidden();
 // Generar desde la lista la cierra y trabaja con lo marcado.
 await toggle(page).click();await panel(page).getByRole('checkbox',{name:'Otro mueble 1 pieza',exact:true}).uncheck();await panel(page).getByRole('button',{name:'Generar guías (1)',exact:true}).click();await win.idle();
 await expect(panel(page)).toBeHidden();await expect(toggle(page)).toContainText('1 de 1');expect(win.calls.filter(call=>call.action==='generate').map(call=>call.data.ids)).toEqual([['1','2'],['1']]);
});

test('sin guía: la lista arranca abierta, se pliega y Generar queda a mano',async({page},info)=>{
 await page.setViewportSize({width:1500,height:900});win=await openWindow(page,info.outputDir);
 const start=panel(page).locator('.chooser-toggle'),tree=page.locator('#furniture-tree'),generate=panel(page).getByRole('button',{name:'Generar guías (2)',exact:true});
 await expect(start).toHaveAttribute('aria-expanded','true');await expect(start).toContainText('Bajo Mesada');await expect(start).toContainText('y 1 más');await expect(tree).toBeVisible();
 await tree.getByRole('checkbox',{name:'Otro mueble 1 pieza',exact:true}).focus();await page.keyboard.press('Escape');await expect(tree).toBeHidden();await expect(start).toBeFocused();await expect(generate).toBeVisible();
 await page.reload();await win.idle();await expect(start).toHaveAttribute('aria-expanded','false');await page.keyboard.press('Tab');
 await start.click();await expect(tree).toBeVisible();await tree.getByRole('checkbox',{name:'Otro mueble 1 pieza',exact:true}).uncheck();await expect(start).not.toContainText('más');
});
