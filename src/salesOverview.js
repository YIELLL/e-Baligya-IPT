const dateKey = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0')
].join('-');

export function buildSellerSalesReport(orders, { period = '30', specificDate = '', now = new Date() } = {}) {
  let startDate;
  let endDate;
  if (period === 'date') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(specificDate);
    if (!match) return { startDate: null, endDate: null, orders: [], totalValue: 0, totalOrders: 0, totalUnits: 0 };
    const [, year, month, day] = match;
    endDate = new Date(Number(year), Number(month) - 1, Number(day));
    if (dateKey(endDate) !== specificDate) {
      return { startDate: null, endDate: null, orders: [], totalValue: 0, totalOrders: 0, totalUnits: 0 };
    }
    startDate = new Date(endDate);
  } else {
    endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - (period === '15' ? 14 : 29));
  }

  const firstDay = dateKey(startDate);
  const lastDay = dateKey(endDate);
  const reportOrders = [];
  for (const order of orders) {
    if (order.paymentStatus !== 'demo' || String(order.status).toLowerCase() === 'cancelled') continue;
    const createdAt = new Date(order.createdAt);
    if (Number.isNaN(createdAt.getTime())) continue;
    const orderDate = dateKey(createdAt);
    if (orderDate < firstDay || orderDate > lastDay) continue;

    const items = order.items || order.products || [];
    const units = items.reduce((sum, item) => {
      const quantity = Number(item.quantity);
      return Number.isFinite(quantity) ? sum + quantity : sum;
    }, 0);
    const value = items.reduce((sum, item) => {
      const unitPrice = Number(item.unitPrice ?? item.price);
      const quantity = Number(item.quantity);
      return Number.isFinite(unitPrice) && Number.isFinite(quantity)
        ? sum + unitPrice * quantity
        : sum;
    }, 0);
    reportOrders.push({
      orderNumber: order.orderNumber || order.id,
      createdAt: order.createdAt,
      status: order.status,
      paymentStatus: order.paymentStatus,
      products: items.map((item) => `${item.quantity} × ${item.name}`).join('; '),
      units,
      value
    });
  }

  reportOrders.sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
  return {
    startDate,
    endDate,
    orders: reportOrders,
    totalValue: reportOrders.reduce((sum, order) => sum + order.value, 0),
    totalOrders: reportOrders.length,
    totalUnits: reportOrders.reduce((sum, order) => sum + order.units, 0)
  };
}

export function buildSalesOverview(orders, now = new Date()) {
  const endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - 30);

  const days = [];
  for (const date = new Date(startDate); date <= endDate; date.setDate(date.getDate() + 1)) {
    days.push({ key: dateKey(date), date: new Date(date), value: 0, orders: 0, units: 0 });
  }
  const dailyTotals = new Map(days.map((day) => [day.key, day]));
  let totalValue = 0;
  let totalOrders = 0;
  let totalUnits = 0;

  for (const order of orders) {
    if (order.paymentStatus !== 'demo' || String(order.status).toLowerCase() === 'cancelled') continue;
    const createdAt = new Date(order.createdAt);
    if (Number.isNaN(createdAt.getTime())) continue;
    const day = dailyTotals.get(dateKey(createdAt));
    if (!day) continue;

    const items = order.products || order.items || [];
    const value = items.reduce((sum, item) => {
      const unitPrice = Number(item.unitPrice ?? item.price);
      const quantity = Number(item.quantity);
      return Number.isFinite(unitPrice) && Number.isFinite(quantity)
        ? sum + unitPrice * quantity
        : sum;
    }, 0);
    const units = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    day.value += value;
    day.orders += 1;
    day.units += units;
    totalValue += value;
    totalOrders += 1;
    totalUnits += units;
  }

  return { startDate, endDate, days, totalValue, totalOrders, totalUnits };
}
