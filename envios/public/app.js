"use strict";
{
const $ = (i) => document.getElementById(i), M = Calles, COL = ["#c8232f", "#1f5fbf", "#9a4a00"], MAX = 5, CERCA = 80; // metros para dar por llegado al cadete
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";"), $$ = (n) => "$" + Math.round(n).toLocaleString("es-AR");
const hora = (t) => new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
const corta = (s) => s.replace(/^Avenida /, "Av. ").replace(/^Bulevar /, "Bv. ");
let S = null, mapa, mf, listo = null, verMapa = false, verFin = false, pt = null, ed = 0, sel = -1, firmaPins = "", dibujo = "", timer, desfase = 0, turno = 0, reloj;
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
function recibir(j, n) { if (n < turno) return; S = j; desfase = Date.now() - j.ahora; j.c.forEach((C, c) => { C.on = C.on && (j.ahora - (C.u || 0) < 9e5 || !!activo(c)); }); red(""); avisar(); pintar(); }
async function hacer(a, d, msg, deshacer) { // acción del usuario
  const n = ++turno;
  try { recibir(await api(a, d), n); if (msg) toast(msg, deshacer); return true; } catch (e) { toast(e.message); return false; }
}
async function mirar() {
  clearTimeout(reloj);
  if (!S || document.hidden) return;
  const n = turno;
  try {
    const cad = S.yo.rol === "cadete", manda = cad && gps.on && (activo(S.yo.c) || Date.now() - gps.env > 6e4); // sin entregas en curso alcanza con una ubicación por minuto
    if (manda) gps.env = Date.now();
    const j = manda ? await api("gps", { on: true, p: gps.pos }) : await api("estado");
    if (n === turno) recibir(j, n);
    if (cad) await llegada();
  } catch (e) { if (S) red(e.message + (e.red ? " Lo que ves puede estar desactualizado." : "")); }
  clearTimeout(reloj);
  if (S) reloj = setTimeout(mirar, S.yo.rol === "local" ? 8000 : activo(S.yo.c) ? 12000 : 20000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) { mirar(); if (gps.on) despierta(); } });

// ---------- ingreso ----------
function fuera() { S = null; clearTimeout(reloj); apagar(); vistos = null; dibujo = firmaPins = ""; document.querySelectorAll("dialog[open]").forEach((d) => d.close()); $("todo").hidden = true; $("login").hidden = false; }
async function dentro(j) {
  $("login").hidden = true; $("todo").hidden = false; $("lp").value = "";
  recibir(j, ++turno); // la lista aparece ya; el mapa se suma cuando termina de bajar
  if (j.yo.rol === "cadete") encender();
  reloj = setTimeout(mirar, 3000);
  try { await mapear(); } catch { red("No se pudo cargar el mapa. Recargá la página."); }
}
function mapear() {
  return listo = listo || M.load().then(() => {
    $("calles").innerHTML = M.names.filter((n) => n && !/\d\d\.\d\d/.test(n)).sort((a, b) => a.localeCompare(b, "es")).map((n) => `<option value="${esc(n)}">`).join("");
    mapa = new Mapa($("mapa")); mf = new Mapa($("mf"), (_, w) => { pin(w[0], w[1]); mf.draw(); }); pintar();
  }).catch((e) => { listo = null; throw e; });
}
addEventListener("pointerdown", () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch { /* sin sonido */ } }, { once: true }); // el navegador pide un toque antes de dejar sonar
$("login").addEventListener("submit", async (e) => {
  e.preventDefault(); $("lb").disabled = true; $("le").textContent = "";
  try { await dentro(await api("entrar", { u: $("lu").value, p: $("lp").value })); } catch (x) { $("le").textContent = x.message; }
  $("lb").disabled = false;
});
$("salir").addEventListener("click", async () => { if (gps.on) await hacer("gps", { on: false }); try { await api("salir"); } catch { /* igual sale */ } fuera(); });

