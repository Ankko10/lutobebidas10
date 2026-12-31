"use strict";

// Configuración conservada.
const SHEET_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTN74fW388f062boSGyc5Ivglg7ydSR3QQlQUxSBYYKCjDiU9-bS_uq4lcUR15T1HcOpoENiltIhPjg/pub?gid=0&single=true&output=csv";
const WHATSAPP_NUMBER = "5493424368831";
const TRACKING_URL = "https://lutobebidas.vercel.app/p/";
const TRACKING_STORAGE = "luto-tracking";
const TRACKING_HOURS = 12;
const DRAFT_STORAGE = "luto-tracking-draft";
const LEAVE_MS = 60 * 1000;
const IMAGE_FOLDER = "img/";
const FALLBACK_IMAGE = "img/placeholder-bebida.svg";
const CATALOG_CACHE = "luto-catalog-cache";
const CART_STORAGE = "luto-cart";
const CHECKOUT_STORAGE = "luto-checkout";
const STOCK_REFRESH_MS = 2 * 60 * 1000;
const VIEW_STORAGE = "luto-view";
const VERSION_STORAGE = "luto-version";
const VERSION_CHECK_MS = 5 * 60 * 1000;
const IDLE_MS = 30 * 1000;
const TRACKING_CHECK_MS = 60 * 1000;
const PULL_PX = 60;

const COMBO_IDS = new Set([
    "910","912","913","914","915","916","917","920","921",
    "930","931","932","933","934","1008","1009","1010","1011",
    "1012","1013","1014","1015","1016","1017","1018","1019",
    "1020","1021","1022","1023","1024","1025","1026"
]);

const state = { products: [], cart: [], category: "todos", sort: "todos", query: "", loadedAt: 0,
    pendingOrder: null, newVersion: "", lastTouch: 0 };
const elements = {};

document.addEventListener("DOMContentLoaded", () => {
    cacheElements();
    bindEvents();
    loadCart();
    loadCheckoutFields();
    const scroll = restoreView();
    loadProducts();
    if (scroll) window.scrollTo({ top: scroll, behavior: "instant" });
});

function cacheElements() {
    [
        "search-input","clear-search","category-select","sort-select","reload-button","pull-refresh","main",
        "catalog-list","cart-button","cart-count","order-summary","summary-count",
        "summary-total","view-order","cart-modal","cart-items","cart-total",
        "whatsapp-button","copy-order-button","clear-cart-button","toast",
        "delivery-select","pickup-address","address-field","address-input",
        "name-field","name-input","name-warning",
        "phone-field","phone-input","phone-warning",
        "payment-select","transfer-warning","cash-field","cash-input","order-note","ice-suggestion",
        "cart-savings","stock-warning","photo-modal","photo-large","photo-title",
        "track-link"
    ].forEach((id) => elements[toCamel(id)] = document.getElementById(id));
}

function toCamel(value) {
    return value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

function bindEvents() {
    elements.searchInput.addEventListener("input", () => {
        state.query = normalizeSearch(elements.searchInput.value);
        elements.clearSearch.classList.toggle("visible", elements.searchInput.value.length > 0);
        renderCatalog();
    });
    elements.clearSearch.addEventListener("click", () => {
        elements.searchInput.value = "";
        state.query = "";
        elements.clearSearch.classList.remove("visible");
        elements.searchInput.focus();
        renderCatalog();
    });
    elements.categorySelect.addEventListener("change", () => {
        state.category = elements.categorySelect.value;
        renderCatalog();
    });
    elements.sortSelect.addEventListener("change", () => {
        state.sort = elements.sortSelect.value;
        renderCatalog();
    });
    elements.reloadButton.addEventListener("click", loadProducts);
    bindPullToRefresh();
    elements.cartButton.addEventListener("click", openCart);
    elements.viewOrder.addEventListener("click", openCart);
    elements.whatsappButton.addEventListener("click", sendWhatsAppOrder);
    elements.copyOrderButton.addEventListener("click", copyOrder);
    elements.clearCartButton.addEventListener("click", clearCartWithConfirmation);
    elements.deliverySelect.addEventListener("change", updateCheckoutFields);
    elements.paymentSelect.addEventListener("change", updateCheckoutFields);
    ["deliverySelect","paymentSelect","addressInput","nameInput","phoneInput","cashInput","orderNote"].forEach((key) =>
        elements[key].addEventListener("change", saveCheckoutFields)
    );
    elements.nameInput.addEventListener("input", () => {
        if (!elements.nameWarning.hidden) updateNameWarning();
    });
    elements.phoneInput.addEventListener("input", () => {
        if (!elements.phoneWarning.hidden) updatePhoneWarning();
    });
    document.querySelectorAll("[data-close-modal]").forEach((element) =>
        element.addEventListener("click", closeCart)
    );
    document.querySelectorAll("[data-close-photo]").forEach((element) =>
        element.addEventListener("click", closePhoto)
    );
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeCart();
            closePhoto();
        }
    });
    checkTracking();
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            finishPendingOrder();
            return;
        }
        checkTracking();
        checkVersion(true);
    });
    ["pointerdown", "keydown", "scroll"].forEach((type) =>
        window.addEventListener(type, () => { state.lastTouch = Date.now(); }, { passive: true })
    );
    window.setInterval(checkVersion, VERSION_CHECK_MS);
    window.setInterval(checkTracking, TRACKING_CHECK_MS);
}

