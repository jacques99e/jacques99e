const DAY_MS = 24 * 60 * 60 * 1000;

function isWithinDays(value, days, now) {
  const timestamp = Date.parse(value || "");
  const age = now.getTime() - timestamp;
  return Number.isFinite(timestamp) && age >= 0 && age < days * DAY_MS;
}

function isTestStore(store) {
  return /^boutique-test-roles(?:-|$)/i.test(String(store.slug || ""));
}

function summarizeStores(stores, products, sales, subscriptions, now) {
  const storeIds = new Set(stores.map((store) => store.id));
  const productStores = new Set(
    products.map((product) => product.store_id).filter((storeId) => storeIds.has(storeId))
  );
  const saleStores = new Set(
    sales.map((sale) => sale.store_id).filter((storeId) => storeIds.has(storeId))
  );
  const productAndSaleStores = new Set(
    [...productStores].filter((storeId) => {
      if (!saleStores.has(storeId)) return false;
      const productDates = products
        .filter((product) => product.store_id === storeId)
        .map((product) => Date.parse(product.created_at || ""))
        .filter(Number.isFinite);
      if (!productDates.length) return false;
      const firstProductDate = Math.min(...productDates);
      return sales.some(
        (sale) =>
          sale.store_id === storeId &&
          Date.parse(sale.created_at || "") >= firstProductDate
      );
    })
  );
  const paidStores = new Set(
    subscriptions
      .filter(
        (subscription) =>
          storeIds.has(subscription.store_id) &&
          ["pro", "business"].includes(String(subscription.plan).toLowerCase()) &&
          String(subscription.status).toLowerCase() === "active"
      )
      .map((subscription) => subscription.store_id)
  );
  const recentSales = (days) =>
    sales.filter((sale) => isWithinDays(sale.created_at, days, now));
  const recentStoreCount = (days) =>
    stores.filter((store) => isWithinDays(store.created_at, days, now)).length;

  return {
    stores: stores.length,
    products: products.length,
    sales: sales.length,
    newStores7d: recentStoreCount(7),
    products7d: products.filter((product) => isWithinDays(product.created_at, 7, now)).length,
    sales7d: recentSales(7).length,
    sales30d: recentSales(30).length,
    storesWithProduct: productStores.size,
    storesWithSale: saleStores.size,
    storesWithProductAndSale: productAndSaleStores.size,
    paidStores: [...paidStores].filter((storeId) => saleStores.has(storeId)).length,
    storesWithSale7d: new Set(recentSales(7).map((sale) => sale.store_id)).size,
    storesWithSale30d: new Set(recentSales(30).map((sale) => sale.store_id)).size,
  };
}

export function aggregateLaunchMetrics({ stores, products, sales, subscriptions }, now = new Date()) {
  const realStores = stores.filter((store) => !isTestStore(store));
  const realStoreIds = new Set(realStores.map((store) => store.id));
  const realProducts = products.filter((product) => realStoreIds.has(product.store_id));
  const realSales = sales.filter(
    (sale) =>
      realStoreIds.has(sale.store_id) &&
      !["failed", "cancelled", "canceled", "refunded", "rejected"].includes(
        String(sale.payment_status || "").toLowerCase()
      )
  );
  const realSubscriptions = subscriptions.filter((subscription) =>
    realStoreIds.has(subscription.store_id)
  );
  const groups = new Map([
    ["all", realStores],
    ["TG", realStores.filter((store) => store.country_code === "TG")],
    ["BJ", realStores.filter((store) => store.country_code === "BJ")],
    ["unknown", realStores.filter((store) => !["TG", "BJ"].includes(store.country_code))],
  ]);
  const byCountry = Object.fromEntries(
    [...groups].map(([country, countryStores]) => {
      const countryIds = new Set(countryStores.map((store) => store.id));
      return [
        country,
        summarizeStores(
          countryStores,
          realProducts.filter((product) => countryIds.has(product.store_id)),
          realSales.filter((sale) => countryIds.has(sale.store_id)),
          realSubscriptions.filter((subscription) => countryIds.has(subscription.store_id)),
          now
        ),
      ];
    })
  );

  return byCountry;
}
