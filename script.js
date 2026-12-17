"use strict";

// Configuración que debe conservarse igual.
const SHEET_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTN74fW388f062boSGyc5Ivglg7ydSR3QQlQUxSBYYKCjDiU9-bS_uq4lcUR15T1HcOpoENiltIhPjg/pub?gid=0&single=true&output=csv";
const WHATSAPP_NUMBER = "5493424368831";
const IMAGE_FOLDER = "img/";
const FALLBACK_IMAGE = "img/logo-luto.png";

// IDs reales que forman la sección de Combos.
const COMBO_IDS = new Set([
    "910",
    "912", "913", "914", "915", "916", "917",
    "920", "921",
    "930", "931", "932", "933", "934",
    "1008", "1009", "1010", "1011", "1012", "1013", "1014",
    "1015", "1016", "1017", "1018", "1019", "1020",
    "1021", "1022", "1023", "1024", "1025", "1026"
]);

const state = {
    products: [],
    cart: [],
    activeFilter: "todos",
    searchQuery: ""
};

const elements = {};

document.addEventListener("DOMContentLoaded", () => {
    cacheElements();
    bindEvents();
    loadCart();
    loadProducts();
});

function cacheElements() {
    elements.searchInput = document.getElementById("search-input");
    elements.reloadButton = document.getElementById("reload-button");
    elements.categoryFilters = document.getElementById("category-filters");
    elements.catalogGrid = document.getElementById("catalog-grid");
    elements.combosGrid = document.getElementById("combos-grid");
    elements.cartButton = document.getElementById("cart-button");
    elements.cartCount = document.getElementById("cart-count");
    elements.cartModal = document.getElementById("cart-modal");
    elements.cartItems = document.getElementById("cart-items");
    elements.cartTotal = document.getElementById("cart-total");
    elements.whatsappButton = document.getElementById("whatsapp-button");
    elements.toast = document.getElementById("toast");
}

function bindEvents() {
    elements.searchInput.addEventListener("input", () => {
        state.searchQuery = elements.searchInput.value.trim().toLowerCase();
        renderCatalog();
    });

    elements.reloadButton.addEventListener("click", loadProducts);
    elements.cartButton.addEventListener("click", openCart);
    elements.whatsappButton.addEventListener("click", sendWhatsAppOrder);

    document.querySelectorAll("[data-close-modal]").forEach((element) => {
        element.addEventListener("click", closeCart);
    });

    document.querySelectorAll("[data-filter]").forEach((button) => {
        button.addEventListener("click", () => {
            setActiveFilter(button.dataset.filter);
            document.getElementById("catalogo").scrollIntoView({ behavior: "smooth" });
        });
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeCart();
    });
}

async function loadProducts() {
    elements.reloadButton.disabled = true;
    elements.reloadButton.textContent = "Actualizando...";
    elements.catalogGrid.innerHTML = '<p class="loading">Cargando productos...</p>';

    try {
        const response = await fetch(SHEET_URL, { cache: "no-store" });
        if (!response.ok) throw new Error(`Respuesta ${response.status} al cargar el Sheet`);

        const csv = await response.text();
        const rows = parseCSV(csv);
        state.products = rows
            .map(normalizeProduct)
            .filter((product) => product && product.name);

        if (state.products.length === 0) {
            throw new Error("La Hoja 1 no devolvió productos válidos");
        }

        renderCategoryFilters();
        renderCombos();
        renderCatalog();
    } catch (error) {
        console.error("No se pudieron cargar los productos:", error);
        elements.catalogGrid.innerHTML =
            '<p class="error-state">No se pudo cargar el catálogo. Revisá tu conexión y actualizá nuevamente.</p>';
        elements.combosGrid.innerHTML =
            '<p class="error-state">No se pudieron cargar los combos.</p>';
    } finally {
        elements.reloadButton.disabled = false;
        elements.reloadButton.textContent = "Actualizar";
    }
}

