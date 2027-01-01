// 0.9.4 · Qué herraje nombra un texto, sin las medidas de los muebles: lo usa también la ficha de la biblioteca, que va en la paleta de Pintar
// (hardwareModel.ts trae three). Salió de hardwareModel.ts y led.ts sin cambios.
import {barName,railName,type LongKind} from './bars';
const fold=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
// Lo que va con un herraje y no es el herraje: «Tornillo para bisagra», «Base bisagra», «Soporte de corredera» (0.8.53:
// el mismo filtro para bisagras, correderas y tiradores). Solo cuenta si está antes: «Bisagra con base» es una bisagra.
const ACCESSORY=/(?<![a-z0-9])(?:para|p\/|tornillos?|soportes?|topes?|tapas?|bases?|placas?|calzas?|cubre[a-z]*|embellecedor(?:es)?|plantillas?|mechas?|tarugos?|fijacion(?:es)?|adaptador(?:es)?|separador(?:es)?|suplementos?)(?![a-z0-9])/;
/** El texto nombra este herraje, no un accesorio suyo. */
export const names=(text:string,noun:RegExp)=>{const match=noun.exec(text);return !!match&&!ACCESSORY.test(text.slice(0,match.index));};
// Una corredera por su nombre («Corredera telescópica 450», «Par de correderas»), no un sistema corredizo («Corredera para
// puerta»). 0.8.53: también «Guía telescópica», «Riel telescópico» o «Guía para cajón»; «guía» sola puede ser otra cosa
// («Guía de corte», «Guía inferior de placard»).
const RUNNER=/(?<![a-z0-9])correderas?(?![a-z0-9])/,RUNNER_OTHER=/(?<![a-z0-9])puertas?(?![a-z0-9])/;
const GUIDE=/(?<![a-z0-9])(?:guias?|riel(?:es)?)(?:(?:\s+(?!para(?![a-z0-9])|p\/|de(?![a-z0-9]))[^\s]+){0,2}\s+(?:telescopic|ocult)[oa]s?|\s+(?:(?:de|para|p\/)\s*)?caj(?:on(?:es)?)?)(?![a-z0-9])/,GUIDE_OTHER=/(?<![a-z0-9])(?:puertas?|placard(?:es)?|corrediz[oa]s?|cortinas?|barral(?:es)?|mesas?|corte|perforacion)(?![a-z0-9])/;
export function runnerName(name:string):boolean{
  const text=fold(name);
  return (names(text,RUNNER)&&!RUNNER_OTHER.test(text))||(names(text,GUIDE)&&!GUIDE_OTHER.test(text));
}
export type LedPart='profile'|'tape'|'cap'|'clip'|'power';
const NOUNS:readonly (readonly [LedPart,string])[]=[['profile','perfil(?:es)?'],['tape','tiras?|cintas?'],['cap','tapas?|tapitas?|terminal(?:es)?'],['clip','clips?|grampas?|grapas?|fijacion(?:es)?|soportes?'],['power','fuentes?|transformador(?:es)?|drivers?']];
/** Qué parte de un LED es una ficha: la primera que nombra («Tapa para perfil LED» es una tapa). */
export function ledFicha(item:{name:string;kind:string},part:LedPart):boolean{
  const text=fold(item.name);if(item.kind!=='hardware'||!/(?<![a-z0-9])leds?(?![a-z0-9])/.test(text))return false;
  if(part==='profile')return barName(item.name)==='Perfil LED';
  const found=NOUNS.map(([own,words])=>({own,at:new RegExp(`(?<![a-z0-9])(?:${words})(?![a-z0-9])`).exec(text)?.index??Infinity})).sort((a,b)=>a.at-b.at)[0];
  // Lo que va antes puede decir que es otra cosa: «Conector para tira LED».
  return found.own===part&&found.at<Infinity&&!/(?<![a-z0-9])(?:conector(?:es)?|cables?|control(?:es|ador|adora)?|sensor(?:es)?|para)(?![a-z0-9])/.test(text.slice(0,found.at));
}
/** 0.9.4: un herraje que se pide por su largo, por su nombre; null si no lleva. */
export const lengthKind=(name:string):LongKind|null=>runnerName(name)?'runner':barName(name)||railName(name)?'bar':ledFicha({name,kind:'hardware'},'tape')?'tape':null;