// Deslizar el dedo hacia abajo desde arriba de todo: aparece la flecha y, a cierta distancia, se actualiza.
function bindPullToRefresh() {
    const arrow = elements.pullRefresh;
    const page = elements.main;
    let startY = null, startX = 0, pulled = 0, pulling = false, refreshing = false;

    const move = (distance) => {
        pulled = distance;
        page.style.transform = distance ? `translateY(${distance}px)` : "";
        arrow.style.transform = `translateY(${distance / 2 - 22}px)`;
        arrow.style.opacity = Math.min(1, distance / 40);
        arrow.firstElementChild.style.transform = `rotate(${distance * 6}deg)`;
        arrow.classList.toggle("ready", distance >= PULL_PX);
    };
    const close = () => {
        arrow.classList.add("released");
        move(0);
        window.setTimeout(() => { if (!pulling && !refreshing) arrow.hidden = true; }, 240);
    };
    const cancel = () => {
        startY = null;
        if (pulling) { pulling = false; close(); }
    };

    window.addEventListener("touchstart", (event) => {
        if (event.touches.length > 1) return cancel();
        if (refreshing || window.scrollY > 0 || document.querySelector(".modal.open, .photo-modal.open") ||
            event.target.closest("input, select, .fixed-bottom-container")) return;
        startY = event.touches[0].clientY;
        startX = event.touches[0].clientX;
    }, { passive: true });
    window.addEventListener("touchmove", (event) => {
        if (startY === null) return;
        const y = event.touches[0].clientY - startY;
        const x = Math.abs(event.touches[0].clientX - startX);
        if (!pulling) {
            if (Math.max(Math.abs(y), x) < 8) return;
            if (y < x || window.scrollY > 0) { startY = null; return; }
            pulling = true;
            arrow.hidden = false;
            arrow.classList.remove("released");
            arrow.style.top = `${document.querySelector(".site-header").offsetHeight}px`;
        }
        if (event.cancelable) event.preventDefault();
        move(Math.max(0, Math.min(84, y * 0.45)));
    }, { passive: false });
    window.addEventListener("touchcancel", cancel);
    window.addEventListener("touchend", async () => {
        if (!pulling || pulled < PULL_PX) return cancel();
        startY = null;
        pulling = false;
        refreshing = true;
        arrow.classList.add("released", "spinning");
        move(PULL_PX);
        const [loaded] = await Promise.all([
            loadProducts(), new Promise((resolve) => window.setTimeout(resolve, 600))
        ]);
        refreshing = false;
        arrow.classList.remove("spinning");
        close();
        showToast(loaded ? "Catálogo actualizado" : "No se pudo actualizar. Revisá internet.");
        if (loaded) checkVersion(true);
    });
}

async function loadProducts() {
    const cached = readCatalogCache();
    if (cached && !state.products.length) {
        state.products = applyComboStock(cached.products);
        renderCategoryOptions();
        renderCatalog();
    }

    elements.reloadButton.disabled = true;
    elements.reloadButton.textContent = "Actualizando...";
    if (!state.products.length) {
        elements.catalogList.innerHTML = '<p class="loading">Cargando productos...</p>';
    }

    try {
        const response = await fetch(SHEET_URL, { cache: "no-store" });
        if (!response.ok) throw new Error(`Respuesta ${response.status}`);
        const rows = parseCSV(await response.text());
        const products = rows.map(normalizeProduct).filter((product) => product && product.name);
        if (!products.length) throw new Error("Hoja vacía");
        state.products = applyComboStock(products);
        state.loadedAt = Date.now();
        writeCatalogCache(products);
        renderCategoryOptions();
        renderCatalog();
        updateCartUI();
        if (elements.cartModal.classList.contains("open")) renderCart();
        return true;
    } catch (error) {
        console.error("No se pudieron cargar los productos:", error);
        if (!state.products.length) {
            elements.catalogList.innerHTML =
                '<p class="error-state">No se pudo cargar el catálogo.<button id="retry-button" class="retry-button" type="button">Reintentar</button></p>';
            document.getElementById("retry-button").addEventListener("click", loadProducts);
        }
        return false;
    } finally {
        elements.reloadButton.disabled = false;
        elements.reloadButton.textContent = "Actualizar";
    }
}

function readCatalogCache() {
    try {
        const cached = JSON.parse(localStorage.getItem(CATALOG_CACHE) || "null");
        if (cached && Array.isArray(cached.products) && cached.products.length) return cached;
    } catch (error) {
        console.warn("No se pudo leer el catálogo guardado:", error);
    }
    return null;
}

function writeCatalogCache(products) {
    try {
        localStorage.setItem(CATALOG_CACHE, JSON.stringify({ timestamp: Date.now(), products }));
    } catch (error) {
        console.warn("No se pudo guardar el catálogo:", error);
    }
}

function parseCSV(csv) {
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < csv.length; i += 1) {
        const char = csv[i], next = csv[i + 1];
        if (char === '"' && quoted && next === '"') { field += '"'; i += 1; }
        else if (char === '"') quoted = !quoted;
        else if (char === "," && !quoted) { row.push(field.trim()); field = ""; }
        else if ((char === "\n" || char === "\r") && !quoted) {
            if (char === "\r" && next === "\n") i += 1;
            row.push(field.trim()); rows.push(row); row = []; field = "";
        } else field += char;
    }
    if (field.length || row.length) { row.push(field.trim()); rows.push(row); }
    const populated = rows.filter((values) =>
        values.some((value) => value.toString().trim().length)
    );
    if (populated.length < 2) return [];
    const headers = populated[0].map(normalizeHeader);
    return populated.slice(1).map((values) => {
        const record = {};
        headers.forEach((header, index) => record[header] = values[index] ?? "");
        return record;
    });
}

function normalizeHeader(value) {
    return value.toString().replace(/^\uFEFF/, "").trim().toLowerCase()
        .replace(/[\s_-]+/g, "");
}