// ---------- GPS del cadete ----------
const aXY = (c) => ({ x: Math.round((c.longitude - M.lon) * M.kx), y: Math.round((M.lat - c.latitude) * M.ky) });
async function despierta() { try { lock = await navigator.wakeLock.request("screen"); } catch { lock = null; } }
function encender() {
  if (gps.on) return;
  if (!navigator.geolocation) { toast("Este navegador no tiene GPS."); return; }
  gps = { on: true, id: null, pos: null, err: "", env: 0 }; despierta();
  gps.id = navigator.geolocation.watchPosition((p) => { const nuevo = !gps.pos; gps.err = ""; gps.pos = { ...aXY(p.coords), prec: p.coords.accuracy }; if (nuevo) { gps.env = 0; mirar(); } else pintar(); },
    (e) => { gps.err = e.code === 1 ? "No diste permiso de ubicación. Activalo en los ajustes del navegador." : "Buscando señal de GPS…"; pintar(); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}
function apagar() { if (gps.id !== null) navigator.geolocation.clearWatch(gps.id); gps = { on: false, id: null, pos: null, err: "" }; if (lock) lock.release().catch(() => {}); lock = null; }
let auto = 0;
async function llegada() { const o = S && S.o.find((x) => x.st === "camino"), p = gps.pos; if (!o || !p || p.prec > 100 || auto === o.id) return; if (Math.hypot(p.x - o.x, p.y - o.y) < CERCA) { auto = o.id; await hacer("llegue", { id: o.id }); } }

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
const falta = (c, o) => !mapa ? 0 : M.from(nodo(donde(c).x, donde(c).y)).T[nodo(o.x, o.y)];
const cola = (c) => { const a = activo(c), l = S.o.filter((o) => o.cad === c && o.st === "pend"), p = a || donde(c); if (!mapa) return (a ? [a] : []).concat(l); const t = M.tour(l.map((o) => nodo(o.x, o.y)), nodo(p.x, p.y), false); return (a ? [a] : []).concat(t.ord.map((i) => l[i])); };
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
const obs = (o) => o.obs.map((x) => `<div class="obs">${hora(x.h)} · ${esc(x.t)}</div>`).join("");
const telefono = (o) => { let d = o.tel.replace(/\D/g, "").replace(/^0/, ""); if (d.length < 10) return ""; if (!d.startsWith("54")) d = "549" + d; return d; };
const wa = (o, q, t) => { const d = telefono(o); return d ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${d}${t ? "?text=" + encodeURIComponent(t) : ""}">${q}</a>` : ""; };

// ---------- pantallas ----------
const cadN = (c) => `<i style="--c:${COL[c]}"></i>Cadete ${c + 1}`;
// un renglón por pedido; al tocarlo se abre el detalle
const fila = (o, n = "") => `<button type="button" class="fila" data-a="ver" data-id="${o.id}"><b>${n}${esc(dir(o))}</b><small>${o.st === "pend" || o.st === "sin" ? "" : EST[o.st] + (o.h ? " " + hora(o.h) : "")}${o.cob === 2 && o.st !== "no" ? (o.st === "pend" || o.st === "sin" ? "" : ", ") + "falta transferencia" : ""}</small></button>`;
function local() {
  const al = alertas(), pr = S.o.filter((o) => o.st === "no" && !o.cerr), si = S.o.filter((o) => o.st === "sin"), fi = S.o.filter((o) => o.st === "ok" || (o.st === "no" && o.cerr)).sort((a, b) => b.h - a.h);
  let h = `<div class="row">${B("pegar", 0, "Pegar pedido de WhatsApp", "p xl")}${B("nuevo", 0, "Escribirlo a mano", "sec")}</div>`;
  h += al.map((a) => `<div class="al"><p><b>${a.o.cad >= 0 ? "Cadete " + (a.o.cad + 1) + ": " : ""}${esc(a.t)}</b><br>${esc(dir(a.o))}, ${hora(a.h)}</p>${B("visto", a.o.id, "Visto")}</div>`).join("");
  h += pr.map((o) => `<div class="al"><p><b>No se entregó: ${esc(o.mot)}</b><br>${esc(dir(o))}</p><div class="row">${B("asignar", o.id, "Mandar de nuevo")}${B("cerrar", o.id, "Dejar cancelado")}</div></div>`).join("");
  if (si.length) h += `<h3>Sin cadete</h3>` + si.map((o) => `<div class="par">${fila(o)}${B("asignar", o.id, "Asignar", "p")}</div>`).join("");
  let hay = false;
  S.c.forEach((C, c) => {
    const l = cola(c), a = activo(c), plata = S.o.filter((o) => o.cad === c && o.st === "ok" && o.cob === 1 && !o.rend).reduce((s, o) => s + o.total, 0), viejo = C.t && Date.now() - desfase - C.t > 9e4;
    if (!l.length && !plata && !C.on) return; hay = true;
    const e = a ? a.st === "llego" ? "en el domicilio" : C.on && C.t && mapa ? "llega en " + min(falta(c, a)) : "en camino" : l.length ? "no salió" : C.on ? "libre" : "sin conectar";
    h += `<h3>${cadN(c)}<small>${e}${C.on && viejo && a ? ", visto " + hora(C.t + desfase) : ""}</small></h3>${l.map((o, i) => fila(o, i + 1 + ". ")).join("")}`;
    if (plata && !l.length) h += B("rinde", c, "Recibí " + $$(plata) + " en efectivo", "g");
  });
  if (!hay && !si.length) h += '<p class="empty">No hay pedidos.</p>';
  h += `<div class="row pie">${ancho.matches ? "" : B("mapa", 0, verMapa ? "Cerrar mapa" : "Ver mapa")}${B("fin", 0, `Terminados${fi.length ? " (" + fi.length + ")" : ""}`, "", `aria-expanded="${verFin}"`)}</div>`;
  if (verFin) h += fi.map((o) => fila(o)).join("") + `<div class="par otro"><input type="date" id="fecha" aria-label="Buscar otro día" value="${hist ? hist.d : ""}">${B("dia", 0, "Ver ese día")}</div>` + (hist ? hist.o.length ? hist.o.map((o) => fila(o)).join("") : '<p class="empty">Ese día no tiene pedidos archivados.</p>' : "");
  return [h, ""];
}
function ver(o) {
  $("d2t").textContent = dir(o);
  $("d2b").innerHTML = `${sub(o)}<div class="it">${items(o)}</div><div class="pg">${pago(o)}</div>${o.mot ? `<div class="ref">${esc(o.mot)}</div>` : ""}${obs(o)}` + (vivo(o) || o.st === "sin" ? `<div class="acc">${o.st === "sin" || o.st === "pend" ? B("asignar", o.id, o.st === "sin" ? "Asignar cadete" : "Cambiar cadete") : wa(o, "Avisar al cliente", "Hola, somos Luto Bebidas. Tu pedido ya va en camino.")}${o.cob === 2 ? B("verif", o.id, "Transferencia recibida") : ""}${B("ed", o.id, "Editar")}</div>` : "");
  $("d2b").onclick = (e) => { const b = e.target.closest("[data-a]"); if (b) { $("d2").close(); tocar(b); } }; $("d2").showModal();
}
function cadete() {
  const c = S.yo.c, l = cola(c), o = l[0], hechos = S.o.filter((x) => x.st === "ok"), plata = hechos.filter((x) => x.cob === 1 && !x.rend).reduce((s, x) => s + x.total, 0);
  let h = gps.err ? `<p class="msg">${esc(gps.err)}</p>` : "";
  if (!o) return [h + `<p class="empty">${plata ? `Terminaste. Volvé al local y entregá ${$$(plata)}.` : "No tenés pedidos. Cuando llegue uno, suena."}</p><p class="ref nota">El local ve dónde estás mientras tengas esta página abierta.</p>`, ""];
  const lat = (M.lat || 0) - o.y / (M.ky || 1), lon = (M.lon || 0) + o.x / (M.kx || 1), va = o.st !== "pend";
  h += `<div class="big" style="--c:${COL[c]}"><b>${esc(dir(o))}</b>${va && gps.pos && mapa && o.st === "camino" ? `<div class="ref">A unos ${min(falta(c, o))}</div>` : ""}${sub(o)}<div class="it">${items(o)}</div><div class="pg">${pago(o)}${o.cob === 2 ? ", preguntá al local antes de entregar" : ""}</div>${obs(o)}`;
  h += va ? B("ok", o.id, o.cob === 1 ? "Entregado, cobré " + $$(o.total) : "Entregado", "g xl") + `<div class="row">${B("obs", o.id, "Observación")}${B("no", o.id, "Cancelado")}</div>` : B("ir", o.id, l.length > 1 ? `Salgo con los ${l.length} pedidos` : "Salgo", "p xl");
  h += `<div class="row chico">${mapa ? `<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}">Google Maps</a>` : ""}${o.tel ? `<a class="btn" href="tel:${esc(o.tel.replace(/[^\d+]/g, ""))}">Llamar</a>${wa(o, "WhatsApp")}` : ""}</div></div>`;
  return [h, l.length > 1 ? `<h3>Después</h3>${l.slice(1).map((x) => `<div class="par"><div class="fila"><b>${esc(dir(x))}</b><small>${items(x).replace(/<br>/g, ", ")}</small></div>${B("ir", x.id, "Ir primero")}</div>`).join("")}` : ""];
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
  const k = S.o.map((o) => o.id + o.st + o.cad).join() + S.c.map((C) => C.on && !!C.t) + !!gps.pos + verMapa; // sólo reencuadra si cambió algo importante
  if (k !== firmaPins) { firmaPins = k; mapa.fit(); } else mapa.draw();
}
const ancho = matchMedia("(min-width:900px)"); ancho.addEventListener("change", () => S && pintar());
function pintar() {
  if (!S) return;
  const L = S.yo.rol === "local", dos = L && ancho.matches; $("main").classList.toggle("dos", dos); $("quien").textContent = L ? "Local" : "Cadete " + (S.yo.c + 1);
  if (L) { const n = alertas().length + S.o.filter((o) => o.st === "no" && !o.cerr).length; document.title = (n ? `(${n}) ` : "") + "Luto Envíos"; }
  const [h, h2] = L ? local() : cadete();
  $("mapa").hidden = !mapa || (L ? !dos && !verMapa : !S.o.some(vivo));
  if (h + h2 !== dibujo && document.activeElement?.id !== "fecha") { const v = $("fecha")?.value, f = document.activeElement?.dataset, q = f && f.a ? `[data-a="${f.a}"][data-id="${f.id}"]` : ""; dibujo = h + h2; $("app").innerHTML = h; $("app2").innerHTML = h2; if (v && $("fecha")) $("fecha").value = v; if (q) $("main").querySelector(q)?.focus({ preventScroll: true }); }
  if (mapa) enMapa();
}
let volver = null;
function toast(m, d) { clearTimeout(timer); volver = d || null; $("toast").hidden = false; $("toast").firstElementChild.textContent = m; $("undo").hidden = !d; timer = setTimeout(() => { $("toast").hidden = true; }, d ? 9000 : 5000); }
$("undo").addEventListener("click", () => { const v = volver; $("toast").hidden = true; if (v) hacer(v[0], v[1], "Deshecho"); });
let ocupado = false;
async function tocar(b) {
  if (!S || ocupado) return;
  const { a, id } = b.dataset, o = by(id) || (hist && hist.o.find((x) => x.id === +id));
  if (a === "ver") return o && ver(o); if (a === "mapa") { verMapa = !verMapa; pintar(); if (verMapa) $("mapa").scrollIntoView({ block: "nearest" }); return; } if (a === "fin") { verFin = !verFin; return pintar(); }
  if (a === "asignar") return asignar(o); if (a === "obs" || a === "no") return motivo(o, a === "no");
  if (a === "dia") { const d = $("fecha").value; if (!d) return toast("Elegí un día."); try { hist = { d, o: (await api("dia", { d })).o }; b.focus(); pintar(); } catch (x) { toast(x.message); } return; }
  if (["pegar", "nuevo", "ed"].includes(a)) {
    let t = ""; if (a === "pegar") try { t = await navigator.clipboard.readText(); } catch { /* sin permiso: se pega a mano */ }
    try { await mapear(); } catch { return toast("No se pudo cargar el mapa. Revisá internet."); }
    return abrir(a === "ed" ? o : null, a === "pegar", t.trim());
  }
  ocupado = true; b.disabled = true;
  if (a === "rinde") await hacer("rinde", { c: +id }, "Efectivo recibido");
  else if (a === "ok") await hacer("ok", { id: +id, sig: siguiente(+id) }, "Entregado", ["reabrir", { id: +id }]);
  else { if (a === "ir") auto = 0; await hacer(a, { id: +id }, { verif: "Transferencia recibida", cerrar: "Quedó cancelado" }[a]); }
  ocupado = false; if (b.isConnected) b.disabled = false;
  if (["ok", "ir"].includes(a)) scrollTo(0, 0);
}
const siguiente = (id) => cola(S.yo.c).find((x) => x.id !== id && x.st === "pend" && x.sale)?.id;
$("main").addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (b) tocar(b); });

