"use strict";
{
const $ = (i) => document.getElementById(i), M = Calles, COL = ["#c8232f", "#1f5fbf", "#9a4a00"], MAX = 5, CERCA = 80; // metros para dar por llegado al cadete
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";"), $$ = (n) => "$" + Math.round(n).toLocaleString("es-AR");
const hora = (t) => new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1, INSTALADA = navigator.standalone === true || matchMedia("(display-mode:standalone)").matches;
const corta = (s) => s.replace(/^Avenida /, "Av. ").replace(/^Bulevar /, "Bv. ");
let S = null, mapa, mf, listo = null, tab = "", barra = "", ultimo = "", pt = null, ed = 0, sel = -1, firmaPins = "", dibujo = "", timer, desfase = 0, turno = 0, reloj;
let gps = { on: false, id: null, pos: null, err: "" }, lock = null, audio = null, vistos = null, hist = null;

// ---------- comunicación ----------
// número propio de este celular: si se corta la señal justo al entrar, puede volver a entrar sin quedar bloqueado
const celu = () => { let k = lee("luto:celu"); if (!k) { k = nuevaClave(); guarda("luto:celu", k); } return k; };
async function api(a, d = {}) {
  let r;
  try { r = await fetch("/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ a, ...(a === "entrar" || a === "estado" ? { cel: celu() } : {}), ...d }), signal: AbortSignal.timeout?.(12000) }); } catch { throw Object.assign(new Error("Sin conexión. Revisá internet."), { red: true }); }
  const j = await r.json().catch(() => null);
  if (!j) throw Object.assign(new Error("El servidor no responde. Probá de nuevo."), { red: true }); // contestó otra página (sin datos, wifi con clave): no es un rechazo
  if (r.status === 401 && a !== "entrar") { fuera(); if (j.error !== "Entrá con tu usuario.") { puerta(true); $("le").textContent = j.error; } throw new Error(j.error); }
  if (!r.ok) throw Object.assign(new Error(j.error), { red: r.status >= 500 });
  return j;
}
const red = (m) => { $("red").hidden = !m; $("red").textContent = m || ""; };

// ---------- estado y acciones ----------
// Cada toque se ve al instante: se anota en "faltan", se dibuja encima de lo último que dijo el servidor y se manda en orden.
// Sin señal queda guardado en el celular y se manda solo cuando vuelve.
let base = null, faltan = [], mandando = false, reintento;
const guarda = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin lugar */ } };
const lee = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const cajon = (yo) => "luto:faltan:" + yo.rol + yo.c;
const anota = () => guarda(cajon(S.yo), faltan.length ? faltan : null);
const otros = (id) => S.o.filter((x) => x.id !== id && x.cad === S.yo.c && vivo(x));
const termina = (o, st, d) => { o.st = st; o.h = d.h; const s = by(d.sig); if (s && s.st === "pend" && s.sale) s.st = "camino"; };
const EFECTO = {
  ir(o, d) { const sigue = !!activo(S.yo.c); otros(o.id).forEach((x) => { if (x.st !== "pend" || !sigue) { x.st = "pend"; x.sale = 1; } }); o.st = "camino"; o.sale = 1; },
  llegue(o) { if (o.st === "camino") o.st = "llego"; },
  ok(o, d) { if (o.cob && d.med) o.cob = d.med; termina(o, "ok", d); },
  no(o, d) { o.mot = d.t; termina(o, "no", d); },
  reabrir(o) { otros(o.id).forEach((x) => { x.st = "pend"; }); o.st = "llego"; o.h = 0; o.mot = ""; },
  obs(o, d) { if (!o.obs.some((x) => x.k === d.k)) o.obs.push({ t: d.t, h: d.h, k: d.k }); },
  visto(o, d) { o.obs.slice(0, d.n ?? 99).forEach((x) => { x.v = 1; }); },
  verif(o, d) { o.cob = 0; o.bil = d.bil; o.total = o.total || d.total || 0; },
  retirar(o, d) { if (o.cob === 1 || sinVer(o)) { o.enMano = 1; o.cob = d.m === "ef" ? 1 : 0; if (d.m !== "ef") o.bil = d.m; } o.st = "ok"; o.h = d.h; },
  volver(o) { o.st = "esp"; if (o.enMano) { o.cob = 1; delete o.bil; delete o.enMano; } },
  vender(_, d) { if (S.ing && !S.ing.some((x) => x.i === "t" + d.k)) S.ing.push({ i: "t" + d.k, d: diaCaja(d.h), h: d.h, m: d.m, p: d.p, e: 0, q: "", g: "t" }); },
  anular(_, d) { const x = S.ing?.find((y) => y.i === d.i); if (x) x.x = d.t; },
  cerrar(o) { if (o.st === "no") o.cerr = true; },
  asignar(o, d) { o.cad = d.cad; o.st = d.cad < 0 ? "sin" : "pend"; o.h = 0; o.mot = ""; delete o.cerr; delete o.sale; },
  rinde(_, d) { S.o.forEach((x) => { if (d.ids ? d.ids.includes(x.id) : x.cad === d.c && x.st === "ok" && x.cob === 1) x.rend = 1; }); },
};
function rehacer() { // lo que se ve = lo último del servidor + lo que todavía no se mandó
  S = structuredClone(base);
  S.c.forEach((C, c) => { C.on = C.on && (base.ahora - (C.u || 0) < (C.av ? 432e5 : 9e5) || !!activo(c)); });
  for (const f of faltan) { const o = by(f.d.id); if (o || SUELTAS.includes(f.a)) EFECTO[f.a](o, f.d); }
  pintar();
}
const SUELTAS = ["rinde", "vender", "anular"], diaCaja = (t) => new Date(t - 9 * 36e5).toISOString().slice(0, 10); // el día va de 6 a 6
const nuevaClave = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
async function mandar() {
  if (mandando || !S) return; mandando = true; clearTimeout(reintento);
  while (faltan.length && S) {
    const f = faltan[0];
    try { const j = await api(f.a, f.d); faltan.shift(); if (S) { anota(); recibir(j, ++turno); } }
    catch (e) {
      if (!S) break;
      if (e.red) { red(`Sin señal. ${faltan.length === 1 ? "Un cambio queda guardado y se manda solo" : faltan.length + " cambios quedan guardados y se mandan solos"}.`); reintento = setTimeout(mandar, 6000); break; }
      faltan.shift(); anota(); ++turno;
      try { recibir(await api("estado"), ++turno); } catch { rehacer(); }
      const o = S && by(f.d.id); if (!(f.otra && o && { ir: "camino", llegue: "llego", ok: "ok", no: "no", reabrir: "llego" }[f.a] === o.st)) toast(e.message); // si ya había llegado, no molesta
    } finally { f.otra = true; }
  }
  mandando = false;
}
addEventListener("online", () => { mandar(); mirar(); });
function recibir(j, n) {
  if (n < turno || base && !base.viejo && (j.v < base.v || j.v === base.v && j.ahora < base.ahora)) return; // llegó tarde: ya se vio algo más nuevo
  base = j; desfase = Date.now() - j.ahora; guarda("luto:ultimo", { j, desfase, t: Date.now() });
  if (!faltan.length || !reintento) red("");
  rehacer(); avisar();
}
async function hacer(a, d, msg, deshacer) { // acción del usuario
  if (EFECTO[a]) {
    faltan.push({ a, d: { ...d, h: Date.now() - desfase, k: d.k || nuevaClave() } }); anota(); ++turno;
    rehacer(); if (msg) toast(msg, deshacer); mandar(); return true;
  }
  ++turno;
  try { const j = await api(a, d); recibir(j, ++turno); if (msg) toast(msg, deshacer); return true; } catch (e) { toast(e.message); return false; }
}
async function mirar() {
  clearTimeout(reloj);
  if (!S || document.hidden) return;
  const n = turno;
  try {
    const cad = S.yo.rol === "cadete", manda = cad && gps.on && (activo(S.yo.c) || Date.now() - gps.env > 6e4); // sin entregas en curso alcanza con una ubicación por minuto
    if (manda) gps.env = Date.now();
    const j = manda ? await api("gps", { on: true, p: gps.pos, av: avisos }) : await api("estado");
    if (n === turno) recibir(j, n);
    if (cad) await llegada();
    if (faltan.length) mandar();
  } catch (e) { if (S && !faltan.length) red(e.red ? `Sin conexión. Lo que ves es de las ${hora(base.ahora + desfase)}.` : e.message); }
  clearTimeout(reloj);
  if (S) reloj = setTimeout(mirar, ritmo());
}
// seguido cuando hay algo en la calle; tranquilo cuando no, porque los avisos despiertan la página
function ritmo() {
  if (S.yo.rol === "jefe") return 20000; if (S.yo.rol === "caja") return 30000; // cada consulta lee también los ingresos del día
  if (S.yo.rol === "local") return S.c.some((_, c) => activo(c)) ? 5000 : avisos ? 15000 : 9000;
  return activo(S.yo.c) ? 12000 : avisos ? 30000 : 20000;
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) { if (gps.no) ubicar(); mirar(); despierta(); } });

// ---------- ingreso ----------
function fuera() { S = base = null; insignia(0); faltan = []; clearTimeout(reintento); reintento = 0; guarda("luto:ultimo", null); red(""); clearTimeout(reloj); apagar(); vistos = null; dibujo = firmaPins = barra = ultimo = ""; ponerTab("pedidos"); hist = null; document.querySelectorAll("dialog[open]").forEach((d) => d.close()); $("todo").hidden = true; $("login").hidden = false; puerta(false); }
async function dentro(j) {
  $("login").hidden = true; $("todo").hidden = false; $("lp").value = "";
  faltan = lee(cajon(j.yo)) || [];
  recibir(j, ++turno); // la lista aparece ya; el mapa se suma cuando termina de bajar
  if (j.yo.rol === "cadete") encender();
  reloj = setTimeout(mirar, 3000); mandar(); if (sinMapa()) { if (["semana", "mes"].includes(tab)) traer(); return; } anotar();
  try { await mapear(); } catch { red("No se pudo cargar el mapa. Recargá la página."); }
}
function mapear() {
  return listo = listo || M.load().then(() => {
    $("calles").innerHTML = M.names.filter((n) => n && !/\d\d\.\d\d/.test(n)).sort((a, b) => a.localeCompare(b, "es")).map((n) => `<option value="${esc(n)}">`).join("");
    mapa = new Mapa($("mapa"), (h) => { const o = h && h.id && by(h.id); if (o) ver(o); }); mf = new Mapa($("mf"), (_, w) => { pin(w[0], w[1]); mf.draw(); }); pintar();
  }).catch((e) => { listo = null; throw e; });
}
addEventListener("pointerdown", () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch { /* sin sonido */ } }, { once: true }); // el navegador pide un toque antes de dejar sonar
// antes de la clave se elige a dónde ir; el catálogo y su editor son otra página, con su propia contraseña
const puerta = (envios) => { $("puertas").hidden = envios; $("clave").hidden = !envios; $("le").textContent = ""; };
$("ia").addEventListener("click", () => { puerta(true); $("lu").focus(); });
$("lv").addEventListener("click", () => { puerta(false); $("ia").focus({ focusVisible: false }); });
$("login").addEventListener("submit", async (e) => {
  e.preventDefault(); $("lb").disabled = true; $("le").textContent = "";
  try { await dentro(await api("entrar", { u: $("lu").value, p: $("lp").value })); } catch (x) { $("le").textContent = x.message; }
  $("lb").disabled = false;
});
$("salir").addEventListener("click", async () => { if (faltan.length) { mandar(); return toast("Hay cambios sin mandar. Esperá a tener señal para salir."); } await borrarAvisos(); if (gps.on) await hacer("gps", { on: false }); if (!S) return;
  try { await api("salir"); } catch { mirar(); return toast("Sin señal no se puede cerrar la sesión. Probá de nuevo."); } fuera(); });

