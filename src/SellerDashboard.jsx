import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from './api.js';
import PhilippineSun from './PhilippineSun.jsx';
import Modal from './Modal.jsx';
import { ProductReviews, RatingSummary } from './Reviews.jsx';
import SalesOverview from './SalesOverview.jsx';
import { groupMessageThreads } from './messageThreads.js';

const formatPeso = (amount) => new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 0
}).format(amount);

const formatStatus = (status) => ({
  awaiting_payment: 'Awaiting payment',
  payment_failed: 'Payment failed',
  pending: 'Pending',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled'
})[status] || status;

const NEXT_ORDER_STATUS = {
  pending: 'processing',
  processing: 'shipped',
  shipped: 'delivered'
};

const formatDate = (date) => {
  const parsedDate = new Date(date);
  return Number.isNaN(parsedDate.getTime())
    ? ''
    : new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }).format(parsedDate);
};

const formatSellerLocation = (user) => [
  user.sellerRegion,
  user.sellerIsland,
  user.sellerProvince,
  user.sellerCity,
  user.sellerBarangay ? `Brgy. ${user.sellerBarangay}` : ''
].filter(Boolean).join(' · ');

const formatProductLocation = (product) => [
  product.region,
  product.province,
  product.city,
  product.barangay ? `Brgy. ${product.barangay}` : ''
].filter(Boolean).join(' · ');

const initialProduct = {
  name: '',
  price: '',
  stock: '',
  description: ''
};

const SELLER_NAV_ITEMS = [
  ['overview', 'chart-line', 'Overview'],
  ['products', 'boxes-stacked', 'Products'],
  ['orders', 'receipt', 'Orders'],
  ['messages', 'comments', 'Customer messages'],
  ['admin', 'headset', 'Admin messages']
];

const fieldClassName = 'mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm font-normal text-gray-900 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100';