function normalizeProduct(row) {
    const id = cleanText(row.id);
    const name = cleanText(row.name);
    if (!name) return null;
    const rawPrice = cleanText(row.price);
    const category = normalizeCategory(cleanText(row.category));
    const outOfStock = detectStock(rawPrice);
    return {
        id, name, category, originalCategory: cleanText(row.category),
        price: outOfStock ? null : parseNumber(rawPrice),
        promoPrice: parseNumber(cleanText(row.promoprice)),
        promoQty: parseInteger(cleanText(row.promoqty)),
        image: cleanText(row.img),
        outOfStock,
        isCombo: category === "combos" || name.includes("+") || COMBO_IDS.has(id)
    };
}

function cleanText(value) {
    return value === undefined || value === null ? "" : value.toString().trim();
}

function parseNumber(value) {
    let clean = cleanText(value).replace(/\s/g, "").replace(/\$/g, "");
    if (clean.includes(",")) clean = clean.replace(/\./g, "").replace(",", ".");
    if (!clean || !/^-?\d+(?:\.\d+)?$/.test(clean)) return null;
    const number = Number(clean);
    return Number.isFinite(number) ? number : null;
}

function parseInteger(value) {
    const number = Number.parseInt(cleanText(value), 10);
    return Number.isFinite(number) && number > 0 ? number : null;
}

function detectStock(value) {
    const normalized = cleanText(value).toLowerCase().normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");
    return ["sinstock","sintock","sinstoc","sintoc"].includes(normalized);
}

// ---------------------------------------------------------------------------
// Stock de los combos: se leen los productos del nombre del combo
// ("Fernet 1L + 2 Coca 2.5L") y, si alguno figura sin stock en la planilla,
// el combo también queda sin stock. Lo que no se reconoce no bloquea.
// ---------------------------------------------------------------------------

const NAME_ALIASES = [
    [/^\s*combos?\s+navidenos?\s+\d+\s+/, ""],
    [/\bpaso de los toros\b/g, "pdlt"],
    [/\bcoca[\s-]*cola\b/g, "coca"],
    [/\bred\s*bull?\b/g, "redbull"],
    [/\bjagg?er(?:meister)?\b/g, "jagermeister"],
    [/\bspite\b/g, "sprite"],
    [/\bsaborizad[oa]s?\b/g, "sab"],
    [/\btonicas\b/g, "tonica"],
    [/\bherederos\b/g, "heredero"],
    [/\bpaq(?:uete)?s?\b/g, "bolsa"],
    [/\bgordons (?=pink|mango)/g, "gordons sab "]
];
const IGNORED_WORDS = new Set([
    "promo", "combo", "bandeja", "pack", "de", "x", "gin", "vodka", "botella"
]);
// Variantes que sólo valen si el combo las nombra.
const EXPLICIT_VARIANTS = ["zero", "retornable"];