// ---------- GPS del cadete ----------
const aXY = (c) => ({ x: Math.round((c.longitude - M.lon) * M.kx), y: Math.round((M.lat - c.latitude) * M.ky) });
async function despierta() { // la pantalla queda prendida solo si hace falta
  const quiere = gps.on && !!S && (!avisos || !!activo(S.yo.c)); if (!quiere) { if (lock) lock.release().catch(() => {}); lock = null; return; }
  if (lock && !lock.released) return; try { lock = await navigator.wakeLock.request("screen"); } catch { lock = null; } }
function encender() {
  if (gps.on) return;
  if (!navigator.geolocation) { toast("Este navegador no tiene GPS."); return; }
  gps = { on: true, id: null, pos: null, err: "", env: 0, pide: IOS && !lee("luto:gps") }; despierta();
  if (gps.pide) pintar(); else ubicar();
}
function ubicar() { // en iPhone la primera vez sale de un toque, para que aparezca el permiso
  if (gps.id !== null) navigator.geolocation.clearWatch(gps.id); gps.pide = gps.no = false; gps.err = "";
  gps.id = navigator.geolocation.watchPosition((p) => { const nuevo = !gps.pos; if (nuevo && IOS) guarda("luto:gps", 1); gps.no = false; gps.err = ""; gps.pos = { ...aXY(p.coords), prec: p.coords.accuracy }; if (nuevo) { gps.env = 0; mirar(); } if (!gps.vio || Math.hypot(gps.pos.x - gps.vio.x, gps.pos.y - gps.vio.y) > 12) { gps.vio = gps.pos; pintar(); llegada(); } },
    (e) => { gps.no = e.code === 1; gps.err = gps.no ? "" : "Buscando señal de GPS…"; pintar(); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}
function apagar() { if (gps.id !== null) navigator.geolocation.clearWatch(gps.id); gps = { on: false, id: null, pos: null, err: "" }; if (lock) lock.release().catch(() => {}); lock = null; }
let auto = 0;
async function llegada() { const o = S && S.o.find((x) => x.st === "camino"), p = gps.pos; if (!o || !p || p.prec > 100 || auto === o.id) return; if (Math.hypot(p.x - o.x, p.y - o.y) < CERCA) { auto = o.id; await hacer("llegue", { id: o.id }); } }

// ---------- avisos ----------
function suena() { try { navigator.vibrate && navigator.userActivation?.hasBeenActive && navigator.vibrate([200, 100, 200]); } catch { /* nada */ } try { audio && [0, .25].forEach((t) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = .2; o.connect(g).connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .15); }); } catch { /* nada */ } }
const alertas = () => S.o.flatMap((o) => o.obs.filter((x) => !x.v).map((x) => ({ o, ...x }))).sort((a, b) => b.h - a.h);
function avisar() {
  if (sinMapa()) return;
  const k = S.yo.rol === "local" ? alertas().map((a) => "a" + a.o.id + "-" + a.h).concat(S.o.filter((o) => o.st === "no" && !o.cerr).map((o) => "n" + o.id + "-" + o.h)) : S.o.filter(vivo).map((o) => "p" + o.id);
  if (vistos && k.some((x) => !vistos.has(x)) && !document.hidden) { suena(); if (S.yo.rol === "cadete") toast("Te llegó un pedido nuevo"); }
  vistos = new Set([...(vistos || []), ...k]);
}

// Notificaciones: llegan aunque la página esté cerrada o el celular bloqueado
let avisos = false, reg = null;
const puede = () => reg && "PushManager" in window && "Notification" in window && base && base.av;
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").then((r) => { reg = r; anotar(); if (S) pintar(); }).catch(() => {});
  navigator.serviceWorker.addEventListener("message", () => mirar());
  let habia = !!navigator.serviceWorker.controller, cambio = false; // versión nueva: se aplica cuando nadie la está mirando
  navigator.serviceWorker.addEventListener("controllerchange", () => { cambio = habia; habia = true; });
  let miro = Date.now();
  document.addEventListener("visibilitychange", () => { if (document.hidden ? cambio && !document.querySelector("dialog[open]") : false) location.reload(); else if (!document.hidden && reg && Date.now() - miro > 18e5) { miro = Date.now(); reg.update().catch(() => {}); } });
}
async function anotar(pedir) {
  if (!puede() || !S || sinMapa()) return;
  try {
    const p = pedir ? await Notification.requestPermission() : Notification.permission;
    if (p !== "granted") { if (pedir) { toast("Los avisos quedaron apagados."); pintar(); } return; }
    const s = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base.av });
    await api("avisos", { sub: s.toJSON() }); avisos = true; gps.env = 0; if (pedir) toast("Avisos activados"); despierta(); pintar();
  } catch (e) { if (pedir) toast(e.red ? e.message : "Este navegador no permite avisos."); }
}
async function borrarAvisos() {
  try { const s = reg && await reg.pushManager?.getSubscription(); if (s) { await api("avisos", { sub: s.toJSON(), quitar: true }); await s.unsubscribe(); } } catch { /* igual sale */ }
  avisos = false;
}
const invita = () => IOS && !INSTALADA ? `<div class="inv">${I("mas")}<span>Instalala para abrirla como app y recibir avisos.</span>${B("instalar", 0, "Cómo", "p")}</div>` : puede() && Notification.permission === "default" ? `<div class="inv">${I("cam")}<span>${S.yo.rol === "local" ? "Enterate de los problemas" : "Enterate de cada pedido"} aunque tengas el celular bloqueado.</span>${B("avisos", 0, "Activar", "p")}</div>` : "";

// ---------- pedidos ----------
const sinMapa = () => S.yo.rol === "jefe" || S.yo.rol === "caja"; // no manejan envíos: ni mapa ni avisos
const by = (i) => String(i).startsWith("r:") ? (S.r || []).find((o) => "r:" + o.id === i) : S.o.find((o) => o.id === +i), clave = (o) => o.ret ? "r:" + o.id : o.id, vivo = (o) => ["pend", "camino", "llego"].includes(o.st);
const dir = (o) => corta(o.calle) + (o.alt ? " " + o.alt : "") + (o.esq ? (o.alt ? ", esquina " : " y ") + corta(o.esq) : "");
const tit = (o) => o.ret ? o.nom || o.tel || "Retiro " + o.id : dir(o);
const nodos = new Map(), nodo = (x, y) => { const k = x + "," + y; if (!nodos.has(k)) { if (nodos.size > 500) nodos.clear(); nodos.set(k, M.near(x, y)); } return nodos.get(k); };
const activo = (c) => S.o.find((o) => o.cad === c && (o.st === "camino" || o.st === "llego"));
const donde = (c) => { const C = S.c[c]; if (S.yo.rol === "cadete" && gps.pos) return gps.pos; return C.t && Date.now() - desfase - C.t < 36e5 ? C : { x: 0, y: 0 }; };
const falta = (c, o) => !mapa ? 0 : M.from(nodo(donde(c).x, donde(c).y)).T[nodo(o.x, o.y)];
const pend = (c, sin) => S.o.filter((o) => o.cad === c && o.st === "pend" && o.id !== sin), nd = (l) => l.map((o) => nodo(o.x, o.y));
const orden = (l, p) => { if (!mapa) return l; return M.tour(nd(l), nodo(p.x, p.y), false).ord.map((i) => l[i]); };
// primero lo que ya lleva encima; lo asignado después de salir va en la próxima salida, desde el local
const cola = (c) => { const a = activo(c), l = pend(c); return (a ? [a] : []).concat(orden(l.filter((o) => o.sale), a || donde(c)), orden(l.filter((o) => !o.sale), LOC())); };
// segundos hasta que el cadete llega a este pedido, contando las entregas de antes. Sin ubicación o sin haber salido no se inventa nada
const demora = (o) => {
  const c = o.cad, a = c >= 0 && activo(c), C = S.c[c]; if (!mapa || !a || o.st === "llego" || !(S.yo.rol === "cadete" ? gps.pos : C.on && C.t)) return null;
  if (a.id === o.id) return falta(c, o); if (!o.sale) return null;
  const l = pend(c).filter((x) => x.sale), t = M.tour(nd(l), nodo(a.x, a.y), false);
  return (a.st === "llego" ? 0 : falta(c, a)) + M.PARADA + t.lle[t.ord.findIndex((i) => l[i].id === o.id)];
};
const cuantos = (c, sin) => S.o.filter((o) => o.cad === c && vivo(o) && o.id !== sin).length;
function sugerir(p, sin) { // el cadete conectado que lo entregaría antes
  let b = -1, m = 1e12;
  S.c.forEach((C, c) => {
    if (!C.on || cuantos(c, sin) >= MAX) return;
    const a = activo(c), q = a || donde(c), l = pend(c, sin), ya = M.tour(nd(l.filter((o) => o.sale)), nodo(q.x, q.y), false), u = ya.ord.length ? nd(l.filter((o) => o.sale))[ya.ord.at(-1)] : nodo(q.x, q.y);
    // termina lo que lleva, vuelve al local a buscarlo y sale
    const t = (a ? falta(c, a) + M.PARADA : 0) + ya.t + M.from(u).T[M.local] + M.tour(nd(l.filter((o) => !o.sale)).concat(nodo(p.x, p.y)), M.local, false).t;
    if (t < m) { m = t; b = c; }
  });
  return b;
}
const min = (t) => { const m = Math.max(1, Math.round(t / 60)); return m === 1 ? "1 minuto" : m + " minutos"; };
const sinVer = (o) => o.cob === 2 || o.cob === 0 && !o.bil && S.yo.rol !== "cadete"; // transferencia sin billetera confirmada
const todo = (o) => o.total + (o.envio || 0); // lo que paga el cliente: productos más envío
const pago = (o) => o.ret && o.cob === 1 ? (o.st === "ok" ? "Pagó " : "Paga al retirar ") + $$(o.total) + (o.st === "ok" ? " en efectivo" : "") : o.cob === 1 ? "Cobrar " + $$(todo(o)) + (o.con > todo(o) ? `, paga con ${$$(o.con)} (vuelto ${$$(o.con - todo(o))})` : " en efectivo") : sinVer(o) ? "Transferencia sin verificar" : "Ya pagó" + (S.yo.rol !== "cadete" && o.bil ? " por " + S.bils[o.bil] : "");
const conEnvio = (o) => o.envio && (o.cob === 1 || S.yo.rol === "local") ? `<small>${o.cob === 1 ? "Incluye" : "Envío:"} ${$$(o.envio)}${o.cob === 1 ? " de envío" : ""}</small>` : "";
// cada renglón con su cantidad ("2x"); los combos van enmarcados para que no se pasen por alto
const CANT = /^(\d{1,2})(?:\s*x)?\s+(?!up\b|kg\b|lts?\b|litros?\b)(?=\S)/i, COMBO = /\+|\b(combo|promo)/i;
const renglones = (t) => t.split("\n").filter((x) => x.trim()).map((x) => { x = x.trim(); const m = x.match(CANT); return `<div class="rg${COMBO.test(x) ? " combo" : ""}">${m ? `<b>${m[1]}x</b>` : ""}<span>${esc(m ? x.slice(m[0].length) : x)}</span></div>`; }).join("");
const items = (o) => renglones(o.items), sub = (o) => { const t = [o.ref, o.nom].filter(Boolean).join(" · "); return t ? `<div class="ref">${esc(t)}</div>` : ""; };
const B = (a, id, t, c = "", x = "") => `<button type="button" data-a="${a}" data-id="${id}" class="${c}" ${x}>${t}</button>`;
const EST = { sin: "Sin cadete", pend: "Pendiente", camino: "En camino", llego: "Llegó al domicilio", ok: "Entregado", no: "Cancelado" };
const obs = (o) => o.obs.map((x) => `<div class="obs">${hora(x.h)} · ${esc(x.t)}</div>`).join("");
const telefono = (o) => { let d = o.tel.replace(/\D/g, ""); if (d.length >= 12) d = d.replace(/^549?/, ""); d = d.replace(/^0/, "").replace(/^15(?=\d{7}$)/, ""); if (d.length === 7) d = "342" + d; // sin característica es de Santa Fe
  if (d.length === 12) d = d.replace(/^(11|\d{3}|\d{4})15/, "$1"); return d.length === 10 ? "549" + d : ""; };
