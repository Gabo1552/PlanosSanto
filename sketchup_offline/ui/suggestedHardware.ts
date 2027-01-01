// 0.9.3 «Cargar herrajes sugeridos»: fichas de fábrica para arrancar la biblioteca de Herrajes. Son datos públicos de catálogos y
// distribuidores (nombre, código y medidas), sin precios, fotos ni textos de esos sitios. Cada una dice de dónde salió (`source`) y, si el
// código o una medida no está en dos fuentes o en la página del fabricante, qué falta (`confirm`): se ve «A confirmar» en la ficha y en la
// tarjeta hasta que alguien lo borre de la descripción. Los nombres están escritos para que el cálculo de Herrajes los reconozca
// (tests/fichas-herrajes-093.test.ts, una por una): en los tiradores, el color y la distancia entre centros («cc»).
import {sameName} from './hardwareModel';
import {storedNotes} from './materialLibraryModel';

export const SUGGESTED_GROUPS=['Tiradores','Golas y perfiles','Bisagras','Correderas','Rieles de corredizas','Pistones','Soportes','LED'] as const;
export type SuggestedHardware={group:typeof SUGGESTED_GROUPS[number];name:string;sku:string;lengthMm?:number;/** Qué falta confirmar. */confirm?:string;/** Algo que hay que saber al pedirlo. */note?:string;source:string};
type Row=Omit<SuggestedHardware,'group'>;
const of=(group:SuggestedHardware['group'],...rows:Row[]):SuggestedHardware[]=>rows.map(row=>({group,...row}));
const bar=(sku:string,name:string,source:string,confirm?:string):Row=>({sku,name:`${name}, 3 m`,lengthMm:3000,source,...(confirm?{confirm}:{})});
const EH='euro-hard.com.ar',GE='grupoeurosa.com',NO_CODE='el código';