function describeProduct(value) {
    let text = normalizeSearch(value).replace(/['’`´]/g, "").replace(/(\d),(\d)/g, "$1.$2");
    NAME_ALIASES.forEach(([pattern, replacement]) => text = text.replace(pattern, replacement));
    let size = null;
    text = text.replace(/(\d+(?:\.\d+)?)\s*(ml|cc|litros?|lts?|l|kg|grs?|g)?\b/g, (_, digits, unit) => {
        const number = Number(digits);
        if (/^(?:kg|g)/.test(unit || "")) size = `${unit === "kg" ? number * 1000 : number}g`;
        // Sin unidad: "2.25" son litros, "750" son ml y "2" es una cantidad.
        else if (unit || number >= 100 || digits.includes("."))
            size = `${number < 10 ? number * 1000 : number}ml`;
        return " ";
    });
    const words = text.split(/[^a-z]+/).filter((word) => word && !IGNORED_WORDS.has(word));
    // "2 pomelo" a secas es la gaseosa, no otra bebida sabor pomelo.
    if (words.length === 1 && words[0] === "pomelo") words.push("pdlt");
    return { words, size };
}

function applyComboStock(products) {
    const singles = products.filter((product) => !product.name.includes("+"))
        .map((product) => ({ product, ...describeProduct(product.name) }));
    products.forEach((product) => {
        product.missing = [];
        if (!product.name.includes("+")) return;
        product.name.split("+").forEach((part) => {
            const wanted = describeProduct(part);
            if (!wanted.words.length) return;
            let matches = singles.filter(({ words, size }) =>
                wanted.words.every((word) => words.includes(word)) &&
                (!wanted.size || !size || wanted.size === size) &&
                EXPLICIT_VARIANTS.every((word) => !words.includes(word) || wanted.words.includes(word))
            );
            const sameSize = matches.filter(({ size }) => size && size === wanted.size);
            if (sameSize.length) matches = sameSize;
            // Si hay varias opciones (ej. dos tónicas), alcanza con que quede una.
            if (matches.length && matches.every((match) => match.product.outOfStock))
                product.missing.push(matches[0].product.name);
        });
        if (product.missing.length) product.outOfStock = true;
    });
    return products;
}

function stockLabel(product) {
    return product.missing && product.missing.length
        ? `Sin stock de ${product.missing.join(" y ")}` : "Sin stock";
}

// Producto actual de la planilla para un ítem del carrito. Compara también el
// nombre porque en la planilla hay ids repetidos.
function findCurrentProduct(item) {
    const sameId = state.products.filter((product) => product.id === item.id);
    return sameId.find((product) => product.name === item.name) ||
        (sameId.length === 1 ? sameId[0] : undefined);
}

function getUnavailableItems() {
    return state.cart.filter((item) => findCurrentProduct(item)?.outOfStock);
}

function blockUnavailableOrder() {
    const unavailable = getUnavailableItems();
    if (!unavailable.length) return false;
    renderCart();
    showToast("Quitá del pedido lo que está sin stock");
    return true;
}

function normalizeCategory(category) {
    const normalized = category.toLowerCase().normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-")
        .replace(/[^a-z0-9-]/g, "");
    if (["combo","combos","promocion","promociones","promociones-navidenas"].includes(normalized))
        return "combos";
    if (normalized === "vino") return "vinos";
    return normalized || "varios";
}

function normalizeSearch(value) {
    return value.toLowerCase().normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
}

function renderCategoryOptions() {
    const categories = [...new Set(state.products.map((product) => product.category))]
        .filter((category) => category !== "combos");
    if (state.products.some((product) => product.isCombo)) categories.unshift("combos");
    categories.sort((a, b) => {
        if (a === "combos") return -1;
        if (b === "combos") return 1;
        return categoryLabel(a).localeCompare(categoryLabel(b), "es");
    });
    elements.categorySelect.innerHTML =
        '<option value="todos">Todas las categorías</option>';
    categories.forEach((category) => {
        const option = document.createElement("option");
        option.value = category;
        option.textContent = categoryLabel(category);
        elements.categorySelect.appendChild(option);
    });
    elements.categorySelect.value = state.category;
}

function categoryLabel(category) {
    const labels = { combos: "Combos", vinos: "Vinos", "sin-alcohol": "Sin alcohol",
        "jugos-energizantes": "Jugos y energizantes" };
    if (labels[category]) return labels[category];
    return category.split("-").map((word) =>
        word.charAt(0).toUpperCase() + word.slice(1)
    ).join(" ");
}

function renderCatalog() {
    let products = [...state.products];
    if (state.category !== "todos") {
        products = products.filter((product) =>
            state.category === "combos" ? product.isCombo : product.category === state.category
        );
    }
    if (state.query) {
        products = products.filter((product) =>
            normalizeSearch(`${product.name} ${product.category} ${product.originalCategory}`)
                .includes(state.query)
        );
    }
    if (state.sort === "stock") products = products.filter((product) => !product.outOfStock);
    if (state.sort === "promos") products = products.filter((product) =>
        Number.isFinite(product.promoPrice) && Number.isFinite(product.promoQty)
    );
    products.sort((a, b) => {
        if (a.outOfStock !== b.outOfStock) return a.outOfStock ? 1 : -1;
        if (state.sort === "menor") return effectivePrice(a) - effectivePrice(b);
        if (state.sort === "mayor") return effectivePrice(b) - effectivePrice(a);
        return a.name.localeCompare(b.name, "es");
    });

    elements.catalogList.innerHTML = "";
    if (!products.length) {
        renderNoResults();
        return;
    }

    if (state.category === "todos" && !state.query) {
        const combos = products.filter((product) => product.isCombo);
        const rest = products.filter((product) => !product.isCombo);
        if (combos.length) renderGroup("Combos", combos);
        if (rest.length) renderGroup("Todas las categorías", rest);
    } else {
        renderGroup("", products);
    }
}

function renderNoResults() {
    const search = elements.searchInput.value.trim();
    const message = search
        ? `No encontramos "${search}".`
        : "No se encontraron productos.";
    const query = encodeURIComponent(`Hola Luto Bebidas, ¿tienen disponible "${search}"?`);
    elements.catalogList.innerHTML =
        `<p class="empty-state">${escapeHTML(message)}<span class="empty-actions">
            <button type="button" id="view-all-button">Ver todo</button>
            <a href="https://wa.me/${WHATSAPP_NUMBER}?text=${query}" target="_blank" rel="noopener noreferrer">Consultar por WhatsApp</a>
        </span></p>`;
    document.getElementById("view-all-button").addEventListener("click", () => {
        elements.searchInput.value = "";
        state.query = "";
        state.category = "todos";
        elements.categorySelect.value = "todos";
        elements.clearSearch.classList.remove("visible");
        renderCatalog();
    });
}

function renderGroup(title, products) {
    const group = document.createElement("div");
    group.className = "category-group";
    if (title) {
        const heading = document.createElement("h2");
        heading.className = "category-title";
        heading.textContent = title;
        group.appendChild(heading);
    }
    const list = document.createElement("div");
    list.className = "catalog-list";
    products.forEach((product) => list.appendChild(createProductRow(product)));
    group.appendChild(list);
    elements.catalogList.appendChild(group);
}

function createProductRow(product) {
    const row = document.createElement("article");
    row.className = `product-row${product.outOfStock ? " out-of-stock" : ""}`;

    const image = document.createElement("img");
    image.className = "product-image";
    image.src = getImagePath(product.image);
    image.alt = product.name;
    image.loading = "lazy";
    image.onerror = () => {
        image.onerror = null;
        image.src = FALLBACK_IMAGE;
    };
    image.addEventListener("click", () => {
        if (image.src.includes(FALLBACK_IMAGE)) return;
        openPhoto(image.src, product.name);
    });

    const info = document.createElement("div");
    info.className = "product-info";
    const name = document.createElement("h3");
    name.className = "product-name";
    name.textContent = product.name;
    const meta = document.createElement("div");
    meta.className = "product-meta";
    meta.innerHTML = `<span>#${escapeHTML(product.id)}</span>`;
    if (product.outOfStock) meta.innerHTML += `<span>${escapeHTML(stockLabel(product))}</span>`;
    else if (Number.isFinite(product.promoPrice) && Number.isFinite(product.promoQty)) {
        meta.innerHTML += `<span class="promo-tag">Promo x${product.promoQty}: ${formatCurrency(product.promoPrice)}</span>`;
    } else meta.innerHTML += `<span>${escapeHTML(categoryLabel(product.category))}</span>`;
    const price = document.createElement("div");
    price.className = "product-price";
    price.textContent = product.outOfStock ? "Sin stock" :
        (Number.isFinite(product.price) ? formatCurrency(product.price) :
            (Number.isFinite(product.promoPrice) ? formatCurrency(product.promoPrice) : "Consultar precio"));
    if (!Number.isFinite(product.price) && Number.isFinite(product.promoPrice)) {
        price.insertAdjacentHTML("beforeend", `<span class="pack-label">Pack x${product.promoQty}</span>`);
    }
    info.append(name, meta, price);

    const current = state.cart.find((item) => item.id === product.id);
    const quantity = current ? current.quantity : 0;
    const controls = document.createElement("div");
    controls.className = "quantity-control";
    const step = product.price === null && Number.isFinite(product.promoQty)
        ? product.promoQty : 1;
    controls.innerHTML =
        `<button type="button" aria-label="Quitar ${escapeHTML(product.name)}">−</button>` +
        `<span class="${quantity ? "active" : ""}">${quantity}</span>` +
        `<button type="button" class="plus" aria-label="Agregar ${escapeHTML(product.name)}" ${product.outOfStock || !canAdd(product) ? "disabled" : ""}>+</button>`;
    const [minus, , plus] = controls.children;
    minus.addEventListener("click", () => changeQuantity(product.id, -step));
    plus.addEventListener("click", () => changeQuantity(product.id, step));

    row.append(image, info, controls);
    return row;
}

function escapeHTML(value) {
    return value.toString().replace(/[&<>"']/g, (char) =>
        ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" }[char])
    );
}

function getImagePath(image) {
    if (!image) return FALLBACK_IMAGE;
    if (/^https?:\/\//i.test(image)) return image;
    return `${IMAGE_FOLDER}${image}`;
}

function effectivePrice(product) {
    return Number.isFinite(product.price) ? product.price :
        (Number.isFinite(product.promoPrice) ? product.promoPrice : Infinity);
}

function canAdd(product) {
    return Number.isFinite(product.price) ||
        (Number.isFinite(product.promoPrice) && Number.isFinite(product.promoQty));
}

function changeQuantity(id, change) {
    const product = state.products.find((item) => item.id === id);
    if (!product || (change > 0 && (product.outOfStock || !canAdd(product)))) return;
    const existing = state.cart.find((item) => item.id === id);
    if (existing) {
        existing.quantity += change;
        if (existing.quantity <= 0) state.cart = state.cart.filter((item) => item.id !== id);
    } else if (change > 0) state.cart.push({ ...product, quantity: change });
    saveCart();
    updateCartUI();
    renderCatalog();
    if (elements.cartModal.classList.contains("open")) renderCart();
    if (change > 0) animateCart();
}

function animateCart() {
    elements.cartButton.classList.remove("bump");
    void elements.cartButton.offsetWidth;
    elements.cartButton.classList.add("bump");
}

function calculateItemTotal(item) {
    if (Number.isFinite(item.promoPrice) && Number.isFinite(item.promoQty) &&
        item.quantity >= item.promoQty) {
        const bundles = Math.floor(item.quantity / item.promoQty);
        const remainder = item.quantity % item.promoQty;
        const regularPrice = Number.isFinite(item.price) ? item.price : 0;
        return bundles * item.promoPrice + remainder * regularPrice;
    }
    return Number.isFinite(item.price) ? item.price * item.quantity : null;
}

function getCartTotal() {
    return state.cart.reduce((total, item) => {
        const value = calculateItemTotal(item);
        return value === null ? total : total + value;
    }, 0);
}

function getCartSavings() {
    return state.cart.reduce((total, item) => {
        if (!Number.isFinite(item.promoPrice) || !Number.isFinite(item.promoQty) ||
            item.quantity < item.promoQty || !Number.isFinite(item.price)) return total;
        const regular = item.price * item.quantity;
        return total + Math.max(0, regular - calculateItemTotal(item));
    }, 0);
}

function updateCartUI() {
    const count = state.cart.reduce((total, item) => total + item.quantity, 0);
    elements.cartCount.textContent = count;
    elements.summaryCount.textContent = `${count} ${count === 1 ? "ítem" : "ítems"}`;
    elements.summaryTotal.textContent = formatCurrency(getCartTotal());
    elements.orderSummary.classList.toggle("visible", count > 0);
    elements.orderSummary.setAttribute("aria-hidden", count ? "false" : "true");
    document.body.classList.toggle("cart-visible", count > 0);
    const blocked = !state.cart.length || getUnavailableItems().length > 0;
    elements.whatsappButton.disabled = blocked;
    elements.copyOrderButton.disabled = blocked;
    renderIceSuggestion();
}

function openCart() {
    renderCart();
    elements.cartModal.classList.add("open");
    elements.cartModal.setAttribute("aria-hidden", "false");
    // Si la página quedó abierta un rato, vuelve a leer el stock.
    if (Date.now() - state.loadedAt > STOCK_REFRESH_MS && !elements.reloadButton.disabled) loadProducts();
}

function closeCart() {
    elements.cartModal.classList.remove("open");
    elements.cartModal.setAttribute("aria-hidden", "true");
}

function renderCart() {
    elements.cartItems.innerHTML = "";
    elements.stockWarning.hidden = !getUnavailableItems().length;
    if (!state.cart.length) {
        elements.cartItems.innerHTML = '<p class="empty-state">Tu carrito está vacío.</p>';
        elements.cartTotal.textContent = formatCurrency(0);
        elements.cartSavings.hidden = true;
        renderIceSuggestion();
        return;
    }
    state.cart.forEach((item) => {
        const row = document.createElement("div");
        row.className = "cart-item";
        const info = document.createElement("div");
        const name = document.createElement("p");
        name.className = "cart-item-name";
        name.textContent = item.name;
        const price = document.createElement("span");
        price.className = "cart-item-price";
        const total = calculateItemTotal(item);
        price.textContent = total === null ? "Consultar precio" : formatCurrency(total);
        info.append(name, price);
        const current = findCurrentProduct(item);
        const unavailable = Boolean(current && current.outOfStock);
        if (unavailable) {
            const notice = document.createElement("span");
            notice.className = "stock-notice";
            notice.textContent = stockLabel(current);
            info.appendChild(notice);
        } else if (Number.isFinite(item.promoPrice) && Number.isFinite(item.promoQty)) {
            const remainder = item.quantity % item.promoQty;
            if (remainder > 0 && item.quantity < item.promoQty) {
                const hint = document.createElement("span");
                hint.className = "promo-hint";
                hint.textContent = `Sumá ${item.promoQty - remainder} más y pagás ${formatCurrency(item.promoPrice)}`;
                info.appendChild(hint);
            } else if (remainder > 0) {
                const hint = document.createElement("span");
                hint.className = "promo-hint";
                hint.textContent = `Sumá ${item.promoQty - remainder} más y pagás ${formatCurrency(item.promoPrice)}`;
                info.appendChild(hint);
            }
        }

        const controls = document.createElement("div");
        controls.className = "quantity-control";
        const step = item.price === null && Number.isFinite(item.promoQty)
            ? item.promoQty : 1;
        controls.innerHTML = '<button type="button">−</button><span></span><button type="button" class="plus">+</button>';
        const [minus, quantity, plus] = controls.children;
        quantity.textContent = item.quantity;
        plus.disabled = unavailable;
        minus.addEventListener("click", () => changeQuantity(item.id, -step));
        plus.addEventListener("click", () => changeQuantity(item.id, step));
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-button";
        remove.textContent = "Eliminar";
        remove.addEventListener("click", () => {
            state.cart = state.cart.filter((product) => product.id !== item.id);
            saveCart(); updateCartUI(); renderCart(); renderCatalog();
        });
        row.append(info, controls, remove);
        elements.cartItems.appendChild(row);
    });
    elements.cartTotal.textContent = formatCurrency(getCartTotal());
    const savings = getCartSavings();
    elements.cartSavings.hidden = savings <= 0;
    elements.cartSavings.textContent = savings > 0 ? `Ahorro total: ${formatCurrency(savings)}` : "";
    renderIceSuggestion();
}

function renderIceSuggestion() {
    const ice = state.products.find((product) => product.id === "1001" && !product.outOfStock);
    const inCart = ice && state.cart.some((item) => item.id === ice.id);
    if (!ice || inCart) {
        elements.iceSuggestion.hidden = true;
        elements.iceSuggestion.innerHTML = "";
        return;
    }
    elements.iceSuggestion.hidden = false;
    elements.iceSuggestion.innerHTML =
        `<span>${escapeHTML(ice.name)} · ${formatCurrency(ice.price ?? ice.promoPrice)}</span>` +
        '<button type="button">+ Sumar</button>';
    elements.iceSuggestion.querySelector("button").addEventListener("click", () =>
        changeQuantity(ice.id, 1)
    );
}

function updateCheckoutFields() {
    const isDelivery = elements.deliverySelect.value === "envio";
    elements.pickupAddress.hidden = isDelivery;
    elements.addressField.hidden = !isDelivery;
    elements.nameField.hidden = !isDelivery;
    elements.phoneField.hidden = !isDelivery;
    elements.cashField.hidden = elements.paymentSelect.value !== "efectivo";
    elements.transferWarning.hidden = elements.paymentSelect.value !== "transferencia";
    saveCheckoutFields();
}

function saveCheckoutFields() {
    try {
        localStorage.setItem(CHECKOUT_STORAGE, JSON.stringify({
            delivery: elements.deliverySelect.value,
            address: elements.addressInput.value,
            name: elements.nameInput.value,
            phone: elements.phoneInput.value,
            payment: elements.paymentSelect.value,
            cash: elements.cashInput.value,
            note: elements.orderNote.value
        }));
    } catch (error) {
        console.warn("No se pudieron guardar los datos:", error);
    }
}

function loadCheckoutFields() {
    try {
        const saved = JSON.parse(localStorage.getItem(CHECKOUT_STORAGE) || "{}");
        if (saved.delivery) elements.deliverySelect.value = saved.delivery;
        if (saved.payment) elements.paymentSelect.value = saved.payment;
        elements.addressInput.value = saved.address || "";
        elements.nameInput.value = saved.name || "";
        elements.phoneInput.value = saved.phone || "";
        elements.cashInput.value = saved.cash || "";
        elements.orderNote.value = saved.note || "";
    } catch (error) {
        console.warn("No se pudieron recuperar los datos:", error);
    }
    updateCheckoutFields();
}

// Deja el número con característica y sin 0, 15 ni 54. Devuelve "" si está incompleto.
function normalizePhone(value) {
    let digits = value.replace(/\D/g, "");
    if (digits.length >= 12) digits = digits.replace(/^549?/, "");
    digits = digits.replace(/^0/, "");
    if (/^15\d{7}$/.test(digits)) digits = digits.slice(2);
    if (digits.length === 7) digits = `342${digits}`;
    if (digits.length === 12) digits = digits.replace(/^(11|\d{3}|\d{4})15/, "$1");
    return /^[1-9]\d{9}$/.test(digits) ? digits : "";
}

function updatePhoneWarning() {
    const valid = Boolean(normalizePhone(elements.phoneInput.value));
    elements.phoneWarning.hidden = valid;
    elements.phoneWarning.textContent = elements.phoneInput.value.trim()
        ? "* Número incompleto. Escribilo con característica, ej. 342 555 0147"
        : "* Obligatorio para los envíos";
    elements.phoneInput.setAttribute("aria-invalid", String(!valid));
    return valid;
}

function updateNameWarning() {
    const valid = /\p{L}.*\p{L}/u.test(elements.nameInput.value);
    elements.nameWarning.hidden = valid;
    elements.nameWarning.textContent = "* Obligatorio para los envíos";
    elements.nameInput.setAttribute("aria-invalid", String(!valid));
    return valid;
}

// En los envíos no se puede mandar el pedido sin un nombre y un teléfono.
function blockMissingContact() {
    if (elements.deliverySelect.value !== "envio") return false;
    const nameOk = updateNameWarning();
    const phoneOk = updatePhoneWarning();
    if (nameOk && phoneOk) return false;
    const missing = nameOk ? "phone" : "name";
    elements[`${missing}Input`].focus();
    elements[`${missing}Field`].scrollIntoView({ block: "center" });
    return true;
}

// El link de seguimiento: Luto Envíos lee el código de esta línea al pegar el mensaje (envios/public/leer.js).
function newTrackingCode() {
    const letters = "abcdefghjkmnpqrstuvwxyz23456789";
    let code = "";
    while (code.length < 12) {
        const value = crypto.getRandomValues(new Uint8Array(1))[0];
        if (value < letters.length * 8) code += letters[value % letters.length];
    }
    return code;
}

function readStored(key, maxAge) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) || "null");
        return saved && Date.now() - saved.time < maxAge ? saved : null;
    } catch (error) {
        return null;
    }
}