// Parser CSV propio: admite comillas, comas dentro de campos y filas nuevas.
function parseCSV(csv) {
    const rows = [];
    let row = [];
    let field = "";
    let insideQuotes = false;

    for (let index = 0; index < csv.length; index += 1) {
        const character = csv[index];
        const nextCharacter = csv[index + 1];

        if (character === '"') {
            if (insideQuotes && nextCharacter === '"') {
                field += '"';
                index += 1;
            } else {
                insideQuotes = !insideQuotes;
            }
        } else if (character === "," && !insideQuotes) {
            row.push(field.trim());
            field = "";
        } else if ((character === "\n" || character === "\r") && !insideQuotes) {
            if (character === "\r" && nextCharacter === "\n") index += 1;
            row.push(field.trim());
            rows.push(row);
            row = [];
            field = "";
        } else {
            field += character;
        }
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field.trim());
        rows.push(row);
    }

    const populatedRows = rows.filter((values) =>
        values.some((value) => value.toString().trim().length > 0)
    );

    if (populatedRows.length < 2) return [];

    const headers = populatedRows[0].map(normalizeHeader);
    return populatedRows.slice(1).map((values) => {
        const record = {};
        headers.forEach((header, index) => {
            record[header] = values[index] ?? "";
        });
        return record;
    });
}

function normalizeHeader(header) {
    return header
        .toString()
        .replace(/^\uFEFF/, "")
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, "");
}

function normalizeProduct(row) {
    const id = cleanText(row.id);
    const name = cleanText(row.name);
    if (!name) return null;

    const rawPrice = cleanText(row.price);
    const rawPromoPrice = cleanText(row.promoprice);
    const rawPromoQty = cleanText(row.promoqty);
    const stockStatus = detectStock(rawPrice);

    return {
        id,
        name,
        category: normalizeCategory(cleanText(row.category), id),
        originalCategory: cleanText(row.category),
        price: stockStatus ? null : parseNumber(rawPrice),
        promoPrice: parseNumber(rawPromoPrice),
        promoQty: parseInteger(rawPromoQty),
        image: cleanText(row.img),
        outOfStock: stockStatus
    };
}

function cleanText(value) {
    return value === undefined || value === null ? "" : value.toString().trim();
}

function parseNumber(value) {
    let cleanValue = cleanText(value)
        .replace(/\s/g, "")
        .replace(/\$/g, "");

    if (cleanValue.includes(",")) {
        cleanValue = cleanValue.replace(/\./g, "").replace(",", ".");
    }

    if (!cleanValue || !/^-?\d+(?:\.\d+)?$/.test(cleanValue)) return null;
    const number = Number(cleanValue);
    return Number.isFinite(number) ? number : null;
}

function parseInteger(value) {
    const number = Number.parseInt(cleanText(value), 10);
    return Number.isFinite(number) && number > 0 ? number : null;
}

function detectStock(value) {
    const normalized = cleanText(value)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z]/g, "");

    return normalized === "sinstock" ||
        normalized === "sintock" ||
        normalized === "sinstoc" ||
        normalized === "sintoc";
}

function normalizeCategory(category, id) {
    const normalized = category
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, "-")
        .replace(/[^a-z0-9-]/g, "");

    if (COMBO_IDS.has(id)) return "combos";
    if (normalized === "promociones-navidenas" || normalized === "promociones-navideñas") {
        return "combos";
    }
    if (normalized === "vino") return "vinos";
    return normalized || "varios";
}

function renderCategoryFilters() {
    const categories = [...new Set(state.products.map((product) => product.category))]
        .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b), "es"));

    elements.categoryFilters.innerHTML = "";
    ["todos", ...categories].forEach((category) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `filter-button${state.activeFilter === category ? " active" : ""}`;
        button.dataset.filter = category;
        button.textContent = category === "todos" ? "Todos" : categoryLabel(category);
        button.addEventListener("click", () => setActiveFilter(category));
        elements.categoryFilters.appendChild(button);
    });
}

function categoryLabel(category) {
    const labels = {
        combos: "Combos",
        vinos: "Vinos",
        "sin-alcohol": "Sin alcohol",
        "jugos-energizantes": "Jugos y energizantes"
    };
    if (labels[category]) return labels[category];
    return category
        .split("-")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ");
}

