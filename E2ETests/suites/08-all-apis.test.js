// 08 — Remaining legacy API success paths: products update/delete/lists,
// purchase/sale detail and edit, ledger detail, balance CRUD, credit, debt,
// expenses, bank deposits, users update/delete, employee leave, business delete.
const path = require("path");
const fs = require("fs");
const { usersData, business, product, runId } = require("../constants");
const { api, assertEq, check } = require("../Utils");

const localDate = () => {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
};
const addDays = (days) => {
  const d = new Date(Date.now() + days * 86400000);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
};
const uploadsDir = path.resolve(__dirname, "../../uploads");

const jsonForm = (fields, extra) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  if (extra) extra(form);
  return form;
};

const runAllApisTests = async () => {
  console.log("\n━━━ 08 · ALL REMAINING APIS ━━━");
  const owner = usersData.owner;
  const employee = usersData.employee;
  const today = localDate();
  let businessId = business.businessId;
  let productId = null;
  let updatedProductId = null;
  let purchaseId = null;
  let saleId = null;
  let debtPurchaseId = null;
  let costsId = null;
  let expenseId = null;
  let uploadedExpenseFile = null;
  let bankDepositsId = null;

  await check("business — read owner test business id", async () => {
    const res = await api("GET", "/business/getBusiness", { token: owner.token });
    assertEq(res.status, 200, "status");
    const mine = (res.data.myBusiness || []).find(
      (b) => b.BusinessID && b.BusinessName.startsWith("megazen_e2e_")
    );
    if (!mine) throw new Error("owner test business not found");
    businessId = mine.BusinessID;
    business.businessId = businessId;
  });

  // ── Products ─────────────────────────────────────────────────────────────
  await check("products — read active product id", async () => {
    const res = await api("GET", "/products/searchProducts/", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(res.status, 200, "status");
    const hit = (res.data.products || []).find(
      (p) => p.productName === product.productName
    );
    if (!hit) throw new Error("active test product not found");
    productId = hit.ProductId;
  });

  await check("products — getRegistrableProducts returns active product", async () => {
    const res = await api("POST", "/products/getRegistrableProducts", {
      token: owner.token,
      body: {
        businessId,
        searchInput: product.productName,
        Target: "All Products",
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(
      (res.data.data || []).some((p) => p.ProductId === productId),
      true,
      "product listed"
    );
  });

  await check("products — updateProducts creates new active row", async () => {
    const newName = `${product.productName}_v2`;
    const res = await api("POST", "/products/updateProducts", {
      token: owner.token,
      body: {
        businessId,
        id: productId,
        productName: newName,
        productPrice: 20,
        productCost: 12,
        minimumQty: 5,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data, "Updated successfully", "data");
    const list = await api("GET", "/products/searchProducts/", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(list.status, 200, "list status");
    const fresh = (list.data.products || []).find((p) => p.productName === newName);
    if (!fresh) throw new Error("updated product not found");
    updatedProductId = fresh.ProductId;
    assertEq(updatedProductId === productId, false, "new product id");
  });

  await check("products — getRegisteredProducts returns active product", async () => {
    const res = await api("POST", "/products/getRegisteredProducts/", {
      token: owner.token,
      body: { businessId, BusinessId: businessId },
    });
    assertEq(res.status, 200, "status");
    assertEq(
      (res.data.data || []).some((p) => p.ProductId === updatedProductId),
      true,
      "updated product listed"
    );
  });

  // ── Purchases, sales, ledger ─────────────────────────────────────────────
  await check("purchase — create cash purchase for active product", async () => {
    const res = await api("POST", "/Purchase", {
      token: owner.token,
      body: {
        businessId,
        ProductId: updatedProductId,
        mainProductId: updatedProductId,
        registeredTimeDaily: today,
        purchaseQty: 10,
        brokenQty: 0,
        unitCost: 12,
        purchasePaymentType: "On cash",
      },
    });
    assertEq(res.status, 201, "status");
    assertEq(res.data.Message, "Success", "message");
    purchaseId = res.data.data.purchaseId;
  });

  await check("purchase — GET /Purchase/:id returns detail", async () => {
    const res = await api("GET", `/Purchase/${purchaseId}`, {
      token: owner.token,
      query: { businessId },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(res.data.data.purchaseId, purchaseId, "purchaseId");
  });

  await check("purchase — PUT /Purchase/:id updates cost and description", async () => {
    const res = await api("PUT", `/Purchase/${purchaseId}`, {
      token: owner.token,
      body: {
        businessId,
        unitCost: 11,
        Description: "updated purchase",
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(Number(res.data.data.unitCost), 11, "unitCost");
    assertEq(res.data.data.Description, "updated purchase", "Description");
  });

  await check("sale — create credit sale lowers stock", async () => {
    const res = await api("POST", "/Sales", {
      token: owner.token,
      body: {
        businessId,
        ProductId: updatedProductId,
        mainProductId: updatedProductId,
        registeredTimeDaily: today,
        cashQty: 0,
        creditQty: 2,
        brokenQty: 0,
        unitPrice: 20,
        salesTypeValues: "On credit",
        creditPaymentDate: addDays(10),
      },
    });
    assertEq(res.status, 201, "status");
    assertEq(res.data.Message, "Success", "message");
    saleId = res.data.data.saleId;
    assertEq(Number(res.data.data.creditQty), 2, "creditQty");
  });

  await check("sale — GET /Sales/:id returns detail", async () => {
    const res = await api("GET", `/Sales/${saleId}`, {
      token: owner.token,
      query: { businessId },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(res.data.data.saleId, saleId, "saleId");
  });

  await check("sale — PUT /Sales/:id updates description", async () => {
    const res = await api("PUT", `/Sales/${saleId}`, {
      token: owner.token,
      body: { businessId, Description: "updated credit sale" },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(res.data.data.Description, "updated credit sale", "Description");
  });

  await check("ledger — GET /Ledger/:id returns sale detail", async () => {
    const res = await api("GET", `/Ledger/${saleId}`, {
      token: owner.token,
      query: { businessId },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(res.data.data.sourceType, "sales", "sourceType");
    assertEq(Number(res.data.data.transactionId), saleId, "transactionId");
  });

  // ── Balance CRUD ─────────────────────────────────────────────────────────
  await check("balance — POST /Balance creates adjustment", async () => {
    const res = await api("POST", "/Balance", {
      token: owner.token,
      body: {
        businessId,
        ProductId: updatedProductId,
        mainProductId: updatedProductId,
        movementDate: today,
        qtyChange: 7,
        note: "e2e adjustment",
      },
    });
    assertEq(res.status, 201, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(Number(res.data.data.qtyChange), 7, "qtyChange");
    const balanceId = res.data.data.balanceId;
    const list = await api("GET", "/Balance", {
      token: owner.token,
      query: { businessId, sourceType: "adjustment", limit: 100 },
    });
    assertEq(list.status, 200, "list status");
    assertEq(
      (list.data.data || []).some((r) => r.balanceId === balanceId),
      true,
      "adjustment listed"
    );
    const one = await api("GET", `/Balance/${balanceId}`, {
      token: owner.token,
      query: { businessId },
    });
    assertEq(one.status, 200, "get status");
    assertEq(Number(one.data.data.qtyChange), 7, "get qtyChange");
    const upd = await api("PUT", `/Balance/${balanceId}`, {
      token: owner.token,
      body: { businessId, qtyChange: 9, note: "e2e adjustment updated" },
    });
    assertEq(upd.status, 200, "update status");
    assertEq(Number(upd.data.data.qtyChange), 9, "updated qtyChange");
    const del = await api("DELETE", `/Balance/${balanceId}`, {
      token: owner.token,
      query: { businessId },
    });
    assertEq(del.status, 200, "delete status");
    assertEq(del.data.Message, "Success", "delete message");
  });

  // ── Credit ───────────────────────────────────────────────────────────────
  await check("credit — list includes the credit sale", async () => {
    const res = await api("GET", "/Credit/getUsersCreditList", {
      token: owner.token,
      query: {
        businessId,
        fromDate: "notInDateRange",
        toDate: "notInDateRange",
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(
      (res.data.soldInDaily_SoldOncredits || []).some(
        (r) => Number(r.dailySalesId) === saleId
      ),
      true,
      "credit sale listed"
    );
  });

  await check("credit — confirmPayments saves a partial payment", async () => {
    const textData = JSON.stringify({
      businessId,
      creditPaymentDate: today,
      collectedAmount: 20,
      data: {
        dailySalesId: saleId,
        ProductId: updatedProductId,
        creditsalesQty: 2,
        unitPrice: 20,
      },
    });
    const form = jsonForm({ textData });
    const res = await api("PUT", "/confirmPayments", {
      form,
      query: { token: owner.token },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
  });

  await check("credit — updatePartiallyPaidInfo deletes payment row", async () => {
    const list = await api("GET", "/Credit/getUsersCreditList", {
      token: owner.token,
      query: {
        businessId,
        fromDate: "notInDateRange",
        toDate: "notInDateRange",
        creditSearchTarget: "History",
      },
    });
    assertEq(list.status, 200, "list status");
    const row = (list.data.partiallyPaidInTotal || []).find(
      (r) => Number(r.transactionId) === saleId
    );
    if (!row) throw new Error("credit collection row not found");
    const res = await api("POST", "/updatePartiallyPaidInfo", {
      token: owner.token,
      body: {
        businessId,
        DeletableInfo: [
          {
            collectionId: row.collectionId,
            collectionAttachedFiles: row.collectionAttachedFiles || "No file",
          },
        ],
        userPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const after = await api("GET", "/Credit/getUsersCreditList", {
      token: owner.token,
      query: {
        businessId,
        fromDate: "notInDateRange",
        toDate: "notInDateRange",
        creditSearchTarget: "History",
      },
    });
    assertEq(
      (after.data.partiallyPaidInTotal || []).some(
        (r) => r.collectionId === row.collectionId
      ),
      false,
      "payment row removed"
    );
  });

  // ── Debt ─────────────────────────────────────────────────────────────────
  await check("debt — create debt purchase and list it", async () => {
    const create = await api("POST", "/Purchase", {
      token: owner.token,
      body: {
        businessId,
        ProductId: updatedProductId,
        mainProductId: updatedProductId,
        registeredTimeDaily: today,
        purchaseQty: 5,
        brokenQty: 0,
        unitCost: 10,
        purchasePaymentType: "On debt",
        debtDueDate: addDays(10),
      },
    });
    assertEq(create.status, 201, "create status");
    debtPurchaseId = create.data.data.purchaseId;
    const list = await api("GET", "/debt/getDebtData", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(list.status, 200, "list status");
    assertEq(
      (list.data.data || []).some(
        (r) => Number(r.dailySalesId) === debtPurchaseId
      ),
      true,
      "debt purchase listed"
    );
  });

  await check("debt — confirmDebtPayment saves partial payment", async () => {
    const depositData = JSON.stringify({
      paidAmount: 20,
      paidDate: today,
      Descriptions: "partial payment",
      businessId,
      paymentType: "On cash",
      dailySalesId: debtPurchaseId,
    });
    const form = jsonForm({ depositData });
    const res = await api("PUT", "/debt/confirmDebtPayment", {
      form,
      query: { token: owner.token },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    assertEq(res.data.data, "you have paid part of the debt", "data");
  });

  await check("debt — deletePaidMoneyData removes the payment", async () => {
    const list = await api("GET", "/debt/getDebtData", {
      token: owner.token,
      query: { businessId },
    });
    const payment = (list.data.paiedMoney || []).find(
      (p) => Number(p.dailySalesId) === debtPurchaseId
    );
    if (!payment) throw new Error("debt payment not found");
    const res = await api("POST", "/debt/deletePaidMoneyData", {
      token: owner.token,
      body: {
        businessId,
        paymentId: payment.paymentId,
        dailySalesId: debtPurchaseId,
        userPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const after = await api("GET", "/debt/getDebtData", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(
      (after.data.paiedMoney || []).some(
        (p) => Number(p.paymentId) === Number(payment.paymentId)
      ),
      false,
      "payment removed"
    );
  });

  await check("debt — deleteDebtData removes the debt purchase", async () => {
    const res = await api("DELETE", "/debt/deleteDebtData", {
      token: owner.token,
      body: {
        businessId,
        userPassword: owner.registerPassword,
        deletableItem: { dailySalesId: debtPurchaseId },
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const after = await api("GET", "/debt/getDebtData", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(
      (after.data.data || []).some(
        (r) => Number(r.dailySalesId) === debtPurchaseId
      ),
      false,
      "debt purchase removed"
    );
  });

  // ── Expenses ─────────────────────────────────────────────────────────────
  await check("expenses — AddExpencesItems creates cost item", async () => {
    const res = await api("POST", "/Expences/AddExpencesItems/", {
      token: owner.token,
      body: {
        businessId,
        registrationDate: today,
        Costname: `e2eCost_${runId}_all`,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data, "Registered successfully", "data");
  });

  await check("expenses — list and search return the cost item", async () => {
    const list = await api("GET", "/getExpencesLists/", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(list.status, 200, "list status");
    const hit = (list.data.data || []).find(
      (c) => c.costName === `e2eCost_${runId}_all`
    );
    if (!hit) throw new Error("expense cost item not found");
    costsId = hit.costsId;
    const search = await api("POST", "/searchExpByName", {
      token: owner.token,
      body: { businessId, expName: `e2eCost_${runId}_all` },
    });
    assertEq(search.status, 200, "search status");
    assertEq(
      (search.data.data || []).some((c) => c.costsId === costsId),
      true,
      "search result"
    );
  });

  await check("expenses — registerExpenceTransaction multipart succeeds", async () => {
    const form = jsonForm(
      {
        businessId,
        costsId,
        expAmount: 100,
        expDescription: "e2e expense",
        expDate: today,
      },
      (f) => {
        f.append(
          "attachedFiles",
          new Blob(["fake expense receipt"], { type: "image/png" }),
          "expense.png"
        );
      }
    );
    const res = await api("POST", "/Expences/registerExpenceTransaction/", {
      form,
      query: { token: owner.token },
    });
    assertEq(res.status, 200, `status (${JSON.stringify(res.data)})`);
    assertEq(res.data.Message, "Success", "message");
    const list = await api("GET", "/Expences/getExpTransactions", {
      token: owner.token,
      query: { businessId, fromDate: today, toDate: today },
    });
    assertEq(list.status, 200, "list status");
    const row = (list.data.expenceTransaction || []).find(
      (e) => e.costDescription === "e2e expense"
    );
    if (!row) throw new Error("expense transaction not found");
    expenseId = row.expenseId;
    uploadedExpenseFile = row.attachedFilesName;
  });

  await check("expenses — updateMyexpencesList updates amount and note", async () => {
    const form = jsonForm({
      businessId,
      expenseId,
      costDescription: "e2e expense updated",
      costAmount: 150,
    });
    const res = await api("POST", "/Expences/updateMyexpencesList", {
      form,
      query: { token: owner.token },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const list = await api("GET", "/Expences/getExpTransactions", {
      token: owner.token,
      query: { businessId, fromDate: today, toDate: today },
    });
    const row = (list.data.expenceTransaction || []).find(
      (e) => e.expenseId === expenseId
    );
    if (!row) throw new Error("updated expense not found");
    assertEq(Number(row.costAmount), 150, "costAmount");
    assertEq(row.costDescription, "e2e expense updated", "costDescription");
  });

  await check("expenses — updateExpencesItem renames the cost item", async () => {
    const res = await api("POST", "/updateExpencesItem/", {
      token: owner.token,
      body: {
        businessId,
        costsId,
        costName: `e2eCost_${runId}_renamed`,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data, "updated successfully", "data");
  });

  await check("expenses — deleteExpenceTransaction deletes the expense", async () => {
    const res = await api("POST", "/Expences/deleteExpenceTransaction/", {
      token: owner.token,
      body: {
        businessId,
        expenseId,
        userPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data, "Successfully deleted", "data");
    const list = await api("GET", "/Expences/getExpTransactions", {
      token: owner.token,
      query: { businessId, fromDate: today, toDate: today },
    });
    assertEq(
      (list.data.expenceTransaction || []).some(
        (e) => e.expenseId === expenseId
      ),
      false,
      "expense removed"
    );
    if (uploadedExpenseFile && uploadedExpenseFile !== "No file") {
      try {
        fs.unlinkSync(path.join(uploadsDir, path.basename(uploadedExpenseFile)));
      } catch {}
    }
  });

  await check("expenses — both delete cost item routes succeed", async () => {
    const a = await api("POST", "/deleteExpenceItem", {
      token: owner.token,
      body: {
        businessId,
        costsId,
        userPassword: owner.registerPassword,
      },
    });
    assertEq(a.status, 200, "employee route status");
    assertEq(a.data.Message, "Success", "employee route message");
    const b = await api("POST", "/Expences/deleteExpencesItem", {
      token: owner.token,
      body: {
        businessId,
        costsId,
        userPassword: owner.registerPassword,
      },
    });
    assertEq(b.status, 200, "admin route status");
    assertEq(b.data.Message, "Success", "admin route message");
  });

  // ── Bank deposits ────────────────────────────────────────────────────────
  await check("bankDeposit — registerDeposit multipart succeeds", async () => {
    const textData = JSON.stringify({
      depositedDate: today,
      businessId,
      accountNumber: "100012345",
      depositedAmount: 100,
      clientSideUniqueId: `bank-${runId}-all`,
      depositsDescriptions: "e2e bank deposit",
    });
    const res = await api("POST", "/bankDeposit/registerDeposit", {
      form: jsonForm({ textData }),
      query: { token: owner.token },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const list = await api("GET", "/bankDeposit/getDeposit", {
      token: owner.token,
      query: { businessId, searchTarget: "getLast10records" },
    });
    assertEq(list.status, 200, "list status");
    const row = (list.data.data || []).find(
      (d) => d.clientSideUniqueId === `bank-${runId}-all`
    );
    if (!row) throw new Error("bank deposit not found");
    bankDepositsId = row.bankDepositsId;
  });

  await check("bankDeposit — updateDeposit multipart updates amount", async () => {
    const depositData = JSON.stringify({
      businessId,
      bankDepositsId,
      depositedAmount: 150,
      accountNumber: "100012345",
      depositsDescriptions: "e2e bank deposit updated",
      depositedDate: today,
    });
    const res = await api("PUT", "/bankDeposit/updateDeposit", {
      form: jsonForm({ depositData }),
      query: { token: owner.token },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const list = await api("GET", "/bankDeposit/getDeposit", {
      token: owner.token,
      query: { businessId, searchTarget: "getLast10records" },
    });
    const row = (list.data.data || []).find(
      (d) => d.bankDepositsId === bankDepositsId
    );
    assertEq(Number(row?.depositedAmount), 150, "depositedAmount");
  });

  await check("bankDeposit — deleteDeposit removes the row", async () => {
    const res = await api("DELETE", "/bankDeposit/deleteDeposit/", {
      token: owner.token,
      body: {
        businessId,
        bankDepositsId,
        userPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "message");
    const list = await api("GET", "/bankDeposit/getDeposit", {
      token: owner.token,
      query: { businessId, searchTarget: "getLast10records" },
    });
    assertEq(
      (list.data.data || []).some(
        (d) => d.bankDepositsId === bankDepositsId
      ),
      false,
      "deposit removed"
    );
  });

  // ── Users update/delete on a temporary user ──────────────────────────────
  await check("users — updateUsers updates profile and password", async () => {
    const tempPhone = `091900${runId}1`;
    const newPhone = `091900${runId}9`;
    const tempPassword = "tempPass123";
    const newPassword = "tempNewPass123";
    const reg = await api("POST", "/RegisterUsers/", {
      body: {
        fullName: `Temp User ${runId}`,
        registerPhone: tempPhone,
        registerPassword: tempPassword,
      },
    });
    assertEq(reg.status, 200, "register status");
    assertEq(reg.data.Message, "Success", "register message");
    const tempToken = reg.data.token;
    const upd = await api("POST", "/updateUsers", {
      token: tempToken,
      body: {
        fullName: `Temp User Updated ${runId}`,
        phoneNumber: newPhone,
        newPassword,
        userPassword: tempPassword,
      },
    });
    assertEq(upd.status, 200, `update status (${JSON.stringify(upd.data)})`);
    assertEq(upd.data.data, "your data is updated", "update data");
    const login = await api("POST", "/Login", {
      body: { phoneNumber: newPhone, Password: newPassword },
    });
    assertEq(login.status, 200, "login status");
    const del = await api("POST", "/deleteUsers/", {
      token: login.data.token,
      body: { userPassword: newPassword },
    });
    assertEq(del.status, 200, "delete status");
    assertEq(del.data.message, "success", "delete message");
    const after = await api("POST", "/Login", {
      body: { phoneNumber: newPhone, Password: newPassword },
    });
    assertEq(after.status, 400, "login after delete status");
  });

  // ── Leave owner business, delete own business, delete updated product ────
  await check("removeEmployeersBusiness — employee leaves owner business", async () => {
    const res = await api("POST", "/removeEmployeersBusiness/", {
      token: employee.token,
      body: {
        businessId,
        userPassword: employee.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(Number(res.data.data?.affectedRows), 1, "affectedRows");
    const biz = await api("GET", "/business/getBusiness", {
      token: employee.token,
    });
    assertEq(
      (biz.data.employeerBusiness || []).some(
        (b) => b.BusinessID === businessId
      ),
      false,
      "membership removed"
    );
  });

  await check("business — deleteBusines deletes employee-owned business", async () => {
    const biz = await api("GET", "/business/getBusiness", {
      token: employee.token,
    });
    const own = (biz.data.myBusiness || []).find(
      (b) => b.BusinessID !== businessId
    );
    if (!own) throw new Error("employee-owned business not found");
    const res = await api("POST", "/business/deleteBusines", {
      token: employee.token,
      body: {
        businessId: own.BusinessID,
        userPassword: employee.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data, "delete success", "data");
    const after = await api("GET", "/business/getBusiness", {
      token: employee.token,
    });
    assertEq(
      (after.data.myBusiness || []).some((b) => b.BusinessID === own.BusinessID),
      false,
      "business removed"
    );
  });

  await check("products — deleteProducts deletes the updated product", async () => {
    const res = await api("POST", "/products/deleteProducts/", {
      token: owner.token,
      body: {
        businessId,
        ProductId: updatedProductId,
        mainProductId: updatedProductId,
        userPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(Number(res.data.data?.affectedRows), 1, "affectedRows");
    const list = await api("GET", "/products/searchProducts/", {
      token: owner.token,
      query: { businessId },
    });
    assertEq(
      (list.data.products || []).some((p) => p.ProductId === updatedProductId),
      false,
      "product removed"
    );
  });
};

module.exports = { runAllApisTests };