function writeStored(key, value) {
    try {
        if (value) localStorage.setItem(key, JSON.stringify(value));
        else localStorage.removeItem(key);
    } catch (error) {
        console.warn("No se pudo guardar:", key, error);
    }
}

function readTracking() {
    return readStored(TRACKING_STORAGE, TRACKING_HOURS * 36e5);
}

// Mientras no se mandó, el mismo pedido conserva su link; si cambió algo, es otro pedido.
function withTracking(message) {
    if (elements.deliverySelect.value !== "envio") return message;
    const draft = readStored(DRAFT_STORAGE, TRACKING_HOURS * 36e5);
    const code = draft && draft.message === message ? draft.code : newTrackingCode();
    writeStored(DRAFT_STORAGE, { code, message, time: Date.now() });
    return `${message}\nSeguimiento: ${TRACKING_URL}${code}`;
}

// El seguimiento se ofrece recién cuando el local cargó el pedido en Luto Envíos.
function updateTrackingLink() {
    const saved = readTracking();
    elements.trackLink.hidden = !(saved && saved.loaded);
    if (saved) elements.trackLink.href = TRACKING_URL + saved.code;
}

async function checkTracking() {
    updateTrackingLink();
    const saved = readTracking();
    if (!saved || saved.loaded || document.hidden) return;
    try {
        const response = await fetch(`${TRACKING_URL}${saved.code}/estado`, { cache: "no-store" });
        const order = response.ok ? await response.json() : null;
        const current = readTracking();
        if (!order || !order.st || order.st === "espera" || !current || current.code !== saved.code) return;
        writeStored(TRACKING_STORAGE, { ...current, loaded: true });
        updateTrackingLink();
    } catch (error) {
        // Sin señal: se vuelve a mirar después.
    }
}

