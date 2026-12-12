// server.js — Kikapu marketplace backend.
// DEMO STORAGE: data is kept in memory and is lost when the server restarts.
// Before real launch, swap the three objects below for a database (Supabase / Firebase / PostgreSQL).
//
// MONEY MODEL
//  - The buyer pays the SELLER directly (M-Pesa or cash). Kikapu never holds the buyer's money.
//  - Kikapu's commission (20% under KES 3,000 per item, 30% at or above) is created when an order is
//    placed in the app. In prepaid mode (RULES.prepaidWallet) it is taken from the seller's wallet at
//    that moment, so a cash sale cannot avoid it.
//  - Sellers get 3 free months, then must pay a monthly subscription.
//  - Delivery fees belong to the seller and carry no commission.
const express = require("express");
const crypto = require("crypto");
const P = require("./pricing");

const app = express();
app.use(express.json());

const sellers = {};   // id -> { id, name, phone, payTo, pinHash, salt, token, wallet, joinedAt, paidUntil }
const products = {};  // id -> { id, sellerId, name, price, category, active }
const orders = [];

const DELIVERY = [
  { id: "pickup",   label: "Pick up",           note: "Collect from the seller", fee: 0 },
  { id: "standard", label: "Standard delivery", note: "Within 24 hours",         fee: 150 },
  { id: "express",  label: "Express delivery",  note: "Within 2 hours",          fee: 300 },
];
const CATEGORIES = ["Groceries", "Home", "Fashion", "Other"];

const id = () => crypto.randomUUID();
const digits = (p) => String(p || "").replace(/\D/g, "").slice(-9); // compare phones by last 9 digits
const isAdmin = (req) => !!process.env.ADMIN_KEY && req.get("x-admin-key") === process.env.ADMIN_KEY;
const DEMO = process.env.DEMO === "true";

