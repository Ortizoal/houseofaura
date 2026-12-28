import { PRODUCTS, SIZE_CHART, formatPrice, getProductById } from './lib/products.js';

const CART_STORAGE_KEY = 'hoa_cart_v1';
const SLIDESHOW_INTERVAL_MS = 4000;
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// DOM references
const grid = document.querySelector('[data-products]');
const productModal = document.getElementById('productModal');
const sizeChartModal = document.getElementById('sizeChartModal');
const cartDrawer = document.getElementById('cartDrawer');
const checkoutModal = document.getElementById('checkoutModal');
const signupModal = document.getElementById('signupModal');
const menuButton = document.querySelector('[data-menu]');
const mobileMenu = document.querySelector('[data-mobile-menu]');

const modalImage = productModal.querySelector('[data-modal-image]');
const modalName = productModal.querySelector('[data-modal-name]');
const modalPrice = productModal.querySelector('[data-modal-price]');
const modalDesc = productModal.querySelector('[data-modal-desc]');
const modalSizes = productModal.querySelector('[data-modal-sizes]');
const modalSizeSelect = productModal.querySelector('[data-modal-size]');
const modalAddButton = productModal.querySelector('[data-modal-add]');

const cartItemsEl = cartDrawer.querySelector('[data-cart-items]');
const cartCountEl = document.querySelector('[data-cart-count]');
const cartTotalEl = cartDrawer.querySelector('[data-cart-total]');
const checkoutOpenBtn = cartDrawer.querySelector('[data-checkout-open]');

const checkoutForm = checkoutModal.querySelector('[data-checkout-form]');
const checkoutTotalEl = checkoutModal.querySelector('[data-checkout-total]');
const checkoutErrorEl = checkoutModal.querySelector('[data-checkout-error]');
const checkoutSubmitBtn = checkoutModal.querySelector('[data-checkout-submit]');

const paymentBanner = document.querySelector('[data-payment-banner]');
const paymentBannerText = document.querySelector('[data-payment-banner-text]');

let activeProductId = null;
let activeGridTimers = [];
let modalSlideshowTimer = null;
let cart = loadCart();

// Populate size select & size chart from shared catalog
const allSizesLabel = SIZE_CHART.map(row => row[0]).join(', ');
modalSizeSelect.insertAdjacentHTML(
  'beforeend',
  SIZE_CHART.map(row => `<option value="${row[0]}">${row[0]}</option>`).join('')
);
sizeChartModal.querySelector('[data-size-chart-body]').innerHTML = SIZE_CHART
  .map(row => `<tr><td>${row[0]}</td><td>${row[1]}</td><td>${row[2]}</td><td>${row[3]}</td></tr>`)
  .join('');

// Cart persistence helpers
function loadCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => {
      const product = getProductById(item?.id);
      return product && typeof item.size === 'string' && Number.isInteger(item.quantity) && item.quantity > 0;
    });
  } catch {
    return [];
  }
}

function saveCart() {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

function getCartItemCount() {
  return cart.reduce((sum, item) => sum + item.quantity, 0);
}

function getCartTotalGhs() {
  return cart.reduce((sum, item) => {
    const product = getProductById(item.id);
    return sum + (product ? product.priceGhs * item.quantity : 0);
  }, 0);
}

function updateCartUI() {
  const count = getCartItemCount();
  const totalGhs = getCartTotalGhs();
  cartCountEl.textContent = String(count);
  cartTotalEl.textContent = `${count} item${count === 1 ? '' : 's'} · ${formatPrice(totalGhs)}`;
  checkoutOpenBtn.hidden = count === 0;

  if (count === 0) {
    cartItemsEl.innerHTML = '<p class="cart-empty">Your cart is empty.</p>';
    return;
  }

  cartItemsEl.innerHTML = cart
    .map((item, index) => {
      const product = getProductById(item.id);
      if (!product) return '';
      return `
        <div class="cart-item">
          <img src="${product.images[0]}" alt="${product.name}" width="58" height="76" loading="lazy" decoding="async" />
          <div class="cart-item-details">
            <strong>${product.name}</strong>
            <span>${formatPrice(product.priceGhs)} · Size ${item.size}</span>
            <div class="cart-qty">
              <button class="qty-btn" type="button" data-qty-dec="${index}" aria-label="Decrease quantity of ${product.name}">−</button>
              <span>${item.quantity}</span>
              <button class="qty-btn" type="button" data-qty-inc="${index}" aria-label="Increase quantity of ${product.name}">+</button>
            </div>
          </div>
          <button class="cart-remove" type="button" data-remove-cart="${index}" aria-label="Remove ${product.name}">×</button>
        </div>
      `;
    })
    .join('');
}

function showToast(message) {
  const cartBtn = document.querySelector('[data-cart-open]');
  cartBtn.classList.remove('cart-bump');
  void cartBtn.offsetWidth;
  cartBtn.classList.add('cart-bump');

  const note = document.createElement('div');
  note.className = 'cart-toast';
  note.setAttribute('role', 'status');
  note.textContent = message;
  document.body.append(note);
  setTimeout(() => note.remove(), 2200);
}

function addItemToCart(productId, size) {
  const product = getProductById(productId);
  if (!product || !size) return;

  const existing = cart.find(item => item.id === product.id && item.size === size);
  if (existing) {
    existing.quantity = Math.min(20, existing.quantity + 1);
  } else {
    cart.push({ id: product.id, size, quantity: 1 });
  }
  saveCart();
  updateCartUI();
  showToast(`${product.name} (Size ${size}) added to cart`);
}

// Product slideshow & lazy loading
const imagePlaceholder =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 4"%3E%3Crect width="3" height="4" fill="%23edf3ed"/%3E%3C/svg%3E';

const imageObserver = new IntersectionObserver(
  entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        loadDeferredImage(entry.target);
        imageObserver.unobserve(entry.target);
      }
    }
  },
  { rootMargin: '300px 0px' }
);

