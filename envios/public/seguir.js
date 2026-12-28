// Lo que ve el cliente en /p/<código>. Consulta sola mientras está abierta; con la pantalla apagada no consulta.
const $ = (i) => document.getElementById(i), codigo = (location.pathname.match(/\/p\/([a-z0-9]+)/) || [])[1] || "";
const plata = (n) => "$" + Math.round(n).toLocaleString("es-AR");
// título, qué decir, tramos llenos, lugar de la moto (0 a 1)
const ESTADOS = {
  espera: ["Esperando confirmación", "Cuando el local confirme tu pedido lo vas a ver acá. Si todavía no mandaste el mensaje por WhatsApp, mandalo para que lo recibamos.", 0, 0],
  transf: ["Esperando la transferencia", "Ya tenemos tu pedido. Lo confirmamos cuando llegue la transferencia.", 0, 0],
  conf: ["Pedido confirmado", "Ya tenemos tu pedido. Te avisamos acá cuando salga.", 1, .12],
  camino: ["En camino", "El cadete va para tu casa.", 2, .55],
  llego: ["Llegó tu pedido", "El cadete ya está en tu dirección.", 2, .9],
  ok: ["Entregado", "¡Gracias por tu compra!", 3, 1],
  no: ["No se pudo entregar", "Escribinos por WhatsApp y lo resolvemos.", 0, 0],
  baja: ["Pedido cancelado", "Si no lo pediste vos, escribinos por WhatsApp.", 0, 0],
};
let timer, ultimo = "";
function pintar(d) {
  const firma = JSON.stringify(d); if (firma === ultimo) return; ultimo = firma;
  const [t, x, n, a] = ESTADOS[d.st] || ESTADOS.espera, corto = d.st === "no" || d.st === "baja", debe = d.cob === 2 && !corto && d.st !== "ok";
  $("n").textContent = d.n ? "Pedido N° " + d.n : ""; $("st").textContent = t; document.title = t + " · Luto Bebidas";
  $("tx").textContent = d.antes ? "El cadete ya salió. Tiene otra entrega antes que la tuya." : d.st === "ok" && d.h ? `Lo entregamos a las ${new Date(d.h).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}. ${x}` : x;
  $("ps").hidden = false; $("pa").hidden = $("ca").hidden = corto; $("ps").classList.toggle("fin", d.st === "ok");
  [...$("pa").children].forEach((li, i) => { li.classList.toggle("si", i < n); if (i === n - 1) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
  $("ca").style.setProperty("--a", d.antes ? .35 : a);
  $("pt").textContent = d.st === "transf" ? "IMPORTANTE: el pedido se confirma una vez realizada la transferencia. Cuando la hagas, mandanos el comprobante por WhatsApp." : "Todavía no vimos tu transferencia. Mandanos el comprobante por WhatsApp.";
  $("pago").hidden = !debe; $("ali").hidden = !d.alias; $("al").textContent = d.alias || "";
  $("de").hidden = !d.items; $("it").replaceChildren(...String(d.items || "").split("\n").filter(Boolean).map((l) => {
    const f = document.createElement("div"), m = l.match(/^(\d+) (.+)$/), s = document.createElement("span");
    if (m) { const b = document.createElement("b"); b.textContent = m[1] + "x"; f.append(b); } s.textContent = m ? m[2] : l; f.append(s); return f;
  }));
  $("to").hidden = !d.total; $("tt").textContent = plata(d.total || 0); $("en").hidden = !d.envio; $("ev").textContent = plata(d.envio || 0);
  $("cp").textContent = d.cob === 1 ? "Pagás en efectivo al recibirlo." : d.cob === 0 ? "Ya está pago." : "";
  $("wa").textContent = debe ? "Mandar comprobante por WhatsApp" : "Escribinos por WhatsApp";
  $("wa").href = "https://wa.me/5493424368831?text=" + encodeURIComponent(`Hola Luto Bebidas, ${debe ? "les mando el comprobante de" : "consulto por"} mi pedido${d.n ? " N° " + d.n : ""}.`);
}
async function mirar() {
  clearTimeout(timer); if (document.hidden) return;
  let espera = 20000;
  try {
    const r = await fetch("/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ a: "seguir", p: codigo }) });
    if (r.status === 404) { $("st").textContent = "Este link no es válido"; $("ca").hidden = true; return; }
    if (!r.ok) throw 0;
    const d = await r.json(); pintar(d); $("red").hidden = true;
    if (["ok", "no", "baja"].includes(d.st)) espera = 120000; // ya terminó: casi no cambia
  } catch { $("red").hidden = false; }
  clearTimeout(timer); timer = setTimeout(mirar, espera);
}
$("wa").href = "https://wa.me/5493424368831";
$("co").addEventListener("click", async () => { try { await navigator.clipboard.writeText($("al").textContent); $("co").textContent = "Copiado"; setTimeout(() => { $("co").textContent = "Copiar"; }, 2000); } catch { /* queda a la vista para copiarlo a mano */ } });
document.addEventListener("visibilitychange", mirar); mirar();
