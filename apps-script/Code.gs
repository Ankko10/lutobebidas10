/**
 * ============================================================================
 *  LUTO BEBIDAS — API privada para el Panel de Administración (admin.html)
 * ============================================================================
 *  Se publica como "Aplicación web" desde la planilla "Precios página web".
 *
 *  GET  ?action=list            → productos + categorías (lectura, sin contraseña:
 *                                 son los mismos datos que ya muestra la tienda)
 *  POST { action, token, ... }  → login, list, addProduct, updateProduct,
 *                                 deleteProduct, renameCategory (con contraseña)
 *
 *  Los POST llegan como "text/plain" con un JSON adentro: así el navegador no
 *  hace la verificación previa de CORS que Apps Script no soporta.
 *
 *  Instrucciones de instalación y publicación: al final del archivo.
 * ============================================================================
 */

const SHEET_NAME = "Hoja 1";
const ADMIN_TOKEN = "CAMBIAR_POR_TU_CONTRASENA";

/** Texto exacto que la tienda interpreta como "sin stock". */
const API_SIN_STOCK = "sin stock";

/** Variantes mal tipeadas de "sin stock" que se corrigen solas. */
const API_REGEX_SIN_STOCK = /sin\s*s?to(?:ck|k|c)|agotad[oa]/i;

/** Columnas obligatorias del encabezado (se buscan por nombre, no por posición). */
const API_COLUMNAS = ["id", "name", "category", "price", "promoPrice", "promoQty", "img"];

/** Correcciones automáticas de categorías (en minúsculas y sin tildes). */
const API_ALIAS_CATEGORIAS = { "vino": "vinos", "combo": "combos" };


// ----------------------------------------------------------------------------
// PUNTOS DE ENTRADA
// ----------------------------------------------------------------------------

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "list";
    if (action === "list") return apiJson_(apiListar_());
    return apiJson_({ ok: false, error: "Acción no válida: " + action });
  } catch (err) {
    return apiJson_({ ok: false, error: apiMensajeError_(err) });
  }
}

function doPost(e) {
  // 1) Leer el JSON enviado por admin.html.
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return apiJson_({ ok: false, error: "Pedido inválido (no es JSON)." });
  }

  // 2) Seguridad: no permitir nada si la contraseña sigue siendo la de ejemplo.
  if (ADMIN_TOKEN === "CAMBIAR_POR_TU_CONTRASENA" || ADMIN_TOKEN.length < 8) {
    return apiJson_({
      ok: false,
      error: "Configurá ADMIN_TOKEN en Code.gs (mínimo 8 caracteres) y volvé a implementar la aplicación web.",
    });
  }

  // 3) Validar la contraseña en TODAS las acciones del POST.
  if (!apiTokenValido_(body.token)) {
    Utilities.sleep(1500); // frena intentos de adivinar la contraseña por fuerza bruta
    return apiJson_({ ok: false, error: "Contraseña incorrecta" });
  }

  if (body.action === "login") return apiJson_({ ok: true });
  if (body.action === "list") return apiJson_(apiListar_());

  // 4) Acciones de escritura: de a una por vez, para no pisar cambios.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return apiJson_({ ok: false, error: "La planilla está ocupada. Probá de nuevo en unos segundos." });
  }

  try {
    let resultado;
    switch (body.action) {
      case "addProduct":     resultado = apiAgregarProducto_(body.product || body); break;
      case "updateProduct":  resultado = apiActualizarProducto_(body.product || body); break;
      case "deleteProduct":  resultado = apiEliminarProducto_(body.id); break;
      case "renameCategory": resultado = apiRenombrarCategoria_(body.oldName, body.newName); break;
      default:
        return apiJson_({ ok: false, error: "Acción no válida: " + body.action });
    }
    SpreadsheetApp.flush();
    return apiJson_(Object.assign({ ok: true }, resultado));
  } catch (err) {
    return apiJson_({ ok: false, error: apiMensajeError_(err) });
  } finally {
    lock.releaseLock();
  }
}


// ----------------------------------------------------------------------------
// ACCIONES
// ----------------------------------------------------------------------------