function loadDeferredImage(img) {
  if (!img?.dataset.src) return;
  img.src = img.dataset.src;
  delete img.dataset.src;
}

function createSlidesHTML(product, { defer = false } = {}) {
  const firstSrc = defer ? imagePlaceholder : product.images[0];
  const dataSrcAttr = defer ? ` data-src="${product.images[0]}"` : '';
  const priorityAttr = defer ? ' loading="lazy"' : '';
  const controls =
    product.images.length > 1
      ? `<button class="slide-arrow slide-prev" type="button" aria-label="Previous ${product.name} image">‹</button>
         <button class="slide-arrow slide-next" type="button" aria-label="Next ${product.name} image">›</button>
         <div class="slide-dots" aria-hidden="true">${product.images
           .map((_, i) => `<span class="slide-dot${i === 0 ? ' active' : ''}"></span>`)
           .join('')}</div>`
      : '';

  return `<div class="product-slideshow" data-product-id="${product.id}" data-index="0">
    <img src="${firstSrc}"${dataSrcAttr} alt="${product.name}" class="slide-image"${priorityAttr} decoding="async" />
    ${controls}
  </div>`;
}

function advanceSlide(slideshowEl, direction) {
  const product = getProductById(slideshowEl?.dataset.productId);
  if (!product || product.images.length < 2) return;
  let index = Number(slideshowEl.dataset.index) + direction;
  if (index < 0) index = product.images.length - 1;
  if (index >= product.images.length) index = 0;

  slideshowEl.dataset.index = String(index);
  const img = slideshowEl.querySelector('.slide-image');
  delete img.dataset.src;
  img.src = product.images[index];
  img.alt = `${product.name} — image ${index + 1}`;
  slideshowEl.querySelectorAll('.slide-dot').forEach((dot, i) => {
    dot.classList.toggle('active', i === index);
  });
}

function clearGridTimers() {
  for (const timerId of activeGridTimers) {
    clearInterval(timerId);
  }
  activeGridTimers = [];
}

function startSlideshow(slideshowEl, { isModal = false } = {}) {
  const product = getProductById(slideshowEl?.dataset.productId);
  if (!product || product.images.length < 2) return;

  slideshowEl.addEventListener('mouseenter', () => {
    slideshowEl.dataset.paused = 'true';
  });
  slideshowEl.addEventListener('mouseleave', () => {
    delete slideshowEl.dataset.paused;
  });

  if (prefersReducedMotion.matches) return;

  const timerId = setInterval(() => {
    if (slideshowEl.dataset.paused === 'true' || !document.contains(slideshowEl)) return;
    // Do not bypass lazy loading for cards that haven't scrolled into view yet.
    const img = slideshowEl.querySelector('.slide-image');
    if (img?.dataset.src) return;
    advanceSlide(slideshowEl, 1);
  }, SLIDESHOW_INTERVAL_MS);

  if (isModal) {
    if (modalSlideshowTimer) clearInterval(modalSlideshowTimer);
    modalSlideshowTimer = timerId;
  } else {
    activeGridTimers.push(timerId);
  }
}