// WhatsApp no avisa si el mensaje se mandó. Se toma por mandado cuando, después de tocar
// "Enviar por WhatsApp", el cliente sale de la página.
function finishPendingOrder() {
    const pending = state.pendingOrder;
    state.pendingOrder = null;
    if (!pending || Date.now() - pending.time > LEAVE_MS) return;
    if (pending.tracking) {
        writeStored(TRACKING_STORAGE, pending.tracking);
        writeStored(DRAFT_STORAGE, null);
    }
    elements.cashInput.value = "";
    elements.orderNote.value = "";
    saveCheckoutFields();
    state.cart = [];
    closeCart();
    refreshCart();
    updateTrackingLink();
}

function refreshCart() {
    saveCart();
    updateCartUI();
    renderCart();
    renderCatalog();
}

// Versión de la página: los archivos que pide index.html, con su "?v=".
function pageVersion(page) {
    return [...page.querySelectorAll('script[src*="?v="], link[href*="?v="]')]
        .map((node) => node.getAttribute("src") || node.getAttribute("href")).join(" ");
}

// Quien dejó la página abierta pasa solo a la versión nueva, sin perder el carrito ni lo que buscaba.
async function checkVersion(justReturned) {
    if (document.hidden) return;
    try {
        const response = await fetch(location.pathname, { cache: "no-store" });
        if (!response.ok) return;
        const version = pageVersion(new DOMParser().parseFromString(await response.text(), "text/html"));
        state.newVersion = version && version !== pageVersion(document) ? version : "";
    } catch (error) {
        return; // Sin señal: se vuelve a mirar después.
    }
    if (state.newVersion) applyNewVersion(justReturned === true);
}