/** list: productos válidos (con name) y categorías únicas con su cantidad. */
function apiListar_() {
  const ctx = apiHoja_();
  const productos = [];
  const conteo = {};

  ctx.filas.forEach((fila) => {
    const name = apiTexto_(fila[ctx.col.name]);
    if (!name) return; // filas vacías o separadoras

    const category = apiCategoria_(fila[ctx.col.category]);
    productos.push({
      id: apiTexto_(fila[ctx.col.id]),
      name: name,
      category: category,
      price: apiPrecioParaMostrar_(fila[ctx.col.price]),
      promoPrice: apiEnteroOVacio_(fila[ctx.col.promoPrice]),
      promoQty: apiEnteroOVacio_(fila[ctx.col.promoQty]),
      img: apiTexto_(fila[ctx.col.img]),
    });
    if (category) conteo[category] = (conteo[category] || 0) + 1;
  });

  const categories = Object.keys(conteo).sort()
    .map((nombre) => ({ name: nombre, count: conteo[nombre] }));

  return { ok: true, products: productos, categories: categories };
}

/** addProduct: calcula el próximo id numérico y agrega la fila al final. */
function apiAgregarProducto_(datos) {
  const ctx = apiHoja_();
  const producto = apiValidarProducto_(datos);

  let maxId = 0;
  ctx.filas.forEach((fila) => {
    const n = Number(String(fila[ctx.col.id]).trim());
    if (isFinite(n) && n > maxId) maxId = Math.floor(n);
  });
  const nuevoId = maxId + 1;

  const fila = new Array(ctx.totalColumnas).fill("");
  fila[ctx.col.id] = nuevoId;
  apiVolcarProducto_(fila, ctx.col, producto);
  ctx.hoja.appendRow(fila);

  return { id: String(nuevoId), message: "Producto agregado (id " + nuevoId + ")." };
}

/** updateProduct: busca la fila por id y actualiza sus datos. */
function apiActualizarProducto_(datos) {
  const ctx = apiHoja_();
  const nroFila = apiBuscarFilaPorId_(ctx, datos.id);
  const producto = apiValidarProducto_(datos);

  const rango = ctx.hoja.getRange(nroFila, 1, 1, ctx.totalColumnas);
  const fila = rango.getValues()[0];
  apiVolcarProducto_(fila, ctx.col, producto);
  rango.setValues([fila]);

  return { id: String(datos.id), message: "Producto actualizado." };
}

/** deleteProduct: busca la fila por id y la elimina. */
function apiEliminarProducto_(id) {
  const ctx = apiHoja_();
  const nroFila = apiBuscarFilaPorId_(ctx, id);
  const nombre = apiTexto_(ctx.filas[nroFila - 2][ctx.col.name]);
  ctx.hoja.deleteRow(nroFila);
  return { id: String(id), message: 'Producto "' + nombre + '" eliminado.' };
}

/** renameCategory: cambia oldName por newName en todas las filas. */
function apiRenombrarCategoria_(oldName, newName) {
  const viejo = apiCategoria_(oldName);
  const nuevo = apiCategoria_(newName);
  if (!viejo || !nuevo) throw new Error("Indicá la categoría actual y el nombre nuevo.");
  if (viejo === nuevo) throw new Error("El nombre nuevo es igual al actual.");

  const ctx = apiHoja_();
  if (!ctx.filas.length) throw new Error("La hoja no tiene productos.");

  const rango = ctx.hoja.getRange(2, ctx.col.category + 1, ctx.filas.length, 1);
  const valores = rango.getValues();
  const formulas = rango.getFormulas();
  let cambiados = 0;

  valores.forEach((v, i) => {
    if (formulas[i][0]) return; // no pisar fórmulas
    if (apiCategoria_(v[0]) === viejo) {
      v[0] = nuevo;
      cambiados++;
    }
  });
  if (!cambiados) throw new Error('No hay productos con la categoría "' + viejo + '".');

  // Escribimos la columna en bloque, volviendo a poner las fórmulas donde había.
  rango.setValues(valores.map((v, i) => [formulas[i][0] || v[0]]));
  return { updated: cambiados, message: cambiados + ' productos pasaron de "' + viejo + '" a "' + nuevo + '".' };
}


// ----------------------------------------------------------------------------
// VALIDACIÓN Y NORMALIZACIÓN
// ----------------------------------------------------------------------------