function setActiveFilter(filter) {
    state.activeFilter = filter;
    elements.searchInput.value = "";
    state.searchQuery = "";
    document.querySelectorAll(".filter-button").forEach((button) => {
        button.classList.toggle("active", button.dataset.filter === filter);
    });
    renderCatalog();
}

function renderCombos() {
    const combos = state.products.filter((product) => product.category === "combos");
    elements.combosGrid.innerHTML = "";

    if (combos.length === 0) {
        elements.combosGrid.innerHTML =
            '<p class="empty-state">No hay combos disponibles en este momento.</p>';
        return;
    }

    combos.forEach((product) => elements.combosGrid.appendChild(createProductCard(product)));
}

function renderCatalog() {
    let products = [...state.products];

    if (state.activeFilter !== "todos") {
        products = products.filter((product) => product.category === state.activeFilter);
    }

    if (state.searchQuery) {
        products = products.filter((product) =>
            product.name.toLowerCase().includes(state.searchQuery)
        );
    }

    elements.catalogGrid.innerHTML = "";
    if (products.length === 0) {
        elements.catalogGrid.innerHTML =
            '<p class="empty-state">No se encontraron productos.</p>';
        return;
    }

    products
        .sort((a, b) => a.name.localeCompare(b.name, "es"))
        .forEach((product) => elements.catalogGrid.appendChild(createProductCard(product)));
}

function createProductCard(product) {
    const card = document.createElement("article");
    card.className = "product-card";

    const image = document.createElement("img");
    image.className = "product-image";
    image.src = getImagePath(product.image);
    image.alt = product.name;
    image.loading = "lazy";
    image.addEventListener("error", () => {
        image.onerror = null;
        image.src = FALLBACK_IMAGE;
    });

    const body = document.createElement("div");
    body.className = "product-body";

    const name = document.createElement("h3");
    name.className = "product-name";
    name.textContent = product.name;

    const price = document.createElement("p");
    price.className = "product-price";
    price.appendChild(createPriceContent(product));

    const button = document.createElement("button");
    button.type = "button";
    button.className = "add-button";
    button.textContent = product.outOfStock ? "Agotado" : "Agregar";
    button.disabled = product.outOfStock || !canAddProduct(product);
    button.addEventListener("click", () => addToCart(product.id));

    body.append(name, price, button);
    card.append(image, body);
    return card;
}

function createPriceContent(product) {
    const fragment = document.createDocumentFragment();

    if (product.outOfStock) {
        fragment.append("Sin stock");
        return fragment;
    }

    if (product.promoPrice !== null && product.promoQty) {
        fragment.append(`${product.promoQty} x ${formatCurrency(product.promoPrice)}`);
        if (product.price !== null) {
            const regular = document.createElement("small");
            regular.className = "promo-note";
            regular.textContent = `Precio unitario ${formatCurrency(product.price)}`;
            fragment.append(regular);
        }
        return fragment;
    }

    if (product.price !== null) {
        fragment.append(formatCurrency(product.price));
    } else {
        fragment.append("Consultar precio");
    }

    return fragment;
}

