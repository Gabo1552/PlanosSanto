import { test,expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { mkdir,writeFile } from 'node:fs/promises';
import type { Project } from '../../lib/model';
import { execFileSync } from 'node:child_process';

test('edita piezas/notas, conserva anclas, reabre y exporta dos hojas A4 legibles',async({page,request})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('button',{name:'Elegir archivo',exact:true})).toBeVisible();
  const created=page.waitForResponse(r=>r.url().endsWith('/api/projects')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Explorar proyecto DEMO'}).click();
  const project=await (await created).json() as Project;
  await expect(page.getByText('DEMO · DATOS SINTÉTICOS')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(6);
  await expect(page.locator('[data-label]')).toHaveCount(6);
  const frontPoints=await page.locator('[data-piece]').first().getAttribute('points');
  // Guide views (0.8.20): the interior looks from the same front; the demo module has no doors or fronts to hide.
  // 0.8.47: one selector, interior by default; with both views the button turns the drawing to the other one.
  await expect(page.getByRole('radio',{name:'Interior',exact:true})).toHaveAttribute('aria-checked','true');
  await page.getByRole('radio',{name:'Exterior + interior',exact:true}).click();
  await page.getByRole('button',{name:'Ver interior',exact:true}).click();
  expect(await page.locator('[data-piece]').first().getAttribute('points')).toBe(frontPoints);
  await expect(page.locator('[data-label]')).toHaveCount(6);
  await page.getByRole('button',{name:'Ver exterior',exact:true}).click();
  expect(await page.locator('[data-piece]').first().getAttribute('points')).toBe(frontPoints);
  await page.getByRole('textbox',{name:'Nombre P01',exact:true}).fill('Costado marcado – prueba');
  await expect(page.locator('tbody tr').first()).toContainText('700');
  await page.getByRole('button',{name:'Agregar nota a P01'}).click();
  await page.getByRole('textbox',{name:'Comentario',exact:true}).fill('Usar tarugos de 8 mm. No perforar de lado a lado.');
  // Pick a surface point to record an actual local 3D anchor.
  const poly=page.locator('[data-piece="m-lateral-izq"]').first();
  const polyCenter=await poly.evaluate(el=>{const box=(el as unknown as SVGGraphicsElement).getBBox();const p=(el as unknown as SVGElement).ownerSVGElement!.createSVGPoint();p.x=box.x+box.width/2;p.y=box.y+box.height/2;const q=p.matrixTransform((el as unknown as SVGGraphicsElement).getScreenCTM()!);return {x:q.x,y:q.y};});
  await page.mouse.click(polyCenter.x,polyCenter.y);
  if(await page.getByRole('button',{name:'Cancelar',exact:true}).count())await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  await page.getByRole('button',{name:'Guardar ahora'}).click();
  await expect(page.getByRole('status',{name:''}).filter({hasText:'Guardado'})).toBeVisible();
  let stored=await (await request.get(`/api/projects/${project.id}`)).json() as Project;
  expect(stored.furniture[0].notes).toHaveLength(1);
  const note=stored.furniture[0].notes[0];
  expect(note.text).toContain('tarugos');
  const before=await page.locator(`[data-note="${note.id}"] > path`).getAttribute('d');
  await page.getByLabel('Zoom',{exact:true}).fill('0.9');
  await expect(page.locator(`[data-note="${note.id}"] > path`)).not.toHaveAttribute('d',before!);
  const card=page.getByTestId('note-box'),rect=await card.boundingBox();
  expect(rect).not.toBeNull();
  await page.mouse.move(rect!.x+40,rect!.y+15);await page.mouse.down();await page.mouse.move(rect!.x+30,rect!.y+55,{steps:6});await page.mouse.up();
  await page.getByRole('button',{name:'Guardar ahora'}).click();
  await expect(page.getByRole('status').filter({hasText:'Guardado'})).toBeVisible();
  stored=await (await request.get(`/api/projects/${project.id}`)).json() as Project;
  expect(stored.furniture[0].notes[0].position).not.toEqual(note.position);
  expect(stored.furniture[0].notes[0].anchor).toEqual(note.anchor);
  await page.reload();await page.getByLabel('Proyectos guardados').selectOption(project.id);
  await expect(page.getByRole('textbox',{name:'Nombre P01',exact:true})).toHaveValue('Costado marcado – prueba');
  await expect(page.getByTestId('note-box')).toContainText('tarugos');
  await page.locator('.note-list-item').first().click();
  await page.getByRole('button',{name:'Cambiar anclaje a una pieza'}).click();
  await page.getByRole('button',{name:'Seleccionar P02',exact:true}).click();
  await page.getByRole('button',{name:'Guardar ahora'}).click();
  await expect(page.getByRole('status').filter({hasText:'Guardado'})).toBeVisible();
  stored=await (await request.get(`/api/projects/${project.id}`)).json() as Project;
  expect(stored.furniture[0].notes[0].pieceId).toBe('m-lateral-der');
  const downloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportar PDF A4'}).click();
  const download=await downloadPromise;
  await mkdir('artifacts',{recursive:true});await download.saveAs('artifacts/demo-armado-A4.pdf');
  const {readFile}=await import('node:fs/promises');const bytes=await readFile('artifacts/demo-armado-A4.pdf');
  const pdf=await PDFDocument.load(bytes);expect(pdf.getPageCount()).toBe(2);
  for(const sheet of pdf.getPages()){expect(sheet.getWidth()/72*25.4).toBeCloseTo(297,6);expect(sheet.getHeight()/72*25.4).toBeCloseTo(210,6);}
  const extracted=execFileSync('pdftotext',['-layout','artifacts/demo-armado-A4.pdf','-'],{encoding:'utf8'});
  expect(extracted).toContain('Costado marcado');expect(extracted).toContain('tarugos');expect(extracted).toContain('P06');expect(extracted).toContain('Travesaño');
  expect(extracted.split('\f').filter(s=>s.trim()).length).toBe(2);
  // Verify print text/geometry at actual PDF layout dimensions, not only a successful request.
  await page.goto(`/print/${project.id}`);await page.emulateMedia({media:'print'});
  await expect(page.locator('.sheet')).toHaveCount(2);
  await expect(page.locator('.sheet').first().locator('.diagram')).toHaveCount(2);
  await expect(page.locator('.sheet').first().locator('[data-label]')).toHaveCount(12);
  // 0.8.31: the three totals print once, in the exterior; piece cotas are hidden by default, so the interior has none.
  await expect(page.locator('.sheet').first().locator('[data-view=front] [data-total]')).toHaveCount(3);
  await expect(page.locator('.sheet').first().locator('[data-view=back] [data-dimension]')).toHaveCount(0);
  await expect(page.locator('.sheet').first()).toContainText('Costado marcado – prueba');
  await expect(page.locator('.sheet').first().locator('.print-instructions')).toContainText('tarugos');
  const textMetrics=await page.locator('[data-note-marker] text').evaluateAll(nodes=>nodes.map(n=>{const el=n as SVGGraphicsElement,m=el.getScreenCTM()!;return {size:parseFloat(getComputedStyle(n).fontSize)*Math.hypot(m.a,m.b)*72/96,bounds:el.getBBox().width};}));
  expect(textMetrics.length).toBe(2);expect(textMetrics.every(m=>m.size>=7&&m.bounds<=190)).toBe(true);
  const point=await page.locator('.sheet').first().boundingBox();
  await page.setViewportSize({width:1650,height:1200});await page.screenshot({path:'artifacts/print-A4.png',fullPage:true});
  expect(point!.width).toBeCloseTo(297/25.4*96,0);
  await page.goto('/');await page.getByLabel('Proyectos guardados').selectOption(project.id);
  await page.getByText('Usar tarugos de 8 mm. No perforar de lado a lado.',{exact:true}).first().click();
  await page.getByRole('button',{name:'Eliminar nota',exact:true}).click();
  await expect(page.getByTestId('note-box')).toHaveCount(0);
  await page.getByRole('button',{name:'Guardar ahora'}).click();
  await expect(page.getByRole('status').filter({hasText:'Guardado'})).toBeVisible();
  const reopened=await (await request.get(`/api/projects/${project.id}`)).json() as Project;
  expect(reopened.furniture[0].notes).toHaveLength(0);
  await page.screenshot({path:'artifacts/editor.png',fullPage:true});
  await writeFile('artifacts/e2e-project.json',JSON.stringify(stored,null,2));
  expect(errors).toEqual([]);
});

test('rechaza subida sin lector SDK, ediciones de medidas y origen externo',async({request,page})=>{
  const response=await request.post('/api/import',{multipart:{file:{name:'probe.skp',mimeType:'application/octet-stream',buffer:Buffer.from('test-only-not-a-real-skp')}}});
  expect(response.status()).toBe(503);expect((await response.json()).error).toContain('SDK');
  const wrong=await request.post('/api/import',{multipart:{file:{name:'probe.exe',mimeType:'application/octet-stream',buffer:Buffer.from('test')}}});expect(wrong.status()).toBe(415);
  const cross=await request.post('/api/projects',{headers:{origin:'https://external.example'}});expect(cross.status()).toBe(403);
  const p=await (await request.post('/api/projects')).json() as Project;
  const edit={revision:0,furniture:p.furniture.map(f=>({...f,pieces:f.pieces.map(piece=>({...piece,dimensions:[1,1,1]}))}))};
  const result=await request.put(`/api/projects/${p.id}`,{data:edit});expect(result.ok()).toBe(true);
  const saved=await result.json() as Project;expect(saved.furniture[0].pieces[0].dimensions).toEqual([700,450,18]);
  const stale=await request.put(`/api/projects/${p.id}`,{data:edit});expect(stale.status()).toBe(409);
  const bad=await request.get('/api/projects/not-a-uuid');expect(bad.status()).toBe(400);
  await page.setViewportSize({width:390,height:844});await page.goto('/');await page.getByLabel('Proyectos guardados').selectOption(p.id);
  await expect(page.getByRole('heading',{name:'Notas de armado',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('bloquea PDF con leyenda excesiva en vez de perder contenido',async({request})=>{
  const p=await (await request.post('/api/projects')).json() as Project;
  p.furniture[0].notes=Array.from({length:10},(_,i)=>({id:crypto.randomUUID(),pieceId:p.furniture[0].pieces[0].id,anchor:[0,0,0] as [number,number,number],position:[718,32+i*40] as [number,number],text:'Nota larga que no debe desaparecer del PDF ni quedar cortada al imprimir la guía de armado. '.repeat(5).slice(0,200)}));
  expect((await request.put(`/api/projects/${p.id}`,{data:{revision:p.revision,furniture:p.furniture}})).ok()).toBe(true);
  const pdf=await request.get(`/api/pdf/${p.id}`);expect(pdf.status()).toBe(422);expect((await pdf.json()).error).toMatch(/notas y observaciones/);
});