function renderProducts(filter = 'all') {
  clearGridTimers();
  const visible = PRODUCTS.filter(p => filter === 'all' || p.type === filter);
  grid.innerHTML = visible
    .map(
      p => `
      <article class="product-card" data-product-id="${p.id}" tabindex="0" role="button" aria-label="View ${p.name} details — ${formatPrice(p.priceGhs)}">
        ${createSlidesHTML(p, { defer: true })}
        <div class="product-info">
          <h3>${p.name}</h3>
          <p>${p.desc}</p>
          <strong>${formatPrice(p.priceGhs)}</strong>
        </div>
      </article>`
    )
    .join('');

  grid.querySelectorAll('.product-slideshow').forEach(el => startSlideshow(el));
  grid.querySelectorAll('img[data-src]').forEach(img => imageObserver.observe(img));
}

// Product modal
function openProductModal(card) {
  const product = getProductById(card.dataset.productId);
  if (!product) return;

  loadDeferredImage(card.querySelector('img[data-src]'));
  activeProductId = product.id;
  modalImage.innerHTML = createSlidesHTML(product, { defer: false });
  startSlideshow(modalImage.querySelector('.product-slideshow'), { isModal: true });

  modalName.textContent = product.name;
  modalPrice.textContent = formatPrice(product.priceGhs);
  modalDesc.textContent = product.desc;
  modalSizes.textContent = allSizesLabel;

  // Always reset size selection so a previous product's size cannot leak.
  modalSizeSelect.value = '';
  modalAddButton.disabled = true;

  productModal.showModal();
}

productModal.addEventListener('close', () => {
  if (modalSlideshowTimer) {
    clearInterval(modalSlideshowTimer);
    modalSlideshowTimer = null;
  }
  activeProductId = null;
});

modalSizeSelect.addEventListener('change', () => {
  modalAddButton.disabled = !modalSizeSelect.value;
});

modalAddButton.addEventListener('click', () => {
  if (!activeProductId || !modalSizeSelect.value) return;
  addItemToCart(activeProductId, modalSizeSelect.value);
  productModal.close();
});

productModal.addEventListener('click', e => {
  const arrow = e.target.closest('.slide-arrow');
  if (arrow) {
    e.stopPropagation();
    advanceSlide(arrow.closest('.product-slideshow'), arrow.classList.contains('slide-next') ? 1 : -1);
  }
});

productModal.querySelector('[data-size-chart-open]').addEventListener('click', () => {
  sizeChartModal.showModal();
});

// Grid interactions
grid.addEventListener('click', e => {
  const arrow = e.target.closest('.slide-arrow');
  if (arrow) {
    e.stopPropagation();
    advanceSlide(arrow.closest('.product-slideshow'), arrow.classList.contains('slide-next') ? 1 : -1);
    return;
  }
  const card = e.target.closest('.product-card');
  if (card) openProductModal(card);
});

grid.addEventListener('keydown', e => {
  const card = e.target.closest('.product-card');
  if (card && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openProductModal(card);
  }
});

// Filters
document.querySelectorAll('.filter').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter').forEach(other => {
      const isActive = other === btn;
      other.classList.toggle('active', isActive);
      other.setAttribute('aria-pressed', String(isActive));
    });
    renderProducts(btn.dataset.filter);
  });
});

// Generic close buttons inside native <dialog> elements
document.querySelectorAll('[data-dialog-close]').forEach(btn => {
  btn.addEventListener('click', () => {
    btn.closest('dialog')?.close();
  });
});

// Light-dismiss fallback for browsers without <dialog closedby> (e.g. Safari)
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const isOutside = (event, dialog) => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', e => {
      pressedOutside = isOutside(e, dialog);
    });
    dialog.addEventListener('pointerup', e => {
      if (pressedOutside && isOutside(e, dialog)) dialog.close();
      pressedOutside = false;
    });
  }
}

// Cart drawer interactions
document.querySelector('[data-cart-open]').addEventListener('click', () => {
  updateCartUI();
  cartDrawer.showModal();
});