export default function SellerDashboard({ user, onBrowse, onLogout, onProductCreated }) {
  const [products, setProducts] = useState([]);
  const [reviewsProduct, setReviewsProduct] = useState(null);
  const [orders, setOrders] = useState([]);
  const [messages, setMessages] = useState([]);
  const [adminMessages, setAdminMessages] = useState([]);
  const [messageReplyDrafts, setMessageReplyDrafts] = useState({});
  const [adminMessageDraft, setAdminMessageDraft] = useState('');
  const [sendingMessageThreadId, setSendingMessageThreadId] = useState('');
  const [sendingAdminMessage, setSendingAdminMessage] = useState('');
  const [form, setForm] = useState(initialProduct);
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const imageInputRef = useRef(null);
  const [error, setError] = useState('');
  const [orderError, setOrderError] = useState('');
  const [orderNotice, setOrderNotice] = useState('');
  const [newOrderNotice, setNewOrderNotice] = useState(null);
  const [messageError, setMessageError] = useState('');
  const [notice, setNotice] = useState('');
  const knownOrderIds = useRef(new Set());
  const orderFeedInitialized = useRef(false);
  const approved = user.sellerStatus === 'approved';
  const stats = useMemo(() => {
    const productSales = new Map(products.map((product) => [product.id, {
      product,
      unitsOrdered: 0,
      orderValue: 0
    }]));
    const recordedOrders = orders.filter((order) => order.paymentStatus === 'demo' && order.status !== 'cancelled');

    for (const order of recordedOrders) {
      for (const item of order.items) {
        const sales = productSales.get(item.productId);
        if (!sales) continue;
        sales.unitsOrdered += item.quantity;
        sales.orderValue += item.unitPrice * item.quantity;
      }
    }

    const productPerformance = [...productSales.values()]
      .sort((left, right) => right.unitsOrdered - left.unitsOrdered || left.product.name.localeCompare(right.product.name));

    return {
      activeListings: products.filter((product) => product.status === 'active').length,
      recordedOrders: recordedOrders.length,
      unitsOrdered: productPerformance.reduce((total, item) => total + item.unitsOrdered, 0),
      orderValue: productPerformance.reduce((total, item) => total + item.orderValue, 0),
      openOrders: recordedOrders.filter((order) => !['delivered', 'cancelled'].includes(order.status)).length,
      productPerformance
    };
  }, [orders, products]);
  const messageThreads = useMemo(() => groupMessageThreads(messages, 'seller'), [messages]);
  const adminMessageThreads = useMemo(() => groupMessageThreads(adminMessages, 'seller'), [adminMessages]);
  const adminUnreadCount = adminMessageThreads.reduce((count, thread) => count + thread.unreadCount, 0);

  const updateSellerOrders = (nextOrders) => {
    const newOrders = orderFeedInitialized.current
      ? nextOrders.filter((order) => !knownOrderIds.current.has(order.id))
      : [];
    knownOrderIds.current = new Set(nextOrders.map((order) => order.id));
    orderFeedInitialized.current = true;
    setOrders(nextOrders);
    if (newOrders.length) {
      setNewOrderNotice({ count: newOrders.length, orderNumber: newOrders[0].orderNumber });
    }
  };

  const loadSellerMessages = async () => {
    setLoadingMessages(true);
    setMessageError('');
    try {
      const [messagePayload, adminMessagePayload] = await Promise.all([
        apiRequest('/seller/messages'),
        apiRequest('/seller/support/messages')
      ]);
      setMessages(messagePayload.messages || []);
      setAdminMessages(adminMessagePayload.messages || []);
    } catch (requestError) {
      setMessageError(requestError.message);
    } finally {
      setLoadingMessages(false);
    }
  };

  const loadSellerData = async () => {
    try {
      const [productPayload, orderPayload] = await Promise.all([
        apiRequest('/seller/products'),
        apiRequest('/seller/orders')
      ]);
      setProducts(productPayload.products || []);
      updateSellerOrders(orderPayload.orders || []);
      setError('');
      await loadSellerMessages();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSellerData();
  }, []);

  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    const refreshOrders = async () => {
      if (!active || !orderFeedInitialized.current || requestInFlight) return;
      requestInFlight = true;
      try {
        const payload = await apiRequest('/seller/orders');
        if (active) {
          updateSellerOrders(payload.orders || []);
          setOrderError('');
        }
      } catch (requestError) {
        if (active) setOrderError(requestError.message);
      } finally {
        requestInFlight = false;
      }
    };
    const intervalId = window.setInterval(refreshOrders, 10_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'admin') return undefined;
    let active = true;
    const refreshAdminMessages = async () => {
      try {
        const payload = await apiRequest('/seller/support/messages');
        if (active) setAdminMessages(payload.messages || []);
      } catch (requestError) {
        if (active) setMessageError(requestError.message);
      }
    };
    const intervalId = window.setInterval(refreshAdminMessages, 10_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [activeTab]);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview('');
      return undefined;
    }
    const previewUrl = URL.createObjectURL(imageFile);
    setImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [imageFile]);

  useEffect(() => {
    if (!reviewsProduct) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setReviewsProduct(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [reviewsProduct]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const markMessageAsRead = async (threadId) => {
    setMessageError('');
    try {
      const { message } = await apiRequest(`/seller/messages/${encodeURIComponent(threadId)}/read`, { method: 'PATCH' });
      setMessages((current) => current.map((item) =>
        item.threadId === threadId && item.senderRole === 'customer'
          ? { ...item, readAt: message.readAt }
          : item
      ));
    } catch (requestError) {
      setMessageError(requestError.message);
    }
  };

  const sendSellerReply = async (event, threadId) => {
    event.preventDefault();
    const text = (messageReplyDrafts[threadId] || '').trim();
    if (!text || sendingMessageThreadId) return;
    setSendingMessageThreadId(threadId);
    setMessageError('');
    try {
      const { message } = await apiRequest(`/seller/messages/${encodeURIComponent(threadId)}/replies`, {
        method: 'POST',
        body: { message: text }
      });
      setMessages((current) => [...current, message]);
      setMessageReplyDrafts((drafts) => ({ ...drafts, [threadId]: '' }));
    } catch (requestError) {
      setMessageError(requestError.message);
    } finally {
      setSendingMessageThreadId('');
    }
  };

  const markAdminThreadAsRead = async (threadId) => {
    setMessageError('');
    try {
      const { readAt } = await apiRequest(`/seller/support/messages/${encodeURIComponent(threadId)}/read`, { method: 'PATCH' });
      setAdminMessages((current) => current.map((item) =>
        item.threadId === threadId && item.senderRole === 'admin' ? { ...item, readAt } : item
      ));
    } catch (requestError) {
      setMessageError(requestError.message);
    }
  };

  const sendAdminMessage = async (event, threadId = '') => {
    event.preventDefault();
    const text = threadId
      ? (messageReplyDrafts[`admin:${threadId}`] || '').trim()
      : adminMessageDraft.trim();
    if (!text || sendingAdminMessage) return;
    setSendingAdminMessage(threadId || 'new');
    setMessageError('');
    try {
      const endpoint = threadId
        ? `/seller/support/messages/${encodeURIComponent(threadId)}/replies`
        : '/seller/support/messages';
      const { message } = await apiRequest(endpoint, { method: 'POST', body: { message: text } });
      setAdminMessages((current) => [...current, message]);
      if (threadId) {
        setMessageReplyDrafts((drafts) => ({ ...drafts, [`admin:${threadId}`]: '' }));
      } else {
        setAdminMessageDraft('');
      }
    } catch (requestError) {
      setMessageError(requestError.message);
    } finally {
      setSendingAdminMessage('');
    }
  };

  const submitProduct = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const productForm = new FormData();
      productForm.append('name', form.name);
      productForm.append('price', form.price);
      productForm.append('stock', form.stock);
      productForm.append('description', form.description);
      if (imageFile) productForm.append('imageFile', imageFile);
      const { product } = await apiRequest('/seller/products', {
        method: 'POST',
        body: productForm
      });
      onProductCreated?.(product);
      setForm(initialProduct);
      setImageFile(null);
      if (imageInputRef.current) imageInputRef.current.value = '';
      setNotice('Product listing added to the marketplace.');
      await loadSellerData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const clearImageSelection = () => {
    setImageFile(null);
    if (imageInputRef.current) imageInputRef.current.value = '';
  };

  const refreshSellerData = async () => {
    setRefreshing(true);
    await loadSellerData();
    setRefreshing(false);
  };

  const advanceOrderStatus = async (order) => {
    const nextStatus = NEXT_ORDER_STATUS[order.status];
    if (!nextStatus) return;

    setUpdatingOrderId(order.id);
    setOrderError('');
    setOrderNotice('');
    try {
      const { order: updatedOrder } = await apiRequest(`/seller/orders/${encodeURIComponent(order.id)}/status`, {
        method: 'PATCH',
        body: { status: nextStatus }
      });
      setOrders((current) => current.map((item) => item.id === order.id
        ? { ...item, status: updatedOrder.sellerStatus }
        : item));
      setOrderNotice(`${order.orderNumber} moved to ${formatStatus(updatedOrder.sellerStatus)}.`);
    } catch (requestError) {
      setOrderError(requestError.message);
    } finally {
      setUpdatingOrderId('');
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 font-sans text-gray-900">
      {notice && (
        <div className="fixed right-4 top-20 z-[70] flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-4 py-3 text-xs font-semibold text-emerald-700 shadow-lg" role="status">
          <i className="fa-solid fa-circle-check" aria-hidden="true"></i>
          {notice}
          <button type="button" onClick={() => setNotice('')} className="ml-2 text-gray-400 hover:text-gray-700" aria-label="Dismiss notification">
            <i className="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>
      )}
      {newOrderNotice && (
        <div className="fixed bottom-4 right-4 z-[70] flex max-w-sm items-center gap-3 rounded-lg border border-blue-200 bg-white px-4 py-3 text-xs text-gray-700 shadow-lg" role="status" aria-live="polite">
          <i className="fa-solid fa-bag-shopping text-blue-700" aria-hidden="true"></i>
          <span>
            <strong className="block text-gray-900">
              {newOrderNotice.count} new order{newOrderNotice.count === 1 ? '' : 's'} received
            </strong>
            {newOrderNotice.orderNumber && <span className="mt-0.5 block text-gray-500">{newOrderNotice.orderNumber}</span>}
          </span>
          <button type="button" onClick={() => { setActiveTab('orders'); setNewOrderNotice(null); }} className="shrink-0 rounded-md bg-blue-700 px-2.5 py-1.5 font-semibold text-white hover:bg-blue-800">
            View orders
          </button>
          <button type="button" onClick={() => setNewOrderNotice(null)} className="text-gray-400 hover:text-gray-700" aria-label="Dismiss new order notification">
            <i className="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>
      )}

      <aside className="fixed inset-y-0 left-0 z-50 hidden w-64 flex-col border-r border-gray-800 bg-gray-950 text-gray-300 lg:flex">
        <button type="button" onClick={onBrowse} className="flex h-16 items-center gap-2.5 border-b border-gray-800 px-5 text-left">
          <PhilippineSun className="h-8 w-8" />
          <span>
            <span className="block font-serif text-lg font-bold text-white">E-Baligya</span>
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-amber-400">Seller Console</span>
          </span>
        </button>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Seller console navigation">
          {SELLER_NAV_ITEMS.map(([key, icon, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setActiveTab(key);
                if (key === 'orders') setNewOrderNotice(null);
              }}
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${activeTab === key ? 'bg-blue-700 text-white' : 'text-gray-400 hover:bg-gray-900 hover:text-white'}`}
              aria-current={activeTab === key ? 'page' : undefined}
            >
              <i className={`fa-solid fa-${icon} w-4 text-center ${activeTab === key ? 'text-blue-200' : 'text-gray-500'}`} aria-hidden="true"></i>
              {label}
              {key === 'messages' && messageThreads.some((thread) => thread.unreadCount > 0) && (
                <span className="ml-auto rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">
                  {messageThreads.reduce((count, thread) => count + thread.unreadCount, 0)}
                </span>
              )}
              {key === 'admin' && adminUnreadCount > 0 && (
                <span className="ml-auto rounded-full bg-blue-500 px-2 py-0.5 text-[10px] font-bold text-white">{adminUnreadCount}</span>
              )}
              {key === 'orders' && newOrderNotice && (
                <span className="ml-auto rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">{newOrderNotice.count}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="border-t border-gray-800 p-3">
          <div className="px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Signed in as</p>
            <p className="mt-1 truncate text-xs font-semibold text-white">{user.name}</p>
            <p className="mt-0.5 truncate text-[11px] text-gray-500">{user.email}</p>
          </div>
          <button type="button" onClick={onBrowse} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-gray-400 hover:bg-gray-900 hover:text-white">
            <i className="fa-solid fa-store w-4 text-center" aria-hidden="true"></i>
            Back to marketplace
          </button>
          <button type="button" onClick={onLogout} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-gray-400 hover:bg-gray-900 hover:text-white">
            <i className="fa-solid fa-arrow-right-from-bracket w-4 text-center" aria-hidden="true"></i>
            Sign out
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-gray-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button type="button" onClick={onBrowse} className="lg:hidden" aria-label="Back to marketplace">
              <PhilippineSun className="h-8 w-8" />
            </button>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-gray-400">E-Baligya Management</p>
              <h1 className="text-lg font-semibold text-gray-900">{SELLER_NAV_ITEMS.find(([key]) => key === activeTab)?.[2] || 'Overview'}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={refreshSellerData} disabled={refreshing} className="rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">
              <i className={`fa-solid ${refreshing ? 'fa-spinner fa-spin' : 'fa-rotate-right'} mr-1.5`} aria-hidden="true"></i>
              <span className="hidden sm:inline">{refreshing ? 'Refreshing' : 'Refresh'}</span>
            </button>
            <button type="button" onClick={onBrowse} className="hidden rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 sm:block">
              View store
            </button>
            <button type="button" onClick={onLogout} className="rounded-md bg-gray-950 px-3 py-2 text-xs font-semibold text-white hover:bg-gray-800 lg:hidden">
              Sign out
            </button>
          </div>
        </header>

        <nav className="sticky top-16 z-30 flex gap-1 overflow-x-auto border-b border-gray-200 bg-white px-3 py-2 lg:hidden" aria-label="Seller console navigation">
          {SELLER_NAV_ITEMS.map(([key, icon, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setActiveTab(key);
                if (key === 'orders') setNewOrderNotice(null);
              }}
              className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold ${activeTab === key ? 'bg-blue-700 text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              aria-current={activeTab === key ? 'page' : undefined}
            >
              <i className={`fa-solid fa-${icon}`} aria-hidden="true"></i>
              {label}
              {key === 'messages' && messageThreads.some((thread) => thread.unreadCount > 0) && (
                <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                  {messageThreads.reduce((count, thread) => count + thread.unreadCount, 0)}
                </span>
              )}
              {key === 'admin' && adminUnreadCount > 0 && (
                <span className="rounded-full bg-blue-500 px-1.5 py-0.5 text-[9px] font-bold text-white">{adminUnreadCount}</span>
              )}
              {key === 'orders' && newOrderNotice && (
                <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-bold text-white">{newOrderNotice.count}</span>
              )}
            </button>
          ))}
        </nav>

        <main className="mx-auto max-w-[1440px] space-y-6 p-4 sm:p-6 lg:p-8">
          {!approved && (
            <section className="rounded-lg border border-amber-200 bg-amber-50 p-5">
              <h2 className="text-sm font-semibold text-amber-900">Seller account {user.sellerStatus || 'pending'}</h2>
              <p className="mt-1 text-xs leading-relaxed text-amber-800">
                An administrator must review and approve your seller account before you can publish products. You can sign in again later to check its status.
              </p>
            </section>
          )}
          {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>}

          {activeTab === 'overview' && (approved ? (
            <div className="space-y-6">
              <section>
                <div className="mb-3">
                  <h2 className="text-sm font-semibold text-gray-900">Store overview</h2>
                  <p className="mt-1 text-xs text-gray-500">Order activity includes generated records; values are not collected revenue.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                  {[
                    ['Active listings', stats.activeListings, 'Products visible in the marketplace', 'boxes-stacked', 'bg-blue-50 text-blue-700'],
                    ['Orders', stats.recordedOrders, 'Non-cancelled orders containing your products', 'bag-shopping', 'bg-amber-50 text-amber-700'],
                    ['Units ordered', stats.unitsOrdered, 'Units across recorded orders', 'cubes-stacked', 'bg-violet-50 text-violet-700'],
                    ['Order value', formatPeso(stats.orderValue), 'Not paid or collected', 'chart-line', 'bg-emerald-50 text-emerald-700'],
                    ['Open orders', stats.openOrders, 'Pending, processing, or shipped', 'truck-fast', 'bg-orange-50 text-orange-700']
                  ].map(([label, value, description, icon, styles]) => (
                    <article key={label} className="rounded-lg border border-gray-200 bg-white p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-medium text-gray-500">{label}</p>
                          <p className="mt-2 text-2xl font-bold tracking-tight text-gray-900">{value}</p>
                        </div>
                        <span className={`grid h-10 w-10 place-items-center rounded-lg ${styles}`}><i className={`fa-solid fa-${icon}`} aria-hidden="true"></i></span>
                      </div>
                      <p className="mt-3 text-[11px] text-gray-400">{description}</p>
                    </article>
                  ))}
                </div>
              </section>

              <SalesOverview orders={orders} title="Your 30-day sales overview" />

              <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                <div className="border-b border-gray-100 px-5 py-4">
                  <h2 className="text-sm font-semibold text-gray-900">Product performance</h2>
                  <p className="mt-0.5 text-xs text-gray-400">Historical figures are generated; no payments are processed.</p>
                </div>
                {stats.productPerformance.some((item) => item.unitsOrdered > 0) ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400">
                        <tr><th className="px-5 py-3 font-semibold">Product</th><th className="px-5 py-3 font-semibold">Units ordered</th><th className="px-5 py-3 font-semibold">Order value</th><th className="px-5 py-3 font-semibold">Stock</th></tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {stats.productPerformance.filter((item) => item.unitsOrdered > 0).map(({ product, unitsOrdered, orderValue }) => (
                          <tr key={product.id} className="hover:bg-gray-50">
                            <td className="px-5 py-3.5 font-semibold text-gray-800">{product.name}</td>
                            <td className="px-5 py-3.5 text-gray-600">{unitsOrdered}</td>
                            <td className="px-5 py-3.5 text-gray-600">{formatPeso(orderValue)}</td>
                            <td className="px-5 py-3.5 text-gray-600">{product.stock}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="p-5 text-sm text-gray-500">Product performance will appear after orders are recorded.</p>}
              </section>
            </div>
          ) : (
            <section className="rounded-lg border border-gray-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-gray-900">Welcome, {user.name}</h2>
              <p className="mt-1 text-xs text-gray-500">Your dashboard metrics and product publishing tools will be available after approval.</p>
            </section>
          ))}

          {activeTab === 'products' && (
            <div className="space-y-6">
              {approved && (
                <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                  <div className="border-b border-gray-100 px-5 py-4">
                    <h2 className="text-sm font-semibold text-gray-900">Add a product</h2>
                    <p className="mt-0.5 text-xs text-gray-400">Products use the location from your seller registration.</p>
                  </div>
                  <div className="p-5">
                    <div className="rounded-md border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">
                      <span className="font-semibold">Product location:</span> {formatSellerLocation(user)}
                    </div>
                    <form onSubmit={submitProduct} className="mt-5 grid gap-4 sm:grid-cols-2">
                      <label className="text-xs font-semibold text-gray-700 sm:col-span-2">Product name
                        <input required minLength={2} maxLength={180} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={fieldClassName} />
                      </label>
                      <label className="text-xs font-semibold text-gray-700">Price (PHP)
                        <input required type="number" min="1" max="10000000" step="1" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} className={fieldClassName} />
                      </label>
                      <label className="text-xs font-semibold text-gray-700">Stock quantity
                        <input required type="number" min="0" max="1000000" step="1" value={form.stock} onChange={(event) => setForm({ ...form, stock: event.target.value })} className={fieldClassName} />
                      </label>
                      <label className="text-xs font-semibold text-gray-700 sm:col-span-2">Description
                        <textarea rows="3" maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className={fieldClassName} />
                      </label>
                      <div className="sm:col-span-2">
                        <span className="text-xs font-semibold text-gray-700">Product image <span className="font-normal text-gray-400">(optional)</span></span>
                        <label htmlFor="seller-product-image" className="mt-1 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center transition hover:border-blue-300 hover:bg-blue-50/50">
                          <input
                            ref={imageInputRef}
                            id="seller-product-image"
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="sr-only"
                            onChange={(event) => {
                              const selectedFile = event.target.files?.[0] || null;
                              if (selectedFile && !['image/jpeg', 'image/png', 'image/webp'].includes(selectedFile.type)) {
                                setImageFile(null);
                                setError('Choose a JPG, PNG, or WebP product image.');
                                event.target.value = '';
                                return;
                              }
                              if (selectedFile && selectedFile.size > 5 * 1024 * 1024) {
                                setImageFile(null);
                                setError('Product images must be 5 MB or smaller.');
                                event.target.value = '';
                                return;
                              }
                              setError('');
                              setImageFile(selectedFile);
                            }}
                          />
                          {imagePreview ? (
                            <img src={imagePreview} alt="Product image preview" className="mb-3 h-36 w-full max-w-sm rounded-md object-cover" />
                          ) : (
                            <span className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-white text-gray-400 shadow-sm">
                              <i className="fa-solid fa-cloud-arrow-up text-lg" aria-hidden="true"></i>
                            </span>
                          )}
                          <span className="text-xs font-semibold text-gray-800">{imageFile ? imageFile.name : 'Choose an image to upload'}</span>
                          <span className="mt-1 text-[11px] text-gray-500">JPG, PNG, or WebP · maximum 5 MB</span>
                        </label>
                        {imageFile && (
                          <button type="button" onClick={clearImageSelection} className="mt-2 text-xs font-semibold text-red-700 hover:text-red-800">
                            Remove selected image
                          </button>
                        )}
                      </div>
                      <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 sm:col-span-2 sm:justify-self-start">
                        <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-plus'}`} aria-hidden="true"></i>
                        {saving ? 'Saving product...' : 'Publish product'}
                      </button>
                    </form>
                  </div>
                </section>
              )}

              <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
                  <div>
                    <h2 className="text-sm font-semibold text-gray-900">Your products</h2>
                    <p className="mt-0.5 text-xs text-gray-400">{products.length} listings</p>
                  </div>
                  {loading && <span className="text-xs text-gray-500">Loading products...</span>}
                </div>
                {!loading && products.length ? (
                  <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
                    {products.map((product) => (
                      <article key={product.id} className="overflow-hidden rounded-lg border border-gray-200 bg-white transition hover:border-gray-300 hover:shadow-sm">
                        <div className="relative grid h-40 place-items-center overflow-hidden bg-gray-100 text-gray-300">
                          <i className="fa-solid fa-image text-3xl" aria-hidden="true"></i>
                          {product.image && (
                            <img src={product.image} alt={product.name} className="absolute inset-0 h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
                          )}
                          <span className="absolute left-3 top-3 rounded bg-gray-950/75 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-white">{product.region}</span>
                        </div>
                        <div className="p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-semibold text-gray-900">{product.name}</h3>
                              <p className="mt-1 text-[11px] text-gray-500">{formatProductLocation(product)}</p>
                            </div>
                            <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${product.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'}`}>{product.status}</span>
                          </div>
                          <div className="mt-3">
                            {product.reviewCount > 0
                              ? <RatingSummary rating={product.rating} reviewCount={product.reviewCount} onOpen={() => setReviewsProduct(product)} />
                              : <p className="text-xs text-gray-500">No reviews yet</p>}
                          </div>
                          <div className="mt-3 flex items-center justify-between border-t border-gray-100 pt-3">
                            <span className="text-sm font-bold text-gray-900">{formatPeso(product.price)}</span>
                            <span className="text-xs text-gray-500">{product.stock} in stock</span>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : !loading && <p className="p-5 text-sm text-gray-500">No products listed yet.</p>}
              </section>
            </div>
          )}

          {activeTab === 'orders' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="border-b border-gray-100 px-5 py-4">
                <h2 className="text-sm font-semibold text-gray-900">Orders containing your products</h2>
                <p className="mt-0.5 text-xs text-gray-400">{orders.length} orders</p>
              </div>
              {orderError && <p role="alert" className="border-b border-red-100 bg-red-50 px-5 py-3 text-xs text-red-700">{orderError}</p>}
              {orderNotice && <p role="status" className="border-b border-emerald-100 bg-emerald-50 px-5 py-3 text-xs text-emerald-700">{orderNotice}</p>}
              {loading ? <p className="p-5 text-sm text-gray-500">Loading orders...</p> : orders.length ? (
                <div className="divide-y divide-gray-100">
                  {orders.map((order) => (
                    <article key={order.id} className="flex flex-wrap items-start justify-between gap-4 p-5 hover:bg-gray-50/70">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-gray-900">{order.orderNumber}</p>
                        <p className="mt-1 text-[11px] text-gray-400">{formatDate(order.createdAt)}</p>
                        <p className="mt-2 text-xs text-gray-700">{order.items.map((item) => `${item.name} × ${item.quantity}`).join(', ')}</p>
                        <p className="mt-1 text-xs text-gray-500">Deliver to {[order.deliveryAddress.province, order.deliveryAddress.city, order.deliveryAddress.barangay ? `Brgy. ${order.deliveryAddress.barangay}` : ''].filter(Boolean).join(', ')}</p>
                      </div>
                      <div className="flex min-w-[145px] flex-col items-start gap-2 sm:items-end">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${order.status === 'delivered' ? 'bg-emerald-50 text-emerald-700' : order.status === 'cancelled' ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}>{formatStatus(order.status)}</span>
                        <span className="text-[11px] text-gray-500">Payment: {order.paymentStatus === 'demo' ? 'Not charged' : order.paymentStatus}</span>
                        {['demo', 'paid'].includes(order.paymentStatus) && NEXT_ORDER_STATUS[order.status] && (
                          <button
                            type="button"
                            onClick={() => advanceOrderStatus(order)}
                            disabled={updatingOrderId === order.id}
                            className="rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                          >
                            {updatingOrderId === order.id
                              ? 'Updating...'
                              : `Move to ${formatStatus(NEXT_ORDER_STATUS[order.status])}`}
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              ) : <p className="p-5 text-sm text-gray-500">No orders are linked to your products yet.</p>}
            </section>
          )}

          {activeTab === 'messages' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-gray-900">Customer messages</h2>
                  <p className="mt-0.5 text-xs text-gray-400">{messageThreads.length} conversations · {messageThreads.reduce((count, thread) => count + thread.unreadCount, 0)} unread</p>
                </div>
                <button
                  type="button"
                  onClick={loadSellerMessages}
                  disabled={loadingMessages}
                  className="rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                >
                  <i className={`fa-solid ${loadingMessages ? 'fa-spinner fa-spin' : 'fa-rotate-right'} mr-1.5`} aria-hidden="true"></i>
                  {loadingMessages ? 'Refreshing...' : 'Refresh inbox'}
                </button>
              </div>
              {messageError && <p role="alert" className="m-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">{messageError}</p>}
              {loadingMessages ? (
                <p className="p-5 text-sm text-gray-500">Loading messages...</p>
              ) : messageThreads.length ? (
                <div className="divide-y divide-gray-100">
                  {messageThreads.map((thread) => {
                    const customerMessage = thread.messages.find((message) => message.senderRole === 'customer');
                    return (
                    <article key={thread.threadId} className="p-5 hover:bg-gray-50/70">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-900">{customerMessage?.senderName || 'Customer'}</p>
                          <p className="mt-0.5 break-all text-xs text-gray-500">{customerMessage?.senderEmail}</p>
                          <p className="mt-2 text-xs text-gray-600">About <span className="font-semibold">{thread.messages[0].productName}</span></p>
                          <p className="mt-0.5 text-xs text-gray-400">{formatDate(thread.lastMessage.createdAt)}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${thread.unreadCount ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                            {thread.unreadCount ? `${thread.unreadCount} new` : 'Read'}
                          </span>
                          {thread.unreadCount > 0 && (
                            <button
                              type="button"
                              onClick={() => markMessageAsRead(thread.threadId)}
                              className="rounded-md border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                            >
                              Mark as read
                            </button>
                          )}

                        </div>
                      </div>
                      <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-lg bg-gray-50 p-3">
                        {thread.messages.map((message) => (
                          <div key={message.id} className={`flex ${message.senderRole === 'seller' ? 'justify-end' : 'justify-start'}`}>
                            <div className={`max-w-[85%] rounded-lg px-3 py-2 ${message.senderRole === 'seller' ? 'bg-blue-700 text-white' : 'border border-gray-200 bg-white text-gray-700'}`}>
                              <p className={`mb-1 text-[10px] font-semibold ${message.senderRole === 'seller' ? 'text-blue-100' : 'text-gray-500'}`}>
                                {message.senderRole === 'seller' ? 'You' : message.senderName} · {formatDate(message.createdAt)}
                              </p>
                              <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{message.message}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                      <form onSubmit={(event) => sendSellerReply(event, thread.threadId)} className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <textarea
                          required
                          maxLength={2000}
                          rows={2}
                          value={messageReplyDrafts[thread.threadId] || ''}
                          onChange={(event) => setMessageReplyDrafts((drafts) => ({ ...drafts, [thread.threadId]: event.target.value }))}
                          placeholder="Write a reply to this customer..."
                          className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100"
                        />
                        <button type="submit" disabled={Boolean(sendingMessageThreadId) || !(messageReplyDrafts[thread.threadId] || '').trim()} className="self-end rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                          {sendingMessageThreadId === thread.threadId ? 'Sending...' : 'Reply'}
                        </button>
                      </form>
                    </article>
                  );})}
                </div>
              ) : <p className="p-5 text-sm text-gray-500">No customer messages yet. Product inquiries will appear here.</p>}
            </section>
          )}

          {activeTab === 'admin' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="border-b border-gray-100 px-5 py-4">
                <h2 className="text-sm font-semibold text-gray-900">Message the administrator</h2>
                <p className="mt-1 text-xs text-gray-500">Ask for help with your seller account, listings, or orders. Replies appear here.</p>
              </div>
              {messageError && <p role="alert" className="m-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">{messageError}</p>}
              {loadingMessages ? (
                <p className="p-5 text-sm text-gray-500">Loading messages...</p>
              ) : adminMessageThreads.length ? (
                <div className="divide-y divide-gray-100">
                  {adminMessageThreads.map((thread) => (
                    <article key={thread.threadId} className="p-5">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-gray-900">Administrator conversation</h3>
                          <p className="mt-1 text-xs text-gray-500">{thread.messages.length} messages</p>
                        </div>
                        {thread.unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={() => markAdminThreadAsRead(thread.threadId)}
                            className="rounded-md border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                          >
                            Mark as read
                          </button>
                        )}
                      </div>
                      <div className="max-h-80 space-y-3 overflow-y-auto rounded-lg bg-gray-50 p-3">
                        {thread.messages.map((message) => (
                          <div key={message.id} className={`flex ${message.senderRole === 'seller' ? 'justify-end' : 'justify-start'}`}>
                            <div className={`max-w-[85%] rounded-lg px-3 py-2 ${message.senderRole === 'seller' ? 'bg-blue-700 text-white' : 'border border-gray-200 bg-white text-gray-700'}`}>
                              <p className={`mb-1 text-[10px] font-semibold ${message.senderRole === 'seller' ? 'text-blue-100' : 'text-gray-500'}`}>
                                {message.senderRole === 'seller' ? 'You' : 'Administrator'} · {formatDate(message.createdAt)}
                              </p>
                              <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{message.message}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                      <form onSubmit={(event) => sendAdminMessage(event, thread.threadId)} className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <textarea
                          required
                          maxLength={2000}
                          rows={2}
                          value={messageReplyDrafts[`admin:${thread.threadId}`] || ''}
                          onChange={(event) => setMessageReplyDrafts((drafts) => ({ ...drafts, [`admin:${thread.threadId}`]: event.target.value }))}
                          placeholder="Write a message to the administrator..."
                          className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-100"
                        />
                        <button type="submit" disabled={Boolean(sendingAdminMessage) || !(messageReplyDrafts[`admin:${thread.threadId}`] || '').trim()} className="self-end rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                          {sendingAdminMessage === thread.threadId ? 'Sending...' : 'Reply'}
                        </button>
                      </form>
                    </article>
                  ))}
                </div>
              ) : (
                <form onSubmit={(event) => sendAdminMessage(event)} className="space-y-3 p-5">
                  <p className="text-xs text-gray-600">Start a conversation with the marketplace administrator.</p>
                  <textarea
                    required
                    maxLength={2000}
                    rows={4}
                    value={adminMessageDraft}
                    onChange={(event) => setAdminMessageDraft(event.target.value)}
                    placeholder="How can the administrator help?"
                    className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                  <button type="submit" disabled={sendingAdminMessage === 'new' || !adminMessageDraft.trim()} className="rounded-md bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                    {sendingAdminMessage === 'new' ? 'Sending...' : 'Send to administrator'}
                  </button>
                </form>
              )}
            </section>
          )}
        </main>
      </div>
      {reviewsProduct && (
        <Modal title={`Reviews of ${reviewsProduct.name}`} icon="fa-star" onClose={() => setReviewsProduct(null)} size="max-w-md">
          <ProductReviews productId={reviewsProduct.id} />
        </Modal>
      )}
    </div>
  );
}