// ---------- ventanas chicas ----------
const opc = (p, sin, act) => { return S.c.map((C, c) => { const n = cuantos(c, sin); return `<button type="button" data-c="${c}" style="--c:${COL[c]}" aria-pressed="${act === c}" ${n >= MAX ? "disabled" : ""}><i></i>Cadete ${c + 1}<small>${n ? n + (n === 1 ? " pedido" : " pedidos") : C.on ? "libre" : "sin conectar"}</small></button>`; }).join(""); };
function asignar(o) {
  $("d2t").textContent = "¿Quién lleva este pedido?"; $("d2b").innerHTML = `<p class="msg">${esc(dir(o))}</p><div class="asi">${opc(o, o.id, o.cad)}</div>`;
  $("d2b").onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; $("d2").close(); hacer("asignar", { id: o.id, cad: +b.dataset.c }, `Le llegó al cadete ${+b.dataset.c + 1}`); }; $("d2").showModal();
}
function motivo(o, no) {
  const L = no ? ["No atiende nadie", "Dirección equivocada", "No quiso el pedido", "No tenía la plata"] : ["No contesta, estoy esperando", "Falta un producto", "Producto equivocado o roto", "Pagó de otra forma"];
  $("d2t").textContent = no ? "¿Por qué se cancela?" : "¿Qué pasó?"; $("d2b").innerHTML = `<div class="asi">${L.map((t) => `<button type="button" data-m="${t}">${t}</button>`).join("")}</div><label>Otra cosa<textarea id="mx" rows="2" maxlength="300"></textarea></label><button type="button" class="p" data-m="" style="width:100%;margin-bottom:8px">Enviar</button>`;
  $("d2b").onclick = async (e) => { const b = e.target.closest("[data-m]"); if (!b) return; const t = b.dataset.m || $("mx").value.trim(); if (!t) return $("mx").focus(); if (await hacer(no ? "no" : "obs", { id: o.id, t, sig: no ? siguiente(o.id) : undefined }, no ? "Cancelado" : "Enviado al local", no ? ["reabrir", { id: o.id }] : null)) $("d2").close(); }; $("d2").showModal();
}
$("d2x").addEventListener("click", () => $("d2").close());