cartItemsEl.addEventListener('click', e => {
  const removeBtn = e.target.closest('[data-remove-cart]');
  if (removeBtn) {
    cart.splice(Number(removeBtn.dataset.removeCart), 1);
    saveCart();
    updateCartUI();
    return;
  }

  const incBtn = e.target.closest('[data-qty-inc]');
  if (incBtn) {
    const item = cart[Number(incBtn.dataset.qtyInc)];
    if (item) {
      item.quantity = Math.min(20, item.quantity + 1);
      saveCart();
      updateCartUI();
    }
    return;
  }

  const decBtn = e.target.closest('[data-qty-dec]');
  if (decBtn) {
    const index = Number(decBtn.dataset.qtyDec);
    const item = cart[index];
    if (item) {
      if (item.quantity <= 1) cart.splice(index, 1);
      else item.quantity -= 1;
      saveCart();
      updateCartUI();
    }
  }
});

// Checkout flow (server-authoritative Paystack initialization; emails sent via webhook after payment)
checkoutOpenBtn.addEventListener('click', () => {
  if (!cart.length) {
    showToast('Your cart is empty');
    return;
  }
  const count = getCartItemCount();
  checkoutTotalEl.textContent = `${count} item${count === 1 ? '' : 's'} · ${formatPrice(getCartTotalGhs())}`;
  checkoutErrorEl.hidden = true;
  cartDrawer.close();
  checkoutModal.showModal();
});

checkoutForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (checkoutSubmitBtn.disabled) return;

  checkoutErrorEl.hidden = true;
  checkoutSubmitBtn.disabled = true;
  const originalLabel = checkoutSubmitBtn.innerHTML;
  checkoutSubmitBtn.textContent = 'Redirecting to Paystack…';

  const data = Object.fromEntries(new FormData(checkoutForm));
  const payload = {
    name: data.name,
    email: data.email,
    phone: data.phone,
    deliveryAddress: data.deliveryAddress,
    deliveryLocation: data.deliveryLocation,
    deliveryNotes: data.deliveryNotes || '',
    website: data.website || '',
    items: cart.map(({ id, size, quantity }) => ({ id, size, quantity }))
  };

  try {
    const response = await fetch('/api/paystack/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const raw = await response.text();
    let result;
    try {
      result = JSON.parse(raw);
    } catch {
      throw new Error(
        response.status === 404
          ? 'Payment service is not deployed yet. Please redeploy the latest project files.'
          : 'Payment service returned an unexpected response.'
      );
    }
    if (!response.ok || !result.authorization_url) {
      throw new Error(result.error || 'Checkout could not be started.');
    }
    window.location.href = result.authorization_url;
  } catch (error) {
    checkoutErrorEl.textContent = error.message || 'Unable to start checkout.';
    checkoutErrorEl.hidden = false;
    checkoutSubmitBtn.disabled = false;
    checkoutSubmitBtn.innerHTML = originalLabel;
  }
});

// Account (Sign up / Log in / Log out via Neon DB)
const signupOpenBtn = document.querySelector('[data-signup-open]');
const headerAvatar = signupOpenBtn.querySelector('[data-header-avatar]');
const headerUserName = signupOpenBtn.querySelector('[data-header-user-name]');
const authView = signupModal.querySelector('[data-auth-view]');
const accountView = signupModal.querySelector('[data-account-view]');
const authHeading = signupModal.querySelector('[data-auth-heading]');
const authSubtitle = signupModal.querySelector('[data-auth-subtitle]');
const authTabs = signupModal.querySelectorAll('[data-auth-tab]');
const headerSignupForm = signupModal.querySelector('[data-header-signup-form]');
const loginForm = signupModal.querySelector('[data-login-form]');
const authMessage = signupModal.querySelector('[data-header-signup-message]');
const accountAvatar = signupModal.querySelector('[data-account-avatar]');
const accountGreeting = signupModal.querySelector('[data-account-greeting]');
const accountEmail = signupModal.querySelector('[data-account-email]');
const accountName = signupModal.querySelector('[data-account-name]');
const accountDetailEmail = signupModal.querySelector('[data-account-detail-email]');
const accountMemberSince = signupModal.querySelector('[data-account-member-since]');
const accountMessage = signupModal.querySelector('[data-account-message]');
const logoutBtn = signupModal.querySelector('[data-logout-btn]');

let currentUser = null;

function setAuthMessage(el, text, { isError = false } = {}) {
  el.textContent = text;
  el.classList.toggle('is-error', isError);
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'HA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function switchAuthTab(mode) {
  const isLogin = mode === 'login';
  authTabs.forEach(tab => {
    const active = tab.dataset.authTab === mode;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  headerSignupForm.hidden = isLogin;
  loginForm.hidden = !isLogin;
  authHeading.textContent = isLogin ? 'Welcome back' : 'Create your account';
  if (authSubtitle) {
    authSubtitle.textContent = isLogin
      ? 'Log in to pick up where you left off and check out faster.'
      : 'Save your details for faster checkout and early access to new drops.';
  }
  setAuthMessage(authMessage, '');
}

signupModal.querySelectorAll('[data-toggle-password]').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = btn.closest('.password-field')?.querySelector('input');
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    btn.textContent = showing ? 'Show' : 'Hide';
    btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  });
});