function applyNewVersion(justReturned) {
    const busy = document.querySelector(".modal.open, .photo-modal.open") || state.pendingOrder ||
        document.activeElement.matches("input, select") ||
        (!justReturned && Date.now() - state.lastTouch < IDLE_MS);
    if (busy) return;
    try {
        if (sessionStorage.getItem(VERSION_STORAGE) === state.newVersion) return; // Ya se intentó.
        sessionStorage.setItem(VERSION_STORAGE, state.newVersion);
        sessionStorage.setItem(VIEW_STORAGE, JSON.stringify({
            category: state.category, sort: state.sort,
            search: elements.searchInput.value, scroll: window.scrollY
        }));
    } catch (error) {
        return;
    }
    location.reload();
}

function restoreView() {
    try {
        const view = JSON.parse(sessionStorage.getItem(VIEW_STORAGE) || "null");
        sessionStorage.removeItem(VIEW_STORAGE);
        if (!view) return 0;
        state.category = view.category;
        state.sort = elements.sortSelect.value = view.sort;
        elements.searchInput.value = view.search;
        state.query = normalizeSearch(view.search);
        elements.clearSearch.classList.toggle("visible", view.search.length > 0);
        return view.scroll;
    } catch (error) {
        return 0;
    }
}

function buildOrderMessage() {
    const lines = ["Hola Luto Bebidas, quiero hacer este pedido:"];
    const consult = [];
    state.cart.forEach((item) => {
        const total = calculateItemTotal(item);
        const promo = Number.isFinite(item.promoPrice) && item.quantity >= item.promoQty
            ? " (promo aplicada)" : "";
        if (total === null) consult.push(`- ${item.name} x${item.quantity}: Consultar precio`);
        else lines.push(`- ${item.name} x${item.quantity}: ${formatCurrency(total)}${promo}`);
    });
    const savings = getCartSavings();
    if (savings > 0) lines.push(`Ahorro total: ${formatCurrency(savings)}`);
    if (consult.length) lines.push("Consultar precio:", ...consult);
    lines.push(`Total estimado: ${formatCurrency(getCartTotal())}`);
    lines.push(`Entrega: ${elements.deliverySelect.value === "envio" ? "Envío a domicilio" : "Retiro en local"}`);
    if (elements.deliverySelect.value === "envio") {
        lines.push(`Dirección: ${elements.addressInput.value.trim() || "A completar"}`);
        // Luto Envíos lee el nombre y el teléfono de estas líneas (envios/public/leer.js).
        lines.push(`Nombre: ${elements.nameInput.value.trim()}`);
        lines.push(`Teléfono: ${normalizePhone(elements.phoneInput.value)}`);
    } else lines.push("Dirección de retiro: José María Gutiérrez 1248, Santa Fe Capital");
    lines.push(`Medio de pago: ${elements.paymentSelect.value === "efectivo" ? "Efectivo" : "Transferencia"}`);
    if (elements.paymentSelect.value === "efectivo" && elements.cashInput.value.trim()) {
        lines.push(`Vuelto / abonás con: ${elements.cashInput.value.trim()}`);
    }
    if (elements.orderNote.value.trim()) lines.push(`Aclaraciones: ${elements.orderNote.value.trim()}`);
    return lines.join("\n");
}