function getImagePath(image) {
    if (!image) return FALLBACK_IMAGE;
    if (/^https?:\/\//i.test(image)) return image;
    return `${IMAGE_FOLDER}${image}`;
}

function canAddProduct(product) {
    return product.price !== null ||
        (product.promoPrice !== null && product.promoQty !== null);
}

function addToCart(id) {
    const product = state.products.find((item) => item.id === id);
    if (!product || product.outOfStock || !canAddProduct(product)) return;

    const existing = state.cart.find((item) => item.id === id);
    if (existing) {
        existing.quantity += 1;
    } else {
        state.cart.push({ ...product, quantity: 1 });
    }

    saveCart();
    updateCartUI();
    showToast(`${product.name} agregado`);
}

function changeQuantity(id, change) {
    const item = state.cart.find((product) => product.id === id);
    if (!item) return;

    item.quantity += change;
    if (item.quantity <= 0) {
        state.cart = state.cart.filter((product) => product.id !== id);
    }

    saveCart();
    updateCartUI();
    renderCart();
}

function removeFromCart(id) {
    state.cart = state.cart.filter((product) => product.id !== id);
    saveCart();
    updateCartUI();
    renderCart();
}

function calculateItemTotal(item) {
    if (item.promoPrice !== null && item.promoQty && item.quantity >= item.promoQty) {
        const bundles = Math.floor(item.quantity / item.promoQty);
        const remainder = item.quantity % item.promoQty;
        const remainderTotal = item.price !== null ? remainder * item.price : 0;
        return bundles * item.promoPrice + remainderTotal;
    }

    if (item.price !== null) return item.price * item.quantity;
    return null;
}

function getCartTotal() {
    return state.cart.reduce((total, item) => {
        const itemTotal = calculateItemTotal(item);
        return itemTotal === null ? total : total + itemTotal;
    }, 0);
}

function updateCartUI() {
    const quantity = state.cart.reduce((total, item) => total + item.quantity, 0);
    elements.cartCount.textContent = quantity.toString();
    elements.whatsappButton.disabled = state.cart.length === 0;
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

    if (state.cart.length === 0) {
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
        const itemTotal = calculateItemTotal(item);
        price.textContent = itemTotal === null
            ? "Consultar precio"
            : `${formatCurrency(itemTotal)}${hasPromo(item) ? " · Promo aplicada" : ""}`;

        info.append(name, price);

        const controls = document.createElement("div");
        controls.className = "quantity-control";
        controls.append(
            createQuantityButton("-", () => changeQuantity(item.id, -1)),
            createQuantityValue(item.quantity),
            createQuantityButton("+", () => changeQuantity(item.id, 1))
        );

        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-button";
        remove.textContent = "Eliminar";
        remove.addEventListener("click", () => removeFromCart(item.id));

        row.append(info, controls, remove);
        elements.cartItems.appendChild(row);
    });

    elements.cartTotal.textContent = formatCurrency(getCartTotal());
}

function createQuantityButton(text, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", handler);
    return button;
}

function createQuantityValue(quantity) {
    const value = document.createElement("span");
    value.textContent = quantity.toString();
    return value;
}

function hasPromo(item) {
    return item.promoPrice !== null &&
        item.promoQty !== null &&
        item.quantity >= item.promoQty;
}

function sendWhatsAppOrder() {
    if (state.cart.length === 0) return;

    const lines = ["Hola Luto Bebidas, quiero hacer este pedido:"];
    state.cart.forEach((item) => {
        const itemTotal = calculateItemTotal(item);
        const value = itemTotal === null ? "Consultar precio" : formatCurrency(itemTotal);
        lines.push(`- ${item.name} x${item.quantity}: ${value}`);
    });
    lines.push(`Total: ${formatCurrency(getCartTotal())}`);

    const message = encodeURIComponent(lines.join("\n"));
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${message}`, "_blank", "noopener");
}

function saveCart() {
    try {
        localStorage.setItem("luto-cart", JSON.stringify(state.cart));
    } catch (error) {
        console.warn("No se pudo guardar el carrito:", error);
    }
}

function loadCart() {
    try {
        const savedCart = JSON.parse(localStorage.getItem("luto-cart") || "[]");
        if (Array.isArray(savedCart)) {
            state.cart = savedCart.filter((item) =>
                item &&
                typeof item.id === "string" &&
                Number.isFinite(item.quantity) &&
                item.quantity > 0
            );
        }
    } catch (error) {
        console.warn("No se pudo recuperar el carrito:", error);
        state.cart = [];
    }
    updateCartUI();
}

function formatCurrency(value) {
    const safeValue = Number.isFinite(value) ? value : 0;
    return new Intl.NumberFormat("es-AR", {
        style: "currency",
        currency: "ARS",
        maximumFractionDigits: 0
    }).format(safeValue);
}

function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("visible");
    window.clearTimeout(showToast.timeout);
    showToast.timeout = window.setTimeout(() => {
        elements.toast.classList.remove("visible");
    }, 1800);
}