function formatMemberSince(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GH', { month: 'long', year: 'numeric' }).format(date);
}

function renderAccountState() {
  const signedIn = Boolean(currentUser);
  signupOpenBtn.classList.toggle('is-signed-in', signedIn);
  signupOpenBtn.setAttribute('aria-label', signedIn ? `Account (${currentUser.name})` : 'Sign up or log in');
  authView.hidden = signedIn;
  accountView.hidden = !signedIn;

  if (signedIn) {
    const firstName = currentUser.name.split(/\s+/)[0] || currentUser.name;
    const initials = getInitials(currentUser.name);

    if (headerAvatar) {
      headerAvatar.textContent = initials;
      headerAvatar.hidden = false;
    }
    if (headerUserName) {
      headerUserName.textContent = firstName;
      headerUserName.hidden = false;
    }

    if (accountAvatar) accountAvatar.textContent = initials;
    accountGreeting.textContent = currentUser.name;
    accountEmail.textContent = currentUser.email;
    if (accountName) accountName.textContent = currentUser.name;
    if (accountDetailEmail) accountDetailEmail.textContent = currentUser.email;
    if (accountMemberSince) accountMemberSince.textContent = formatMemberSince(currentUser.createdAt);

    // Pre-fill empty checkout fields for convenience.
    if (checkoutForm.elements.name && !checkoutForm.elements.name.value) {
      checkoutForm.elements.name.value = currentUser.name;
    }
    if (checkoutForm.elements.email && !checkoutForm.elements.email.value) {
      checkoutForm.elements.email.value = currentUser.email;
    }
  } else {
    if (headerAvatar) headerAvatar.hidden = true;
    if (headerUserName) {
      headerUserName.textContent = '';
      headerUserName.hidden = true;
    }
  }
}

async function fetchCurrentUser() {
  try {
    const response = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (!response.ok) return;
    const result = await response.json();
    currentUser = result.user || null;
    renderAccountState();
  } catch {
    // Keep signed-out UI on network error.
  }
}

authTabs.forEach(tab => {
  tab.addEventListener('click', () => switchAuthTab(tab.dataset.authTab));
});

signupOpenBtn.addEventListener('click', () => {
  setAuthMessage(authMessage, '');
  setAuthMessage(accountMessage, '');
  if (!currentUser) switchAuthTab('signup');
  renderAccountState();
  signupModal.showModal();
});

headerSignupForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const submitBtn = headerSignupForm.querySelector('button[type="submit"]');
  if (submitBtn.disabled) return;
  submitBtn.disabled = true;
  const originalLabel = submitBtn.innerHTML;
  submitBtn.textContent = 'Creating account…';
  setAuthMessage(authMessage, '');

  const data = Object.fromEntries(new FormData(headerSignupForm));
  try {
    const response = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to create account.');
    currentUser = result.user;
    headerSignupForm.reset();
    renderAccountState();
    setAuthMessage(
      accountMessage,
      result.welcomeEmailSent
        ? 'Account created! We also sent a welcome email.'
        : 'Account created! You’re now signed in.'
    );
  } catch (error) {
    setAuthMessage(authMessage, error.message || 'Please try again.', { isError: true });
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalLabel;
  }
});

loginForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const submitBtn = loginForm.querySelector('button[type="submit"]');
  if (submitBtn.disabled) return;
  submitBtn.disabled = true;
  const originalLabel = submitBtn.innerHTML;
  submitBtn.textContent = 'Logging in…';
  setAuthMessage(authMessage, '');

  const data = Object.fromEntries(new FormData(loginForm));
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to log in.');
    currentUser = result.user;
    loginForm.reset();
    renderAccountState();
    setAuthMessage(accountMessage, 'You’re signed in.');
  } catch (error) {
    setAuthMessage(authMessage, error.message || 'Please try again.', { isError: true });
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalLabel;
  }
});

logoutBtn?.addEventListener('click', async () => {
  logoutBtn.disabled = true;
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    currentUser = null;
    switchAuthTab('login');
    renderAccountState();
    setAuthMessage(authMessage, 'You’ve been logged out.');
  } catch {
    setAuthMessage(accountMessage, 'Unable to log out right now.', { isError: true });
  } finally {
    logoutBtn.disabled = false;
  }
});

