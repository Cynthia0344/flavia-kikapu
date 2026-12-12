// Kikapu — marketplace app (buyers + sellers). Expo / React Native, single file.
//
// BEFORE YOU RUN: set API_URL below to the address of your backend.
//   - Testing on a real phone: your computer's Wi-Fi address, e.g. "http://192.168.1.23:3000"
//   - Android emulator:        "http://10.0.2.2:3000"
//   - Real launch:             your https address, e.g. "https://api.kikapu.co.ke"
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  SafeAreaView, View, Text, FlatList, TouchableOpacity, TextInput, ScrollView,
  StyleSheet, ActivityIndicator, StatusBar, Platform, Alert, RefreshControl,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

const API_URL = "http://192.168.0.101:3000";

/* ---------------- brand ---------------- */
const BRAND = "Kikapu";
const TAGLINE = "Everyday finds, delivered to your door.";
const CURRENCY = "KES";
const C = {
  ink: "#1B2A4A", gold: "#F2B705", bg: "#F5F6F8", card: "#FFFFFF",
  mute: "#6B7385", line: "#E3E6EC", ok: "#1E8E5A", bad: "#C2383B", warn: "#FFF4D1",
};
const money = (n) => `${CURRENCY} ${Number(n || 0).toLocaleString()}`;

/* ---------------- talking to the backend ---------------- */
async function api(path, { method = "GET", body, token } = {}) {
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { "x-seller-token": token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error("Cannot reach the server. Check your internet and the API_URL in App.js.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "Something went wrong. Please try again.");
    err.status = res.status;
    err.reason = data.reason;
    throw err;
  }
  return data;
}

/* ---------------- small shared pieces ---------------- */
function Option({ label, note, right, selected, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} style={[s.option, selected && s.optionOn]}>
      <View style={[s.radio, selected && s.radioOn]} />
      <View style={{ flex: 1 }}>
        <Text style={s.pName}>{label}</Text>
        {!!note && <Text style={s.mute}>{note}</Text>}
      </View>
      {!!right && <Text style={s.pName}>{right}</Text>}
    </TouchableOpacity>
  );
}
function Button({ title, onPress, busy, kind = "primary", style }) {
  return (
    <TouchableOpacity
      style={[kind === "primary" ? s.primary : s.secondary, busy && { opacity: 0.6 }, style]}
      disabled={busy} onPress={onPress}>
      {busy ? <ActivityIndicator color={kind === "primary" ? "#fff" : C.ink} />
            : <Text style={kind === "primary" ? s.primaryText : s.secondaryText}>{title}</Text>}
    </TouchableOpacity>
  );
}

/* ================================================================== */
/*  SELLER AREA                                                        */
/* ================================================================== */
function SellerArea({ config }) {
  const [sess, setSess] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem("kikapu_seller")
      .then((v) => v && setSess(JSON.parse(v)))
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const save = async (v) => {
    setSess(v);
    try { v ? await AsyncStorage.setItem("kikapu_seller", JSON.stringify(v)) : await AsyncStorage.removeItem("kikapu_seller"); }
    catch (e) {}
  };

  if (!ready) return <ActivityIndicator style={{ marginTop: 40 }} />;
  return sess ? <SellerDashboard config={config} sess={sess} onLogout={() => save(null)} /> : <SellerAuth config={config} onDone={save} />;
}

