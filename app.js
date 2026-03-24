/* =============================================
   Pathak Batti Chokaha — Application Logic v2
   Firebase Auth · Firestore · Cart · Orders
   Seller Panel · Customer Dashboard · Offers
   ============================================= */

// ─── Firebase Config ───
const appEnv = window.__APP_ENV__ || {};
const readEnv = (key) => (typeof appEnv[key] === 'string' ? appEnv[key].trim() : '');
const firebaseConfig = {
    apiKey: readEnv('FIREBASE_API_KEY'),
    authDomain: readEnv('FIREBASE_AUTH_DOMAIN'),
    projectId: readEnv('FIREBASE_PROJECT_ID'),
    storageBucket: readEnv('FIREBASE_STORAGE_BUCKET'),
    messagingSenderId: readEnv('FIREBASE_MESSAGING_SENDER_ID'),
    appId: readEnv('FIREBASE_APP_ID'),
    measurementId: readEnv('FIREBASE_MEASUREMENT_ID')
};
const missingFirebaseConfig = Object.entries(firebaseConfig)
    .filter(([, value]) => !value)
    .map(([key]) => key);
if (missingFirebaseConfig.length > 0) {
    throw new Error(
        `Missing Firebase config values in env.js: ${missingFirebaseConfig.join(', ')}`
    );
}

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
try { firebase.analytics(); } catch (e) { }

// ─── Constants & State ───
const SELLER_UID = readEnv('SELLER_UID') || '7IugBuMEJ4cAdyRH6J6BDjXLyAW2';
let currentUser = null;
let isSeller = false;
let cart = JSON.parse(localStorage.getItem('pbc_cart') || '[]');
let allProducts = [];
let customerData = null;       // Full customer doc
let appliedOffer = null;       // Currently applied coupon
let selectedAddress = null;    // Selected delivery address

// ═══════════════════════════════════════════
//  NAVIGATION
// ═══════════════════════════════════════════

function showPage(pageId) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const target = document.getElementById(`page-${pageId}`);
    if (target) { target.classList.add('active'); window.scrollTo({ top: 0, behavior: 'smooth' }); }

    // Sync active state on desktop links
    document.querySelectorAll('.nav-link').forEach(l => {
        l.classList.remove('active');
        if (l.dataset.page === pageId) l.classList.add('active');
    });
    // Sync active state on mobile links
    document.querySelectorAll('.mob-link').forEach(l => {
        l.classList.remove('active');
        if (l.dataset.page === pageId) l.classList.add('active');
    });

    closeMobileNav();

    // Page-specific data loading
    if (pageId === 'menu') loadMenu();
    if (pageId === 'cart') renderCart();
    if (pageId === 'dashboard') loadDashboard();
    if (pageId === 'seller') { loadSellerProducts(); loadSellerOffers(); loadSellerOrders(); }
}

function closeMobileNav() {
    const dd = document.getElementById('mobileDropdown');
    if (dd) dd.classList.remove('open');
    document.getElementById('navToggle').classList.remove('active');
}

document.getElementById('navToggle').addEventListener('click', () => {
    const dd = document.getElementById('mobileDropdown');
    if (dd) dd.classList.toggle('open');
    document.getElementById('navToggle').classList.toggle('active');
});

// Close mobile nav when any mobile menu link is clicked
document.querySelectorAll('.mob-link').forEach(link => {
    link.addEventListener('click', closeMobileNav);
});

window.addEventListener('scroll', () => {
    document.getElementById('navbar').classList.toggle('scrolled', window.scrollY > 50);
});

// ═══════════════════════════════════════════
//  TOAST
// ═══════════════════════════════════════════

function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const icons = { success: '✅', error: '❌', info: 'ℹ️' };
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<span>${icons[type] || ''}</span><span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => { toast.classList.add('toast-out'); setTimeout(() => toast.remove(), 400); }, 3000);
}

// ═══════════════════════════════════════════
//  AUTHENTICATION
// ═══════════════════════════════════════════

function toggleAuthForm(mode) {
    const loginForm = document.getElementById('loginForm');
    const signupForm = document.getElementById('signupForm');
    if (mode === 'signup') {
        loginForm.style.display = 'none'; signupForm.style.display = 'flex';
        document.getElementById('authTitle').textContent = 'Create Account';
        document.getElementById('authSubtitle').textContent = 'Join us for the best Batti Chokha experience';
    } else {
        loginForm.style.display = 'flex'; signupForm.style.display = 'none';
        document.getElementById('authTitle').textContent = 'Welcome Back';
        document.getElementById('authSubtitle').textContent = 'Login to order your favourite Batti Chokha';
    }
}

async function handleSignup(e) {
    e.preventDefault();
    const name = document.getElementById('signupName').value.trim();
    const email = document.getElementById('signupEmail').value.trim();
    const phone = document.getElementById('signupPhone').value.trim();
    const password = document.getElementById('signupPassword').value;
    const btn = document.getElementById('signupBtn');
    btn.innerHTML = '<span>Creating account...</span>'; btn.disabled = true;

    try {
        const cred = await auth.createUserWithEmailAndPassword(email, password);
        await cred.user.updateProfile({ displayName: name });

        // Save customer doc
        try {
            await db.collection('customers').doc(cred.user.uid).set({
                name, email, phone,
                addresses: [],
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });
        } catch (fe) {
            console.warn('Firestore write failed:', fe.message);
        }

        showToast('Account created successfully!', 'success');
        showPage('landing');
    } catch (err) {
        showToast(err.message, 'error');
    } finally {
        btn.innerHTML = '<span>Create Account</span>'; btn.disabled = false;
    }
}

async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const btn = document.getElementById('loginBtn');
    btn.innerHTML = '<span>Logging in...</span>'; btn.disabled = true;

    try {
        await auth.signInWithEmailAndPassword(email, password);
        showToast('Welcome back!', 'success');
        showPage('landing');
    } catch (err) {
        showToast(err.message, 'error');
    } finally {
        btn.innerHTML = '<span>Login</span>'; btn.disabled = false;
    }
}