const wa = (o, q, t) => { const d = telefono(o); return d ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${d}${t ? "?text=" + encodeURIComponent(t) : ""}">${q}</a>` : ""; };

// ---------- pantallas ----------
const I = (n) => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const linea = (o) => esc(o.items.split("\n").map((x) => x.trim().replace(CANT, "$1x ")).join(", "));
const cobro = (o) => o.cob === 1 ? $$(todo(o)) : sinVer(o) ? '<em class="ojo">Transferencia</em>' : "Pagado";
const hace = (o) => { const m = Math.floor((Date.now() - desfase - o.t) / 6e4); return m < 1 ? "" : m < 60 ? `, hace ${m} min` : `, hace ${Math.floor(m / 60)} h ${m % 60} min`; };
const corto = (t) => Math.max(1, Math.round(t / 60)) + " min";
const efectivo = (c) => S.o.filter((o) => o.cad === c && o.st === "ok" && o.cob === 1 && !o.rend).reduce((s, o) => s + todo(o), 0);
const DIBUJO = { vaso: '<div class="vaso"></div>', moto: `<div class="escena">${I("reparto")}</div>`, ok: `<div class="tilde"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.500 4 4 8-9"/></svg></div>` };
const vacio = (i, t, s) => `<div class="empty">${DIBUJO[i]}<b>${t}</b><span>${s}</span></div>`;
function estado(o) { // en qué anda el pedido, en pocas palabras
  const q = o.cad >= 0 && S.yo.rol === "local" ? "Cadete " + (o.cad + 1) : "";
  if (o.st === "ok" || o.st === "no") return `${EST[o.st]} ${hora(o.h)}${q ? ", " + q.toLowerCase() : ""}`;
  if (o.st === "sin") return "Sin cadete" + hace(o);
  const t = demora(o), e = (o.st === "llego" ? "en el domicilio" : t !== null ? (q ? "llega en " : "llegás en ") + corto(t) : o.st === "camino" ? "en camino" : activo(o.cad) ? o.sale ? "va después" : "próxima salida" : "por salir" + (q ? hace(o) : ""));
  return q ? q + ": " + e : e[0].toUpperCase() + e.slice(1);
}
const PASO = { sin: 0, pend: 1, camino: 2, llego: 3 }, tarda = (o) => o.st === "sin" && Date.now() - desfase - o.t > 6e5; // más de 10 minutos sin cadete
// tarjeta de un pedido; al tocarla se abre el detalle. n: número de parada
function ped(o, n) {
  const p = PASO[o.st];
  return `<button type="button" class="ped" data-a="ver" data-id="${o.id}" style="--c:${o.cad >= 0 && p !== undefined ? COL[o.cad] : "var(--mut)"}"><span class="nu">${n || I(o.st === "ok" ? "ok" : o.st === "no" ? "no" : "bolsa")}</span><span class="tx"><b>${esc(dir(o))}</b><span class="li">${linea(o)}</span><span class="es${tarda(o) ? " tarde" : ""}">${estado(o)}</span></span><span class="pl">${cobro(o)}</span>${p ? `<span class="pr" aria-hidden="true" style="--a:${[0, 0, 55, 100][p]}%">${I("reparto")}</span>` : ""}</button>`;
}
const porVer = () => S.o.filter((o) => o.st === "ok" && sinVer(o)); // ya entregados y todavía sin saber si la plata llegó
const sinCad = () => S.o.filter((o) => o.st === "sin"), fallidos = () => S.o.filter((o) => o.st === "no" && !o.cerr);
// pedidos para pasar a buscar: los carga el local y los cobra quien esté en el mostrador
const espera = () => (S.r || []).filter((o) => o.st === "esp");
const tarR = (o) => `<button type="button" class="ped" data-a="verR" data-id="r:${o.id}" style="--c:${o.st === "ok" ? "var(--mut)" : "#1f1f22"}"><span class="nu">${I(o.st === "ok" ? "ok" : "bolsa")}</span><span class="tx"><b>${esc(tit(o))}</b><span class="li">${linea(o)}</span><span class="es">${o.st === "ok" ? "Retirado " + hora(o.h + desfase) : "Para retirar" + hace(o)}</span></span><span class="pl">${cobro(o)}</span></button>`;
const MEDIOS = () => [["ef", "Efectivo"], ...Object.entries(S.bils || {})];
function verR(o) {
  const id = clave(o), pagado = o.cob === 0 && o.bil;
  $("d2t").textContent = tit(o);
  $("d2b").innerHTML = `${o.nom && o.tel ? `<div class="ref">${esc(o.tel)}</div>` : ""}<div class="it">${items(o)}</div><div class="pg">${pago(o)}</div>` + (o.st === "ok" ? B("volver", id, "Deshacer el retiro") : (pagado ? B("retirar", id, "Retirado", "g xl") : `<p class="lab">¿Cómo pagó ${$$(o.total)}? Se marca retirado.</p><div class="tres">${MEDIOS().map(([k, n]) => `<button type="button" data-m="${k}">${esc(n)}</button>`).join("")}</div>${B("bille", id, "Ya transfirió, todavía no lo retira")}`) + (S.yo.rol === "local" ? B("ed", id, "Editar") : ""));
  $("d2b").onclick = (e) => { const b = e.target.closest("[data-m],[data-a]"); if (!b) return; $("d2").close(); if (b.dataset.m || b.dataset.a === "retirar") hacer("retirar", { id, m: b.dataset.m }, "Retirado", ["volver", { id }]); else if (b.dataset.a === "volver") hacer("volver", { id }, "Volvió a la espera"); else tocar(b); }; $("d2").showModal();
}
const paraRetirar = () => { const l = espera(); return l.length ? `<h2>Para retirar<small>${l.length}</small></h2>` + l.map(tarR).join("") : ""; };
const L_ = {
  pedidos() {
    const si = sinCad(), en = S.c.flatMap((_, c) => cola(c).map((o, i) => [o, i + 1]));
    let h = invita() + alertas().map((a) => `<div class="al"><p><b>${a.o.cad >= 0 ? "Cadete " + (a.o.cad + 1) + ": " : ""}${esc(a.t)}</b><br>${esc(dir(a.o))}, ${hora(a.h)}</p>${B("visto", a.o.id, "Visto")}</div>`).join("");
    h += fallidos().map((o) => `<div class="al"><p><b>No se entregó: ${esc(o.mot)}</b><br>${esc(dir(o))}</p><div class="row">${B("asignar", o.id, "Mandar de nuevo")}${B("cerrar", o.id, "Dejar cancelado")}</div></div>`).join("");
    const re = paraRetirar(), ve = porVer(); if (ve.length) h += `<h2>Entregados sin verificar el pago</h2>` + ve.map((o) => `<div class="con">${ped(o)}${B("bille", o.id, "Transferencia recibida")}</div>`).join("");
    if (si.length) h += `<h2>Sin cadete</h2>` + si.map((o) => `<div class="con">${ped(o)}${B("asignar", o.id, "Asignar cadete", "p")}</div>`).join("");
    if (en.length) h += `<h2>En reparto<small>${en.length}</small></h2>` + en.map(([o, n]) => ped(o, n)).join("");
    h += re; return si.length + en.length + ve.length || re ? h : h + vacio("vaso", "No hay pedidos", "Copiá el mensaje de WhatsApp y tocá el botón +.");
  },
  mapa: () => `<div class="hoja tres3">${S.c.map((C, c) => { const a = activo(c), l = cola(c); return `<button type="button" data-t="cadetes" style="--c:${C.on ? COL[c] : "var(--mut)"}"><b><i></i>Cadete ${c + 1}</b><small>${a ? a.st === "llego" ? "en domicilio" : C.on && C.t ? "llega en " + corto(falta(c, a)) : "en camino" : l.length ? l.length + (l.length === 1 ? " pedido" : " pedidos") : C.on ? "libre" : "sin conectar"}</small></button>`; }).join("")}</div>`,
  cadetes: () => S.c.map((C, c) => {
    const l = cola(c), a = activo(c), plata = efectivo(c), hechos = S.o.filter((o) => o.cad === c && o.st === "ok").length, viejo = C.t && Date.now() - desfase - C.t > 9e4;
    const e = a ? a.st === "llego" ? "Está en " + dir(a) : `Va a ${dir(a)}${C.on && C.t && mapa ? ", llega en " + corto(falta(c, a)) : ""}` : l.length ? "Todavía no salió" : C.on ? "Libre" : "Sin conectar";
    return `<div class="caj" style="--c:${C.on ? COL[c] : "var(--mut)"}"><div class="cab"><span class="nu">${I("moto")}</span><div class="tx"><b>Cadete ${c + 1}</b><span class="li">${esc(e)}</span>${C.on ? `<span class="es">${!C.t ? "Buscando su ubicación" : viejo ? "Visto por última vez " + hora(C.t + desfase) : "Ubicación en vivo"}</span>` : ""}</div></div><div class="nus"><span><b>${l.length}</b>por entregar</span><span><b>${hechos}</b>${hechos === 1 ? "entregado" : "entregados"}</span>${plata ? `<span><b>${$$(plata)}</b>en efectivo</span>` : ""}</div>${plata && !l.length ? B("rinde", c, "Recibí " + $$(plata), "g") : ""}${C.ses ? B("cortar", c, "Cerrar su sesión", "fino") : ""}</div>`;
  }).join(""),
  fin() {
    const f = S.o.filter((o) => o.st === "ok").sort((a, b) => b.h - a.h); // lo cancelado no va al historial
    const ok = f, prom = ok.length ? Math.max(1, Math.round(ok.reduce((s, o) => s + o.h - o.t, 0) / ok.length / 6e4)) : 0, cobrado = ok.reduce((s, o) => s + (o.cob === 1 ? todo(o) : 0), 0);
    return (ok.length ? `<div class="caj"><div class="nus"><span><b>${ok.length}</b>${ok.length === 1 ? "entregado" : "entregados"}</span><span><b>${prom < 60 ? prom + " min" : Math.floor(prom / 60) + " h " + prom % 60}</b>demora promedio</span>${cobrado ? `<span><b>${$$(cobrado)}</b>en efectivo</span>` : ""}</div></div>` : "") + (f.length ? f.map((o) => ped(o)).join("") : vacio("vaso", "Todavía no hay entregas", "Acá quedan los pedidos entregados.")) + retirados() + `<h2>Otro día</h2><div class="par"><input type="date" id="fecha" aria-label="Día" value="${hist ? hist.d : ""}">${B("dia", 0, "Buscar")}</div>` + (hist ? hist.o.length ? hist.o.map((o) => ped(o)).join("") : '<p class="nota">Ese día no tiene pedidos archivados.</p>' : "");
  },
};
// ---------- ingresos (jefes) ----------
// Lo recibido por cada medio incluye el envío, para poder compararlo con la billetera; los envíos se muestran aparte porque se arreglan con los cadetes.
let per = null; // período traído: {t: sección, d: desde, n: días, ing}
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mueve = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), decir = (d) => +d.slice(8) + " de " + MESES[+d.slice(5, 7) - 1];
const monto = (x) => x.p + x.e, nombre = (m) => m === "ef" ? "Efectivo" : S.bils[m] || m, vale = (l) => l.filter((x) => !x.x), suma = (l, f = monto) => l.reduce((s, x) => s + f(x), 0);
function rango() { const h = S.dia; if (tab === "semana") return [mueve(h, -6), 7]; const m = per && per.t === "mes" ? per.d : h.slice(0, 8) + "01"; return [m, new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate()]; }
async function traer(v, b) {
  if (tab === "dia" && !v) { per = null; return; }
  const t = tab, [d, n] = !v ? (per = null, rango()) : t === "mes" ? [v + "-01", new Date(+v.slice(0, 4), +v.slice(5, 7), 0).getDate()] : [v, 1];
  try { const j = await api("ingresos", { d, n }); if (!S || tab !== t) return; per = { t, d, n, ing: j.ing }; b?.focus(); pintar(); } catch (x) { toast(x.message); }
}
const actual = () => per && per.t === tab ? per.ing : tab === "dia" ? S.ing : null;
const deDonde = (x) => x.g === "t" ? "Venta en la tienda" : (x.g ? "Retiro " : "Envío ") + x.n;
function resumenIng(l) {
  const v = vale(l), an = l.filter((x) => x.x), en = suma(v, (x) => x.e), dev = v.filter((x) => x.c);
  const f = (k, n, t, c) => `<button type="button" class="fi" data-a="libro" data-id="${k}"><span><b>${n}</b><small>${c}</small></span><b>${t}</b></button>`, cant = (n, a, b) => n === 1 ? "1 " + a : n + " " + b;
  return `<div class="caj"><div class="tot"><span>Ingresos</span><b>${$$(suma(v) - en)}</b><small>${en ? `Aparte entraron ${$$(en)} del precio de los envíos.` : cant(v.length, "cobro", "cobros")}</small></div></div>`
    + `<div class="caj filas">${[...Object.keys(S.bils), "ef"].map((m) => { const y = v.filter((x) => x.m === m); return f(m, esc(nombre(m)), $$(suma(y)), cant(y.length, "cobro", "cobros") + (y.some((x) => x.e) ? ", con el precio del envío" : "")); }).join("")}</div>`
    + (v.length ? `<div class="caj"><div class="nus">${[["", "envíos"], ["r", "retiros"], ["t", "tienda"]].map(([g, t]) => `<span><b>${$$(suma(v.filter((x) => (x.g || "") === g), (x) => x.p))}</b>${t}</span>`).join("")}</div></div>` : "")
    + (dev.length ? `<div class="al"><p><b>Cancelados con la plata ya recibida: ${$$(suma(dev))}</b><br>${dev.map((x) => `${deDonde(x)}, ${esc(nombre(x.m))}`).join(". ")}. Fijate si hay que devolverla.</p></div>` : "")
    + (an.length ? `<div class="caj filas">${f("x", "Anulados y borrados", an.length, "No suman")}</div>` : "");
}
const J_ = {
  dia() {
    const otro = per && per.t === "dia", l = actual(), por = S.por, mano = S.mano.reduce((a, b) => a + b, 0);
    let h = otro ? `<h2>${decir(per.d)}</h2>` : ""; h += resumenIng(l);
    if (!otro) h += (por.length ? `<div class="caj filas"><div class="fi"><span><b>Transferencias por verificar</b><small>${por.length === 1 ? "1 pedido" : por.length + " pedidos"}, todavía no suman</small></span><b>${$$(suma(por))}</b></div></div>` : "") + (mano ? `<div class="caj filas"><div class="fi"><span><b>Efectivo que tienen los cadetes</b><small>Ya está contado en Efectivo</small></span><b>${$$(mano)}</b></div></div>` : "");
    return h + `<p class="nota">El día va de 6 de la mañana a 6 de la mañana.</p><h2>Otro día</h2><div class="par"><input type="date" id="fecha" aria-label="Día" value="${otro ? per.d : ""}">${B("periodo", 0, "Buscar")}</div>`;
  },
  semana() { const l = actual(); return l ? resumenIng(l) + porDia(l) : '<p class="nota">Buscando…</p>'; },
  mes() { const l = actual(); return l ? `<h2>${MESES[+per.d.slice(5, 7) - 1]} de ${per.d.slice(0, 4)}</h2>` + resumenIng(l) + porDia(l) + `<h2>Otro mes</h2><div class="par"><input type="month" id="fecha" aria-label="Mes" value="${per.d.slice(0, 7)}">${B("periodo", 0, "Buscar")}</div>` : '<p class="nota">Buscando…</p>'; },
};
const porDia = (l) => { const g = {}; vale(l).forEach((x) => { g[x.d] = (g[x.d] || 0) + x.p; }); const k = Object.keys(g).sort().reverse(); return k.length ? `<h2>Por día</h2><div class="caj filas">${k.map((d) => `<div class="fi"><span>${decir(d)}</span><b>${$$(g[d])}</b></div>`).join("")}</div>` : ""; };
function libro(m) { // los cobros de una billetera, o lo anulado con su motivo
  const l = (actual() || []).filter((x) => m === "x" ? x.x : x.m === m && !x.x).sort((a, b) => (b.xh || b.h) - (a.xh || a.h));
  $("d2t").textContent = m === "x" ? "Anulados y borrados" : nombre(m); $("d2b").onclick = null;
  $("d2b").innerHTML = l.length ? `<div class="filas">${l.map((x) => `<div class="fi"><span>${deDonde(x)}${x.x ? (x.m ? ", " + esc(nombre(x.m)) : ", sin cobrar") : ""}<small>${tab === "dia" ? "" : decir(x.d) + ", "}${hora((x.xh || x.h) + desfase)}, ${esc(x.xq || x.q)}${x.e ? `, envío ${$$(x.e)}` : ""}${x.x ? "<br>" + esc(x.x) : ""}</small></span><b>${$$(monto(x))}</b></div>`).join("")}</div>` : '<p class="nota">No hay cobros.</p>'; $("d2").showModal();
}
const retirados = () => { const l = (S.r || []).filter((o) => o.st === "ok").sort((a, b) => b.h - a.h); return l.length ? `<h2>Retirados<small>${l.length}</small></h2>` + l.map(tarR).join("") : ""; };

