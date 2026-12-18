// 04 — Ledger: purchase/sale CRUD, stock guard, summaries, archive restore
const { usersData, business, product } = require("../constants");
const { api, assertEq, check } = require("../Utils");

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (days) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const runLedgerTests = async () => {
  console.log("\n━━━ 04 · LEDGER ━━━");
  const owner = usersData.owner;
  let businessId = business.businessId;
  let productId = null;
  let purchaseId = null;
  let saleId = null;

  await check("business — read the test business id", async () => {
    const res = await api("GET", "/business/getBusiness", {
      token: owner.token,
    });
    assertEq(res.status, 200, "status");
    const mine = (res.data.myBusiness || []).find(
      (b) => b.BusinessID && b.BusinessName.startsWith("megazen_e2e_")
    );
    if (!mine) throw new Error("test business not found");
    businessId = mine.BusinessID;
    business.businessId = businessId;
  });

  await check("product — add a test product", async () => {
    const res = await api("POST", "/products/addProducts", {
      token: owner.token,
      body: {
        businessId,
        productName: product.productName,
        productRegistrationDate: today(),
        productUnitCost: product.productsUnitCost,
        productUnitPrice: product.productsUnitPrice,
        minimumQty: product.minimumQty,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data, "productIsAdded", "data");
  });

  await check("product — read the product id", async () => {
    const res = await api("GET", "/products/searchProducts/", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(res.status, 200, "status");
    const hit = (res.data.products || []).find(
      (p) => p.productName === product.productName
    );
    if (!hit) throw new Error("product not found");
    productId = hit.ProductId;
  });

  await check("stock — starts at 0", async () => {
    const res = await api("GET", "/Balance/stock", {
      token: owner.token,
      query: { businessId, productId },
    });
    assertEq(res.status, 200, "status");
    const row = (res.data.data || [])[0];
    if (!row) throw new Error("stock row missing");
    assertEq(Number(row.stock), 0, "stock");
  });

  await check("purchase — create on debt adds stock", async () => {
    const res = await api("POST", "/Purchase", {
      token: owner.token,
      body: {
        businessId,
        ProductId: productId,
        mainProductId: productId,
        registeredTimeDaily: today(),
        purchaseQty: 20,
        brokenQty: 0,
        unitCost: 10,
        purchasePaymentType: "On debt",
        debtDueDate: addDays(10),
      },
    });
    assertEq(res.status, 201, "status");
    assertEq(res.data.Message, "Success", "message");
    purchaseId = res.data.data.purchaseId;
    assertEq(res.data.data.paymentType, "debt", "paymentType");
    assertEq(Number(res.data.data.inventoryItem), 20, "inventoryItem");
  });

  await check("sale — create cash sale lowers stock", async () => {
    const res = await api("POST", "/Sales", {
      token: owner.token,
      body: {
        businessId,
        ProductId: productId,
        mainProductId: productId,
        registeredTimeDaily: today(),
        cashQty: 5,
        creditQty: 0,
        brokenQty: 0,
        unitPrice: 15,
        salesTypeValues: "On cash",
      },
    });
    assertEq(res.status, 201, "status");
    assertEq(res.data.Message, "Success", "message");
    saleId = res.data.data.saleId;
    assertEq(Number(res.data.data.inventoryItem), 15, "inventoryItem");
  });

  await check("sale — too much quantity is rejected", async () => {
    const res = await api("POST", "/Sales", {
      token: owner.token,
      body: {
        businessId,
        ProductId: productId,
        registeredTimeDaily: today(),
        cashQty: 100,
        unitPrice: 15,
        salesTypeValues: "On cash",
      },
    });
    assertEq(res.status, 400, "status");
    assertEq(
      String(res.data.Error || "").includes("Not enough stock"),
      true,
      "Error"
    );
  });

  await check("sale — negative stock allowed with confirmation flag", async () => {
    const res = await api("POST", "/Sales", {
      token: owner.token,
      body: {
        businessId,
        ProductId: productId,
        registeredTimeDaily: today(),
        cashQty: 100,
        unitPrice: 15,
        salesTypeValues: "On cash",
        allowNegativeStock: true,
      },
    });
    assertEq(res.status, 201, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(Number(res.data.data.inventoryItem), -85, "inventoryItem");
  });

  await check("sales list — summary totals all filtered rows", async () => {
    const res = await api("GET", "/Sales", {
      token: owner.token,
      query: { businessId, limit: 5 },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.total, 2, "total");
    assertEq(res.data.summary.totalQty, 105, "totalQty");
    assertEq(res.data.summary.totalAmount, 1575, "totalAmount");
  });

  await check("purchase list — summary and debt filter", async () => {
    const res = await api("GET", "/Purchase", {
      token: owner.token,
      query: { businessId, paymentType: "debt" },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.total, 1, "total");
    assertEq(res.data.summary.totalAmount, 200, "totalAmount");
  });

  await check("ledger — SQL filter and pagination", async () => {
    const res = await api("GET", "/Ledger", {
      token: owner.token,
      query: { businessId, paymentType: "debt", limit: 10 },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.total, 1, "total");
    assertEq(res.data.data[0].sourceType, "purchase", "sourceType");
    assertEq(res.data.summary.salesAmount, 0, "salesAmount for debt filter");
    assertEq(res.data.summary.purchaseAmount, 200, "purchaseAmount");
    const all = await api("GET", "/Ledger", {
      token: owner.token,
      query: { businessId, limit: 10 },
    });
    assertEq(all.data.total, 3, "all rows");
    assertEq(all.data.summary.salesAmount, 1575, "all salesAmount");
    assertEq(all.data.summary.purchaseAmount, 200, "all purchaseAmount");
  });

  await check("stock check — reports consistent", async () => {
    const res = await api("GET", "/Balance/check", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data.consistent, true, "consistent");
  });

  await check("stock rebuild — keeps stock the same", async () => {
    const res = await api("POST", "/Balance/rebuild", {
      token: owner.token,
      body: { businessId },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const stock = await api("GET", "/Balance/stock", {
      token: owner.token,
      query: { businessId, productId },
    });
    assertEq(Number(stock.data.data[0].stock), -85, "stock after rebuild");
  });

  await check("sale — edit quantity updates amount", async () => {
    const res = await api("PUT", `/Sales/${saleId}`, {
      token: owner.token,
      body: { businessId, cashQty: 10, Description: "edited" },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(Number(res.data.data.cashQty), 10, "cashQty");
  });

  await check("purchase — delete stores archive and lowers stock", async () => {
    const res = await api("DELETE", `/Purchase/${purchaseId}`, {
      token: owner.token,
      query: { businessId },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const stock = await api("GET", "/Balance/stock", {
      token: owner.token,
      query: { businessId, productId },
    });
    assertEq(Number(stock.data.data[0].stock), -110, "stock after delete");
  });

  await check("archive — restore deleted purchase", async () => {
    const list = await api("GET", "/Archive", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(list.status, 200, "status");
    const hit = (list.data.data || []).find(
      (a) => a.sourceType === "purchase" && a.sourceId === purchaseId
    );
    if (!hit) throw new Error("archive row missing");
    const restore = await api("POST", `/Archive/${hit.archiveId}/restore`, {
      token: owner.token,
      body: { businessId },
    });
    assertEq(restore.status, 200, `status (${JSON.stringify(restore.data)})`);
    assertEq(restore.data.Message, "Success", "message");
    const stock = await api("GET", "/Balance/stock", {
      token: owner.token,
      query: { businessId, productId },
    });
    assertEq(Number(stock.data.data[0].stock), -90, "stock after restore");
  });

  await check("sale — delete removes stock movement", async () => {
    const res = await api("DELETE", `/Sales/${saleId}`, {
      token: owner.token,
      query: { businessId },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const list = await api("GET", "/Sales", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(list.data.total, 1, "remaining sales");
  });
};

module.exports = { runLedgerTests };