function handleLogout() {
    auth.signOut();
    cart = []; saveCart();
    customerData = null; appliedOffer = null; selectedAddress = null;
    showToast('Logged out successfully', 'info');
    showPage('landing');
}

// Auth state observer
auth.onAuthStateChanged(async (user) => {
    currentUser = user;
    isSeller = user ? user.uid === SELLER_UID : false;

    const authNav = document.getElementById('authNavItem');
    const logoutNav = document.getElementById('logoutNavItem');
    const dashNav = document.getElementById('dashboardNavItem');
    const sellerNav = document.getElementById('sellerNavItem');
    // Mobile nav items
    const authMob = document.getElementById('authMobLink');
    const logoutMob = document.getElementById('logoutMobLink');
    const dashMob = document.getElementById('dashboardMobLink');
    const sellerMob = document.getElementById('sellerMobLink');

    if (user) {
        authNav.style.display = 'none';
        logoutNav.style.display = 'block';
        dashNav.style.display = 'block';
        sellerNav.style.display = isSeller ? 'block' : 'none';
        // Mobile
        if (authMob) authMob.style.display = 'none';
        if (logoutMob) logoutMob.style.display = 'block';
        if (dashMob) dashMob.style.display = 'block';
        if (sellerMob) sellerMob.style.display = isSeller ? 'block' : 'none';

        // Load customer data
        try {
            const doc = await db.collection('customers').doc(user.uid).get();
            if (doc.exists) { customerData = doc.data(); }
            else { customerData = { name: user.displayName || '', email: user.email, phone: '', addresses: [] }; }
        } catch (e) {
            customerData = { name: user.displayName || '', email: user.email, phone: '', addresses: [] };
        }
    } else {
        authNav.style.display = 'block';
        logoutNav.style.display = 'none';
        dashNav.style.display = 'none';
        sellerNav.style.display = 'none';
        // Mobile
        if (authMob) authMob.style.display = 'block';
        if (logoutMob) logoutMob.style.display = 'none';
        if (dashMob) dashMob.style.display = 'none';
        if (sellerMob) sellerMob.style.display = 'none';
        customerData = null;
    }
    updateCartBadge();
    loadLandingOffers();
    loadPopularDishes();
});

// ═══════════════════════════════════════════
//  MENU (reads from 'seller' collection)
// ═══════════════════════════════════════════

