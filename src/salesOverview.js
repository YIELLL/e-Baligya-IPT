const dateKey = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0')
].join('-');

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