export const SUGGESTED_HARDWARE:readonly SuggestedHardware[]=[
  ...of('Tiradores',
    {sku:'CL40N',name:'Tirador Grupo Euro Class negro 40 mm, cc 25 mm',source:`${GE}, elherraje.com.ar`,confirm:'la distancia entre centros (otra tienda dice 50)'},
    {sku:'CL70N',name:'Tirador Grupo Euro Class negro 70 mm, cc 50 mm',source:`${GE}, elherraje.com.ar, Mercado Libre`},
    {sku:'CL148N',name:'Tirador Grupo Euro Class negro 148 mm, cc 128 mm',source:`${GE}, elherraje.com.ar`,confirm:'la distancia entre centros (una sola fuente, en otro color)'},
    {sku:'CL212N',name:'Tirador Grupo Euro Class negro 212 mm, cc 192 mm',source:`${GE}, mundocima.com.ar, Mercado Libre`},
    {sku:'ST148N',name:'Tirador Grupo Euro Stilus negro 148 mm, cc 128 mm',source:`${GE}, Mercado Libre`,confirm:'la distancia entre centros (una sola fuente)'},
    {sku:'CL40',name:'Tirador Grupo Euro Class aluminio 40 mm, cc 25 mm',source:`${GE}, elherraje.com.ar`,confirm:'la distancia entre centros (otra tienda dice 50)'},
    {sku:'CL70',name:'Tirador Grupo Euro Class aluminio 70 mm, cc 50 mm',source:`${GE}, elherraje.com.ar, mundocima.com.ar`},
    {sku:'SC116',name:'Tirador Grupo Euro Scala aluminio 116 mm, cc 96 mm',source:'cab.com.ar, mundocima.com.ar'},
    {sku:'SC148',name:'Tirador Grupo Euro Scala aluminio 148 mm, cc 128 mm',source:'herrajeslograsso.com.ar',confirm:'el código y las medidas (una sola fuente)'},
    {sku:'SC180',name:'Tirador Grupo Euro Scala aluminio 180 mm, cc 160 mm',source:'cab.com.ar, matfer.com.ar'},
    {sku:'SC212',name:'Tirador Grupo Euro Scala aluminio 212 mm, cc 192 mm',source:'herrajeslograsso.com.ar, mundocima.com.ar',confirm:'las medidas (una sola fuente)'}),
  ...of('Golas y perfiles',
    bar('GS','Perfil gola superior Grupo Euro GS aluminio, 71,8 × 26 mm',`${GE}, herracenter.com.ar, cab.com.ar`),
    bar('GSN','Perfil gola superior Grupo Euro GSN negro, 71,8 × 26 mm',`${GE}, herracenter.com.ar, cab.com.ar`),
    bar('GM','Perfil gola intermedia Grupo Euro GM aluminio, 73 × 26 mm',`${GE}, herrajeslograsso.com.ar, allsurherrajes.com.ar`,'el ancho (hay fuentes con 71,8 y 72,8)'),
    bar('GMN','Perfil gola intermedia Grupo Euro GMN negro, 73 × 26 mm','cab.com.ar, herracenter.com.ar, herrajeslograsso.com.ar','el ancho (hay fuentes con 71,8 y 72,8)'),
    bar('GSM','Perfil gola superior mini Grupo Euro GSM aluminio, 48 × 23 mm',`${GE}, Mercado Libre, herrajeslograsso.com.ar`,'la profundidad (otra fuente dice 24,4)'),
    bar('GMM','Perfil gola intermedia mini Grupo Euro GMM aluminio, 50 × 24,4 mm','Mercado Libre, eurogroupna.us'),
    bar('MC18','Perfil C Grupo Euro MC18 aluminio, placa 18, 37 × 21,2 mm',`${GE}, mocona.com.ar, Mercado Libre`),
    bar('MC18N','Perfil C Grupo Euro MC18N negro, placa 18, 37 × 21,2 mm','cab.com.ar, mundocima.com.ar, mocona.com.ar'),
    bar('MJ18','Perfil J Grupo Euro MJ18 aluminio, placa 18, 25,5 × 20,3 mm','herracenter.com.ar','el código y las medidas (una sola fuente)'),
    bar('MH18','Perfil H Grupo Euro MH18 aluminio, placa 18, 37 × 21 mm','cab.com.ar, bourlot.com, Mercado Libre','las medidas (una sola fuente)'),
    bar('EHPAJ18X10','Perfil J Eurohard aluminio, placa 18',EH),bar('EHPAJ18XN6','Perfil J Eurohard negro, placa 18',EH),bar('EHPAH18XN6','Perfil H Eurohard negro, placa 18',EH)),
  ...of('Bisagras',
    ...([['EH35C0SCB',0],['EH35C9SCB',9]] as const).map(([sku,codo]):Row=>({sku,name:`Bisagra Eurohard 35 mm codo ${codo}, cierre suave`,note:'La base (EH35SCP3D) se pide aparte.',source:'catálogo Eurohard, herraturrherrajes.com.ar'})),
    {sku:'EH35C17SCB',name:'Bisagra Eurohard 35 mm codo 18, cierre suave',note:'La base (EH35SCP3D) se pide aparte.',source:'catálogo Eurohard, herraturrherrajes.com.ar',confirm:'el codo (el catálogo dice 17 y las tiendas, 18)'},
    {sku:'EHB35C0E',name:'Bisagra Eurohard 35 mm codo 0',source:`${EH}, catálogo Eurohard`,confirm:'que sea de cierre común'},
    {sku:'EHB35C9',name:'Bisagra Eurohard 35 mm codo 9',source:'catálogos Eurohard 2020 y 2022',confirm:'que sea de cierre común'},
    {sku:'EHB35C16',name:'Bisagra Eurohard 35 mm codo 18',source:'catálogo Eurohard 2022',confirm:'el codo (una tienda dice 16) y que sea de cierre común'}),
  ...of('Correderas',
    {sku:'',name:'Corredera telescópica Eurohard cierre suave 300 mm',lengthMm:300,source:'herraturrherrajes.com.ar, Mercado Libre',confirm:NO_CODE},
    ...([['EHCTSC350B',350],['EHCTSC400B',400],['EHCTSC500B',500]] as const).map(([sku,mm]):Row=>({sku,name:`Corredera telescópica Eurohard cierre suave ${mm} mm`,lengthMm:mm,source:'herraturrherrajes.com.ar',confirm:'el código (una sola fuente; la letra final cambia según el acabado)'})),
    {sku:'EHCTSC450N',name:'Corredera telescópica Eurohard cierre suave 450 mm',lengthMm:450,source:'herraturrherrajes.com.ar',confirm:'el código (una sola fuente; la letra final cambia según el acabado)'},
    ...([[300,'herraturrherrajes.com.ar'],[350,'allsurherrajes.com.ar'],[400,'herraturrherrajes.com.ar']] as const).map(([mm,source]):Row=>({sku:`EHG0ET3D${mm}`,name:`Corredera oculta Eurohard cierre suave ${mm} mm`,lengthMm:mm,source,confirm:'el código (una sola fuente; hay otra versión sin «3D»)'})),
    {sku:'',name:'Corredera oculta Eurohard cierre suave 450 mm',lengthMm:450,source:'herrajessanmartin.com',confirm:NO_CODE}),
  ...of('Rieles de corredizas',
    ...(['superior','inferior'] as const).map(place=>bar('',`Riel ${place} placard Grupo Euro GE52`,'cab.com.ar, matfer.com.ar, bourlot.com','el código suelto: se vende en el kit GE52 de 3 m, para dos hojas')),
    ...(['superior','inferior'] as const).map(place=>bar('',`Riel ${place} placard Eurohard aluminio`,`${EH}, cab.com.ar`,'el código suelto: el par se vende como EHPAKSIP3')),
    // El mismo perfil va arriba y abajo.
    bar('','Riel oficina Grupo Euro Office aluminio','Mercado Libre, herracenter.com.ar','el código (una tienda lo llama GO) y las medidas')),
  ...of('Pistones',...[60,80,100,120,150].map((force):Row=>({sku:`EHG${force}N`,name:`Pistón a gas Eurohard ${force} N`,source:`${EH}, catálogo Eurohard 2022`}))),
  ...of('Soportes',
    {sku:'EHSO56NQ',name:'Soporte de estante Eurohard Ø5/6 mm niquelado',source:EH,confirm:'cuál de los dos diámetros va en el lateral'},
    {sku:'EHSO57GL',name:'Soporte de estante Eurohard Ø5/7 mm zincado',source:EH,confirm:'cuál de los dos diámetros va en el lateral'}),
  ...of('LED',
    bar('PLC','Perfil LED de aplicar Grupo Euro PLC aluminio, 19,6 × 8,5 mm',`${GE}, herrajeslograsso.com.ar, cab.com.ar`,'el alto (otra tienda dice 7,4)'),
    bar('PLCN','Perfil LED de aplicar Grupo Euro PLCN negro, 19,6 × 8,5 mm','cab.com.ar, herrajeslograsso.com.ar','el alto (otra tienda dice 7,4)'),
    bar('PLE','Perfil LED de embutir Grupo Euro PLE aluminio, 23,3 × 6,4 mm',`${GE}, herracenter.com.ar, mocona.com.ar`,'el alto (una sola fuente)'),
    bar('PLEN','Perfil LED de embutir Grupo Euro PLEN negro, 23,3 × 6,4 mm',`${GE}, herracenter.com.ar, mocona.com.ar`,'el alto (una sola fuente)'),
    {sku:'',name:'Tapa para perfil LED Grupo Euro PLC',source:GE,confirm:NO_CODE},
    {sku:'',name:'Grampa para perfil LED Grupo Euro PLC',source:GE,confirm:NO_CODE},
    {sku:'',name:'Tira LED Macroled 12 V, 12 W/m, rollo de 5 m',lengthMm:5000,source:'electromilberg.com.ar, electricaleloir.com.ar',confirm:'el código, que cambia según la luz y la protección'},
    {sku:'',name:'Fuente LED Macroled 12 V, 60 W',source:'tiendanealight.com.ar, dinamicanrg.com.ar',confirm:NO_CODE},
    {sku:'',name:'Fuente LED Macroled 12 V, 100 W',source:'dinamicanrg.com.ar',confirm:NO_CODE},
    {sku:'',name:'Fuente LED Macroled 12 V, 150 W',source:'dinamicanrg.com.ar',confirm:NO_CODE}),
];