/** Valida y limpia los datos que manda el panel. Lanza un error legible si algo está mal. */
function apiValidarProducto_(d) {
  const name = apiTexto_(d.name).slice(0, 120);
  if (!name) throw new Error("El nombre es obligatorio.");

  const category = apiCategoria_(d.category).slice(0, 60);
  if (!category) throw new Error("La categoría es obligatoria.");

  // price: número entero, "sin stock" o vacío.
  let price = "";
  const precioTexto = apiTexto_(d.price);
  if (precioTexto) {
    if (API_REGEX_SIN_STOCK.test(apiSinTildes_(precioTexto))) {
      price = API_SIN_STOCK;
    } else {
      const n = apiNumeroAR_(d.price);
      if (n === null || n < 0) throw new Error('Precio inválido: "' + precioTexto + '".');
      price = Math.round(n);
    }
  }

  const promoPrice = apiEnteroOpcional_(d.promoPrice, "Precio promo");
  const promoQty = apiEnteroOpcional_(d.promoQty, "Cantidad promo");
  if (promoQty === 0) throw new Error("La cantidad de la promo debe ser mayor a 0.");

  const img = apiTexto_(d.img).slice(0, 300);
  if (/[<>"]/.test(img)) throw new Error("El nombre de la imagen tiene caracteres no válidos.");

  return { name, category, price, promoPrice, promoQty, img };
}

/** Copia los datos del producto a un array de fila (respetando las demás columnas). */
function apiVolcarProducto_(fila, col, p) {
  fila[col.name] = apiSeguroParaCelda_(p.name);
  fila[col.category] = apiSeguroParaCelda_(p.category);
  fila[col.price] = p.price;
  fila[col.promoPrice] = p.promoPrice;
  fila[col.promoQty] = p.promoQty;
  fila[col.img] = apiSeguroParaCelda_(p.img);
}

/** Evita que un texto que empieza con "=" se guarde como fórmula. */
function apiSeguroParaCelda_(texto) {
  return /^[=+@]/.test(texto) ? "'" + texto : texto;
}

/** Minúsculas, sin tildes, sin espacios dobles y con alias (vino → vinos). */
function apiCategoria_(valor) {
  const cat = apiSinTildes_(apiTexto_(valor)).toLowerCase();
  return API_ALIAS_CATEGORIAS[cat] || cat;
}

/** Precio tal como lo ve el panel: número, "sin stock", "" o el texto original si es raro. */
function apiPrecioParaMostrar_(valor) {
  const texto = apiTexto_(valor);
  if (!texto) return "";
  if (API_REGEX_SIN_STOCK.test(apiSinTildes_(texto))) return API_SIN_STOCK;
  const n = apiNumeroAR_(valor);
  return n === null ? texto : Math.round(n);
}

function apiEnteroOVacio_(valor) {
  const n = apiNumeroAR_(valor);
  return n === null ? "" : Math.round(n);
}

function apiEnteroOpcional_(valor, etiqueta) {
  if (!apiTexto_(valor)) return "";
  const n = apiNumeroAR_(valor);
  if (n === null || n < 0) throw new Error(etiqueta + ' inválido: "' + valor + '".');
  return Math.round(n);
}

/**
 * Convierte texto de precio en formato argentino a número.
 * "$ 12.500" → 12500 | "12.500,50" → 12500.5 | "$1500.-" → 1500 | "abc" → null
 */
function apiNumeroAR_(valor) {
  if (typeof valor === "number") return isFinite(valor) ? valor : null;
  let s = apiTexto_(valor).replace(/ars|\$/gi, "").replace(/\s+/g, "").replace(/[.,]-$/, "");
  if (!s) return null;

  const comas = (s.match(/,/g) || []).length;
  if (comas > 1) s = s.replace(/,/g, "");
  else if (comas === 1) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");

  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}

function apiTexto_(valor) {
  return valor === null || valor === undefined ? "" : String(valor).replace(/\s+/g, " ").trim();
}

function apiSinTildes_(texto) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}


// ----------------------------------------------------------------------------
// AUXILIARES
// ----------------------------------------------------------------------------

/** Lee la hoja completa y ubica cada columna por el nombre del encabezado. */
function apiHoja_() {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!hoja) throw new Error('No existe la pestaña "' + SHEET_NAME + '".');

  const totalColumnas = hoja.getLastColumn();
  const totalFilas = hoja.getLastRow();
  if (totalColumnas < 1 || totalFilas < 1) throw new Error("La hoja está vacía (falta el encabezado).");

  const valores = hoja.getRange(1, 1, totalFilas, totalColumnas).getValues();
  const encabezados = valores[0].map((h) => String(h).trim().toLowerCase());

  const col = {};
  const faltan = [];
  API_COLUMNAS.forEach((nombre) => {
    const idx = encabezados.indexOf(nombre.toLowerCase());
    if (idx === -1) faltan.push(nombre);
    col[nombre] = idx;
  });
  if (faltan.length) throw new Error("Faltan columnas en el encabezado: " + faltan.join(", "));

  return { hoja, col, totalColumnas, filas: valores.slice(1) };
}