// ---------- caja ----------
const deTienda = () => S.ing.filter((x) => x.g === "t" && !x.x).sort((a, b) => b.h - a.h);
const K_ = {
  cobrar() {
    const l = deTienda().slice(0, 8);
    return `<div class="caj"><label class="mo">¿Cuánto cobraste?<input id="mo" inputmode="numeric" autocomplete="off" placeholder="$0"></label><div class="tres">${MEDIOS().map(([k, n]) => B("vender", k, esc(n), "p")).join("")}</div></div>` + (l.length ? `<h2>Últimas ventas</h2><div class="caj filas">${l.map((x) => `<button type="button" class="fi" data-a="anular" data-id="${esc(x.i)}"><span>${esc(nombre(x.m))}<small>${hora(x.h + desfase)}</small></span><b>${$$(x.p)}</b></button>`).join("")}</div><p class="nota">Si te equivocaste, tocá la venta para anularla.</p>` : "");
  },
  retiros() { return (paraRetirar() || vacio("vaso", "Nada para retirar", "Los pedidos los carga el local.")) + retirados(); },
  dia: () => resumenIng(S.ing) + '<p class="nota">El día va de 6 de la mañana a 6 de la mañana.</p>',
};
const digitos = (v) => v.replace(/\D/g, "").slice(0, 8);
addEventListener("input", (e) => { if (e.target.id === "mo") { const d = digitos(e.target.value); e.target.value = d ? $$(+d) : ""; } });
function vender(m) {
  const p = +digitos($("mo").value); if (!p) { $("mo").focus(); return toast("Escribí el monto."); }
  const k = nuevaClave(); $("mo").value = ""; $("mo").blur(); // sin esto, en iPhone el cuadro sigue activo y la lista no se actualiza
  hacer("vender", { k, m, p }, `${$$(p)} en ${nombre(m)}`, ["anular", { i: "t" + k, d: diaCaja(Date.now() - desfase), t: "Se deshizo al momento" }]);
}
function anular(i) {
  const x = S.ing.find((y) => y.i === i); if (!x) return;
  $("d2t").textContent = "¿Anular esta venta?"; $("d2b").innerHTML = `<p class="msg"><b>${$$(x.p)}</b> · ${esc(nombre(x.m))}, ${hora(x.h + desfase)}</p><div class="asi">${["Monto equivocado", "Pagó de otra forma", "Está repetida", "Devolvió la compra"].map((t) => `<button type="button" data-m="${t}">${t}</button>`).join("")}</div>`;
  $("d2b").onclick = (e) => { const b = e.target.closest("[data-m]"); if (!b) return; $("d2").close(); hacer("anular", { i, d: x.d, t: b.dataset.m }, "Venta anulada. Si hace falta, cargala de nuevo."); }; $("d2").showModal();
}
const irA = (o) => `https://www.google.com/maps/dir/?api=1&destination=${(M.lat - o.y / M.ky).toFixed(6)},${(M.lon + o.x / M.kx).toFixed(6)}`;
const boton = (o, n) => o.st !== "pend" ? B("ok", o.id, o.cob === 1 ? "Entregado, cobré " + $$(todo(o)) : "Entregado", "g xl") : B("ir", o.id, n > 1 ? `Salgo con los ${n} pedidos` : "Salgo", "p xl");
const gpsMal = () => gps.pide ? `<div class="inv">${I("mapa")}<span>Activá la ubicación y, cuando pregunte, tocá Permitir.</span>${B("gps", 0, "Activar", "p")}</div>` : gps.no ? `<div class="al"><p><b>La ubicación está bloqueada</b><br>El local no puede ver por dónde vas.</p><div class="row">${B("gps", 0, "Probar de nuevo")}${B("gpsayuda", 0, "Cómo activarla")}</div></div>` : gps.err ? `<p class="msg">${esc(gps.err)}</p>` : "";
const C_ = {
  pedidos() {
    const c = S.yo.c, l = cola(c), o = l[0], plata = efectivo(c);
    if (!o) return invita() + gpsMal() + (plata ? vacio("ok", "Terminaste", `Volvé al local y entregá ${$$(plata)}.`) : vacio("moto", "No tenés pedidos", "Cuando llegue uno, suena.")) + '<p class="nota">El local ve dónde estás mientras tengas esta página abierta.</p>';
    const va = o.st !== "pend", tel = o.tel && o.tel.replace(/[^\d+]/g, ""), d = telefono(o);
    return invita() + gpsMal() + `<div class="caj big" data-k="${o.id}" style="--c:${COL[c]}"><div class="frente"><span class="es">${o.st === "llego" ? "Llegaste" : va ? "Vas para acá" + (gps.pos && mapa ? ", " + corto(falta(c, o)) : "") : "Próxima entrega"}</span><b class="di">${esc(dir(o))}</b>${sub(o)}<div class="calle${o.st === "camino" ? " anda" : ""}" aria-hidden="true" style="--a:${{ camino: .45, llego: .84 }[o.st] || 0}">${I("reparto")}<svg class="ico meta"><use href="#i-mapa"/></svg></div></div>` +
      `<div class="acs">${mapa ? `<a target="_blank" rel="noopener" href="${irA(o)}">${I("ir")}Cómo llegar</a>` : ""}${tel ? `<a href="tel:${esc(tel)}">${I("tel")}Llamar</a>` : ""}${d ? `<a target="_blank" rel="noopener" href="https://wa.me/${d}${va ? "?text=" + encodeURIComponent(`Hola, soy el cadete de Luto Bebidas. ${o.st === "llego" ? "Estoy en la puerta con tu pedido." : "Voy en camino con tu pedido."}`) : ""}">${I("msj")}WhatsApp</a>` : ""}</div>` +
      `<div class="it">${items(o)}</div><div class="pg">${pago(o)}${o.cob === 2 ? ", preguntá al local antes de entregar" : ""}${conEnvio(o)}</div>${obs(o)}${boton(o, l.length)}${va && o.cob && o.total ? B("okm", o.id, o.cob === 1 ? "Entregado, me transfirió" : "Entregado, cobré " + $$(todo(o)) + " en efectivo") : ""}${va ? `<div class="row">${B("obs", o.id, "Observación")}${B("no", o.id, "Cancelado")}</div>` : ""}</div>` +
      (l.length > 1 ? `<h2>Después<small>${l.length - 1}</small></h2>${l.slice(1).map((x, i) => `<div class="con">${ped(x, i + 2)}${B("ir", x.id, "Ir primero a este")}</div>`).join("")}` : "");
  },
  mapa() { const l = cola(S.yo.c), o = l[0]; return gpsMal() + (o ? `<div class="hoja"><div class="cab"><div class="tx"><b>${esc(dir(o))}</b><span class="li">${o.st === "camino" && gps.pos && mapa ? "A unos " + min(falta(S.yo.c, o)) : linea(o)}</span></div><a class="btn" target="_blank" rel="noopener" href="${mapa ? irA(o) : "#"}">${I("ir")}Cómo llegar</a></div>${boton(o, l.length)}</div>` : ""); },
  fin() {
    const f = S.o.filter((o) => o.st === "ok").sort((a, b) => b.h - a.h), plata = efectivo(S.yo.c);
    return (plata ? `<div class="caj"><div class="nus"><span><b>${$$(plata)}</b>para entregar en el local</span></div></div>` : "") + (f.length ? f.map((o) => ped(o)).join("") : vacio("moto", "Todavía no hay entregas", "Acá quedan las que vayas haciendo."));
  },
};
function ver(o) {
  const t = vivo(o) ? demora(o) : null, v = S.yo.rol === "local" && (vivo(o) || o.st === "sin");
  $("d2t").textContent = dir(o);
  $("d2b").innerHTML = `<span class="es">${estado(o)}</span>${sub(o)}${o.tel ? `<a class="btn" href="tel:${esc(o.tel.replace(/[^\d+]/g, ""))}">${I("tel")}Llamar al ${esc(o.tel)}</a>` : ""}<div class="it">${items(o)}</div><div class="pg">${pago(o)}${conEnvio(o)}</div>${o.mot ? `<div class="ref">${esc(o.mot)}</div>` : ""}${obs(o)}` + (v ? `${o.st === "sin" || o.st === "pend" ? B("asignar", o.id, o.st === "sin" ? "Asignar cadete" : "Cambiar cadete") : ""}${o.st !== "sin" && (o.st !== "pend" || t !== null) ? wa(o, "Avisar al cliente", `Hola, somos Luto Bebidas. Tu pedido ya ${o.st === "llego" ? "está en tu puerta" : "va en camino" + (t !== null ? ` y llega en unos ${min(t)}` : "")}.`) : ""}${B("ed", o.id, "Editar")}` : "") + (S.yo.rol === "local" && o.cob !== 1 && by(o.id) ? B("bille", o.id, sinVer(o) ? "Transferencia recibida" : "Cambiar billetera") : "");
  $("d2b").onclick = (e) => { const b = e.target.closest("[data-a]"); if (b) { $("d2").close(); tocar(b); } }; $("d2").showModal();
}
const LOC = () => ({ x: 0, y: 0, c: "#111", t: "L", local: true });
const ruta = (a, o) => [[a.x, a.y], ...M.path(nodo(a.x, a.y), nodo(o.x, o.y)), [o.x, o.y]];
function enMapa() {
  const P = [LOC()], R = [];
  if (S.yo.rol === "local") {
    S.o.filter((o) => o.st === "sin").forEach((o) => P.push({ id: o.id, x: o.x, y: o.y, c: "#666", t: "" }));
    S.c.forEach((C, c) => { const a = activo(c); cola(c).forEach((o, i) => P.push({ id: o.id, x: o.x, y: o.y, c: COL[c], t: i + 1 })); if (C.on && C.t) { if (a && a.st === "camino") R.push({ c: COL[c], p: ruta(C, a) }); P.push({ x: C.x, y: C.y, c: Date.now() - desfase - C.t > 9e4 ? "#777" : COL[c], t: "C" + (c + 1), moto: true, k: "c" + c }); } });
  } else {
    const c = S.yo.c, l = cola(c); l.slice().reverse().forEach((o) => { const i = l.indexOf(o); P.push({ id: o.id, x: o.x, y: o.y, c: COL[c], t: i + 1, big: !i }); });
    if (gps.on && gps.pos) { if (l[0] && l[0].st !== "llego") R.push({ c: COL[c], p: ruta(gps.pos, l[0]) }); P.push({ ...gps.pos, c: COL[c], t: "Yo", moto: true, k: "yo" }); }
  }
  mapa.pins = P; mapa.routes = R; mapa.pie = $("main").classList.contains("lleno") ? $("app").offsetHeight + 90 : 0; $("mapa").style.setProperty("--pie", mapa.pie + "px");
  const k = S.o.map((o) => o.id + o.st + o.cad).join() + S.c.map((C) => C.on && !!C.t) + !!gps.pos + tab; // sólo reencuadra si cambió algo importante
  if (k !== firmaPins) { firmaPins = k; mapa.fit(); } else mapa.draw();
  deslizar(P);
}
const quieto = matchMedia("(prefers-reduced-motion:reduce)"), visto = {};
function deslizar(P) { // los cadetes se mueven por el mapa en vez de saltar
  const t0 = performance.now(), mov = P.filter((p) => p.k).map((p) => { const de = visto[p.k] || p, a = { x: p.x, y: p.y }, d = Math.hypot(de.x - a.x, de.y - a.y); return d > 2 && d < 3000 && !quieto.matches ? { p, de: { x: de.x, y: de.y }, a } : (visto[p.k] = a, null); }).filter(Boolean);
  if (!mov.length) return;
  const paso = (t) => { if (mapa.pins !== P) return; const f = Math.min(1, Math.max(0, (t - t0) / 900)), s = f * f * (3 - 2 * f); for (const m of mov) { m.p.x = m.de.x + (m.a.x - m.de.x) * s; m.p.y = m.de.y + (m.a.y - m.de.y) * s; visto[m.p.k] = { x: m.p.x, y: m.p.y }; } mapa.draw(); if (f < 1) requestAnimationFrame(paso); };
  paso(t0);
}
// las tarjetas nuevas entran y las que cambian de lugar se corren; nunca frena los toques
const claves = () => new Map([...$("app").children].map((e) => [e.dataset.k || e.dataset.id || e.querySelector("[data-id]")?.dataset.id, e]).filter((x) => x[0] > 0));
function animar(antes) {
  if (quieto.matches) return;
  for (const [k, e] of claves()) { const y = antes.get(k), d = y === undefined ? 0 : y - e.offsetTop; if (y === undefined) e.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "ease-out" }); else if (d) e.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], { duration: 260, easing: "ease-out" }); }
}
const ancho = matchMedia("(min-width:900px)"); ancho.addEventListener("change", () => S && pintar());
const BARRA = { local: [["pedidos", "bolsa", "Pedidos"], ["mapa", "mapa", "Mapa"], 0, ["cadetes", "moto", "Cadetes"], ["fin", "ok", "Terminados"]], cadete: [["pedidos", "bolsa", "Pedidos"], ["mapa", "mapa", "Mapa"], ["fin", "ok", "Hechos"]], jefe: [["dia", "plata", "Hoy"], ["semana", "fecha", "7 días"], ["mes", "fecha", "Mes"]], caja: [["cobrar", "plata", "Cobrar"], ["retiros", "bolsa", "Retiros"], ["dia", "fecha", "Hoy"]] };
const insignia = (n) => { try { (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch(() => {}); } catch { /* no se puede */ } }; // número sobre el ícono de la app
function fiesta() { // tilde grande al entregar; no frena los toques
  if (quieto.matches) return; const d = document.createElement("div"); d.id = "fiesta"; d.setAttribute("aria-hidden", "true"); d.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.500 4 4 8-9"/></svg>'; document.body.append(d);
  d.animate([{ transform: "scale(.4)", opacity: 0 }, { transform: "scale(1.06)", opacity: 1, offset: .25 }, { transform: "scale(1)", opacity: 1, offset: .7 }, { transform: "scale(1.15)", opacity: 0 }], { duration: 950, easing: "ease-out" }).onfinish = () => d.remove();
}
function pintar() {
  if (!S) return;
  if (!tab) try { tab = sessionStorage.getItem("luto:tab"); } catch { /* arranca en la primera */ }
  if (!BARRA[S.yo.rol].some((x) => x && x[0] === tab)) tab = BARRA[S.yo.rol][0][0];
  const L = S.yo.rol === "local", dos = L && ancho.matches; if (dos && tab === "mapa") tab = "pedidos"; // en la compu el mapa está siempre a la vista
  const m = $("main").classList; m.toggle("dos", dos); m.toggle("lleno", tab === "mapa"); $("otras").hidden = !L; $("quien").textContent = L ? "Local" : S.yo.rol === "jefe" ? "Ingresos" : S.yo.rol === "caja" ? "Caja" : "Cadete " + (S.yo.c + 1);
  const n = L ? alertas().length + fallidos().length + sinCad().length + porVer().length : S.yo.rol === "caja" ? espera().length : S.o.filter(vivo).length; document.title = (n ? `(${n}) ` : "") + "Luto Envíos"; insignia(n);
  const nav = BARRA[S.yo.rol].filter((x) => !x || !dos || x[0] !== "mapa").map((x) => x ? `<button type="button" data-t="${x[0]}" ${x[0] === tab ? 'aria-current="page"' : ""}>${I(x[1])}<span>${x[2]}</span>${(x[0] === "pedidos" || x[0] === "retiros") && n ? `<em>${n}</em>` : ""}</button>` : `<button type="button" class="mas" data-a="pegar" data-id="0" aria-label="Cargar pedido">${I("mas")}</button>`).join("");
  if (nav !== barra) { const f = $("barra").contains(document.activeElement) && document.activeElement.dataset.t; barra = nav; $("barra").innerHTML = nav; if (f) $("barra").querySelector(`[data-t="${f}"]`)?.focus(); }
  const h = { local: L_, cadete: C_, jefe: J_, caja: K_ }[S.yo.rol][tab]();
  $("mapa").hidden = !mapa || !(dos || tab === "mapa");
  if (h !== dibujo && !["fecha", "mo"].includes(document.activeElement?.id)) { const mo = $("mo")?.value, v = $("fecha")?.value, f = $("app").contains(document.activeElement) && document.activeElement.dataset, q = f && f.a ? `[data-a="${f.a}"][data-id="${f.id}"]` : ""; const antes = new Map([...claves()].map(([k, e]) => [k, e.offsetTop])), misma = dibujo && pantalla === tab; dibujo = h; pantalla = tab; $("app").innerHTML = h; if (misma) animar(antes); else if (!quieto.matches) [...$("app").children].slice(0, 8).forEach((e, i) => e.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 220, delay: i * 25, easing: "cubic-bezier(.23,1,.32,1)", fill: "backwards" })); if (v && $("fecha")) $("fecha").value = v; if (mo && $("mo")) $("mo").value = mo; if (q) $("app").querySelector(q)?.focus({ preventScroll: true }); }
  if (!$("mapa").hidden) enMapa();
  despierta();
}
const ponerTab = (t) => { tab = t; try { sessionStorage.setItem("luto:tab", t); } catch { /* no se recuerda */ } }; // al actualizar queda en la misma sección
const seccion = (t) => { if (!S || t === tab) return scrollTo({ top: 0, behavior: "smooth" }); ponerTab(t); pintar(); scrollTo(0, 0); if (S.yo.rol === "jefe") traer(); };
let pantalla = "", volver = null;
function toast(m, d) { clearTimeout(timer); volver = d || null; $("toast").hidden = false; $("toast").firstElementChild.textContent = m; $("undo").hidden = !d; $("undo").textContent = typeof d === "function" ? "Seguir" : "Deshacer"; timer = setTimeout(() => { $("toast").hidden = true; }, d ? 9000 : 5000); }
$("undo").addEventListener("click", () => { const v = volver; $("toast").hidden = true; if (typeof v === "function") v(); else if (v) hacer(v[0], v[1], "Deshecho"); });
let ocupado = false;
async function tocar(b) {
  if (!S || ocupado) return;
  const { a, id } = b.dataset, o = by(id) || (hist && hist.o.find((x) => x.id === +id));
  if (a === "ver") return o && ver(o);
  if (a === "avisos") return anotar(true); if (a === "instalar") return instalar(); if (a === "gpsayuda") return ayudaGps(); if (a === "gps") { ubicar(); return pintar(); } if (a === "asignar") return asignar(o); if (a === "cortar") return cortar(+id); if (a === "obs" || a === "no") return motivo(o, a === "no");
  if (a === "verR") return o && verR(o); if (a === "vender") return vender(id); if (a === "anular") return anular(id);
  if (a === "bille") return billetera(o); if (a === "libro") return libro(id); if (a === "periodo") return traer($("fecha").value, b);
  if (a === "dia") { const d = $("fecha").value; if (!d) return toast("Elegí un día."); try { hist = { d, o: (await api("dia", { d })).o.filter((x) => x.st === "ok") }; b.focus(); pintar(); } catch (x) { toast(x.message); } return; }
  if (a === "pegar" || a === "ed") {
    let t = ""; if (a === "pegar") try { t = (await navigator.clipboard.readText()).trim(); } catch { /* sin permiso: se pega a mano */ }
    try { await mapear(); } catch { return toast("No se pudo cargar el mapa. Revisá internet."); }
    return abrir(a === "ed" ? o : null, t === ultimo ? "" : t); // lo ya cargado no se ofrece otra vez
  }
  ocupado = true; b.disabled = true;
  if (a === "rinde") await hacer("rinde", { c: +id, ids: S.o.filter((x) => x.cad === +id && x.st === "ok" && x.cob === 1 && !x.rend).map((x) => x.id) }, "Efectivo recibido");
  else if (a === "ok" || a === "okm") { fiesta(); await hacer("ok", { id: +id, sig: siguiente(+id), ...(a === "okm" ? { med: o.cob === 1 ? 2 : 1 } : {}) }, "Entregado", ["reabrir", { id: +id }]); }
  else { if (a === "ir") auto = 0; await hacer(a, { id: +id, ...(a === "visto" ? { n: o.obs.length } : {}) }, { cerrar: "Quedó cancelado" }[a]); }
  ocupado = false; if (b.isConnected) b.disabled = false;
  if (["ok", "okm", "ir"].includes(a)) scrollTo(0, 0);
}
const siguiente = (id) => cola(S.yo.c).find((x) => x.id !== id && x.st === "pend" && x.sale)?.id;
for (const i of ["main", "barra"]) $(i).addEventListener("click", (e) => { const b = e.target.closest("[data-a],[data-t]"); if (b) b.dataset.t ? seccion(b.dataset.t) : tocar(b); });