const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32);
function pinOk(seller, pin) {
  const a = hashPin(pin, seller.salt), b = Buffer.from(seller.pinHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// May this seller sell right now? (subscription + commission owed + wallet)
function standing(seller) {
  const st = P.canSell(seller, orders);
  if (st.allowed && P.RULES.prepaidWallet && seller.wallet < P.RULES.minWallet)
    return { ...st, allowed: false, reason: "low_balance" };
  return { ...st, wallet: seller.wallet };
}

function sellerAuth(req, res, next) {
  const seller = sellers[req.params.id];
  if (!seller) return res.status(404).json({ error: "Seller not found" });
  if (req.get("x-seller-token") !== seller.token) return res.status(401).json({ error: "Please log in again" });
  req.seller = seller;
  next();
}
const session = (s) => ({ id: s.id, token: s.token, name: s.name, phone: s.phone });

/* ---------------- public ---------------- */

app.get("/config", (req, res) => {
  res.json({
    delivery: DELIVERY, categories: CATEGORIES, demo: DEMO,
    paybill: process.env.KIKAPU_PAYBILL || "",
    rules: { threshold: P.RULES.threshold, lowRate: P.RULES.lowRate, highRate: P.RULES.highRate,
             trialMonths: P.RULES.trialMonths, monthlyFee: P.RULES.monthlyFee, minWallet: P.RULES.minWallet,
             prepaidWallet: P.RULES.prepaidWallet },
  });
});

app.get("/products", (req, res) => {
  res.json(Object.values(products)
    .filter((p) => p.active && standing(sellers[p.sellerId]).allowed)
    .map((p) => ({ id: p.id, name: p.name, price: p.price, category: p.category,
                   sellerId: p.sellerId, sellerName: sellers[p.sellerId].name })));
});

/* ---------------- sellers ---------------- */

app.post("/sellers", (req, res) => {
  const { name, phone, payTo, pin } = req.body;
  if (!name || !phone || !payTo || !pin) return res.status(400).json({ error: "Name, phone, payment number and PIN are required." });
  if (!/^\d{4,6}$/.test(String(pin))) return res.status(400).json({ error: "PIN must be 4 to 6 digits." });
  if (Object.values(sellers).some((s) => digits(s.phone) === digits(phone)))
    return res.status(409).json({ error: "That phone number is already registered. Log in instead." });
  const salt = crypto.randomBytes(16).toString("hex");
  const seller = { id: id(), name, phone, payTo, salt, pinHash: hashPin(pin, salt).toString("hex"),
                   token: crypto.randomBytes(24).toString("hex"), wallet: 0, joinedAt: new Date(), paidUntil: null };
  sellers[seller.id] = seller;
  res.json(session(seller));
});

const loginTries = {}; // phone -> { n, at }
app.post("/sellers/login", (req, res) => {
  const { phone, pin } = req.body;
  const key = digits(phone);
  const t = loginTries[key] || { n: 0, at: Date.now() };
  if (t.n >= 5 && Date.now() - t.at < 15 * 60 * 1000)
    return res.status(429).json({ error: "Too many tries. Wait 15 minutes." });
  const seller = Object.values(sellers).find((s) => digits(s.phone) === key);
  if (!seller || !pinOk(seller, pin)) {
    loginTries[key] = { n: t.n + 1, at: Date.now() };
    return res.status(401).json({ error: "Wrong phone number or PIN." });
  }
  delete loginTries[key];
  res.json(session(seller));
});

app.get("/sellers/:id/standing", sellerAuth, (req, res) => {
  res.json({ ...standing(req.seller), monthlyFee: P.RULES.monthlyFee });
});

app.post("/sellers/:id/products", sellerAuth, (req, res) => {
  const st = standing(req.seller);
  if (!st.allowed) return res.status(402).json({ error: "Your account is paused.", reason: st.reason });
  const { name, price } = req.body;
  const category = CATEGORIES.includes(req.body.category) ? req.body.category : "Other";
  if (!name || !(Number(price) > 0)) return res.status(400).json({ error: "Enter a product name and a price above 0." });
  if (P.containsContactInfo(name))
    return res.status(400).json({ error: "Phone numbers, emails and chat links are not allowed in listings." });
  const product = { id: id(), sellerId: req.seller.id, name: String(name).trim(), price: Math.round(Number(price)), category, active: true };
  products[product.id] = product;
  res.json(product);
});

// Seller's orders. The buyer's delivery code is NEVER included here.
app.get("/sellers/:id/orders", sellerAuth, (req, res) => {
  res.json(orders.filter((o) => o.lines[0].sellerId === req.seller.id).slice().reverse().map((o) => ({
    id: o.id, createdAt: o.createdAt, status: o.status, buyerName: o.buyerName, buyerPhone: o.buyerPhone,
    delivery: o.delivery, address: o.address, payMethod: o.payMethod,
    items: o.lines.map((l) => ({ name: l.name, qty: l.qty, gross: l.gross })),
    goods: o.goods, deliveryFee: o.deliveryFee, customerTotal: o.customerTotal, commission: o.commissionToKikapu,
  })));
});

app.get("/sellers/:id/commission", sellerAuth, (req, res) => {
  const rows = orders.filter((o) => o.status !== "cancelled").flatMap((o) =>
    o.lines.filter((l) => l.sellerId === req.seller.id).map((l) => ({
      orderId: o.id, date: o.createdAt, sale: l.gross, rate: l.rate, commission: l.commission, paid: l.commissionPaid })));
  res.json({ ...P.commissionStanding(req.seller.id, orders), rows });
});

/* ---------------- orders ---------------- */

// The buyer places an order. The seller's payment details are revealed only now.
app.post("/orders", (req, res) => {
  const { items, buyerName, buyerPhone, delivery = "standard", address = "", payMethod = "mpesa" } = req.body;
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: "Your cart is empty." });
  if (!buyerName || !buyerPhone) return res.status(400).json({ error: "Name and phone are required." });
  const dOpt = DELIVERY.find((d) => d.id === delivery);
  if (!dOpt) return res.status(400).json({ error: "Choose a delivery option." });
  if (dOpt.fee > 0 && !String(address).trim()) return res.status(400).json({ error: "Enter a delivery address." });
  if (!["mpesa", "cash"].includes(payMethod)) return res.status(400).json({ error: "Choose how you will pay." });

  const lines = [];
  let sellerId = null;
  for (const { productId, qty } of items) {
    const product = products[productId];
    if (!product || !product.active || !(qty > 0)) return res.status(400).json({ error: "An item in your cart is no longer available." });
    if (sellerId && sellerId !== product.sellerId) return res.status(400).json({ error: "An order can only contain items from one seller." });
    sellerId = product.sellerId;
    // price comes from the SERVER, never from the phone
    lines.push({ productId: product.id, sellerId, name: product.name, qty: Math.floor(qty), commissionPaid: 0, ...P.calcLine(product.price, Math.floor(qty)) });
  }
  const seller = sellers[sellerId];
  if (!standing(seller).allowed) return res.status(409).json({ error: "This seller is not taking orders right now." });

  const commission = lines.reduce((s, l) => s + l.commission, 0);
  if (P.RULES.prepaidWallet) {
    if (seller.wallet < commission) return res.status(409).json({ error: "This seller is not taking orders right now." });
    seller.wallet -= commission;                          // Kikapu's cut is taken NOW, before any cash changes hands
    lines.forEach((l) => (l.commissionPaid = l.commission));
  }

  const goods = lines.reduce((s, l) => s + l.gross, 0);
  const order = {
    id: id(), createdAt: new Date(), buyerName, buyerPhone, delivery: dOpt.label, address: String(address).trim(), payMethod,
    lines, goods, deliveryFee: dOpt.fee, customerTotal: goods + dOpt.fee, commissionToKikapu: commission,
    status: "placed",                                      // placed -> completed | cancelled
    deliveryCode: String(crypto.randomInt(1000, 10000)),   // shown to the BUYER only
    codeTries: 0,
  };
  orders.push(order);
  res.json({ id: order.id, status: order.status, deliveryCode: order.deliveryCode, customerTotal: order.customerTotal,
             goods, deliveryFee: dOpt.fee, delivery: dOpt.label, payMethod,
             sellerName: seller.name, sellerPhone: seller.phone, payTo: seller.payTo });
});

