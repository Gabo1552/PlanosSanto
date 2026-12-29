import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {createA4Demo} from '../lib/a4Demo';
import {createDemo} from '../lib/demo';
import {labelEnd,placeCallouts} from '../lib/callouts';
import {segmentHitsRect} from '../lib/dimensions';
import {sheetEntries,sheetLegend} from '../lib/sheet';
import {composeA4,createOfflinePdf,metricFont} from '../sketchup_offline/ui/pdf';

// 0.8.63 · pulido de Planos A4 y hojas.
const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');

describe('línea de cada código',()=>{
 const box={x:100,y:100,w:46,h:24};
 it('termina en el lado de la etiqueta que mira a la pieza',()=>{
  expect(labelEnd(box,{x:300,y:40})).toEqual({x:146,y:112});expect(labelEnd(box,{x:20,y:200})).toEqual({x:100,y:112});
  expect(labelEnd(box,{x:120,y:10})).toEqual({x:123,y:100});expect(labelEnd(box,{x:120,y:300})).toEqual({x:123,y:124});
 });
 it('no pasa por detrás de otro código de la misma columna',()=>{
  const items=Array.from({length:8},(_,i)=>({key:`P${i}`,width:i%3?46:70,spots:[{pieceId:`${i}`,point:{x:300+i*30,y:360-i*9}}]}));
  const placed=placeCallouts(items,{x:200,y:60,w:300,h:340},{width:700,height:480},{rects:[],marks:[]})!;expect(placed).toHaveLength(8);
  for(const a of placed)for(const b of placed)if(a!==b)expect(segmentHitsRect(labelEnd(a.rect,a.anchor),a.anchor,b.rect,0),`${a.key} sobre ${b.key}`).toBe(false);
 });
});

describe('leyenda de la hoja',()=>{
 const withNotes=()=>{const project=createDemo(),f=project.furniture[0];f.pieces[1].warnings=['Revisar veta.'];
  f.notes=[{id:'n',pieceId:f.pieces[0].id,anchor:[0,0,0],position:[100,100],text:'Atornillar'}];
  f.presentation={guide:{mode:'interior',hiddenPieceIds:[],sharedCamera:true,observations:'Pegar con cola'}};return project;};
 it('lo que escribió el taller va primero y aparte de lo automático',()=>{
  const f=withNotes().furniture[0],{own,auto}=sheetLegend(f);
  expect(own).toEqual([`1 · ${f.pieces[0].code} · Atornillar`,'Pegar con cola']);expect(auto.join(' ')).toContain('Revisar veta.');expect(sheetEntries(f)).toEqual([...own,...auto]);
 });
 it('la hoja separa cuántos renglones son del taller',()=>{
  const project=withNotes(),composed=composeA4(project,project.furniture[0],{regular:metricFont(regular),mono:metricFont(mono)});
  expect(composed.legendLines.slice(0,composed.legendOwn)).toEqual([expect.stringMatching(/^1 · P01 · Atornillar/),'Pegar con cola']);expect(composed.legendLines.length).toBeGreaterThan(composed.legendOwn);
 });
 it('el código compartido se explica corto y el listado se llama igual en todas las hojas',async()=>{
  // Los códigos a la vista: solo entonces hay algo que explicar.
  const project=createA4Demo();project.furniture[0].presentation!.hideIds=false;
  const text=execFileSync('pdftotext',['-raw','-','-'],{input:await createOfflinePdf(project,regular,mono),encoding:'utf8'}).replace(/\s+/g,' ');
  expect(text).toContain('Mismo código: piezas iguales.');expect(text).not.toMatch(/instancias visibles|LISTADO COMPLETO|Observaciones de armado:/);expect(text).toContain('LISTADO DE PIEZAS');
 });
});