// Mobile menu & view navigation
function closeMobileMenu() {
  mobileMenu.classList.remove('open');
  document.body.classList.remove('menu-open');
  menuButton.setAttribute('aria-expanded', 'false');
  menuButton.setAttribute('aria-label', 'Open menu');
}

menuButton.addEventListener('click', () => {
  const open = mobileMenu.classList.toggle('open');
  document.body.classList.toggle('menu-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && mobileMenu.classList.contains('open')) {
    closeMobileMenu();
  }
});

function applyView(view, { pushHistory = true } = {}) {
  const validViews = new Set(['home', 'shop', 'about', 'faq', 'contact']);
  const target = validViews.has(view) ? view : 'home';

  if (target === 'home') {
    document.body.className = '';
  } else {
    document.body.className = `section-view view-${target}`;
  }

  if (target === 'shop') {
    document.querySelectorAll('.filter').forEach(btn => {
      const isAll = btn.dataset.filter === 'all';
      btn.classList.toggle('active', isAll);
      btn.setAttribute('aria-pressed', String(isAll));
    });
    renderProducts('all');
  }

  closeMobileMenu();

  if (pushHistory) {
    const nextPath = target === 'contact' ? '/contact' : target === 'home' ? '/' : `/#${target}`;
    window.history.pushState({ view: target }, '', nextPath);
  }

  window.scrollTo({ top: 0, behavior: prefersReducedMotion.matches ? 'auto' : 'smooth' });
}

document.querySelectorAll('[data-nav-view]').forEach(link => {
  link.addEventListener('click', e => {
    e.preventDefault();
    applyView(link.dataset.navView);
  });
});

window.addEventListener('popstate', () => {
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '');
  const hash = window.location.hash.replace('#', '');
  if (path === 'contact') applyView('contact', { pushHistory: false });
  else if (['shop', 'about', 'faq'].includes(hash)) applyView(hash, { pushHistory: false });
  else applyView('home', { pushHistory: false });
});

// Verify payment redirect from Paystack
async function checkPaymentCallback() {
  const params = new URLSearchParams(window.location.search);
  const reference = params.get('reference') || params.get('trxref');
  if (params.get('payment') !== 'verify' || !reference) return;

  paymentBannerText.textContent = 'Confirming your payment…';
  paymentBanner.classList.remove('is-error');
  paymentBanner.hidden = false;

  try {
    const response = await fetch(`/api/paystack/verify?reference=${encodeURIComponent(reference)}`);
    const result = await response.json();
    if (response.ok && result.paid) {
      cart = [];
      saveCart();
      updateCartUI();
      paymentBannerText.textContent = result.emailsSent
        ? `Payment confirmed (${result.reference}). Thank you for shopping with House of Aura — we’ve emailed your confirmation.`
        : `Payment confirmed (${result.reference}). Thank you for shopping with House of Aura — please keep your reference handy.`;
    } else {
      paymentBanner.classList.add('is-error');
      paymentBannerText.textContent =
        'We could not confirm your payment yet. If you were charged, please contact us on WhatsApp with your reference: ' + reference;
    }
  } catch {
    paymentBanner.classList.add('is-error');
    paymentBannerText.textContent =
      'Unable to check payment status right now. Please keep your reference handy: ' + reference;
  }

  window.history.replaceState({}, '', window.location.pathname);
}

paymentBanner.querySelector('[data-payment-banner-close]').addEventListener('click', () => {
  paymentBanner.hidden = true;
});

// Initial load
const initialPath = window.location.pathname.replace(/^\/+|\/+$/g, '');
if (initialPath === 'contact') {
  applyView('contact', { pushHistory: false });
}

renderProducts('all');
updateCartUI();
checkPaymentCallback();
fetchCurrentUser();

// Load hero reel lazily on capable connections only
window.addEventListener('load', () => {
  const heroVideo = document.querySelector('.reel-video');
  const heroSource = heroVideo?.querySelector('source[data-src]');
  if (!heroVideo || !heroSource) return;

  const connection = navigator.connection;
  const shouldLoad =
    !prefersReducedMotion.matches &&
    !connection?.saveData &&
    (!connection?.effectiveType || !['slow-2g', '2g'].includes(connection.effectiveType));

  if (shouldLoad) {
    heroSource.src = heroSource.dataset.src;
    heroVideo.load();
  } else {
    heroVideo.removeAttribute('autoplay');
  }
});
