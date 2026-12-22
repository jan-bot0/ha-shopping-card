/**
 * Shopping List Card
 * An editable Lovelace card for a Home Assistant `todo` shopping list entity,
 * with categories, prices, sorting, grouping and quick add/edit.
 *
 * https://github.com/jan-tdy/ha-shopping-card
 */

const CARD_VERSION = "0.5.0";
const CARD_TAG = "shopping-card";
const EDITOR_TAG = "shopping-card-editor";

// Bit flags from Home Assistant's TodoListEntityFeature enum, used to only
// show/allow actions the specific todo entity actually supports.
const TODO_FEATURES = {
  MOVE: 8,
  SET_DESCRIPTION: 64,
};

// eslint-disable-next-line no-console
console.info(
  `%c SHOPPING-CARD %c v${CARD_VERSION} `,
  "color: white; background: #03a9f4; font-weight: 700; border-radius: 3px 0 0 3px;",
  "color: #03a9f4; background: white; font-weight: 700; border-radius: 0 3px 3px 0;"
);

const SORT_OPTIONS = [
  { value: "manual", label: "Manual" },
  { value: "alpha", label: "Alphabetical" },
  { value: "price", label: "Price" },
];

const CURRENCY_TOKEN = "[â‚¬$Â£Â¥]|KÄ |CZK|EUR|USD";

function readStorageMap(storageKey) {
  const values = Object.create(null);
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return values;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return values;
    for (const [key, value] of Object.entries(parsed)) values[key] = value;
  } catch (e) {
    // ignore malformed/unavailable storage
  }
  return values;
}