/** Devuelve el número de fila (1-based) del producto con ese id. */
function apiBuscarFilaPorId_(ctx, id) {
  const buscado = apiTexto_(id);
  if (!buscado) throw new Error("Falta el id del producto.");

  const encontrados = [];
  ctx.filas.forEach((fila, i) => {
    if (apiTexto_(fila[ctx.col.id]) === buscado) encontrados.push(i + 2);
  });

  if (!encontrados.length) {
    throw new Error("No encontré el producto con id " + buscado + ". Puede que alguien lo haya borrado: recargá la lista.");
  }
  if (encontrados.length > 1) {
    throw new Error("Hay " + encontrados.length + " filas con el id " + buscado +
      " (filas " + encontrados.join(", ") + "). Corregilo en la planilla para no modificar el producto equivocado.");
  }
  return encontrados[0];
}

/** Compara la contraseña sin cortar en el primer carácter distinto. */
function apiTokenValido_(token) {
  if (typeof token !== "string" || token.length !== ADMIN_TOKEN.length) return false;
  let diferencia = 0;
  for (let i = 0; i < token.length; i++) {
    diferencia |= token.charCodeAt(i) ^ ADMIN_TOKEN.charCodeAt(i);
  }
  return diferencia === 0;
}

function apiMensajeError_(err) {
  return String((err && err.message) || err);
}

function apiJson_(objeto) {
  return ContentService
    .createTextOutput(JSON.stringify(objeto))
    .setMimeType(ContentService.MimeType.JSON);
}


/* ============================================================================
 *  CÓMO INSTALARLO Y PUBLICARLO
 * ============================================================================
 *  1. Abrí la planilla "Precios página web" → Extensiones → Apps Script.
 *     Reemplazá el contenido de "Código.gs" por este archivo completo.
 *     Arriba de todo, cambiá ADMIN_TOKEN por tu contraseña (mínimo 8
 *     caracteres, larga y difícil de adivinar) y guardá con Ctrl+S.
 *
 *  2. Botón azul "Implementar" → "Nueva implementación" → engranaje →
 *     "Aplicación web". Completá:
 *        • Descripción:              Panel admin
 *        • Ejecutar como:            Yo (tu cuenta)
 *        • Quién tiene acceso:       Cualquier usuario
 *     Tocá "Implementar" y autorizá los permisos: "Autorizar acceso" → tu
 *     cuenta → "Configuración avanzada" → "Ir a ... (no seguro)" → "Permitir".
 *     (Es tu propio script; Google muestra ese aviso porque no está verificado.)
 *
 *  3. Copiá la "URL de la aplicación web" (termina en /exec). Abrí admin.html
 *     y pegala en la primera línea del <script>:
 *        const APPS_SCRIPT_URL = "https://script.google.com/macros/s/XXXX/exec";
 *     Subí admin.html al repositorio de GitHub Pages junto a index.html.
 *
 *  4. Entrá a https://TU-USUARIO.github.io/TU-REPO/admin.html, poné la
 *     contraseña y listo.
 *     IMPORTANTE: cada vez que cambies este código (o la contraseña), andá a
 *     Implementar → Gestionar implementaciones → lápiz → Versión: "Nueva
 *     versión" → Implementar. Así la URL sigue siendo la misma; si hacés una
 *     "Nueva implementación", la URL cambia y hay que volver a pegarla.
 * ============================================================================
 */
