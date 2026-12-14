import React, { lazy, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from './api.js';
import LocationFields from './LocationFields.jsx';
import Modal from './Modal.jsx';
import NotificationBell from './NotificationBell.jsx';
import { ProductReviews, RatingSummary, ReviewForm } from './Reviews.jsx';
import LazyView from './LazyView.jsx';
import PhilippineSun from './PhilippineSun';
import { groupMessageThreads } from './messageThreads.js';
import { clearLegacyCart, mergeCarts, readCart, saveCart } from './cartStorage.js';
import { estimatedArrival, isSamePlaceName, placeSearchNames } from './orderUtils.js';
import { normalizeRegionSearchText } from './searchUtils.js';
import ProductPage from './ProductPage.jsx';
import { FALLBACK_IMAGE, formatPeso, formatProductLocation } from './productDisplay.js';
import { productHash, productIdFromHash } from './productPage.js';
import { useProductRoute } from './useProductRoute.js';
import { completeGmailAddress, getGmailSuffixSuggestion, isValidEmail, isValidPhilippinePhone, validateDeliveryAddress } from './addressUtils.js';

const geocodeCache = new Map();
const NO_REGION_DATA = { regions: [], coordinates: [] };
const NO_SELLER_LOCATION = { province: '', city: '', barangay: '' };
const formatDeliveryAddress = (address) => [
  address.address,
  address.province,
  address.city,
  address.barangay ? `Brgy. ${address.barangay}` : ''
].filter(Boolean).join(', ');
const ORDER_STATUS_LABELS = {
  pending: 'Pending',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled'
};

const ORDER_STATUS_VALUES = {
  'Awaiting payment': 'pending',
  'Payment failed': 'cancelled',
  Pending: 'pending',
  Processing: 'processing',
  Shipped: 'shipped',
  Delivered: 'delivered',
  Cancelled: 'cancelled'
};

const PAYMENT_METHOD_LABELS = {
  cod: 'Cash on Delivery (COD)',
  gcash: 'GCash',
  card: 'Card'
};

const mapApiOrder = (order, customerEmail = '', customerName = '') => {
  const address = order.deliveryAddress || {};
  const date = order.createdAt ? new Date(order.createdAt) : new Date();
  const products = (order.items || []).map((item) => ({
    id: item.productId,
    name: item.name,
    maker: item.maker,
    price: item.unitPrice,
    quantity: item.quantity
  }));
  return {
    apiId: order.id,
    id: order.orderNumber || order.id,
    customerUserId: order.customerUserId || '',
    customer: customerName || address.name || 'Customer',
    customerEmail,
    region: [address.province, address.city, address.barangay ? `Brgy. ${address.barangay}` : ''].filter(Boolean).join(', '),
    total: order.total,
    items: products.reduce((sum, item) => sum + item.quantity, 0),
    status: ORDER_STATUS_LABELS[order.status] || order.status,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt || '',
    subtotal: order.subtotal,
    shippingFee: order.shippingFee,
    date: Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }).format(date),
    payment: PAYMENT_METHOD_LABELS[order.paymentMethod] || 'Not selected',
    paymentMethod: PAYMENT_METHOD_LABELS[order.paymentMethod] || 'Not selected',
    products,
    deliveryAddress: address,
    totalAmount: order.total
  };
};

const AboutPage = lazy(() => import('./AboutPage.jsx'));
const AdminDashboard = lazy(() => import('./AdminDashboard.jsx'));
const SellerDashboard = lazy(() => import('./SellerDashboard.jsx'));

const mapCatalogProduct = (product) => ({
  ...product,
  maker: product.maker || 'Independent MSME',
  image: product.image || FALLBACK_IMAGE,
  rating: product.rating || 0,
  reviewCount: product.reviewCount || 0
});

const mapAdminProduct = (product) => ({
  ...mapCatalogProduct(product),
  id: String(product.id),
  status: ({ active: 'Verified', pending: 'Pending', suspended: 'Unverified' })[product.status] || product.status
});

const mapAdminSeller = (seller, products) => ({
  id: seller.id,
  name: seller.name,
  storeName: seller.store_name,
  phone: seller.phone,
  businessName: seller.business_name,
  email: seller.email,
  region: seller.region || '',
  island: seller.island || '',
  province: seller.province,
  city: seller.city || '',
  barangay: seller.barangay || '',
  documents: seller.documents || [],
  products: products.filter((product) => product.seller_user_id === seller.id).length,
  sales: 0,
  status: ({ approved: 'Verified', pending: 'Pending', rejected: 'Unverified' })[seller.status] || seller.status
});

const isOrderTrackable = (order) => order.status !== 'Cancelled' && ['demo', 'paid'].includes(order.paymentStatus);

const NO_ACTIVE_ORDER = {
  orderId: '',
  totalAmount: 0,
  products: [],
  deliveryAddress: null,
  paymentMethod: 'Not applicable'
};

