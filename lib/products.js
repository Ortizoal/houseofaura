// Single source of truth for House of Aura catalog, sizes, and pricing.
// Shared by both the browser storefront (script.js) and serverless APIs (api/*).

export const STORE_CONTACT = {
  phoneDisplay: '050 784 1889',
  phoneHref: '+233507841889',
  email: 'jessicaxr198@gmail.com',
  whatsappUrl: 'https://wa.me/233507841889?s=p',
  tiktokUrl: 'https://www.tiktok.com/@house_of_aura1'
};

export const SIZE_CHART = [
  ['8', '35', '27', '39/40'],
  ['10', '37', '30', '40/42'],
  ['12', '39', '31', '44'],
  ['14', '40', '32', '46'],
  ['16', '43', '34', '48'],
  ['18', '45', '36', '52'],
  ['20', '47', '39', '54']
];

export const VALID_SIZES = SIZE_CHART.map(row => row[0]);

export const PRODUCTS = [
  {
    id: 'nia',
    name: 'Nia',
    type: 'dresses',
    desc: 'Statement silhouette · Occasion',
    priceGhs: 1000,
    images: [
      '/assets/products/nia-1.jpg',
      '/assets/products/nia-2.jpg',
      '/assets/products/nia-3.jpg'
    ]
  },
  {
    id: 'enyo',
    name: 'Enyo',
    type: 'dresses',
    desc: 'Flattering fit · Ready-to-wear',
    priceGhs: 650,
    images: [
      '/assets/products/enyo-1.jpg',
      '/assets/products/enyo-2.jpg',
      '/assets/products/enyo-3.jpg'
    ]
  },
  {
    id: 'enyo-coral-bloom',
    name: 'Enyo',
    type: 'dresses',
    desc: 'Flattering fit · Ready-to-wear',
    // Temporary testing price — update this single value before launch.
    priceGhs: 1,
    images: [
      '/assets/products/coral-bloom-1.jpg',
      '/assets/products/coral-bloom-2.jpg'
    ]
  },
  {
    id: 'patty',
    name: 'Patty',
    type: 'dresses',
    desc: 'Playful detail · Ready-to-wear',
    priceGhs: 600,
    images: [
      '/assets/products/patty-1.jpg',
      '/assets/products/patty-2.jpg',
      '/assets/products/patty-3.jpg'
    ]
  },
  {
    id: 'joan',
    name: 'Joan',
    type: 'occasion',
    desc: 'Elegant movement · Occasion',
    priceGhs: 1200,
    images: [
      '/assets/products/joan-1.jpg',
      '/assets/products/joan-2.jpg'
    ]
  },
  {
    id: 'malaika',
    name: 'Malaika',
    type: 'occasion',
    desc: 'Feminine ease · Occasion',
    priceGhs: 700,
    images: [
      '/assets/products/malaika-1.jpg',
      '/assets/products/malaika-2.jpg'
    ]
  },
  {
    id: 'sica',
    name: 'Sica',
    type: 'dresses',
    desc: 'Soft tailoring · Ready-to-wear',
    priceGhs: 400,
    images: [
      '/assets/products/sica-1.jpg',
      '/assets/products/sica-2.jpg',
      '/assets/products/sica-3.jpg'
    ]
  },
  {
    id: 'tiwa',
    name: 'Tiwa',
    type: 'dresses',
    desc: 'Flattering fit · Ready-to-wear',
    priceGhs: 800,
    images: [
      '/assets/products/tiwa-1.jpg',
      '/assets/products/tiwa-2.jpg'
    ]
  }
];

export const PRODUCT_BY_ID = new Map(PRODUCTS.map(product => [product.id, product]));

export function getProductById(id) {
  if (typeof id !== 'string') return undefined;
  return PRODUCT_BY_ID.get(id.trim());
}

export function formatPrice(amountGhs) {
  const num = Number(amountGhs);
  if (!Number.isFinite(num)) return 'GH₵ 0';
  return `GH₵ ${num.toLocaleString('en-GH')}`;
}

/**
 * Validates cart items against the canonical catalog and computes the total
 * strictly from server-side prices.
 */
export function computeOrderFromCart(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'Your cart is empty.' };
  }
  if (rawItems.length > 50) {
    return { ok: false, error: 'Too many line items in cart.' };
  }

  const lineItems = [];
  let totalGhs = 0;

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: 'Invalid cart item.' };
    }

    const product = getProductById(raw.id);
    if (!product) {
      return { ok: false, error: 'One or more items in your cart are no longer available.' };
    }

    const size = String(raw.size || '').trim();
    if (!VALID_SIZES.includes(size)) {
      return { ok: false, error: `Please select a valid size for ${product.name}.` };
    }

    const quantity = Number(raw.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return { ok: false, error: `Invalid quantity for ${product.name}.` };
    }

    const lineTotalGhs = product.priceGhs * quantity;
    totalGhs += lineTotalGhs;

    lineItems.push({
      id: product.id,
      name: product.name,
      size,
      quantity,
      unitPriceGhs: product.priceGhs,
      lineTotalGhs
    });
  }

  if (!Number.isFinite(totalGhs) || totalGhs <= 0) {
    return { ok: false, error: 'Invalid order total.' };
  }

  return { ok: true, items: lineItems, totalGhs };
}