// ---------- ventanas chicas ----------
const opc = (p, sin, act) => { return S.c.map((C, c) => { const n = cuantos(c, sin); return `<button type="button" data-c="${c}" style="--c:${COL[c]}" aria-pressed="${act === c}" ${n >= MAX ? "disabled" : ""}><i></i>Cadete ${c + 1}<small>${n ? n + (n === 1 ? " pedido" : " pedidos") : C.on ? "libre" : "sin conectar"}</small></button>`; }).join(""); };
function asignar(o) {
  $("d2t").textContent = "¿Quién lleva este pedido?"; $("d2b").innerHTML = `<p class="msg">${esc(dir(o))}</p><div class="asi">${opc(o, o.id, o.cad)}</div>`;
  $("d2b").onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; $("d2").close(); hacer("asignar", { id: o.id, cad: +b.dataset.c }, `Le llegó al cadete ${+b.dataset.c + 1}`); }; $("d2").showModal();
}
function cortar(c) {
  $("d2t").textContent = `¿Cerrar la sesión del cadete ${c + 1}?`; $("d2b").innerHTML = `<p class="tip">Sirve si perdió el celular o dejó la cuenta abierta. Sus pedidos quedan como están y puede entrar desde otro.</p><button type="button" class="p" data-s>Sí, cerrar su sesión</button>`;
  $("d2b").onclick = (e) => { if (e.target.closest("[data-s]")) { $("d2").close(); hacer("cortar", { c }, `Sesión del cadete ${c + 1} cerrada`); } }; $("d2").showModal();
}
function billetera(o) { // sin billetera no se da por cobrada
  $("d2t").textContent = "¿En qué billetera entró?";
  $("d2b").innerHTML = `<p class="msg">${o.total ? `<b>${$$(todo(o))}</b> · ` : ""}${esc(tit(o))}</p>${o.total ? "" : '<label>Total sin envío<input id="bt" inputmode="numeric" autocomplete="off"></label>'}<div class="asi">${botBil(o.bil)}</div>`;
  $("d2b").onclick = (e) => { const b = e.target.closest("[data-b]"); if (!b) return; const total = o.total ? 0 : plata("bt"); if (!o.total && !total) return $("bt").focus(); $("d2").close(); hacer("verif", { id: clave(o), bil: b.dataset.b, total }, "Quedó en " + S.bils[b.dataset.b]); }; $("d2").showModal();
}
const botBil = (x) => Object.entries(S.bils || {}).map(([k, n]) => `<button type="button" data-b="${k}" aria-pressed="${k === x}">${esc(n)}</button>`).join("");
function borrar() { // queda anotado para los jefes con el motivo
  const id = ed, a = ret ? "quitar" : "borrar"; $("d2t").textContent = "¿Por qué se borra?"; $("d2b").innerHTML = `<div class="asi">${["Está repetido", "Se cargó mal", "Lo canceló el cliente", "No hay stock"].map((t) => `<button type="button" data-m="${t}">${t}</button>`).join("")}</div>`;
  $("d2b").onclick = async (e) => { const b = e.target.closest("[data-m]"); if (!b) return; $("d2").close(); if (await hacer(a, { id, t: b.dataset.m, falso: /repetido|mal/.test(b.dataset.m) }, "Pedido borrado")) { guardado = $("dlg").open; $("dlg").close(); } else $("er").textContent = $("toast").firstElementChild.textContent; }; $("d2").showModal();
}
function motivo(o, no) {
  const L = no ? ["No atiende nadie", "Dirección equivocada", "No quiso el pedido", "No tenía la plata"] : ["No contesta, estoy esperando", "Falta un producto", "Producto equivocado o roto", "Pagó de otra forma"];
  $("d2t").textContent = no ? "¿Por qué se cancela?" : "¿Qué pasó?"; $("d2b").innerHTML = `<div class="asi">${L.map((t) => `<button type="button" data-m="${t}">${t}</button>`).join("")}</div><label>Otra cosa<textarea id="mx" rows="2" maxlength="300"></textarea></label><button type="button" class="p" data-m="" style="width:100%;margin-bottom:8px">Enviar</button>`;
  $("d2b").onclick = async (e) => { const b = e.target.closest("[data-m]"); if (!b) return; const t = b.dataset.m || $("mx").value.trim(); if (!t) return $("mx").focus(); if (await hacer(no ? "no" : "obs", { id: o.id, t, sig: no ? siguiente(o.id) : undefined }, no ? "Cancelado" : "Observación anotada", no ? ["reabrir", { id: o.id }] : null)) $("d2").close(); }; $("d2").showModal();
}
const pasos = (t, l) => { $("d2t").textContent = t; $("d2b").innerHTML = `<ol class="pasos">${l.map((x) => `<li>${x}</li>`).join("")}</ol>`; $("d2b").onclick = null; $("d2").showModal(); };
const instalar = () => pasos("Instalar en iPhone", ["Abrí esta página en <b>Safari</b>.", "Tocá <b>Compartir</b>, el cuadrado con la flecha hacia arriba. Si no lo ves, está dentro del menú que aparece al lado de la dirección.", "Bajá y tocá <b>Agregar a Inicio</b>.", "Dejá prendido <b>Abrir como app web</b> y tocá <b>Agregar</b>.", "Abrí <b>Envíos</b> desde el ícono nuevo y entrá con tu usuario."]);
const ayudaGps = () => pasos("Activar la ubicación", IOS ? ["En los <b>Ajustes</b> del iPhone, entrá en <b>Privacidad y seguridad</b> y en <b>Localización</b>. Tiene que estar prendida.", "En la lista de apps, tocá <b>Sitios de Safari</b> y elegí <b>Al usar la app</b>.", "Volvé a la lista. Al final, en <b>Servicios del sistema</b>, prendé la <b>navegación web en apps</b>.", "Cerrá Envíos del todo y abrila otra vez. Si sigue bloqueada, borrá el ícono y volvé a agregarlo."] : ["Tocá el ícono que está al lado de la dirección. Si la tenés instalada, mantené apretado el ícono de Envíos y tocá <b>Información</b>.", "Entrá en <b>Permisos</b> y en <b>Ubicación</b>.", "Elegí <b>Permitir</b> y volvé a la app."]);
// el local llega al catálogo y a su administrador desde acá, así alcanza con guardar un solo link
const CATALOGO = "https://lutobebidas.vercel.app/";
$("otras").addEventListener("click", () => {
  const a = (u, t) => `<a class="btn" target="_blank" rel="noopener" href="${CATALOGO}${u}">${t}</a>`;
  $("d2t").textContent = "Catálogo de Luto"; $("d2b").innerHTML = a("admin.html", "Administrar productos") + a("", "Ver lo que ven los clientes") + '<button type="button" data-l>Mandar el link a un cliente</button>';
  $("d2b").onclick = async (e) => {
    if (!e.target.closest("[data-l]")) return; $("d2").close();
    try { if (navigator.share) return await navigator.share({ title: "Luto Bebidas", url: CATALOGO }); await navigator.clipboard.writeText(CATALOGO); toast("Link copiado"); } catch (x) { if (x.name !== "AbortError") toast("No se pudo compartir. El link es " + CATALOGO); }
  }; $("d2").showModal();
});
$("li").hidden = !IOS || INSTALADA; $("li").addEventListener("click", instalar);
$("d2x").addEventListener("click", () => $("d2").close());

