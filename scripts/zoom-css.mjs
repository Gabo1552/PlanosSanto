// 0.9.3 · «Tamaño de letra»: la ventana se agranda con `zoom` en la raíz (ui/textZoom.ts). Con `zoom`, `vh` y `vw` crecen
// también (100vh a 125 % es más alto que la ventana) y las `@media` siguen mirando la ventana sin agrandar (a 160 % una
// ventana de 900 px tiene lugar para 562). Se corrige en la hoja ya compilada, así ninguna hoja de estilo tiene que saberlo:
// - `50vh` pasa a `calc(50vh / var(--ui-zoom,1))`;
// - cada `@media` por ancho o alto queda como está para 100 % y suma una copia por tamaño, con los píxeles multiplicados.
// Las copias van detrás de `:where(html[data-ui-zoom="125"])`: especificidad cero y el mismo orden, nada más cambia.
export const ZOOM_STEPS=[110,125,140,160];
const round=value=>Math.round(value*1000)/1000;

/** Hasta dónde llega lo que empieza en `at`: salta cadenas, comentarios y paréntesis. Devuelve el índice de uno de `stops`. */
function scan(css,at,stops){
  let depth=0;
  for(let i=at;i<css.length;i++){
    const c=css[i];
    if(c==='\\'){i++;continue;}
    if(c==='/'&&css[i+1]==='*'){const end=css.indexOf('*/',i+2);if(end<0)return css.length;i=end+1;continue;}
    if(c==='"'||c==="'"){for(i++;i<css.length&&css[i]!==c;i++)if(css[i]==='\\')i++;continue;}
    if(c==='('||c==='[')depth++;else if(c===')'||c===']')depth--;
    else if(depth<=0&&stops.includes(c))return i;
  }
  return css.length;
}
function blockEnd(css,open){
  for(let i=open+1,depth=1;i<css.length;i++){
    i=scan(css,i,'{}');
    if(css[i]==='{')depth++;else if(css[i]==='}'&&!--depth)return i;
  }
  throw new Error('Hoja de estilo con llaves sin cerrar.');
}
function selectors(text){
  const list=[];for(let at=0;at<=text.length;){const end=scan(text,at,',');list.push(text.slice(at,end).trim());at=end+1;}
  return list.filter(Boolean);
}
const viewport=body=>body.replace(/(^|[\s:,(+*/-])(\d*\.?\d+)(vh|vw)\b/g,(_all,before,size,unit)=>`${before}calc(${size}${unit} / var(--ui-zoom,1))`);
/** min-width:N es «más de N−1»: así no queda un ancho sin ninguna de las dos reglas de un par 700/701. */
const scaledQuery=(query,zoom)=>query.replace(/((max|min)-(?:width|height)\s*:\s*)(\d*\.?\d+)px/g,(_all,name,kind,size)=>`${name}${kind==='max'?round(size*zoom):round((size-1)*zoom+.01)}px`);

function rules(css,guard){
  let out='';
  for(let at=0;at<css.length;){
    const stop=scan(css,at,'{;}');
    if(stop>=css.length){out+=css.slice(at);break;}
    if(css[stop]!=='{'){out+=css.slice(at,stop+1);at=stop+1;continue;}
    const end=blockEnd(css,stop),raw=css.slice(at,stop),lead=/^(?:\s|\/\*[\s\S]*?\*\/)*/.exec(raw)[0],head=raw.slice(lead.length).trim(),body=css.slice(stop+1,end);
    out+=lead;at=end+1;
    if(/^@media\b/i.test(head)&&/(?:max|min)-(?:width|height)/.test(head)&&!guard){
      out+=`${head}{${rules(body,':not([data-ui-zoom])')}}`;
      for(const step of ZOOM_STEPS)out+=`${scaledQuery(head,step/100)}{${rules(body,`[data-ui-zoom="${step}"]`)}}`;
    }else if(/^@(?:media|supports)\b/i.test(head))out+=`${head}{${rules(body,guard)}}`;
    else if(head.startsWith('@')){
      if(guard)throw new Error(`Sacá ${head} de adentro de la @media: no se puede repetir por tamaño de letra.`);
      out+=`${head}{${body}}`;
    }else{
      const prefixed=guard?selectors(head).map(item=>/^(?:html|:root)(?![\w-])/.test(item)?item.replace(/^(?:html|:root)/,all=>`${all}:where(${guard})`):`:where(html${guard}) ${item}`).join(','):head;
      out+=`${prefixed}{${viewport(body)}}`;
    }
  }
  return out;
}
export const zoomCss=css=>rules(css,'');
