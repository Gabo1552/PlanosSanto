import {test,expect,type Page} from '@playwright/test';
import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import AxeBuilder from '@axe-core/playwright';

// Synthetic component harness: no real model, commercial material or SketchUp claim.
async function mount(page:Page,folder:string,busy=false,blocked=false,outsideCount=0,multiple=false,review=false){
 await mkdir(folder,{recursive:true});const entry=join(folder,'entry.tsx');
 await writeFile(entry,`import React from ${JSON.stringify(resolve('node_modules/react'))};import{createRoot}from ${JSON.stringify(resolve('node_modules/react-dom/client'))};import View from ${JSON.stringify(resolve('sketchup_offline/ui/SheetOptimizationView.tsx'))};
 const materials=['Roble de ensayo','Blanco de ensayo'].map((name,i)=>({key:'mat-'+i,materialId:'m'+i,name,sku:'QA-'+i,thicknessMm:18,grain:!!i,lengthMm:2750,widthMm:1830,trimMm:10,kerfMm:4,status:'ok',pieces:1,unsized:0,rotatable:0,sheets:[{placements:[{id:'piece-'+i,x:10,y:10,w:900,h:500,rotated:false}],usedMm2:450000}],layouts:[{sheetNumbers:[1],layout:{placements:[{id:'piece-'+i,x:10,y:10,w:900,h:500,rotated:false}],usedMm2:450000}}],legend:[{key:'A',base:900,height:500,count:1,details:['Lateral ensayo']}],keys:{['piece-'+i]:'A'},oversize:[],netM2:.45,boughtM2:5.0325,utilization:.0894}));
 if(${multiple}){const m=materials[0],layout={placements:[{id:'second',x:10,y:10,w:500,h:900,rotated:true}],usedMm2:450000};m.sheets.push(layout);m.layouts.push({sheetNumbers:[2],layout});m.keys.second='A';m.pieces=2;m.legend[0].count=2;m.netM2=.9;m.boughtM2*=2;}
 if(${blocked})Object.assign(materials[0],{status:'blocked',errors:['El motor no pudo ubicar esta placa'],sheets:[],layouts:[]});
 if(${review})Object.assign(materials[0],{pieces:2,oversize:[{id:'big',detail:'Larga',base:2745,height:500}]});
 const boards=materials.map((m,i)=>({...m,rowIds:['piece-'+i],edges:[],problems:i?[{id:'piece-'+i,detail:'Lateral ensayo',reasons:['Falta confirmar orientación']}]:[],blocker:null,edgeNotes:0,fileName:'QA-'+i+'.txt'}));
 if(${review})Object.assign(boards[0],{thicknessInList:false,edgeNotes:2,edgeReview:[{reason:'untyped',materialId:'106',name:'Pintura blanca',sides:2,pieces:[{id:'x',detail:'Lateral'},{id:'y',detail:'Lateral'}]}]});
 createRoot(document.getElementById('root')).render(<View result={{materials,trimMm:10,kerfMm:4,allowRotate:false}} boards={boards} busy={${busy}} exporting="" outsideCount={${outsideCount}} methodLabel="Experto" renderSettings={key=><p>Configuración de {key}</p>} onExport={board=>window.lastExport=board.key} onHighlight={id=>window.lastHighlight=id} onOpenMaterial={id=>window.lastMaterial=id}/>);`);
 const bundle=await build({entryPoints:[entry],bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',target:'chrome109',define:{'process.env.NODE_ENV':'"production"'}});
 await page.setContent('<html lang="es"><head><title>Planos Santo · Ensayo sintético</title></head><body><main id="root" class="workshop-panel"></main></body></html>');
 await page.addStyleTag({content:'body{font-family:Arial,sans-serif;color:#242437;background:#f6f5f2;margin:24px}button{font:inherit}'+await readFile('sketchup_offline/ui/workshop.css','utf8')});
 await page.addScriptTag({content:bundle.outputFiles[0].text});
}
test('materiales: teclado abre solo un detalle, exporta, vuelve al foco y permite revisar bloqueos',async({page},info)=>{
 await mount(page,info.outputDir);const first=page.getByRole('button',{name:/^Roble de ensayo · 18 mm/});
 await expect(page.getByRole('img')).toHaveCount(0);await expect(page.getByText('TXT listo',{exact:true})).toBeVisible();await expect(page.getByText('TXT bloqueado',{exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('despues-resumen-SINTETICO.png'),fullPage:true});
 await first.focus();await page.keyboard.press('Enter');const back=page.getByRole('button',{name:'Volver a materiales',exact:false});await expect(back).toBeFocused();
 await expect(page.getByRole('region',{name:'Roble de ensayo · 18 mm',exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'Blanco de ensayo · 18 mm',exact:true})).toHaveCount(0);await expect(page.getByText('Configuración de mat-0')).toBeVisible();
 await page.getByRole('button',{name:'Exportar TXT de Roble de ensayo · 18 mm'}).click();expect(await page.evaluate(()=>(window as unknown as {lastExport:string}).lastExport)).toBe('mat-0');
 await page.screenshot({path:info.outputPath('despues-detalle-SINTETICO.png'),fullPage:true});
 await back.click();await expect(first).toBeFocused();await page.getByRole('button',{name:/^Blanco de ensayo · 18 mm/}).click();await expect(page.getByRole('button',{name:'Exportar TXT de Blanco de ensayo · 18 mm'})).toBeDisabled();
 await page.getByRole('button',{name:/^Ver en el modelo Lateral ensayo/}).click();expect(await page.evaluate(()=>(window as unknown as {lastHighlight:string}).lastHighlight)).toBe('piece-1');
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(violations).toEqual([]);
});
// FUN-14 / UX-21 (0.8.42): «1 placa» y «1 pieza» en singular; la tarjeta y «Ver en el modelo» se nombran con su texto visible.
test('tarjetas: singular y plural en placas y piezas, y nombres accesibles que empiezan con el texto visible',async({page},info)=>{
 await mount(page,info.outputDir,false,false,0,true);
 const metrics=(name:RegExp)=>page.getByRole('button',{name}).locator('.workshop-material-metrics>span');
 await expect(metrics(/^Roble de ensayo · 18 mm/).nth(0)).toHaveText(/^2\s*placas$/);await expect(metrics(/^Roble de ensayo · 18 mm/).nth(1)).toHaveText(/^2\s*piezas$/);
 await expect(metrics(/^Blanco de ensayo · 18 mm/).nth(0)).toHaveText(/^1\s*placa$/);await expect(metrics(/^Blanco de ensayo · 18 mm/).nth(1)).toHaveText(/^1\s*pieza$/);
 const mismatch=async()=>(await new AxeBuilder({page}).withRules(['label-content-name-mismatch']).analyze()).violations;
 expect(await mismatch()).toEqual([]);
 await page.getByRole('button',{name:/^Blanco de ensayo · 18 mm/}).click();
 await expect(page.getByRole('button',{name:'Ver en el modelo: pieza A'})).toHaveText('Ver en el modelo');
 expect(await mismatch()).toEqual([]);
});
test('materiales: compacto sin desborde, validación pendiente impide exportar',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});await mount(page,info.outputDir,true);await expect(page.getByRole('status')).toHaveText('Actualizando medidas y validaciones…');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.getByRole('button',{name:/^Roble de ensayo · 18 mm/}).click();await expect(page.getByRole('button',{name:'Exportar TXT de Roble de ensayo · 18 mm'})).toBeDisabled();
});