// Small starter dictionary mapping common grocery item names to a category,
// used as a fallback suggestion before anything has been learned yet.
// Keys are lowercased; English and Slovak names are both included.
const CATEGORY_DICTIONARY = {
  milk: "Dairy", mlieko: "Dairy",
  cheese: "Dairy", syr: "Dairy",
  yogurt: "Dairy", jogurt: "Dairy",
  butter: "Dairy", maslo: "Dairy",
  cream: "Dairy", smotana: "Dairy",
  eggs: "Dairy", vajcia: "Dairy",
  apple: "Produce", apples: "Produce", jablko: "Produce", jablka: "Produce",
  banana: "Produce", bananas: "Produce", banan: "Produce", banÃ¡ny: "Produce",
  tomato: "Produce", tomatoes: "Produce", paradajka: "Produce", paradajky: "Produce",
  potato: "Produce", potatoes: "Produce", zemiak: "Produce", zemiaky: "Produce",
  onion: "Produce", onions: "Produce", cibula: "Produce",
  carrot: "Produce", carrots: "Produce", mrkva: "Produce",
  lettuce: "Produce", Å¡alÃ¡t: "Produce",
  cucumber: "Produce", uhorka: "Produce",
  bread: "Bakery", chlieb: "Bakery",
  baguette: "Bakery", bageta: "Bakery",
  croissant: "Bakery", rolls: "Bakery", roÅ¾ky: "Bakery",
  chicken: "Meat", kurÄ a: "Meat", kuracie: "Meat",
  beef: "Meat", hovÃ¤dzie: "Meat",
  pork: "Meat", bravÄ ovÃ©: "Meat",
  sausage: "Meat", klobÃ¡sa: "Meat",
  bacon: "Meat", slanina: "Meat",
  ham: "Meat", Å¡unka: "Meat",
  fish: "Seafood", ryba: "Seafood",
  salmon: "Seafood", losos: "Seafood",
  shrimp: "Seafood",
  tuna: "Seafood", tuniak: "Seafood",
  rice: "Pantry", ryÅ¾a: "Pantry",
  pasta: "Pantry", cestoviny: "Pantry",
  flour: "Pantry", mÃºka: "Pantry",
  sugar: "Pantry", cukor: "Pantry",
  salt: "Pantry", soÄ¾: "Pantry",
  oil: "Pantry", olej: "Pantry",
  coffee: "Beverages", kÃ¡va: "Beverages",
  tea: "Beverages", Ä aj: "Beverages",
  juice: "Beverages", dÅ¾Ãºs: "Beverages",
  water: "Beverages", voda: "Beverages",
  wine: "Beverages", vÃ­no: "Beverages",
  beer: "Beverages", pivo: "Beverages",
  soap: "Household", mydlo: "Household",
  detergent: "Household",
  "toilet paper": "Household", "toaletnÃ½ papier": "Household",
  "paper towels": "Household",
  shampoo: "Personal Care", Å¡ampÃ³n: "Personal Care",
  toothpaste: "Personal Care", "zubnÃ¡ pasta": "Personal Care",
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function categoryColor(name) {
  if (!name) return { bg: "hsl(0, 0%, 88%)", fg: "hsl(0, 0%, 35%)" };
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return { bg: `hsl(${hue}, 65%, 90%)`, fg: `hsl(${hue}, 65%, 28%)` };
}

/**
 * Category, price and quantity are not native `todo` item fields, so they
 * are encoded inline in the item's summary text using simple tags:
 *   "Milk x2 #Dairy 1.50â‚¬"
 * This keeps items fully readable/editable from any other todo UI too.
 */
function parseItemText(rawSummary) {
  let name = rawSummary || "";
  let category = null;
  let price = null;
  let currency = null;
  let qty = 1;

  // Require at least one non-digit character, so a part/model/room number like
  // "#205" or "#220" isn't mistaken for a "#Dairy"-style category tag (categories
  // are always words, see CATEGORY_DICTIONARY).
  const catMatch = name.match(/#([^\s#]*[^\s#0-9][^\s#]*)/);
  if (catMatch) {
    category = catMatch[1].replace(/_/g, " ");
    name = name.slice(0, catMatch.index) + name.slice(catMatch.index + catMatch[0].length);
  }

  // Quantity: "2x Milk" or "Milk x2" (word-bounded, so "2x2 tile" is left alone).
  // The digit can't be directly preceded by "#" either, so a part/model number
  // left untouched above (e.g. "#8" in "Wood screws #8 x 1in") isn't then misread
  // as a quantity by the "digit x" side of this pattern.
  // Real quantity shorthand only ever has a digit on ONE side of the "x"; an
  // "A x B" dimension (bolt/lumber sizes like "M8 x30" or "2 x 6") has a digit
  // on BOTH sides, so each side is rejected when a digit (ignoring whitespace)
  // also sits on the other side of the "x".
  const qtyMatch = name.match(/(?<!#)\b(\d+)\s*[xÃ—]\b(?!\s*\d)|(?<!\d\s*)\b[xÃ—]\s*(\d+)\b/i);
  if (qtyMatch) {
    const n = parseInt(qtyMatch[1] ?? qtyMatch[2], 10);
    if (!Number.isNaN(n) && n > 0) qty = n;
    name = name.slice(0, qtyMatch.index) + name.slice(qtyMatch.index + qtyMatch[0].length);
  }

  const priceNumPattern = "(?:\\d{1,3}(?:[.,\\s]\\d{3})*(?:[.,]\\d{1,2})?|\\d+)";
  const priceRegex = new RegExp(
    `(?:(${CURRENCY_TOKEN})\\s*(${priceNumPattern}))|(?:(${priceNumPattern})\\s*(${CURRENCY_TOKEN}))`,
    "i"
  );
  const priceMatch = name.match(priceRegex);
  if (priceMatch) {
    const numStr = priceMatch[2] ?? priceMatch[3];
    // Normalize thousands separators and decimal marks.
    // If the string contains both '.' and ',', determine which is the decimal separator.
    let cleaned = numStr;
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    if (lastComma !== -1 && lastDot !== -1) {
      if (lastComma > lastDot) {
        // comma is decimal: remove dots (thousands) and replace comma with dot
        cleaned = cleaned.replace(/\./g, "").replace(",", ".");
      } else {
        // dot is decimal: remove commas (thousands)
        cleaned = cleaned.replace(/,/g, "");
      }
    } else if (lastComma !== -1) {
      // only comma exists. If followed by 1 or 2 digits at the end, treat as decimal, else thousands.
      const afterComma = cleaned.length - lastComma - 1;
      if (afterComma > 0 && afterComma <= 2 && cleaned.indexOf(",") === lastComma) {
        cleaned = cleaned.replace(",", ".");
      } else {
        cleaned = cleaned.replace(/,/g, "");
      }
    } else if (lastDot !== -1) {
      // only dot exists. If followed by 1 or 2 digits at the end, treat as decimal, else thousands.
      const afterDot = cleaned.length - lastDot - 1;
      if (afterDot > 0 && afterDot <= 2 && cleaned.indexOf(".") === lastDot && cleaned.match(/\./g)?.length === 1) {
        // check if it's a thousands separator like 1.299 (3 digits after dot) vs decimal 1.50
        if (afterDot === 3) {
          cleaned = cleaned.replace(/\./g, "");
        }
      } else if (afterDot === 3) {
        cleaned = cleaned.replace(/\./g, "");
      }
    }
    // More robust normalization for standard thousands/decimals:
    // If there are multiple separators or a separator followed by 3 digits, treat as thousands.
    // Actually, standard European/US formats:
    // "1.299,00" -> comma is decimal, dots are thousands -> replace(/\./g, '').replace(',', '.')
    // "1,299.00" -> dot is decimal, commas are thousands -> replace(/,/g, '')
    // "1.299" -> dot followed by 3 digits -> thousands -> replace(/\./g, '')
    // "1,299" -> comma followed by 3 digits -> thousands -> replace(/,/g, '')
    // Let's refine `numStr` normalization:
    let norm = numStr.trim();
    // Remove spaces if any
    norm = norm.replace(/\s+/g, "");
    if (norm.includes(",") && norm.includes(".")) {
      if (norm.lastIndexOf(",") > norm.lastIndexOf(".")) {
        norm = norm.replace(/\./g, "").replace(",", ".");
      } else {
        norm = norm.replace(/,/g, "");
      }
    } else if (norm.includes(",")) {
      // Check if comma is thousands or decimal
      const parts = norm.split(",");
      if (parts.length > 2 || parts[parts.length - 1].length === 3) {
        norm = norm.replace(/,/g, "");
      } else {
        norm = norm.replace(",", ".");
      }
    } else if (norm.includes(".")) {
      const parts = norm.split(".");
      if (parts.length > 2 || parts[parts.length - 1].length === 3) {
        norm = norm.replace(/\./g, "");
      }
    }

    const parsed = parseFloat(norm);
    if (!Number.isNaN(parsed)) {
      price = parsed;
      // Keep the token as written so it isn't silently rewritten to the card's currency.
      currency = priceMatch[1] ?? priceMatch[4];
    }
    name = name.slice(0, priceMatch.index) + name.slice(priceMatch.index + priceMatch[0].length);
  }

  name = name.replace(/\s{2,}/g, " ").trim();
  return { name, category, price, currency, qty };
}

function buildItemText(name, category, price, currency, qty) {
  let text = (name || "").trim();
  const q = Math.max(1, Math.floor(Number(qty)) || 1);
  if (q > 1) text += ` x${q}`;
  if (price !== null && price !== undefined && price !== "") {
    const num = Number(price);
    if (!Number.isNaN(num)) text += ` ${num.toFixed(2)}${currency || "â‚¬"}`;
  }
  if (category && category.trim()) {
    text += ` #${category.trim().replace(/\s+/g, "_")}`;
  }
  return text.trim();
}

function formatPrice(value, currency) {
  return `${Number(value).toFixed(2)}${currency || "â‚¬"}`;
}

// Sum line totals per currency (an item's own currency, else the card default) and
// format them; different currencies are listed side by side, never added together.
function formatTotals(items, defaultCurrency) {
  const sums = new Map();
  for (const it of items) {
    if (it.lineTotal === null) continue;
    const cur = it.currency || defaultCurrency || "â‚¬";
    sums.set(cur, (sums.get(cur) || 0) + it.lineTotal);
  }
  return [...sums].filter(([, v]) => v > 0).map(([cur, v]) => formatPrice(v, cur)).join(" + ");
}

class ShoppingCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._items = [];
    this._loaded = false;
    this._editingUid = null;
    this._filterText = "";
    this._searchOpen = false;
    this._addExtraOpen = false;
    this._addCategoryTouched = false;
    this._shoppingMode = false;
    this._listenersBound = false;
    this._toast = null;
    this._pendingUndo = null;
    this._frequency = Object.create(null);
    this._fetchRequestId = 0;
    this._loadError = null;
    this._unsubscribeItems = null;
    this._itemSubscriptionEntity = null;
    this._itemSubscriptionConnection = null;
    this._itemSubscriptionPending = false;
    this._itemSubscriptionActive = false;
    this._itemSubscriptionFailedEntity = null;
    this._itemSubscriptionFailedConnection = null;
    this._itemSubscriptionGeneration = 0;
  }

  setConfig(config) {
    if (!config || !config.entity) {
      throw new Error("Please define a todo entity (shopping list).");
    }
    const previousEntity = this._config?.entity;
    this._config = {
      title: "Shopping List",
      currency: "â‚¬",
      show_prices: true,
      show_categories: true,
      group_by_category: true,
      show_completed: true,
      show_progress: true,
      show_search: true,
      show_add: true,
      sort: "manual",
      categories: [],
      show_shopping_mode_button: true,
      nav_button_label: "",
      nav_button_icon: "mdi:fridge-outline",
      nav_button_path: "",
      ...config,
    };
    if (previousEntity && previousEntity !== this._config.entity) {
      this._stopItemSubscription();
      this._itemSubscriptionFailedEntity = null;
      this._itemSubscriptionFailedConnection = null;
      this._items = [];
      this._loaded = false;
      this._loadError = null;
    }
    this._loadPrefs();
    this._loadLearned();
    this._loadPriceHistory();
    this._loadFrequency();
    this._render();
    if (this._hass) {
      if (this.isConnected) this._ensureItemSubscription();
      if (!this._hasActiveItemSubscription()) this._fetchItems();
    }
  }

  set hass(hass) {
    const prevStateObj = this._hass ? this._hass.states[this._config?.entity] : undefined;
    const nextStateObj = hass ? hass.states[this._config?.entity] : undefined;
    this._hass = hass;
    if (prevStateObj !== nextStateObj) {
      if (this.isConnected) this._ensureItemSubscription();
    }
    if (!this._hasActiveItemSubscription()) {
      if (nextStateObj !== prevStateObj) {
        this._fetchItems();
      }
    }
  }
}
