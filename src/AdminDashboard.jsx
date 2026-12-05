import React, { useEffect, useMemo, useRef, useState } from 'react';
import PhilippineSun from './PhilippineSun';
import SalesOverview from './SalesOverview.jsx';
import LocationFields from './LocationFields.jsx';
import { groupMessageThreads } from './messageThreads.js';
import { isFinalOrderStatus, toCsvCell } from './orderUtils.js';

const formatPeso = (amount) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0
  }).format(amount);
const isOrderFulfillable = (order) => ['demo', 'paid'].includes(order.paymentStatus);

const STATUS_STYLES = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  'Awaiting payment': 'bg-amber-50 text-amber-700 border-amber-200',
  'Payment failed': 'bg-red-50 text-red-700 border-red-200',
  Unverified: 'bg-red-50 text-red-700 border-red-200',
  Processing: 'bg-blue-50 text-blue-700 border-blue-200',
  Shipped: 'bg-violet-50 text-violet-700 border-violet-200',
  Delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Cancelled: 'bg-red-50 text-red-700 border-red-200',
  Verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export default function AdminDashboard({
  products = [],
  orders = [],
  customers: registeredCustomers = [],
  sellers: msmes = [],
  stats = {},
  supportMessages = [],
  apiError = '',
  onOrderStatusChange,
  onProductStockChange,
  onProductStatusChange,
  onSellerStatusChange,
  onSellerUpdate,
  onSellerPasswordReset,
  onSupportMessageRead,
  onSupportMessageReply,
  onTrackOrder,
  onRefresh,
  onBackToShop,
  onSignOut
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [query, setQuery] = useState('');
  const [productStock, setProductStock] = useState(() =>
    products.reduce((stock, product) => ({ ...stock, [product.id]: product.stock ?? 20 }), {})
  );
  const [productStatus, setProductStatus] = useState(() =>
    products.reduce((statuses, product) => ({ ...statuses, [product.id]: product.status || 'Verified' }), {})
  );
  const [stockDrafts, setStockDrafts] = useState({});
  const [supportReplyDrafts, setSupportReplyDrafts] = useState({});
  const [sendingSupportReply, setSendingSupportReply] = useState('');
  const [notice, setNotice] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const menuCloseRef = useRef(null);
  const notify = (text) => setNotice({ text });
  const notifyError = (text) => setNotice({ text, isError: true });
  const [selectedSeller, setSelectedSeller] = useState(null);
  const [sellerEditDraft, setSellerEditDraft] = useState(null);
  const [sellerEditMode, setSellerEditMode] = useState(false);
  const [sellerSaveError, setSellerSaveError] = useState('');
  const [savingSeller, setSavingSeller] = useState(false);
  const [passwordResetOpen, setPasswordResetOpen] = useState(false);
  const [passwordResetDraft, setPasswordResetDraft] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [passwordResetError, setPasswordResetError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState([]);
  const [newOrderNotifications, setNewOrderNotifications] = useState([]);
  const [statusNotifications, setStatusNotifications] = useState([]);
  const [readStatusNotificationIds, setReadStatusNotificationIds] = useState([]);
  const previousOrderIds = useRef(new Set(orders.map((order) => order.id)));

  const tabItems = [
    ['overview', 'table-cells-large', 'Overview'],
    ['orders', 'receipt', 'Orders'],
    ['products', 'boxes-stacked', 'Products'],
    ['msmes', 'store', 'MSME Partners'],
    ['customers', 'users', 'Customers'],
    ['support', 'headset', 'Support Inbox']
  ];

  useEffect(() => {
    setProductStock(products.reduce((stock, product) => ({ ...stock, [product.id]: product.stock ?? 0 }), {}));
    setProductStatus(products.reduce((statuses, product) => ({ ...statuses, [product.id]: product.status || 'Verified' }), {}));
  }, [products]);

  useEffect(() => {
    const newOrders = orders.filter((order) => !previousOrderIds.current.has(order.id));
    previousOrderIds.current = new Set(orders.map((order) => order.id));
    if (newOrders.length) {
      const text = `${newOrders.length} new order${newOrders.length === 1 ? '' : 's'} received.`;
      setNotice((current) => current?.isError ? current : { text });
      setNewOrderNotifications((current) => [
        ...current,
        ...newOrders.filter((order) => !current.some((item) => item.id === order.id))
      ].slice(-10));
    }
  }, [orders]);

  useEffect(() => {
    if (!notice || notice.isError) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const menuButton = menuButtonRef.current;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    menuCloseRef.current?.focus();
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      menuButton?.focus();
    };
  }, [menuOpen]);

  const filteredOrders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return orders;
    return orders.filter((order) =>
      [order.id, order.customer, order.region, order.status].join(' ').toLowerCase().includes(needle)
    );
  }, [orders, query]);
  const notificationOrders = orders.slice(0, 5);
  const unreadNotificationCount = newOrderNotifications.filter((order) =>
    !readNotificationIds.includes(order.id)
  ).length + statusNotifications.filter((notification) =>
    !readStatusNotificationIds.includes(notification.id)
  ).length;
  const supportUnreadCount = supportMessages.filter((message) =>
    ['customer', 'seller'].includes(message.senderRole) && !message.readAt
  ).length;

  const filteredProducts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return products;
    return products.filter((product) =>
      [product.name, product.region, product.province, product.city, product.barangay, product.maker].join(' ').toLowerCase().includes(needle)
    );
  }, [products, query]);

  const filteredSellers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return msmes;
    return msmes.filter((partner) =>
      [partner.id, partner.name, partner.storeName, partner.email, partner.province, partner.city, partner.barangay].join(' ').toLowerCase().includes(needle)
    );
  }, [msmes, query]);

  const customerRows = useMemo(() => {
    const accountCustomers = registeredCustomers.map((customer) => {
      const customerOrders = orders.filter((order) => order.customerEmail?.toLowerCase() === customer.email.toLowerCase());
      return {
        ...customer,
        orders: customerOrders.length,
        spent: customerOrders.filter((order) => order.paymentStatus === 'paid')
          .reduce((total, order) => total + Number(order.total || 0), 0),
        receipts: customerOrders.map((order) => order.id)
      };
    });
    const needle = query.trim().toLowerCase();
    return accountCustomers.filter((customer) =>
      !needle || [customer.name, customer.email].join(' ').toLowerCase().includes(needle)
    );
  }, [registeredCustomers, orders, query]);
  const supportThreads = useMemo(() => groupMessageThreads(supportMessages, 'admin'), [supportMessages]);
  const filteredSupportThreads = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return supportThreads;
    return supportThreads.filter((thread) =>
      thread.messages.some((message) =>
        [message.senderName, message.senderEmail, message.orderReference, message.message]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      )
    );
  }, [supportThreads, query]);

  const sendSupportReply = async (event, threadId) => {
    event.preventDefault();
    const text = (supportReplyDrafts[threadId] || '').trim();
    if (!text || sendingSupportReply) return;
    setSendingSupportReply(threadId);
    try {
      await onSupportMessageReply?.(threadId, text);
      setSupportReplyDrafts((drafts) => ({ ...drafts, [threadId]: '' }));
      notify('Support reply sent.');
    } catch (error) {
      notifyError(error.message);
    } finally {
      setSendingSupportReply('');
    }
  };

  const updateOrderStatus = async (orderId, status) => {
    const currentStatus = orders.find((order) => order.id === orderId)?.status;
    if (isFinalOrderStatus(currentStatus)) {
      notifyError(`${currentStatus} order ${orderId} is locked and cannot be changed.`);
      return;
    }
    if (isFinalOrderStatus(status) && !window.confirm(`Mark order ${orderId} as ${status}? This cannot be undone.`)) return;
    try {
      await onOrderStatusChange?.(orderId, status);
    } catch (error) {
      notifyError(error.message);
      return;
    }
    const changedAt = new Date();
    setStatusNotifications((items) => [{
      id: `${orderId}-${changedAt.getTime()}`,
      orderId,
      status,
      time: changedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    }, ...items].slice(0, 5));
    notify(`Order ${orderId} moved to ${status}.`);
  };

  const updateStock = async (productId, stock) => {
    const updatedStock = Math.max(0, Math.floor(Number(stock) || 0));
    const clearDraft = () => setStockDrafts((items) => {
      const next = { ...items };
      delete next[productId];
      return next;
    });
    // Leaving the field empty or untouched is not a stock change.
    if (String(stock).trim() === '' || updatedStock === productStock[productId]) {
      clearDraft();
      return;
    }
    try {
      await onProductStockChange?.(productId, updatedStock);
      setProductStock((items) => ({ ...items, [productId]: updatedStock }));
      clearDraft();
      notify(`${products.find((item) => item.id === productId)?.name || 'Product'} stock set to ${updatedStock}.`);
    } catch (error) {
      notifyError(error.message);
    }
  };

  const updateProductStatus = async (productId, status) => {
    const product = products.find((item) => item.id === productId);
    try {
      await onProductStatusChange?.(productId, status);
      setProductStatus((items) => ({ ...items, [productId]: status }));
      notify(`${product?.name || 'Product'} changed to ${status}.`);
    } catch (error) {
      notifyError(error.message);
    }
  };

  const updateMsmeStatus = async (partner, status) => {
    try {
      await onSellerStatusChange?.(partner.id, status);
      notify(`${partner.storeName || partner.name} changed to ${status}.`);
    } catch (error) {
      notifyError(error.message);
    }
  };

  const openSellerDetails = (partner) => {
    setSelectedSeller(partner);
    setSellerEditDraft({
      name: partner.name || '',
      email: partner.email || '',
      phone: partner.phone || '',
      storeName: partner.storeName || '',
      province: partner.province || '',
      city: partner.city || '',
      barangay: partner.barangay || ''
    });
    setSellerEditMode(false);
    setSellerSaveError('');
    setPasswordResetOpen(false);
    setPasswordResetDraft('');
    setPasswordConfirmation('');
    setPasswordResetError('');
  };

  const closeSellerDetails = () => {
    if (savingSeller || savingPassword) return;
    setSelectedSeller(null);
    setPasswordResetOpen(false);
    setPasswordResetDraft('');
    setPasswordConfirmation('');
    setPasswordResetError('');
  };

  const resetSellerPassword = async (event) => {
    event.preventDefault();
    if (!selectedSeller) return;
    if (passwordResetDraft !== passwordConfirmation) {
      setPasswordResetError('The passwords do not match.');
      return;
    }
    if (typeof onSellerPasswordReset !== 'function') {
      setPasswordResetError('Password reset is unavailable right now.');
      return;
    }
    setSavingPassword(true);
    setPasswordResetError('');
    try {
      await onSellerPasswordReset(selectedSeller.id, passwordResetDraft);
      notify(`Password reset for ${selectedSeller.email}.`);
      setPasswordResetOpen(false);
      setPasswordResetDraft('');
      setPasswordConfirmation('');
    } catch (error) {
      setPasswordResetError(error.message);
    } finally {
      setSavingPassword(false);
    }
  };

  const saveSellerDetails = async (event) => {
    event.preventDefault();
    if (!selectedSeller || !sellerEditDraft) return;
    setSavingSeller(true);
    setSellerSaveError('');
    try {
      const updatedSeller = await onSellerUpdate?.(selectedSeller.id, sellerEditDraft);
      const savedSeller = updatedSeller || { ...selectedSeller, ...sellerEditDraft };
      setSelectedSeller(savedSeller);
      setSellerEditDraft({
        name: savedSeller.name || '',
        email: savedSeller.email || '',
        phone: savedSeller.phone || '',
        storeName: savedSeller.storeName || '',
        province: savedSeller.province || '',
        city: savedSeller.city || '',
        barangay: savedSeller.barangay || ''
      });
      setSellerEditMode(false);
      notify(`Seller details updated for ${sellerEditDraft.name}.`);
    } catch (error) {
      setSellerSaveError(error.message);
    } finally {
      setSavingSeller(false);
    }
  };

  const refreshDashboard = async () => {
    setRefreshing(true);
    try {
      await onRefresh?.();
      notify('Dashboard data refreshed.');
    } catch (error) {
      notifyError(error.message);
    } finally {
      setRefreshing(false);
    }
  };

  const exportOrders = () => {
    const columns = ['Order', 'Customer', 'Customer email', 'Region', 'Date', 'Items', 'Payment status', 'Order status', 'Total'];
    const rows = orders.map((order) => [
      order.id,
      order.customer,
      order.customerEmail,
      order.region,
      order.date,
      order.items,
      order.paymentStatus,
      order.status,
      order.total
    ]);
    const csv = [columns, ...rows].map((row) => row.map(toCsvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `e-baligya-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    notify('Order report downloaded.');
  };

  const title = tabItems.find(([key]) => key === activeTab)?.[2] || 'Overview';
  const searchLabel = ({
    orders: 'Search orders...',
    products: 'Search products...',
    msmes: 'Search MSME partners...',
    customers: 'Search customers...',
    support: 'Search messages...'
  })[activeTab];

  const openTab = (key, nextQuery = '') => {
    setActiveTab(key);
    setQuery(nextQuery);
    setMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-gray-50 font-sans text-gray-900">
      {notice && (
        <div className={`fixed right-4 top-20 z-[70] flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-lg border bg-white px-4 py-3 text-xs font-semibold shadow-lg ${notice.isError ? 'border-red-200 text-red-700' : 'border-emerald-200 text-emerald-700'}`} role={notice.isError ? 'alert' : 'status'}>
          <i className={`fa-solid ${notice.isError ? 'fa-circle-exclamation' : 'fa-circle-check'}`} aria-hidden="true"></i>
          {notice.text}
          <button type="button" onClick={() => setNotice(null)} className="ml-2 text-gray-400 hover:text-gray-700" aria-label="Dismiss notification">
            <i className="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>
      )}

      {menuOpen && <div className="fixed inset-0 z-[45] bg-gray-950/60 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden="true"></div>}

      <aside id="admin-menu" className={`fixed inset-y-0 left-0 z-50 w-64 flex-col border-r border-gray-800 bg-gray-950 text-gray-300 lg:flex ${menuOpen ? 'flex' : 'hidden'}`}>
        <div className="flex h-16 items-center justify-between border-b border-gray-800 pr-2">
          <button type="button" onClick={onBackToShop} className="flex h-full items-center gap-2.5 px-5 text-left">
            <PhilippineSun className="h-8 w-8" />
            <span>
              <span className="block font-serif text-lg font-bold text-white">E-Baligya</span>
              <span className="block text-[10px] font-semibold uppercase tracking-widest text-amber-400">Admin Console</span>
            </span>
          </button>
          <button ref={menuCloseRef} type="button" onClick={() => setMenuOpen(false)} aria-label="Close admin menu" className="grid h-11 w-11 place-items-center rounded-md text-gray-400 hover:bg-gray-900 hover:text-white lg:hidden">
            <i className="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Admin sections">
          {tabItems.map(([key, icon, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => openTab(key)}
              aria-current={activeTab === key ? 'page' : undefined}
              className={`flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${activeTab === key ? 'bg-blue-700 text-white' : 'text-gray-400 hover:bg-gray-900 hover:text-white'}`}
            >
              <i className={`fa-solid fa-${icon} w-4 text-center ${activeTab === key ? 'text-blue-200' : 'text-gray-500'}`}></i>
              {label}
              {key === 'support' && supportUnreadCount > 0 && (
                <span className="ml-auto rounded-full bg-blue-500 px-2 py-0.5 text-[10px] font-bold text-white">{supportUnreadCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="space-y-1 border-t border-gray-800 p-3">
          <button type="button" onClick={onBackToShop} className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-gray-400 hover:bg-gray-900 hover:text-white">
            <i className="fa-solid fa-store w-4 text-center" aria-hidden="true"></i>
            Back to marketplace
          </button>
          <button type="button" onClick={onSignOut} className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-gray-400 hover:bg-gray-900 hover:text-white">
            <i className="fa-solid fa-right-from-bracket w-4 text-center" aria-hidden="true"></i>
            Sign out
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-gray-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button ref={menuButtonRef} type="button" onClick={() => setMenuOpen(true)} aria-label={supportUnreadCount > 0 ? 'Open admin menu, unread support messages' : 'Open admin menu'} aria-expanded={menuOpen} aria-controls="admin-menu" className="relative grid h-11 w-11 shrink-0 place-items-center rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 lg:hidden">
              <i className="fa-solid fa-bars" aria-hidden="true"></i>
              {supportUnreadCount > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-blue-600" aria-hidden="true"></span>}
            </button>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-gray-400">E-Baligya Management</p>
              <h1 className="text-lg font-semibold text-gray-900">{title}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {searchLabel && (
              <div className="relative hidden sm:block">
                <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-400" aria-hidden="true"></i>
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={searchLabel}
                  aria-label={searchLabel}
                  className="w-52 rounded-md border border-gray-200 bg-gray-50 py-2 pl-8 pr-3 text-xs focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const opening = !notificationsOpen;
                  setNotificationsOpen(opening);
                  if (opening) {
                    setReadNotificationIds((ids) => Array.from(new Set([
                      ...ids,
                      ...newOrderNotifications.map((order) => order.id)
                    ])));
                    setReadStatusNotificationIds((ids) => Array.from(new Set([
                      ...ids,
                      ...statusNotifications.map((notification) => notification.id)
                    ])));
                  }
                }}
                className="relative grid h-9 w-9 place-items-center rounded-md border border-gray-200 text-gray-500 hover:bg-gray-50"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                aria-controls="admin-notifications"
              >
                <i className="fa-solid fa-bell text-sm"></i>
                {unreadNotificationCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white" aria-label={`${unreadNotificationCount} unread notifications`}>
                    {unreadNotificationCount}
                  </span>
                )}
              </button>
              {notificationsOpen && (
                <section id="admin-notifications" className="absolute right-0 top-full z-[60] mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xl" aria-label="Notifications">
                  <div className="border-b border-gray-100 px-4 py-3">
                    <h2 className="text-sm font-semibold text-gray-900">Notifications</h2>
                    <p className="mt-0.5 text-[11px] text-gray-500">
                      {newOrderNotifications.length > 0
                        ? `${newOrderNotifications.length} new order${newOrderNotifications.length === 1 ? '' : 's'} received`
                        : statusNotifications.length > 0 ? 'Order status updates' : 'Recent order activity'}
                    </p>
                  </div>
                  <div className="max-h-80 overflow-y-auto">
                    {newOrderNotifications.length ? newOrderNotifications.slice().reverse().map((order) => (
                      <button
                        key={`new-${order.id}`}
                        type="button"
                        onClick={() => {
                          setActiveTab('orders');
                          setQuery(order.id);
                          setNotificationsOpen(false);
                        }}
                        className="flex w-full items-start gap-3 border-b border-gray-100 bg-blue-50/40 px-4 py-3 text-left hover:bg-blue-50"
                      >
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700">
                          <i className="fa-solid fa-bag-shopping" aria-hidden="true"></i>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold text-gray-900">
                            {readNotificationIds.includes(order.id) ? 'Order placed' : 'New order placed'}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-gray-600">
                            {order.orderNumber || order.id} · {order.customer || 'Customer'} · {formatPeso(order.total || 0)}
                          </span>
                          <span className="mt-1 block text-[10px] text-gray-400">{order.date}</span>
                        </span>
                        {!readNotificationIds.includes(order.id) && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-label="Unread" />}
                      </button>
                    )) : null}
                    {statusNotifications.map((notification) => {
                      const order = orders.find((item) => item.id === notification.orderId);
                      return (
                      <button
                        key={notification.id}
                        type="button"
                        onClick={() => {
                          setActiveTab('orders');
                          setQuery(notification.orderId);
                          setNotificationsOpen(false);
                        }}
                        className="flex w-full items-start gap-3 border-b border-gray-100 px-4 py-3 text-left hover:bg-gray-50"
                      >
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                          <i className="fa-solid fa-arrows-rotate" aria-hidden="true"></i>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold text-gray-900">Order status updated</span>
                          <span className="mt-0.5 block truncate text-[11px] text-gray-500">
                            {notification.orderId}{order?.customer ? ` · ${order.customer}` : ''} is now {notification.status}
                          </span>
                          <span className="mt-1 block text-[10px] text-gray-400">{notification.time}</span>
                        </span>
                        <i className="fa-solid fa-chevron-right mt-2 text-[10px] text-gray-400" aria-hidden="true"></i>
                      </button>
                    );})}
                    {!newOrderNotifications.length && notificationOrders.length ? notificationOrders.map((order) => (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => {
                          setActiveTab('orders');
                          setQuery(order.id);
                          setNotificationsOpen(false);
                        }}
                        className="flex w-full items-start gap-3 border-b border-gray-100 px-4 py-3 text-left last:border-b-0 hover:bg-gray-50"
                      >
                        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${order.status === 'Pending' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
                          <i className={`fa-solid ${order.status === 'Pending' ? 'fa-clock' : 'fa-box'}`} aria-hidden="true"></i>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold text-gray-900">
                            {order.status === 'Pending' ? 'Pending order needs processing' : `Order ${order.status.toLowerCase()}`}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-gray-500">{order.id} · {order.customer}</span>
                          <span className="mt-1 block text-[10px] text-gray-400">{order.date}</span>
                        </span>
                        <i className="fa-solid fa-chevron-right mt-2 text-[10px] text-gray-400" aria-hidden="true"></i>
                      </button>
                    )) : !newOrderNotifications.length && !statusNotifications.length && (
                      <p className="px-4 py-6 text-center text-xs text-gray-500">No orders to show yet.</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('orders');
                      setQuery('');
                      setNotificationsOpen(false);
                    }}
                    className="w-full border-t border-gray-100 px-4 py-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                  >
                    View all orders
                  </button>
                </section>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={refreshDashboard} disabled={refreshing} className="rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">
                <i className={`fa-solid ${refreshing ? 'fa-spinner fa-spin' : 'fa-rotate-right'} mr-1.5`}></i>{refreshing ? 'Refreshing' : 'Refresh'}
              </button>
              <button type="button" onClick={onBackToShop} className="hidden rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 sm:block">
                View store
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] p-4 sm:p-6 lg:p-8">
          {apiError && <p role="alert" className="mb-5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">API error: {apiError}</p>}
          {searchLabel && (
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={searchLabel} aria-label={searchLabel} className="mb-4 w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm sm:hidden" />
          )}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  ['Recorded revenue', formatPeso(stats.revenue || 0), 'No funds were collected for generated activity', 'peso-sign', 'bg-emerald-50 text-emerald-700'],
                  ['Orders', String(stats.orders || 0), 'All order statuses', 'bag-shopping', 'bg-blue-50 text-blue-700'],
                  ['Registered MSMEs', String(stats.sellers || 0), 'Seller applications', 'store', 'bg-amber-50 text-amber-700'],
                  ['Customers', String(stats.customers || 0), 'Registered accounts', 'users', 'bg-violet-50 text-violet-700']
                ].map(([label, value, description, icon, styles]) => (
                  <section key={label} className="rounded-lg border border-gray-200 bg-white p-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-xs font-medium text-gray-500">{label}</p>
                        <p className="mt-2 text-2xl font-bold tracking-tight text-gray-900">{value}</p>
                      </div>
                      <div className={`grid h-10 w-10 place-items-center rounded-lg ${styles}`}><i className={`fa-solid fa-${icon}`}></i></div>
                    </div>
                    <p className="mt-3 text-[11px] text-gray-400">{description}</p>
                  </section>
                ))}
              </div>

              <SalesOverview orders={orders} title="Marketplace sales overview" />

              <div className="grid gap-6 xl:grid-cols-2">
                <section className="rounded-lg border border-gray-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-gray-900">Checkout status</h2>
                  <p className="mt-0.5 text-xs text-gray-400">This website does not process payments</p>
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <div className="rounded-md bg-gray-50 p-4"><p className="text-xs text-gray-500">Uncharged orders</p><p className="mt-1 text-xl font-bold">{orders.filter((order) => order.paymentStatus === 'demo').length}</p></div>
                    <div className="rounded-md bg-gray-50 p-4"><p className="text-xs text-gray-500">Previously marked paid</p><p className="mt-1 text-xl font-bold">{orders.filter((order) => order.paymentStatus === 'paid').length}</p></div>
                  </div>
                </section>

                <section className="rounded-lg border border-gray-200 bg-white p-5">
                  <div className="mb-4">
                    <h2 className="text-sm font-semibold text-gray-900">Marketplace inventory</h2>
                    <p className="mt-0.5 text-xs text-gray-400">Current product and seller application counts</p>
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <div className="rounded-md bg-gray-50 p-4"><p className="text-xs text-gray-500">Products</p><p className="mt-1 text-xl font-bold">{stats.products || products.length}</p></div>
                    <div className="rounded-md bg-gray-50 p-4"><p className="text-xs text-gray-500">Pending sellers</p><p className="mt-1 text-xl font-bold">{msmes.filter((seller) => seller.status === 'Pending').length}</p></div>
                  </div>
                </section>
              </div>

              <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                  <div>
                    <h2 className="text-sm font-semibold text-gray-900">Recent Orders</h2>
                    <p className="mt-0.5 text-xs text-gray-400">Latest transactions across the marketplace</p>
                  </div>
                  <button type="button" onClick={() => setActiveTab('orders')} className="text-xs font-semibold text-blue-700 hover:text-blue-800">View all</button>
                </div>
                <OrderTable orders={orders.slice(0, 5)} onStatusChange={updateOrderStatus} onTrackOrder={onTrackOrder} />
              </section>
            </div>
          )}

          {activeTab === 'orders' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="flex flex-col gap-3 border-b border-gray-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-gray-900">All Orders</h2>
                  <p className="mt-0.5 text-xs text-gray-400">{filteredOrders.length} transactions</p>
                </div>
                <button type="button" onClick={exportOrders} className="rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50"><i className="fa-solid fa-download mr-1.5"></i>Export</button>
              </div>
              <OrderTable orders={filteredOrders} onStatusChange={updateOrderStatus} onTrackOrder={onTrackOrder} />
            </section>
          )}

          {activeTab === 'products' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                <div><h2 className="text-sm font-semibold text-gray-900">Product Inventory</h2><p className="mt-0.5 text-xs text-gray-400">{filteredProducts.length} delicacies in catalog</p></div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400">
                    <tr><th className="px-5 py-3 font-semibold">Product</th><th className="px-5 py-3 font-semibold">Region</th><th className="px-5 py-3 font-semibold">Price</th><th className="px-5 py-3 font-semibold">Stock</th><th className="px-5 py-3 font-semibold">Status</th></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredProducts.map((product) => {
                      const stock = productStock[product.id] ?? product.stock ?? 20;
                      const status = productStatus[product.id] || 'Verified';
                      return (
                        <tr key={product.id} className="hover:bg-gray-50">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-3"><img src={product.image} alt="" loading="lazy" className="h-10 w-10 rounded-md object-cover" /><div><p className="font-semibold text-gray-900">{product.name}</p><p className="mt-0.5 text-[10px] text-gray-400">{[product.barangay ? `Brgy. ${product.barangay}` : '', product.city, product.province].filter(Boolean).join(', ')}</p></div></div>
                          </td>
                          <td className="px-5 py-3 text-gray-600">{product.region}</td>
                          <td className="px-5 py-3 font-semibold text-gray-900">{formatPeso(product.price)}</td>
                          <td className="px-5 py-3"><input type="number" min="0" aria-label={`Stock for ${product.name}`} value={stockDrafts[product.id] ?? stock} onChange={(event) => setStockDrafts((items) => ({ ...items, [product.id]: event.target.value }))} onBlur={(event) => updateStock(product.id, event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} className="w-20 rounded-md border border-gray-200 px-2 py-1.5 tabular text-gray-700" /></td>
                          <td className="px-5 py-3">
                            <select
                              value={status}
                              onChange={(event) => updateProductStatus(product.id, event.target.value)}
                              aria-label={`Change verification status for ${product.name}`}
                              className={`rounded-full border px-2 py-1 text-[11px] font-semibold ${STATUS_STYLES[status]}`}
                            >
                              <option value="Verified">Verified</option>
                              <option value="Pending">Pending</option>
                              <option value="Unverified">Unverified</option>
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'msmes' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="border-b border-gray-100 px-5 py-4"><h2 className="text-sm font-semibold text-gray-900">MSME Partners</h2><p className="mt-0.5 text-xs text-gray-400">{msmes.length} registered partners</p></div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400"><tr><th className="px-5 py-3">Partner</th><th className="px-5 py-3">Location</th><th className="px-5 py-3">Documents</th><th className="px-5 py-3">Products</th><th className="px-5 py-3">Contact</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Details</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredSellers.map((partner) => (
                      <tr key={partner.id} className="hover:bg-gray-50">
                        <td className="px-5 py-4"><p className="font-semibold text-gray-900">{partner.storeName || partner.name}</p><p className="mt-0.5 text-[10px] text-gray-500">Owner: {partner.name}</p><p className="mt-0.5 text-[10px] text-gray-400">{partner.id}</p></td>
                        <td className="px-5 py-4 text-gray-600">
                          <p>Brgy. {partner.barangay || '—'}</p>
                          <p className="mt-1 text-[10px] text-gray-400">{[partner.city, partner.province].filter(Boolean).join(', ')}</p>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex flex-col items-start gap-1">
                            {[
                              ['businessPermit', 'Business permit'],
                              ['governmentId', 'Government ID']
                            ].map(([documentType, label]) => partner.documents?.includes(documentType) ? (
                              <a
                                key={documentType}
                                href={`/api/admin/sellers/${encodeURIComponent(partner.id)}/documents/${documentType}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-blue-700 underline hover:text-blue-900"
                              >
                                View {label}
                              </a>
                            ) : <span key={documentType} className="text-gray-400">Missing {label}</span>)}
                          </div>
                        </td>
                        <td className="px-5 py-4 text-gray-700">{partner.products}</td><td className="px-5 py-4 text-gray-600">{partner.email}<p className="mt-1 text-[10px] text-gray-400">{partner.phone}</p></td>
                        <td className="px-5 py-4">
                          <select
                            value={partner.status}
                            onChange={(event) => updateMsmeStatus(partner, event.target.value)}
                            aria-label={`Change verification status for ${partner.name}`}
                            className={`rounded-full border px-2 py-1 text-[11px] font-semibold ${STATUS_STYLES[partner.status]}`}
                          >
                            <option value="Verified">Verified</option>
                            <option value="Pending">Pending</option>
                            <option value="Unverified">Unverified</option>
                          </select>
                        </td>
                        <td className="px-5 py-4">
                          <button type="button" onClick={() => openSellerDetails(partner)} className="whitespace-nowrap rounded-md border border-gray-200 px-3 py-1.5 font-semibold text-gray-700 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700">
                            View / edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!filteredSellers.length && <div className="py-12 text-center text-sm text-gray-400">No matching MSME partners found.</div>}
              </div>
            </section>
          )}

          {activeTab === 'customers' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="border-b border-gray-100 px-5 py-4"><h2 className="text-sm font-semibold text-gray-900">Customers</h2><p className="mt-0.5 text-xs text-gray-400">{customerRows.length} buyer accounts and purchase activity</p></div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400"><tr><th className="px-5 py-3">Customer</th><th className="px-5 py-3">Orders</th><th className="px-5 py-3">Total Spent</th><th className="px-5 py-3">Order Receipts</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {customerRows.map((customer) => (
                      <tr key={customer.email} className="hover:bg-gray-50">
                        <td className="px-5 py-4"><p className="font-semibold text-gray-900">{customer.name}</p><p className="mt-0.5 text-[10px] text-gray-400">{customer.email}</p></td>
                        <td className="px-5 py-4 text-gray-700">{customer.orders}</td>
                        <td className="px-5 py-4 font-semibold text-gray-900">{formatPeso(customer.spent)}</td>
                        <td className="px-5 py-4">
                          <div className="flex flex-wrap gap-1.5">
                            {customer.receipts.length ? customer.receipts.map((receipt) => {
                              const receiptOrder = orders.find((order) => order.id === receipt);
                              const isCancelled = receiptOrder?.status === 'Cancelled';
                              return (
                              <span key={receipt} className="inline-flex items-center gap-1">
                                <button type="button" onClick={() => openTab('orders', receipt)} title="View in Orders" className="rounded-md border border-gray-200 bg-white px-2 py-1 font-mono text-[10px] font-semibold text-blue-700 hover:border-blue-200 hover:bg-blue-50">
                                  {receipt}
                                </button>
                                {receiptOrder && (
                                  <button
                                    type="button"
                                    onClick={() => onTrackOrder?.(receipt)}
                                    disabled={isCancelled}
                                    aria-label={`Track order ${receipt}`}
                                    title={isCancelled ? 'Cancelled orders cannot be tracked' : 'Track order'}
                                    className={`rounded-md border border-gray-200 bg-white px-2 py-1 ${isCancelled ? 'cursor-not-allowed text-gray-300' : 'text-gray-500 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700'}`}
                                  >
                                    <i className={`fa-solid ${isCancelled ? 'fa-lock' : 'fa-location-dot'}`} aria-hidden="true"></i>
                                  </button>
                                )}
                              </span>
                            );}) : <span className="text-[10px] text-gray-400">No orders yet</span>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!customerRows.length && <div className="py-12 text-center text-sm text-gray-400">No matching customers found.</div>}
              </div>
            </section>
          )}

          {activeTab === 'support' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="flex flex-col gap-2 border-b border-gray-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-gray-900">Support and seller inbox</h2>
                  <p className="mt-0.5 text-xs text-gray-400">{supportThreads.length} conversations · {supportUnreadCount} unread</p>
                </div>
              </div>
              <div className="divide-y divide-gray-100">
                {filteredSupportThreads.map((thread) => {
                  const requesterMessage = thread.messages.find((message) => ['customer', 'seller'].includes(message.senderRole));
                  const requesterRole = requesterMessage?.senderRole || 'customer';
                  const canReply = Boolean(requesterMessage?.senderUserId);
                  return (
                  <article key={thread.threadId} className="p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-gray-900">{requesterMessage?.senderName || 'Customer'}</h3>
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                            {requesterRole === 'seller' ? 'Seller' : 'Customer'}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${thread.unreadCount ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-500'}`}>
                            {thread.unreadCount ? `${thread.unreadCount} new` : 'Read'}
                          </span>
                        </div>
                        <p className="mt-1 break-all text-xs text-blue-700">{requesterMessage?.senderEmail}</p>
                        <p className="mt-1 text-[10px] text-gray-400">
                          {new Date(thread.lastMessage.createdAt).toLocaleString()}
                          {requesterMessage?.orderReference ? ` · Order ${requesterMessage.orderReference}` : ''}
                        </p>
                      </div>
                      {thread.unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await onSupportMessageRead?.(thread.threadId);
                              notify('Support conversation marked as read.');
                            } catch (error) {
                              notifyError(error.message);
                            }
                          }}
                          className="shrink-0 rounded-md border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                        >
                          Mark as read
                        </button>
                      )}
                    </div>
                    <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-lg bg-gray-50 p-3">
                      {thread.messages.map((message) => (
                        <div key={message.id} className={`flex ${message.senderRole === 'admin' ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[85%] rounded-lg px-3 py-2 ${message.senderRole === 'admin' ? 'bg-blue-700 text-white' : 'border border-gray-200 bg-white text-gray-700'}`}>
                            <p className={`mb-1 text-[10px] font-semibold ${message.senderRole === 'admin' ? 'text-blue-100' : 'text-gray-500'}`}>
                              {message.senderRole === 'admin' ? 'You' : message.senderName} · {new Date(message.createdAt).toLocaleString()}
                            </p>
                            <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{message.message}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    {canReply ? (
                      <form onSubmit={(event) => sendSupportReply(event, thread.threadId)} className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <textarea
                          required
                          maxLength={2000}
                          rows={2}
                          value={supportReplyDrafts[thread.threadId] || ''}
                          onChange={(event) => setSupportReplyDrafts((drafts) => ({ ...drafts, [thread.threadId]: event.target.value }))}
                          placeholder={`Write a reply to this ${requesterRole}...`}
                          className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-100"
                        />
                        <button type="submit" disabled={Boolean(sendingSupportReply) || !(supportReplyDrafts[thread.threadId] || '').trim()} className="self-end rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                          {sendingSupportReply === thread.threadId ? 'Sending...' : 'Reply'}
                        </button>
                      </form>
                    ) : (
                      <p className="mt-3 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
                        This request came from a guest account. In-app replies require a registered account; email replies are not configured.
                      </p>
                    )}
                  </article>
                );})}
                {!filteredSupportThreads.length && (
                  <div className="py-12 text-center text-sm text-gray-400">
                    {supportMessages.length ? 'No messages match your search.' : 'No support or seller messages yet.'}
                  </div>
                )}
              </div>
            </section>
          )}
        </main>
      </div>
      {selectedSeller && sellerEditDraft && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeSellerDetails();
          }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="seller-details-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <h2 id="seller-details-title" className="text-base font-semibold text-gray-900">{sellerEditMode ? 'Edit seller information' : 'Seller information'}</h2>
                  <p className="mt-1 text-xs text-gray-500">Review the seller’s contact and business details.</p>
              </div>
              <button type="button" onClick={closeSellerDetails} disabled={savingSeller || savingPassword} aria-label="Close seller details" className="rounded-md px-2 py-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50">
                <i className="fa-solid fa-xmark" aria-hidden="true"></i>
              </button>
            </div>
            {sellerEditMode ? (
              <form onSubmit={saveSellerDetails} className="space-y-4 p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  {[
                    ['name', 'Owner full name', 'text'],
                    ['email', 'Email address', 'email'],
                    ['phone', 'Phone number', 'tel'],
                    ['storeName', 'Store / business name', 'text']
                  ].map(([field, label, type]) => (
                    <label key={field} className={`block text-xs font-semibold text-gray-700 ${field === 'storeName' ? 'sm:col-span-2' : ''}`}>
                      {label}
                      <input
                        required
                        type={type}
                        value={sellerEditDraft[field]}
                        onChange={(event) => setSellerEditDraft((draft) => ({ ...draft, [field]: event.target.value }))}
                        maxLength={field === 'email' ? 254 : field === 'phone' ? 40 : 160}
                        className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                  ))}
                  <LocationFields
                    address={sellerEditDraft}
                    onChange={setSellerEditDraft}
                    labels={{ province: 'Business province', city: 'City / municipality', barangay: 'Barangay' }}
                    allowUnlisted
                  />
                </div>
                <p className="text-[11px] text-gray-500">Changing the location moves this seller’s product listings with it. A store name change always carries through to them.</p>
                {sellerSaveError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{sellerSaveError}</p>}
                <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                  <button type="button" onClick={() => {
                    setSellerEditMode(false);
                    setSellerSaveError('');
                    setSellerEditDraft({
                      name: selectedSeller.name || '',
                      email: selectedSeller.email || '',
                      phone: selectedSeller.phone || '',
                      storeName: selectedSeller.storeName || '',
                      province: selectedSeller.province || '',
                      city: selectedSeller.city || '',
                      barangay: selectedSeller.barangay || ''
                    });
                  }} disabled={savingSeller} className="rounded-md border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50">Cancel</button>
                  <button type="submit" disabled={savingSeller} className="rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{savingSeller ? 'Saving…' : 'Save changes'}</button>
                </div>
              </form>
            ) : (
              <div className="space-y-5 p-5">
                <dl className="grid gap-4 sm:grid-cols-2">
                  {[
                    ['Owner full name', selectedSeller.name],
                    ['Store / business name', selectedSeller.storeName],
                    ['Email address', selectedSeller.email],
                    ['Phone number', selectedSeller.phone],
                    ['Business province', selectedSeller.province],
                    ['City / municipality', selectedSeller.city],
                    ['Barangay', selectedSeller.barangay],
                    ['Region', selectedSeller.region],
                    ['Island group', selectedSeller.island],
                    ['Seller status', selectedSeller.status]
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{label}</dt>
                      <dd className="mt-1 break-words text-sm font-medium text-gray-800">{value || 'Not provided'}</dd>
                    </div>
                  ))}
                </dl>
                <div className="border-t border-gray-100 pt-4">
                  <h3 className="text-xs font-semibold text-gray-700">Verification documents</h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {[
                      ['businessPermit', 'Business permit'],
                      ['governmentId', 'Government ID']
                    ].map(([documentType, label]) => selectedSeller.documents?.includes(documentType) ? (
                      <a
                        key={documentType}
                        href={`/api/admin/sellers/${encodeURIComponent(selectedSeller.id)}/documents/${documentType}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        View {label}
                      </a>
                    ) : <span key={documentType} className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-400">Missing {label}</span>)}
                  </div>
                </div>
                <section className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                  <h3 className="text-xs font-semibold text-gray-800">Seller password</h3>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500">Set a new password if the seller cannot sign in. The current password is never shown.</p>
                  {passwordResetOpen ? (
                    <form onSubmit={resetSellerPassword} className="mt-3 space-y-3">
                      <label className="block text-xs font-semibold text-gray-700">
                        New password
                        <input
                          required
                          type="password"
                          minLength={6}
                          maxLength={72}
                          autoComplete="new-password"
                          value={passwordResetDraft}
                          onChange={(event) => setPasswordResetDraft(event.target.value)}
                          className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm font-normal focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                        />
                      </label>
                      <label className="block text-xs font-semibold text-gray-700">
                        Confirm new password
                        <input
                          required
                          type="password"
                          minLength={6}
                          maxLength={72}
                          autoComplete="new-password"
                          value={passwordConfirmation}
                          onChange={(event) => setPasswordConfirmation(event.target.value)}
                          className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm font-normal focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                        />
                      </label>
                      {passwordResetError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{passwordResetError}</p>}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPasswordResetOpen(false);
                            setPasswordResetDraft('');
                            setPasswordConfirmation('');
                            setPasswordResetError('');
                          }}
                          disabled={savingPassword}
                          className="rounded-md border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60"
                        >Cancel</button>
                        <button type="submit" disabled={savingPassword} className="rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
                          {savingPassword ? 'Resetting…' : 'Set new password'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setPasswordResetOpen(true);
                        setPasswordResetError('');
                      }}
                      className="mt-3 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                    >Reset password</button>
                  )}
                </section>
                <div className="flex justify-end border-t border-gray-100 pt-4">
                  <button type="button" onClick={() => { setSellerEditMode(true); setSellerSaveError(''); setPasswordResetOpen(false); setPasswordResetDraft(''); setPasswordConfirmation(''); }} disabled={savingPassword} className="rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">Edit details</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function OrderTable({ orders, onStatusChange, onTrackOrder }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400">
          <tr><th className="px-5 py-3 font-semibold">Order</th><th className="px-5 py-3 font-semibold">Customer</th><th className="px-5 py-3 font-semibold">Date</th><th className="px-5 py-3 font-semibold">Payment</th><th className="px-5 py-3 font-semibold">Total</th><th className="px-5 py-3 font-semibold">Status</th><th className="px-5 py-3 font-semibold">Tracking</th></tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {orders.map((order) => (
            <tr key={order.id} className="hover:bg-gray-50">
              <td className="px-5 py-3.5"><p className="font-semibold text-gray-900">{order.id}</p><p className="mt-0.5 text-[10px] text-gray-400">{order.items} items · {order.region}</p></td>
              <td className="px-5 py-3.5 text-gray-700">{order.customer}</td>
              <td className="px-5 py-3.5 text-gray-500">{order.date}</td>
              <td className="px-5 py-3.5 text-gray-500">{order.payment}</td>
              <td className="px-5 py-3.5 font-semibold text-gray-900">{formatPeso(order.total)}</td>
              <td className="px-5 py-3.5">
                <select value={order.status} onChange={(event) => onStatusChange(order.id, event.target.value)} disabled={isFinalOrderStatus(order.status) || !isOrderFulfillable(order)} aria-label={`Status for order ${order.id}`} className={`rounded-full border px-2 py-1 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-70 ${STATUS_STYLES[order.status] || 'border-gray-200 bg-white text-gray-600'}`}>
                  {['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </td>
              <td className="px-5 py-3.5">
                <button type="button" onClick={() => onTrackOrder?.(order.id)} disabled={order.status === 'Cancelled' || !isOrderFulfillable(order)} title={order.status === 'Cancelled' ? 'Cancelled orders cannot be tracked' : 'Track order'} className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400">
                  <i className={`fa-solid ${order.status === 'Cancelled' || !isOrderFulfillable(order) ? 'fa-lock' : 'fa-location-dot'}`} aria-hidden="true"></i>{order.status === 'Cancelled' || !isOrderFulfillable(order) ? 'Locked' : 'Track'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!orders.length && <div className="py-12 text-center text-sm text-gray-400">No matching orders found.</div>}
    </div>
  );
}
