import {beforeEach,describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {ZOOM_STEPS,zoomCss} from '../scripts/zoom-css.mjs';
import {nextZoom,TEXT_ZOOMS,validZoom,zoomForKey} from '../sketchup_offline/ui/textZoom';
import {chosenSummary,savedList,saveList} from '../sketchup_offline/ui/furnitureListPrefs';

vi.hoisted(()=>{(globalThis as {window?:unknown}).window??={};}); // bridge.ts se cuelga de window al cargar
// 0.9.3 · Tamaño de letra y lista de muebles desplegable: la parte que no necesita ventana.
const css=zoomCss as (text:string)=>string;
describe('tamaño de letra',()=>{
  it('sube y baja por los pasos y se queda en los topes',()=>{
    expect(TEXT_ZOOMS).toEqual([100,110,125,140,160]);expect(ZOOM_STEPS).toEqual(TEXT_ZOOMS.slice(1));
    expect(nextZoom(100,1)).toBe(110);expect(nextZoom(125,-1)).toBe(110);expect(nextZoom(160,1)).toBe(160);expect(nextZoom(100,-1)).toBe(100);
  });
  it('no acepta otro tamaño ni la falta de uno',()=>{for(const value of [null,undefined,'',0,90,130,'x',NaN,{}])expect(validZoom(value)).toBeUndefined();expect(validZoom('125')).toBe(125);});
  it('Ruby y la ventana usan los mismos pasos',()=>{
    const ruby=readFileSync('sketchup_offline/smart_paint_tool.rb','utf8');expect(/TEXT_ZOOMS=\[([\d,]+)\]/.exec(ruby)![1].split(',').map(Number)).toEqual([...TEXT_ZOOMS]);
  });
  it('Ctrl +, Ctrl − y Ctrl 0; sin Ctrl o con AltGr se escribe',()=>{
    const key=(key:string,more={})=>zoomForKey({key,ctrlKey:true,altKey:false,...more},125);
    expect(key('+')).toBe(140);expect(key('=')).toBe(140);expect(key('-')).toBe(110);expect(key('0')).toBe(100);
    expect(key('+',{ctrlKey:false})).toBeUndefined();expect(key('+',{altKey:true})).toBeUndefined();expect(key('s')).toBeUndefined();
  });
});
describe('hoja de estilo con tamaño de letra',()=>{
  it('divide vh y vw, y no toca nombres parecidos',()=>{
    expect(css('.a{height:calc(100vh - 20px);width:50vw}')).toBe('.a{height:calc(calc(100vh / var(--ui-zoom,1)) - 20px);width:calc(50vw / var(--ui-zoom,1))}');
    expect(css('.x50vh{color:red}')).toBe('.x50vh{color:red}');
  });
  it('cada @media por ancho queda para 100 % y suma una por tamaño, sin cambiar la especificidad',()=>{
    const out=css('@media(max-width:1000px){.a,.b{color:red}}');
    expect(out).toContain('@media(max-width:1000px){:where(html:not([data-ui-zoom])) .a,:where(html:not([data-ui-zoom])) .b{color:red}}');
    expect(out).toContain('@media(max-width:1600px){:where(html[data-ui-zoom="160"]) .a,:where(html[data-ui-zoom="160"]) .b{color:red}}');
    expect(out.match(/@media/g)).toHaveLength(1+ZOOM_STEPS.length);
  });
  it('un par max-width:700 / min-width:701 no deja anchos sin regla',()=>{expect(css('@media(min-width:701px){.a{color:red}}')).toContain('@media(min-width:1120.01px)');});
  it('lo que no depende del ancho y lo raro pasan igual',()=>{
    for(const text of ['@media print{.a{color:red}}','@media(prefers-reduced-motion:reduce){.a{color:red}}','@font-face{font-family:A;src:url(data:x;y)}','@keyframes k{0%{opacity:0}to{opacity:1}}','.a:after{content:"}"}'])expect(css(text)).toBe(text);
    expect(()=>css('@media(max-width:9px){@keyframes k{to{opacity:1}}}')).toThrow();
  });
});
describe('lista de muebles desplegable',()=>{
  beforeEach(()=>{const kept=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(key:string)=>kept.get(key)??null,setItem:(key:string,value:string)=>{kept.set(key,value);}});});
  it('sin guía arranca abierta y con guía cerrada; cada una se recuerda aparte',()=>{
    expect([savedList('start'),savedList('guide')]).toEqual([true,false]);
    saveList('guide',true);expect([savedList('start'),savedList('guide')]).toEqual([true,true]);
    saveList('start',false);expect([savedList('start'),savedList('guide')]).toEqual([false,true]);
  });
  it('un dato guardado ilegible vale como nada',()=>{for(const bad of ['{','null','[]','{"guide":"si"}']){localStorage.setItem('planos-santo.furniture-list.v1',bad);expect(savedList('guide')).toBe(false);expect(savedList('start')).toBe(true);}});
  it('dice cuál está elegido y cuántos más',()=>{
    expect(chosenSummary([])).toEqual({name:'Ningún mueble elegido',more:''});expect(chosenSummary(['Bajo'])).toEqual({name:'Bajo',more:''});expect(chosenSummary(['Bajo','Alto','Torre'])).toEqual({name:'Bajo',more:'y 2 más'});
  });
});