// COMPLETE: the seller enters the buyer's delivery code.
// CANCEL: only the buyer (matching phone) or an admin. Sellers cannot cancel, so they cannot cancel to dodge commission.
app.post("/orders/:orderId/status", (req, res) => {
  const order = orders.find((o) => o.id === req.params.orderId);
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (order.status !== "placed") return res.status(409).json({ error: "This order is already " + order.status + "." });
  const { status, deliveryCode, buyerPhone, sellerId } = req.body;

  if (status === "completed") {
    const seller = sellers[order.lines[0].sellerId];
    if (req.get("x-seller-token") !== seller.token || sellerId !== seller.id) return res.status(401).json({ error: "Please log in again." });
    if (order.codeTries >= 5) return res.status(429).json({ error: "Too many wrong codes. Contact Kikapu support." });
    if (String(deliveryCode) !== order.deliveryCode) { order.codeTries++; return res.status(403).json({ error: "Wrong delivery code." }); }
    order.status = "completed";
  } else if (status === "cancelled") {
    if (!isAdmin(req) && digits(buyerPhone) !== digits(order.buyerPhone)) return res.status(403).json({ error: "Only the buyer can cancel this order." });
    order.status = "cancelled";
    for (const l of order.lines) { sellers[l.sellerId].wallet += l.commissionPaid; l.commissionPaid = 0; } // commission returns to the wallet
  } else {
    return res.status(400).json({ error: "Invalid status." });
  }
  res.json({ id: order.id, status: order.status });
});

/* ---------------- admin ---------------- */

app.get("/admin/risk", (req, res) => {
  if (!isAdmin(req)) return res.status(401).end();
  res.json(Object.values(sellers)
    .map((s) => ({ sellerId: s.id, name: s.name, phone: s.phone, ...P.riskFlags(s.id, orders) }))
    .filter((r) => r.flags.length > 0));
});

/* ---------------- payment confirmations ----------------
   Your payment provider (M-Pesa Daraja callback etc.) calls THESE. The app never does.
   TODO before launch: verify the provider's signature / IP address on every one of them.      */

app.post("/webhooks/wallet-topup/:sellerId", (req, res) => {
  const seller = sellers[req.params.sellerId];
  const amount = Number(req.body.amount);
  if (!seller || !(amount > 0)) return res.status(400).end();
  seller.wallet += amount;
  res.json({ ok: true, standing: standing(seller) });
});
app.post("/webhooks/commission-paid/:sellerId", (req, res) => { // only used when prepaidWallet is false
  const amount = Number(req.body.amount);
  if (!sellers[req.params.sellerId] || !(amount > 0)) return res.status(400).end();
  const applied = P.applyCommissionPayment(req.params.sellerId, amount, orders);
  res.json({ ok: true, applied, unapplied: amount - applied });
});
app.post("/webhooks/subscription-paid/:sellerId", (req, res) => {
  const seller = sellers[req.params.sellerId];
  if (!seller) return res.status(404).end();
  P.extendSubscription(seller);
  res.json({ ok: true, standing: standing(seller) });
});

// TEST-ONLY buttons for the app (so you can try everything without real M-Pesa). Start the server with DEMO=true.
if (DEMO) {
  app.post("/dev/topup/:id", sellerAuth, (req, res) => { req.seller.wallet += 1000; res.json(standing(req.seller)); });
  app.post("/dev/subscribe/:id", sellerAuth, (req, res) => { P.extendSubscription(req.seller); res.json(standing(req.seller)); });
}

app.listen(process.env.PORT || 3000, () => console.log("Kikapu backend running" + (DEMO ? " (DEMO mode)" : "")));