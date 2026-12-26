// Mapa de calles, buscador de esquinas y cálculo de recorridos. Datos: mapa.json (metros desde el local, x al este, y al sur).
const VER=new URL(document.currentScript.src).search;
const Calles={
 async load(){
  const res=await fetch('/mapa.json'+VER);if(!res.ok)throw res.status;const d=await res.json(),N=d.nodes,M=this;Object.assign(M,d);M.count=N.length/2;
  M.px=i=>N[2*i];M.py=i=>N[2*i+1];M.adj=Array.from({length:M.count},()=>[]);M.pts=[];M.vel=[11,8,6,1.5];// metros por segundo
  d.edges.forEach((e,k)=>{const p=[[M.px(e[0]),M.py(e[0])]];for(let i=5;i<e.length;i+=2)p.push([e[i],e[i+1]]);p.push([M.px(e[1]),M.py(e[1])]);M.pts.push(p);
   let l=0;for(let i=1;i<p.length;i++)l+=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]);const t=l/M.vel[e[3]]+4;
   if(e[4]&1)M.adj[e[0]].push([e[1],t,k,l]);if(e[4]&2)M.adj[e[1]].push([e[0],t,k,l])});
  M.keys=d.names.map(M.norm);M.local=M.near(0,0);M.memo=new Map();return M},
 norm(s){s=s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/(^|[^\p{L}\p{N}])1(º|°|ro|er|era|ra)(?= )/gu,'$11').replace(/yrigoyen/g,'irigoyen').replace(/[.,']/g,' ').replace(/\b(av|avda|avenida|bv|bvard|bulevar|boulevard|blvd|blv|gdor|calle|general|gral|gobernador|gob|doctor|dr|presidente|pte|intendente)\b/g,' ').replace(/\s+/g,' ').trim();return s.replace(/(^| )[a-z](?= [a-z]{3})/g,' ').replace(/\s+/g,' ').trim()},
 // punto aproximado de una altura, según las alturas conocidas de esa calle o de las paralelas
 altura(calle,num){num=+num;if(!num)return null;for(const id of this.find(calle)){const k=this.keys[id],a=this.alt[k];if(!a)continue;const[ux,uy,s]=a,q=[];for(let i=4;i<a.length;i+=2)q.push([Math.abs(a[i]-num),a[i],a[i+1]]);q.sort((x,y)=>x[0]-y[0]);if(q[0][0]>350)continue;
   const e=q.slice(0,5).map(z=>z[2]+(num-z[1])/s).sort((x,y)=>x-y),t=e[e.length>>1];let m=1e9,b=null;
   this.edges.forEach((E,i)=>{if(this.keys[E[2]]!==k)return;const p=this.pts[i];for(let j=1;j<p.length;j++){const A=p[j-1],B=p[j],ta=A[0]*ux+A[1]*uy,tb=B[0]*ux+B[1]*uy,f=tb===ta?0:Math.max(0,Math.min(1,(t-ta)/(tb-ta))),d=Math.abs(ta+f*(tb-ta)-t);if(d<m){m=d;b=[A[0]+f*(B[0]-A[0]),A[1]+f*(B[1]-A[1]),f<.5===(j===1)?E[0]:E[1]]}}});
   if(m<60){const E=b;return{x:E[0],y:E[1],node:this.near(E[0],E[1]),calle:this.names[id]}}}return null},
 find(s){const q=this.norm(s||'');if(q.length<2)return[];const eq=[],inc=[];this.keys.forEach((k,i)=>{if(!k)return;if(k===q)eq.push(i);else if(k.endsWith(' '+q)||k.startsWith(q+' '))inc.push(i)});return eq.length?eq.concat(inc):inc},
 nodesOf(ids){const s=new Set(ids),o=new Set();this.edges.forEach(e=>{if(s.has(e[2])){o.add(e[0]);o.add(e[1])}});return o},
 corner(a,b){const A=this.nodesOf(this.find(a)),B=this.nodesOf(this.find(b));let r=-1,m=1e12;for(const n of A)if(B.has(n)){const d=Math.hypot(this.px(n),this.py(n));if(d<m){m=d;r=n}}return r},
 near(x,y){let r=0,m=1e12;for(let i=0;i<this.count;i++){const d=(this.px(i)-x)**2+(this.py(i)-y)**2;if(d<m){m=d;r=i}}return r},
 // cuadras (de 100 metros) desde el local por el camino más corto, sin mirar las manos: así las cuenta la gente
 cuadras(x,y){if(!this.dist){const a=Array.from({length:this.count},()=>[]);this.adj.forEach((l,n)=>l.forEach(([b,,k,m])=>{a[n].push([b,m,k,m]);a[b].push([n,m,k,m])}));this.dist=this.from(this.local,a).T}return Math.round(this.dist[this.near(x,y)]/100)},
 // precio del envío: menos de 15 cuadras, 3000; de 15 a 30, 4000; después, 1000 más cada 15 cuadras
 precio(c){return c<15?3000:4000+1000*Math.max(0,Math.ceil((c-30)/15))},
 from(s,adj){ // Dijkstra respetando las manos
  if(!adj&&this.memo.has(s))return this.memo.get(s);
  const T=new Float64Array(this.count).fill(1e9),P=new Int32Array(this.count).fill(-1),K=new Int32Array(this.count).fill(-1),L=new Float64Array(this.count),h=[[0,s]];T[s]=0;
  const pop=()=>{const r=h[0],z=h.pop();if(h.length){let i=0;for(;;){let c=2*i+1;if(c>=h.length)break;if(c+1<h.length&&h[c+1][0]<h[c][0])c++;if(h[c][0]>=z[0])break;h[i]=h[c];i=c}h[i]=z}return r};
  const push=v=>{let i=h.length;h.push(v);while(i){const p=(i-1)>>1;if(h[p][0]<=v[0])break;h[i]=h[p];i=p}h[i]=v};
  while(h.length){const[t,n]=pop();if(t>T[n])continue;for(const[b,w,k,l]of (adj||this.adj)[n])if(t+w<T[b]){T[b]=t+w;P[b]=n;K[b]=k;L[b]=L[n]+l;push([T[b],b])}}
  const r={T,P,K,L};if(adj)return r;if(this.memo.size>80)this.memo.clear();this.memo.set(s,r);return r},
 path(a,b){const r=this.from(a),o=[];let n=b;while(n!==a&&r.P[n]>=0){const p=this.pts[r.K[n]],e=this.edges[r.K[n]];o.push(e[1]===n&&e[0]===r.P[n]?p:p.slice().reverse());n=r.P[n]}return o.reverse().flat()},
 PARADA:180,
 // lle: segundos hasta llegar a cada parada, en ese orden.
 // mejor orden de paradas, probando todas las combinaciones; cuenta la vuelta al local (salvo vuelta=false) y sale de donde se le diga
 tour(nodes,ini=this.local,vuelta=true){const n=nodes.length;if(!n)return{t:0,m:0,ord:[],lle:[]};let best=1e12,bo;const A=[ini,...nodes].map(x=>this.from(x)),c=(i,j)=>j?A[i].T[nodes[j-1]]:vuelta?A[i].T[this.local]:0;
  const go=(o,t)=>{if(t>=best)return;if(o.length===n){t+=c(o[n-1]+1,0);if(t<best){best=t;bo=o.slice()}return}for(let i=0;i<n;i++)if(!o.includes(i)){const w=c(o.length?o[o.length-1]+1:0,i+1);o.push(i);go(o,t+w);o.pop()}};go([],0);
  let m=0,p=0,t=0;const lle=[];for(const i of bo){m+=A[p].L[nodes[i]];t+=c(p,i+1);lle.push(t);t+=this.PARADA;p=i+1}if(vuelta)m+=A[p].L[this.local];return{t:best+n*this.PARADA,m,ord:bo,lle}},
 // reparte entre k cadetes buscando que el último vuelva lo antes posible
 split(nodes,k,max=5){const n=nodes.length,mem=new Map(),T=g=>{const q=g.slice().sort((a,b)=>a-b).join();if(!mem.has(q))mem.set(q,this.tour(g.map(i=>nodes[i])).t);return mem.get(q)};
  const cost=G=>{const t=G.map(T);return Math.max(...t)+.3*t.reduce((a,b)=>a+b,0)};
  const ang=nodes.map((x,i)=>[Math.atan2(this.py(x),this.px(x)),i]).sort((a,b)=>a[0]-b[0]).map(a=>a[1]);let best=null,bc=1e12;
  for(let r=0;r<n;r++){let G=Array.from({length:k},()=>[]);for(let i=0;i<n;i++)G[Math.min(k-1,Math.floor(i*k/n))].push(ang[(i+r)%n]);let c=cost(G),ok=true;
   while(ok){ok=false;let mv=null;for(let a=0;a<k;a++)for(const i of G[a])for(let b=0;b<k;b++){if(a===b)continue;
     const wo=G[a].filter(x=>x!==i);if(G[b].length<max){const H=G.map((g,z)=>z===a?wo:z===b?[...g,i]:g),d=cost(H);if(d<c-1){c=d;mv=H}}
     if(a<b)for(const j of G[b]){const H=G.map((g,z)=>z===a?[...wo,j]:z===b?[...g.filter(x=>x!==j),i]:g),d=cost(H);if(d<c-1){c=d;mv=H}}}
    if(mv){G=mv;ok=true}}
   if(c<bc){bc=c;best=G}}
  return best}
};
class Mapa{
 constructor(box,tap){this.box=box;this.c=document.createElement('canvas');box.prepend(this.c);this.tap=tap;this.v={x:0,y:0,s:.1};this.pins=[];this.routes=[];this.want=null;
  const P=new Map();let mov=0,last;const c=this.c,pos=e=>{const r=c.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
  c.addEventListener('pointerdown',e=>{c.setPointerCapture(e.pointerId);P.set(e.pointerId,pos(e));if(P.size===1)mov=0;else mov=99});
  c.addEventListener('pointermove',e=>{if(!P.has(e.pointerId))return;const a=P.get(e.pointerId),b=pos(e);
   if(P.size===1){mov+=Math.hypot(b[0]-a[0],b[1]-a[1]);if(mov>6){this.v.x-=(b[0]-a[0])/this.v.s;this.v.y-=(b[1]-a[1])/this.v.s}}
   else{const o=[...P].find(p=>p[0]!==e.pointerId)[1],f=Math.hypot(b[0]-o[0],b[1]-o[1])/Math.max(1,Math.hypot(a[0]-o[0],a[1]-o[1]));this.zoom(f,o[0],o[1])}
   P.set(e.pointerId,b);this.draw()});
  const up=e=>{if(P.delete(e.pointerId)&&e.type==='pointerup'&&mov<=6){const[x,y]=pos(e),w=this.inv(x,y);let h=null,m=26;for(const p of this.pins){const q=this.scr(p.x,p.y),d=Math.hypot(q[0]-x,q[1]-14-y);if(d<m){m=d;h=p}}this.tap&&this.tap(h,w)}};
  c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);
  c.addEventListener('wheel',e=>{e.preventDefault();const[x,y]=pos(e);this.zoom(Math.exp(-e.deltaY/400),x,y);this.draw()},{passive:false});
  box.querySelectorAll('[data-z]').forEach(b=>b.addEventListener('click',()=>{const z=b.dataset.z;if(z==='f')this.fit();else{this.zoom(z==='+'?1.7:1/1.7,this.w/2,this.h/2);this.draw()}}));
  this.ro=new ResizeObserver(()=>{this.size();this.want?this.fit(this.want):this.draw()});this.ro.observe(box);matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>this.draw());
  this.mo=new MutationObserver(()=>this.draw());this.mo.observe(document.documentElement,{attributeFilter:['data-theme']})}
 size(){const r=this.box.getBoundingClientRect(),d=Math.min(3,devicePixelRatio||1);this.w=r.width;this.h=r.height;this.d=d;this.c.width=r.width*d;this.c.height=r.height*d}
 scr(x,y){return[(x-this.v.x)*this.v.s+this.w/2,(y-this.v.y)*this.v.s+this.h/2]}
 inv(x,y){return[(x-this.w/2)/this.v.s+this.v.x,(y-this.h/2)/this.v.s+this.v.y]}
 zoom(f,x,y){this.want=null;const a=this.inv(x,y);this.v.s=Math.min(1.6,Math.max(.03,this.v.s*f));const b=this.inv(x,y);this.v.x+=a[0]-b[0];this.v.y+=a[1]-b[1]}
 fit(p){p=p||[...this.pins.map(q=>[q.x,q.y]),...this.routes.flatMap(r=>r.p)];if(!p.length)p=[[-1500,-1500],[800,1500]];this.want=p;if(!this.w)return;
  let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const[x,y]of p){a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y)}
  this.v={x:(a+c)/2,y:(b+d)/2,s:Math.min(.6,(this.w-125)/Math.max(1,c-a),Math.max(60,this.h-90-(this.pie||0))/Math.max(1,d-b))};this.v.y+=((this.pie||0)/2-12)/this.v.s;this.v.x+=27/this.v.s;this.draw()}
 center(x,y,s=.55){this.want=null;this.v={x,y,s};this.draw()}
 draw(){if(!this.q){this.q=true;requestAnimationFrame(()=>{this.q=false;this.paint()})}}
 paint(){
  if(!Calles.pts||!this.w)return;const g=this.c.getContext('2d'),{x,y,s}=this.v,d=this.d,M=Calles;
  const dk=document.documentElement.dataset.theme?document.documentElement.dataset.theme==='dark':matchMedia('(prefers-color-scheme:dark)').matches;
  const C=dk?{bg:'#1b1c1e',st:['#6a6358','#4b4c50','#393b3f','#4a4038'],wa:'#16303f',gr:'#1c3324',tx:'#dedede',ha:'#1b1c1e'}:{bg:'#eceae6',st:['#ffd98a','#fff','#fff','#ddd3c4'],wa:'#a9d3e6',gr:'#cbe5c2',tx:'#333',ha:'#fff'};
  if(!M.P2){const mk=l=>{const p=new Path2D;for(const o of l)for(const r of o){for(let i=0;i<r.length;i+=2)i?p.lineTo(r[i],r[i+1]):p.moveTo(r[0],r[1]);p.closePath()}return p};M.P2={wa:mk(M.water),gr:mk(M.green),st:[0,1,2,3].map(k=>{const p=new Path2D;M.edges.forEach((e,i)=>{if(e[3]===k)M.pts[i].forEach((q,j)=>j?p.lineTo(q[0],q[1]):p.moveTo(q[0],q[1]))});return p})}}
  g.setTransform(d,0,0,d,0,0);g.fillStyle=C.bg;g.fillRect(0,0,this.w,this.h);
  g.setTransform(d*s,0,0,d*s,d*(this.w/2-x*s),d*(this.h/2-y*s));g.fillStyle=C.gr;g.fill(M.P2.gr,'evenodd');g.fillStyle=C.wa;g.fill(M.P2.wa,'evenodd');
  g.lineCap=g.lineJoin='round';[3,2,1,0].forEach(k=>{g.strokeStyle=C.st[k];g.lineWidth=Math.max([15,13,9,5][k],[2.4,1.7,.7,.7][k]/s);g.stroke(M.P2.st[k])});
  for(const r of this.routes){for(const[cl,w]of[[dk?'#000':'#fff',8],[r.c,5]]){g.beginPath();r.p.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1]));g.strokeStyle=cl;g.lineWidth=w/s;g.globalAlpha=r.soft?.45:1;g.stroke()}g.globalAlpha=1}
  g.setTransform(d,0,0,d,0,0);
  // nombres de calles: uno por calle, el tramo más cercano al centro
  if(s>.07){const bx=[],B=new Map(),hw=this.w/2/s,hh=this.h/2/s;M.edges.forEach((e,i)=>{if(!e[2]||(s<.2&&e[3]>1))return;const p=M.pts[i],k=p.length>>1,a=p[k-1],b=p[k],X=(a[0]+b[0])/2,Y=(a[1]+b[1])/2;if(Math.abs(X-x)>hw*.86||Math.abs(Y-y)>hh*.9)return;const D=Math.hypot(X-x,Y-y)-Math.hypot(a[0]-b[0],a[1]-b[1])*.8,o=B.get(e[2]);if(!o||D<o.D)B.set(e[2],{D,X,Y,k:e[3],r:Math.atan2(b[1]-a[1],b[0]-a[0]),n:M.names[e[2]]})});
   for(const p of this.pins){const q=this.scr(p.x,p.y);bx.push([q[0]-18,q[1]-36,q[0]+18,q[1]+6])}
   g.font='600 12px system-ui,Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';g.lineWidth=3.5;g.strokeStyle=C.ha;g.fillStyle=C.tx;
   [...B.values()].sort((a,b)=>a.k-b.k||a.D-b.D).forEach(o=>{const n=o.n.replace(/^Avenida /,'Av. ').replace(/^Bulevar /,'Bv. '),q=this.scr(o.X,o.Y),w=g.measureText(n).width/2+3;let r=o.r;if(r>Math.PI/2)r-=Math.PI;if(r<-Math.PI/2)r+=Math.PI;const a=Math.abs(Math.cos(r))*w+7,h=Math.abs(Math.sin(r))*w+7,b=[q[0]-a,q[1]-h,q[0]+a,q[1]+h];if(bx.some(z=>b[0]<z[2]&&b[2]>z[0]&&b[1]<z[3]&&b[3]>z[1]))return;bx.push(b);g.save();g.translate(q[0],q[1]);g.rotate(r);g.strokeText(n,0,0);g.fillText(n,0,0);g.restore()})}
  g.textAlign='center';g.textBaseline='middle';
  for(const p of this.pins){const q=this.scr(p.x,p.y),R=p.big?17:13;g.fillStyle=p.c;g.strokeStyle='#fff';g.lineWidth=2.5;g.beginPath();
   if(p.moto){g.arc(q[0],q[1],16,0,7);g.lineWidth=4}else if(p.local)g.rect(q[0]-13,q[1]-13,26,26);else{g.moveTo(q[0],q[1]);g.lineTo(q[0]-R*.72,q[1]-R*1.25);g.arc(q[0],q[1]-R*1.75,R,Math.PI*.8,Math.PI*2.2);g.closePath()}
   g.stroke();g.fill();g.fillStyle='#fff';g.font=`800 ${p.big?17:14}px system-ui,Arial,sans-serif`;g.fillText(p.t,q[0],p.local||p.moto?q[1]+1:q[1]-R*1.7)}
 }
}