test('materiales: motor bloqueado conserva diagnóstico y marca total parcial',async({page},info)=>{
 await mount(page,info.outputDir,false,true);await expect(page.locator('.workshop-project-totals dd').first()).toContainText(/1 \+ 1 pieza sin ubicar\s*Total parcial/);const card=page.getByRole('button',{name:/^Roble de ensayo · 18 mm/});await expect(card).toContainText('Revisar optimización');await expect(card).toContainText('El motor no pudo ubicar esta placa');await card.click();await expect(page.getByRole('list',{name:'Avisos de Roble de ensayo · 18 mm'})).toContainText('El motor no pudo ubicar esta placa');await expect(page.getByRole('img')).toHaveCount(0);
});

test('0.8.49: piezas sin ubicar, espesor fuera de la ficha y material pintado que no es canto, en tarjeta y detalle',async({page},info)=>{
 await mount(page,info.outputDir,false,false,0,false,true);
 await expect(page.locator('.workshop-project-totals dd').first()).toContainText('2 + 1 pieza sin ubicar');
 const card=page.getByRole('button',{name:/^Roble de ensayo · 18 mm/});await expect(card).toContainText('+ 1 pieza sin ubicar');await expect(card).toContainText('Espesor fuera de la ficha');await expect(page.getByRole('button',{name:/^Blanco de ensayo/})).not.toContainText('Espesor fuera');
 await card.click();const board=page.getByRole('region',{name:'Roble de ensayo · 18 mm',exact:true});
 await expect(board.locator('.workshop-board-figures dd').first()).toContainText('1 + 1 pieza sin ubicar');await expect(board.locator('.workshop-board-figures dd').nth(1)).toContainText('0,450 m² netos');
 await expect(board.getByRole('note')).toHaveText('Espesor fuera de la ficha');await expect(board.getByRole('button',{name:/^Exportar TXT/})).toBeEnabled();
 const notes=board.getByRole('list',{name:'Avisos de Roble de ensayo · 18 mm'});await expect(notes).toContainText('«Pintura blanca» está pintado en un canto, pero no es de tipo canto: 2 piezas (Lateral ×2).');
 await notes.getByRole('button',{name:'Abrir en Materiales Pintura blanca'}).click();expect(await page.evaluate(()=>(window as unknown as {lastMaterial:string}).lastMaterial)).toBe('106');
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(violations).toEqual([]);
});
test('materiales: piezas ajenas a las placas no quedan disimuladas en el total',async({page},info)=>{
 await mount(page,info.outputDir,false,false,3);await expect(page.getByText('Total parcial · hay piezas sin ubicar')).toBeVisible();await expect(page.getByText('3 piezas fuera del cálculo.',{exact:false})).toBeVisible();
});