const CONFIRM='A confirmar: ';
/** La descripción de la ficha: qué falta confirmar, lo que hay que saber y de dónde salió. */
export const suggestedNotes=({confirm,note,source}:SuggestedHardware)=>storedNotes([confirm&&`${CONFIRM}${confirm}.`,note,`Fuente: ${source}.`].filter(Boolean).join('\n'));
/** La ficha todavía dice «A confirmar»: se saca borrándolo de la descripción. */
export const needsConfirm=(item:{kind:string;notes?:string})=>item.kind==='hardware'&&!!item.notes?.includes(CONFIRM.trim());
/** 0.9.4: «A confirmar: el código», en corto, para la lista de compra; null si la ficha no lo dice. */
export function confirmText(item?:{kind:string;notes?:string}):string|null{
  const said=item&&needsConfirm(item)&&new RegExp(`${CONFIRM.trim()}([^\\n\\u2028]*)`).exec(item.notes!);if(!said)return null;
  const what=said[1].replace(/\s*\([^)]*\)/g,'').replace(/[:;].*$/,'').replace(/[\s.]+$/,'').trim();
  return what?`${CONFIRM}${what}`:'A confirmar';
}
type Have={name:string;sku?:string|null;kind:string};
/** Ya está en la biblioteca: el mismo código o el mismo nombre. */
export const inLibrary=(row:Pick<SuggestedHardware,'name'|'sku'>,items:readonly Have[])=>items.some(item=>sameName(item.name)===sameName(row.name)||(!!row.sku&&item.kind==='hardware'&&sameName(item.sku||'')===sameName(row.sku)));
/** Lo que se manda a guardar: solo lo que falta, sin precio. */
export const suggestedRows=(rows:readonly SuggestedHardware[],items:readonly Have[])=>rows.filter(row=>!inLibrary(row,items)).map(row=>({name:row.name,sku:row.sku,lengthMm:row.lengthMm??null,notes:suggestedNotes(row)}));
