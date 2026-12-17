"use strict";

// Configuración conservada.
const SHEET_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTN74fW388f062boSGyc5Ivglg7ydSR3QQlQUxSBYYKCjDiU9-bS_uq4lcUR15T1HcOpoENiltIhPjg/pub?gid=0&single=true&output=csv";
const WHATSAPP_NUMBER = "5493424368831";
const IMAGE_FOLDER = "img/";
const FALLBACK_IMAGE = "img/placeholder-bebida.svg";

const COMBO_IDS = new Set([
    "910","912","913","914","915","916","917","920","921",
    "930","931","932","933","934","1008","1009","1010","1011",
    "1012","1013","1014","1015","1016","1017","1018","1019",
    "1020","1021","1022","1023","1024","1025","1026"
]);

const state = { products: [], cart: [], category: "todos", sort: "todos", query: "" };
const elements = {};

document.addEventListener("DOMContentLoaded", () => {
    cacheElements();
    bindEvents();
    loadCart();
    loadProducts();
});

function cacheElements() {
    [
        "search-input","clear-search","category-select","sort-select","reload-button",
        "catalog-list","cart-button","cart-count","order-summary","summary-count",
        "summary-total","view-order","cart-modal","cart-items","cart-total",
        "whatsapp-button","toast","order-note"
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
    elements.cartButton.addEventListener("click", openCart);
    elements.viewOrder.addEventListener("click", openCart);
    elements.whatsappButton.addEventListener("click", sendWhatsAppOrder);
    document.querySelectorAll("[data-close-modal]").forEach((element) =>
        element.addEventListener("click", closeCart)
    );
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeCart();
    });
}

async function loadProducts() {
    elements.reloadButton.disabled = true;
    elements.reloadButton.textContent = "Actualizando...";
    elements.catalogList.innerHTML = '<p class="loading">Cargando productos...</p>';
    try {
        const response = await fetch(SHEET_URL, { cache: "no-store" });
        if (!response.ok) throw new Error(`Respuesta ${response.status}`);
        const rows = parseCSV(await response.text());
        state.products = rows.map(normalizeProduct).filter((product) => product && product.name);
        if (!state.products.length) throw new Error("Hoja vacía");
        renderCategoryOptions();
        renderCatalog();
    } catch (error) {
        console.error("No se pudieron cargar los productos:", error);
        elements.catalogList.innerHTML =
            '<p class="error-state">No se pudo cargar el catálogo. Revisá la conexión y actualizá.</p>';
    } finally {
        elements.reloadButton.disabled = false;
        elements.reloadButton.textContent = "Actualizar";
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
    return value.toString().replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[\s_-]+/g, "");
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
        product.promoPrice !== null && product.promoQty !== null
    );
    if (state.sort === "menor" || state.sort === "mayor") {
        products.sort((a, b) => {
            const priceA = effectivePrice(a), priceB = effectivePrice(b);
            return state.sort === "menor" ? priceA - priceB : priceB - priceA;
        });
    } else {
        products.sort((a, b) => a.name.localeCompare(b.name, "es"));
    }

    elements.catalogList.innerHTML = "";
    if (!products.length) {
        elements.catalogList.innerHTML = '<p class="empty-state">No se encontraron productos.</p>';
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

    const info = document.createElement("div");
    info.className = "product-info";
    const name = document.createElement("h3");
    name.className = "product-name";
    name.textContent = product.name;
    const meta = document.createElement("div");
    meta.className = "product-meta";
    meta.innerHTML = `<span>#${escapeHTML(product.id)}</span>`;
    if (product.outOfStock) meta.innerHTML += '<span>Sin stock</span>';
    else if (product.promoPrice !== null && product.promoQty) {
        meta.innerHTML += `<span class="promo-tag">Promo x${product.promoQty}: ${formatCurrency(product.promoPrice)}</span>`;
    } else meta.innerHTML += `<span>${escapeHTML(categoryLabel(product.category))}</span>`;
    const price = document.createElement("div");
    price.className = "product-price";
    price.textContent = product.outOfStock ? "Sin stock" :
        (product.price !== null ? formatCurrency(product.price) :
            (product.promoPrice !== null && product.promoQty ? formatCurrency(product.promoPrice) : "Consultar precio"));
    info.append(name, meta, price);

    const current = state.cart.find((item) => item.id === product.id);
    const quantity = current ? current.quantity : 0;
    const controls = document.createElement("div");
    controls.className = "quantity-control";
    controls.innerHTML =
        `<button type="button" aria-label="Quitar ${escapeHTML(product.name)}">−</button>` +
        `<span class="${quantity ? "active" : ""}">${quantity}</span>` +
        `<button type="button" class="plus" aria-label="Agregar ${escapeHTML(product.name)}" ${product.outOfStock || !canAdd(product) ? "disabled" : ""}>+</button>`;
    const [minus, , plus] = controls.children;
    minus.addEventListener("click", () => changeQuantity(product.id, -1));
    plus.addEventListener("click", () => changeQuantity(product.id, 1));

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
    return product.price ?? product.promoPrice ?? Infinity;
}

