// pricing.js — all money rules live here, in one place. No dependencies.

const RULES = {
  threshold: 3000,    // KES. Items priced BELOW this pay the low rate; 3000 and above pay the high rate.
  lowRate: 0.20,      // 20% platform commission on items under the threshold
  highRate: 0.30,     // 30% platform commission on items at or above the threshold
  trialMonths: 3,     // every seller is free for their first 3 months
  monthlyFee: 500,    // KES per month after the trial. PLACEHOLDER: set your own price.
  maxOwed: 2000,      // KES. A seller who owes you more commission than this is paused until they pay.
  settleDays: 7,      // A seller whose oldest unpaid commission is older than this is paused until they pay.
  prepaidWallet: true, // true = seller tops up a balance; your commission is taken at the moment an order is placed.
                       // This is the safest setting for cash sales. false = seller owes you and pays later.
  minWallet: 200,      // KES. In prepaid mode, sellers below this balance are hidden until they top up.
};

function commissionRate(unitPrice) {
  return unitPrice < RULES.threshold ? RULES.lowRate : RULES.highRate;
}

// One order line: price per item x quantity
function calcLine(unitPrice, qty) {
  const gross = unitPrice * qty;
  const rate = commissionRate(unitPrice);
  const commission = Math.round(gross * rate);
  return { gross, rate, commission, sellerPayout: gross - commission };
}

function addMonths(date, n) {
  const d = new Date(date);
  const day = d.getDate();
  d.setMonth(d.getMonth() + n);
  if (d.getDate() !== day) d.setDate(0); // e.g. 31 Jan + 1 month -> 28/29 Feb
  return d;
}

// Is this seller allowed to sell right now?
function subscriptionStatus(seller, now = new Date()) {
  const trialEndsAt = addMonths(seller.joinedAt, RULES.trialMonths);
  if (now < trialEndsAt) return { state: "trial", canSell: true, until: trialEndsAt };
  const paidUntil = seller.paidUntil ? new Date(seller.paidUntil) : null;
  if (paidUntil && now < paidUntil) return { state: "active", canSell: true, until: paidUntil };
  return { state: "expired", canSell: false, until: paidUntil || trialEndsAt };
}

// Call this ONLY after a subscription payment is confirmed by your payment provider.
function extendSubscription(seller, now = new Date()) {
  const trialEndsAt = addMonths(seller.joinedAt, RULES.trialMonths);
  const candidates = [now, trialEndsAt];
  if (seller.paidUntil) candidates.push(new Date(seller.paidUntil));
  const start = new Date(Math.max(...candidates));
  seller.paidUntil = addMonths(start, 1);
  return seller;
}

/* ---------------------------------------------------------------
   COMMISSION LEDGER (buyers pay sellers directly, sellers owe you)
   Every order line stores: sellerId, commission, commissionPaid.
   Cancelled orders (status "cancelled") never count.
---------------------------------------------------------------- */
function sellerLines(sellerId, orders) {
  const out = [];
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    for (const l of o.lines) if (l.sellerId === sellerId) out.push({ order: o, line: l });
  }
  return out.sort((a, b) => new Date(a.order.createdAt) - new Date(b.order.createdAt));
}

function commissionOwed(sellerId, orders) {
  return sellerLines(sellerId, orders).reduce((s, x) => s + (x.line.commission - (x.line.commissionPaid || 0)), 0);
}

// Pays off the OLDEST unpaid commission first. Returns the amount applied.
function applyCommissionPayment(sellerId, amount, orders) {
  let left = amount;
  for (const { line } of sellerLines(sellerId, orders)) {
    if (left <= 0) break;
    const due = line.commission - (line.commissionPaid || 0);
    if (due <= 0) continue;
    const pay = Math.min(due, left);
    line.commissionPaid = (line.commissionPaid || 0) + pay;
    left -= pay;
  }
  return amount - left;
}

function commissionStanding(sellerId, orders, now = new Date()) {
  const owed = commissionOwed(sellerId, orders);
  const oldest = sellerLines(sellerId, orders).find((x) => x.line.commission - (x.line.commissionPaid || 0) > 0);
  const ageDays = oldest ? (now - new Date(oldest.order.createdAt)) / 86400000 : 0;
  const blocked = owed > RULES.maxOwed || ageDays > RULES.settleDays;
  return { owed, blocked, oldestUnpaidDays: Math.floor(ageDays) };
}

// The ONE check used everywhere: may this seller sell right now?
function canSell(seller, orders, now = new Date()) {
  const sub = subscriptionStatus(seller, now);
  const com = commissionStanding(seller.id, orders, now);
  let reason = null;
  if (!sub.canSell) reason = "subscription_expired";
  else if (com.blocked) reason = "commission_overdue";
  return { allowed: !reason, reason, subscription: sub, commission: com };
}

/* ---------------------------------------------------------------
   LEAK + FRAUD DETECTION
---------------------------------------------------------------- */
// Phone numbers, emails, WhatsApp/Telegram links: used to move buyers OFF the app.
function containsContactInfo(text = "") {
  const squashed = String(text).replace(/[\s\-.()]/g, "");
  return /(\+?254|0)[17]\d{8}/.test(squashed) ||
         /[\w.]+@[\w-]+\.\w+/.test(text) ||
         /wa\.me|whatsapp|telegram|t\.me|call me|text me/i.test(text);
}

// Patterns that suggest a seller is hiding sales from you
function riskFlags(sellerId, orders, now = new Date()) {
  const mine = orders.filter((o) => o.lines.some((l) => l.sellerId === sellerId));
  const cancelled = mine.filter((o) => o.status === "cancelled").length;
  const completed = mine.filter((o) => o.status === "completed").length;
  const stale = mine.filter((o) => o.status === "placed" && (now - new Date(o.createdAt)) / 86400000 > 3).length;
  const flags = [];
  if (mine.length >= 5 && cancelled / mine.length > 0.3) flags.push("high_cancel_rate");
  if (stale >= 3) flags.push("many_orders_never_completed");
  if (mine.length >= 5 && completed === 0) flags.push("no_completed_orders");
  return { orders: mine.length, cancelled, completed, stale, flags };
}

module.exports = { RULES, commissionRate, calcLine, addMonths, subscriptionStatus, extendSubscription,
  commissionOwed, applyCommissionPayment, commissionStanding, canSell, containsContactInfo, riskFlags };