// ---------- cargar pedido ----------
let ret = false; // el pedido se pasa a buscar por el local
function tipo(r) {
  ret = r; document.querySelectorAll("#tipo [data-r]").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.r === "1") === r));
  document.querySelector('#pag [data-p="1"]').textContent = r ? "Al retirar" : "Efectivo"; $("tl").textContent = r ? "Total" : "Total sin envío"; $("pt").textContent = r ? "Mensaje de WhatsApp" : "Dirección o mensaje"; $("fw").placeholder = r ? "Pegá el mensaje, o completá abajo" : "San Martín 2500\no copiar mensaje de wsp";
  $("fr").parentElement.hidden = r; if (r) $("mas").open = true; // sin dirección, el nombre es lo que lo distingue
  pagar(val("fp")); quien(); mostrar($("res").hidden);
}
$("tipo").addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (b) tipo(b.dataset.r === "1"); });
function quien(s = true) {
  if (s && pt) sel = sugerir(pt, ed);
  $("fa").innerHTML = pt ? opc(pt, ed, sel) + `<button type="button" data-c="-1" aria-pressed="${sel < 0}">Después</button>` : "";
  $("fa").hidden = !!ed || !pt || ret; $("fg").textContent = ed || ret ? "Guardar" : sel >= 0 && pt ? `Mandar al cadete ${sel + 1}` : "Guardar";
}
$("fa").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (b) { sel = +b.dataset.c; quien(false); } });
function pin(x, y) { pt = x === undefined ? null : { x: Math.round(x), y: Math.round(y) }; mf.pins = [LOC()]; if (pt) mf.pins.push({ ...pt, c: COL[0], t: "", big: true }); $("tip").textContent = pt ? "Si no es ahí, tocá el lugar en el mapa." : "Tocá el lugar en el mapa."; quien(); cuenta(); }
// "San Martín 2500", "San Martín y Salta" o "San Martín 2500 esquina Salta"
function partir(s) {
  s = s.trim(); if (M.keys.includes(M.norm(s))) return { calle: s, alt: "", esq: "" };
  const [a, b = ""] = s.split(/\s*,?\s+(?:y|esq\.?|esquina|casi)\s+/i), m = a.match(/^(.*\D)[\s,]+(\d{1,5})$/);
  return { calle: m ? m[1].trim() : a, alt: m ? m[2] : "", esq: b.trim() };
}
// precio del envío: en gris va el recomendado según las cuadras, y es el que se cobra si no se escribe otro
const recomendado = () => pt && !ret ? M.precio(M.cuadras(pt.x, pt.y)) : 0, envio = () => ret ? 0 : val("fe") ? plata("fe") : recomendado();
function cuenta() {
  const r = recomendado(), n = pt && M.cuadras(pt.x, pt.y), cob = val("fp"), t = plata("ft"), suma = t + envio(), con = plata("fc");
  $("fe").placeholder = r ? `${$$(r)} recomendado` : "Según la distancia";
  $("et").innerHTML = (r ? `${n === 1 ? "1 cuadra" : n + " cuadras"} desde el local. ${val("fe") ? `Recomendado: ${$$(r)}.` : `Si lo dejás vacío, se cobran ${$$(r)}.`}` : "") + (r && t && cob ? `<br><b>Total con envío: ${$$(suma)}</b>` : "") + (r && cob === "1" && con && con < suma ? `<br><span class="ojo">Paga con ${$$(con)} y no alcanza.</span>` : "");
  if (!$("res").hidden) resumen();
}
for (const i of ["fe", "ft", "fc"]) $(i).addEventListener("input", cuenta);
function ubica() {
  const { calle: a, alt: h, esq: b } = partir($("fs").value), z = a && h ? M.altura(a, h) : null, n = !z && a && b ? M.corner(a, b) : -1;
  if (z || n >= 0) { const x = z ? z.x : M.px(n), y = z ? z.y : M.py(n); pin(x, y); return mf.center(x, y, .45); }
  pin(); const ids = M.find(a);
  if (ids.length) { mf.fit([...M.nodesOf(ids)].map((i) => [M.px(i), M.py(i)])); $("tip").textContent = h || b ? "No pude ubicarla. Tocá el lugar en el mapa." : "Agregá la altura o la esquina, o tocá el mapa."; } else { if (a) $("tip").textContent = "No encuentro esa calle. Tocá el lugar en el mapa."; mf.draw(); }
}
const val = (i) => $(i).value.trim(), plata = (i) => +val(i).replace(/[,.]\d{1,2}$/, "").replace(/\D/g, "");
const falla = { dir: () => ret ? "" : !val("fs") ? "Falta la dirección." : !pt ? "Tocá el lugar en el mapa." : "", ped: () => !val("fi") ? "Falta qué pidió." : /¿cuántos\?/.test(val("fi")) ? "Completá la cantidad donde dice ¿cuántos?" : "", pag: () => !val("fp") ? "Falta cómo paga." : !plata("ft") ? "Falta el total." : val("fp") === "0" && !val("fb") ? "Falta en qué billetera pagó." : "" };
const pagar = (v) => { $("fp").value = v; document.querySelectorAll("#pag [data-p]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.p === String(v))); $("cobro").hidden = v === ""; $("fc").parentElement.hidden = String(v) !== "1" || ret; $("bil").hidden = String(v) !== "0"; cuenta(); };
const conBil = (k) => { $("fb").value = k || ""; $("bil").innerHTML = botBil(k); };
$("bil").addEventListener("click", (e) => { const b = e.target.closest("[data-b]"); if (b) conBil(b.dataset.b); });
$("pag").addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) { pagar(b.dataset.p); if (!val("ft")) $("ft").focus(); } });
function llenar(o) { $("fs").value = dir(o); $("fi").value = o.items; $("ft").value = o.total || ""; $("fc").value = o.con || ""; $("fr").value = o.ref; $("fn").value = o.nom; $("fl").value = o.tel; $("fe").value = o.envio ?? ""; conBil(o.bil ?? val("fb")); pagar(o.cob ?? ""); }
// con todo: los campos completos. Sin todo: un resumen de lo que se entendió y sólo los campos que faltan.
function mostrar(todo) {
  for (const k in falla) $(k).hidden = !todo && !falla[k]();
  // una sola barra para la dirección: mientras está la primera, "Dirección" y el mapa esperan (salvo que el mensaje no se haya entendido)
  const sola = !$("pega").hidden && $("av").hidden; if (sola) $("dir").hidden = true; $("mf").hidden = $("tip").hidden = sola;
  if (ret) $("dir").hidden = $("mf").hidden = $("tip").hidden = true; $("env").hidden = ret;
  $("telef").hidden = !todo && !!val("fl"); $("mas").hidden = !todo && !(ret && !val("fn")); $("res").hidden = todo;
  if (!todo) resumen();
}
function resumen() {
  $("rt").innerHTML = [ret ? "<b>Retira en el local</b>" : falla.dir() ? "" : `<b>${esc(val("fs"))}</b>`, [val("fr"), val("fn"), val("fl")].filter(Boolean).map(esc).join(" · "), falla.ped() ? "" : renglones(val("fi")), falla.pag() ? "" : `<b>${pago({ ret, cob: +val("fp"), bil: val("fb"), total: plata("ft"), con: plata("fc"), envio: envio() })}</b>`].filter(Boolean).map((x) => `<div>${x}</div>`).join("");
}
function interpretar(t, solo) { // solo: vino del portapapeles sin que lo pegue nadie
  const r = Leer(t); if (!r || (!r.calle && !r.items)) { if (!solo) { $("av").hidden = false; $("av").textContent = "No parece un pedido. Completá los datos abajo."; } mostrar(true); return; }
  leido = t; if (r.retiro !== undefined && !ed) tipo(r.retiro);
  // lo que ya se había completado a mano no se borra si el mensaje no lo trae
  llenar({ ...r, items: r.items || val("fi"), total: r.total || plata("ft"), con: r.con || plata("fc"), ref: r.ref || val("fr"), nom: r.nom || val("fn"), tel: r.tel || val("fl"), envio: r.envio ?? val("fe"), cob: r.pago === "" ? val("fp") : +r.pago }); ubica(); $("pega").hidden = true; mostrar(false);
  const f = Object.values(falla).map((x) => x()).filter(Boolean); $("av").textContent = [...f].filter(Boolean).join(" "); $("av").hidden = !$("av").textContent;
}
let leido = "", claveNueva = "", guardado = false;
function abrir(o, t) {
  leido = ""; antes = 0; claveNueva = nuevaClave(); ret = !!(o && o.ret); if (typeof volver === "function") { volver = null; $("toast").hidden = true; }
  ed = o ? clave(o) : 0; sel = o ? o.cad : -1; $("form").reset(); $("er").textContent = ""; $("av").hidden = true; $("mas").open = !!o && !!(o.ref || o.nom); $("tipo").hidden = !!o;
  $("dt").textContent = o ? "Editar pedido" : "Pedido nuevo"; $("pega").hidden = !!o; $("fd").hidden = !o; $("fd").textContent = "Borrar";
  conBil(""); pagar(""); if (o) llenar(o.ret ? { ...o, calle: "", ref: "" } : { ...o, envio: o.envio || 0 });
  $("dlg").showModal(); $("dlg").scrollTop = 0; if (o && !ret) { pin(o.x, o.y); mf.center(o.x, o.y, .45); } else { pin(); mf.fit([[-1800, -1800], [600, 1800]]); }
  tipo(ret); mostrar(true); if (t) interpretar(t, true); $("fx").focus({ focusVisible: false });
}
$("fs").addEventListener("change", ubica);
// lo pegado se interpreta al instante; lo escrito a mano, recién al terminar (Enter o salir del cuadro), para no cortar una dirección por la mitad
let antes = 0;
$("fw").addEventListener("input", (e) => { const n = $("fw").value.length, pegado = e.inputType === "insertFromPaste" || n - antes > 14; antes = n; if (pegado && val("fw")) interpretar(val("fw")); });
function escrito() {
  const t = val("fw"); if (!t || $("pega").hidden) return; const r = Leer(t);
  if (r && (r.calle || r.items) || t.length > 60 || t.includes("\n")) return interpretar(t);
  if (ret) return;
  $("fs").value = t; $("pega").hidden = true; $("av").hidden = true; mostrar(true); ubica(); // una calle sin altura o que no está en el mapa: pasa a Dirección
}
$("fw").addEventListener("change", escrito);
$("fw").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); escrito(); } });
$("rc").addEventListener("click", () => mostrar(true));
$("fx").addEventListener("click", () => $("dlg").close());
// si se cierra sin querer (o con el botón de volver del celular), lo escrito no se pierde
$("dlg").addEventListener("close", () => { if (guardado) { guardado = false; return; } if (S && !ed && (val("fs") || val("fi") || val("fw"))) toast("El pedido quedó sin guardar", () => { if (S) { $("dlg").showModal(); mf.draw(); } }); });
$("fd").addEventListener("click", borrar);
$("form").addEventListener("submit", async (e) => {
  e.preventDefault(); if ($("fg").disabled) return;
  for (const k in falla) { const m = falla[k](); if (m) { $("er").textContent = m; if (k === "dir" && $("mf").hidden) $("fw").focus(); else $(k).hidden = false; return; } }
  if (ret) {
    $("er").textContent = ""; const cob = +val("fp"), o = { nom: val("fn"), tel: val("fl"), items: val("fi"), total: plata("ft"), cob, ...(cob ? {} : { bil: val("fb") }) };
    $("fg").disabled = true; ++turno;
    try { const j = await api("retiro", ed ? { id: ed, o } : { o, k: claveNueva }); recibir(j, ++turno); guardado = $("dlg").open; $("dlg").close(); if (leido) ultimo = leido; toast(ed ? "Pedido actualizado" : "Guardado para retirar"); } catch (x) { $("er").textContent = x.message; }
    $("fg").disabled = false; return;
  }
  $("er").textContent = ""; const cob = +val("fp"), o = { ...partir(val("fs")), ref: val("fr"), nom: val("fn"), tel: val("fl"), items: val("fi"), total: plata("ft"), cob, con: cob === 1 ? plata("fc") : 0, envio: envio(), ...(cob ? {} : { bil: val("fb") }), ...pt };
  $("fg").disabled = true; ++turno;
  try { const j = await api(ed ? "editar" : "crear", ed ? { id: ed, o } : { o, cad: sel, k: claveNueva }); recibir(j, ++turno); guardado = $("dlg").open; $("dlg").close(); if (leido) ultimo = leido; toast(ed ? "Pedido actualizado" : sel < 0 ? "Guardado, sin cadete" : `Le llegó al cadete ${sel + 1}`); } catch (x) { $("er").textContent = x.message; }
  $("fg").disabled = false;
});
{ // la entrada se ve una vez al abrir; al actualizar no, y un toque la saltea
  const e = $("entrada"), saca = () => e.remove(); let ya = false; try { ya = sessionStorage.getItem("luto:entro"); sessionStorage.setItem("luto:entro", 1); } catch { /* se ve siempre */ }
  if (ya) saca(); else { e.addEventListener("pointerdown", saca); e.addEventListener("animationend", (x) => { if (x.target === e) saca(); }); }
}
(async () => {
  mapear().catch(() => {});
  const u = lee("luto:ultimo"), sirve = u && Date.now() - u.t < 432e5; if (!sirve) guarda("luto:ultimo", null); // no quedan direcciones viejas en el celular
  // lo último que se vio aparece solo si el servidor tarda o no hay señal, para que no se asome algo ya borrado
  const abre = () => { if (!sirve || base) return; base = { ...u.j, viejo: 1 }; desfase = u.desfase; faltan = lee(cajon(base.yo)) || []; $("todo").hidden = false; rehacer(); vistos = new Set(); avisar(); };
  const espera = setTimeout(abre, 900);
  try { const j = await api("estado"); clearTimeout(espera); await dentro(j); }
  catch (e) { clearTimeout(espera); if (e.red) abre(); if (base) { if (base.yo.rol === "cadete") encender(); mirar(); } else { fuera(); if (e.message !== "Entrá con tu usuario.") { puerta(true); $("le").textContent = e.message; } } }
})();
}