function canAdd(product) {
    return Number.isFinite(product.price) ||
        (Number.isFinite(product.promoPrice) && Number.isFinite(product.promoQty));
}

function changeQuantity(id, change) {
    const product = state.products.find((item) => item.id === id);
    if (!product || product.outOfStock || !canAdd(product)) return;
    const existing = state.cart.find((item) => item.id === id);
    if (existing) {
        existing.quantity += change;
        if (existing.quantity <= 0) state.cart = state.cart.filter((item) => item.id !== id);
    } else if (change > 0) state.cart.push({ ...product, quantity: 1 });
    saveCart();
    updateCartUI();
    renderCatalog();
    if (elements.cartModal.classList.contains("open")) renderCart();
}

function calculateItemTotal(item) {
    if (Number.isFinite(item.promoPrice) && item.promoQty &&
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

function updateCartUI() {
    const count = state.cart.reduce((total, item) => total + item.quantity, 0);
    elements.cartCount.textContent = count;
    elements.summaryCount.textContent = `${count} ${count === 1 ? "ítem" : "ítems"}`;
    elements.summaryTotal.textContent = formatCurrency(getCartTotal());
    elements.orderSummary.classList.toggle("visible", count > 0);
    elements.orderSummary.setAttribute("aria-hidden", count ? "false" : "true");
    document.body.classList.toggle("cart-visible", count > 0);
    elements.whatsappButton.disabled = !state.cart.length;
}

function openCart() {
    renderCart();
    elements.cartModal.classList.add("open");
    elements.cartModal.setAttribute("aria-hidden", "false");
}

function closeCart() {
    elements.cartModal.classList.remove("open");
    elements.cartModal.setAttribute("aria-hidden", "true");
}

function renderCart() {
    elements.cartItems.innerHTML = "";
    if (!state.cart.length) {
        elements.cartItems.innerHTML = '<p class="empty-state">Tu carrito está vacío.</p>';
        elements.cartTotal.textContent = formatCurrency(0);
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
        const controls = document.createElement("div");
        controls.className = "quantity-control";
        controls.innerHTML = '<button type="button">−</button><span></span><button type="button" class="plus">+</button>';
        const [minus, quantity, plus] = controls.children;
        quantity.textContent = item.quantity;
        minus.addEventListener("click", () => changeQuantity(item.id, -1));
        plus.addEventListener("click", () => changeQuantity(item.id, 1));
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
}

function sendWhatsAppOrder() {
    if (!state.cart.length) return;
    const delivery = document.querySelector('input[name="delivery"]:checked').value;
    const note = elements.orderNote.value.trim();
    const lines = ["Hola Luto Bebidas, quiero hacer este pedido:"];
    state.cart.forEach((item) => {
        const total = calculateItemTotal(item);
        lines.push(`- ${item.name} x${item.quantity}: ${total === null ? "Consultar precio" : formatCurrency(total)}`);
    });
    lines.push(`Total: ${formatCurrency(getCartTotal())}`);
    lines.push(`Entrega: ${delivery === "envio" ? "Envío" : "Retiro"}`);
    if (note) lines.push(`Nota: ${note}`);
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join("\n"))}`,
        "_blank", "noopener");
}

function saveCart() {
    try { localStorage.setItem("luto-cart", JSON.stringify(state.cart)); }
    catch (error) { console.warn("No se pudo guardar el carrito:", error); }
}

function loadCart() {
    try {
        const saved = JSON.parse(localStorage.getItem("luto-cart") || "[]");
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