function sendWhatsAppOrder() {
    if (!state.cart.length || blockUnavailableOrder() || blockMissingContact()) return;
    saveCheckoutFields();
    const message = withTracking(buildOrderMessage());
    state.pendingOrder = {
        time: Date.now(),
        tracking: elements.deliverySelect.value === "envio"
            ? readStored(DRAFT_STORAGE, TRACKING_HOURS * 36e5) : null
    };
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`, "_blank", "noopener");
}

async function copyOrder() {
    if (!state.cart.length || blockUnavailableOrder() || blockMissingContact()) return;
    try {
        await navigator.clipboard.writeText(withTracking(buildOrderMessage()));
        showToast("Pedido copiado");
    } catch (error) {
        showToast("No se pudo copiar el pedido");
    }
}

function clearCartWithConfirmation() {
    if (elements.clearCartButton.dataset.confirm !== "true") {
        elements.clearCartButton.dataset.confirm = "true";
        elements.clearCartButton.textContent = "Tocá otra vez para vaciar";
        elements.clearCartButton.classList.add("confirming");
        window.setTimeout(() => {
            elements.clearCartButton.dataset.confirm = "false";
            elements.clearCartButton.textContent = "Vaciar carrito";
            elements.clearCartButton.classList.remove("confirming");
        }, 2500);
        return;
    }
    state.cart = [];
    refreshCart();
    elements.clearCartButton.dataset.confirm = "false";
    elements.clearCartButton.textContent = "Vaciar carrito";
    elements.clearCartButton.classList.remove("confirming");
}

function openPhoto(src, name) {
    elements.photoLarge.src = src;
    elements.photoLarge.alt = name;
    elements.photoTitle.textContent = name;
    elements.photoModal.classList.add("open");
    elements.photoModal.setAttribute("aria-hidden", "false");
}

function closePhoto() {
    elements.photoModal.classList.remove("open");
    elements.photoModal.setAttribute("aria-hidden", "true");
}

function saveCart() {
    state.pendingOrder = null;
    try { localStorage.setItem(CART_STORAGE, JSON.stringify(state.cart)); }
    catch (error) { console.warn("No se pudo guardar el carrito:", error); }
}

function loadCart() {
    try {
        const saved = JSON.parse(localStorage.getItem(CART_STORAGE) || "[]");
        if (Array.isArray(saved)) state.cart = saved.filter((item) =>
            item && typeof item.id === "string" &&
            Number.isFinite(item.quantity) && item.quantity > 0
        );
    } catch (error) {
        console.warn("No se pudo recuperar el carrito:", error);
        state.cart = [];
    }
    updateCartUI();
}

function formatCurrency(value) {
    return new Intl.NumberFormat("es-AR", {
        style: "currency", currency: "ARS", maximumFractionDigits: 0
    }).format(Number.isFinite(value) ? value : 0);
}

function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("visible");
    window.clearTimeout(showToast.timeout);
    showToast.timeout = window.setTimeout(() =>
        elements.toast.classList.remove("visible"), 1800
    );
}