// ---------- cargar pedido ----------
function quien(s = true) {
  if (s && pt) sel = sugerir(pt, ed);
  $("fa").innerHTML = pt ? opc(pt, ed, sel) + `<button type="button" data-c="-1" aria-pressed="${sel < 0}">Después</button>` : "";
  $("fa").hidden = !!ed || !pt; $("fg").textContent = ed ? "Guardar" : sel >= 0 && pt ? `Mandar al cadete ${sel + 1}` : "Guardar";
}
$("fa").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (b) { sel = +b.dataset.c; quien(false); } });
function pin(x, y) { pt = x === undefined ? null : { x: Math.round(x), y: Math.round(y) }; mf.pins = [LOC()]; if (pt) mf.pins.push({ ...pt, c: COL[0], t: "", big: true }); $("tip").textContent = pt ? "Si no es ahí, tocá el lugar en el mapa." : "Tocá el lugar en el mapa."; quien(); }
// "San Martín 2500", "San Martín y Salta" o "San Martín 2500 esquina Salta"
function partir(s) {
  s = s.trim(); if (M.keys.includes(M.norm(s))) return { calle: s, alt: "", esq: "" };
  const [a, b = ""] = s.split(/\s*,?\s+(?:y|esq\.?|esquina|casi)\s+/i), m = a.match(/^(.*\D)[\s,]+(\d{1,5})$/);
  return { calle: m ? m[1].trim() : a, alt: m ? m[2] : "", esq: b.trim() };
}
function ubica() {
  const { calle: a, alt: h, esq: b } = partir($("fs").value), z = a && h ? M.altura(a, h) : null, n = !z && a && b ? M.corner(a, b) : -1;
  if (z || n >= 0) { const x = z ? z.x : M.px(n), y = z ? z.y : M.py(n); pin(x, y); return mf.center(x, y, .45); }
  pin(); const ids = M.find(a);
  if (ids.length) { mf.fit([...M.nodesOf(ids)].map((i) => [M.px(i), M.py(i)])); $("tip").textContent = h || b ? "No pude ubicarla. Tocá el lugar en el mapa." : "Agregá la altura o la esquina, o tocá el mapa."; } else { if (a) $("tip").textContent = "No encuentro esa calle. Tocá el lugar en el mapa."; mf.draw(); }
}
const val = (i) => $(i).value.trim(), plata = (i) => +val(i).replace(/[,.]\d{1,2}$/, "").replace(/\D/g, "");
const falla = { dir: () => !val("fs") ? "Falta la dirección." : !pt ? "Tocá el lugar en el mapa." : "", ped: () => !val("fi") ? "Falta qué pidió." : /¿cuántos\?/.test(val("fi")) ? "Completá la cantidad donde dice ¿cuántos?" : "", pag: () => !val("fp") ? "Falta cómo paga." : val("fp") === "1" && !plata("ft") ? "Falta el total a cobrar." : "" };
const pagar = (v) => { $("fp").value = v; document.querySelectorAll("#pag [data-p]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.p === String(v))); $("cobro").hidden = String(v) !== "1"; };
$("pag").addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) { pagar(b.dataset.p); if (b.dataset.p === "1" && !val("ft")) $("ft").focus(); } });
function llenar(o) { $("fs").value = dir(o); $("fi").value = o.items; $("ft").value = o.total || ""; $("fc").value = o.con || ""; $("fr").value = o.ref; $("fn").value = o.nom; $("fl").value = o.tel; pagar(o.cob ?? ""); }
// con todo: los campos completos. Sin todo: un resumen de lo que se entendió y sólo los campos que faltan.
function mostrar(todo) {
  for (const k in falla) $(k).hidden = !todo && !falla[k]();
  $("mas").hidden = !todo; $("res").hidden = todo;
  if (!todo) $("rt").innerHTML = [falla.dir() ? "" : `<b>${esc(val("fs"))}</b>`, [val("fr"), val("fn")].filter(Boolean).map(esc).join(" · "), falla.ped() ? "" : esc(val("fi")).replace(/\n/g, "<br>"), falla.pag() ? "" : `<b>${pago({ cob: +val("fp"), total: plata("ft"), con: plata("fc") })}</b>`].filter(Boolean).map((x) => `<div>${x}</div>`).join("");
}
function interpretar(t) {
  const r = Leer(t); if (!r || (!r.calle && !r.items)) { $("av").hidden = false; $("av").textContent = "Lo que copiaste no parece un pedido. Pegalo acá o completá los datos."; mostrar(true); return; }
  llenar({ ...r, cob: r.pago === "" ? "" : +r.pago }); ubica(); $("pega").hidden = true; mostrar(false);
  const f = Object.values(falla).map((x) => x()).filter(Boolean); $("av").textContent = [r.retiro ? "Este pedido es para retirar en el local." : "", ...f].filter(Boolean).join(" "); $("av").hidden = !$("av").textContent;
}
function abrir(o, pegar, t) {
  ed = o ? o.id : 0; sel = o ? o.cad : -1; $("form").reset(); $("er").textContent = ""; $("av").hidden = true; $("mas").open = !!o && !!(o.ref || o.nom || o.tel);
  $("dt").textContent = o ? "Editar pedido" : "Pedido nuevo"; $("pega").hidden = !pegar; $("fd").hidden = !o; $("fd").textContent = "Borrar";
  pagar(""); if (o) llenar(o);
  $("dlg").showModal(); $("dlg").scrollTop = 0; if (o) { pin(o.x, o.y); mf.center(o.x, o.y, .45); } else { pin(); mf.fit([[-1800, -1800], [600, 1800]]); }
  mostrar(true); if (t) interpretar(t); else (pegar ? $("fw") : o ? $("fx") : $("fs")).focus();
}
$("fs").addEventListener("change", ubica);
$("fw").addEventListener("input", () => { if (val("fw")) interpretar(val("fw")); });
$("rc").addEventListener("click", () => mostrar(true));
$("fx").addEventListener("click", () => $("dlg").close());
$("fd").addEventListener("click", async () => { if ($("fd").textContent === "Borrar") { $("fd").textContent = "¿Seguro? Tocá de nuevo"; return; } if (await hacer("borrar", { id: ed }, "Pedido borrado")) $("dlg").close(); });
$("form").addEventListener("submit", async (e) => {
  e.preventDefault(); if ($("fg").disabled) return;
  for (const k in falla) { const m = falla[k](); if (m) { $("er").textContent = m; $(k).hidden = false; return; } }
  $("er").textContent = ""; const cob = +val("fp"), o = { ...partir(val("fs")), ref: val("fr"), nom: val("fn"), tel: val("fl"), items: val("fi"), total: plata("ft"), cob, con: cob === 1 ? plata("fc") : 0, ...pt };
  $("fg").disabled = true; const n = ++turno;
  try { recibir(await api(ed ? "editar" : "crear", ed ? { id: ed, o } : { o, cad: sel }), n); $("dlg").close(); toast(ed ? "Pedido actualizado" : sel < 0 ? "Guardado, sin cadete" : `Le llegó al cadete ${sel + 1}`); } catch (x) { $("er").textContent = x.message; }
  $("fg").disabled = false;
});
(async () => { mapear().catch(() => {}); try { await dentro(await api("estado")); } catch (e) { fuera(); if (e.message !== "Entrá con tu usuario.") $("le").textContent = e.message; } })();
}
