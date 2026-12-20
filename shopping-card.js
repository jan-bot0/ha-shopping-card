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

const CURRENCY_TOKEN = "[€$£¥]|Kč|CZK|EUR|USD";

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
  banana: "Produce", bananas: "Produce", banan: "Produce", banány: "Produce",
  tomato: "Produce", tomatoes: "Produce", paradajka: "Produce", paradajky: "Produce",
  potato: "Produce", potatoes: "Produce", zemiak: "Produce", zemiaky: "Produce",
  onion: "Produce", onions: "Produce", cibula: "Produce",
  carrot: "Produce", carrots: "Produce", mrkva: "Produce",
  lettuce: "Produce", šalát: "Produce",
  cucumber: "Produce", uhorka: "Produce",
  bread: "Bakery", chlieb: "Bakery",
  baguette: "Bakery", bageta: "Bakery",
  croissant: "Bakery", rolls: "Bakery", rožky: "Bakery",
  chicken: "Meat", kurča: "Meat", kuracie: "Meat",
  beef: "Meat", hovädzie: "Meat",
  pork: "Meat", bravčové: "Meat",
  sausage: "Meat", klobása: "Meat",
  bacon: "Meat", slanina: "Meat",
  ham: "Meat", šunka: "Meat",
  fish: "Seafood", ryba: "Seafood",
  salmon: "Seafood", losos: "Seafood",
  shrimp: "Seafood",
  tuna: "Seafood", tuniak: "Seafood",
  rice: "Pantry", ryža: "Pantry",
  pasta: "Pantry", cestoviny: "Pantry",
  flour: "Pantry", múka: "Pantry",
  sugar: "Pantry", cukor: "Pantry",
  salt: "Pantry", soľ: "Pantry",
  oil: "Pantry", olej: "Pantry",
  coffee: "Beverages", káva: "Beverages",
  tea: "Beverages", čaj: "Beverages",
  juice: "Beverages", džús: "Beverages",
  water: "Beverages", voda: "Beverages",
  wine: "Beverages", víno: "Beverages",
  beer: "Beverages", pivo: "Beverages",
  soap: "Household", mydlo: "Household",
  detergent: "Household",
  "toilet paper": "Household", "toaletný papier": "Household",
  "paper towels": "Household",
  shampoo: "Personal Care", šampón: "Personal Care",
  toothpaste: "Personal Care", "zubná pasta": "Personal Care",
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
 * Category, price, currency and quantity are not native `todo` item fields, so they
 * are encoded inline in the item's summary text using simple tags:
 *   "Milk x2 #Dairy 1.50€"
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
  const qtyMatch = name.match(/(?<!#)\b(\d+)\s*[x×]\b(?!\s*\d)|(?<!\d\s*)\b[x×]\s*(\d+)\b/i);
  if (qtyMatch) {
    const n = parseInt(qtyMatch[1] ?? qtyMatch[2], 10);
    if (!Number.isNaN(n) && n > 0) qty = n;
    name = name.slice(0, qtyMatch.index) + name.slice(qtyMatch.index + qtyMatch[0].length);
  }

  const priceRegex = new RegExp(
    `(?:(${CURRENCY_TOKEN})\\s*(\\d+(?:[.,]\\d{1,2})?))|(?:(\\d+(?:[.,]\\d{1,2})?)\\s*(${CURRENCY_TOKEN}))`,
    "i"
  );
  const priceMatch = name.match(priceRegex);
  if (priceMatch) {
    const currencyMatch = priceMatch[1] ?? priceMatch[4];
    const numStr = priceMatch[2] ?? priceMatch[3];
    const parsed = parseFloat(numStr.replace(",", "."));
    if (!Number.isNaN(parsed)) price = parsed;
    if (currencyMatch) currency = currencyMatch;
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
    if (!Number.isNaN(num)) text += ` ${num.toFixed(2)}${currency || "€"}`;
  }
  if (category && category.trim()) {
    text += ` #${category.trim().replace(/\s+/g, "_")}`;
  }
  return text.trim();
}

function formatPrice(value, currency) {
  return `${Number(value).toFixed(2)}${currency || "€"}`;
}