test('buscar materiales y recorrer distribuciones muestra una placa completa por vez',async({page},info)=>{
 await mount(page,info.outputDir,false,false,0,true);
 await page.getByLabel('Buscar material o SKU').fill('inexistente');await expect(page.getByRole('status')).toContainText('No hay materiales');
 await page.getByRole('button',{name:'Limpiar búsqueda'}).click();await page.getByLabel('Buscar material o SKU').fill('QA-0');
 await expect(page.locator('.workshop-material-card')).toHaveCount(1);await page.getByRole('button',{name:/^Roble de ensayo · 18 mm/}).click();
 await expect(page.getByRole('img')).toHaveCount(1);await expect(page.getByRole('img')).toHaveAttribute('aria-label',/^Placa 1 de 2/);
 await expect(page.getByRole('button',{name:'Placa anterior'})).toBeDisabled();await page.getByRole('button',{name:'Placa siguiente'}).click();
 await expect(page.getByRole('img')).toHaveAttribute('aria-label',/^Placa 2 de 2/);await expect(page.getByRole('button',{name:'Placa siguiente'})).toBeDisabled();
 await page.getByRole('list',{name:'Placas de Roble de ensayo · 18 mm'}).getByRole('button',{name:/^Ver placa 1 de 2: aprovechamiento/}).click();await expect(page.getByRole('img')).toHaveAttribute('aria-label',/^Placa 1 de 2/);
 const diagram=await page.getByRole('img').boundingBox(),viewport=await page.locator('.workshop-diagram-viewport').boundingBox();expect(diagram!.height).toBeLessThanOrEqual(viewport!.height);
 await page.getByRole('button',{name:'Ver en el modelo: pieza A'}).click();expect(await page.evaluate(()=>(window as unknown as {lastHighlight:string}).lastHighlight)).toBe('piece-0');
});

test('visor: miniaturas de cada placa con su aprovechamiento, pieza resaltada entre diagrama y leyenda',async({page},info)=>{
 await page.setViewportSize({width:1366,height:800});await mount(page,info.outputDir,false,false,0,true);
 await page.getByRole('button',{name:/^Roble de ensayo · 18 mm/}).click();
 const thumbs=page.getByRole('list',{name:'Placas de Roble de ensayo · 18 mm'}).getByRole('button');
 await expect(thumbs).toHaveCount(2);await expect(thumbs.nth(0)).toHaveAttribute('aria-current','true');await expect(thumbs.nth(0)).toContainText('9%');
 await expect(thumbs.nth(1)).toHaveAccessibleName(/^Ver placa 2 de 2: aprovechamiento 8,9\s?%$/);
 await thumbs.nth(1).click();await expect(thumbs.nth(1)).toHaveAttribute('aria-current','true');await expect(page.getByRole('img')).toHaveAttribute('aria-label',/^Placa 2 de 2/);
 await expect(page.getByRole('button',{name:'Placa siguiente'})).toBeDisabled();
 // La pieza girada se marca con ↻ y su medida es la de la pieza (no la del lugar que ocupa).
 const piece=page.locator('.workshop-piece[data-key="A"]');await expect(piece).toContainText('A ↻');await expect(piece).toContainText('900 × 500');
 // Leyenda → diagrama: la letra resaltada queda marcada en la leyenda y en el diagrama.
 const key=page.getByRole('button',{name:'Resaltar pieza A'});await key.click();await expect(key).toHaveAttribute('aria-pressed','true');
 await expect(piece).toHaveClass(/is-active/);
 // Diagrama → leyenda: pasar el mouse por una pieza resalta su fila.
 await key.click();await expect(key).toHaveAttribute('aria-pressed','false');await page.mouse.move(0,0);await expect(piece).not.toHaveClass(/is-active/);
 await piece.hover();await expect(page.locator('.workshop-legend-list>li.is-active')).toHaveCount(1);await expect(page.locator('.workshop-legend-list>li.is-active')).toContainText('900 × 500 mm');
 await piece.click();await expect(key).toHaveAttribute('aria-pressed','true');
 // Mismo color en el diagrama y en la leyenda.
 const colors=await page.evaluate(()=>[getComputedStyle(document.querySelector('.workshop-piece[data-key="A"] rect')!).fill,getComputedStyle(document.querySelector('.workshop-swatch')!).backgroundColor]);expect(colors[0]).toBe(colors[1]);
 await page.getByRole('button',{name:'Ver en el modelo: pieza A'}).click();expect(await page.evaluate(()=>(window as unknown as {lastHighlight:string}).lastHighlight)).toBe('second');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 const {violations}=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(violations).toEqual([]);
 // Con una sola placa no hay miniaturas ni flechas: menos botones.
 await page.getByRole('button',{name:'Volver a materiales'}).click();await page.getByRole('button',{name:/^Blanco de ensayo · 18 mm/}).click();
 await expect(page.getByRole('list',{name:/^Placas de/})).toHaveCount(0);await expect(page.getByRole('button',{name:'Placa siguiente'})).toHaveCount(0);
});
