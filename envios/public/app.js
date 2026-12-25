"use strict";
{
const $ = (i) => document.getElementById(i), M = Calles, COL = ["#c8232f", "#1f5fbf", "#9a4a00"], MAX = 5, CERCA = 80; // metros para dar por llegado al cadete
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";"), $$ = (n) => "$" + Math.round(n).toLocaleString("es-AR");
const hora = (t) => new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
const corta = (s) => s.replace(/^Avenida /, "Av. ").replace(/^Bulevar /, "Bv. ");
let S = null, mapa, mf, listo = null, tab = "p", pt = null, ed = 0, sel = -1, firmaPins = "", dibujo = "", timer, desfase = 0, turno = 0, reloj;
let gps = { on: false, id: null, pos: null, err: "" }, lock = null, audio = null, vistos = null, hist = null;

// ---------- comunicación ----------
async function api(a, d = {}) {
  let r;
  try { r = await fetch("/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ a, ...d }) }); } catch { throw Object.assign(new Error("Sin conexión. Revisá internet."), { red: true }); }
  const j = await r.json().catch(() => ({ error: "El servidor no responde." }));
  if (r.status === 401 && a !== "entrar") { fuera(); throw new Error(j.error); }
  if (!r.ok) throw Object.assign(new Error(j.error), { red: r.status >= 500 });
  return j;
}
const red = (m) => { $("red").hidden = !m; $("red").textContent = m || ""; };
function recibir(j, n) { if (n < turno) return; S = j; desfase = Date.now() - j.ahora; red(""); avisar(); pintar(); }
async function hacer(a, d, msg, deshacer) { // acción del usuario
  const n = ++turno;
  try { recibir(await api(a, d), n); if (msg) toast(msg, deshacer); return true; } catch (e) { toast(e.message); return false; }
}
async function mirar() {
  clearTimeout(reloj);
  if (!S || document.hidden) return;
  const n = turno;
  try {
    const cad = S.yo.rol === "cadete", j = cad && gps.on ? await api("gps", { on: true, p: gps.pos }) : await api("estado");
    if (n === turno) recibir(j, n);
    if (cad) await llegada();
  } catch (e) { if (S) red(e.message + (e.red ? " Lo que ves puede estar desactualizado." : "")); }
  clearTimeout(reloj);
  if (S) reloj = setTimeout(mirar, S.yo.rol === "local" ? 8000 : 12000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) { mirar(); if (gps.on) despierta(); } });

// ---------- ingreso ----------
function fuera() { S = null; clearTimeout(reloj); apagar(); vistos = null; dibujo = firmaPins = ""; document.querySelectorAll("dialog[open]").forEach((d) => d.close()); $("todo").hidden = true; $("login").hidden = false; }
async function dentro(j) {
  $("login").hidden = true; $("todo").hidden = false; $("lp").value = "";
  if (!listo) listo = M.load();
  try { await listo; } catch { listo = null; $("app").innerHTML = '<p class="empty">No se pudo cargar el mapa. Recargá la página.</p>'; return; }
  if (!mapa) {
    $("calles").innerHTML = M.names.filter((n) => n && !/\d\d\.\d\d/.test(n)).sort((a, b) => a.localeCompare(b, "es")).map((n) => `<option value="${esc(n)}">`).join("");
    mapa = new Mapa($("mapa")); mf = new Mapa($("mf"), (_, w) => { pin(w[0], w[1]); mf.draw(); if (!$("av").hidden) marca(); });
  }
  recibir(j, ++turno);
  if (j.yo.rol === "cadete" && j.c[j.yo.c].on) encender(); // seguía conectado
  reloj = setTimeout(mirar, 3000);
}
$("login").addEventListener("submit", async (e) => {
  e.preventDefault(); $("lb").disabled = true; $("le").textContent = "";
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch { /* sin sonido */ }
  try { await api("entrar", { u: $("lu").value, p: $("lp").value }); await dentro(await api("estado")); } catch (x) { $("le").textContent = x.message; }
  $("lb").disabled = false;
});
$("salir").addEventListener("click", async () => { if (gps.on) await hacer("gps", { on: false }); try { await api("salir"); } catch { /* igual sale */ } fuera(); });

// ---------- GPS del cadete ----------
const aXY = (c) => ({ x: Math.round((c.longitude - M.lon) * M.kx), y: Math.round((M.lat - c.latitude) * M.ky) });
async function despierta() { try { lock = await navigator.wakeLock.request("screen"); } catch { lock = null; } }
function encender() {
  if (gps.on) return;
  if (!navigator.geolocation) { toast("Este navegador no tiene GPS."); return; }
  gps = { on: true, id: null, pos: null, err: "" }; despierta();
  gps.id = navigator.geolocation.watchPosition((p) => { const nuevo = !gps.pos; gps.err = ""; gps.pos = { ...aXY(p.coords), prec: p.coords.accuracy }; if (nuevo) mirar(); else pintar(); },
    (e) => { gps.err = e.code === 1 ? "No diste permiso de ubicación. Activalo en los ajustes del navegador." : "Buscando señal de GPS…"; pintar(); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}
function apagar() { if (gps.id !== null) navigator.geolocation.clearWatch(gps.id); gps = { on: false, id: null, pos: null, err: "" }; if (lock) lock.release().catch(() => {}); lock = null; }
let auto = 0;
async function llegada() { const o = S && S.o.find((x) => x.st === "camino"), p = gps.pos; if (!o || !p || p.prec > 100 || auto === o.id) return; if (Math.hypot(p.x - o.x, p.y - o.y) < CERCA) { auto = o.id; await hacer("llegue", { id: o.id }, "Llegaste"); } }

// ---------- avisos ----------
function suena() { try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch { /* nada */ } try { audio && [0, .25].forEach((t) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = .2; o.connect(g).connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .15); }); } catch { /* nada */ } }
const alertas = () => S.o.flatMap((o) => o.obs.filter((x) => !x.v).map((x) => ({ o, ...x }))).sort((a, b) => b.h - a.h);
function avisar() {
  const k = S.yo.rol === "local" ? alertas().map((a) => "a" + a.o.id + "-" + a.h).concat(S.o.filter((o) => o.st === "no" && !o.cerr).map((o) => "n" + o.id + "-" + o.h)) : S.o.filter(vivo).map((o) => "p" + o.id);
  if (vistos && k.some((x) => !vistos.has(x))) { suena(); if (S.yo.rol === "cadete") toast("Te llegó un pedido nuevo"); }
  vistos = new Set([...(vistos || []), ...k]);
}

// ---------- pedidos ----------
const by = (i) => S.o.find((o) => o.id === +i), vivo = (o) => ["pend", "camino", "llego"].includes(o.st);
const dir = (o) => corta(o.calle) + (o.alt ? " " + o.alt : "") + (o.esq ? (o.alt ? ", esquina " : " y ") + corta(o.esq) : "");
const nodos = new Map(), nodo = (x, y) => { const k = x + "," + y; if (!nodos.has(k)) { if (nodos.size > 500) nodos.clear(); nodos.set(k, M.near(x, y)); } return nodos.get(k); };
const activo = (c) => S.o.find((o) => o.cad === c && (o.st === "camino" || o.st === "llego"));
const donde = (c) => { const C = S.c[c]; if (S.yo.rol === "cadete" && gps.pos) return gps.pos; return C.t && Date.now() - desfase - C.t < 36e5 ? C : { x: 0, y: 0 }; };
const falta = (c, o) => M.from(nodo(donde(c).x, donde(c).y)).T[nodo(o.x, o.y)];
const cola = (c) => { const a = activo(c), l = S.o.filter((o) => o.cad === c && o.st === "pend"), p = a || donde(c), t = M.tour(l.map((o) => nodo(o.x, o.y)), nodo(p.x, p.y), false); return (a ? [a] : []).concat(t.ord.map((i) => l[i])); };
const cuantos = (c, sin) => S.o.filter((o) => o.cad === c && vivo(o) && o.id !== sin).length;
function sugerir(p, sin) { // el cadete conectado que lo entregaría antes
  let b = -1, m = 1e12;
  S.c.forEach((C, c) => { if (!C.on || cuantos(c, sin) >= MAX) return; const a = activo(c), l = S.o.filter((o) => o.cad === c && o.st === "pend" && o.id !== sin), q = a || donde(c), t = M.tour(l.map((o) => nodo(o.x, o.y)).concat(nodo(p.x, p.y)), nodo(q.x, q.y), false).t + (a ? falta(c, a) + M.PARADA : 0); if (t < m) { m = t; b = c; } });
  return b;
}
const min = (t) => { const m = Math.max(1, Math.round(t / 60)); return m === 1 ? "1 minuto" : m + " minutos"; };
const pago = (o) => o.cob === 1 ? "Cobrar " + $$(o.total) + (o.con > o.total ? `, paga con ${$$(o.con)} (vuelto ${$$(o.con - o.total)})` : " en efectivo") : o.cob === 2 ? "Transferencia sin verificar" : "Ya pagó";
const items = (o) => esc(o.items).replace(/\n/g, "<br>"), sub = (o) => { const t = [o.ref, o.nom].filter(Boolean).join(" · "); return t ? `<div class="ref">${esc(t)}</div>` : ""; };
const B = (a, id, t, c = "", x = "") => `<button type="button" data-a="${a}" data-id="${id}" class="${c}" ${x}>${t}</button>`;
const EST = { sin: "Sin cadete", pend: "Pendiente", camino: "En camino", llego: "Llegó al domicilio", ok: "Entregado", no: "Cancelado" };
const est = (o) => `<div class="st" style="--c:${o.cad >= 0 ? COL[o.cad] : "#777"}"><i></i><span>${EST[o.st]}${o.cad >= 0 && S.yo.rol === "local" ? ", cadete " + (o.cad + 1) : ""}${o.h ? ", " + hora(o.h) : ""}</span></div>`;
const obs = (o) => o.obs.map((x) => `<div class="obs">${hora(x.h)} · ${esc(x.t)}</div>`).join("");
const telefono = (o) => { let d = o.tel.replace(/\D/g, "").replace(/^0/, ""); if (d.length < 10) return ""; if (!d.startsWith("54")) d = "549" + d; return d; };
const wa = (o, q, t) => { const d = telefono(o); return d ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${d}${t ? "?text=" + encodeURIComponent(t) : ""}">${q}</a>` : ""; };
function card(o) {
  const v = vivo(o) || o.st === "sin";
  return `<div class="o">${est(o)}<b>${esc(dir(o))}</b>${sub(o)}<div class="it">${items(o)}</div><div class="pg">${pago(o)}</div>${o.mot ? `<div class="ref">${esc(o.mot)}</div>` : ""}${obs(o)}${v ? `<div class="row">${o.st === "sin" ? B("asignar", o.id, "Asignar cadete", "p") : o.st === "pend" ? B("asignar", o.id, "Cambiar cadete") : wa(o, "Avisar al cliente", "Hola, somos Luto Bebidas. Tu pedido ya va en camino.")}${o.cob === 2 ? B("verif", o.id, "Transferencia recibida") : ""}${B("ed", o.id, "Editar")}</div>` : ""}</div>`;
}

// ---------- pantallas ----------
function pedidos() {
  const al = alertas(), pr = S.o.filter((o) => o.st === "no" && !o.cerr), si = S.o.filter((o) => o.st === "sin"), en = S.o.filter(vivo), fi = S.o.filter((o) => o.st === "ok" || (o.st === "no" && o.cerr)).sort((a, b) => b.h - a.h);
  return B("nuevo", 0, "Cargar pedido", "p xl") +
    (al.length ? `<h3>Avisos del cadete</h3><div class="cards">${al.map((a) => `<div class="al"><p><b>${a.o.cad >= 0 ? "Cadete " + (a.o.cad + 1) + ", " : ""}${hora(a.h)}</b><br>${esc(a.t)} (${esc(dir(a.o))})</p>${B("visto", a.o.id, "Visto")}</div>`).join("")}</div>` : "") +
    (pr.length ? `<h3>No se entregaron</h3><div class="cards">${pr.map((o) => `<div class="al"><p><b>${esc(dir(o))}</b><br>${esc(o.mot)}${o.nom ? ". " + esc(o.nom) : ""}</p><div class="row">${B("asignar", o.id, "Volver a mandar")}${B("cerrar", o.id, "Dejar cancelado")}</div></div>`).join("")}</div>` : "") +
    (si.length ? `<h3>Sin cadete (${si.length})</h3><div class="cards">${si.map(card).join("")}</div>` : "") +
    `<h3>En reparto (${en.length})</h3>` + (en.length ? `<div class="cards">${en.map(card).join("")}</div>` : '<p class="empty">No hay pedidos en reparto.</p>') +
    (fi.length ? `<h3>Terminados (${fi.length})</h3><div class="cards">${fi.map(card).join("")}</div>` : "") +
    `<h3>Buscar otro día</h3><div class="row"><input type="date" id="fecha" aria-label="Día" value="${hist ? hist.d : ""}">${B("dia", 0, "Ver")}</div>` +
    (hist ? hist.o.length ? `<div class="cards" style="margin-top:10px">${hist.o.map(card).join("")}</div>` : '<p class="empty" style="margin-top:10px">No hay pedidos archivados de ese día.</p>' : "");
}
function seguimiento() {
  return `<h3 class="solo2">Cadetes</h3><div class="cards">${S.c.map((C, c) => {
    const l = cola(c), a = activo(c), hechos = S.o.filter((o) => o.cad === c && o.st === "ok"), plata = hechos.filter((o) => o.cob === 1 && !o.rend).reduce((s, o) => s + o.total, 0), hace = C.t ? (Date.now() - desfase - C.t) / 6e4 : 0;
    const g = !C.on ? "Sin conectar" : !C.t ? "Conectado, buscando ubicación" : hace > 1.5 ? `Última ubicación ${hora(C.t + desfase)}` : "GPS activo";
    return `<div class="o"><div class="st" style="--c:${C.on ? COL[c] : "#777"}"><i></i><span>${g}</span></div><b>Cadete ${c + 1}</b><div class="it">${a ? a.st === "llego" ? "Está en " + esc(dir(a)) : `Va a ${esc(dir(a))}${C.on && C.t ? ", llega en unos " + min(falta(c, a)) : ""}` : l.length ? `${l.length} ${l.length === 1 ? "pendiente" : "pendientes"}, todavía no salió` : "Libre"}</div>${l.length > (a ? 1 : 0) ? `<div class="ref">${a ? "Después: " : "Tiene: "}${l.slice(a ? 1 : 0).map((o) => esc(dir(o))).join("; ")}</div>` : ""}${hechos.length ? `<div class="ref">${hechos.length} ${hechos.length === 1 ? "entregado" : "entregados"}</div>` : ""}${plata ? `<div class="pg">Tiene ${$$(plata)} en efectivo</div>${l.length ? "" : `<div class="row">${B("rinde", c, "Recibí el efectivo", "g")}</div>`}` : ""}</div>`;
  }).join("")}</div>`;
}
function cadete() {
  const c = S.yo.c, l = cola(c), o = l[0], col = COL[c], f = S.o.filter((x) => x.st === "ok" || x.st === "no").sort((a, b) => b.h - a.h), plata = f.filter((x) => x.st === "ok" && x.cob === 1 && !x.rend).reduce((s, x) => s + x.total, 0);
  const hechos = f.length ? `<h3>Hechos (${f.length})</h3><div class="cards">${f.map((x) => `<div class="o">${est(x)}<b>${esc(dir(x))}</b>${x.mot ? `<div class="ref">${esc(x.mot)}</div>` : ""}</div>`).join("")}</div>` : "";
  if (!gps.on) return `<h3>${l.length ? `Tenés ${l.length} ${l.length === 1 ? "pedido" : "pedidos"}` : "Conectate para recibir pedidos"}</h3><p class="ref" style="margin:0 0 12px">El local ve tu ubicación solo mientras estás conectado.</p>${B("gps", 1, "Conectarme y activar GPS", "p xl")}` + hechos;
  let h = `<div class="gps"><span>${esc(gps.err || (gps.pos ? "GPS activo" : "Buscando señal de GPS…"))}</span>${B("gps", 0, "Desconectarme")}</div>`;
  if (!o) return h + `<p class="empty">${plata ? `Terminaste. Volvé al local y entregá ${$$(plata)}.` : "No tenés pedidos pendientes."}</p>` + hechos;
  const lat = (M.lat - o.y / M.ky).toFixed(6), lon = (M.lon + o.x / M.kx).toFixed(6);
  h += `<div class="big" style="--c:${col}"><div class="st"><i></i><span>${o.st === "llego" ? "Estás en el domicilio" : o.st === "camino" ? "En camino" + (gps.pos ? ", faltan unos " + min(falta(c, o)) : "") : "Próxima entrega"}</span></div><b>${esc(dir(o))}</b>${sub(o)}<div class="it">${items(o)}</div><div class="pg">${pago(o)}${o.cob === 2 ? ", preguntá al local antes de entregar" : ""}</div>${obs(o)}${o.tel ? `<div class="row"><a class="btn" href="tel:${esc(o.tel.replace(/[^\d+]/g, ""))}">Llamar</a>${wa(o, "WhatsApp")}</div>` : ""}`;
  if (o.st === "pend") h += B("ir", o.id, "Salgo para acá", "p xl");
  if (o.st === "camino") h += `<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}">Abrir en Google Maps</a>` + B("llegue", o.id, "Llegué", "p xl");
  if (o.st === "llego") h += B("ok", o.id, o.cob === 1 ? "Entregado, cobré " + $$(o.total) : "Entregado", "g xl") + `<div class="row">${B("obs", o.id, "Observación")}${B("no", o.id, "Cancelado")}</div>`;
  h += "</div>";
  if (l.length > 1) h += `<h3>Pendientes (${l.length - 1})</h3><div class="cards">${l.slice(1).map((x) => `<div class="o"><b>${esc(dir(x))}</b>${sub(x)}<div class="it">${items(x)}</div><div class="pg">${pago(x)}</div>${o.st === "llego" ? "" : `<div class="row">${B("ir", x.id, "Ir primero a este")}</div>`}</div>`).join("")}</div>`;
  return h + hechos;
}
const LOC = () => ({ x: 0, y: 0, c: "#111", t: "L", local: true });
const ruta = (a, o) => [[a.x, a.y], ...M.path(nodo(a.x, a.y), nodo(o.x, o.y)), [o.x, o.y]];
function enMapa() {
  const P = [LOC()], R = [];
  if (S.yo.rol === "local") {
    S.o.filter((o) => o.st === "sin").forEach((o) => P.push({ x: o.x, y: o.y, c: "#666", t: "" }));
    S.c.forEach((C, c) => { const a = activo(c); cola(c).forEach((o, i) => P.push({ x: o.x, y: o.y, c: COL[c], t: i + 1 })); if (C.on && C.t) { if (a && a.st === "camino") R.push({ c: COL[c], p: ruta(C, a) }); P.push({ x: C.x, y: C.y, c: Date.now() - desfase - C.t > 9e4 ? "#777" : COL[c], t: "C" + (c + 1), moto: true }); } });
  } else {
    const c = S.yo.c, l = cola(c); l.slice().reverse().forEach((o) => { const i = l.indexOf(o); P.push({ x: o.x, y: o.y, c: COL[c], t: i + 1, big: !i }); });
    if (gps.on && gps.pos) { if (l[0] && l[0].st !== "llego") R.push({ c: COL[c], p: ruta(gps.pos, l[0]) }); P.push({ ...gps.pos, c: COL[c], t: "Yo", moto: true }); }
  }
  mapa.pins = P; mapa.routes = R;
  const k = S.o.map((o) => o.id + o.st + o.cad).join() + S.c.map((C) => C.on && !!C.t) + !!gps.pos + tab; // sólo reencuadra si cambió algo importante
  if (k !== firmaPins) { firmaPins = k; mapa.fit(); } else mapa.draw();
}
const ancho = matchMedia("(min-width:900px)"); ancho.addEventListener("change", () => S && pintar());
function pintar() {
  if (!S || !mapa) return;
  const L = S.yo.rol === "local", dos = L && ancho.matches; $("main").classList.toggle("dos", dos); $("seg").hidden = !L; $("quien").textContent = L ? "Local" : "Cadete " + (S.yo.c + 1);
  $("mapa").hidden = L && tab !== "m";
  document.querySelectorAll("#seg button").forEach((b) => b.dataset.t === tab ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  if (L) { const n = alertas().length + S.o.filter((o) => o.st === "no" && !o.cerr).length; $("np").textContent = n || ""; document.title = (n ? `(${n}) ` : "") + "Luto Envíos"; }
  const h = L ? dos ? pedidos().replace("<h3>Buscar otro día", seguimiento() + "<h3>Buscar otro día") : tab === "p" ? pedidos() : seguimiento() : cadete();
  if (h !== dibujo && document.activeElement?.id !== "fecha") { const v = $("fecha")?.value, f = document.activeElement?.dataset; const q = f && f.a ? `[data-a="${f.a}"][data-id="${f.id}"]` : ""; dibujo = h; $("app").innerHTML = h; if (v && $("fecha")) $("fecha").value = v; if (q) $("app").querySelector(q)?.focus({ preventScroll: true }); }
  enMapa();
}
let volver = null;
function toast(m, d) { clearTimeout(timer); volver = d || null; $("toast").hidden = false; $("toast").firstElementChild.textContent = m; $("undo").hidden = !d; timer = setTimeout(() => { $("toast").hidden = true; }, d ? 9000 : 5000); }
$("undo").addEventListener("click", () => { const v = volver; $("toast").hidden = true; if (v) hacer(v[0], v[1], "Deshecho"); });
$("seg").addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b && S) { tab = b.dataset.t; pintar(); scrollTo(0, 0); } });
let ocupado = false;
$("app").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]"); if (!b || !S || ocupado) return;
  const { a, id } = b.dataset, o = by(id);
  if (a === "nuevo") return abrir(); if (a === "ed") return abrir(o); if (a === "asignar") return asignar(o); if (a === "obs" || a === "no") return motivo(o, a === "no");
  if (a === "gps") { if (id === "1") { encender(); pintar(); await hacer("gps", { on: gps.on }, "Conectado"); } else { apagar(); await hacer("gps", { on: false }, "Desconectado"); } return; }
  if (a === "dia") { const d = $("fecha").value; if (!d) return toast("Elegí un día."); try { hist = { d, o: (await api("dia", { d })).o }; pintar(); } catch (x) { toast(x.message); } return; }
  ocupado = true; b.disabled = true;
  if (a === "rinde") await hacer("rinde", { c: +id }, "Efectivo recibido");
  else if (a === "ok") await hacer("ok", { id: +id }, "Entregado. El local ya lo ve", ["reabrir", { id: +id }]);
  else { if (a === "ir") auto = 0; await hacer(a, { id: +id }, { verif: "Transferencia recibida. El cadete ya lo ve", cerrar: "Quedó cancelado" }[a]); }
  ocupado = false; if (b.isConnected) b.disabled = false;
  if (["ok", "ir", "llegue"].includes(a)) scrollTo(0, 0);
});

