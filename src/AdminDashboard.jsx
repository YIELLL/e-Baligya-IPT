import React, { useEffect, useMemo, useRef, useState } from 'react';
import PhilippineSun from './PhilippineSun';
import SalesOverview from './SalesOverview.jsx';
import Modal from './Modal.jsx';
import SellerOrderMap from './SellerOrderMap.jsx';
import LocationFields from './LocationFields.jsx';
import NotificationBell from './NotificationBell.jsx';
import { groupSupportAccounts } from './messageThreads.js';
import ConversationActionsMenu from './ConversationActionsMenu.jsx';
import { readPinnedThreadIds, savePinnedThreadIds } from './messagePreferences.js';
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
  userId = '',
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
  onSellerDelete,
  onSellerPasswordReset,
  onCustomerUpdate,
  onCustomerPasswordReset,
  onCustomerDelete,
  onSupportMessageRead,
  onSupportMessageReply,
  onSupportTicketStatusChange,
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
  const [selectedSupportAccountId, setSelectedSupportAccountId] = useState('');
  const [selectedSupportTicketId, setSelectedSupportTicketId] = useState('');
  const pinnedSupportStorageKey = `ebaligya:admin:pinned-support:${userId || 'default'}`;
  const [pinnedSupportThreadIds, setPinnedSupportThreadIds] = useState(() =>
    readPinnedThreadIds(pinnedSupportStorageKey)
  );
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
  const [sellerPendingDelete, setSellerPendingDelete] = useState(null);
  const [sellerDeleteError, setSellerDeleteError] = useState('');
  const [deletingSeller, setDeletingSeller] = useState(false);
  const [passwordResetOpen, setPasswordResetOpen] = useState(false);
  const [passwordResetDraft, setPasswordResetDraft] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [passwordResetError, setPasswordResetError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [customerEditDraft, setCustomerEditDraft] = useState(null);
  const [customerEditMode, setCustomerEditMode] = useState(false);
  const [customerSaveError, setCustomerSaveError] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [customerPasswordResetOpen, setCustomerPasswordResetOpen] = useState(false);
  const [customerPasswordDraft, setCustomerPasswordDraft] = useState('');
  const [customerPasswordConfirmation, setCustomerPasswordConfirmation] = useState('');
  const [customerPasswordError, setCustomerPasswordError] = useState('');
  const [savingCustomerPassword, setSavingCustomerPassword] = useState(false);
  const [customerPendingDelete, setCustomerPendingDelete] = useState(null);
  const [customerDeleteError, setCustomerDeleteError] = useState('');
  const [deletingCustomer, setDeletingCustomer] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const previousOrderIds = useRef(new Set(orders.map((order) => order.id)));
  const selectedOrderProduct = selectedOrder?.products?.[0];
  const selectedOrderOrigin = products.find((product) => String(product.id) === String(selectedOrderProduct?.id));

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
    }
  }, [orders]);

  useEffect(() => {
    if (!notice || notice.isError) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    savePinnedThreadIds(pinnedSupportStorageKey, pinnedSupportThreadIds);
  }, [pinnedSupportStorageKey, pinnedSupportThreadIds]);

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
      const customerOrders = orders.filter((order) =>
        order.customerUserId === customer.id
        || (!order.customerUserId && order.customerEmail?.toLowerCase() === customer.email.toLowerCase())
      );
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
  const supportAccounts = useMemo(() => groupSupportAccounts(supportMessages)
    .map((account) => ({
      ...account,
      threads: [...account.threads].sort((left, right) =>
        Number(pinnedSupportThreadIds.includes(`support:${right.threadId}`))
        - Number(pinnedSupportThreadIds.includes(`support:${left.threadId}`))
      )
    }))
    .sort((left, right) =>
      Number(right.threads.some((thread) => pinnedSupportThreadIds.includes(`support:${thread.threadId}`)))
      - Number(left.threads.some((thread) => pinnedSupportThreadIds.includes(`support:${thread.threadId}`)))
    ), [supportMessages, pinnedSupportThreadIds]);
  const supportTicketCount = supportAccounts.reduce((count, account) => count + account.threads.length, 0);
  const filteredSupportAccounts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return supportAccounts;
    return supportAccounts.filter((account) =>
      [
        account.senderName,
        account.senderEmail,
        account.senderRole,
        ...account.threads.flatMap((thread) => thread.messages.flatMap((message) => [
          message.subject,
          message.orderReference,
          message.message
        ]))
      ].join(' ').toLowerCase().includes(needle)
    );
  }, [supportAccounts, query]);
  const selectedSupportAccount = filteredSupportAccounts.find((account) => account.accountId === selectedSupportAccountId) || null;
  const selectedSupportTicket = selectedSupportAccount?.threads.find((thread) => thread.threadId === selectedSupportTicketId) || null;

  const togglePinnedSupportThread = (threadId) => {
    setPinnedSupportThreadIds((current) => current.includes(threadId)
      ? current.filter((id) => id !== threadId)
      : [...current, threadId]);
  };

  const markSupportTicketRead = async (threadId) => {
    if (!onSupportMessageRead) {
      notifyError('Marking tickets as read is unavailable right now.');
      return;
    }
    try {
      await onSupportMessageRead(threadId);
      notify('Ticket marked as read.');
    } catch (error) {
      notifyError(error.message);
    }
  };

  const openSupportAccount = (account) => {
    setSelectedSupportAccountId(account.accountId);
    setSelectedSupportTicketId('');
  };

  const openSupportTicket = async (thread) => {
    setSelectedSupportTicketId(thread.threadId);
    if (!onSupportMessageRead) return;
    if (!thread.unreadCount) return;
    await markSupportTicketRead(thread.threadId);
  };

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

  const updateSupportTicketStatus = async (threadId, resolved) => {
    if (!onSupportTicketStatusChange) {
      notifyError('Ticket status updates are unavailable right now.');
      return;
    }
    try {
      await onSupportTicketStatusChange(threadId, resolved);
      notify(resolved ? 'Ticket marked as resolved.' : 'Ticket reopened.');
    } catch (error) {
      notifyError(error.message);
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

  const deleteSellerAccount = async () => {
    if (!sellerPendingDelete || deletingSeller) return;
    if (typeof onSellerDelete !== 'function') {
      setSellerDeleteError('Seller deletion is unavailable right now.');
      return;
    }
    setDeletingSeller(true);
    setSellerDeleteError('');
    try {
      const warning = await onSellerDelete(sellerPendingDelete.id);
      setSellerPendingDelete(null);
      notify(warning || `${sellerPendingDelete.storeName || sellerPendingDelete.name} was removed. Its products are unpublished and historical records are retained.`);
    } catch (error) {
      setSellerDeleteError(error.message);
    } finally {
      setDeletingSeller(false);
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

  const openCustomerDetails = (customer) => {
    setSelectedCustomer(customer);
    setCustomerEditDraft({
      name: customer.name || '',
      email: customer.email || '',
      phone: customer.phone || ''
    });
    setCustomerEditMode(false);
    setCustomerSaveError('');
    setCustomerPasswordResetOpen(false);
    setCustomerPasswordDraft('');
    setCustomerPasswordConfirmation('');
    setCustomerPasswordError('');
  };

  const closeCustomerDetails = () => {
    if (savingCustomer || savingCustomerPassword) return;
    setSelectedCustomer(null);
    setCustomerPasswordResetOpen(false);
    setCustomerPasswordDraft('');
    setCustomerPasswordConfirmation('');
    setCustomerPasswordError('');
  };

  const saveCustomerDetails = async (event) => {
    event.preventDefault();
    if (!selectedCustomer || !customerEditDraft) return;
    if (typeof onCustomerUpdate !== 'function') {
      setCustomerSaveError('Customer editing is unavailable right now.');
      return;
    }
    setSavingCustomer(true);
    setCustomerSaveError('');
    try {
      const updatedCustomer = await onCustomerUpdate(selectedCustomer.id, customerEditDraft);
      setSelectedCustomer(updatedCustomer);
      setCustomerEditDraft({
        name: updatedCustomer.name || '',
        email: updatedCustomer.email || '',
        phone: updatedCustomer.phone || ''
      });
      setCustomerEditMode(false);
      notify(`Customer details updated for ${updatedCustomer.name}.`);
    } catch (error) {
      setCustomerSaveError(error.message);
    } finally {
      setSavingCustomer(false);
    }
  };

  const resetCustomerPassword = async (event) => {
    event.preventDefault();
    if (!selectedCustomer) return;
    if (customerPasswordDraft !== customerPasswordConfirmation) {
      setCustomerPasswordError('The passwords do not match.');
      return;
    }
    if (typeof onCustomerPasswordReset !== 'function') {
      setCustomerPasswordError('Customer password reset is unavailable right now.');
      return;
    }
    setSavingCustomerPassword(true);
    setCustomerPasswordError('');
    try {
      await onCustomerPasswordReset(selectedCustomer.id, customerPasswordDraft);
      notify(`Password reset for ${selectedCustomer.email}. The customer must sign in again.`);
      setCustomerPasswordResetOpen(false);
      setCustomerPasswordDraft('');
      setCustomerPasswordConfirmation('');
    } catch (error) {
      setCustomerPasswordError(error.message);
    } finally {
      setSavingCustomerPassword(false);
    }
  };

  const deleteCustomerAccount = async () => {
    if (!customerPendingDelete || deletingCustomer) return;
    if (typeof onCustomerDelete !== 'function') {
      setCustomerDeleteError('Customer deletion is unavailable right now.');
      return;
    }
    setDeletingCustomer(true);
    setCustomerDeleteError('');
    try {
      const warning = await onCustomerDelete(customerPendingDelete.id);
      setCustomerPendingDelete(null);
      notify(warning || `${customerPendingDelete.name}’s account was removed and its historical records were anonymized.`);
    } catch (error) {
      setCustomerDeleteError(error.message);
    } finally {
      setDeletingCustomer(false);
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

  const openOrderDetails = (orderId) => {
    const order = orders.find((item) => item.id === orderId || item.apiId === orderId);
    if (!order) {
      notifyError(`Order ${orderId} is no longer available. Refresh the admin console and try again.`);
      return;
    }
    setSelectedOrder(order);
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
            <NotificationBell onNavigate={(target) => {
              const targetTab = ({
                orders: 'orders',
                support: 'support',
                products: 'products',
                sellers: 'msmes'
              })[target] || 'overview';
              setActiveTab(targetTab);
              setQuery('');
            }} />
            <div className="flex items-center gap-2">
              <button type="button" onClick={refreshDashboard} disabled={refreshing} className="rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">
                <i className={`fa-solid ${refreshing ? 'fa-spinner fa-spin' : 'fa-rotate-right'} mr-1.5`}></i>{refreshing ? 'Refreshing' : 'Refresh'}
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
                    <p className="mt-0.5 text-xs text-gray-400">Latest transactions · click an order number to see its details and delivery map</p>
                  </div>
                  <button type="button" onClick={() => setActiveTab('orders')} className="text-xs font-semibold text-blue-700 hover:text-blue-800">View all</button>
                </div>
                <OrderTable orders={orders.slice(0, 5)} onStatusChange={updateOrderStatus} onViewOrder={openOrderDetails} onTrackOrder={onTrackOrder} />
              </section>
            </div>
          )}

          {activeTab === 'orders' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="flex flex-col gap-3 border-b border-gray-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-gray-900">All Orders</h2>
                  <p className="mt-0.5 text-xs text-gray-400">{filteredOrders.length} transactions · click an order number to see its details and delivery map</p>
                </div>
                <button type="button" onClick={exportOrders} className="rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50"><i className="fa-solid fa-download mr-1.5"></i>Export</button>
              </div>
              <OrderTable orders={filteredOrders} onStatusChange={updateOrderStatus} onViewOrder={openOrderDetails} onTrackOrder={onTrackOrder} />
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
                  <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400"><tr><th className="px-5 py-3">Partner</th><th className="px-5 py-3">Location</th><th className="px-5 py-3">Documents</th><th className="px-5 py-3">Products</th><th className="px-5 py-3">Contact</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Actions</th></tr></thead>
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
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => openSellerDetails(partner)} className="whitespace-nowrap rounded-md border border-gray-200 px-3 py-1.5 font-semibold text-gray-700 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700">
                              View / edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSellerPendingDelete(partner);
                                setSellerDeleteError('');
                              }}
                              aria-label={`Delete ${partner.storeName || partner.name}`}
                              className="whitespace-nowrap rounded-md border border-red-200 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50"
                            >
                              Delete
                            </button>
                          </div>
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
                  <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400"><tr><th className="px-5 py-3">Customer</th><th className="px-5 py-3">Orders</th><th className="px-5 py-3">Total Spent</th><th className="px-5 py-3">Order Receipts</th><th className="px-5 py-3">Account</th></tr></thead>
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
                                <button type="button" onClick={() => openOrderDetails(receipt)} aria-label={`View transaction details for order ${receipt}`} title="View transaction details" className="rounded-md border border-gray-200 bg-white px-2 py-1 font-mono text-[10px] font-semibold text-blue-700 hover:border-blue-200 hover:bg-blue-50">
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
                        <td className="px-5 py-4">
                          <div className="flex flex-wrap gap-1.5">
                            <button type="button" onClick={() => openCustomerDetails(customer)} className="rounded-md border border-gray-200 bg-white px-3 py-2 text-[10px] font-semibold text-gray-700 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700">
                              Manage
                            </button>
                            <button type="button" onClick={() => {
                              setCustomerPendingDelete(customer);
                              setCustomerDeleteError('');
                            }} className="rounded-md border border-red-200 bg-white px-3 py-2 text-[10px] font-semibold text-red-700 hover:bg-red-50">
                              Delete
                            </button>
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
                  <h2 className="text-sm font-semibold text-gray-900">Support Inbox</h2>
                  <p className="mt-0.5 text-xs text-gray-400">{supportAccounts.length} accounts · {supportTicketCount} tickets · {supportUnreadCount} unread</p>
                </div>
              </div>
              <div className="grid min-h-[30rem] md:grid-cols-[minmax(13rem,0.8fr)_minmax(0,1.8fr)]">
                <nav aria-label="Support accounts" className={`divide-y divide-gray-100 overflow-y-auto border-r border-gray-100 ${selectedSupportAccount ? 'hidden md:block' : ''}`}>
                  {filteredSupportAccounts.map((account) => {
                    const selected = account.accountId === selectedSupportAccountId;
                    return (
                      <button
                        key={account.accountId}
                        type="button"
                        onClick={() => openSupportAccount(account)}
                        aria-label={`Open support history for ${account.senderName}${account.unreadCount ? `, ${account.unreadCount} unread` : ''}`}
                        aria-current={selected ? 'true' : undefined}
                        className={`flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition ${selected ? 'bg-blue-50 text-blue-900' : 'bg-white text-gray-800 hover:bg-gray-50'}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{account.senderName}</span>
                          <span className="mt-0.5 block text-[10px] text-gray-400">{account.threads.length} ticket{account.threads.length === 1 ? '' : 's'}</span>
                        </span>
                        {account.threads.some((thread) => pinnedSupportThreadIds.includes(`support:${thread.threadId}`)) && (
                          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-[9px] font-semibold text-amber-700">Pinned</span>
                        )}
                        {account.unreadCount > 0 && <span aria-label={`${account.unreadCount} unread`} className="h-2.5 w-2.5 shrink-0 rounded-full bg-blue-600" />}
                      </button>
                    );
                  })}
                  {!filteredSupportAccounts.length && (
                    <div className="px-4 py-12 text-center text-sm text-gray-400">
                      {supportMessages.length ? 'No accounts match your search.' : 'No support tickets yet.'}
                    </div>
                  )}
                </nav>
                {selectedSupportTicket ? (() => {
                  const requesterMessage = selectedSupportTicket.messages.find((message) => ['customer', 'seller'].includes(message.senderRole));
                  const requesterRole = requesterMessage?.senderRole || 'customer';
                  const canReply = Boolean(requesterMessage?.senderUserId);
                  const resolved = Boolean(selectedSupportTicket.lastMessage.resolvedAt);
                  const subject = requesterMessage?.subject || 'Customer support request';
                  return (
                    <section aria-label={`Ticket conversation: ${subject}`} className="flex min-h-[30rem] min-w-0 flex-col">
                      <header className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedSupportTicketId('')}
                            aria-label="Back to ticket titles"
                            className="rounded-md p-2 text-gray-500 hover:bg-gray-100 md:hidden"
                          >
                            <i className="fa-solid fa-arrow-left" aria-hidden="true"></i>
                          </button>
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold text-gray-900">{subject}</h3>
                            <p className="truncate text-[10px] text-gray-500">{selectedSupportAccount.senderName} · {selectedSupportAccount.senderEmail}</p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${resolved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                            {resolved ? 'Resolved' : 'Open'}
                          </span>
                          <ConversationActionsMenu
                            isPinned={pinnedSupportThreadIds.includes(`support:${selectedSupportTicket.threadId}`)}
                            onTogglePin={() => togglePinnedSupportThread(`support:${selectedSupportTicket.threadId}`)}
                            onMarkRead={selectedSupportTicket.unreadCount > 0
                              ? () => markSupportTicketRead(selectedSupportTicket.threadId)
                              : undefined}
                            onToggleResolved={() => updateSupportTicketStatus(selectedSupportTicket.threadId, !resolved)}
                            isResolved={resolved}
                          />
                        </div>
                      </header>
                      <div aria-label={`Messages for ${subject}`} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-gray-50 p-4">
                        {selectedSupportTicket.messages.map((message) => (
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
                        <form onSubmit={(event) => sendSupportReply(event, selectedSupportTicket.threadId)} className="flex gap-2 border-t border-gray-100 p-3">
                          <textarea
                            required
                            maxLength={2000}
                            rows={2}
                            value={supportReplyDrafts[selectedSupportTicket.threadId] || ''}
                            onChange={(event) => setSupportReplyDrafts((drafts) => ({ ...drafts, [selectedSupportTicket.threadId]: event.target.value }))}
                            aria-label={`Reply to ${selectedSupportAccount.senderName} about ${subject}`}
                            placeholder={`Reply to this ${requesterRole}...`}
                            className="min-w-0 flex-1 resize-none rounded-md border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-100"
                          />
                          <button
                            type="submit"
                            disabled={Boolean(sendingSupportReply) || !(supportReplyDrafts[selectedSupportTicket.threadId] || '').trim()}
                            className="self-end rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                          >
                            {sendingSupportReply === selectedSupportTicket.threadId ? 'Sending...' : 'Reply'}
                          </button>
                        </form>
                      ) : (
                        <p className="border-t border-gray-100 bg-white px-4 py-3 text-xs text-gray-600">
                          This historical request is not linked to an active account and cannot receive in-app replies.
                        </p>
                      )}
                    </section>
                  );
                })() : selectedSupportAccount ? (
                  <section aria-label={`Tickets for ${selectedSupportAccount.senderName}`} className="flex min-h-[30rem] min-w-0 flex-col">
                    <header className="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setSelectedSupportAccountId('')}
                        aria-label="Back to support accounts"
                        className="rounded-md p-2 text-gray-500 hover:bg-gray-100 md:hidden"
                      >
                        <i className="fa-solid fa-arrow-left" aria-hidden="true"></i>
                      </button>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-gray-900">{selectedSupportAccount.senderName}</h3>
                        <p className="truncate text-[11px] text-gray-500">
                          {selectedSupportAccount.senderRole === 'seller' ? 'Seller' : 'Customer'} · {selectedSupportAccount.senderEmail}
                        </p>
                      </div>
                    </header>
                    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-gray-50 p-4">
                      {selectedSupportAccount.threads.map((thread) => {
                        const requesterMessage = thread.messages.find((message) => ['customer', 'seller'].includes(message.senderRole));
                        const subject = requesterMessage?.subject || 'Customer support request';
                        const resolved = Boolean(thread.lastMessage.resolvedAt);
                        return (
                          <button
                            key={thread.threadId}
                            type="button"
                            onClick={() => openSupportTicket(thread)}
                            aria-label={`Open ticket: ${subject}${thread.unreadCount ? `, ${thread.unreadCount} unread` : ''}`}
                            className="w-full rounded-lg border border-gray-200 bg-white p-4 text-left shadow-sm transition hover:border-blue-200 hover:bg-blue-50/40"
                          >
                            <span className="flex items-start justify-between gap-3">
                              <span className="min-w-0 break-words text-sm font-semibold text-gray-900">{subject}</span>
                              <span className="flex shrink-0 items-center gap-2">
                                {pinnedSupportThreadIds.includes(`support:${thread.threadId}`) && <i className="fa-solid fa-thumbtack text-[10px] text-amber-600" aria-label="Pinned" />}
                                {thread.unreadCount > 0 && <span aria-label={`${thread.unreadCount} unread`} className="h-2.5 w-2.5 rounded-full bg-blue-600" />}
                              </span>
                            </span>
                            <span className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-gray-500">
                              <span>{requesterMessage?.orderReference ? `Order ${requesterMessage.orderReference} · ` : ''}Last update {new Date(thread.lastMessage.createdAt).toLocaleString()}</span>
                              <span className={`rounded-full border px-2 py-0.5 font-semibold ${resolved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                                {resolved ? 'Resolved' : 'Open'}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ) : (
                  <div className="hidden items-center justify-center p-8 text-center text-sm text-gray-400 md:flex">
                    Select an account to view ticket titles.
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
      {selectedCustomer && customerEditDraft && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeCustomerDetails();
          }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="customer-details-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <h2 id="customer-details-title" className="text-base font-semibold text-gray-900">{customerEditMode ? 'Edit customer information' : 'Customer account'}</h2>
                <p className="mt-1 text-xs text-gray-500">Manage this customer’s contact details and sign-in password.</p>
              </div>
              <button type="button" onClick={closeCustomerDetails} disabled={savingCustomer || savingCustomerPassword} aria-label="Close customer details" className="rounded-md px-2 py-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50">
                <i className="fa-solid fa-xmark" aria-hidden="true"></i>
              </button>
            </div>
            {customerEditMode ? (
              <form onSubmit={saveCustomerDetails} className="space-y-4 p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  {[
                    ['name', 'Full name', 'text', 160],
                    ['email', 'Email address', 'email', 254],
                    ['phone', 'Phone number', 'tel', 40]
                  ].map(([field, label, type, maxLength]) => (
                    <label key={field} className={`block text-xs font-semibold text-gray-700 ${field === 'name' ? 'sm:col-span-2' : ''}`}>
                      {label}
                      <input
                        required
                        type={type}
                        value={customerEditDraft[field]}
                        onChange={(event) => setCustomerEditDraft((draft) => ({ ...draft, [field]: event.target.value }))}
                        maxLength={maxLength}
                        autoComplete={field === 'name' ? 'name' : field === 'email' ? 'email' : 'tel'}
                        className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2.5 text-sm font-normal focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                  ))}
                </div>
                {customerSaveError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{customerSaveError}</p>}
                <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                  <button type="button" onClick={() => {
                    setCustomerEditMode(false);
                    setCustomerSaveError('');
                    setCustomerEditDraft({
                      name: selectedCustomer.name || '',
                      email: selectedCustomer.email || '',
                      phone: selectedCustomer.phone || ''
                    });
                  }} disabled={savingCustomer} className="rounded-md border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50">Cancel</button>
                  <button type="submit" disabled={savingCustomer} className="rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{savingCustomer ? 'Saving…' : 'Save changes'}</button>
                </div>
              </form>
            ) : (
              <div className="space-y-5 p-5">
                <dl className="grid gap-4 sm:grid-cols-2">
                  {[
                    ['Full name', selectedCustomer.name],
                    ['Email address', selectedCustomer.email],
                    ['Phone number', selectedCustomer.phone],
                    ['Account created', selectedCustomer.created_at ? new Date(selectedCustomer.created_at).toLocaleDateString('en-PH') : '']
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{label}</dt>
                      <dd className="mt-1 break-words text-sm font-medium text-gray-800">{value || 'Not provided'}</dd>
                    </div>
                  ))}
                </dl>
                <section className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                  <h3 className="text-xs font-semibold text-gray-800">Customer password</h3>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500">Set a new password if the customer cannot sign in. The current password is never shown.</p>
                  {customerPasswordResetOpen ? (
                    <form onSubmit={resetCustomerPassword} className="mt-3 space-y-3">
                      <label className="block text-xs font-semibold text-gray-700">
                        New password
                        <input required type="password" minLength={6} maxLength={72} autoComplete="new-password" value={customerPasswordDraft} onChange={(event) => setCustomerPasswordDraft(event.target.value)} className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm font-normal focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                      </label>
                      <label className="block text-xs font-semibold text-gray-700">
                        Confirm new password
                        <input required type="password" minLength={6} maxLength={72} autoComplete="new-password" value={customerPasswordConfirmation} onChange={(event) => setCustomerPasswordConfirmation(event.target.value)} className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm font-normal focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                      </label>
                      {customerPasswordError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{customerPasswordError}</p>}
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => {
                          setCustomerPasswordResetOpen(false);
                          setCustomerPasswordDraft('');
                          setCustomerPasswordConfirmation('');
                          setCustomerPasswordError('');
                        }} disabled={savingCustomerPassword} className="rounded-md border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">Cancel</button>
                        <button type="submit" disabled={savingCustomerPassword} className="rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{savingCustomerPassword ? 'Resetting…' : 'Set new password'}</button>
                      </div>
                    </form>
                  ) : (
                    <button type="button" onClick={() => {
                      setCustomerPasswordResetOpen(true);
                      setCustomerPasswordError('');
                    }} className="mt-3 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100">Reset password</button>
                  )}
                </section>
                <div className="flex justify-end border-t border-gray-100 pt-4">
                  <button type="button" onClick={() => {
                    setCustomerEditMode(true);
                    setCustomerSaveError('');
                    setCustomerPasswordResetOpen(false);
                    setCustomerPasswordDraft('');
                    setCustomerPasswordConfirmation('');
                  }} disabled={savingCustomerPassword} className="rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">Edit details</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
      {customerPendingDelete && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-gray-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingCustomer) setCustomerPendingDelete(null);
          }}
        >
          <section role="alertdialog" aria-modal="true" aria-labelledby="customer-delete-title" aria-describedby="customer-delete-description" className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl">
            <h2 id="customer-delete-title" className="text-base font-semibold text-gray-900">Delete customer account?</h2>
            <p id="customer-delete-description" className="mt-2 text-sm leading-relaxed text-gray-600">
              This disables {customerPendingDelete.name}’s sign-in, removes their profile and saved addresses, and anonymizes contact and delivery details. Order totals, items, reviews, and conversation history remain. Message text itself is retained.
            </p>
            {customerDeleteError && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{customerDeleteError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setCustomerPendingDelete(null)} disabled={deletingCustomer} className="rounded-md border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60">Cancel</button>
              <button type="button" onClick={deleteCustomerAccount} disabled={deletingCustomer} className="rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-wait disabled:opacity-60">{deletingCustomer ? 'Deleting…' : 'Delete customer'}</button>
            </div>
          </section>
        </div>
      )}
      {sellerPendingDelete && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-gray-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingSeller) setSellerPendingDelete(null);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="seller-delete-title"
            aria-describedby="seller-delete-description"
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl"
          >
            <h2 id="seller-delete-title" className="text-base font-semibold text-gray-900">Delete MSME seller?</h2>
            <p id="seller-delete-description" className="mt-2 text-sm leading-relaxed text-gray-600">
              This permanently removes {sellerPendingDelete.storeName || sellerPendingDelete.name}’s seller account and sign-in. Their products will be unpublished and unassigned; past orders and support or seller conversations will be kept as history. Verification documents and the profile photo will be removed.
            </p>
            {sellerDeleteError && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{sellerDeleteError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSellerPendingDelete(null)}
                disabled={deletingSeller}
                className="rounded-md border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={deleteSellerAccount}
                disabled={deletingSeller}
                className="rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-wait disabled:opacity-60"
              >
                {deletingSeller ? 'Deleting…' : 'Delete seller'}
              </button>
            </div>
          </section>
        </div>
      )}
      {selectedOrder && (
        <Modal title={`Order ${selectedOrder.id} details`} icon="fa-receipt" onClose={() => setSelectedOrder(null)} size="max-w-5xl">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.85fr)]">
            <div className="space-y-5">
              <section className="rounded-lg border border-gray-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Transaction</p>
                    <p className="mt-1 font-mono text-sm font-bold text-gray-900">{selectedOrder.id}</p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${STATUS_STYLES[selectedOrder.status] || 'border-gray-200 bg-gray-50 text-gray-700'}`}>{selectedOrder.status}</span>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div><dt className="text-gray-500">Customer</dt><dd className="mt-1 font-semibold text-gray-800">{selectedOrder.customer}</dd></div>
                  <div><dt className="text-gray-500">Date</dt><dd className="mt-1 font-semibold text-gray-800">{selectedOrder.date}</dd></div>
                  <div><dt className="text-gray-500">Payment status</dt><dd className="mt-1 font-semibold text-gray-800">{selectedOrder.paymentStatus}</dd></div>
                  <div><dt className="text-gray-500">Payment method</dt><dd className="mt-1 font-semibold text-gray-800">{selectedOrder.payment}</dd></div>
                </dl>
              </section>
              <section className="rounded-lg border border-gray-200 p-4">
                <h3 className="text-xs font-semibold text-gray-900">Transaction items</h3>
                <div className="mt-3 divide-y divide-gray-100">
                  {(selectedOrder.products || []).map((item) => (
                    <div key={`${item.id}-${item.name}`} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                      <div><p className="font-semibold text-gray-800">{item.name}</p><p className="mt-0.5 text-gray-500">{item.quantity} × {formatPeso(item.price)}</p></div>
                      <span className="shrink-0 font-semibold text-gray-800">{formatPeso(item.price * item.quantity)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-2 space-y-1 border-t border-gray-100 pt-3 text-xs">
                  <div className="flex justify-between text-gray-600"><span>Subtotal</span><span>{formatPeso(selectedOrder.subtotal || 0)}</span></div>
                  <div className="flex justify-between text-gray-600"><span>Shipping</span><span>{formatPeso(selectedOrder.shippingFee || 0)}</span></div>
                  <div className="flex justify-between pt-1 font-bold text-gray-900"><span>Total</span><span>{formatPeso(selectedOrder.total)}</span></div>
                </div>
              </section>
            </div>
            <div className="space-y-5">
              <section className="rounded-lg border border-gray-200 p-4">
                <h3 className="text-xs font-semibold text-gray-900">Customer delivery information</h3>
                {selectedOrder.deliveryAddress ? (
                  <dl className="mt-3 space-y-2 text-xs">
                    <div><dt className="text-gray-500">Recipient</dt><dd className="mt-0.5 font-semibold text-gray-800">{selectedOrder.deliveryAddress.name || selectedOrder.customer}</dd></div>
                    {(selectedOrder.deliveryAddress.phone || selectedOrder.deliveryAddress.email || selectedOrder.customerEmail) && (
                      <div>
                        <dt className="text-gray-500">Contact</dt>
                        <dd className="mt-0.5 space-y-0.5 font-semibold text-gray-800">
                          {selectedOrder.deliveryAddress.phone && <p>{selectedOrder.deliveryAddress.phone}</p>}
                          {(selectedOrder.deliveryAddress.email || selectedOrder.customerEmail) && <p className="break-all">{selectedOrder.deliveryAddress.email || selectedOrder.customerEmail}</p>}
                        </dd>
                      </div>
                    )}
                    <div><dt className="text-gray-500">Address</dt><dd className="mt-0.5 leading-relaxed text-gray-800">{[
                      selectedOrder.deliveryAddress.address,
                      selectedOrder.deliveryAddress.barangay && `Brgy. ${selectedOrder.deliveryAddress.barangay}`,
                      selectedOrder.deliveryAddress.city,
                      selectedOrder.deliveryAddress.province,
                      selectedOrder.deliveryAddress.postalCode
                    ].filter(Boolean).join(', ') || 'Not provided'}</dd></div>
                    {selectedOrder.deliveryAddress.deliveryNotes && <div><dt className="text-gray-500">Delivery notes</dt><dd className="mt-0.5 whitespace-pre-wrap text-gray-800">{selectedOrder.deliveryAddress.deliveryNotes}</dd></div>}
                  </dl>
                ) : <p className="mt-3 text-xs text-gray-500">No delivery address is saved for this order.</p>}
              </section>
              <section className="rounded-lg border border-gray-200 p-3">
                <h3 className="mb-2 px-1 text-xs font-semibold text-gray-900">Approximate delivery map</h3>
                <SellerOrderMap
                  city={selectedOrder.deliveryAddress?.city}
                  province={selectedOrder.deliveryAddress?.province}
                  originCity={selectedOrderOrigin?.city}
                  originProvince={selectedOrderOrigin?.province}
                />
              </section>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function OrderTable({ orders, onStatusChange, onViewOrder, onTrackOrder }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400">
          <tr><th className="px-5 py-3 font-semibold">Order</th><th className="px-5 py-3 font-semibold">Customer</th><th className="px-5 py-3 font-semibold">Date</th><th className="px-5 py-3 font-semibold">Payment</th><th className="px-5 py-3 font-semibold">Total</th><th className="px-5 py-3 font-semibold">Status</th><th className="px-5 py-3 font-semibold">Tracking</th></tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {orders.map((order) => (
            <tr key={order.id} className="hover:bg-gray-50">
              <td className="px-5 py-3.5">
                <button type="button" onClick={() => onViewOrder?.(order.id)} aria-label={`View transaction details for order ${order.id}`} title="Open transaction details and delivery map" className="cursor-pointer text-left">
                  <span className="block font-semibold text-blue-700 underline-offset-2 hover:text-blue-900 hover:underline">{order.id}</span>
                  <span className="mt-0.5 block text-[10px] text-gray-400">{order.items} items · {order.region}</span>
                </button>
              </td>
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