function App() {
  const [view, setView] = useState(() => (productIdFromHash(window.location.hash) ? 'product' : 'shop'));
  const { productId, rememberShopPosition, closeProduct } = useProductRoute(view, setView);
  const [scrollToProducts, setScrollToProducts] = useState(false);
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [adminLoginError, setAdminLoginError] = useState('');
  const [registeredCustomers, setRegisteredCustomers] = useState([]);
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [catalogStatus, setCatalogStatus] = useState('loading');
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [regionData, setRegionData] = useState(NO_REGION_DATA);
  const [apiError, setApiError] = useState('');
  const [shippingFeeRate, setShippingFeeRate] = useState(120);
  const [adminProducts, setAdminProducts] = useState([]);
  const [adminSellers, setAdminSellers] = useState([]);
  const [adminStats, setAdminStats] = useState({});
  const [adminSupportMessages, setAdminSupportMessages] = useState([]);
  const [customerSellerMessages, setCustomerSellerMessages] = useState([]);
  const [customerSupportMessages, setCustomerSupportMessages] = useState([]);
  const [customerMessageTab, setCustomerMessageTab] = useState('sellers');
  const [customerMessageReplyDrafts, setCustomerMessageReplyDrafts] = useState({});
  const [customerMessagesLoading, setCustomerMessagesLoading] = useState(false);
  const [customerMessageError, setCustomerMessageError] = useState('');
  const [sendingCustomerReply, setSendingCustomerReply] = useState('');
  const [supportSubject, setSupportSubject] = useState('');
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState('ALL');
  const [island, setIsland] = useState('ALL');
  const [sortBy, setSortBy] = useState('featured');
  const [regionMenuOpen, setRegionMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState(() => readCart(''));
  const [selectedCartIds, setSelectedCartIds] = useState([]);
  const [modal, setModal] = useState('');
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [sellerContactProduct, setSellerContactProduct] = useState(null);
  const [sellerInquiryMessage, setSellerInquiryMessage] = useState('');
  const [sellerInquiryError, setSellerInquiryError] = useState('');
  const [sellerInquirySending, setSellerInquirySending] = useState(false);
  const [toasts, setToasts] = useState([]);
  const guestUser = {
    isLoggedIn: false,
    name: 'Account',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    address: '',
    city: 'Cebu City',
    province: 'Cebu',
    addresses: [],
    paymentMethod: 'Not applicable',
    deliveryNotes: ''
  };
  const [currentUser, setCurrentUser] = useState(guestUser);
  const [profileDraft, setProfileDraft] = useState(guestUser);
  const [profileEdit, setProfileEdit] = useState(false);
  const [customerProfileTab, setCustomerProfileTab] = useState('profile');
  const [profilePhotoFile, setProfilePhotoFile] = useState(null);
  const [profilePhotoPreview, setProfilePhotoPreview] = useState('');
  const [addressFormOpen, setAddressFormOpen] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState(null);
  const [addressDraft, setAddressDraft] = useState({ label: '', name: '', phone: '', email: '', address: '', barangay: '', city: '', province: '', isDefault: false });
  const [addressBookError, setAddressBookError] = useState('');
  const [authTab, setAuthTab] = useState('login');
  const [authRole, setAuthRole] = useState('customer');
  const [authLoginRole, setAuthLoginRole] = useState('customer');
  const [sellerRegistrationLocation, setSellerRegistrationLocation] = useState(NO_SELLER_LOCATION);
  const [authError, setAuthError] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const [resetStep, setResetStep] = useState('request');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetPasswordConfirmation, setResetPasswordConfirmation] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [activeOrder, setActiveOrder] = useState(NO_ACTIVE_ORDER);
  const [marketplaceOrders, setMarketplaceOrders] = useState([]);
  const [productStock, setProductStock] = useState({});
  const [trackInputId, setTrackInputId] = useState('');
  const [trackingMapMessage, setTrackingMapMessage] = useState('Finding the regional hub and delivery area...');
  const [sellerContactReturn, setSellerContactReturn] = useState('');
  const [supportReturnModal, setSupportReturnModal] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportError, setSupportError] = useState('');
  const [supportSending, setSupportSending] = useState(false);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentMethodPreference, setPaymentMethodPreference] = useState('cod');
  const [checkoutAddressError, setCheckoutAddressError] = useState('');
  // null until the signed-in customer's own reviews have loaded.
  const [myReviews, setMyReviews] = useState(null);
  const [myReviewsError, setMyReviewsError] = useState('');
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewsProduct, setReviewsProduct] = useState(null);
  const [checkoutAddress, setCheckoutAddress] = useState({
    name: 'Maria Clara Santos',
    phone: '+63 917 889 2341',
    email: 'maria.clara@example.com',
    address: 'Unit 402 Solinea Tower, Cebu Business Park, Mabolo',
    barangay: '',
    city: 'Cebu City',
    province: 'Cebu'
  });
  const [checkoutDeliveryNotes, setCheckoutDeliveryNotes] = useState(guestUser.deliveryNotes);
  const [selectedCheckoutAddressId, setSelectedCheckoutAddressId] = useState('new');
  const [editingCheckoutAddressId, setEditingCheckoutAddressId] = useState(null);
  const [saveCheckoutAddress, setSaveCheckoutAddress] = useState(false);
  const [makeCheckoutAddressDefault, setMakeCheckoutAddressDefault] = useState(false);
  const regionMenuRef = useRef(null);
  const productsSectionRef = useRef(null);
  const trackingMapRef = useRef(null);
  const trackingMapInstanceRef = useRef(null);
  const [leaflet, setLeaflet] = useState(null);
  const toastTimers = useRef(new Set());

  const inventoryProducts = useMemo(() => catalogProducts.map((product) => ({
    ...product,
    stock: productStock[product.id] ?? product.stock ?? 20
  })), [catalogProducts, productStock]);

  const filteredProducts = useMemo(() => {
    const normalizedQuery = normalizeRegionSearchText(query.trim());
    const filtered = inventoryProducts.filter((product) => {
      const matchesRegion = region === 'ALL' || product.region === region;
      const matchesIsland = island === 'ALL' || product.island === island;
      const regionName = regionData.regions.find(({ code }) => code === product.region)?.name;
      const searchableText = normalizeRegionSearchText([product.name, product.maker, product.province, product.city, product.barangay, product.region, regionName, product.badge]
        .join(' ')
      );
      return matchesRegion && matchesIsland && (!normalizedQuery || searchableText.includes(normalizedQuery));
    });

    if (sortBy === 'price-low') return filtered.sort((a, b) => a.price - b.price);
    if (sortBy === 'price-high') return filtered.sort((a, b) => b.price - a.price);
    if (sortBy === 'rating') {
      // Unreviewed products score 0 and so come last.
      return filtered.sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount || a.name.localeCompare(b.name));
    }
    return filtered;
  }, [inventoryProducts, query, region, island, sortBy, regionData.regions]);

  const regions = regionData.regions;
  const islandGroups = useMemo(
    () => [...new Set(regions.map((item) => item.island))]
      .map((name) => ({ name, regions: regions.filter((item) => item.island === name) })),
    [regions]
  );
  const catalogById = useMemo(
    () => new Map(catalogProducts.map((product) => [String(product.id), product])),
    [catalogProducts]
  );
  // A saved basket can hold a photo address that no longer exists.
  const photoFor = (item) => catalogById.get(String(item.id))?.image || item.image || FALLBACK_IMAGE;

  const customerSellerThreads = useMemo(
    () => groupMessageThreads(customerSellerMessages, 'customer'),
    [customerSellerMessages]
  );
  const customerSupportThreads = useMemo(
    () => groupMessageThreads(customerSupportMessages, 'customer'),
    [customerSupportMessages]
  );
  const customerUnreadCount = [...customerSellerThreads, ...customerSupportThreads]
    .reduce((count, thread) => count + thread.unreadCount, 0);

  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const selectedCartItems = cart.filter((item) => selectedCartIds.includes(item.id));
  const selectedItemCount = selectedCartItems.reduce((sum, item) => sum + item.quantity, 0);
  const switchCartToUser = (userId) => {
    const guestCart = readCart('');
    const nextCart = userId ? mergeCarts(readCart(userId), guestCart) : guestCart;
    if (userId) {
      saveCart('', []);
      clearLegacyCart();
    }
    setCart(nextCart);
    setSelectedCartIds(nextCart.map((item) => item.id));
  };
  const subtotal = selectedCartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const activeTrackedOrder = marketplaceOrders.find((order) => order.id === activeOrder.orderId);
  const trackingStatus = activeTrackedOrder?.status || activeOrder.status || 'Pending';
  const hasTrackedOrder = Boolean(activeOrder.orderId);
  const completedTrackingSteps = hasTrackedOrder
    ? { Pending: 1, Processing: 2, Shipped: 3, Delivered: 4, Cancelled: 0 }[trackingStatus] ?? 1
    : 0;
  const arrivalEstimate = estimatedArrival(activeTrackedOrder?.createdAt, trackingStatus);
  // Order items record only what was bought; seller and location details come from the catalog.
  const activeOrderProducts = useMemo(() => (activeOrder.products || []).map((item) => {
    const listing = catalogProducts.find((product) => String(product.id) === String(item.id));
    return { ...listing, ...item, maker: item.maker || listing?.maker || 'Independent MSME' };
  }), [activeOrder.products, catalogProducts]);
  const originProvince = activeOrderProducts[0]?.province;
  const shipping = selectedCartItems.length === 0 ? 0 : shippingFeeRate;
  const total = subtotal + shipping;
  const shelfTitle = region !== 'ALL'
    ? `${region} Delicacy Shelf`
    : island !== 'ALL'
      ? `${island} Delicacy Collection`
      : 'All Regional Delicacies';
  const shelfSubtitle = region !== 'ALL'
    ? `Authorized local specialty pasalubong sourced directly from registered ${region} MSMEs.`
    : island !== 'ALL'
      ? `Explore all regional hubs situated in the ${island} island archipelago.`
      : 'Showing authorized authentic pasalubong packaged fresh at origin hubs across the archipelago.';

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (regionMenuRef.current && !regionMenuRef.current.contains(event.target)) setRegionMenuOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setModal('');
        setCartOpen(false);
        setRegionMenuOpen(false);
        // A leftover #admin would stop the footer link from reopening the sign-in dialog.
        if (!adminAuthenticated && window.location.hash === '#admin') window.location.hash = '';
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    const handleHashChange = () => {
      if (window.location.hash === '#admin') {
        if (adminAuthenticated) {
          setModal('');
          setView('admin');
        } else {
          setView('shop');
          setModal('admin-login');
        }
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    handleHashChange();
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [adminAuthenticated]);

  useEffect(() => {
    const timers = toastTimers.current;
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    setProfileDraft(currentUser);
  }, [currentUser]);

  useEffect(() => {
    saveCart(currentUser.id, cart);
  }, [cart, currentUser.id]);

  useEffect(() => {
    if (view !== 'admin' || !adminAuthenticated) return undefined;
    let active = true;
    const refreshOrders = async () => {
      try {
        const payload = await apiRequest('/admin/orders');
        if (active) {
          setMarketplaceOrders((payload.orders || []).map((order) =>
            mapApiOrder(order, order.customerEmail, order.customerName)
          ));
          setApiError('');
        }
      } catch (error) {
        if (active) setApiError(error.message);
      }
    };
    const intervalId = window.setInterval(refreshOrders, 10_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [adminAuthenticated, view]);

  const showCatalog = (apiProducts) => {
    const products = apiProducts.map(mapCatalogProduct);
    setCatalogProducts(products);
    setProductStock(Object.fromEntries(products.map((product) => [product.id, product.stock])));
    setCatalogStatus('ready');
  };

  const refreshCatalog = async () => {
    const { products } = await apiRequest('/products');
    showCatalog(products);
  };

  useEffect(() => {
    let cancelled = false;
    setCatalogStatus('loading');
    Promise.all([apiRequest('/products'), apiRequest('/regions')])
      .then(([productPayload, regionPayload]) => {
        if (cancelled) return;
        setRegionData(regionPayload);
        showCatalog(productPayload.products);
      })
      .catch(() => {
        if (!cancelled) setCatalogStatus('error');
      });

    const loadStore = async () => {
      try {
        const [authPayload, storeConfig] = await Promise.all([
          apiRequest('/auth/me'),
          apiRequest('/store-config')
        ]);
        if (cancelled) return;
        setShippingFeeRate(storeConfig.shippingFee);

        const serverUser = authPayload.user;
        if (!serverUser) {
          setCurrentUser(guestUser);
          switchCartToUser('');
          setAdminAuthenticated(false);
          setMarketplaceOrders([]);
        } else {
          const user = { ...guestUser, ...serverUser, isLoggedIn: true, paymentMethod: 'Not applicable' };
          setCurrentUser(user);
          switchCartToUser(user.id);
          setProfileDraft(user);
          if (serverUser.role === 'seller') setView('seller');
          if (serverUser.role === 'admin') {
            // The console reports orders that arrive after it opens as new, so load them first.
            await refreshAdminData().finally(() => setAdminAuthenticated(true));
          } else {
            setAdminAuthenticated(false);
            const ordersPayload = await apiRequest(serverUser.role === 'seller' ? '/seller/orders' : '/orders');
            if (!cancelled) {
              setMarketplaceOrders((ordersPayload.orders || []).map((order) =>
                mapApiOrder(order, order.customerEmail || serverUser.email, order.customerName)
              ));
            }
          }
        }
        if (!cancelled) setApiError('');
      } catch (error) {
        if (!cancelled) setApiError(error.message);
      }
    };

    loadStore();
    return () => { cancelled = true; };
  }, [reloadAttempt]);

  useEffect(() => {
    if (view !== 'shop' || !scrollToProducts) return;

    productsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setScrollToProducts(false);
  }, [view, scrollToProducts]);

  useEffect(() => {
    if (view !== 'orders' || currentUser.role !== 'customer') return undefined;
    let active = true;
    apiRequest('/orders')
      .then(({ orders }) => {
        if (active) {
          setMarketplaceOrders((orders || []).map((order) => mapApiOrder(order, currentUser.email)));
          setApiError('');
        }
      })
      .catch((error) => {
        if (active) setApiError(error.message);
      });
    return () => { active = false; };
  }, [view, currentUser.email, currentUser.role]);

  useEffect(() => {
    if (view !== 'orders' || currentUser.role !== 'customer') return undefined;
    let active = true;
    apiRequest('/reviews/mine')
      .then(({ reviews }) => {
        if (!active) return;
        setMyReviews(reviews);
        setMyReviewsError('');
      })
      .catch((error) => {
        if (active) setMyReviewsError(error.message);
      });
    return () => { active = false; };
  }, [view, currentUser.id, currentUser.role]);

  useEffect(() => {
    if (!currentUser.isLoggedIn || currentUser.role !== 'customer') {
      setCustomerSellerMessages([]);
      setCustomerSupportMessages([]);
      return undefined;
    }
    let active = true;
    Promise.all([
      apiRequest('/customer/messages'),
      apiRequest('/customer/support/messages')
    ])
      .then(([sellerPayload, supportPayload]) => {
        if (!active) return;
        setCustomerSellerMessages(sellerPayload.messages || []);
        setCustomerSupportMessages(supportPayload.messages || []);
        setCustomerMessageError('');
      })
      .catch((error) => {
        if (active) setCustomerMessageError(error.message);
      });
    return () => { active = false; };
  }, [currentUser.id, currentUser.isLoggedIn, currentUser.role]);

  useEffect(() => {
    if (modal !== 'tracking' || leaflet) return undefined;
    let active = true;
    setTrackingMapMessage('Loading the map...');
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([library]) => {
        if (active) setLeaflet(library.default);
      })
      .catch(() => {
        if (active) setTrackingMapMessage('The map could not load. Check your internet connection, then reload the page.');
      });
    return () => { active = false; };
  }, [modal, leaflet]);

  useEffect(() => {
    if (modal !== 'tracking' || !leaflet || !trackingMapRef.current) return;

    const L = leaflet;
    let cancelled = false;
    let tileLoadFailed = false;
    const requestControllers = new Set();
    const map = L.map(trackingMapRef.current, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: true
    }).setView([12.8797, 121.774], 5);
    trackingMapInstanceRef.current = map;
    map.attributionControl.addAttribution('Geocoding &copy; <a href="https://open-meteo.com/">Open-Meteo</a>');

    const setMapMessage = (message) => {
      if (!cancelled && !tileLoadFailed) setTrackingMapMessage(message);
    };
    let usingFallbackTiles = false;
    const tileLayer = L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    }).addTo(map);
    const fallbackTileLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Tiles &copy; <a href="https://www.esri.com/">Esri</a>'
    });
    tileLayer.on('tileerror', () => {
      if (cancelled || usingFallbackTiles) return;
      usingFallbackTiles = true;
      tileLayer.remove();
      fallbackTileLayer.addTo(map);
    });
    fallbackTileLayer.on('tileerror', () => {
      tileLoadFailed = true;
      if (!cancelled) setTrackingMapMessage('Map tiles could not load. Check your internet connection; the approximate location markers may still be available.');
    });

    const originIcon = L.divIcon({
      className: '',
      html: '<div style="width:34px;height:34px;border:4px solid white;border-radius:50%;background:#2563eb;box-shadow:0 5px 16px rgba(15,23,42,.35);display:grid;place-items:center;color:white;font-size:12px;"><i class="fa-solid fa-store"></i></div>',
      iconSize: [34, 34],
      iconAnchor: [17, 17]
    });
    const destinationIcon = L.divIcon({
      className: '',
      html: '<div style="width:38px;height:38px;border:4px solid white;border-radius:50% 50% 50% 8px;transform:rotate(-45deg);background:#14b8a6;box-shadow:0 6px 18px rgba(15,23,42,.35);"></div>',
      iconSize: [38, 38],
      iconAnchor: [19, 38]
    });
    let originMarker = null;
    let destinationMarker = null;
    let routeLine = null;

    setTrackingMapMessage('Finding the regional hub and delivery area...');

    const hubCity = (province) => regionData.regions
      .flatMap((item) => item.provinces)
      .find((item) => item.name === province)?.hubCity;
    const savedCoordinates = (city, province) => {
      const entry = regionData.coordinates.find((item) => item.city === city && item.province === province);
      return entry ? [entry.latitude, entry.longitude] : null;
    };

    const geocodeArea = async (city, province) => {
      const lookupCity = city || hubCity(province);
      if (!lookupCity || !province) return null;
      const cacheKey = `${lookupCity}|${province}`.toLowerCase();
      if (geocodeCache.has(cacheKey)) return geocodeCache.get(cacheKey);

      const fetchCandidates = async (name) => {
        const params = new URLSearchParams({ name, count: '10', language: 'en', format: 'json' });
        const controller = new AbortController();
        requestControllers.add(controller);
        const timeoutId = window.setTimeout(() => controller.abort(), 4000);
        try {
          const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal: controller.signal });
          if (!response.ok) throw new Error(`Map lookup failed (${response.status}).`);
          const data = await response.json();
          return data.results || [];
        } finally {
          window.clearTimeout(timeoutId);
          requestControllers.delete(controller);
        }
      };

      const normalize = (value) => String(value || '').trim().toLowerCase();
      const normalizeProvince = (value) => {
        const normalized = normalize(value).replace(/^(province|municipality) of /, '');
        return normalized === 'national capital region' ? 'metro manila' : normalized;
      };

      let result = null;
      for (const name of placeSearchNames(lookupCity)) {
        const namedCandidates = (await fetchCandidates(name)).filter((candidate) =>
          candidate.country_code === 'PH' && isSamePlaceName(candidate.name, lookupCity)
        );
        result = namedCandidates.find((candidate) => {
          const administrativeAreas = [candidate.admin1, candidate.admin2, candidate.admin3, candidate.admin4];
          return administrativeAreas.some((area) => normalizeProvince(area) === normalizeProvince(province));
        }) || (namedCandidates.length === 1 ? namedCandidates[0] : null);
        if (result) break;
      }
      if (!result) return null;
      const coordinates = [Number(result.latitude), Number(result.longitude)];
      if (!coordinates.every(Number.isFinite)) return null;
      geocodeCache.set(cacheKey, coordinates);
      return coordinates;
    };

    const initializeMap = async () => {
      const destinationCity = activeOrder.deliveryAddress?.city;
      const destinationProvince = activeOrder.deliveryAddress?.province;
      let destination = savedCoordinates(destinationCity, destinationProvince);
      let origin = null;

      if (destination) {
        destinationMarker = L.marker(destination, { icon: destinationIcon })
          .addTo(map)
          .bindPopup(`Approximate delivery area: ${destinationCity}, ${destinationProvince}`);
        map.setView(destination, 10);
        setMapMessage(`Showing the approximate delivery area: ${destinationCity}, ${destinationProvince}.`);
      }

      if (!destination) {
        try {
          destination = await geocodeArea(destinationCity, destinationProvince);
          if (cancelled) return;
          if (destination) {
            destinationMarker = L.marker(destination, { icon: destinationIcon })
              .addTo(map)
              .bindPopup(`Approximate delivery area: ${destinationCity}, ${destinationProvince}`);
            map.setView(destination, 10);
          }
        } catch {
          if (cancelled) return;
        }
      }

      if (originProvince) {
        origin = savedCoordinates(hubCity(originProvince), originProvince);
        try {
          if (!origin) origin = await geocodeArea('', originProvince);
        } catch {
          origin = null;
        }
      }

      if (cancelled) return;
      if (origin) {
        originMarker = L.marker(origin, { icon: originIcon }).addTo(map).bindPopup(`Approximate regional hub: ${originProvince}`);
      }
      if (origin && destination) {
        routeLine = L.polyline([origin, destination], {
          color: '#14b8a6',
          weight: 5,
          opacity: 0.9,
          dashArray: '10 12'
        }).addTo(map);
        map.fitBounds([origin, destination], { padding: [45, 45], maxZoom: 8 });
        setMapMessage(`Approximate route from ${originProvince} to ${destinationCity}, ${destinationProvince}.`);
      } else if (destination) {
        map.setView(destination, 10);
        setMapMessage(`Showing the approximate delivery area: ${destinationCity}, ${destinationProvince}.`);
      } else {
        map.setView([12.8797, 121.774], 5);
        if (!activeOrder.orderId) {
          setMapMessage('Enter an order number to see its delivery route.');
        } else {
          setMapMessage(destinationCity && destinationProvince
            ? `Could not find ${destinationCity}, ${destinationProvince}. The map is centered on the Philippines; verify the saved delivery location.`
            : 'This order is missing a delivery city or province, so its destination cannot be mapped.');
        }
      }
    };

    const mapTimer = window.setTimeout(() => {
      map.invalidateSize();
      initializeMap();
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(mapTimer);
      requestControllers.forEach((controller) => controller.abort());
      if (routeLine) routeLine.remove();
      if (originMarker) originMarker.remove();
      if (destinationMarker) destinationMarker.remove();
      if (trackingMapInstanceRef.current) {
        trackingMapInstanceRef.current.remove();
        trackingMapInstanceRef.current = null;
      }
    };
  }, [modal, activeOrder.orderId, activeOrder.deliveryAddress?.city, activeOrder.deliveryAddress?.province, originProvince, regionData, leaflet]);

  const notify = (message, type = 'info') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((items) => [...items, { id, message, type }]);
    const timer = window.setTimeout(() => {
      setToasts((items) => items.filter((toast) => toast.id !== id));
      toastTimers.current.delete(timer);
    }, 3500);
    toastTimers.current.add(timer);
  };

  const activeAuthRole = authTab === 'register' ? authRole : authLoginRole;

  const requireCustomerAccount = (action, tab = 'register') => {
    if (currentUser.isLoggedIn && currentUser.role === 'customer') return true;
    if (currentUser.isLoggedIn) {
      notify('Customer accounts are required to shop and manage customer orders.', 'warning');
      return false;
    }
    setAuthRole('customer');
    setAuthLoginRole('customer');
    setAuthTab(tab);
    setAuthError(`Create an account or sign in before you ${action}.`);
    setModal('auth');
    return false;
  };

  const openAdminConsole = () => {
    setModal('');
    setView('admin');
    window.location.hash = 'admin';
    refreshAdminData().catch((error) => setApiError(error.message));
  };

  const leaveAdminConsole = () => {
    setModal('');
    setView('shop');
    window.location.hash = '';
  };

  const openAccountModal = () => {
    if (adminAuthenticated) {
      openAdminConsole();
      return;
    }
    setCustomerProfileTab('profile');
    setAuthError('');
    setLoginEmail(currentUser.email || '');
    setAuthRole('customer');
    setAuthLoginRole('customer');
    setAuthTab(currentUser.isLoggedIn ? 'profile' : 'login');
    setModal('auth');
  };

  const openSellerLogin = () => {
    setAuthError('');
    setAuthRole('seller');
    setAuthLoginRole('seller');
    setAuthTab('login');
    setModal('auth');
  };

  const findStockShortage = (items) => items.find((item) =>
    item.quantity > (productStock[item.id] ?? item.stock ?? 20)
  );

  const notifyStockShortage = (item) => {
    const available = productStock[item.id] ?? item.stock ?? 20;
    notify(`Only ${available} ${item.name} available in stock. Update your basket before placing the order.`, 'warning');
    setCart((items) => items.map((cartItem) => cartItem.id === item.id
      ? { ...cartItem, stock: available }
      : cartItem
    ));
  };

  const resetFilters = () => {
    setQuery('');
    setRegion('ALL');
    setIsland('ALL');
    setSortBy('featured');
    setRegionMenuOpen(false);
    setView('shop');
  };

  const chooseRegion = (nextRegion) => {
    setRegion(nextRegion);
    setIsland('ALL');
    setRegionMenuOpen(false);
    setView('shop');
  };

  const chooseIsland = (nextIsland) => {
    setIsland(nextIsland);
    setRegion('ALL');
    setView('shop');
  };

  const openOrders = () => {
    if (!requireCustomerAccount('view your orders', 'login')) return;
    setView('orders');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCustomerMessages = async () => {
    if (!requireCustomerAccount('view your messages', 'login')) return;
    setView('messages');
    setCustomerMessagesLoading(true);
    setCustomerMessageError('');
    try {
      const [sellerPayload, supportPayload] = await Promise.all([
        apiRequest('/customer/messages'),
        apiRequest('/customer/support/messages')
      ]);
      setCustomerSellerMessages(sellerPayload.messages || []);
      setCustomerSupportMessages(supportPayload.messages || []);
      setView('messages');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      setCustomerMessageError(error.message);
      notify(error.message, 'error');
    } finally {
      setCustomerMessagesLoading(false);
    }
  };

  const markCustomerMessageThreadRead = async (type, threadId) => {
    setCustomerMessageError('');
    try {
      if (type === 'seller') {
        const { message } = await apiRequest(`/customer/messages/${encodeURIComponent(threadId)}/read`, {
          method: 'PATCH'
        });
        setCustomerSellerMessages((messages) => messages.map((item) =>
          item.threadId === threadId && item.senderRole === 'seller'
            ? { ...item, readAt: message.readAt }
            : item
        ));
      } else {
        const { message } = await apiRequest(`/customer/support/messages/${encodeURIComponent(threadId)}/read`, {
          method: 'PATCH'
        });
        if (message) {
          setCustomerSupportMessages((messages) => messages.map((item) =>
            item.threadId === threadId && item.senderRole === 'admin'
              ? { ...item, readAt: message.readAt }
              : item
          ));
        }
      }
    } catch (error) {
      setCustomerMessageError(error.message);
    }
  };

  const sendCustomerMessageReply = async (event, type, threadId) => {
    event.preventDefault();
    const draftKey = `${type}:${threadId}`;
    const text = (customerMessageReplyDrafts[draftKey] || '').trim();
    if (!text || sendingCustomerReply) return;
    setSendingCustomerReply(draftKey);
    setCustomerMessageError('');
    try {
      const endpoint = type === 'seller'
        ? `/customer/messages/${encodeURIComponent(threadId)}/replies`
        : `/customer/support/messages/${encodeURIComponent(threadId)}/replies`;
      const { message } = await apiRequest(endpoint, { method: 'POST', body: { message: text } });
      if (type === 'seller') {
        setCustomerSellerMessages((messages) => [...messages, message]);
      } else {
        setCustomerSupportMessages((messages) => [...messages, message]);
      }
      setCustomerMessageReplyDrafts((drafts) => ({ ...drafts, [draftKey]: '' }));
    } catch (error) {
      setCustomerMessageError(error.message);
    } finally {
      setSendingCustomerReply('');
    }
  };

  const addToCart = (product, quantity = 1) => {
    if (!requireCustomerAccount('add items to your basket')) return;
    const currentProduct = inventoryProducts.find((item) => item.id === product.id) || product;
    if (currentProduct.stock <= 0) {
      setSelectedProduct(currentProduct);
      setModal('out-of-stock');
      return;
    }
    const existing = cart.find((item) => item.id === product.id);
    if ((existing?.quantity || 0) + quantity > currentProduct.stock) {
      notify(`Only ${currentProduct.stock} ${currentProduct.name} available in stock.`, 'warning');
      return;
    }
    setCart((items) => {
      return existing
        ? items.map((item) => item.id === currentProduct.id ? { ...item, stock: currentProduct.stock, quantity: item.quantity + quantity } : item)
        : [...items, { ...currentProduct, quantity }];
    });
    setSelectedCartIds((ids) => ids.includes(currentProduct.id) ? ids : [...ids, currentProduct.id]);
    notify(`Added ${currentProduct.name} to basket!`);
  };

  const changeQuantity = (productId, delta) => {
    const item = cart.find((cartItem) => cartItem.id === productId);
    const available = productStock[productId] ?? item?.stock ?? 20;
    if (delta > 0 && item && item.quantity >= available) {
      notify(`Only ${available} ${item.name} available in stock.`, 'warning');
      return;
    }
    setCart((items) => items
      .map((item) => item.id === productId ? { ...item, stock: available, quantity: item.quantity + delta } : item)
      .filter((item) => item.quantity > 0));
    if (cart.find((item) => item.id === productId)?.quantity === 1 && delta < 0) {
      setSelectedCartIds((ids) => ids.filter((id) => id !== productId));
    }
  };

  const removeFromCart = (productId) => {
    setCart((items) => items.filter((item) => item.id !== productId));
    setSelectedCartIds((ids) => ids.filter((id) => id !== productId));
  };

  const toggleCartItem = (productId) => {
    setSelectedCartIds((ids) => ids.includes(productId)
      ? ids.filter((id) => id !== productId)
      : [...ids, productId]);
  };

  const continueBrowsing = () => {
    setCartOpen(false);
    setScrollToProducts(true);
    setView('shop');
  };

  const savedAddresses = currentUser.addresses || [];
  const primaryAddress = savedAddresses.find((address) => address.isDefault) || savedAddresses[0] || {
    name: currentUser.name,
    phone: currentUser.phone,
    address: currentUser.address,
    barangay: currentUser.barangay,
    city: currentUser.city,
    province: currentUser.province
  };

  const updateAddressBook = (addresses) => {
    const defaultAddress = addresses.find((address) => address.isDefault) || addresses[0];
    setCurrentUser((user) => ({
      ...user,
      addresses,
      address: defaultAddress?.address || '',
      barangay: defaultAddress?.barangay || '',
      city: defaultAddress?.city || '',
      province: defaultAddress?.province || ''
    }));
  };

  const saveAddressToBook = async (event) => {
    event.preventDefault();
    const validationMessage = validateDeliveryAddress(addressDraft);
    if (validationMessage) {
      setAddressBookError(validationMessage);
      return;
    }

    const isNewAddress = !editingAddressId;
    try {
      await apiRequest(isNewAddress ? '/addresses' : `/addresses/${encodeURIComponent(editingAddressId)}`, {
        method: isNewAddress ? 'POST' : 'PATCH',
        body: { ...addressDraft, isDefault: addressDraft.isDefault || savedAddresses.length === 0 }
      });
      const { addresses } = await apiRequest('/addresses');
      updateAddressBook(addresses);
      setAddressFormOpen(false);
      setEditingAddressId(null);
      setAddressBookError('');
      notify(isNewAddress ? 'Address added to your address book.' : 'Address updated.', 'success');
    } catch (error) {
      setAddressBookError(error.message);
    }
  };

  const startAddressEdit = (address) => {
    setAddressDraft({ ...address, email: address.email || currentUser.email || '' });
    setEditingAddressId(address.id);
    setAddressBookError('');
    setAddressFormOpen(true);
  };

  const setDefaultDeliveryAddress = async (addressId) => {
    const address = savedAddresses.find((item) => item.id === addressId);
    if (!address) return;
    try {
      await apiRequest(`/addresses/${encodeURIComponent(addressId)}`, {
        method: 'PATCH',
        body: { ...address, isDefault: true }
      });
      const { addresses } = await apiRequest('/addresses');
      updateAddressBook(addresses);
      notify('Default delivery address updated.', 'success');
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const removeDeliveryAddress = async (addressId) => {
    try {
      await apiRequest(`/addresses/${encodeURIComponent(addressId)}`, { method: 'DELETE' });
      const { addresses } = await apiRequest('/addresses');
      updateAddressBook(addresses);
      notify('Address removed from your address book.', 'info');
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const chooseCheckoutAddress = (addressId) => {
    setCheckoutAddressError('');
    setSelectedCheckoutAddressId(addressId);
    setEditingCheckoutAddressId(null);
    setCheckoutDeliveryNotes(currentUser.deliveryNotes || '');
    if (addressId === 'new') {
      setCheckoutAddress({
        name: currentUser.isLoggedIn ? currentUser.name : '',
        phone: currentUser.isLoggedIn ? currentUser.phone : '',
        email: currentUser.isLoggedIn ? currentUser.email : '',
        address: '',
        barangay: '',
        city: '',
        province: ''
      });
      setSaveCheckoutAddress(false);
      setMakeCheckoutAddressDefault(false);
      return;
    }
    const selectedAddress = savedAddresses.find((address) => address.id === addressId);
    if (selectedAddress) {
      setCheckoutAddress({ ...selectedAddress, email: selectedAddress.email || currentUser.email || '' });
      if (!selectedAddress.barangay) setEditingCheckoutAddressId(addressId);
    }
  };

  const editCheckoutAddress = (address) => {
    setSelectedCheckoutAddressId(address.id);
    setEditingCheckoutAddressId(address.id);
    setCheckoutAddressError('');
    setCheckoutAddress({ ...address, email: address.email || currentUser.email || '' });
  };

  const saveCheckoutAddressChanges = async () => {
    const validationMessage = validateDeliveryAddress(checkoutAddress);
    if (validationMessage) {
      setCheckoutAddressError(validationMessage);
      return;
    }
    try {
      await apiRequest(`/addresses/${encodeURIComponent(editingCheckoutAddressId)}`, {
        method: 'PATCH',
        body: { ...savedAddresses.find((address) => address.id === editingCheckoutAddressId), ...checkoutAddress }
      });
      const { addresses } = await apiRequest('/addresses');
      updateAddressBook(addresses);
      setEditingCheckoutAddressId(null);
      setCheckoutAddressError('');
      notify('Delivery contact updated.', 'success');
    } catch (error) {
      setCheckoutAddressError(error.message);
    }
  };

  const openCheckout = () => {
    if (!requireCustomerAccount('place an order', 'login')) return;
    if (cart.length === 0) {
      notify('Your basket is empty!', 'warning');
      return;
    }
    if (selectedCartItems.length === 0) {
      notify('Select at least one product to continue to checkout.', 'warning');
      return;
    }
    const stockShortage = findStockShortage(selectedCartItems);
    if (stockShortage) {
      notifyStockShortage(stockShortage);
      return;
    }
    const checkoutAddressId = primaryAddress?.id || 'new';
    setSelectedCheckoutAddressId(checkoutAddressId);
    setEditingCheckoutAddressId(checkoutAddressId !== 'new' && !primaryAddress?.barangay ? checkoutAddressId : null);
    setCheckoutAddress({
      name: primaryAddress?.name || '',
      phone: primaryAddress?.phone || '',
      email: primaryAddress?.email || currentUser.email || '',
      address: primaryAddress?.address || '',
      barangay: primaryAddress?.barangay || '',
      city: primaryAddress?.city || '',
      province: primaryAddress?.province || ''
    });
    setCheckoutDeliveryNotes(currentUser.deliveryNotes || '');
    setCheckoutAddressError('');
    setSaveCheckoutAddress(false);
    setMakeCheckoutAddressDefault(false);
    setCartOpen(false);
    setModal('checkout');
  };

  const placeOrder = async (event) => {
    event.preventDefault();
    if (!requireCustomerAccount('place an order', 'login')) {
      setModal('auth');
      return;
    }
    if (paymentLoading) return;
    const validationMessage = validateDeliveryAddress(checkoutAddress);
    if (validationMessage) {
      setCheckoutAddressError(validationMessage);
      notify(validationMessage, 'error');
      return;
    }
    const stockShortage = findStockShortage(selectedCartItems);
    if (stockShortage) {
      notifyStockShortage(stockShortage);
      return;
    }
    setCheckoutAddressError('');
    setPaymentLoading(true);
    try {
      if (selectedCheckoutAddressId === 'new' && saveCheckoutAddress) {
        const { address } = await apiRequest('/addresses', {
          method: 'POST',
          body: {
            ...checkoutAddress,
            label: 'Other',
            isDefault: makeCheckoutAddressDefault || !savedAddresses.length
          }
        });
        // Retrying a failed checkout must not save the same address again.
        setSaveCheckoutAddress(false);
        const { addresses } = await apiRequest('/addresses');
        updateAddressBook(addresses);
        setSelectedCheckoutAddressId(address.id);
      }
      const { order } = await apiRequest('/orders/checkout', {
        method: 'POST',
        body: {
          items: selectedCartItems.map((item) => ({ productId: String(item.id), quantity: item.quantity })),
          deliveryAddress: { ...checkoutAddress, deliveryNotes: checkoutDeliveryNotes },
          paymentMethod: paymentMethodPreference
        }
      });
      const mappedOrder = mapApiOrder(order, currentUser.email, currentUser.name);
      const completedProductIds = new Set(selectedCartItems.map((item) => String(item.id)));
      setMarketplaceOrders((existing) => [mappedOrder, ...existing.filter((existingOrder) => existingOrder.id !== mappedOrder.id)]);
      setCart((existing) => existing.filter((item) => !completedProductIds.has(String(item.id))));
      setSelectedCartIds([]);
      setCatalogProducts((existing) => existing.map((product) => {
        const orderedItem = selectedCartItems.find((item) => String(item.id) === String(product.id));
        return orderedItem ? { ...product, stock: Math.max(0, product.stock - orderedItem.quantity) } : product;
      }));
      setProductStock((existing) => {
        const updated = { ...existing };
        for (const item of selectedCartItems) {
          updated[item.id] = Math.max(0, (updated[item.id] ?? item.stock ?? 0) - item.quantity);
        }
        return updated;
      });
      setModal('');
      setView('orders');
      notify(`Order placed successfully! Order ${order.orderNumber} is awaiting processing. ${PAYMENT_METHOD_LABELS[paymentMethodPreference]} selected.`, 'success');
    } catch (error) {
      setCheckoutAddressError(error.message);
      notify(error.message, 'error');
    } finally {
      setPaymentLoading(false);
    }
  };

  const performTrackingLookup = (event) => {
    event.preventDefault();
    const id = trackInputId.trim();
    if (!id) {
      notify('Please enter an Order ID', 'warning');
      return;
    }
    const matchedOrder = marketplaceOrders.find((order) => order.id.toLowerCase() === id.toLowerCase());
    if (!matchedOrder) {
      notify(`No order found for ${id}. Check the order number and try again.`, 'warning');
      return;
    }
    if (matchedOrder.status === 'Cancelled') {
      notify('This order was cancelled and can no longer be tracked.', 'warning');
      return;
    }
    if (!['demo', 'paid'].includes(matchedOrder.paymentStatus)) {
      notify('This order is not ready for tracking.', 'warning');
      return;
    }
    setActiveOrder({
      orderId: matchedOrder.id,
      totalAmount: matchedOrder.totalAmount ?? matchedOrder.total,
      products: matchedOrder.products || [],
      deliveryAddress: matchedOrder.deliveryAddress || null,
      paymentMethod: matchedOrder.paymentMethod || matchedOrder.payment || 'GCash',
      status: matchedOrder.status
    });
    notify(`Loaded consignment details for ${id}`);
  };

  const submitAuth = async (event) => {
    event.preventDefault();
    setAuthError('');
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get('password') || '');
    const enteredEmail = String(formData.get('email') || '').trim().toLowerCase();
    const email = authTab === 'login' ? completeGmailAddress(enteredEmail) : enteredEmail;

    try {
      let payload;
      if (authTab === 'register') {
        if (password !== formData.get('confirmPassword')) {
          setAuthError('The passwords do not match. Check both password fields.');
          return;
        }
        const registrationDetails = {
          firstName: String(formData.get('firstName') || '').trim(),
          lastName: String(formData.get('lastName') || '').trim(),
          phone: String(formData.get('phone') || '').trim(),
          email,
          password,
          role: authRole,
          storeName: String(formData.get('storeName') || '').trim(),
          ...sellerRegistrationLocation
        };
        let registrationBody = registrationDetails;
        if (authRole === 'seller') {
          const multipartBody = new FormData();
          for (const [field, value] of Object.entries(registrationDetails)) {
            multipartBody.append(field, value);
          }
          multipartBody.append('businessPermit', formData.get('businessPermit'));
          multipartBody.append('governmentId', formData.get('governmentId'));
          registrationBody = multipartBody;
        }
        payload = await apiRequest('/auth/register', {
          method: 'POST',
          body: registrationBody
        });
      } else {
        payload = await apiRequest('/auth/login', { method: 'POST', body: { email, password } });
      }

      if (authTab === 'login' && payload.user.role !== authLoginRole) {
        const roleMessage = payload.user.role === 'admin'
          ? 'Email or password is incorrect.'
          : payload.user.role === 'seller'
            ? 'Seller accounts must use Seller sign in in this panel.'
            : 'Customer accounts must use the customer sign-in form.';
        await apiRequest('/auth/logout', { method: 'POST' });
        setAuthError(roleMessage);
        return;
      }

      const user = { ...guestUser, ...payload.user, isLoggedIn: true };
      setCurrentUser(user);
      switchCartToUser(user.id);
      setProfileDraft(user);
      setProfileEdit(false);
      setModal('');
      setAuthRole('customer');
      setAuthLoginRole('customer');
      setSellerRegistrationLocation(NO_SELLER_LOCATION);
      setAdminAuthenticated(false);
      if (user.role === 'seller') {
        setView('seller');
        const { orders } = await apiRequest('/seller/orders');
        setMarketplaceOrders((orders || []).map((order) => mapApiOrder(order, user.email)));
      } else {
        setView('shop');
        const { orders } = await apiRequest('/orders');
        setMarketplaceOrders((orders || []).map((order) => mapApiOrder(order, user.email)));
        notify(authTab === 'register' ? `Welcome to E-Baligya, ${user.name}!` : `Logged in as ${user.name}`);
      }
    } catch (error) {
      setAuthError(error.message);
      notify(error.message, 'error');
    }
  };

  const saveProfile = (event) => {
    event.preventDefault();
    if (!isValidEmail(profileDraft.email)) {
      notify('Enter a valid email address.', 'error');
      return;
    }
    if (!String(profileDraft.firstName || '').trim() || !String(profileDraft.lastName || '').trim()) {
      notify('Enter your first name and last name.', 'error');
      return;
    }
    if (!isValidPhilippinePhone(profileDraft.phone)) {
      notify('Enter a valid Philippine mobile number.', 'error');
      return;
    }
    const profileForm = new FormData();
    profileForm.append('firstName', profileDraft.firstName);
    profileForm.append('lastName', profileDraft.lastName);
    profileForm.append('phone', profileDraft.phone);
    profileForm.append('email', profileDraft.email);
    if (profilePhotoFile) profileForm.append('profilePhoto', profilePhotoFile);
    apiRequest('/auth/profile', {
      method: 'PATCH',
      body: profileForm
    }).then(({ user }) => {
      const nextUser = { ...currentUser, ...user, isLoggedIn: true };
      setCurrentUser(nextUser);
      setProfileDraft(nextUser);
      setProfileEdit(false);
      setProfilePhotoFile(null);
      setProfilePhotoPreview('');
      setModal('');
      notify('Profile updated successfully.', 'success');
    }).catch((error) => notify(error.message, 'error'));
  };

  // The browser may be shared, so nothing about the signed-out account's orders can stay behind.
  const clearOrderSession = () => {
    setMarketplaceOrders([]);
    setActiveOrder(NO_ACTIVE_ORDER);
    setTrackInputId('');
    setMyReviews(null);
    setMyReviewsError('');
    setReviewTarget(null);
  };

  const logoutUser = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
      saveCart(currentUser.id, cart);
      switchCartToUser('');
    } catch (error) {
      notify(error.message, 'error');
      return false;
    }
    const signedOutUser = { ...guestUser, name: 'Account' };
    clearOrderSession();
    setView('shop');
    setCurrentUser(signedOutUser);
    setProfileDraft(signedOutUser);
    setProfileEdit(false);
    setAuthTab('login');
    setAuthRole('customer');
    setAuthLoginRole('customer');
    setModal('auth');
    notify('You have been logged out. Please sign in to continue.', 'info');
    return true;
  };

  const confirmCustomerLogout = async () => {
    if (logoutLoading) return;
    setLogoutLoading(true);
    try {
      if (await logoutUser()) setLogoutConfirmOpen(false);
    } finally {
      setLogoutLoading(false);
    }
  };

  const sendPasswordResetCode = async (email) => {
    const { message, emailDeliveryAvailable } = await apiRequest('/auth/password-reset/request', {
      method: 'POST',
      body: { email }
    });
    if (!emailDeliveryAvailable) {
      setResetMessage('');
      setResetError(message);
      notify(message, 'error');
      return;
    }
    setResetStep('verify');
    setResetMessage(message);
    setResetError('');
    notify(message, 'info');
  };

  const startPasswordReset = async () => {
    const email = completeGmailAddress(loginEmail);
    setResetEmail(email);
    setResetStep('request');
    setResetCode('');
    setResetToken('');
    setResetPassword('');
    setResetPasswordConfirmation('');
    setResetMessage('');
    setResetError('');
    setAuthTab('forgot');
    if (!isValidEmail(email)) {
      setResetError('Enter your email address in the sign-in form first, or enter it here to receive a reset code.');
      return;
    }
    setResetLoading(true);
    try {
      await sendPasswordResetCode(email);
    } catch (error) {
      setResetError(error.message);
    } finally {
      setResetLoading(false);
    }
  };

  const clearPasswordReset = () => {
    setResetEmail('');
    setResetMessage('');
    setResetStep('request');
    setResetCode('');
    setResetToken('');
    setResetPassword('');
    setResetPasswordConfirmation('');
    setResetError('');
  };

  const submitPasswordReset = async (event) => {
    event.preventDefault();
    if (resetLoading) return;
    setResetLoading(true);
    setResetError('');
    try {
      if (resetStep === 'request') {
        if (!isValidEmail(resetEmail)) {
          setResetError('Enter a valid email address.');
          return;
        }
        await sendPasswordResetCode(resetEmail.trim().toLowerCase());
        return;
      }
      if (resetStep === 'verify') {
        const { resetToken, message } = await apiRequest('/auth/password-reset/verify', {
          method: 'POST',
          body: { email: resetEmail, code: resetCode }
        });
        setResetToken(resetToken);
        setResetStep('password');
        setResetMessage(message);
        setResetCode('');
        return;
      }
      if (resetPassword !== resetPasswordConfirmation) {
        setResetError('The passwords do not match.');
        return;
      }
      const { message } = await apiRequest('/auth/password-reset/confirm', {
        method: 'POST',
        body: { email: resetEmail, resetToken, password: resetPassword }
      });
      setAuthTab('login');
      setAuthError('');
      notify(message, 'success');
      clearPasswordReset();
    } catch (error) {
      setResetError(error.message);
    } finally {
      setResetLoading(false);
    }
  };

  const openReviewForm = (item) => {
    setReviewTarget({ productId: String(item.id), name: item.name });
    setModal('review');
  };

  const openProductReviews = (product) => {
    setReviewsProduct({ id: String(product.id), name: product.name });
    setModal('reviews');
  };

  const submitReview = async (values) => {
    const { review } = await apiRequest(`/products/${encodeURIComponent(reviewTarget.productId)}/review`, {
      method: 'PUT',
      body: values
    });
    setMyReviews((items) => [...(items || []).filter((item) => item.productId !== review.productId), review]);
    setModal('');
    notify('Thank you! Your review is now on the product.', 'success');
    refreshCatalog().catch((error) => setApiError(error.message));
  };

  const submitSellerInquiry = async (event) => {
    event.preventDefault();
    if (!requireCustomerAccount('contact a seller', 'login')) return;
    if (!sellerContactProduct) return;
    setSellerInquirySending(true);
    setSellerInquiryError('');
    try {
      const { message } = await apiRequest('/messages', {
        method: 'POST',
        body: {
          productId: String(sellerContactProduct.id),
          message: sellerInquiryMessage
        }
      });
      setCustomerSellerMessages((messages) => [...messages, message]);
      setSellerInquiryMessage('');
      setModal('');
      notify('Message sent. Continue the conversation from Messages.', 'success');
    } catch (requestError) {
      setSellerInquiryError(requestError.message);
    } finally {
      setSellerInquirySending(false);
    }
  };

  const openCustomerSupport = (returnModal = '') => {
    if (!requireCustomerAccount('contact support', 'login')) return;
    setSupportReturnModal(returnModal);
    setSupportSubject('');
    setSupportMessage('');
    setSupportError('');
    setModal('customer-support');
  };

  const submitCustomerSupportRequest = async (event) => {
    event.preventDefault();
    if (supportSending) return;
    const formData = new FormData(event.currentTarget);
    const subject = String(formData.get('subject') || '').trim();
    const message = String(formData.get('message') || '').trim();
    setSupportError('');
    setSupportSending(true);
    try {
      const { message: sentMessage } = await apiRequest('/support/messages', {
        method: 'POST',
        body: {
          subject,
          message,
          orderReference: supportReturnModal === 'tracking' ? activeOrder.orderId : ''
        }
      });
      if (currentUser.isLoggedIn && currentUser.role === 'customer') {
        setCustomerSupportMessages((messages) => [...messages, sentMessage]);
      }
      setSupportSubject('');
      setSupportMessage('');
      setModal(supportReturnModal);
      notify('Support ticket submitted. Track its status and replies in Messages.', 'success');
    } catch (error) {
      setSupportError(error.message);
    } finally {
      setSupportSending(false);
    }
  };

  const contactOrderSeller = (product) => {
    if (!requireCustomerAccount('contact a seller', 'login')) return;
    setSellerContactProduct(product);
    setSellerInquiryMessage('');
    setSellerInquiryError('');
    setSellerContactReturn('tracking');
    setModal('seller-contact');
  };

  const openSellerContact = (product) => {
    if (!requireCustomerAccount('contact a seller', 'login')) return;
    setSellerContactProduct(product);
    setSellerInquiryMessage('');
    setSellerInquiryError('');
    setSellerContactReturn('');
    setModal('seller-contact');
  };

  const submitAdminLogin = async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get('adminEmail') || '').trim().toLowerCase();
    const password = String(formData.get('adminPassword') || '');

    try {
      const { user } = await apiRequest('/auth/login', { method: 'POST', body: { email, password } });
      if (user.role !== 'admin') {
        await apiRequest('/auth/logout', { method: 'POST' });
        setAdminLoginError('This account does not have administrator access.');
        return;
      }
      await refreshAdminData().catch((error) => setApiError(error.message));
      setCurrentUser({ ...guestUser, ...user, isLoggedIn: true });
      switchCartToUser(user.id);
      setAdminAuthenticated(true);
      setAdminLoginError('');
      setModal('');
      setView('admin');
      window.location.hash = 'admin';
    } catch (error) {
      setAdminLoginError(error.message);
    }
  };

  const logoutAdmin = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch (error) {
      notify(error.message, 'error');
      return;
    }
    clearOrderSession();
    saveCart(currentUser.id, cart);
    switchCartToUser('');
    setAdminAuthenticated(false);
    setCurrentUser({ ...guestUser, name: 'Account' });
    setModal('');
    setView('shop');
    window.location.hash = '';
  };

  const logoutSeller = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch (error) {
      notify(error.message, 'error');
      return;
    }
    clearOrderSession();
    saveCart(currentUser.id, cart);
    switchCartToUser('');
    setCurrentUser({ ...guestUser, name: 'Account' });
    setView('shop');
  };

  const addAlternate = () => {
    if (!selectedProduct) return;
    const alternate = inventoryProducts.find((item) => item.id === selectedProduct.alternateId)
      || inventoryProducts.find((item) => item.island === selectedProduct.island && item.stock > 0);
    if (alternate) {
      setModal('');
      addToCart(alternate);
      notify(`Added recommended delicacy: ${alternate.name}`, 'success');
    }
  };

  const openAdminOrderTracking = (orderId) => {
    const order = marketplaceOrders.find((item) => item.id === orderId);
    if (!order) {
      notify(`Order ${orderId} is no longer available.`, 'warning');
      return;
    }
    if (order.status === 'Cancelled') {
      notify('Cancelled orders can no longer be tracked.', 'warning');
      return;
    }
    if (!['demo', 'paid'].includes(order.paymentStatus)) {
      notify('This order is not ready for tracking.', 'warning');
      return;
    }

    setActiveOrder({
      orderId: order.id,
      totalAmount: order.totalAmount ?? order.total,
      products: order.products || [],
      deliveryAddress: order.deliveryAddress || null,
      paymentMethod: order.paymentMethod || order.payment || 'GCash',
      status: order.status
    });
    setTrackInputId(order.id);
    setModal('tracking');
  };

  const refreshAdminData = async () => {
    const [ordersPayload, customersPayload, productsPayload, sellersPayload, summaryPayload, supportMessagesPayload] = await Promise.all([
      apiRequest('/admin/orders'),
      apiRequest('/admin/customers'),
      apiRequest('/admin/products'),
      apiRequest('/admin/sellers'),
      apiRequest('/admin/summary'),
      apiRequest('/admin/support/messages')
    ]);
    setMarketplaceOrders((ordersPayload.orders || []).map((order) =>
      mapApiOrder(order, order.customerEmail, order.customerName)
    ));
    setRegisteredCustomers(customersPayload.customers || []);
    setAdminProducts((productsPayload.products || []).map(mapAdminProduct));
    setAdminSellers((sellersPayload.sellers || []).map((seller) =>
      mapAdminSeller(seller, productsPayload.products || [])
    ));
    setAdminStats(summaryPayload);
    setAdminSupportMessages(supportMessagesPayload.messages || []);
    setApiError('');
  };

  if (view === 'seller' && currentUser.role === 'seller') {
    return (
      <LazyView>
        <SellerDashboard
          user={currentUser}
          onBrowse={() => setView('shop')}
          onLogout={logoutSeller}
          onProductCreated={(product) => {
            setCatalogProducts((items) => [...items, {
              ...product,
              rating: 0,
              reviewCount: 0,
              image: product.image || FALLBACK_IMAGE
            }]);
            setProductStock((items) => ({ ...items, [product.id]: product.stock }));
          }}
          onProductUpdated={(product) => {
            setCatalogProducts((items) => items.map((item) => String(item.id) === String(product.id)
              ? { ...item, ...product, image: product.image || FALLBACK_IMAGE }
              : item));
            setProductStock((items) => ({ ...items, [product.id]: product.stock }));
          }}
          onProductDeleted={(productId) => {
            setCatalogProducts((items) => items.filter((item) => String(item.id) !== String(productId)));
            setProductStock((items) => {
              const next = { ...items };
              delete next[productId];
              return next;
            });
          }}
        />
      </LazyView>
    );
  }

  if (view === 'admin' && adminAuthenticated) {
    return (
      <>
        <LazyView>
          <AdminDashboard
            userId={currentUser.id}
            products={adminProducts}
            orders={marketplaceOrders}
            customers={registeredCustomers}
            sellers={adminSellers}
            stats={adminStats}
            supportMessages={adminSupportMessages}
            apiError={apiError}
            onRefresh={refreshAdminData}
            onSupportMessageRead={async (messageId) => {
              const { message } = await apiRequest(`/admin/support/messages/${encodeURIComponent(messageId)}/read`, {
                method: 'PATCH'
              });
              setAdminSupportMessages((messages) => messages.map((item) =>
                item.threadId === message.threadId ? { ...item, readAt: message.readAt } : item
              ));
            }}
            onSupportMessageReply={async (threadId, text) => {
              const { message } = await apiRequest(`/admin/support/messages/${encodeURIComponent(threadId)}/replies`, {
                method: 'POST',
                body: { message: text }
              });
              setAdminSupportMessages((messages) => [...messages, message]);
            }}
            onSupportTicketStatusChange={async (threadId, resolved) => {
              const { resolvedAt } = await apiRequest(`/admin/support/messages/${encodeURIComponent(threadId)}/status`, {
                method: 'PATCH',
                body: { resolved }
              });
              setAdminSupportMessages((messages) => messages.map((message) =>
                message.threadId === threadId ? { ...message, resolvedAt } : message
              ));
            }}
            onProductStockChange={async (productId, stock) => {
              await apiRequest(`/admin/products/${encodeURIComponent(productId)}`, {
                method: 'PATCH',
                body: { stock }
              });
              setAdminProducts((items) => items.map((item) => item.id === productId ? { ...item, stock } : item));
              setProductStock((items) => ({ ...items, [productId]: stock }));
            }}
            onProductStatusChange={async (productId, status) => {
              const apiStatus = ({ Verified: 'active', Pending: 'pending', Unverified: 'suspended' })[status];
              await apiRequest(`/admin/products/${encodeURIComponent(productId)}`, {
                method: 'PATCH',
                body: { status: apiStatus }
              });
              setAdminProducts((items) => items.map((item) => item.id === productId ? { ...item, status } : item));
              await refreshCatalog();
            }}
            onSellerStatusChange={async (sellerId, status) => {
              const apiStatus = ({ Verified: 'approved', Pending: 'pending', Unverified: 'rejected' })[status];
              await apiRequest(`/admin/sellers/${encodeURIComponent(sellerId)}/status`, {
                method: 'PATCH',
                body: { status: apiStatus }
              });
              setAdminSellers((items) => items.map((seller) => seller.id === sellerId ? { ...seller, status } : seller));
              // Approval can hand the seller unassigned products, which changes product counts and the catalog.
              await Promise.all([refreshAdminData(), refreshCatalog()])
                .catch((error) => setApiError(error.message));
            }}
            onSellerUpdate={async (sellerId, changes) => {
              const { seller } = await apiRequest(`/admin/sellers/${encodeURIComponent(sellerId)}`, {
                method: 'PATCH',
                body: changes
              });
              const updatedSeller = mapAdminSeller(seller, adminProducts);
              setAdminSellers((items) => items.map((item) => item.id === sellerId ? updatedSeller : item));
              // The edit can rename the maker or move the seller's products.
              await Promise.all([refreshAdminData(), refreshCatalog()])
                .catch((error) => setApiError(error.message));
              return updatedSeller;
            }}
            onSellerDelete={async (sellerId) => {
              const { warning } = await apiRequest(`/admin/sellers/${encodeURIComponent(sellerId)}`, {
                method: 'DELETE'
              });
              setAdminSellers((items) => items.filter((seller) => seller.id !== sellerId));
              try {
                await Promise.all([refreshAdminData(), refreshCatalog()]);
              } catch (error) {
                setApiError(error.message);
              }
              return warning || '';
            }}
            onSellerPasswordReset={async (sellerId, password) => {
              await apiRequest(`/admin/sellers/${encodeURIComponent(sellerId)}/password`, {
                method: 'PATCH',
                body: { password }
              });
            }}
            onCustomerUpdate={async (customerId, changes) => {
              const { customer } = await apiRequest(`/admin/customers/${encodeURIComponent(customerId)}`, {
                method: 'PATCH',
                body: changes
              });
              setRegisteredCustomers((items) => items.map((item) => item.id === customerId ? customer : item));
              return customer;
            }}
            onCustomerPasswordReset={async (customerId, password) => {
              await apiRequest(`/admin/customers/${encodeURIComponent(customerId)}/password`, {
                method: 'PATCH',
                body: { password }
              });
            }}
            onCustomerDelete={async (customerId) => {
              const { warning } = await apiRequest(`/admin/customers/${encodeURIComponent(customerId)}`, {
                method: 'DELETE'
              });
              setRegisteredCustomers((items) => items.filter((item) => item.id !== customerId));
              try {
                await refreshAdminData();
              } catch (error) {
                setApiError(error.message);
              }
              return warning || '';
            }}
            onOrderStatusChange={async (orderId, status) => {
              const order = marketplaceOrders.find((item) => item.id === orderId);
              if (!order?.apiId) return;
              await apiRequest(`/admin/orders/${encodeURIComponent(order.apiId)}/status`, {
                method: 'PATCH',
                body: { status: ORDER_STATUS_VALUES[status] }
              });
              setMarketplaceOrders((orders) =>
                orders.map((item) => item.id === orderId ? { ...item, status } : item)
              );
            }}
            onTrackOrder={openAdminOrderTracking}
            onBackToShop={leaveAdminConsole}
            onSignOut={logoutAdmin}
          />
        </LazyView>
        {modal === 'tracking' && (
          <Modal title={view === 'admin' ? 'Order transaction details' : 'Track order'} icon="fa-location-dot" onClose={() => setModal('')} size="max-w-5xl">
            <div className="space-y-4">
              <div className="grid overflow-hidden rounded-xl border border-gray-200 bg-white lg:grid-cols-[1.4fr_.8fr]">
                <section className="relative min-h-[330px] overflow-hidden bg-[#071b2d] sm:min-h-[420px]">
                  <div ref={trackingMapRef} className="absolute inset-0 h-full w-full" aria-label="Interactive delivery route map"></div>
                  <div className="pointer-events-none absolute left-14 top-4 z-[500] max-w-[calc(100%-4.5rem)] rounded-lg border border-white/20 bg-slate-950/80 px-3 py-2 text-white backdrop-blur-md">
                    <p className="text-[10px] font-semibold uppercase tracking-widest text-teal-200">Approximate route</p>
                    <p className="mt-0.5 text-xs font-semibold leading-relaxed">{trackingMapMessage}</p>
                  </div>
                </section>
                <section className="space-y-4 bg-[#101823] p-5 text-white sm:p-6">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-300">Order status</p>
                    <h3 className="mt-2 text-2xl font-bold">{trackingStatus}</h3>
                    <p className="mt-1 font-mono text-xs text-slate-400">{activeOrder.orderId}</p>
                  </div>
                  {activeOrder.deliveryAddress ? (
                    <div className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Delivering to</p>
                      <p className="mt-2 text-sm font-semibold">{activeOrder.deliveryAddress.name}</p>
                      {view === 'admin' && (
                        <div className="mt-2 space-y-1 text-xs text-slate-300">
                          {activeOrder.deliveryAddress.phone && <p>Phone: {activeOrder.deliveryAddress.phone}</p>}
                          {(activeOrder.deliveryAddress.email || activeTrackedOrder?.customerEmail) && <p className="break-all">Email: {activeOrder.deliveryAddress.email || activeTrackedOrder.customerEmail}</p>}
                        </div>
                      )}
                      <p className="mt-2 text-xs leading-relaxed text-slate-300">{[
                        activeOrder.deliveryAddress.address,
                        activeOrder.deliveryAddress.barangay && `Brgy. ${activeOrder.deliveryAddress.barangay}`,
                        activeOrder.deliveryAddress.city,
                        activeOrder.deliveryAddress.province,
                        activeOrder.deliveryAddress.postalCode
                      ].filter(Boolean).join(', ')}</p>
                      {activeOrder.deliveryAddress.deliveryNotes && <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-400">Note: {activeOrder.deliveryAddress.deliveryNotes}</p>}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-4 text-xs leading-relaxed text-amber-100">This order has no saved delivery address, so the map cannot show a destination.</p>
                  )}
                  {activeOrder.products?.length > 0 && (
                    <div className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{view === 'admin' ? 'Transaction items' : 'Package contents'}</p>
                      <ul className="mt-2 space-y-2">
                        {activeOrder.products.map((product) => (
                          <li key={product.id} className="flex justify-between gap-3 text-xs">
                            <span>{product.quantity} × {product.name}</span>
                            <span className="shrink-0 text-slate-300">{formatPeso(product.price * product.quantity)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {view === 'admin' && activeTrackedOrder && (
                    <div className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Payment and totals</p>
                      <dl className="mt-2 space-y-2 text-xs">
                        <div className="flex justify-between gap-3"><dt className="text-slate-400">Payment status</dt><dd className="text-right font-semibold">{activeTrackedOrder.paymentStatus}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-slate-400">Method</dt><dd className="text-right font-semibold">{activeOrder.paymentMethod}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-slate-400">Subtotal</dt><dd className="text-right font-semibold">{formatPeso(activeTrackedOrder.subtotal || 0)}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-slate-400">Shipping</dt><dd className="text-right font-semibold">{formatPeso(activeTrackedOrder.shippingFee || 0)}</dd></div>
                        <div className="flex justify-between gap-3 border-t border-white/10 pt-2"><dt className="font-semibold text-slate-300">Total</dt><dd className="text-right font-bold">{formatPeso(activeOrder.totalAmount || 0)}</dd></div>
                      </dl>
                    </div>
                  )}
                  <p className="text-[11px] leading-relaxed text-slate-400">Pins indicate approximate city or municipality centers. Live courier GPS is not connected.</p>
                </section>
              </div>
            </div>
          </Modal>
        )}
      </>
    );
  }

  const accountIcon = adminAuthenticated ? 'fa-user-shield' : 'fa-user';
  const accountLabel = adminAuthenticated
    ? 'Admin console'
    : currentUser.isLoggedIn ? currentUser.name.split(' ')[0] : 'Account';
  const loginEmailSuggestion = getGmailSuffixSuggestion(loginEmail);

  return (
    <div className="flex min-h-screen flex-col bg-gray-50 font-sans text-gray-900 antialiased">
      {apiError && (
        <div role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900">
          Marketplace server unavailable: {apiError}
        </div>
      )}
      <header className="sticky top-0 z-40 border-b border-gray-800 bg-gray-950">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
          <button type="button" onClick={resetFilters} className="flex shrink-0 items-center gap-2.5 text-left">
            <PhilippineSun className="h-7 w-7 shrink-0" />
            <span>
              <span className="block font-serif text-lg font-bold tracking-tight text-white sm:text-xl">E-Baligya</span>
              <span className="hidden text-2xs font-medium text-gray-400 lg:block">Philippine Pasalubong Marketplace</span>
            </span>
          </button>

          <div className="relative hidden max-w-md flex-1 md:block">
            <i className="fa-solid fa-magnifying-glass pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400 text-sm" aria-hidden="true"></i>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                if (view !== 'shop') setView('shop');
              }}
              placeholder="Search delicacies, makers, regions..."
              aria-label="Search delicacies"
              className="w-full rounded-md border border-gray-700 bg-gray-900 py-2 pl-9 pr-3 text-sm text-gray-100 placeholder:text-gray-500 transition focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-900"
            />
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="relative" ref={regionMenuRef}>
              <button type="button" onClick={() => setRegionMenuOpen((open) => !open)} aria-label={`Filter by region: ${region === 'ALL' ? 'all regions' : region}`} aria-expanded={regionMenuOpen} className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-gray-700 bg-gray-950 px-3 py-2 text-sm font-medium text-gray-200 transition hover:border-gray-600 hover:bg-gray-900">
                <i className="fa-solid fa-map-location-dot text-gray-400" aria-hidden="true"></i>
                <span className="hidden xl:inline">{region !== 'ALL' ? region : regions.length ? `${regions.length} Regions` : 'Regions'}</span>
                <i className="fa-solid fa-chevron-down hidden text-xs text-gray-400 xl:inline" aria-hidden="true"></i>
              </button>
              {regionMenuOpen && (
                <div className="fixed inset-x-3 top-16 z-50 mx-auto mt-1.5 max-h-[80vh] max-w-[680px] xl:absolute xl:inset-x-auto xl:right-0 xl:top-auto xl:w-[680px] overflow-y-auto rounded-lg border border-gray-200 bg-white p-4 shadow-lg sm:p-5">
                  <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-900">Philippine Administrative Regions</h3>
                      <p className="mt-0.5 text-xs text-gray-500">Select a region to filter the shelf.</p>
                    </div>
                    <button type="button" onClick={() => chooseRegion('ALL')} className="text-xs font-medium text-blue-700 hover:text-blue-800">Show all</button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    {!regions.length && <p className="text-xs text-gray-500 sm:col-span-3">{catalogStatus === 'error' ? 'Regions could not be loaded.' : 'Loading regions...'}</p>}
                    {islandGroups.map((group) => (
                      <section key={group.name}>
                        <h4 className="mb-2 border-b border-gray-100 pb-2 text-2xs font-bold uppercase tracking-wider text-gray-500">
                          {group.name} <span className="font-normal">({group.regions.length})</span>
                        </h4>
                        <div className="space-y-0.5">
                          {group.regions.map(({ code, name }) => (
                            <button key={code} type="button" onClick={() => chooseRegion(code)} className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left transition ${region === code ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'}`}>
                              <span className="text-xs font-medium">{code}<span className="block text-2xs font-normal text-gray-400">{name}</span></span>
                              <i className="fa-solid fa-chevron-right text-[9px] text-gray-300" aria-hidden="true"></i>
                            </button>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <button type="button" onClick={openOrders} aria-label="Orders" title="Orders" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md border text-sm font-medium transition ${view === 'orders' ? 'border-blue-500 bg-blue-950 text-blue-200' : 'border-gray-700 text-gray-200 hover:border-gray-600 hover:bg-gray-900'}`}>
              <i className="fa-solid fa-bag-shopping text-gray-300" aria-hidden="true"></i>
            </button>
            {currentUser.isLoggedIn && currentUser.role === 'customer' && (
              <button type="button" onClick={openCustomerMessages} aria-label={`Messages${customerUnreadCount ? `, ${customerUnreadCount} unread` : ''}`} title="Messages" className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-md border text-sm font-medium transition ${view === 'messages' ? 'border-blue-500 bg-blue-950 text-blue-200' : 'border-gray-700 text-gray-200 hover:border-gray-600 hover:bg-gray-900'}`}>
                <i className="fa-solid fa-message text-gray-300" aria-hidden="true"></i>
                {customerUnreadCount > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{customerUnreadCount}</span>}
              </button>
            )}
            {currentUser.isLoggedIn && currentUser.role === 'customer' && (
              <NotificationBell
                darkHeader
                onNavigate={(target) => {
                  if (target === 'orders') openOrders();
                  if (target === 'messages') openCustomerMessages();
                }}
              />
            )}
            <button type="button" onClick={openAccountModal} aria-label={accountLabel} className="hidden min-h-11 min-w-11 justify-center items-center gap-1.5 rounded-md border border-gray-700 px-3 py-2 text-sm font-medium text-gray-200 transition hover:border-gray-600 hover:bg-gray-900 sm:flex">
              <i className={`fa-solid ${accountIcon} text-gray-400`} aria-hidden="true"></i><span className="hidden xl:inline">{accountLabel}</span>
            </button>
            <button type="button" onClick={() => setCartOpen(true)} aria-label={`Open basket, ${itemCount} items`} className="relative flex min-h-11 items-center gap-1.5 rounded-md border border-blue-700 bg-blue-700 px-2.5 py-2 xl:px-3 text-sm font-semibold text-white transition hover:bg-blue-800">
              <i className="fa-solid fa-basket-shopping" aria-hidden="true"></i>
              <span className="hidden xl:inline">Basket</span>
              <span className="tabular flex h-4.5 min-w-[1.125rem] items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-blue-700">{itemCount}</span>
            </button>
          </div>
        </div>
        <div className="flex gap-2 border-t border-gray-800 px-4 pb-2.5 pt-2 md:hidden">
          <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); if (view !== 'shop') setView('shop'); }} placeholder="Search delicacies, makers, regions..." aria-label="Search delicacies" className="min-w-0 flex-1 rounded-md border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-gray-100 placeholder:text-gray-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-900" />
          <button type="button" onClick={openAccountModal} aria-label={adminAuthenticated ? accountLabel : 'Account'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-gray-700 text-gray-200 hover:border-gray-600 hover:bg-gray-900 sm:hidden">
            <i className={`fa-solid ${accountIcon}`} aria-hidden="true"></i>
          </button>
        </div>
      </header>

      {view === 'shop' ? (
        <>
          <section className="relative overflow-hidden border-b border-gray-200 bg-white py-10 sm:py-14">
            {/* Banig (woven mat) geometric background — very subtle */}
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.035]" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern id="banig" x="0" y="0" width="16" height="16" patternUnits="userSpaceOnUse">
                  <path d="M0 8 L8 0 L16 8 L8 16 Z" fill="none" stroke="#374151" strokeWidth="0.75"/>
                  <path d="M4 4 L12 4 L12 12 L4 12 Z" fill="none" stroke="#374151" strokeWidth="0.4"/>
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#banig)"/>
            </svg>
            <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="max-w-2xl">
                <h1 className="font-serif text-3xl font-bold leading-tight text-gray-900 sm:text-4xl">Philippine regional delicacies, delivered.</h1>
                <p className="mt-3 text-sm leading-relaxed text-gray-600 sm:text-base">Regional Filipino delicacies featured from across the archipelago.</p>
                <p className="mt-2 text-xs leading-relaxed text-gray-500">Seller accounts and historical order activity on this school-project site are generated for presentation; payments and deliveries are not active.</p>
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-gray-400">Island group</span>
                  {[{ name: 'ALL', regions }, ...islandGroups].map(({ name, regions: members }) => {
                    const active = island === name;
                    const count = members.length;
                    const label = name !== 'ALL' ? `${name} (${count})` : count ? `All ${count} Regions` : 'All Regions';
                    return (
                      <button key={name} type="button" onClick={() => chooseIsland(name)} className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${active ? 'bg-gray-900 text-white' : 'border border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:text-gray-900'}`}>
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <main ref={productsSectionRef} className="scroll-mt-20 mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <div className="mb-5 flex flex-col justify-between gap-3 border-b border-gray-200 pb-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-gray-900">{shelfTitle}</h2>
              {catalogStatus === 'ready' && <span className="tabular rounded border border-gray-200 px-2 py-0.5 text-xs text-gray-500">{filteredProducts.length}</span>}
            </div>
            <p className="mt-0.5 text-sm text-gray-500">{shelfSubtitle}</p>
          </div>
          <div className="flex items-center gap-2.5">
            <label htmlFor="sortSelect" className="text-xs text-gray-500">Sort</label>
            <select id="sortSelect" value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-100">
              <option value="featured">Featured</option>
              <option value="price-low">Price: Low to High</option>
              <option value="price-high">Price: High to Low</option>
              <option value="rating">Highest Rated</option>
            </select>
            {(region !== 'ALL' || island !== 'ALL' || query) && <button type="button" onClick={resetFilters} className="rounded-md border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50">Clear filters</button>}
          </div>
        </div>

        {catalogStatus === 'loading' ? (
          <div role="status" className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            <span className="sr-only">Loading delicacies...</span>
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} aria-hidden="true" className="h-80 rounded-lg border border-gray-200 bg-gray-100 motion-safe:animate-pulse"></div>
            ))}
          </div>
        ) : catalogStatus === 'error' ? (
          <div role="alert" className="my-8 rounded-lg border border-red-200 bg-white px-6 py-16 text-center">
            <i className="fa-solid fa-triangle-exclamation mb-4 text-3xl text-red-400" aria-hidden="true"></i>
            <h3 className="text-base font-semibold text-gray-800">Delicacies could not be loaded</h3>
            <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500">Check your connection and that the marketplace server is running.</p>
            <button type="button" onClick={() => setReloadAttempt((attempt) => attempt + 1)} className="mt-4 min-h-11 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">Try again</button>
          </div>
        ) : filteredProducts.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {filteredProducts.map((product) => (
              <article key={product.id} className="group flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white transition-colors duration-200 hover:border-gray-300">
                <div className="relative h-44 w-full overflow-hidden bg-gray-100">
                  {/* The name below is the keyboard link, so the photo is skipped to avoid two stops per card. */}
                  <a href={productHash(product.id)} onClick={rememberShopPosition} tabIndex={-1} aria-hidden="true" className="block h-full">
                    <img src={product.image} alt={product.name} loading="lazy" onError={(event) => { event.currentTarget.src = FALLBACK_IMAGE; }} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                  </a>
                  {product.region && <span className="pointer-events-none absolute left-2 top-2 rounded bg-gray-900/75 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-white">{product.region} · {product.island}</span>}
                </div>
                {/* Thin amber weave accent — a nod to banig / rattan crafts */}
                <div className="h-[2px] bg-amber-100" />
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <p className="mb-1 flex items-center gap-1 text-2xs text-gray-400">
                      <i className="fa-solid fa-location-dot" aria-hidden="true"></i>{formatProductLocation(product)}
                      {product.stock <= 0
                        ? <span className="ml-auto font-medium text-red-600">Out of stock</span>
                        : <span className="ml-auto font-medium text-green-600">In stock</span>
                      }
                    </p>
                    <RatingSummary rating={product.rating} reviewCount={product.reviewCount} onOpen={() => openProductReviews(product)} />
                    <h3 className="text-sm font-semibold leading-snug text-gray-900">
                      <a href={productHash(product.id)} onClick={rememberShopPosition} className="rounded underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600">{product.name}</a>
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-gray-500">{product.description}</p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3">
                    <strong className="tabular text-base font-bold text-gray-900">{formatPeso(product.price)}</strong>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => openSellerContact(product)} className="flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-600 transition hover:border-gray-300 hover:bg-gray-50">
                        <i className="fa-solid fa-message text-gray-400" aria-hidden="true"></i>Seller
                      </button>
                      <button type="button" onClick={() => addToCart(product)} className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition ${product.stock <= 0 ? 'border border-red-200 bg-red-50 text-red-600 hover:bg-red-100' : 'bg-blue-700 text-white hover:bg-blue-800'}`}>
                        <i className={`fa-solid ${product.stock <= 0 ? 'fa-circle-exclamation' : 'fa-plus'}`} aria-hidden="true"></i>
                        {product.stock <= 0 ? 'Alternate' : 'Add'}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="my-8 rounded-lg border border-gray-200 bg-white px-6 py-16 text-center">
            <i className="fa-solid fa-magnifying-glass-location mb-4 text-3xl text-gray-300" aria-hidden="true"></i>
            <h3 className="text-base font-semibold text-gray-800">No delicacies found</h3>
            <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500">No products match your current filters or search terms.</p>
            <button type="button" onClick={resetFilters} className="mt-4 rounded-md border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">Reset filters</button>
          </div>
        )}
      </main>
    </>
  ) : view === 'product' ? (
        <ProductPage
          product={inventoryProducts.find((item) => String(item.id) === productId)}
          status={catalogStatus}
          inCart={cart.find((item) => String(item.id) === productId)?.quantity || 0}
          onBack={closeProduct}
          onRetry={() => setReloadAttempt((attempt) => attempt + 1)}
          onAdd={addToCart}
          onContactSeller={openSellerContact}
        />
  ) : view === 'messages' ? (
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
          <button type="button" onClick={() => setView('shop')} className="mb-5 inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 transition hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900">
            <i className="fa-solid fa-arrow-left text-[10px]" aria-hidden="true"></i>Back to marketplace
          </button>
          <div className="mb-6 border-b border-gray-200 pb-5">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-700">Your conversations</p>
            <h1 className="mt-1 font-serif text-3xl font-bold text-gray-900">Messages</h1>
            <p className="mt-1 text-sm text-gray-500">Reply to sellers and marketplace support from one place.</p>
          </div>
          <div className="mb-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => setCustomerMessageTab('sellers')} className={`rounded-md border px-3 py-2 text-xs font-semibold ${customerMessageTab === 'sellers' ? 'border-blue-700 bg-blue-50 text-blue-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>
              Seller messages <span className="ml-1 text-[10px]">{customerSellerThreads.length}</span>
            </button>
            <button type="button" onClick={() => setCustomerMessageTab('support')} className={`rounded-md border px-3 py-2 text-xs font-semibold ${customerMessageTab === 'support' ? 'border-blue-700 bg-blue-50 text-blue-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>
              Contact support <span className="ml-1 text-[10px]">{customerSupportThreads.length}</span>
            </button>
          </div>
          {customerMessageError && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{customerMessageError}</p>}
          {customerMessagesLoading ? (
            <div className="rounded-xl border border-gray-200 bg-white px-6 py-16 text-center text-sm text-gray-500">
              <i className="fa-solid fa-spinner fa-spin mr-2" aria-hidden="true"></i>Loading conversations...
            </div>
          ) : customerMessageTab === 'sellers' ? (
            customerSellerThreads.length ? (
              <div className="space-y-4">
                {customerSellerThreads.map((thread) => (
                  <article key={thread.threadId} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold text-gray-900">{thread.messages[0].productName}</h2>
                        <p className="mt-1 text-xs text-gray-500">
                          {thread.messages.find((message) => message.senderRole === 'seller')?.senderName || 'Seller'}
                          {' · '}Last message {new Date(thread.lastMessage.createdAt).toLocaleString()}
                        </p>
                      </div>
                      {thread.unreadCount > 0 && (
                        <button type="button" onClick={() => markCustomerMessageThreadRead('seller', thread.threadId)} className="rounded-md border border-gray-200 px-3 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50">
                          Mark {thread.unreadCount} as read
                        </button>
                      )}
                    </div>
                    <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-lg bg-gray-50 p-3">
                      {thread.messages.map((message) => (
                        <div key={message.id} className={`flex ${message.senderRole === 'customer' ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[85%] rounded-lg px-3 py-2 ${message.senderRole === 'customer' ? 'bg-blue-700 text-white' : 'border border-gray-200 bg-white text-gray-700'}`}>
                            <p className={`mb-1 text-[10px] font-semibold ${message.senderRole === 'customer' ? 'text-blue-100' : 'text-gray-500'}`}>
                              {message.senderRole === 'customer' ? 'You' : message.senderName} · {new Date(message.createdAt).toLocaleString()}
                            </p>
                            <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{message.message}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={(event) => sendCustomerMessageReply(event, 'seller', thread.threadId)} className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <textarea required maxLength={2000} rows={2} value={customerMessageReplyDrafts[`seller:${thread.threadId}`] || ''} onChange={(event) => setCustomerMessageReplyDrafts((drafts) => ({ ...drafts, [`seller:${thread.threadId}`]: event.target.value }))} placeholder="Write a reply to the seller..." className="min-w-0 flex-1 rounded-md border border-gray-200 px-3 py-2 text-xs focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                      <button type="submit" disabled={Boolean(sendingCustomerReply) || !(customerMessageReplyDrafts[`seller:${thread.threadId}`] || '').trim()} className="self-end rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                        {sendingCustomerReply === `seller:${thread.threadId}` ? 'Sending...' : 'Reply'}
                      </button>
                    </form>
                  </article>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 bg-white px-6 py-16 text-center">
                <i className="fa-solid fa-comments mb-4 text-3xl text-gray-300" aria-hidden="true"></i>
                <h2 className="text-base font-semibold text-gray-900">No seller conversations yet</h2>
                <p className="mt-1 text-sm text-gray-500">Use the Seller button on a product to start a conversation.</p>
                <button type="button" onClick={() => setView('shop')} className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">Browse products</button>
              </div>
            )
          ) : (
            customerSupportThreads.length ? (
              <div className="space-y-4">
                {customerSupportThreads.map((thread) => {
                  const ticketRequester = thread.messages.find((message) => message.senderRole === 'customer');
                  const ticketSubject = ticketRequester?.subject || 'Customer support request';
                  const ticketResolved = Boolean(thread.lastMessage.resolvedAt);
                  return (
                  <article key={thread.threadId} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold text-gray-900">{ticketSubject}</h2>
                        <p className="mt-1 text-xs text-gray-500">
                          {ticketRequester?.orderReference ? `Order ${ticketRequester.orderReference} · ` : ''}
                          Last message {new Date(thread.lastMessage.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${ticketResolved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                          {ticketResolved ? 'Resolved' : 'Open'}
                        </span>
                        {thread.unreadCount > 0 && (
                          <button type="button" onClick={() => markCustomerMessageThreadRead('support', thread.threadId)} className="rounded-md border border-gray-200 px-3 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50">
                            Mark {thread.unreadCount} as read
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-lg bg-gray-50 p-3">
                      {thread.messages.map((message) => (
                        <div key={message.id} className={`flex ${message.senderRole === 'customer' ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[85%] rounded-lg px-3 py-2 ${message.senderRole === 'customer' ? 'bg-blue-700 text-white' : 'border border-gray-200 bg-white text-gray-700'}`}>
                            <p className={`mb-1 text-[10px] font-semibold ${message.senderRole === 'customer' ? 'text-blue-100' : 'text-gray-500'}`}>
                              {message.senderRole === 'customer' ? 'You' : 'Marketplace administrator'} · {new Date(message.createdAt).toLocaleString()}
                            </p>
                            <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{message.message}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={(event) => sendCustomerMessageReply(event, 'support', thread.threadId)} className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <textarea required maxLength={2000} rows={2} value={customerMessageReplyDrafts[`support:${thread.threadId}`] || ''} onChange={(event) => setCustomerMessageReplyDrafts((drafts) => ({ ...drafts, [`support:${thread.threadId}`]: event.target.value }))} placeholder="Write a reply to marketplace support..." className="min-w-0 flex-1 rounded-md border border-gray-200 px-3 py-2 text-xs focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                      <button type="submit" disabled={Boolean(sendingCustomerReply) || !(customerMessageReplyDrafts[`support:${thread.threadId}`] || '').trim()} className="self-end rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                        {sendingCustomerReply === `support:${thread.threadId}` ? 'Sending...' : 'Reply'}
                      </button>
                    </form>
                    <p className="mt-2 text-[10px] text-gray-400">New replies appear here and in your notification inbox. Important updates may also be emailed.</p>
                  </article>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 bg-white px-6 py-16 text-center">
                <i className="fa-solid fa-headset mb-4 text-3xl text-gray-300" aria-hidden="true"></i>
                <h2 className="text-base font-semibold text-gray-900">No support conversations yet</h2>
                <p className="mt-1 text-sm text-gray-500">Send a question to marketplace support and replies will appear here.</p>
                <button type="button" onClick={() => openCustomerSupport()} className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">Contact support</button>
              </div>
            )
          )}
        </main>
  ) : view === 'orders' ? (
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => {
              setView('shop');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="mb-5 inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 transition hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900"
          >
            <i className="fa-solid fa-arrow-left text-[10px]" aria-hidden="true"></i>
            Back to marketplace
          </button>
          <div className="mb-6 flex flex-col gap-3 border-b border-gray-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-700">Your purchases</p>
              <h1 className="mt-1 font-serif text-3xl font-bold text-gray-900">My Orders</h1>
              <p className="mt-1 text-sm text-gray-500">Review purchases and track regional deliveries.</p>
            </div>
            <button type="button" onClick={() => setModal('tracking')} className="inline-flex items-center justify-center gap-2 rounded-md bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800">
              <i className="fa-solid fa-location-dot"></i>
              Track an order
            </button>
          </div>

          {myReviewsError && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">Your ratings could not be loaded: {myReviewsError}</p>}

          {marketplaceOrders.filter((order) => order.customerEmail === currentUser.email || order.customer === currentUser.name).length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {marketplaceOrders
                .filter((order) => order.customerEmail === currentUser.email || order.customer === currentUser.name)
                .map((order) => (
                  <article key={order.id} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Order number</p>
                        <h2 className="mt-1 font-mono text-base font-bold text-gray-900">{order.id}</h2>
                      </div>
                      <span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                        order.status === 'Delivered' ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : order.status === 'Cancelled' ? 'border-red-200 bg-red-50 text-red-700'
                          : order.status === 'Shipped' ? 'border-violet-200 bg-violet-50 text-violet-700'
                          : 'border-amber-200 bg-amber-50 text-amber-700'
                      }`}>{order.status}</span>
                    </div>
                    <div className="mt-5 grid grid-cols-3 gap-3 border-t border-gray-100 pt-4 text-xs">
                      <div><p className="text-gray-400">Date</p><p className="mt-1 font-semibold text-gray-700">{order.date}</p></div>
                      <div><p className="text-gray-400">Items</p><p className="mt-1 font-semibold text-gray-700">{order.items}</p></div>
                      <div><p className="text-gray-400">Total</p><p className="mt-1 font-bold text-gray-900">₱{Number(order.total).toLocaleString('en-PH')}</p></div>
                    </div>
                    <button type="button" onClick={() => { setTrackInputId(order.id); setActiveOrder({ orderId: order.id, totalAmount: order.totalAmount ?? order.total, products: order.products || [], deliveryAddress: order.deliveryAddress || null, paymentMethod: order.paymentMethod || order.payment, status: order.status }); setModal('tracking'); }} disabled={!isOrderTrackable(order)} title={!isOrderTrackable(order) ? 'This order is not ready for tracking' : 'Track this order'} className="mt-5 w-full rounded-md border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400">
                      <i className={`fa-solid ${isOrderTrackable(order) ? 'fa-route' : 'fa-lock'} mr-2 text-gray-400`} aria-hidden="true"></i>
                      {isOrderTrackable(order) ? 'Track this order' : 'Tracking unavailable'}
                    </button>
                    {order.status === 'Delivered' && order.products.some((item) => catalogById.has(String(item.id))) && (
                      <div className="mt-4 border-t border-gray-100 pt-3">
                        <h3 className="text-xs font-semibold text-gray-700">Rate your delicacies</h3>
                        <ul className="mt-1">
                          {order.products.filter((item) => catalogById.has(String(item.id))).map((item) => {
                            const rated = myReviews?.some((review) => review.productId === String(item.id));
                            const action = rated ? 'Edit rating' : 'Rate';
                            return (
                              <li key={item.id} className="flex items-center justify-between gap-3 py-1">
                                <span className="min-w-0 truncate text-xs text-gray-600">{item.name}</span>
                                <button type="button" onClick={() => openReviewForm(item)} disabled={!myReviews} aria-label={`${action}: ${item.name}`} className="min-h-11 shrink-0 rounded-md border border-gray-200 px-3 text-xs font-semibold text-gray-700 hover:border-gray-300 hover:bg-gray-50 disabled:cursor-wait disabled:text-gray-400">
                                  <i className="fa-solid fa-star mr-1.5 text-amber-500" aria-hidden="true"></i>{action}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </article>
                ))}
            </div>
          ) : (
            <div className="rounded-xl border border-gray-200 bg-white px-6 py-16 text-center">
              <i className="fa-solid fa-bag-shopping mb-4 text-3xl text-gray-300"></i>
              <h2 className="text-base font-semibold text-gray-900">No orders yet</h2>
              <p className="mt-1 text-sm text-gray-500">Delicacies you purchase will appear here.</p>
              <button type="button" onClick={() => setView('shop')} className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">Browse delicacies</button>
            </div>
          )}
        </main>
  ) : (
        <LazyView>
          <AboutPage
            onBackToShop={() => {
              setView('shop');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenFlowchart={() => setModal('flowchart')}
          />
        </LazyView>
      )}

      <footer className="mt-8 border-t border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-5 text-xs text-gray-400 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex flex-col gap-0.5">
            <span>© 2026 E-Baligya</span>
            <span className="text-gray-300">Handcrafted for the archipelago</span>
          </div>
          <div className="flex flex-wrap gap-4">
            <button type="button" onClick={() => { setView('about'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`hover:text-gray-700 transition ${view === 'about' ? 'font-semibold text-gray-900' : ''}`}>About</button>
            <button type="button" onClick={() => openCustomerSupport()} className="hover:text-gray-700">Contact support</button>
            <button type="button" onClick={openAccountModal} className="hover:text-gray-700">Account</button>
            {currentUser.isLoggedIn && currentUser.role === 'customer' ? (
              <button type="button" onClick={() => setLogoutConfirmOpen(true)} className="hover:text-gray-700">Log out</button>
            ) : (
              <a href="#admin" className="hover:text-gray-700">Admin sign in</a>
            )}
          </div>
        </div>
      </footer>

      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-black/40" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false); }}>
          <aside role="dialog" aria-modal="true" aria-label="Shopping basket" className="ml-auto flex h-full w-full max-w-[440px] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">Basket</h2>
                <p className="mt-0.5 text-xs text-gray-500"><span className="tabular">{itemCount}</span> items · <span className="tabular">{selectedItemCount}</span> selected</p>
              </div>
              <button type="button" onClick={() => setCartOpen(false)} aria-label="Close basket" className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><i className="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {cart.length > 0 && (
                <div className="mb-4 flex items-center justify-between border-b border-gray-100 pb-3">
                  <p className="text-xs text-gray-500">Select items to include in this order.</p>
                  <button type="button" onClick={() => setSelectedCartIds(
                    selectedCartIds.length === cart.length ? [] : cart.map((item) => item.id)
                  )} className="shrink-0 text-xs font-medium text-blue-700 hover:text-blue-800">
                    {selectedCartIds.length === cart.length ? 'Clear all' : 'Select all'}
                  </button>
                </div>
              )}
              {cart.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                  <i className="fa-solid fa-basket-shopping mb-4 text-3xl text-gray-200" aria-hidden="true"></i>
                  <h3 className="text-sm font-semibold text-gray-800">Basket is empty</h3>
                  <p className="mt-1 text-xs text-gray-500">Add a regional favorite to get started.</p>
                  <button type="button" onClick={continueBrowsing} className="mt-4 rounded-md bg-blue-700 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-800">Browse products</button>
                </div>
              ) : cart.map((item) => (
                <div key={item.id} className="flex items-start gap-3 border-b border-gray-100 pb-4">
                  <input
                    type="checkbox"
                    checked={selectedCartIds.includes(item.id)}
                    onChange={() => toggleCartItem(item.id)}
                    aria-label={`Select ${item.name} for checkout`}
                    className="mt-5 h-4 w-4 shrink-0 accent-blue-700"
                  />
                  <img src={photoFor(item)} alt="" onError={(event) => { event.currentTarget.src = FALLBACK_IMAGE; }} className="h-14 w-14 rounded-md border border-gray-200 object-cover" />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-xs font-semibold text-gray-900">{item.name}</h3>
                    <p className="mt-0.5 text-2xs text-gray-400">{item.region} · {item.island}</p>
                    <p className="tabular mt-1 text-sm font-bold text-gray-900">{formatPeso(item.price)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-center gap-2">
                    <div className="flex items-center gap-0.5 rounded-md border border-gray-200 bg-gray-50">
                      <button type="button" onClick={() => changeQuantity(item.id, -1)} aria-label={`Remove one ${item.name}`} className="flex h-7 w-7 items-center justify-center rounded-l-md text-gray-500 hover:bg-gray-100">−</button>
                      <span className="tabular min-w-[1.5rem] text-center text-xs font-semibold text-gray-800">{item.quantity}</span>
                      <button type="button" onClick={() => changeQuantity(item.id, 1)} aria-label={`Add one ${item.name}`} className="flex h-7 w-7 items-center justify-center rounded-r-md text-gray-500 hover:bg-gray-100">+</button>
                    </div>
                    <button type="button" onClick={() => removeFromCart(item.id)} aria-label={`Delete ${item.name} from cart`} title="Remove from cart" className="rounded p-1 text-gray-400 transition hover:bg-red-50 hover:text-red-600">
                      <i className="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {cart.length > 0 && (
              <div className="space-y-3 border-t border-gray-200 p-5">
                <p className="text-xs text-gray-500">A flat shipping fee of <span className="tabular">{formatPeso(shippingFeeRate)}</span> is added at checkout.</p>
                <button type="button" onClick={openCheckout} className="flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-800">
                  Checkout (<span className="tabular">{selectedItemCount}</span> selected) <i className="fa-solid fa-arrow-right text-xs" aria-hidden="true"></i>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {modal === 'out-of-stock' && selectedProduct && (
        <Modal title="Out of stock" icon="fa-boxes-stacked" onClose={() => setModal('')} size="max-w-md">
          <div className="text-center">
            <p className="text-sm font-semibold text-gray-800">{selectedProduct.name} is currently out of stock.</p>
            <p className="mt-1 text-xs text-gray-500">The regional MSME maker is preparing the next fresh batch.</p>
          </div>
          {(() => {
            const alternate = inventoryProducts.find((item) => item.id === selectedProduct.alternateId)
              || inventoryProducts.find((item) => item.island === selectedProduct.island && item.stock > 0);
            return alternate ? (
              <div className="mt-5 flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
                <img src={alternate.image} alt="" className="h-14 w-14 rounded-md object-cover" />
                <div className="min-w-0 flex-1"><strong className="block truncate text-xs text-gray-900">{alternate.name}</strong><span className="text-2xs text-gray-500">{alternate.region} · {alternate.maker}</span><strong className="tabular block text-sm text-gray-900">{formatPeso(alternate.price)}</strong></div>
                <button type="button" onClick={addAlternate} className="rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800">Add</button>
              </div>
            ) : <p className="mt-4 text-center text-xs text-gray-500">No in-stock alternative is available right now.</p>;
          })()}
        </Modal>
      )}

      {modal === 'seller-contact' && sellerContactProduct && (
        <Modal title="Contact seller" icon="fa-store" onClose={() => { setModal(sellerContactReturn); setSellerContactReturn(''); setSellerInquiryError(''); }} size="max-w-md">
          <div className="space-y-4">
            <section className="rounded-lg border border-gray-200 bg-gray-50 p-4">
              <p className="text-2xs font-semibold uppercase tracking-wide text-gray-400">Seller</p>
              <h3 className="mt-1 text-sm font-semibold text-gray-900">{sellerContactProduct.maker}</h3>
              {formatProductLocation(sellerContactProduct) && (
                <p className="mt-2 flex items-start gap-2 text-xs text-gray-600">
                  <i className="fa-solid fa-location-dot mt-0.5 text-gray-400" aria-hidden="true"></i>
                  <span>{formatProductLocation(sellerContactProduct)}</span>
                </p>
              )}
              <p className="mt-2 text-xs leading-relaxed text-gray-500">
                No direct contact listed. Send an inquiry through this form.
              </p>
            </section>
            <form onSubmit={submitSellerInquiry} className="space-y-3">
              <p className="text-xs text-gray-600">From <span className="font-medium text-gray-800">{currentUser.email}</span></p>
              <label className="block text-xs font-medium text-gray-700">Message about {sellerContactProduct.name}
                <textarea
                  required
                  minLength={1}
                  maxLength={2000}
                  rows="4"
                  value={sellerInquiryMessage}
                  onChange={(event) => setSellerInquiryMessage(event.target.value)}
                  placeholder="Write your question for the seller..."
                  className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </label>
              <p className="text-xs text-gray-400">The seller will see your message in their inbox and notification panel.</p>
              {sellerInquiryError && <p role="alert" className="text-xs font-medium text-red-600">{sellerInquiryError}</p>}
              <button type="submit" disabled={sellerInquirySending} className="w-full rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                <i className={`fa-solid ${sellerInquirySending ? 'fa-spinner fa-spin' : 'fa-paper-plane'} mr-1.5`} aria-hidden="true"></i>
                {sellerInquirySending ? 'Sending...' : 'Send message'}
              </button>
            </form>
          </div>
        </Modal>
      )}

      {modal === 'customer-support' && (
        <Modal title="Customer support" icon="fa-headset" onClose={() => setModal(supportReturnModal)} size="max-w-md">
          <form onSubmit={submitCustomerSupportRequest} className="space-y-3">
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Submitting as</p>
              <p className="mt-1 text-sm font-semibold text-gray-900">{currentUser.name}</p>
              <p className="mt-1 text-[11px] text-gray-500">Your account details are attached automatically. You can follow this ticket in Messages.</p>
            </div>
            {supportReturnModal === 'tracking' && (
              <p className="rounded-md border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600">
                Order <strong className="text-gray-800">{activeOrder.orderId}</strong>
              </p>
            )}
            <label className="block text-xs font-medium text-gray-700">Ticket title
              <input required name="subject" type="text" maxLength={180} value={supportSubject} onChange={(event) => setSupportSubject(event.target.value)} placeholder="Briefly summarize the issue" className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100" />
            </label>
            <label className="block text-xs font-medium text-gray-700">Describe your issue
              <textarea required name="message" rows="4" maxLength={2000} value={supportMessage} onChange={(event) => setSupportMessage(event.target.value)} placeholder="Describe your question or concern..." className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100"></textarea>
            </label>
            <p className="text-xs text-gray-400">Replies and resolution updates appear in your Messages inbox. Important updates may also be emailed.</p>
            {supportError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{supportError}</p>}
            <button type="submit" disabled={supportSending} className="w-full rounded-md bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60">
              <i className={`fa-solid ${supportSending ? 'fa-spinner fa-spin' : 'fa-paper-plane'} mr-1.5`} aria-hidden="true"></i>{supportSending ? 'Submitting...' : 'Submit support ticket'}
            </button>
          </form>
        </Modal>
      )}

      {modal === 'checkout' && (
        <Modal title="Checkout" icon="fa-cash-register" onClose={() => setModal('')}>
          <form onSubmit={placeOrder} className="space-y-5">
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Order items (<span className="tabular">{selectedItemCount}</span>)
              </h3>
              <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
                {selectedCartItems.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 rounded-md bg-white p-2.5">
                    <img src={photoFor(item)} alt="" onError={(event) => { event.currentTarget.src = FALLBACK_IMAGE; }} className="h-10 w-10 rounded-md border border-gray-200 object-cover" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-gray-800">{item.name}</p>
                      <p className="tabular text-2xs text-gray-400">Qty {item.quantity} · {formatPeso(item.price)} each</p>
                    </div>
                    <strong className="tabular text-xs text-gray-800">{formatPeso(item.price * item.quantity, 2)}</strong>
                  </div>
                ))}
                <div className="tabular mt-1 flex justify-between border-t border-gray-100 pt-2 text-xs text-gray-500">
                  <span>Items subtotal</span><span>{formatPeso(subtotal, 2)}</span>
                </div>
              </div>
            </section>
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Delivery address</h3>
              <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
                {savedAddresses.map((address) => (
                  <div key={address.id} className={`flex items-start gap-3 rounded-md border bg-white p-3 ${selectedCheckoutAddressId === address.id ? 'border-blue-400 ring-1 ring-blue-100' : 'border-gray-200'}`}>
                    <label className="flex min-w-0 flex-1 cursor-pointer gap-3">
                      <input type="radio" name="checkoutAddress" checked={selectedCheckoutAddressId === address.id} onChange={() => chooseCheckoutAddress(address.id)} className="mt-0.5 accent-blue-700" />
                      <span className="min-w-0 text-xs text-gray-700">
                        <span className="flex flex-wrap items-center gap-2 font-semibold text-gray-900">
                          {address.label || 'Address'} · {address.name}
                          {address.isDefault && <span className="rounded border border-gray-200 px-1.5 py-0.5 text-2xs font-medium text-gray-500">Default</span>}
                        </span>
                        <span className="mt-1 block text-gray-500">{address.phone} · {address.email || currentUser.email}</span>
                        <span className="mt-0.5 block text-gray-500">{formatDeliveryAddress(address)}</span>
                      </span>
                    </label>
                    <button type="button" onClick={() => editCheckoutAddress(address)} aria-label={`Edit ${address.label || 'saved'} delivery address`} title="Edit delivery contact and address" className="shrink-0 rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                      <i className="fa-solid fa-pen-to-square" aria-hidden="true"></i>
                    </button>
                  </div>
                ))}
                <label className={`flex cursor-pointer items-center gap-3 rounded-md border bg-white p-3 text-sm font-medium ${selectedCheckoutAddressId === 'new' ? 'border-blue-400 ring-1 ring-blue-100' : 'border-gray-200'}`}>
                  <input type="radio" name="checkoutAddress" checked={selectedCheckoutAddressId === 'new'} onChange={() => chooseCheckoutAddress('new')} className="accent-blue-700" />
                  <span><i className="fa-solid fa-plus mr-2 text-gray-400" aria-hidden="true"></i>Deliver to a new address</span>
                </label>
              </div>

              {(selectedCheckoutAddressId === 'new' || editingCheckoutAddressId === selectedCheckoutAddressId) && (
                <div className="mt-3 grid gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-gray-700">Recipient name
                    <input required autoComplete="name" value={checkoutAddress.name} onChange={(event) => { setCheckoutAddressError(''); setCheckoutAddress((address) => ({ ...address, name: event.target.value })); }} className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-gray-300 focus:outline-none" />
                  </label>
                  <label className="text-xs font-medium text-gray-700">Phone number
                    <input required type="tel" autoComplete="tel" placeholder="0917 123 4567" aria-invalid={Boolean(checkoutAddressError && !isValidPhilippinePhone(checkoutAddress.phone))} value={checkoutAddress.phone} onChange={(event) => { setCheckoutAddressError(''); setCheckoutAddress((address) => ({ ...address, phone: event.target.value })); }} className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-gray-300 focus:outline-none" />
                  </label>
                  <label className="text-xs font-medium text-gray-700 sm:col-span-2">Email address
                    <input required type="email" autoComplete="email" aria-invalid={Boolean(checkoutAddressError && !isValidEmail(checkoutAddress.email))} value={checkoutAddress.email} onChange={(event) => {
                      const email = event.target.value;
                      setCheckoutAddressError(email && !isValidEmail(email) ? 'Enter a valid email address for this delivery contact.' : '');
                      setCheckoutAddress((address) => ({ ...address, email }));
                    }} className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-gray-300 focus:outline-none" />
                  </label>
                  <label className="text-xs font-medium text-gray-700 sm:col-span-2">Street / Landmark
                    <input required autoComplete="street-address" aria-invalid={Boolean(checkoutAddressError && !checkoutAddress.address.trim())} value={checkoutAddress.address} onChange={(event) => { setCheckoutAddressError(''); setCheckoutAddress((address) => ({ ...address, address: event.target.value })); }} className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-gray-300 focus:outline-none" />
                  </label>
                  <LocationFields address={checkoutAddress} onChange={(updater) => {
                    setCheckoutAddress(updater);
                    setCheckoutAddressError('');
                  }} />
                  {currentUser.isLoggedIn && (
                    selectedCheckoutAddressId === 'new' && <div className="space-y-2 sm:col-span-2">
                      <label className="flex items-center gap-2 text-xs font-medium text-gray-600">
                        <input type="checkbox" checked={saveCheckoutAddress} onChange={(event) => {
                          setSaveCheckoutAddress(event.target.checked);
                          if (!event.target.checked) setMakeCheckoutAddressDefault(false);
                        }} className="accent-blue-700" />
                        Save this address to my address book
                      </label>
                      {saveCheckoutAddress && (
                        <label className="flex items-center gap-2 text-xs font-medium text-gray-600">
                          <input type="checkbox" checked={makeCheckoutAddressDefault} onChange={(event) => setMakeCheckoutAddressDefault(event.target.checked)} className="accent-blue-700" />
                          Set as my default address
                        </label>
                      )}
                    </div>
                  )}
                  {editingCheckoutAddressId && (
                    <div className="flex gap-2 sm:col-span-2">
                      <button type="button" onClick={() => { setEditingCheckoutAddressId(null); chooseCheckoutAddress(editingCheckoutAddressId); }} className="flex-1 rounded-md border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50">Cancel</button>
                      <button type="button" onClick={saveCheckoutAddressChanges} className="flex-1 rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800">Save changes</button>
                    </div>
                  )}
                </div>
              )}
              {checkoutAddressError && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{checkoutAddressError}</p>}
              <label className="mt-3 block text-xs font-medium text-gray-700">Delivery instructions <span className="font-normal text-gray-400">(optional)</span>
                <textarea rows="2" value={checkoutDeliveryNotes} onChange={(event) => setCheckoutDeliveryNotes(event.target.value)} placeholder="Gate code, landmark, or when to call" className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-gray-300 focus:outline-none" />
              </label>
            </section>
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Payment method</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {Object.entries(PAYMENT_METHOD_LABELS).map(([method, label]) => (
                  <label key={method} className={`flex cursor-pointer items-center gap-2 rounded-md border bg-white px-3 py-3 text-xs font-semibold ${paymentMethodPreference === method ? 'border-blue-500 bg-blue-50 text-blue-800 ring-1 ring-blue-100' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value={method}
                      checked={paymentMethodPreference === method}
                      onChange={() => setPaymentMethodPreference(method)}
                      className="accent-blue-700"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-gray-500">This saves your payment preference with the order. Payment collection and delivery are not active.</p>
            </section>
            <div className="rounded-lg border border-gray-200 p-3 text-sm">
              <div className="mb-2 flex justify-between gap-3 text-xs text-gray-400">
                <span>Destination</span>
                <span className="text-right font-medium text-gray-600">{formatDeliveryAddress(checkoutAddress)}</span>
              </div>
              <div className="tabular flex justify-between text-gray-600"><span>Subtotal</span><span>{formatPeso(subtotal, 2)}</span></div>
              <div className="tabular mt-1 flex justify-between text-gray-600"><span>Shipping (flat fee)</span><span>{formatPeso(shipping, 2)}</span></div>
              <div className="tabular mt-2 flex justify-between border-t border-gray-100 pt-2 font-semibold text-gray-900"><span>Total</span><span>{formatPeso(total, 2)}</span></div>
            </div>
            <div className="flex gap-3 border-t border-gray-100 pt-4">
              <button type="button" onClick={() => setModal('')} className="flex-1 rounded-md border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Cancel</button>
              <button type="submit" disabled={paymentLoading} className="flex flex-1 items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-60">
                {paymentLoading ? <><i className="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Placing order...</> : <><i className="fa-solid fa-bag-shopping" aria-hidden="true"></i> Place order</>}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'tracking' && (
        <Modal title="Track pasalubong" icon="fa-location-dot" onClose={() => setModal('')} size="max-w-5xl">
          <div className="space-y-4">
            <form onSubmit={performTrackingLookup} className="flex flex-col gap-2 sm:flex-row">
              <label className="sr-only" htmlFor="tracking-order-id">Order ID</label>
              <div className="relative flex-1">
                <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-gray-400" aria-hidden="true"></i>
                <input id="tracking-order-id" value={trackInputId} onChange={(event) => setTrackInputId(event.target.value)} placeholder="Enter order number" className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2.5 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-100" />
              </div>
              <button type="submit" className="rounded-lg bg-gray-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-gray-800">Track package</button>
            </form>

            <div className="grid overflow-hidden rounded-xl border border-gray-200 bg-white lg:grid-cols-[1.45fr_.75fr]">
              <section className="relative min-h-[330px] overflow-hidden bg-[#071b2d] sm:min-h-[390px]">
                <div ref={trackingMapRef} className="absolute inset-0 h-full w-full" aria-label="Interactive delivery route map"></div>
                <div className="pointer-events-none absolute left-14 top-4 z-[500] max-w-[calc(100%-4.5rem)] rounded-lg border border-white/20 bg-slate-950/80 px-3 py-2 text-white backdrop-blur-md">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-teal-200">Approximate route</p>
                  <p className="mt-0.5 text-xs font-semibold leading-relaxed">{trackingMapMessage}</p>
                </div>
              </section>

              <section className="bg-[#101823] p-5 text-white sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-300">
                      {!hasTrackedOrder ? 'Order tracking' : trackingStatus === 'Pending' ? 'Order received' : trackingStatus === 'Processing' ? 'Preparing your order' : trackingStatus === 'Shipped' ? 'With the courier' : trackingStatus === 'Delivered' ? 'Delivery complete' : 'Order cancelled'}
                    </p>
                    <h3 className="mt-2 text-xl font-bold">{hasTrackedOrder ? trackingStatus : 'No order selected'}</h3>
                  </div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-teal-300/30 bg-teal-400/10 text-teal-300">
                    <i className="fa-solid fa-truck-fast"></i>
                  </span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-300">
                  {!hasTrackedOrder ? 'Enter an order number above to see its progress.'
                    : trackingStatus === 'Delivered' ? 'This order has been delivered.'
                    : trackingStatus === 'Cancelled' ? 'This order will not be delivered.'
                    : arrivalEstimate ? <>Estimated arrival <strong className="text-white">{arrivalEstimate}</strong></>
                    : 'No arrival estimate is available for this order.'}
                </p>

                <div className="mt-7 grid grid-cols-4 items-center">
                  {[
                    ['Placed', 'fa-basket-shopping'],
                    ['Processing', 'fa-box'],
                    ['Shipped', 'fa-truck-fast'],
                    ['Delivered', 'fa-house']
                  ].map(([label, icon], index) => (
                    <div key={label} className="relative text-center">
                      {index > 0 && <span className={`absolute right-1/2 top-4 h-1 w-full ${index < completedTrackingSteps ? 'bg-teal-400' : 'bg-slate-600'}`} />}
                      <span className={`relative z-10 mx-auto flex h-8 w-8 items-center justify-center rounded-full border-4 border-[#101823] text-[11px] ${index < completedTrackingSteps ? 'bg-teal-400 text-gray-950' : 'bg-slate-600 text-slate-300'}`}>
                        <i className={`fa-solid ${icon}`}></i>
                      </span>
                      <p className={`mt-2 text-[10px] font-semibold ${index < completedTrackingSteps ? 'text-teal-300' : 'text-slate-500'}`}>{label}</p>
                    </div>
                  ))}
                </div>

                {hasTrackedOrder && (
                  <div className="mt-7 rounded-lg border border-white/10 bg-white/[0.04] p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Order number</p>
                      <button type="button" onClick={() => navigator.clipboard?.writeText(activeOrder.orderId)} className="text-slate-400 hover:text-white" aria-label="Copy order number"><i className="fa-solid fa-copy"></i></button>
                    </div>
                    <p className="tabular mt-1 font-mono text-lg font-bold text-white">{activeOrder.orderId}</p>
                  </div>
                )}

                {activeOrder.deliveryAddress && (
                  <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.04] p-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Delivering to</p>
                    <p className="mt-2 text-sm font-semibold">{activeOrder.deliveryAddress.name}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">{activeOrder.deliveryAddress.address}, {activeOrder.deliveryAddress.city}, {activeOrder.deliveryAddress.province}</p>
                  </div>
                )}
              </section>
            </div>
            <p className="px-1 text-[11px] leading-relaxed text-gray-500">
              The pin marks the city or municipality center, not the exact building. Only the city and province are sent for location lookup; your street address stays in the order details. Live courier GPS is not connected.
            </p>

            <div className="grid gap-3 lg:grid-cols-[1fr_.65fr]">
              <section className="rounded-xl border border-gray-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900">Shipment journey</h3>
                  <span className="rounded-full bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700">Order status</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  {[
                    ['Order placed', 'Received by marketplace', 'fa-check'],
                    ['Processing', 'Being prepared by seller', 'fa-box'],
                    ['Shipped', 'Handed to courier', 'fa-truck'],
                    ['Delivered', 'Received by customer', 'fa-location-dot']
                  ].map(([title, description, icon], index) => {
                    const complete = index < completedTrackingSteps;
                    return (
                    <div key={title} className={`rounded-lg border p-3 ${complete ? 'border-teal-100 bg-teal-50/50' : 'border-gray-200 bg-gray-50'}`}>
                      <i className={`fa-solid ${icon} text-sm ${complete ? 'text-teal-600' : 'text-gray-400'}`}></i>
                      <p className="mt-2 text-xs font-semibold text-gray-900">{title}</p>
                      <p className="mt-0.5 text-[10px] text-gray-500">{description}</p>
                    </div>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-xl border border-gray-200 bg-white p-4">
                <h3 className="text-sm font-semibold text-gray-900">Need assistance?</h3>
                <div className={`mt-3 grid gap-2 ${activeOrderProducts.length ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <button type="button" onClick={() => openCustomerSupport('tracking')} className="rounded-lg border border-gray-200 px-3 py-3 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                    <i className="fa-solid fa-headset mb-1 block text-base text-gray-400"></i>Support
                  </button>
                  {activeOrderProducts.length > 0 && (
                    <button type="button" onClick={() => contactOrderSeller(activeOrderProducts[0])} className="rounded-lg border border-gray-200 px-3 py-3 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                      <i className="fa-solid fa-store mb-1 block text-base text-gray-400"></i>Seller
                    </button>
                  )}
                </div>
              </section>
            </div>

            {activeOrder.products?.length > 0 && (
              <section className="rounded-xl border border-gray-200 bg-white p-4">
                <h3 className="mb-3 text-sm font-semibold text-gray-900">Package contents</h3>
                <div className="divide-y divide-gray-100">
                  {activeOrder.products.map((product) => (
                    <div key={product.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0"><p className="truncate text-xs font-semibold text-gray-900">{product.name}</p><p className="mt-0.5 text-[10px] text-gray-500">{product.quantity} × {formatPeso(product.price)}</p></div>
                      <strong className="shrink-0 text-xs text-gray-900">{formatPeso(product.price * product.quantity)}</strong>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </Modal>
      )}

      {modal === 'review' && reviewTarget && (
        <Modal title={`Rate ${reviewTarget.name}`} icon="fa-star" onClose={() => setModal('')} size="max-w-md">
          <ReviewForm
            key={reviewTarget.productId}
            initial={myReviews?.find((review) => review.productId === reviewTarget.productId)}
            onSubmit={submitReview}
            onCancel={() => setModal('')}
          />
        </Modal>
      )}

      {modal === 'reviews' && reviewsProduct && (
        <Modal title={`Reviews of ${reviewsProduct.name}`} icon="fa-star" onClose={() => setModal('')} size="max-w-md">
          <ProductReviews productId={reviewsProduct.id} />
        </Modal>
      )}

      {modal === 'admin-login' && (
        <Modal
          title="Administrator sign in"
          icon="fa-shield-halved"
          onClose={() => { setModal(''); window.location.hash = ''; }}
          size="max-w-md"
          hideHeader
        >
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <PhilippineSun className="h-10 w-10" />
              <div>
                <p className="font-serif text-xl font-bold text-gray-900">E-Baligya</p>
                <p className="text-[10px] font-bold uppercase tracking-widest text-amber-600">Restricted Admin Access</p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-gray-500">
              This area is restricted to authorized E-Baligya administrators.
            </p>
            <form onSubmit={submitAdminLogin} className="space-y-4">
              <label className="block text-xs font-semibold text-gray-700">
                Username
                <input name="adminEmail" type="text" required autoComplete="username" placeholder="admin" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
              </label>
              <label className="block text-xs font-semibold text-gray-700">
                Password
                <input name="adminPassword" type="password" required autoComplete="current-password" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
              </label>
              {adminLoginError && (
                <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700" role="alert">
                  {adminLoginError}
                </p>
              )}
              <button type="submit" className="w-full rounded-md bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-gray-800">
                Sign in securely
              </button>
              <button type="button" onClick={() => { setModal(''); window.location.hash = ''; }} className="w-full text-xs font-medium text-gray-500 hover:text-gray-800">
                Return to marketplace
              </button>
            </form>
          </div>
        </Modal>
      )}

      {modal === 'auth' && (
        <Modal
          title={authTab === 'forgot' ? 'Reset your password' : currentUser.isLoggedIn ? 'Customer profile' : 'Your account'}
          icon="fa-user"
          onClose={() => setModal('')}
          size="max-w-md"
          hideHeader={authTab === 'forgot' || !currentUser.isLoggedIn || currentUser.role === 'customer'}
        >
          {currentUser.isLoggedIn && currentUser.role === 'seller' && authTab !== 'forgot' ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                <p className="font-semibold text-gray-900">{currentUser.name}</p>
                <p className="mt-1 text-xs text-gray-500">{currentUser.email}</p>
                <p className="mt-3 text-xs text-gray-600">Seller account status: <strong>{currentUser.sellerStatus || 'pending'}</strong></p>
              </div>
              <button type="button" onClick={() => { setModal(''); setView('seller'); }} className="w-full rounded-md bg-blue-700 px-4 py-3 text-xs font-semibold text-white hover:bg-blue-800">Open seller portal</button>
              <button type="button" onClick={logoutSeller} className="w-full rounded-md border border-gray-200 px-4 py-3 text-xs font-semibold text-gray-700 hover:bg-gray-50">Sign out</button>
            </div>
          ) : currentUser.isLoggedIn && authTab !== 'forgot' ? (
            <div className="space-y-5">
              <header className="space-y-4 pr-8">
                <div className="flex items-center gap-3">
                  <PhilippineSun className="h-10 w-10 shrink-0" />
                  <div>
                    <p className="font-serif text-xl font-bold tracking-tight text-gray-900">E-Baligya</p>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-600">Customer Profile</p>
                  </div>
                </div>
                <div>
                  <h3 className="text-xl font-bold tracking-tight text-[#0F172A]">Your Account</h3>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500">Manage your personal details and delivery addresses.</p>
                </div>
              </header>

              <div role="group" aria-label="Customer profile sections" className="flex rounded-xl bg-gray-100 p-1">
                <button
                  type="button"
                  aria-pressed={customerProfileTab === 'profile'}
                  onClick={() => setCustomerProfileTab('profile')}
                  className={`flex-1 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${customerProfileTab === 'profile' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                >
                  Profile Details
                </button>
                <button
                  type="button"
                  aria-pressed={customerProfileTab === 'addresses'}
                  onClick={() => setCustomerProfileTab('addresses')}
                  className={`flex-1 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${customerProfileTab === 'addresses' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                >
                  Delivery Addresses
                </button>
              </div>

              {customerProfileTab === 'profile' ? (
                <div className="space-y-4">
                  <div className="flex min-w-0 items-center gap-3 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                    <label title="Change profile photo" className="group relative block h-14 w-14 shrink-0 cursor-pointer overflow-hidden rounded-full focus-within:ring-2 focus-within:ring-amber-500 focus-within:ring-offset-2">
                      {profilePhotoPreview || currentUser.profileImage ? (
                        <img src={profilePhotoPreview || currentUser.profileImage} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center rounded-full bg-amber-100 text-sm font-semibold text-amber-900">
                          {currentUser.name.split(' ').slice(0, 2).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-[#0F172A]/60 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                        <i className="fa-solid fa-pen-to-square text-sm"></i>
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        aria-label="Change profile photo"
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          if (!file) return;
                          event.target.value = '';
                          if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                            notify('Choose a JPG, PNG, or WebP profile photo.', 'error');
                            return;
                          }
                          if (file.size > 5 * 1024 * 1024) {
                            notify('Profile photos must be 5 MB or smaller.', 'error');
                            return;
                          }
                          setProfileDraft(currentUser);
                          setProfileEdit(true);
                          setProfilePhotoFile(file);
                          setProfilePhotoPreview(URL.createObjectURL(file));
                        }}
                      />
                    </label>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold capitalize text-[#0F172A]">{currentUser.name}</p>
                      <p title={currentUser.email} className="mt-0.5 truncate text-xs text-gray-500">{currentUser.email}</p>
                      <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-semibold text-amber-800">
                        <i className="fa-solid fa-circle-check" aria-hidden="true"></i>
                        Verified Customer
                      </span>
                    </div>
                  </div>

                  {!profileEdit ? (
                    <>
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">First name</p>
                            <p className="mt-1 truncate text-sm font-semibold text-gray-800">{currentUser.firstName || currentUser.name.split(' ')[0] || ''}</p>
                          </div>
                          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Last name</p>
                            <p className="mt-1 truncate text-sm font-semibold text-gray-800">{currentUser.lastName || currentUser.name.split(' ').slice(1).join(' ') || ''}</p>
                          </div>
                        </div>
                        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Phone</p>
                          <p className="mt-1 text-sm font-semibold text-gray-800">{currentUser.phone}</p>
                        </div>
                        <div className="min-w-0 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Email</p>
                          <p title={currentUser.email} className="mt-1 truncate text-sm font-semibold text-gray-800">{currentUser.email}</p>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <button
                          type="button"
                          onClick={() => { setProfileDraft(currentUser); setProfileEdit(true); }}
                          className="w-full rounded-lg bg-[#0F172A] px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
                        >
                          <i className="fa-solid fa-pen-to-square mr-2" aria-hidden="true"></i>
                          Edit Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => setLogoutConfirmOpen(true)}
                          className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                        >
                          Logout
                        </button>
                      </div>
                    </>
                  ) : (
                    <form onSubmit={saveProfile} className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-[11px] font-semibold text-gray-600">
                          First Name
                          <input required minLength={1} maxLength={80} autoComplete="given-name" value={profileDraft.firstName || ''} onChange={(event) => setProfileDraft((draft) => ({ ...draft, firstName: event.target.value }))} className="mt-1.5 block w-full min-w-0 border-0 bg-transparent p-0 text-sm font-medium text-gray-900 outline-none focus:ring-0" />
                        </label>
                        <label className="block rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-[11px] font-semibold text-gray-600">
                          Last Name
                          <input required minLength={1} maxLength={80} autoComplete="family-name" value={profileDraft.lastName || ''} onChange={(event) => setProfileDraft((draft) => ({ ...draft, lastName: event.target.value }))} className="mt-1.5 block w-full min-w-0 border-0 bg-transparent p-0 text-sm font-medium text-gray-900 outline-none focus:ring-0" />
                        </label>
                      </div>
                      <label className="block rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-[11px] font-semibold text-gray-600">
                        Phone
                        <input required type="tel" autoComplete="tel" value={profileDraft.phone} onChange={(event) => setProfileDraft((draft) => ({ ...draft, phone: event.target.value }))} className="mt-1.5 block w-full min-w-0 border-0 bg-transparent p-0 text-sm font-medium text-gray-900 outline-none focus:ring-0" />
                      </label>
                      <label className="block rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-[11px] font-semibold text-gray-600">
                        Email
                        <input required type="email" autoComplete="email" value={profileDraft.email} onChange={(event) => setProfileDraft((draft) => ({ ...draft, email: event.target.value }))} className="mt-1.5 block w-full min-w-0 border-0 bg-transparent p-0 text-sm font-medium text-gray-900 outline-none focus:ring-0" />
                      </label>

                      <div className="flex gap-3 pt-1">
                        <button type="button" onClick={() => { setProfileEdit(false); setProfileDraft(currentUser); setProfilePhotoFile(null); setProfilePhotoPreview(''); }} className="flex-1 rounded-lg border border-gray-200 bg-white px-4 py-3 text-xs font-semibold text-gray-700 hover:bg-gray-50">Cancel</button>
                        <button type="submit" className="flex-1 rounded-lg bg-[#0F172A] px-4 py-3 text-xs font-semibold text-white hover:bg-slate-800">Save changes</button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <section className="space-y-3 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#0F172A]">Delivery addresses</h3>
                      <p className="mt-0.5 text-xs text-gray-500">Manage saved destinations and choose a default for checkout.</p>
                    </div>
                    <button type="button" onClick={() => {
                      setAddressDraft({ label: '', name: currentUser.name, phone: currentUser.phone, email: currentUser.email, address: '', barangay: '', city: '', province: '', isDefault: savedAddresses.length === 0 });
                      setEditingAddressId(null);
                      setAddressBookError('');
                      setAddressFormOpen(true);
                    }} className="shrink-0 rounded-lg bg-[#0F172A] px-3 py-2 text-[10px] font-semibold text-white hover:bg-slate-800">
                      <i className="fa-solid fa-plus mr-1" aria-hidden="true"></i>Add address
                    </button>
                  </div>
                  {savedAddresses.length ? savedAddresses.map((address) => (
                    <article key={address.id} className="rounded-lg border border-[#E5E7EB] bg-white p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs font-semibold text-gray-800">{address.label || 'Address'} · {address.name}</p>
                            {address.isDefault && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-semibold uppercase text-amber-800">Default</span>}
                          </div>
                          <p className="mt-1 text-[11px] text-gray-600">{address.phone}</p>
                          <p className="mt-1 break-all text-[11px] text-gray-600">{address.email || currentUser.email}</p>
                          <p className="mt-1 text-[11px] text-gray-600">{formatDeliveryAddress(address)}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {!address.isDefault && <button type="button" onClick={() => setDefaultDeliveryAddress(address.id)} className="text-[10px] font-semibold text-gray-700 hover:text-gray-950">Set default</button>}
                          <button type="button" onClick={() => startAddressEdit(address)} className="text-[10px] font-semibold text-gray-600 hover:text-gray-900">Edit</button>
                          <button type="button" onClick={() => removeDeliveryAddress(address.id)} className="text-[10px] font-semibold text-rose-600 hover:text-rose-800">Remove</button>
                        </div>
                      </div>
                    </article>
                  )) : <p className="rounded-lg border border-[#E5E7EB] bg-white p-3 text-xs text-gray-500">No saved addresses yet. Add one to speed up checkout.</p>}

                  {addressFormOpen && (
                    <form onSubmit={saveAddressToBook} className="space-y-3 rounded-lg border border-[#E5E7EB] bg-white p-3">
                      <h4 className="text-xs font-semibold text-gray-800">{editingAddressId ? 'Edit address' : 'Add a new address'}</h4>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-[10px] font-semibold text-gray-600">Address label
                          <input required value={addressDraft.label} onChange={(event) => setAddressDraft((draft) => ({ ...draft, label: event.target.value }))} placeholder="Home, Work, Vacation..." className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-normal" />
                        </label>
                        <label className="text-[10px] font-semibold text-gray-600">Recipient name
                          <input required value={addressDraft.name} onChange={(event) => setAddressDraft((draft) => ({ ...draft, name: event.target.value }))} className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-normal" />
                        </label>
                        <label className="text-[10px] font-semibold text-gray-600">Phone number
                          <input required type="tel" value={addressDraft.phone} onChange={(event) => setAddressDraft((draft) => ({ ...draft, phone: event.target.value }))} className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-normal" />
                        </label>
                        <label className="text-[10px] font-semibold text-gray-600 sm:col-span-2">Email address
                          <input required type="email" autoComplete="email" aria-invalid={Boolean(addressBookError && !isValidEmail(addressDraft.email))} value={addressDraft.email} onChange={(event) => {
                            const email = event.target.value;
                            setAddressBookError(email && !isValidEmail(email) ? 'Enter a valid email address for this delivery contact.' : '');
                            setAddressDraft((draft) => ({ ...draft, email }));
                          }} className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-normal" />
                        </label>
                        <label className="text-[10px] font-semibold text-gray-600 sm:col-span-2">Street / Landmark
                          <input required aria-invalid={Boolean(addressBookError)} value={addressDraft.address} onChange={(event) => { setAddressBookError(''); setAddressDraft((draft) => ({ ...draft, address: event.target.value })); }} className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-normal" />
                        </label>
                        <LocationFields address={addressDraft} onChange={(updater) => {
                          setAddressDraft(updater);
                          setAddressBookError('');
                        }} compact />
                      </div>
                      <label className="flex items-center gap-2 text-[10px] font-medium text-gray-600">
                        <input type="checkbox" checked={addressDraft.isDefault} onChange={(event) => setAddressDraft((draft) => ({ ...draft, isDefault: event.target.checked }))} className="accent-amber-600" />
                        Set as my default address
                      </label>
                      {addressBookError && <p role="alert" className="text-xs font-medium text-red-600">{addressBookError}</p>}
                      <div className="flex gap-2">
                        <button type="button" onClick={() => { setAddressFormOpen(false); setEditingAddressId(null); setAddressBookError(''); }} className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-[10px] font-semibold text-gray-700">Cancel</button>
                        <button type="submit" className="flex-1 rounded-lg bg-[#0F172A] px-3 py-2 text-[10px] font-semibold text-white hover:bg-slate-800">{editingAddressId ? 'Save address' : 'Add address'}</button>
                      </div>
                    </form>
                  )}
                </section>
              )}
            </div>
          ) : authTab === 'forgot' ? (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <PhilippineSun className="h-10 w-10" />
                <div>
                  <p className="font-serif text-xl font-bold text-gray-900">E-Baligya</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-amber-600">{activeAuthRole === 'seller' ? 'Seller account' : 'Customer account'}</p>
                </div>
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">
                  {resetStep === 'verify' ? 'Verify your email' : resetStep === 'password' ? 'Choose a new password' : 'Reset your password'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-gray-500">
                  {resetStep === 'request'
                    ? 'We will send a one-time code to the email address on your account.'
                    : resetStep === 'verify'
                      ? 'Enter the 6-digit code sent to your email. You can choose a new password only after the code is verified. If you do not receive a code, check your email address and spam folder.'
                      : 'Your email is verified. Choose a new password to finish resetting your account.'}
                </p>
              </div>
              <form key="forgot-password" onSubmit={submitPasswordReset} className="space-y-4">
                {resetStep !== 'password' && (
                  <label className="block text-xs font-semibold text-gray-700">Email address
                    <input required name="resetEmail" type="email" autoComplete="email" value={resetEmail} readOnly={resetStep === 'verify'} onChange={(event) => { setResetEmail(event.target.value); setResetMessage(''); setResetError(''); }} placeholder="you@example.com" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 read-only:bg-gray-50" />
                  </label>
                )}
                {resetStep === 'password' && <p className="break-all rounded-md border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">Verified email: {resetEmail}</p>}
                {resetStep === 'verify' && (
                  <label className="block text-xs font-semibold text-gray-700">6-digit verification code
                    <input required name="resetCode" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={resetCode} onChange={(event) => { setResetCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setResetError(''); }} placeholder="000000" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal tracking-[0.3em] focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                  </label>
                )}
                {resetStep === 'password' && (
                  <>
                    <label className="block text-xs font-semibold text-gray-700">New password
                      <input required name="resetPassword" type="password" autoComplete="new-password" minLength={6} maxLength={72} value={resetPassword} onChange={(event) => { setResetPassword(event.target.value); setResetError(''); }} placeholder="At least 6 characters" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                    </label>
                    <label className="block text-xs font-semibold text-gray-700">Confirm new password
                      <input required name="resetPasswordConfirmation" type="password" autoComplete="new-password" minLength={6} maxLength={72} value={resetPasswordConfirmation} onChange={(event) => { setResetPasswordConfirmation(event.target.value); setResetError(''); }} placeholder="Re-enter your new password" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                    </label>
                  </>
                )}
                {resetMessage && <p role="status" className="rounded-md border border-blue-100 bg-blue-50 p-3 text-xs text-blue-800">{resetMessage}</p>}
                {resetError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">{resetError}</p>}
                <button type="submit" disabled={resetLoading} className="w-full rounded-md bg-brand-blue px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60">
                  {resetLoading ? 'Please wait...' : resetStep === 'request' ? 'Send reset code' : resetStep === 'verify' ? 'Verify code' : 'Change password'}
                </button>
                <div className="flex items-center justify-between text-xs">
                  {resetStep !== 'request' ? (
                    <button type="button" onClick={() => {
                      setResetStep('request');
                      setResetToken('');
                      setResetCode('');
                      setResetMessage('');
                      setResetError('');
                      setResetPassword('');
                      setResetPasswordConfirmation('');
                    }} className="font-medium text-gray-500 hover:text-gray-800">
                      {resetStep === 'verify' ? 'Use another email' : 'Start over'}
                    </button>
                  ) : <span />}
                  <button type="button" onClick={() => { setAuthError(''); setAuthTab('login'); clearPasswordReset(); }} className="font-medium text-gray-500 hover:text-gray-800">Return to sign in</button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <PhilippineSun className="h-10 w-10" />
                <div>
                  <p className="font-serif text-xl font-bold text-gray-900">E-Baligya</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-amber-600">{activeAuthRole === 'seller' ? 'Seller account' : 'Customer account'}</p>
                </div>
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">{authTab === 'login' ? 'Welcome back' : 'Create your account'}</h3>
                <p className="mt-1 text-xs leading-relaxed text-gray-500">{authTab === 'login' ? activeAuthRole === 'seller' ? 'Sign in to manage your store, products, orders, and customer messages.' : 'Sign in to manage your orders and discover regional favorites.' : authRole === 'seller' ? 'Register your MSME store. Product listings are available after administrator approval.' : 'Join E-Baligya to shop authentic delicacies from across the Philippines.'}</p>
              </div>
              <div className="rounded-lg bg-gray-100 p-1">
                <div className="flex rounded-md">
                  {['login', 'register'].map((tab) => (
                    <button key={tab} type="button" onClick={() => { setAuthError(''); setAuthTab(tab); }} className={`flex-1 rounded-md py-2.5 text-xs font-semibold capitalize transition ${authTab === tab ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>
                      {tab === 'login' ? 'Log in' : 'Create account'}
                    </button>
                  ))}
                </div>
              </div>

              <form key={`${authTab}-${authRole}`} onSubmit={submitAuth} className="space-y-4">
                {authTab === 'register' && (
                  <>
                    <label className="block text-xs font-semibold text-gray-700">Account type
                      <select value={authRole} onChange={(event) => {
                        setAuthRole(event.target.value);
                        setSellerRegistrationLocation(NO_SELLER_LOCATION);
                      }} className="mt-1.5 w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm font-normal">
                        <option value="customer">Customer</option>
                        <option value="seller">MSME seller</option>
                      </select>
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-semibold text-gray-700">First name
                        <input required name="firstName" autoComplete="given-name" minLength={1} maxLength={80} placeholder="First name" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                      </label>
                      <label className="block text-xs font-semibold text-gray-700">Last name
                        <input required name="lastName" autoComplete="family-name" minLength={1} maxLength={80} placeholder="Last name" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                      </label>
                    </div>
                    <label className="block text-xs font-semibold text-gray-700">Phone number
                      <input required name="phone" type="tel" autoComplete="tel" placeholder="+63 917 123 4567" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                    </label>
                    {authRole === 'seller' && (
                      <>
                        <label className="block text-xs font-semibold text-gray-700">Store name
                          <input required name="storeName" minLength={2} maxLength={160} placeholder="Registered store or MSME name" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal" />
                        </label>
                        <LocationFields
                          address={sellerRegistrationLocation}
                          onChange={setSellerRegistrationLocation}
                          labels={{ province: 'Business province', city: 'City / municipality', barangay: 'Barangay' }}
                        />
                        <p className="text-[10px] text-gray-500">Your product region and island group are assigned from the province.</p>
                        <div className="space-y-3 rounded-md border border-blue-100 bg-blue-50 p-3 sm:col-span-2">
                          <p className="text-xs font-semibold text-blue-900">Seller verification documents</p>
                          <p className="text-[10px] leading-relaxed text-blue-800">Upload a business permit and a government-issued ID (PDF, JPG, or PNG; up to 5 MB each). These are kept private and can only be reviewed by the administrator.</p>
                          <label className="block text-xs font-semibold text-gray-700">Business permit
                            <input required name="businessPermit" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="mt-1.5 block w-full text-xs font-normal text-gray-600 file:mr-3 file:rounded-md file:border-0 file:bg-white file:px-3 file:py-2 file:text-xs file:font-semibold file:text-gray-700" />
                          </label>
                          <label className="block text-xs font-semibold text-gray-700">Government-issued ID
                            <input required name="governmentId" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="mt-1.5 block w-full text-xs font-normal text-gray-600 file:mr-3 file:rounded-md file:border-0 file:bg-white file:px-3 file:py-2 file:text-xs file:font-semibold file:text-gray-700" />
                          </label>
                        </div>
                      </>
                    )}
                  </>
                )}
                <label className="block text-xs font-semibold text-gray-700">{authTab === 'login' ? 'Email' : 'Email address'}
                  {authTab === 'login' ? (
                    <span className="relative mt-1.5 block">
                      {loginEmailSuggestion && (
                        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 z-0 flex items-center whitespace-pre text-sm font-normal">
                          <span className="text-transparent">{loginEmail}</span><span className="text-gray-400">{loginEmailSuggestion}</span>
                        </span>
                      )}
                      <input required name="email" type="text" autoComplete="email" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} onBlur={(event) => setLoginEmail(completeGmailAddress(event.currentTarget.value))} placeholder="Enter your email" className="relative z-10 mt-0 w-full rounded-md border border-gray-200 bg-transparent px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                    </span>
                  ) : (
                    <input required name="email" type="email" autoComplete="email" defaultValue={currentUser.email || ''} placeholder="you@example.com" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                  )}
                </label>
                <label className="block text-xs font-semibold text-gray-700">Password
                  <input required name="password" type="password" autoComplete={authTab === 'login' ? 'current-password' : 'new-password'} minLength={authTab === 'login' ? undefined : 6} maxLength={authTab === 'login' ? undefined : 72} placeholder={authTab === 'login' ? 'Enter your password' : 'At least 6 characters'} className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                </label>
                {authTab === 'login' ? (
                  <div className="text-right">
                    <button type="button" onClick={startPasswordReset} className="text-xs font-semibold text-gray-700 hover:text-gray-900">Forgot password?</button>
                  </div>
                ) : (
                  <label className="block text-xs font-semibold text-gray-700">Confirm password
                    <input required name="confirmPassword" type="password" autoComplete="new-password" minLength={6} maxLength={72} placeholder="Re-enter your password" className="mt-1.5 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                  </label>
                )}
                {authError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{authError}</p>}
                <button type="submit" className="w-full rounded-md bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-gray-800">{authTab === 'login' ? 'Sign in' : 'Create account'}</button>
              </form>
              {authTab === 'login' && authLoginRole === 'customer' && (
                <p className="border-t border-gray-100 pt-4 text-center text-xs text-gray-500">
                  Seller?{' '}
                  <button type="button" onClick={openSellerLogin} className="font-semibold text-gray-800 underline-offset-2 hover:underline">
                    Seller sign in
                  </button>
                </p>
              )}
            </div>
          )}
        </Modal>
      )}

      {logoutConfirmOpen && (
        <Modal title="Confirm logout" icon="fa-right-from-bracket" onClose={() => {
          if (!logoutLoading) setLogoutConfirmOpen(false);
        }} size="max-w-sm">
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-gray-600">Are you sure you want to log out of your customer account?</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setLogoutConfirmOpen(false)} disabled={logoutLoading} className="rounded-md border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60">Cancel</button>
              <button type="button" onClick={confirmCustomerLogout} disabled={logoutLoading} className="rounded-md bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60">{logoutLoading ? 'Logging out…' : 'Log out'}</button>
            </div>
          </div>
        </Modal>
      )}

      {modal === 'flowchart' && (
        <Modal title="System flowchart specification" icon="fa-diagram-project" onClose={() => setModal('')} size="max-w-2xl">
          <p className="text-sm leading-relaxed text-gray-600">Generated presentation records and inventory changes are stored by the marketplace backend. This school project does not collect payments; administrators can update order and shipping statuses.</p>
          <ol className="mt-5 space-y-3">
            {[
              ['Browse regional shelves', 'Filter by island group or region, search products, and compare prices and ratings.'],
              ['Check stock & basket', 'The backend validates the live product stock when checkout begins.'],
              ['Checkout', 'Orders save the selected COD, GCash, or Card preference and update stock; payments are not processed.'],
              ['Seller shipping updates', 'Sellers update fulfillment through delivered, and customers can track their orders.'],
              ['Rate delivered orders', 'Customers score taste, packaging, and freshness. Scores and comments appear on the product and in the seller console.']
            ].map(([title, text], index) => <li key={title} className="flex gap-3 rounded-md border border-gray-200 p-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-900 text-xs font-semibold text-white">{index + 1}</span><div><h3 className="text-xs font-semibold text-gray-900">{title}</h3><p className="mt-0.5 text-xs text-gray-500">{text}</p></div></li>)}
          </ol>
        </Modal>
      )}

      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-[min(90vw,24rem)] flex-col gap-2">
        {toasts.map((toast) => {
          const colors = {
            info: 'border-blue-200',
            success: 'border-emerald-200',
            warning: 'border-amber-200',
            error: 'border-rose-200'
          };
          const icons = {
            info: 'fa-circle-info text-blue-500',
            success: 'fa-circle-check text-emerald-500',
            warning: 'fa-triangle-exclamation text-amber-500',
            error: 'fa-circle-xmark text-rose-500'
          };
          return <div key={toast.id} className={`flex items-center gap-2.5 rounded-lg border bg-white px-4 py-3 text-xs text-gray-800 shadow-sm ${colors[toast.type]}`}>
            <i className={`fa-solid ${icons[toast.type]}`} aria-hidden="true"></i><span className="font-medium">{toast.message}</span>
          </div>;
        })}
      </div>
    </div>
  );
}

export default App;
