import React, { useMemo, useState } from 'react';
import PhilippineSun from './PhilippineSun';

const formatPeso = (amount) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0
  }).format(amount);

const INITIAL_ORDERS = [
  { id: 'EB-2026-7842', customer: 'Maria Clara Santos', region: 'Cebu', total: 1250, items: 3, status: 'Processing', date: 'Dec 5, 2026', payment: 'GCash' },
  { id: 'EB-2026-7839', customer: 'Jose Miguel Reyes', region: 'Davao City', total: 860, items: 2, status: 'Shipped', date: 'Dec 5, 2026', payment: 'Maya' },
  { id: 'EB-2026-7834', customer: 'Ana Liza Cruz', region: 'Quezon City', total: 2340, items: 5, status: 'Delivered', date: 'Dec 4, 2026', payment: 'Card' },
  { id: 'EB-2026-7828', customer: 'Roberto Garcia', region: 'Iloilo City', total: 590, items: 2, status: 'Pending', date: 'Dec 4, 2026', payment: 'COD' },
  { id: 'EB-2026-7816', customer: 'Camille Mendoza', region: 'Cagayan de Oro', total: 1680, items: 4, status: 'Delivered', date: 'Dec 3, 2026', payment: 'GCash' },
  { id: 'EB-2026-7809', customer: 'Daniel Flores', region: 'Legazpi City', total: 720, items: 2, status: 'Cancelled', date: 'Dec 3, 2026', payment: 'Maya' }
];

const INITIAL_MSMES = [
  { id: 'MSME-014', name: 'Good Shepherd Products', region: 'CAR', province: 'Benguet', products: 8, sales: 28450, status: 'Verified' },
  { id: 'MSME-021', name: 'Malagos Chocolatier', region: 'Region XI', province: 'Davao del Sur', products: 5, sales: 23180, status: 'Verified' },
  { id: 'MSME-018', name: 'MERZCI Pasalubong', region: 'Region VI', province: 'Negros Occidental', products: 12, sales: 19640, status: 'Verified' },
  { id: 'MSME-032', name: 'Marawi Food Collective', region: 'BARMM', province: 'Lanao del Sur', products: 6, sales: 12820, status: 'Pending' }
];

const CUSTOMERS = [
  { name: 'Maria Clara Santos', email: 'maria.clara@example.com', orders: 8, spent: 6840, receipts: ['EB-2026-7842', 'EB-2026-7511'] },
  { name: 'Jose Miguel Reyes', email: 'jose.reyes@example.com', orders: 5, spent: 4120, receipts: ['EB-2026-7839', 'EB-2026-7498'] },
  { name: 'Ana Liza Cruz', email: 'ana.cruz@example.com', orders: 12, spent: 9720, receipts: ['EB-2026-7834', 'EB-2026-7442'] },
  { name: 'Roberto Garcia', email: 'roberto.garcia@example.com', orders: 3, spent: 2150, receipts: ['EB-2026-7828'] }
];

const STATUS_STYLES = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Unverified: 'bg-red-50 text-red-700 border-red-200',
  Processing: 'bg-blue-50 text-blue-700 border-blue-200',
  Shipped: 'bg-violet-50 text-violet-700 border-violet-200',
  Delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Cancelled: 'bg-red-50 text-red-700 border-red-200',
  Verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

function StatusBadge({ status }) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-1 text-[11px] font-semibold ${STATUS_STYLES[status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}>
      {status}
    </span>
  );
}