// ---------- ventanas chicas ----------
const opc = (p, sin, act) => { const s = sugerir(p, sin); return S.c.map((C, c) => { const n = cuantos(c, sin); return `<button type="button" data-c="${c}" style="--c:${COL[c]}" aria-pressed="${act === c}" ${n >= MAX ? "disabled" : ""}><i></i>Cadete ${c + 1}<small>${c === s ? "<strong>Sugerido</strong>, " : ""}${C.on ? n ? n + (n === 1 ? " pedido" : " pedidos") : "libre" : "sin conectar"}</small></button>`; }).join(""); };
function asignar(o) {
  $("d2t").textContent = "¿Quién lleva este pedido?"; $("d2b").innerHTML = `<p class="msg">${esc(dir(o))}</p><div class="asi">${opc(o, o.id, o.cad)}</div>`;
  $("d2b").onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; $("d2").close(); hacer("asignar", { id: o.id, cad: +b.dataset.c }, `Le llegó al cadete ${+b.dataset.c + 1}`); }; $("d2").showModal();
}
function motivo(o, no) {
  const L = no ? ["No atiende nadie", "Dirección equivocada", "No quiso el pedido", "No tenía la plata"] : ["No contesta, estoy esperando", "Falta un producto", "Producto equivocado o roto", "Pagó de otra forma"];
  $("d2t").textContent = no ? "¿Por qué se cancela?" : "¿Qué pasó?"; $("d2b").innerHTML = `<div class="asi">${L.map((t) => `<button type="button" data-m="${t}">${t}</button>`).join("")}</div><label>Otra cosa<textarea id="mx" rows="2" maxlength="300"></textarea></label><button type="button" class="p" data-m="" style="width:100%;margin-bottom:8px">Enviar</button>`;
  $("d2b").onclick = async (e) => { const b = e.target.closest("[data-m]"); if (!b) return; const t = b.dataset.m || $("mx").value.trim(); if (!t) return $("mx").focus(); if (await hacer(no ? "no" : "obs", { id: o.id, t }, no ? "Cancelado. El local ya lo ve" : "Observación enviada al local", no ? ["reabrir", { id: o.id }] : null)) $("d2").close(); }; $("d2").showModal();
}
$("d2x").addEventListener("click", () => $("d2").close());