async function loadMenu() {
    const grid = document.getElementById('menuGrid');
    grid.innerHTML = '<div class="loading-spinner"><div class="spinner"></div><p>Loading menu...</p></div>';

    try {
        const snap = await db.collection('seller').get();
        allProducts = [];
        snap.forEach(doc => allProducts.push({ id: doc.id, ...doc.data() }));
        allProducts.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

        // Customers only see visible items
        const visibleProducts = isSeller ? allProducts : allProducts.filter(p => p.isVisible !== false);

        if (visibleProducts.length === 0) {
            grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1"><span class="empty-icon">🍽️</span><h3>Menu coming soon!</h3><p>Our chef is preparing the menu.</p></div>';
            return;
        }

        grid.innerHTML = visibleProducts.map((p, i) => {
            const hidden = p.isVisible === false;
            const unavailable = p.isAvailable === false;
            return `
            <div class="menu-card" style="animation-delay:${i * 0.06}s; ${hidden ? 'opacity:0.5' : ''}">
                <div class="menu-card-img">
                    <img src="${p.image}" alt="${p.name}" loading="lazy" onerror="this.src='https://placehold.co/400x250/1a1a35/ff6b35?text=${encodeURIComponent(p.name)}'">
                    ${p.category ? `<span class="menu-card-badge">${p.category}</span>` : ''}
                    ${unavailable ? '<span class="menu-card-unavailable">Unavailable</span>' : ''}
                    ${hidden && isSeller ? '<span class="menu-card-unavailable">Hidden</span>' : ''}
                </div>
                <div class="menu-card-body">
                    <h3>${p.name}</h3>
                    <p class="desc">${p.description || ''}</p>
                    <div class="menu-card-footer">
                        <span class="menu-card-price">₹${p.price}</span>
                        <button class="btn-add-cart" onclick="addToCart('${p.id}')" ${unavailable ? 'disabled' : ''}>
                            ${unavailable ? 'Unavailable' : '+ Add to Cart'}
                        </button>
                    </div>
                </div>
            </div>`;
        }).join('');
    } catch (err) {
        console.error('Menu error:', err);
        grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><span class="empty-icon">⚠️</span><h3>Error loading menu</h3><p>${err.message}</p></div>`;
    }
}

// ═══════════════════════════════════════════
//  CART
// ═══════════════════════════════════════════

function saveCart() { localStorage.setItem('pbc_cart', JSON.stringify(cart)); updateCartBadge(); }

function updateCartBadge() {
    const badge = document.getElementById('cartBadge');
    const badgeMob = document.getElementById('cartBadgeMobile');
    const count = cart.reduce((s, i) => s + i.qty, 0);
    badge.textContent = count;
    badge.style.display = count > 0 ? 'inline-flex' : 'none';
    if (badgeMob) { badgeMob.textContent = count; badgeMob.style.display = count > 0 ? 'inline-flex' : 'none'; }
}

function addToCart(productId) {
    const product = allProducts.find(p => p.id === productId);
    if (!product) { showToast('Product not found', 'error'); return; }
    if (product.isAvailable === false) { showToast('This item is currently unavailable', 'error'); return; }

    const existing = cart.find(c => c.id === productId);
    if (existing) { existing.qty += 1; }
    else { cart.push({ id: product.id, name: product.name, price: product.price, image: product.image, qty: 1 }); }
    saveCart();
    showToast(`${product.name} added to cart!`, 'success');
}

function updateQty(productId, delta) {
    const item = cart.find(c => c.id === productId);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) cart = cart.filter(c => c.id !== productId);
    saveCart();
    renderCart();
}

function removeFromCart(productId) {
    cart = cart.filter(c => c.id !== productId);
    saveCart(); renderCart();
    showToast('Item removed', 'info');
}

function renderCart() {
    const cartItemsEl = document.getElementById('cartItems');
    const cartSummaryEl = document.getElementById('cartSummary');

    if (cart.length === 0) {
        cartItemsEl.innerHTML = '<div class="empty-cart-state"><div class="empty-cart-illustration"><span class="empty-cart-icon">🛒</span><div class="empty-cart-dots"><span></span><span></span><span></span></div></div><h3>Your cart is empty</h3><p>Looks like you haven\'t added any delicious items yet!</p><button class="btn btn-primary btn-lg" onclick="showPage(\'menu\')"><span>🍽️ Browse Menu</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg></button></div>';
        cartSummaryEl.style.display = 'none';
        return;
    }

    cartSummaryEl.style.display = 'block';

    cartItemsEl.innerHTML = cart.map(item => `
        <div class="cart-item">
            <img src="${item.image}" alt="${item.name}" class="cart-item-img" onerror="this.src='https://placehold.co/80x80/1a1a35/ff6b35?text=${encodeURIComponent(item.name)}'">
            <div class="cart-item-info">
                <h4>${item.name}</h4>
                <span class="cart-item-price">₹${item.price} × ${item.qty} = ₹${item.price * item.qty}</span>
            </div>
            <div class="cart-item-controls">
                <button class="btn-icon" onclick="updateQty('${item.id}', -1)">−</button>
                <span class="qty">${item.qty}</span>
                <button class="btn-icon" onclick="updateQty('${item.id}', 1)">+</button>
            </div>
            <button class="cart-item-remove" onclick="removeFromCart('${item.id}')" title="Remove">🗑️</button>
        </div>
    `).join('');

    // Address selection
    loadCheckoutAddresses();

    // Summary calculations
    updateCartSummary();
}

function loadCheckoutAddresses() {
    const select = document.getElementById('checkoutAddressSelect');
    const noMsg = document.getElementById('noAddressMsg');
    const preview = document.getElementById('selectedAddressPreview');

    if (!currentUser || !customerData || !customerData.addresses || customerData.addresses.length === 0) {
        select.style.display = 'none';
        noMsg.style.display = 'block';
        preview.style.display = 'none';
        selectedAddress = null;
        return;
    }

    noMsg.style.display = 'none';
    select.style.display = 'block';

    select.innerHTML = '<option value="">Choose address...</option>' +
        customerData.addresses.map((a, i) => `<option value="${i}" ${selectedAddress && selectedAddress.id === a.id ? 'selected' : ''}>${a.label} — ${a.fullAddress}, ${a.city}</option>`).join('');

    if (selectedAddress) {
        preview.style.display = 'block';
        preview.innerHTML = `📍 <strong>${selectedAddress.label}</strong>: ${selectedAddress.fullAddress}, ${selectedAddress.city} - ${selectedAddress.pincode}${selectedAddress.landmark ? ' (Near ' + selectedAddress.landmark + ')' : ''}`;
    }
}

function selectCheckoutAddress() {
    const idx = document.getElementById('checkoutAddressSelect').value;
    const preview = document.getElementById('selectedAddressPreview');
    if (idx === '' || !customerData) { selectedAddress = null; preview.style.display = 'none'; return; }

    selectedAddress = customerData.addresses[parseInt(idx)];
    preview.style.display = 'block';
    preview.innerHTML = `📍 <strong>${selectedAddress.label}</strong>: ${selectedAddress.fullAddress}, ${selectedAddress.city} - ${selectedAddress.pincode}${selectedAddress.landmark ? ' (Near ' + selectedAddress.landmark + ')' : ''}`;
}

// ─── Coupons ───

async function applyCoupon() {
    const code = document.getElementById('couponInput').value.trim().toUpperCase();
    const statusEl = document.getElementById('couponStatus');
    if (!code) { showToast('Enter a coupon code', 'error'); return; }

    try {
        const snap = await db.collection('offers').where('code', '==', code).get();
        if (snap.empty) {
            statusEl.style.display = 'block';
            statusEl.className = 'coupon-status coupon-error';
            statusEl.textContent = '❌ Invalid coupon code';
            appliedOffer = null;
            updateCartSummary();
            return;
        }

        const offer = { id: snap.docs[0].id, ...snap.docs[0].data() };
        if (!offer.isActive) {
            statusEl.style.display = 'block';
            statusEl.className = 'coupon-status coupon-error';
            statusEl.textContent = '❌ This offer has expired';
            appliedOffer = null;
            updateCartSummary();
            return;
        }

        const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
        const delivery = subtotal > 500 ? 0 : 40;
        const orderTotal = subtotal + delivery;
        if (orderTotal < (offer.minOrder || 0)) {
            statusEl.style.display = 'block';
            statusEl.className = 'coupon-status coupon-error';
            statusEl.textContent = `❌ Minimum order ₹${offer.minOrder} required (your total: ₹${orderTotal})`;
            appliedOffer = null;
            updateCartSummary();
            return;
        }

        appliedOffer = offer;
        statusEl.style.display = 'block';
        statusEl.className = 'coupon-status coupon-success';
        statusEl.textContent = `✅ "${offer.title}" applied! ${offer.discountPercent}% off (max ₹${offer.maxDiscount})`;
        updateCartSummary();
        showToast('Coupon applied!', 'success');

    } catch (err) {
        statusEl.style.display = 'block';
        statusEl.className = 'coupon-status coupon-error';
        statusEl.textContent = '❌ Error checking coupon';
        console.error(err);
    }
}

function updateCartSummary() {
    const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const delivery = subtotal > 500 ? 0 : 40;
    let discount = 0;

    if (appliedOffer) {
        discount = Math.min(Math.round(subtotal * appliedOffer.discountPercent / 100), appliedOffer.maxDiscount || 9999);
    }

    const total = subtotal + delivery - discount;

    document.getElementById('summaryLines').innerHTML = `
        <div class="summary-line"><span>Subtotal</span><span>₹${subtotal}</span></div>
        <div class="summary-line"><span>Delivery</span><span>${delivery === 0 ? 'FREE' : '₹' + delivery}</span></div>
        ${subtotal < 500 ? '<div class="summary-line" style="font-size:0.75rem;color:var(--success)"><span>Add ₹' + (500 - subtotal) + ' more for free delivery</span></div>' : ''}
        ${discount > 0 ? '<div class="summary-line discount"><span>Discount (' + appliedOffer.code + ')</span><span>-₹' + discount + '</span></div>' : ''}
    `;
    document.getElementById('cartTotal').textContent = `₹${total}`;
}

// ═══════════════════════════════════════════
//  PLACE ORDER
// ═══════════════════════════════════════════

async function placeOrder() {
    if (!currentUser) { showToast('Please login to place an order', 'error'); showPage('auth'); return; }
    if (cart.length === 0) { showToast('Your cart is empty', 'error'); return; }
    if (!selectedAddress) { showToast('Please select a delivery address', 'error'); return; }

    const btn = document.getElementById('placeOrderBtn');
    btn.innerHTML = '<span>Placing order...</span>'; btn.disabled = true;

    try {
        const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
        const delivery = subtotal > 500 ? 0 : 40;
        let discount = 0;
        if (appliedOffer) {
            discount = Math.min(Math.round(subtotal * appliedOffer.discountPercent / 100), appliedOffer.maxDiscount || 9999);
        }
        const total = subtotal + delivery - discount;

        await db.collection('orders').add({
            customerId: currentUser.uid,
            customerName: customerData?.name || currentUser.displayName || 'Customer',
            customerEmail: currentUser.email,
            customerPhone: customerData?.phone || '',
            deliveryAddress: {
                label: selectedAddress.label,
                fullAddress: selectedAddress.fullAddress,
                city: selectedAddress.city,
                pincode: selectedAddress.pincode,
                landmark: selectedAddress.landmark || ''
            },
            items: cart.map(i => ({ productId: i.id, name: i.name, price: i.price, qty: i.qty })),
            subtotal,
            deliveryFee: delivery,
            discount,
            offerCode: appliedOffer ? appliedOffer.code : '',
            totalAmount: total,
            status: 'pending',
            timestamp: firebase.firestore.FieldValue.serverTimestamp()
        });

        cart = []; saveCart();
        appliedOffer = null; selectedAddress = null;
        showToast('Order placed successfully! 🎉', 'success');
        showPage('dashboard');
        switchDashTab('myorders');

    } catch (err) {
        showToast('Failed to place order: ' + err.message, 'error');
    } finally {
        btn.innerHTML = '<span>Place Order</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
        btn.disabled = false;
    }
}

// ═══════════════════════════════════════════
//  CUSTOMER DASHBOARD
// ═══════════════════════════════════════════

function switchDashTab(tab) {
    document.querySelectorAll('.dash-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.dash-panel').forEach(p => p.classList.remove('active'));
    document.getElementById(`dt${tab.charAt(0).toUpperCase() + tab.slice(1)}`).classList.add('active');
    document.getElementById(`dp-${tab}`).classList.add('active');

    if (tab === 'myorders') loadMyOrders();
    if (tab === 'addresses') renderAddresses();
}

async function loadDashboard() {
    if (!currentUser) { showPage('auth'); return; }

    // Refresh customer data
    try {
        const doc = await db.collection('customers').doc(currentUser.uid).get();
        if (doc.exists) customerData = doc.data();
    } catch (e) { }

    // Profile
    const name = customerData?.name || currentUser.displayName || 'User';
    document.getElementById('dashUserName').textContent = name;
    document.getElementById('profileAvatar').textContent = name.charAt(0).toUpperCase();
    document.getElementById('profileName').textContent = name;
    document.getElementById('profileEmail').textContent = currentUser.email;
    document.getElementById('profilePhone').textContent = customerData?.phone || 'Not set';
    document.getElementById('profileSince').textContent = customerData?.createdAt
        ? customerData.createdAt.toDate().toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' })
        : 'Recently';

    // Addresses
    renderAddresses();
}

// ─── Addresses ───

function renderAddresses() {
    const list = document.getElementById('addressList');
    const addresses = customerData?.addresses || [];

    if (addresses.length === 0) {
        list.innerHTML = '<div class="empty-state"><span class="empty-icon">📍</span><h3>No addresses yet</h3><p>Add your first delivery address above</p></div>';
        return;
    }

    list.innerHTML = addresses.map((a, i) => `
        <div class="address-card">
            <span class="address-card-label">${a.label}</span>
            <p>${a.fullAddress}</p>
            <p>${a.city}${a.landmark ? ' • Near ' + a.landmark : ''}</p>
            <p class="pincode">📮 ${a.pincode}</p>
            <div class="address-card-actions">
                <button class="btn btn-sm btn-outline" onclick="editAddress(${i})">✏️ Edit</button>
                <button class="btn btn-sm btn-danger" onclick="deleteAddress(${i})">🗑️</button>
            </div>
        </div>
    `).join('');
}

async function handleAddressSave(e) {
    e.preventDefault();
    if (!currentUser || !customerData) { showToast('Please login first', 'error'); return; }

    const idx = parseInt(document.getElementById('editAddressIdx').value);
    const address = {
        id: idx >= 0 ? customerData.addresses[idx].id : 'addr_' + Date.now(),
        label: document.getElementById('addrLabel').value,
        fullAddress: document.getElementById('addrFull').value.trim(),
        city: document.getElementById('addrCity').value.trim(),
        pincode: document.getElementById('addrPincode').value.trim(),
        landmark: document.getElementById('addrLandmark').value.trim()
    };

    const addresses = [...(customerData.addresses || [])];
    if (idx >= 0) { addresses[idx] = address; } else { addresses.push(address); }

    try {
        await db.collection('customers').doc(currentUser.uid).set({ addresses }, { merge: true });
        customerData.addresses = addresses;
        showToast(idx >= 0 ? 'Address updated!' : 'Address added!', 'success');
        resetAddressForm();
        renderAddresses();
    } catch (err) {
        showToast('Error saving address: ' + err.message, 'error');
    }
}

function editAddress(idx) {
    const a = customerData.addresses[idx];
    document.getElementById('editAddressIdx').value = idx;
    document.getElementById('addrLabel').value = a.label;
    document.getElementById('addrFull').value = a.fullAddress;
    document.getElementById('addrCity').value = a.city;
    document.getElementById('addrPincode').value = a.pincode;
    document.getElementById('addrLandmark').value = a.landmark || '';
    document.getElementById('addressFormTitle').textContent = 'Edit Address';
    document.querySelector('.address-form-card').scrollIntoView({ behavior: 'smooth' });
}

async function deleteAddress(idx) {
    if (!confirm('Delete this address?')) return;
    const addresses = [...customerData.addresses];
    addresses.splice(idx, 1);
    try {
        await db.collection('customers').doc(currentUser.uid).set({ addresses }, { merge: true });
        customerData.addresses = addresses;
        showToast('Address deleted', 'info');
        renderAddresses();
    } catch (err) {
        showToast('Error: ' + err.message, 'error');
    }
}

function resetAddressForm() {
    document.getElementById('addressForm').reset();
    document.getElementById('editAddressIdx').value = '-1';
    document.getElementById('addressFormTitle').textContent = 'Add New Address';
}

// ─── My Orders ───

async function loadMyOrders() {
    if (!currentUser) return;
    const list = document.getElementById('myOrdersList');
    list.innerHTML = '<div class="loading-spinner"><div class="spinner"></div><p>Loading orders...</p></div>';

    try {
        const snap = await db.collection('orders')
            .where('customerId', '==', currentUser.uid)
            .get();

        if (snap.empty) {
            list.innerHTML = '<div class="empty-state"><span class="empty-icon">📋</span><h3>No orders yet</h3><p>Your order history will appear here</p><button class="btn btn-primary" onclick="showPage(\'menu\')">Start Ordering</button></div>';
            return;
        }

        // Sort client-side (newest first)
        const orders = [];
        snap.forEach(doc => orders.push({ id: doc.id, ...doc.data() }));
        orders.sort((a, b) => (b.timestamp?.toMillis?.() || 0) - (a.timestamp?.toMillis?.() || 0));

        list.innerHTML = '';
        let idx = 0;
        orders.forEach(o => {
            const date = o.timestamp ? o.timestamp.toDate().toLocaleString('en-IN') : 'Processing...';
            const card = document.createElement('div');
            card.className = 'order-card';
            card.style.animationDelay = `${idx * 0.08}s`;
            card.innerHTML = `
                <div class="order-card-header">
                    <div>
                        <span class="order-id">Order #${o.id.slice(-6).toUpperCase()}</span>
                        <span class="order-date"> · ${date}</span>
                    </div>
                    <span class="order-status status-${o.status}">${formatStatus(o.status)}</span>
                </div>
                <div class="order-card-body">
                    ${o.deliveryAddress ? `<div class="order-customer-info"><p>📍 ${o.deliveryAddress.fullAddress}, ${o.deliveryAddress.city} - ${o.deliveryAddress.pincode}</p></div>` : ''}
                    <div class="order-items-list">
                        ${getItemsArray(o.items).map(i => `<div class="order-item-row"><span>${i.name} × ${i.qty}</span><span>₹${i.price * i.qty}</span></div>`).join('')}
                    </div>
                    ${o.discount > 0 ? `<div class="order-item-row" style="color:var(--success)"><span>Discount (${o.offerCode})</span><span>-₹${o.discount}</span></div>` : ''}
                    <div class="order-total-row"><span>Total</span><span>₹${o.totalAmount}</span></div>
                </div>`;
            list.appendChild(card);
            idx++;
        });
    } catch (err) {
        list.innerHTML = `<div class="empty-state"><span class="empty-icon">⚠️</span><h3>Error</h3><p>${err.message}</p></div>`;
    }
}

function formatStatus(s) {
    const map = { pending: 'Pending', confirmed: 'Confirmed', preparing: 'Preparing', out_for_delivery: 'Out for Delivery', delivered: 'Delivered', cancelled: 'Cancelled' };
    return map[s] || s;
}

function getItemsArray(items) {
    if (Array.isArray(items)) return items;
    if (items && typeof items === 'object') return Object.values(items);
    return [];
}

// ═══════════════════════════════════════════
//  POPULAR DISHES (most ordered)
// ═══════════════════════════════════════════

async function loadPopularDishes() {
    const grid = document.getElementById('previewGrid');

    try {
        // Get all visible products (public read — always works)
        const prodSnap = await db.collection('seller').get();
        const products = {};
        prodSnap.forEach(doc => {
            const d = doc.data();
            if (d.isVisible !== false && d.name) {
                products[doc.id] = { id: doc.id, ...d, orderCount: 0 };
            }
        });

        // Try counting orders (may fail if not logged in — that's ok)
        try {
            const orderSnap = await db.collection('orders').get();
            orderSnap.forEach(doc => {
                const items = getItemsArray(doc.data().items);
                items.forEach(item => {
                    if (item.productId && products[item.productId]) {
                        products[item.productId].orderCount += (item.qty || 1);
                    } else if (item.name) {
                        const match = Object.values(products).find(p => p.name === item.name);
                        if (match) match.orderCount += (item.qty || 1);
                    }
                });
            });
        } catch (e) {
            // Orders not accessible (not logged in or no permission) — just show products without counts
            console.log('Orders not accessible for popular count, showing products without order data');
        }

        // Sort by order count, take top 3
        let popular = Object.values(products).sort((a, b) => b.orderCount - a.orderCount).slice(0, 3);

        if (popular.length === 0) {
            grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1"><span class="empty-icon">🍽️</span><h3>Menu coming soon!</h3><p>Our chef is preparing the menu</p></div>';
            return;
        }

        grid.innerHTML = popular.map((p, i) => `
            <div class="preview-card" onclick="showPage('menu')" style="cursor:pointer;animation-delay:${i * 0.12}s">
                <div class="preview-img-wrap">
                    <img src="${p.image}" alt="${p.name}" loading="lazy" onerror="this.src='https://placehold.co/400x220/1a1a35/ff6b35?text=${encodeURIComponent(p.name)}'">
                    ${p.orderCount > 0 ? `<span class="popular-badge">🔥 ${p.orderCount}+ ordered</span>` : ''}
                </div>
                <div class="preview-info">
                    <h3>${p.name}</h3>
                    <p>${p.description || 'Delicious traditional dish'}</p>
                    <span class="preview-price">₹${p.price}</span>
                </div>
            </div>
        `).join('');

    } catch (err) {
        console.error('Popular dishes error:', err);
        grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1"><span class="empty-icon">🍽️</span><h3>Menu coming soon!</h3><p>Add products from Seller Panel</p></div>';
    }
}

// ═══════════════════════════════════════════
//  LANDING OFFERS
// ═══════════════════════════════════════════

async function loadLandingOffers() {
    try {
        const snap = await db.collection('offers').where('isActive', '==', true).get();
        const section = document.getElementById('offersSection');
        const grid = document.getElementById('landingOffers');
        if (snap.empty) { section.style.display = 'none'; return; }

        section.style.display = 'block';
        grid.innerHTML = '';
        snap.forEach(doc => {
            const o = doc.data();
            grid.innerHTML += `
                <div class="offer-card">
                    <h4>${o.title}</h4>
                    <p class="offer-desc">${o.description}</p>
                    <span class="offer-code-badge">${o.code}</span>
                    <p class="offer-details">${o.discountPercent}% off · Max ₹${o.maxDiscount} · Min order ₹${o.minOrder}</p>
                </div>`;
        });
    } catch (e) {
        document.getElementById('offersSection').style.display = 'none';
    }
}

// ═══════════════════════════════════════════
//  SELLER PANEL
// ═══════════════════════════════════════════

function switchSellerTab(tab) {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.admin-panel').forEach(p => p.classList.remove('active'));
    document.getElementById(`st${tab.charAt(0).toUpperCase() + tab.slice(1)}`).classList.add('active');
    document.getElementById(`sp-${tab}`).classList.add('active');

    if (tab === 'products') loadSellerProducts();
    if (tab === 'offers') loadSellerOffers();
    if (tab === 'allorders') loadSellerOrders();
}

// ─── Seller Products ───

async function loadSellerProducts() {
    const list = document.getElementById('sellerProductsList');
    list.innerHTML = '<div class="loading-spinner"><div class="spinner"></div><p>Loading...</p></div>';

    try {
        const snap = await db.collection('seller').get();
        allProducts = [];
        snap.forEach(doc => allProducts.push({ id: doc.id, ...doc.data() }));
        allProducts.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

        if (allProducts.length === 0) {
            list.innerHTML = '<div class="empty-state"><span class="empty-icon">📦</span><h3>No products yet</h3><p>Add your first product above</p></div>';
            return;
        }

        list.innerHTML = allProducts.map(p => {
            const hidden = p.isVisible === false;
            return `
            <div class="admin-product-card ${hidden ? 'hidden-product' : ''}">
                <img src="${p.image}" alt="${p.name}" onerror="this.src='https://placehold.co/70x70/1a1a35/ff6b35?text=${encodeURIComponent(p.name)}'">
                <div class="admin-product-info">
                    <h4>${p.name}</h4>
                    <span class="admin-price">₹${p.price} · ${p.category || 'Uncategorized'}</span>
                    <span class="visibility-tag">${hidden ? '🚫 Hidden' : '✅ Visible'} · ${p.isAvailable === false ? '⏸️ Unavailable' : '🟢 Available'}</span>
                </div>
                <div class="admin-product-actions">
                    <button class="btn-icon" onclick="editProduct('${p.id}')" title="Edit">✏️</button>
                    <button class="btn-icon" onclick="toggleProductVisibility('${p.id}', ${!hidden})" title="${hidden ? 'Show' : 'Hide'}">${hidden ? '👁️' : '🙈'}</button>
                    <button class="btn-icon" onclick="deleteProduct('${p.id}','${p.name}')" title="Delete" style="color:var(--danger)">🗑️</button>
                </div>
            </div>`;
        }).join('');
    } catch (err) {
        list.innerHTML = `<div class="empty-state"><span class="empty-icon">⚠️</span><h3>Error</h3><p>${err.message}</p></div>`;
    }
}

async function handleProductSubmit(e) {
    e.preventDefault();
    const editId = document.getElementById('editProductId').value;

    // Use uploaded image URL or pasted URL
    const uploadedUrl = document.getElementById('productImageFinal').value;
    const pastedUrl = document.getElementById('productImage').value.trim();
    const imageUrl = uploadedUrl || pastedUrl;

    if (!imageUrl) {
        showToast('Please upload an image or paste an image URL', 'error');
        return;
    }

    const data = {
        name: document.getElementById('productName').value.trim(),
        price: Number(document.getElementById('productPrice').value),
        image: imageUrl,
        description: document.getElementById('productDesc').value.trim(),
        category: document.getElementById('productCategory').value,
        isVisible: document.getElementById('productVisible').value === 'true',
        isAvailable: true,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    try {
        if (editId) {
            await db.collection('seller').doc(editId).update(data);
            showToast('Product updated!', 'success');
        } else {
            data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            await db.collection('seller').add(data);
            showToast('Product added!', 'success');
        }
        resetProductForm(); loadSellerProducts();
    } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

async function editProduct(id) {
    try {
        const doc = await db.collection('seller').doc(id).get();
        if (!doc.exists) return;
        const p = doc.data();
        document.getElementById('editProductId').value = id;
        document.getElementById('productName').value = p.name || '';
        document.getElementById('productPrice').value = p.price || '';
        document.getElementById('productImage').value = p.image || '';
        document.getElementById('productDesc').value = p.description || '';
        document.getElementById('productCategory').value = p.category || '';
        document.getElementById('productVisible').value = p.isVisible === false ? 'false' : 'true';
        document.getElementById('productFormTitle').textContent = 'Edit Product';
        previewProductImage(p.image || '');
        document.querySelector('#sp-products .admin-form-card').scrollIntoView({ behavior: 'smooth' });
    } catch (err) { showToast('Error loading product', 'error'); }
}

async function toggleProductVisibility(id, makeVisible) {
    try {
        await db.collection('seller').doc(id).update({ isVisible: makeVisible });
        showToast(makeVisible ? 'Product is now visible' : 'Product hidden from menu', 'info');
        loadSellerProducts();
    } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

async function deleteProduct(id, name) {
    if (!confirm(`Delete "${name}"?`)) return;
    try {
        await db.collection('seller').doc(id).delete();
        showToast(`"${name}" deleted`, 'info');
        loadSellerProducts();
    } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

function resetProductForm() {
    document.getElementById('productForm').reset();
    document.getElementById('editProductId').value = '';
    document.getElementById('productImageFinal').value = '';
    document.getElementById('productFormTitle').textContent = 'Add New Product';
    document.getElementById('productImgPreview').style.display = 'none';
    document.getElementById('uploadProgress').style.display = 'none';
}

function previewProductImage(url) {
    const wrap = document.getElementById('productImgPreview');
    const img = document.getElementById('productImgPreviewImg');
    if (url && url.startsWith('http')) {
        img.src = url;
        img.onerror = () => { wrap.style.display = 'none'; };
        img.onload = () => { wrap.style.display = 'block'; };
    } else {
        wrap.style.display = 'none';
    }
}

async function handleImageUpload(input) {
    const file = input.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        showToast('Please select an image file', 'error');
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        showToast('Image must be under 5MB', 'error');
        return;
    }

    const progressEl = document.getElementById('uploadProgress');
    const fillEl = document.getElementById('uploadFill');
    const textEl = document.getElementById('uploadText');
    progressEl.style.display = 'flex';
    fillEl.style.width = '30%';
    textEl.textContent = 'Compressing...';

    try {
        const dataUrl = await compressImage(file, 600, 0.6);
        fillEl.style.width = '100%';
        textEl.textContent = '✅ Ready!';
        document.getElementById('productImageFinal').value = dataUrl;
        document.getElementById('productImage').value = '';
        previewProductImage(dataUrl);
        showToast('Image loaded!', 'success');
    } catch (err) {
        progressEl.style.display = 'none';
        showToast('Error processing image: ' + err.message, 'error');
    }
}

function compressImage(file, maxSize, quality) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let w = img.width, h = img.height;
                if (w > maxSize || h > maxSize) {
                    if (w > h) { h = Math.round(h * maxSize / w); w = maxSize; }
                    else { w = Math.round(w * maxSize / h); h = maxSize; }
                }
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.onerror = () => reject(new Error('Invalid image'));
            img.src = e.target.result;
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
    });
}

// ─── Seller Offers ───

async function loadSellerOffers() {
    const list = document.getElementById('sellerOffersList');
    list.innerHTML = '<div class="loading-spinner"><div class="spinner"></div><p>Loading...</p></div>';

    try {
        const snap = await db.collection('offers').get();
        if (snap.empty) {
            list.innerHTML = '<div class="empty-state"><span class="empty-icon">🎉</span><h3>No offers yet</h3><p>Create your first offer above</p></div>';
            return;
        }
        list.innerHTML = '';
        snap.forEach(doc => {
            const o = doc.data();
            list.innerHTML += `
                <div class="offer-card">
                    <h4>${o.title} ${o.isActive ? '' : '<span style="color:var(--danger);font-size:0.75rem">(Inactive)</span>'}</h4>
                    <p class="offer-desc">${o.description}</p>
                    <span class="offer-code-badge">${o.code}</span>
                    <p class="offer-details">${o.discountPercent}% off · Max ₹${o.maxDiscount} · Min order ₹${o.minOrder}</p>
                    <div class="offer-actions">
                        <button class="btn btn-sm btn-outline" onclick="editOffer('${doc.id}')">✏️ Edit</button>
                        <button class="btn btn-sm ${o.isActive ? 'btn-danger' : 'btn-success'}" onclick="toggleOfferStatus('${doc.id}', ${!o.isActive})">${o.isActive ? 'Deactivate' : 'Activate'}</button>
                        <button class="btn btn-sm btn-danger" onclick="deleteOffer('${doc.id}')">🗑️</button>
                    </div>
                </div>`;
        });
    } catch (err) {
        list.innerHTML = `<div class="empty-state"><span class="empty-icon">⚠️</span><h3>Error</h3><p>${err.message}</p></div>`;
    }
}

async function handleOfferSubmit(e) {
    e.preventDefault();
    const editId = document.getElementById('editOfferId').value;
    const data = {
        title: document.getElementById('offerTitle').value.trim(),
        code: document.getElementById('offerCode').value.trim().toUpperCase(),
        description: document.getElementById('offerDesc').value.trim(),
        discountPercent: Number(document.getElementById('offerPercent').value),
        maxDiscount: Number(document.getElementById('offerMaxDiscount').value),
        minOrder: Number(document.getElementById('offerMinOrder').value),
        isActive: document.getElementById('offerActive').value === 'true',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    try {
        if (editId) {
            await db.collection('offers').doc(editId).update(data);
            showToast('Offer updated!', 'success');
        } else {
            data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            await db.collection('offers').add(data);
            showToast('Offer created!', 'success');
        }
        resetOfferForm(); loadSellerOffers();
    } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

async function editOffer(id) {
    try {
        const doc = await db.collection('offers').doc(id).get();
        if (!doc.exists) return;
        const o = doc.data();
        document.getElementById('editOfferId').value = id;
        document.getElementById('offerTitle').value = o.title || '';
        document.getElementById('offerCode').value = o.code || '';
        document.getElementById('offerDesc').value = o.description || '';
        document.getElementById('offerPercent').value = o.discountPercent || '';
        document.getElementById('offerMaxDiscount').value = o.maxDiscount || '';
        document.getElementById('offerMinOrder').value = o.minOrder || '';
        document.getElementById('offerActive').value = o.isActive ? 'true' : 'false';
        document.getElementById('offerFormTitle').textContent = 'Edit Offer';
        document.querySelector('#sp-offers .admin-form-card').scrollIntoView({ behavior: 'smooth' });
    } catch (err) { showToast('Error loading offer', 'error'); }
}

async function toggleOfferStatus(id, makeActive) {
    try {
        await db.collection('offers').doc(id).update({ isActive: makeActive });
        showToast(makeActive ? 'Offer activated' : 'Offer deactivated', 'info');
        loadSellerOffers();
    } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

async function deleteOffer(id) {
    if (!confirm('Delete this offer?')) return;
    try {
        await db.collection('offers').doc(id).delete();
        showToast('Offer deleted', 'info');
        loadSellerOffers();
    } catch (err) { showToast('Error: ' + err.message, 'error'); }
}

function resetOfferForm() {
    document.getElementById('offerForm').reset();
    document.getElementById('editOfferId').value = '';
    document.getElementById('offerFormTitle').textContent = 'Create New Offer';
}

// ─── Seller Orders (with full customer info) ───

async function loadSellerOrders() {
    const list = document.getElementById('sellerOrdersList');
    list.innerHTML = '<div class="loading-spinner"><div class="spinner"></div><p>Loading orders...</p></div>';

    try {
        const snap = await db.collection('orders').orderBy('timestamp', 'desc').get();
        if (snap.empty) {
            list.innerHTML = '<div class="empty-state"><span class="empty-icon">📦</span><h3>No orders yet</h3></div>';
            return;
        }

        list.innerHTML = '';
        snap.forEach(doc => {
            const o = doc.data();
            const date = o.timestamp ? o.timestamp.toDate().toLocaleString('en-IN') : 'Processing...';
            const addr = o.deliveryAddress || {};

            list.innerHTML += `
                <div class="order-card" style="opacity:1">
                    <div class="order-card-header">
                        <div>
                            <span class="order-id">Order #${doc.id.slice(-6).toUpperCase()}</span>
                            <span class="order-date"> · ${date}</span>
                        </div>
                        <div style="display:flex;align-items:center;gap:10px">
                            <span class="order-status status-${o.status}">${formatStatus(o.status)}</span>
                            <select class="status-select" onchange="updateOrderStatus('${doc.id}', this.value)">
                                <option value="pending" ${o.status === 'pending' ? 'selected' : ''}>Pending</option>
                                <option value="confirmed" ${o.status === 'confirmed' ? 'selected' : ''}>Confirmed</option>
                                <option value="preparing" ${o.status === 'preparing' ? 'selected' : ''}>Preparing</option>
                                <option value="out_for_delivery" ${o.status === 'out_for_delivery' ? 'selected' : ''}>Out for Delivery</option>
                                <option value="delivered" ${o.status === 'delivered' ? 'selected' : ''}>Delivered</option>
                                <option value="cancelled" ${o.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
                            </select>
                        </div>
                    </div>
                    <div class="order-card-body">
                        <div class="order-customer-info">
                            <p><strong>👤 ${o.customerName || 'Unknown'}</strong></p>
                            <p>📧 ${o.customerEmail || '—'} · 📞 ${o.customerPhone || '—'}</p>
                            ${addr.fullAddress ? `<p>📍 ${addr.fullAddress}, ${addr.city} - ${addr.pincode}${addr.landmark ? ' (Near ' + addr.landmark + ')' : ''}</p>` : ''}
                        </div>
                        <div class="order-items-list">
                            ${getItemsArray(o.items).map(i => `<div class="order-item-row"><span>${i.name} × ${i.qty}</span><span>₹${i.price * i.qty}</span></div>`).join('')}
                        </div>
                        ${o.discount > 0 ? `<div class="order-item-row" style="color:var(--success)"><span>Discount (${o.offerCode})</span><span>-₹${o.discount}</span></div>` : ''}
                        <div class="order-total-row"><span>Total</span><span>₹${o.totalAmount}</span></div>
                    </div>
                </div>`;
        });
    } catch (err) {
        list.innerHTML = `<div class="empty-state"><span class="empty-icon">⚠️</span><h3>Error</h3><p>${err.message}</p></div>`;
    }
}

async function updateOrderStatus(orderId, newStatus) {
    try {
        await db.collection('orders').doc(orderId).update({
            status: newStatus,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        showToast(`Order status → "${formatStatus(newStatus)}"`, 'success');
        loadSellerOrders();
    } catch (err) {
        showToast('Error: ' + err.message, 'error');
    }
}

// ═══════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════
updateCartBadge();