export default function AdminDashboard({ products = [], orders: controlledOrders, customers: registeredCustomers = [], onOrderStatusChange, onProductStockChange, onTrackOrder, onBackToShop }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [query, setQuery] = useState('');
  const [localOrders, setLocalOrders] = useState(INITIAL_ORDERS);
  const orders = controlledOrders || localOrders;
  const [msmes, setMsmes] = useState(INITIAL_MSMES);
  const [productStock, setProductStock] = useState(() =>
    products.reduce((stock, product) => ({ ...stock, [product.id]: product.stock ?? 20 }), {})
  );
  const [productStatus, setProductStatus] = useState(() =>
    products.reduce((statuses, product) => ({ ...statuses, [product.id]: 'Verified' }), {})
  );
  const [notice, setNotice] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState([]);
  const [statusNotifications, setStatusNotifications] = useState([]);
  const [readStatusNotificationIds, setReadStatusNotificationIds] = useState([]);

  const tabItems = [
    ['overview', 'grid-2', 'Overview'],
    ['orders', 'receipt', 'Orders'],
    ['products', 'boxes-stacked', 'Products'],
    ['msmes', 'store', 'MSME Partners'],
    ['customers', 'users', 'Customers']
  ];

  const filteredOrders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return orders;
    return orders.filter((order) =>
      [order.id, order.customer, order.region, order.status].join(' ').toLowerCase().includes(needle)
    );
  }, [orders, query]);
  const notificationOrders = orders.slice(0, 5);
  const pendingOrderCount = orders.filter((order) => order.status === 'Pending').length;
  const unreadNotificationCount = orders.filter((order) =>
    order.status === 'Pending' && !readNotificationIds.includes(order.id)
  ).length + statusNotifications.filter((notification) =>
    !readStatusNotificationIds.includes(notification.id)
  ).length;

  const filteredProducts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return products;
    return products.filter((product) =>
      [product.name, product.region, product.province, product.maker].join(' ').toLowerCase().includes(needle)
    );
  }, [products, query]);

  const customerRows = useMemo(() => {
    const registeredEmails = new Set(registeredCustomers.map((customer) => customer.email.toLowerCase()));
    const demoCustomers = CUSTOMERS.filter((customer) => !registeredEmails.has(customer.email.toLowerCase()));
    const accountCustomers = registeredCustomers.map((customer) => {
      const customerOrders = orders.filter((order) => order.customerEmail?.toLowerCase() === customer.email.toLowerCase());
      return {
        ...customer,
        orders: customerOrders.length,
        spent: customerOrders.reduce((total, order) => total + Number(order.total || 0), 0),
        receipts: customerOrders.map((order) => order.id)
      };
    });
    const needle = query.trim().toLowerCase();
    return [...demoCustomers, ...accountCustomers].filter((customer) =>
      !needle || [customer.name, customer.email].join(' ').toLowerCase().includes(needle)
    );
  }, [registeredCustomers, orders, query]);

  const updateOrderStatus = (orderId, status) => {
    if (orders.find((order) => order.id === orderId)?.status === 'Cancelled') {
      setNotice(`Cancelled order ${orderId} is locked and cannot be changed.`);
      return;
    }
    if (onOrderStatusChange) {
      onOrderStatusChange(orderId, status);
    } else {
      setLocalOrders((items) => items.map((order) => order.id === orderId ? { ...order, status } : order));
    }
    const changedAt = new Date();
    setStatusNotifications((items) => [{
      id: `${orderId}-${changedAt.getTime()}`,
      orderId,
      status,
      time: changedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    }, ...items].slice(0, 5));
    setNotice(`Order ${orderId} moved to ${status}.`);
  };

  const updateStock = (productId, stock) => {
    const updatedStock = Math.max(0, Math.floor(Number(stock) || 0));
    setProductStock((items) => ({ ...items, [productId]: updatedStock }));
    onProductStockChange?.(productId, updatedStock);
  };

  const updateProductStatus = (productId, status) => {
    setProductStatus((items) => ({ ...items, [productId]: status }));
    const product = products.find((item) => item.id === productId);
    setNotice(`${product?.name || 'Product'} changed to ${status}.`);
  };

  const updateMsmeStatus = (partnerId, status) => {
    setMsmes((items) => items.map((partner) =>
      partner.id === partnerId ? { ...partner, status } : partner
    ));
    setNotice(`MSME ${partnerId} changed to ${status}.`);
  };

  const salesData = [42, 58, 51, 68, 61, 78, 72, 88, 82, 96, 91, 104];
  const chartMax = Math.max(...salesData);
  const chartPoints = salesData.map((value, index) => {
    const x = 16 + index * (568 / (salesData.length - 1));
    const y = 180 - (value / chartMax) * 145;
    return `${x},${y}`;
  }).join(' ');

  const title = tabItems.find(([key]) => key === activeTab)?.[2] || 'Overview';

  return (
    <div className="min-h-screen bg-gray-50 font-sans text-gray-900">
      {notice && (
        <div className="fixed right-4 top-20 z-[70] flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-4 py-3 text-xs font-semibold text-emerald-700 shadow-lg" role="status">
          <i className="fa-solid fa-circle-check"></i>
          {notice}
          <button type="button" onClick={() => setNotice('')} className="ml-2 text-gray-400 hover:text-gray-700" aria-label="Dismiss notification">
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>
      )}

      <aside className="fixed inset-y-0 left-0 z-50 hidden w-64 flex-col border-r border-gray-800 bg-gray-950 text-gray-300 lg:flex">
        <button type="button" onClick={onBackToShop} className="flex h-16 items-center gap-2.5 border-b border-gray-800 px-5 text-left">
          <PhilippineSun className="h-8 w-8" />
          <span>
            <span className="block font-serif text-lg font-bold text-white">E-Baligya</span>
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-amber-400">Admin Console</span>
          </span>
        </button>

        <nav className="flex-1 space-y-1 p-3">
          {tabItems.map(([key, icon, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => { setActiveTab(key); setQuery(''); }}
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${activeTab === key ? 'bg-blue-700 text-white' : 'text-gray-400 hover:bg-gray-900 hover:text-white'}`}
            >
              <i className={`fa-solid fa-${icon} w-4 text-center ${activeTab === key ? 'text-blue-200' : 'text-gray-500'}`}></i>
              {label}
            </button>
          ))}
        </nav>

        <div className="border-t border-gray-800 p-3">
          <button type="button" onClick={onBackToShop} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-gray-400 hover:bg-gray-900 hover:text-white">
            <i className="fa-solid fa-store w-4 text-center"></i>
            Back to marketplace
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-gray-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button type="button" onClick={onBackToShop} className="lg:hidden">
              <PhilippineSun className="h-8 w-8" />
            </button>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-gray-400">E-Baligya Management</p>
              <h1 className="text-lg font-semibold text-gray-900">{title}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative hidden sm:block">
              <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-400"></i>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={activeTab === 'products' ? 'Search products...' : 'Search...'}
                className="w-52 rounded-md border border-gray-200 bg-gray-50 py-2 pl-8 pr-3 text-xs focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const opening = !notificationsOpen;
                  setNotificationsOpen(opening);
                  if (opening) {
                    setReadNotificationIds((ids) => Array.from(new Set([
                      ...ids,
                      ...orders.filter((order) => order.status === 'Pending').map((order) => order.id)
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
                      {pendingOrderCount > 0
                        ? `${pendingOrderCount} order${pendingOrderCount === 1 ? '' : 's'} need attention`
                        : statusNotifications.length > 0 ? 'Order status updates' : 'Recent order activity'}
                    </p>
                  </div>
                  <div className="max-h-80 overflow-y-auto">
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
                    {notificationOrders.length ? notificationOrders.map((order) => (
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
                            {order.status === 'Pending' ? 'New order needs processing' : `Order ${order.status.toLowerCase()}`}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-gray-500">{order.id} · {order.customer}</span>
                          <span className="mt-1 block text-[10px] text-gray-400">{order.date}</span>
                        </span>
                        <i className="fa-solid fa-chevron-right mt-2 text-[10px] text-gray-400" aria-hidden="true"></i>
                      </button>
                    )) : !statusNotifications.length && (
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
            <button type="button" onClick={onBackToShop} className="hidden rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 sm:block">
              View store
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] p-4 sm:p-6 lg:p-8">
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  ['Total Revenue', '₱284,560', '+12.8%', 'peso-sign', 'bg-emerald-50 text-emerald-700'],
                  ['Orders', '1,284', '+8.2%', 'bag-shopping', 'bg-blue-50 text-blue-700'],
                  ['Registered MSMEs', '48', '+4 this month', 'store', 'bg-amber-50 text-amber-700'],
                  ['Active Customers', '3,482', '+14.5%', 'users', 'bg-violet-50 text-violet-700']
                ].map(([label, value, change, icon, styles]) => (
                  <section key={label} className="rounded-lg border border-gray-200 bg-white p-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-xs font-medium text-gray-500">{label}</p>
                        <p className="mt-2 text-2xl font-bold tracking-tight text-gray-900">{value}</p>
                      </div>
                      <div className={`grid h-10 w-10 place-items-center rounded-lg ${styles}`}><i className={`fa-solid fa-${icon}`}></i></div>
                    </div>
                    <p className="mt-3 text-[11px] font-semibold text-emerald-600">{change} <span className="font-normal text-gray-400">vs. last month</span></p>
                  </section>
                ))}
              </div>

              <div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,.7fr)]">
                <section className="rounded-lg border border-gray-200 bg-white p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold text-gray-900">Sales Overview</h2>
                      <p className="mt-0.5 text-xs text-gray-400">Monthly gross merchandise value</p>
                    </div>
                    <select className="rounded-md border border-gray-200 px-2.5 py-1.5 text-xs text-gray-600">
                      <option>Last 12 months</option>
                      <option>Last 6 months</option>
                    </select>
                  </div>
                  <svg viewBox="0 0 600 210" className="h-52 w-full" role="img" aria-label="Sales trend chart">
                    {[35, 80, 125, 170].map((y) => <line key={y} x1="16" x2="584" y1={y} y2={y} stroke="#e5e7eb" strokeWidth="1" />)}
                    <defs>
                      <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563eb" stopOpacity="0.18" />
                        <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <polygon points={`16,180 ${chartPoints} 584,180`} fill="url(#salesFill)" />
                    <polyline points={chartPoints} fill="none" stroke="#2563eb" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
                    {salesData.map((value, index) => {
                      const x = 16 + index * (568 / (salesData.length - 1));
                      const y = 180 - (value / chartMax) * 145;
                      return <circle key={index} cx={x} cy={y} r={index === salesData.length - 1 ? 4 : 2.5} fill="#fff" stroke="#2563eb" strokeWidth="2" />;
                    })}
                  </svg>
                </section>

                <section className="rounded-lg border border-gray-200 bg-white p-5">
                  <div className="mb-4">
                    <h2 className="text-sm font-semibold text-gray-900">Top Regions</h2>
                    <p className="mt-0.5 text-xs text-gray-400">By gross sales</p>
                  </div>
                  <div className="space-y-4">
                    {[
                      ['CAR', 'Baguio / Cordillera', 92],
                      ['Region VII', 'Central Visayas', 78],
                      ['Region XI', 'Davao Region', 71],
                      ['Region VI', 'Western Visayas', 64]
                    ].map(([region, place, percent]) => (
                      <div key={region}>
                        <div className="mb-1.5 flex items-center justify-between text-xs">
                          <span><strong className="text-gray-800">{region}</strong><span className="ml-1 text-gray-400">{place}</span></span>
                          <span className="font-semibold text-gray-600">{percent}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-amber-400" style={{ width: `${percent}%` }} /></div>
                      </div>
                    ))}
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
                <button type="button" onClick={() => setNotice('Order report exported.')} className="rounded-md border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50"><i className="fa-solid fa-download mr-1.5"></i>Export</button>
              </div>
              <div className="px-4 py-3 sm:hidden">
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search orders..." className="w-full rounded-md border border-gray-200 px-3 py-2 text-xs" />
              </div>
              <OrderTable orders={filteredOrders} onStatusChange={updateOrderStatus} onTrackOrder={onTrackOrder} />
            </section>
          )}

          {activeTab === 'products' && (
            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                <div><h2 className="text-sm font-semibold text-gray-900">Product Inventory</h2><p className="mt-0.5 text-xs text-gray-400">{filteredProducts.length} delicacies in catalog</p></div>
              </div>
              <div className="px-4 py-3 sm:hidden">
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products..." className="w-full rounded-md border border-gray-200 px-3 py-2 text-xs" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400">
                    <tr><th className="px-5 py-3 font-semibold">Product</th><th className="px-5 py-3 font-semibold">Region</th><th className="px-5 py-3 font-semibold">Price</th><th className="px-5 py-3 font-semibold">Stock</th><th className="px-5 py-3 font-semibold">Status</th></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredProducts.slice(0, 30).map((product) => {
                      const stock = productStock[product.id] ?? product.stock ?? 20;
                      const status = productStatus[product.id] || 'Verified';
                      return (
                        <tr key={product.id} className="hover:bg-gray-50">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-3"><img src={product.image} alt="" className="h-10 w-10 rounded-md object-cover" /><div><p className="font-semibold text-gray-900">{product.name}</p><p className="mt-0.5 text-[10px] text-gray-400">{product.province}</p></div></div>
                          </td>
                          <td className="px-5 py-3 text-gray-600">{product.region}</td>
                          <td className="px-5 py-3 font-semibold text-gray-900">{formatPeso(product.price)}</td>
                          <td className="px-5 py-3"><input type="number" min="0" value={stock} onChange={(event) => updateStock(product.id, event.target.value)} className="w-20 rounded-md border border-gray-200 px-2 py-1.5 tabular text-gray-700" /></td>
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
                  <thead className="border-b border-gray-100 bg-gray-50 text-[10px] uppercase tracking-wider text-gray-400"><tr><th className="px-5 py-3">Partner</th><th className="px-5 py-3">Region</th><th className="px-5 py-3">Products</th><th className="px-5 py-3">Sales</th><th className="px-5 py-3">Status</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {msmes.map((partner) => (
                      <tr key={partner.id} className="hover:bg-gray-50">
                        <td className="px-5 py-4"><p className="font-semibold text-gray-900">{partner.name}</p><p className="mt-0.5 text-[10px] text-gray-400">{partner.id} · {partner.province}</p></td>
                        <td className="px-5 py-4 text-gray-600">{partner.region}</td><td className="px-5 py-4 text-gray-700">{partner.products}</td><td className="px-5 py-4 font-semibold text-gray-900">{formatPeso(partner.sales)}</td>
                        <td className="px-5 py-4">
                          <select
                            value={partner.status}
                            onChange={(event) => updateMsmeStatus(partner.id, event.target.value)}
                            aria-label={`Change verification status for ${partner.name}`}
                            className={`rounded-full border px-2 py-1 text-[11px] font-semibold ${STATUS_STYLES[partner.status]}`}
                          >
                            <option value="Verified">Verified</option>
                            <option value="Pending">Pending</option>
                            <option value="Unverified">Unverified</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
                                <button type="button" onClick={() => setNotice(`Receipt ${receipt} selected.`)} className="rounded-md border border-gray-200 bg-white px-2 py-1 font-mono text-[10px] font-semibold text-blue-700 hover:border-blue-200 hover:bg-blue-50">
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
        </main>
      </div>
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
                <select value={order.status} onChange={(event) => onStatusChange(order.id, event.target.value)} disabled={order.status === 'Cancelled'} aria-label={`Status for order ${order.id}`} className={`rounded-full border px-2 py-1 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-70 ${STATUS_STYLES[order.status] || 'border-gray-200 bg-white text-gray-600'}`}>
                  {['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </td>
              <td className="px-5 py-3.5">
                <button type="button" onClick={() => onTrackOrder?.(order.id)} disabled={order.status === 'Cancelled'} title={order.status === 'Cancelled' ? 'Cancelled orders cannot be tracked' : 'Track order'} className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400">
                  <i className={`fa-solid ${order.status === 'Cancelled' ? 'fa-lock' : 'fa-location-dot'}`} aria-hidden="true"></i>{order.status === 'Cancelled' ? 'Locked' : 'Track'}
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
