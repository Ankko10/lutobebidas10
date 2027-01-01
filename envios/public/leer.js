// Interpreta un pedido de WhatsApp: el que arma la página o uno escrito a mano. Devuelve lo que entendió; lo que falta queda vacío.
const Leer=(()=>{
 const PROD=/fernet|branca|coca|sprite|7 ?up|pepsi|speed|monster|red ?bull|hielo|smirnoff|skyy|sernova|absolut|vodka|gin\b|gancia|campari|cinzano|chandon|champagne|sidra|vino|malbec|dilema|colon|santa julia|trumpeter|cervez|birra|pilsen|quilmes|brahma|heineken|budweiser|\bbud\b|schneider|corona|stella|imperial|norte|1888|jagg?er|jack|red label|black label|whisky|ron\b|havana|baileys|tequila|aperol|cepita|baggio|jugo|agua|soda|tonica|energizante|lata|botella|pack|combo|promo|buhero|beefeater|bombay|ananá? fizz|papas|puchos|cigarr/;
 const REF=/\b(depto|dpto|departamento|piso|timbre|porton|puerta|reja|rejas|casa|al lado|frente|enfrente|fondo|kiosco|barrio|torre|edificio|pasillo|garage|esquina|local|llamar|tocar|bocina)\b/;
 const NUM={un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,doce:12,'media docena de':6,'una docena de':12};
 const pl=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const monto=s=>{const m=pl(s||'').match(/(\d+(?:[.,]\d+)?)\s*(?:mil\b|k\b|lucas)/);if(m)return Math.round(parseFloat(m[1].replace(',','.'))*1000);const n=+(s||'').replace(/[,.]\d{1,2}(?!\d)/,'').replace(/\D/g,'');return n||0};
 let idx;
 function indice(){idx=new Map();const M=Calles;M.keys.forEach((k,i)=>{if(!k)return;if(!idx.has(k))idx.set(k,[k])});for(const k of [...idx.keys()]){const w=k.split(' ');for(let i=1;i<w.length;i++){const s=w.slice(i).join(' ');if(s.length>=5&&(!idx.has(s)||idx.get(s)[0]!==s))idx.set(s,(idx.get(s)||[]).concat(k))}}}
 // calles nombradas en el texto, con su posición
 function calles(t){if(!idx)indice();const W=[...t.matchAll(/[\p{L}\p{N}º°.']+/gu)].map(m=>({s:m[0],i:m.index,e:m.index+m[0].length})),o=[];
  for(let i=0;i<W.length;i++)for(let n=Math.min(7,W.length-i);n>0;n--){const a=W[i].i,b=W[i+n-1].e,raw=t.slice(a,b);if(/[\n,;:]/.test(raw)||/\.$/.test(raw)&&n>1&&false)continue;let k=Calles.norm(raw);if(k.length<3||!idx.has(k))continue;const ini=pl(raw).match(/^(?:(?:av|bv|calle)\.? )?([a-z])\.? /);if(ini&&n>1){const z=Calles.keys.find(q=>q[0]===ini[1]&&q.endsWith(' '+k));if(z)k=z}
   const sig=pl(t.slice(b,b+22)),ant=pl(t.slice(Math.max(0,a-18),a));if(/^\s*(pilsen|lata|litro)/.test(sig)||(PROD.test(pl(raw))&&!/\b(av|bv|calle)/.test(pl(raw))&&!/^(santa fe|corrientes)/.test(k)))continue;
   const alt=sig.match(/^[\s,]*(?:n[°ºro.]*\s*|al\s+)?(\d{2,5})(?!\s*(?:ml|cc|lt|l\b|\.\d{3}))\b/);let p=raw.split(' ').length*.5;if(alt)p+=3;
   if(/^(av|avda|avenida|bv|bvard|blvd|bulevar|boulevard|calle|gral|gdor)\b/.test(pl(raw)))p+=3;if(/(direccion:?|calle|envio a|para|en|a|sobre|domicilio:?|vivo en|es)\s*$/.test(ant))p+=1.5;
   if(/\b(y|esq\.?|esquina|entre|casi)\s*$/.test(ant)||/^[\s,]*(y|esq\.?|esquina|entre|casi)\s/.test(sig))p+=1;
   if(/\b(soy|nombre de|llamo|gracias)\s*$/.test(ant))p-=4;
   o.push({a,b,raw,k,ks:idx.get(k),p,alt:alt?alt[1]:'',fin:alt?b+alt[0].length:b});break}
  return o}
 function direccion(t){const c=calles(t);let best=null;
  for(const x of c){let y=null,p=x.p;for(const z of c){if(z===x||z.a<x.fin)continue;const med=pl(t.slice(x.fin,z.a));if(/^[\s,]*(y|esq\.?|esquina|casi|entre|esquina con)\s*(calle|av\.?|bv\.?)?\s*$/.test(med)){y=z;p+=2;break}}
   if(!best||p>best.p)best={p,x,y}}
  return best&&best.p>=3?best:null}
 function leer(txt){
  const r={calle:'',alt:'',esq:'',ref:'',nom:'',tel:'',items:'',total:0,con:0,pago:'',falta:[]};let t=txt.replace(/\r/g,'').replace(/(?:Seguimiento: *)?https?:\/\/\S*\/p\/([a-hjkmnp-z2-9]{12})(?![a-z0-9])\S*/,(_,s)=>{r.seg=s;return''}).replace(/[*_~]/g,'');
  t=t.replace(/^\[?\d{1,2}[:/][^\]\n]*?\]\s*([^:\n]+):\s?/gm,(_,n)=>{if(/\d{4}/.test(n))r.tel=n.trim();else if(!/luto/i.test(n))r.nom=n.trim();return''}).trim();{const m=t.match(/^Tel[eé]fono:[ \t]*(.*)$/m);if(m){if(/\d{6}/.test(m[1].replace(/\D/g,'')))r.tel=m[1].trim();t=t.replace(m[0],'').trim()}}if(!r.tel){ // "tel 4555014", "cel: 11 5555 0147": sólo lo que forma un número entero, sin comerse la cantidad que venga después
   const m=t.match(/(?:^|[\s,;.(])(?:mi )?(?:tel(?:[eé]fono)?|cel(?:ular)?|whats?app|wha?sap|wsp|wpp)\b\.?[ \t]*(?:es )?:?[ \t]*(\+?\(?\d[\d \t()-]{5,20})/i);
   if(m){const p=m[1].match(/\D*\d+\)?/g)||[];for(let n=p.length;n;n--){const x=p.slice(0,n).join(''),d=x.replace(/\D/g,'');if(d.length===7||d.length===10||d.length===9&&/^15/.test(d)||d.length===11&&d[0]==='0'||d.length===12&&/^(54|\d{3}15)/.test(d)||d.length===13&&/^(549|0\d{3}15)/.test(d)){r.tel=x.trim();t=t.replace(m[0].slice(0,m[0].length-m[1].length+x.length),'');break}}}}
  if(!r.tel){const m=t.match(/(?:\+?54[\s-]?9?[\s-]?)?(?:\(?0?342\)?)[\s-]?(?:15[\s-]?)?\d{3}[\s-]?\d{4}\b/);if(m){r.tel=m[0].trim();t=t.replace(m[0],'')}}if(!t)return null;
  const web=/quiero hacer este pedido:/i.test(t)&&/^Entrega:/m.test(t),g=re=>(t.match(re)||[])[1]?.trim()||'';let dt,resto;
  if(web){dt=g(/^Direcci[oó]n:\s*(.+)$/m);if(/a completar/i.test(dt))dt='';r.retiro=/Entrega:\s*Retiro/i.test(t);if(r.retiro)dt='';
   r.nom=g(/^Nombre:[ \t]*(.+)$/m)||r.nom;   const no=g(/^Aclaraciones:\s*(.+)$/m);r.items=[...t.matchAll(/^- (.+) x(\d+):/gm)].map(m=>m[2]+' '+m[1]).concat(no?[no]:[]).join('\n');r.total=monto(g(/^Total estimado:\s*(.+)$/m));r.pago=/Medio de pago:\s*Transf/i.test(t)?'2':'1';r.con=monto(g(/abon[aá]s con:\s*(.+)$/m))}
  else dt=t;
  const D=dt?direccion(web?'calle '+dt:dt):null,src=web?'calle '+dt:dt;let sin=t;
  if(D){const x=D.x,nom=z=>{const w=z.ks[0],i=Calles.keys.indexOf(w);return z.ks.length===1||w===z.k?Calles.names[i]:z.raw.replace(/^calle\s+/i,'')};r.calle=nom(x);r.alt=x.alt;if(D.y)r.esq=nom(D.y);const fin=D.y?D.y.b:x.fin;
   if(web)r.ref=src.slice(fin).replace(/^[\s,.-]+/,'').trim();else sin=t.slice(0,x.a)+'\n'+t.slice(fin)}
  else if(web)r.ref=dt;
  if(!web){const p=pl(t);
   r.pago=/transf|mercado ?pago|\bmp\b|alias|cbu/.test(p)?'2':/efectivo|abono con|pago con \$?\s*\d/.test(p)?'1':'';
   const M$='\\$?\\s*(\\d{1,3}(?:[.\\s]\\d{3})+|\\d{4,6}|\\d+\\s*(?:mil|k|lucas))\\b',c=p.match(new RegExp('(?:abono|pago|paga|billete|cambio)[^\\d\\n]{0,18}(?:con|de)\\s*'+M$)),tt=p.match(new RegExp('(?:total|son|seria|queda en)[^\\d\\n]{0,10}'+M$));if(c)r.con=monto(c[1]);if(tt)r.total=monto(tt[1]);if(tt&&/^\s*[,(]?\s*(con|incluye)\s+(el\s+)?envio(?!\s+a\b)/.test(p.slice(tt.index+tt[0].length)))r.envio=0;
   const nm=t.match(/(?:a nombre de|soy|me llamo|mi nombre es)\s+(\p{Lu}[\p{L}]+(?:\s\p{Lu}[\p{L}]+)?)/u);if(nm)r.nom=nm[1];
   const it=[],ref=[];
   sin.split(/[\n;,]|\.\s|\s+y\s+(?!medi)|\?|!/).forEach(s=>{s=s.trim().replace(/^[-•·\s]+/,'');if(!s)return;let q=pl(s);
    if(/efectivo|transf|mercado ?pago|alias|abono|\bpago\b|^total|a nombre de|\bsoy\b|me llamo/.test(q)&&!/^\d+\s/.test(q))return;
    const cut=s.search(new RegExp('(?:^|\\s)(\\d{1,2}|media docena de|una docena de|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)\\s*(?:x\\s*)?(?=\\p{L}|\\d)','iu'));let has=PROD.test(q);
    if(REF.test(q)&&!has){ref.push(s.replace(/^(es|en|para|a)\s+/i,''));return}
    if(cut>=0){const u=s.slice(cut).trim(),m=u.match(/^(\d{1,2}|media docena de|una docena de|\p{L}+)\s*(?:x\s+)?(.*)$/iu),n=+m[1]||NUM[pl(m[1])];if(n&&m[2]&&(has||(/^\d/.test(u)&&!/^(hs?|hrs|min|minutos|personas|horas|cuadras|mil|lucas|de)\b/.test(pl(m[2]))))){it.push(n+' '+m[2].replace(/\s+(por favor|porfa|gracias).*$/i,'').replace(/(\s+(a|para|en|hasta|al|la|calle))+$/i,''));return}}
    if(has){const m=q.match(PROD);it.push(s.slice(m.index)+' (¿cuántos?)');r.cant=true}});
   r.items=it.join('\n');r.ref=ref.join(', ')}
  if(!r.calle)r.falta.push('la calle');else if(!r.alt&&!r.esq)r.falta.push('la altura o la esquina');
  if(!r.items)r.falta.push('qué pidió');else if(r.cant)r.falta.push('una cantidad');if(!r.pago)r.falta.push('cómo paga');if(!r.total&&r.pago!=='2')r.falta.push('el total');if(!r.nom)r.falta.push('el nombre');
  return r}
 return leer})();