function SellerAuth({ config, onDone }) {
  const [mode, setMode] = useState("register");
  const [f, setF] = useState({ name: "", phone: "", payTo: "", pin: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const r = config?.rules;

  async function submit() {
    setErr(""); setBusy(true);
    try {
      const data = mode === "register"
        ? await api("/sellers", { method: "POST", body: f })
        : await api("/sellers/login", { method: "POST", body: { phone: f.phone, pin: f.pin } });
      onDone(data);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={s.h2}>Sell on {BRAND}</Text>
      {r && (
        <View style={s.notice}>
          <Text style={s.noticeText}>
            • First {r.trialMonths} months free, then {money(r.monthlyFee)} per month.{"\n"}
            • {BRAND} takes {r.lowRate * 100}% of items under {money(r.threshold)} and {r.highRate * 100}% of items at {money(r.threshold)} or more.{"\n"}
            • Buyers pay you directly (M-Pesa or cash). Your commission is deducted from your wallet when an order is placed.
          </Text>
        </View>
      )}
      <View style={{ flexDirection: "row", marginTop: 12 }}>
        {["register", "login"].map((m) => (
          <TouchableOpacity key={m} onPress={() => { setMode(m); setErr(""); }} style={[s.chip, mode === m && s.chipOn]}>
            <Text style={[s.chipText, mode === m && { color: "#fff" }]}>{m === "register" ? "Create account" : "Log in"}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {mode === "register" && (
        <TextInput style={s.input} placeholder="Shop or business name" value={f.name} onChangeText={(t) => setF({ ...f, name: t })} />
      )}
      <TextInput style={s.input} placeholder="Phone (07xx xxx xxx)" keyboardType="phone-pad" value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} />
      {mode === "register" && (
        <TextInput style={s.input} placeholder="Where buyers pay you (M-Pesa till / number)" value={f.payTo} onChangeText={(t) => setF({ ...f, payTo: t })} />
      )}
      <TextInput style={s.input} placeholder="PIN (4 to 6 digits)" secureTextEntry keyboardType="number-pad" maxLength={6} value={f.pin} onChangeText={(t) => setF({ ...f, pin: t })} />
      {!!err && <Text style={s.error}>{err}</Text>}
      <Button title={mode === "register" ? "Create seller account" : "Log in"} onPress={submit} busy={busy} />
    </ScrollView>
  );
}

const REASONS = {
  subscription_expired: (c) => `Your free ${c.rules.trialMonths} months have ended. Pay the ${money(c.rules.monthlyFee)} monthly subscription to keep selling.`,
  commission_overdue: () => "You owe Kikapu commission that is overdue. Pay it to keep selling.",
  low_balance: (c) => `Your wallet is below ${money(c.rules.minWallet)}. Top it up to appear in the shop and receive orders.`,
};

function SellerDashboard({ config, sess, onLogout }) {
  const [st, setSt] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [codes, setCodes] = useState({});
  const [p, setP] = useState({ name: "", price: "", category: config.categories[0] });
  const [busy, setBusy] = useState("");

  const handle = useCallback((e) => {
    if (e.status === 401 || e.status === 404) { Alert.alert("Session ended", "Please log in again."); onLogout(); }
    else setMsg(e.message);
  }, [onLogout]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        api(`/sellers/${sess.id}/standing`, { token: sess.token }),
        api(`/sellers/${sess.id}/orders`, { token: sess.token }),
      ]);
      setSt(a); setOrders(b);
    } catch (e) { handle(e); }
    setLoading(false);
  }, [sess, handle]);
  useEffect(() => { load(); }, [load]);

  async function addProduct() {
    setMsg(""); setBusy("add");
    try {
      await api(`/sellers/${sess.id}/products`, { method: "POST", token: sess.token, body: { ...p, price: Number(p.price) } });
      setP({ ...p, name: "", price: "" });
      setMsg("Product added. Buyers can see it now.");
    } catch (e) { if (e.reason) await load(); handle(e); }
    setBusy("");
  }
  async function complete(o) {
    setMsg(""); setBusy(o.id);
    try {
      await api(`/orders/${o.id}/status`, { method: "POST", token: sess.token, body: { status: "completed", deliveryCode: codes[o.id], sellerId: sess.id } });
      setMsg("Order completed."); await load();
    } catch (e) { handle(e); }
    setBusy("");
  }
  async function demo(path) {
    setBusy(path);
    try { setSt(await api(`/dev/${path}/${sess.id}`, { method: "POST", token: sess.token })); } catch (e) { handle(e); }
    setBusy("");
  }

  const live = st?.allowed;
  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={s.h2}>{sess.name}</Text>
        <TouchableOpacity onPress={onLogout}><Text style={s.link}>Log out</Text></TouchableOpacity>
      </View>

      {st && (
        <View style={[s.notice, { backgroundColor: live ? "#E6F5EC" : C.warn }]}>
          <Text style={s.pName}>{live ? "You are live in the shop" : "Your shop is paused"}</Text>
          <Text style={s.noticeText}>
            {live
              ? st.subscription.state === "trial"
                ? `Free trial until ${new Date(st.subscription.until).toLocaleDateString()}.`
                : `Subscription active until ${new Date(st.subscription.until).toLocaleDateString()}.`
              : REASONS[st.reason]({ rules: config.rules })}
          </Text>
          <Text style={[s.pName, { marginTop: 8 }]}>Wallet: {money(st.wallet)}</Text>
          <Text style={s.mute}>
            {BRAND}'s commission is taken from your wallet when a buyer places an order.
            {config.paybill ? `\nTo top up or pay your subscription: M-Pesa Paybill ${config.paybill}, account ${sess.phone}.` : "\nAsk Kikapu support how to top up your wallet."}
          </Text>
        </View>
      )}

      {config.demo && (
        <View style={{ flexDirection: "row", marginTop: 8 }}>
          <Button kind="secondary" title="Test: add KES 1,000" busy={busy === "topup"} onPress={() => demo("topup")} style={{ flex: 1, marginRight: 8 }} />
          <Button kind="secondary" title="Test: pay subscription" busy={busy === "subscribe"} onPress={() => demo("subscribe")} style={{ flex: 1 }} />
        </View>
      )}

      {!!msg && <Text style={[s.mute, { marginTop: 10, color: C.ink, fontWeight: "600" }]}>{msg}</Text>}

      <Text style={s.h3}>Add a product</Text>
      <TextInput style={s.input} placeholder="Product name (no phone numbers or links)" value={p.name} onChangeText={(t) => setP({ ...p, name: t })} />
      <TextInput style={s.input} placeholder={`Price in ${CURRENCY}`} keyboardType="number-pad" value={p.price} onChangeText={(t) => setP({ ...p, price: t.replace(/\D/g, "") })} />
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {config.categories.map((c) => (
          <TouchableOpacity key={c} onPress={() => setP({ ...p, category: c })} style={[s.chip, p.category === c && s.chipOn]}>
            <Text style={[s.chipText, p.category === c && { color: "#fff" }]}>{c}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {Number(p.price) > 0 && (
        <Text style={s.mute}>
          Kikapu takes {Number(p.price) < config.rules.threshold ? config.rules.lowRate * 100 : config.rules.highRate * 100}% ({money(Math.round(Number(p.price) * (Number(p.price) < config.rules.threshold ? config.rules.lowRate : config.rules.highRate)))}) each time this sells.
        </Text>
      )}
      <Button title="Add product" onPress={addProduct} busy={busy === "add"} />

      <Text style={s.h3}>Your orders</Text>
      {orders.length === 0 && <Text style={s.mute}>No orders yet.</Text>}
      {orders.map((o) => (
        <View key={o.id} style={s.orderCard}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={s.pName}>{o.buyerName} · {o.buyerPhone}</Text>
            <Text style={{ color: o.status === "completed" ? C.ok : o.status === "cancelled" ? C.bad : C.ink, fontWeight: "700" }}>{o.status}</Text>
          </View>
          {o.items.map((i, k) => <Text key={k} style={s.mute}>{i.qty} × {i.name} — {money(i.gross)}</Text>)}
          <Text style={s.mute}>{o.delivery}{o.address ? ` · ${o.address}` : ""}</Text>
          <Text style={s.mute}>Buyer pays you {money(o.customerTotal)} by {o.payMethod === "mpesa" ? "M-Pesa" : "cash"} · Kikapu commission {money(o.commission)}</Text>
          {o.status === "placed" && (
            <View style={{ flexDirection: "row", marginTop: 8, alignItems: "center" }}>
              <TextInput style={[s.input, { flex: 1, marginBottom: 0, marginRight: 8 }]} placeholder="Buyer's 4-digit code" keyboardType="number-pad" maxLength={4}
                value={codes[o.id] || ""} onChangeText={(t) => setCodes({ ...codes, [o.id]: t })} />
              <Button title="Complete" onPress={() => complete(o)} busy={busy === o.id} style={{ marginTop: 0, paddingHorizontal: 16 }} />
            </View>
          )}
        </View>
      ))}
      {orders.some((o) => o.status === "placed") && (
        <Text style={s.mute}>Ask the buyer for their code only after they have received their goods.</Text>
      )}
    </ScrollView>
  );
}

/* ================================================================== */
/*  MAIN APP (buyers)                                                  */
/* ================================================================== */
export default function App() {
  const [screen, setScreen] = useState("shop"); // shop | cart | checkout | done | sell
  const [config, setConfig] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [cat, setCat] = useState("All");
  const [cart, setCart] = useState({}); // { productId: { product, qty } }
  const [delivery, setDelivery] = useState("standard");
  const [payMethod, setPayMethod] = useState("mpesa");
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState(null);

  const loadShop = useCallback(async () => {
    setLoading(true); setLoadErr("");
    try {
      const [cfg, prods] = await Promise.all([api("/config"), api("/products")]);
      setConfig(cfg); setProducts(prods);
    } catch (e) { setLoadErr(e.message); }
    setLoading(false);
  }, []);
  useEffect(() => { loadShop(); }, [loadShop]);

  const items = Object.values(cart);
  const count = items.reduce((n, i) => n + i.qty, 0);
  const subtotal = items.reduce((n, i) => n + i.qty * i.product.price, 0);
  const dOpt = config?.delivery.find((d) => d.id === delivery);
  const fee = dOpt ? dOpt.fee : 0;
  const total = subtotal + fee;
  const cartSeller = items[0]?.product.sellerName;

  function add(product) {
    const existing = items[0]?.product.sellerId;
    if (existing && existing !== product.sellerId) {
      Alert.alert("Different seller",
        `Your cart has items from ${cartSeller}. An order can only have one seller because you pay the seller directly.`,
        [{ text: "Keep my cart", style: "cancel" },
         { text: "Start a new cart", onPress: () => setCart({ [product.id]: { product, qty: 1 } }) }]);
      return;
    }
    setCart((c) => ({ ...c, [product.id]: { product, qty: (c[product.id]?.qty || 0) + 1 } }));
  }
  const change = (pid, d) =>
    setCart((c) => {
      const q = (c[pid]?.qty || 0) + d;
      const next = { ...c };
      if (q <= 0) delete next[pid]; else next[pid] = { ...c[pid], qty: q };
      return next;
    });

  async function placeOrder() {
    setError("");
    if (!form.name.trim()) return setError("Enter your name.");
    if (!/^(\+?254|0)?[17]\d{8}$/.test(form.phone.replace(/\s/g, ""))) return setError("Enter a valid Kenyan phone number, e.g. 0712345678.");
    if (fee > 0 && !form.address.trim()) return setError("Enter your delivery address.");
    setBusy(true);
    try {
      const o = await api("/orders", { method: "POST", body: {
        items: items.map((i) => ({ productId: i.product.id, qty: i.qty })),
        buyerName: form.name.trim(), buyerPhone: form.phone.trim(), delivery, address: form.address, payMethod,
      } });
      setOrder(o); setCart({}); setScreen("done"); loadShop();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function cancelOrder() {
    try {
      await api(`/orders/${order.id}/status`, { method: "POST", body: { status: "cancelled", buyerPhone: form.phone } });
      Alert.alert("Order cancelled", "The seller has been notified.");
      setOrder(null); setScreen("shop");
    } catch (e) { Alert.alert("Could not cancel", e.message); }
  }

  /* ---------- screens ---------- */
  const categories = ["All", ...(config?.categories || [])];
  const Shop = (
    <View style={{ flex: 1 }}>
      <View style={s.chips}>
        {categories.map((c) => (
          <TouchableOpacity key={c} onPress={() => setCat(c)} style={[s.chip, cat === c && s.chipOn]}>
            <Text style={[s.chipText, cat === c && { color: "#fff" }]}>{c}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {loading && <ActivityIndicator style={{ marginTop: 30 }} />}
      {!!loadErr && (
        <View style={{ padding: 16 }}>
          <Text style={s.error}>{loadErr}</Text>
          <Button title="Try again" onPress={loadShop} />
        </View>
      )}
      {!loading && !loadErr && products.length === 0 && (
        <Text style={[s.mute, { padding: 16 }]}>No products yet. Sellers can add products in the Sell tab.</Text>
      )}
      <FlatList
        data={products.filter((p) => cat === "All" || p.category === cat)}
        keyExtractor={(p) => p.id}
        numColumns={2}
        refreshing={loading} onRefresh={loadShop}
        contentContainerStyle={{ padding: 8 }}
        renderItem={({ item }) => (
          <View style={s.product}>
            <Text style={s.pName}>{item.name}</Text>
            <Text style={s.pPrice}>{money(item.price)}</Text>
            <Text style={[s.mute, { marginBottom: 8 }]}>by {item.sellerName}</Text>
            <TouchableOpacity style={s.addBtn} onPress={() => add(item)}>
              <Text style={s.addText}>{cart[item.id] ? `Add another (${cart[item.id].qty})` : "Add to cart"}</Text>
            </TouchableOpacity>
          </View>
        )}
      />
    </View>
  );

  const Cart = (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Text style={s.h2}>Your cart</Text>
      {items.length === 0 && <Text style={s.mute}>Your cart is empty. Add something from the shop.</Text>}
      {items.length > 0 && <Text style={[s.mute, { marginBottom: 8 }]}>Seller: {cartSeller}</Text>}
      {items.map(({ product, qty }) => (
        <View key={product.id} style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.pName}>{product.name}</Text>
            <Text style={s.mute}>{money(product.price)}</Text>
          </View>
          <TouchableOpacity style={s.qtyBtn} onPress={() => change(product.id, -1)}><Text style={s.qtyText}>−</Text></TouchableOpacity>
          <Text style={s.qty}>{qty}</Text>
          <TouchableOpacity style={s.qtyBtn} onPress={() => change(product.id, 1)}><Text style={s.qtyText}>+</Text></TouchableOpacity>
        </View>
      ))}
      {items.length > 0 && (
        <>
          <View style={s.totalRow}><Text style={s.h3}>Subtotal</Text><Text style={s.h3}>{money(subtotal)}</Text></View>
          <Button title="Go to checkout" onPress={() => setScreen("checkout")} />
        </>
      )}
    </ScrollView>
  );

  const Checkout = (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={s.h2}>Checkout</Text>
      <Text style={s.h3}>Your details</Text>
      <TextInput style={s.input} placeholder="Full name" value={form.name} onChangeText={(t) => setForm({ ...form, name: t })} />
      <TextInput style={s.input} placeholder="Phone (07xx xxx xxx)" keyboardType="phone-pad" value={form.phone} onChangeText={(t) => setForm({ ...form, phone: t })} />

      <Text style={s.h3}>Delivery</Text>
      {config?.delivery.map((d) => (
        <Option key={d.id} label={d.label} note={d.note} right={d.fee ? money(d.fee) : "Free"} selected={delivery === d.id} onPress={() => setDelivery(d.id)} />
      ))}
      {fee > 0 && (
        <TextInput style={[s.input, { height: 70 }]} multiline placeholder="Delivery address / estate / landmark" value={form.address} onChangeText={(t) => setForm({ ...form, address: t })} />
      )}

      <Text style={s.h3}>How will you pay {cartSeller}?</Text>
      <Option label="M-Pesa" note="You will see the seller's M-Pesa details after you place the order" selected={payMethod === "mpesa"} onPress={() => setPayMethod("mpesa")} />
      <Option label={delivery === "pickup" ? "Cash when I collect" : "Cash on delivery"} note="Pay the seller in cash" selected={payMethod === "cash"} onPress={() => setPayMethod("cash")} />

      <View style={s.summary}>
        <View style={s.sumRow}><Text style={s.mute}>Items ({count})</Text><Text>{money(subtotal)}</Text></View>
        <View style={s.sumRow}><Text style={s.mute}>Delivery</Text><Text>{fee ? money(fee) : "Free"}</Text></View>
        <View style={s.sumRow}><Text style={s.h3}>Total to pay the seller</Text><Text style={s.h3}>{money(total)}</Text></View>
      </View>
      {!!error && <Text style={s.error}>{error}</Text>}
      <Button title="Place order" onPress={placeOrder} busy={busy} />
    </ScrollView>
  );

  const Done = order && (
    <ScrollView contentContainerStyle={{ padding: 20 }}>
      <Text style={{ fontSize: 56, textAlign: "center" }}>✅</Text>
      <Text style={[s.h2, { textAlign: "center" }]}>Order placed</Text>

      <View style={s.notice}>
        <Text style={s.pName}>Pay {order.sellerName}: {money(order.customerTotal)}</Text>
        {order.payMethod === "mpesa"
          ? <Text style={s.noticeText}>Send it by M-Pesa to: {order.payTo}</Text>
          : <Text style={s.noticeText}>Pay in cash {order.delivery === "Pick up" ? "when you collect" : "when your order arrives"}.</Text>}
        <Text style={s.noticeText}>Seller phone: {order.sellerPhone}</Text>
      </View>

      <View style={[s.notice, { backgroundColor: "#E8ECF7", alignItems: "center" }]}>
        <Text style={s.mute}>Your delivery code</Text>
        <Text style={{ fontSize: 40, fontWeight: "800", letterSpacing: 8, color: C.ink }}>{order.deliveryCode}</Text>
        <Text style={[s.mute, { textAlign: "center" }]}>Give this code to the seller only after you have received your goods. Never share it before.</Text>
      </View>

      <Button title="Keep shopping" onPress={() => { setOrder(null); setScreen("shop"); }} />
      <Button kind="secondary" title="Cancel this order" onPress={() => Alert.alert("Cancel order?", "Only cancel if you have not received or paid for anything.", [{ text: "No" }, { text: "Yes, cancel", style: "destructive", onPress: cancelOrder }])} />
    </ScrollView>
  );

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor={C.ink} />
      <View style={s.header}>
        <Text style={s.brand}>{BRAND}</Text>
        <Text style={s.tagline}>{TAGLINE}</Text>
      </View>

      <View style={{ flex: 1 }}>
        {screen === "shop" && Shop}
        {screen === "cart" && Cart}
        {screen === "checkout" && Checkout}
        {screen === "done" && Done}
        {screen === "sell" && (config ? <SellerArea config={config} /> : <Text style={[s.mute, { padding: 16 }]}>{loadErr || "Loading…"}</Text>)}
      </View>

      <View style={s.tabs}>
        <TouchableOpacity style={s.tab} onPress={() => setScreen("shop")}>
          <Text style={[s.tabText, screen === "shop" && s.tabOn]}>Shop</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.tab} onPress={() => setScreen(screen === "checkout" ? "checkout" : "cart")}>
          <Text style={[s.tabText, (screen === "cart" || screen === "checkout") && s.tabOn]}>Cart{count ? ` (${count})` : ""}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.tab} onPress={() => setScreen("sell")}>
          <Text style={[s.tabText, screen === "sell" && s.tabOn]}>Sell</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

/* ---------------- styles ---------------- */
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === "android" ? StatusBar.currentHeight : 0 },
  header: { backgroundColor: C.ink, paddingHorizontal: 16, paddingVertical: 14 },
  brand: { color: C.gold, fontSize: 26, fontWeight: "800", letterSpacing: 0.5 },
  tagline: { color: "#C9D1E3", fontSize: 13, marginTop: 2 },
  chips: { flexDirection: "row", padding: 10, flexWrap: "wrap" },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, marginRight: 8, marginBottom: 6 },
  chipOn: { backgroundColor: C.ink, borderColor: C.ink },
  chipText: { color: C.ink, fontWeight: "600" },
  product: { flex: 1, margin: 6, backgroundColor: C.card, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: C.line },
  pName: { color: C.ink, fontWeight: "600", fontSize: 14 },
  pPrice: { color: C.mute, marginTop: 2, marginBottom: 2 },
  addBtn: { backgroundColor: C.gold, borderRadius: 10, paddingVertical: 8, alignItems: "center" },
  addText: { color: C.ink, fontWeight: "700", fontSize: 13 },
  h2: { fontSize: 22, fontWeight: "800", color: C.ink, marginBottom: 12 },
  h3: { fontSize: 16, fontWeight: "700", color: C.ink, marginTop: 16, marginBottom: 8 },
  mute: { color: C.mute, fontSize: 13, marginTop: 2 },
  link: { color: C.ink, fontWeight: "700", textDecorationLine: "underline" },
  row: { flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: C.line },
  qtyBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.bg, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line },
  qtyText: { fontSize: 18, color: C.ink, fontWeight: "700" },
  qty: { width: 30, textAlign: "center", fontWeight: "700", color: C.ink },
  totalRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  primary: { backgroundColor: C.ink, borderRadius: 12, paddingVertical: 15, alignItems: "center", marginTop: 14 },
  primaryText: { color: "#fff", fontWeight: "800", fontSize: 16 },
  secondary: { borderRadius: 12, paddingVertical: 13, alignItems: "center", marginTop: 10, borderWidth: 1.5, borderColor: C.ink },
  secondaryText: { color: C.ink, fontWeight: "700", fontSize: 14 },
  input: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, marginBottom: 8, fontSize: 15 },
  option: { flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1.5, borderColor: C.line },
  optionOn: { borderColor: C.ink },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: C.mute, marginRight: 12 },
  radioOn: { borderColor: C.ink, backgroundColor: C.gold },
  summary: { backgroundColor: C.card, borderRadius: 12, padding: 14, marginTop: 14, borderWidth: 1, borderColor: C.line },
  sumRow: { flexDirection: "row", justifyContent: "space-between", marginVertical: 3 },
  eserror: { color: C.bad, marginTop: 10, fontWeight: "600" },
  notice: { backgroundColor: C.warn, borderRadius: 12, padding: 14, marginTop: 12 },
  noticeText: { color: C.ink, fontSize: 14, marginTop: 4, lineHeight: 20 },
  orderCard: { backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: C.line },
  tabs: { flexDirection: "row", backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line },
  tab: { flex: 1, paddingVertical: 14, alignItems: "center" },
  tabText: { color: C.mute, fontWeight: "700" },
  tabOn: { color: C.ink, textDecorationLine: "underline", textDecorationColor: C.gold },
});