// ---------- cargar pedido ----------
const F = ["fw", "fs", "fh", "fe", "fr", "fn", "fl", "fi", "ft", "fp", "fc"];
function quien(s = true) {
  if (s && pt) sel = sugerir(pt, ed);
  $("fa").innerHTML = pt ? opc(pt, ed, sel) + `<button type="button" data-c="-1" aria-pressed="${sel < 0}">Decidir después</button>` : '<p class="ref" style="margin:0">Primero marcá la dirección y te sugiero el cadete.</p>';
  $("fg").textContent = ed ? "Guardar" : sel >= 0 && pt ? `Mandar al cadete ${sel + 1}` : "Guardar sin cadete";
}
$("fa").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (b) { sel = +b.dataset.c; quien(false); } });
function pin(x, y) { pt = x === undefined ? null : { x: Math.round(x), y: Math.round(y) }; mf.pins = [LOC()]; if (pt) mf.pins.push({ ...pt, c: COL[0], t: "", big: true }); $("tip").textContent = pt ? "Si no es ahí, tocá el lugar exacto en el mapa." : "Poné la calle y la altura, o tocá el lugar en el mapa."; quien(); }
function ubica() {
  const a = $("fs").value, h = $("fh").value, b = $("fe").value, z = a && h ? M.altura(a, h) : null;
  if (z) { pin(z.x, z.y); $("tip").textContent = "Ubicación aproximada por la altura. Si no es ahí, tocá el lugar exacto."; return mf.center(z.x, z.y, .45); }
  const n = a && b ? M.corner(a, b) : -1; if (n >= 0) { pin(M.px(n), M.py(n)); return mf.center(M.px(n), M.py(n), .45); }
  pin(); const ids = M.find(a);
  if (ids.length) { mf.fit([...M.nodesOf(ids)].map((i) => [M.px(i), M.py(i)])); $("tip").textContent = b ? "No pude ubicar esa esquina. Tocá el lugar en el mapa." : h ? "No tengo esa altura. Agregá la esquina o tocá el lugar en el mapa." : "Agregá la altura o la esquina, o tocá el lugar en el mapa."; } else { if (a) $("tip").textContent = "No encuentro esa calle. Tocá el lugar en el mapa."; mf.draw(); }
}
const OBL = { fs: () => !$("fs").value, fi: () => !$("fi").value.trim() || /¿cuántos\?/.test($("fi").value), fp: () => !$("fp").value, ft: () => $("fp").value === "1" && !$("ft").value.trim() };
const marca = () => { for (const i in OBL) $(i).classList.toggle("mal", OBL[i]()); $("fh").classList.toggle("mal", !pt); };
function abrir(o) {
  ed = o ? o.id : 0; sel = o ? o.cad : -1; $("form").reset(); $("er").textContent = ""; $("av").hidden = true; $("mas").open = !!o; document.querySelectorAll(".mal").forEach((x) => x.classList.remove("mal"));
  $("dt").textContent = o ? "Editar pedido" : "Cargar pedido"; $("pega").hidden = !!o; $("fd").hidden = !o; $("fd").textContent = "Borrar"; $("al").hidden = $("fa").hidden = !!o;
  if (o) { const v = [, o.calle, o.alt, o.esq, o.ref, o.nom, o.tel, o.items, o.total || "", o.cob, o.con || ""]; F.forEach((i, k) => { if (k) $(i).value = v[k]; }); }
  $("dlg").showModal(); $("dlg").scrollTop = 0; if (o) { pin(o.x, o.y); mf.center(o.x, o.y, .45); } else { pin(); mf.fit([[-1800, -1800], [600, 1800]]); }
}
["fs", "fe", "fh"].forEach((i) => $(i).addEventListener("change", ubica));
$("fw").addEventListener("input", () => {
  const r = Leer($("fw").value); if (!r) { $("av").hidden = true; return; }
  const v = [, r.calle, r.alt, r.esq, r.ref, r.nom, r.tel, r.items, r.total || "", r.pago, r.con || ""]; F.forEach((i, k) => { if (k) $(i).value = v[k]; }); $("mas").open = !!(r.ref || r.nom || r.tel || r.con); ubica(); marca();
  const f = r.falta.filter((x) => x !== "el nombre"); $("av").hidden = false; $("av").textContent = (r.retiro ? "Este pedido es para retirar en el local. " : "") + (f.length ? "No encontré " + f.join(", ") + ". Completalo abajo." : "Entendí todo. Revisalo y mandalo.");
});
$("form").addEventListener("change", () => { if (!$("av").hidden) marca(); });
$("fx").addEventListener("click", () => $("dlg").close());
$("fd").addEventListener("click", async () => { if ($("fd").textContent === "Borrar") { $("fd").textContent = "¿Seguro? Tocá de nuevo"; return; } if (await hacer("borrar", { id: ed }, "Pedido borrado")) $("dlg").close(); });
$("form").addEventListener("submit", async (e) => {
  e.preventDefault(); if ($("fg").disabled) return; const g = (i) => $(i).value.trim(), num = (i) => +g(i).replace(/[,.]\d{1,2}$/, "").replace(/\D/g, "");
  const er = !g("fs") ? "Falta la calle." : !pt ? "Marcá el lugar en el mapa." : !g("fi") ? "Falta qué pidió." : /¿cuántos\?/.test(g("fi")) ? "Completá la cantidad donde dice ¿cuántos?" : !g("fp") ? "Falta cómo paga." : g("fp") === "1" && !num("ft") ? "Falta el total a cobrar." : "";
  $("er").textContent = er; if (er) return marca();
  const o = { calle: g("fs"), alt: g("fh"), esq: g("fe"), ref: g("fr"), nom: g("fn"), tel: g("fl"), items: g("fi"), total: num("ft"), cob: +g("fp"), con: g("fp") === "1" ? num("fc") : 0, ...pt };
  $("fg").disabled = true; const n = ++turno;
  try { recibir(await api(ed ? "editar" : "crear", ed ? { id: ed, o } : { o, cad: sel }), n); $("dlg").close(); toast(ed ? "Pedido actualizado" : sel < 0 ? "Guardado, sin cadete" : `Le llegó al cadete ${sel + 1}`); } catch (x) { $("er").textContent = x.message; }
  $("fg").disabled = false;
});
(async () => { try { await dentro(await api("estado")); } catch (e) { fuera(); if (e.message !== "Entrá con tu usuario.") $("le").textContent = e.message; } })();
}
