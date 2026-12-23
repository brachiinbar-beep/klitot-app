import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const cfg = window.KLITOT_CONFIG || {};
const NEED_PW = /type=(recovery|invite|signup)/.test(location.hash);
const sb = createClient(cfg.url, cfg.anonKey);
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => (Number(n) || 0).toLocaleString("he-IL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const view = $("#view");
const ROLE_HE = { admin: "מנהלת", approver: "מאשר", agent: "סוכן", customer: "לקוח", uploader: "מעלה מסמכים", picker: "מלקט" };
const STATUS_CLASS = { "ממתין לאישור": "wait", "מאושר": "ok", "יוצא לחשבשבת": "ok", "נקלט": "ok", "נדחה": "bad", "בוטל": "bad" };

let me = null;          // { id, email, role, full_name, agent_no, customer_account }
let items = [];         // catalog
let customers = [];     // visible customers
let cart = loadCart();  // { item_key: {packs, units} }
let catFilter = "";
let search = "";
let sortBy = "name";
let groupBy = (() => { try { return localStorage.getItem("groupBy") || "cat"; } catch { return "cat"; } })();
const CAT_ORDER = ["שימורים","קמח ואפייה","סוכר וממתיקים","אורז, קטניות ודגנים","פסטה ואטריות","תבלינים","שמן וחומץ","רטבים וממרחים","דבש, ריבה ותמרים","שוקולד","ממתקים וסוכריות","חטיפים מלוחים","עוגיות ועוגות","ופלים, קרקרים ופריכיות","דגני בוקר וגרנולה","פירות יבשים ואגוזים","משקאות","קפה ותה","מוצרי חלב ומקרר","קפואים","מזון לתינוקות","מוצרי ניקיון","טואלטיקה והיגיינה","חד־פעמי, נייר ואריזה","נרות וחגים","צעצועים ומתנות","שונות"];
const groupOf = (i) => (groupBy === "cat" ? (i.category || "שונות") : (i.sort_name || "אחר"));
let imgSet = new Set();
let priceCust = (() => { try { return localStorage.getItem("priceCust") || ""; } catch { return ""; } })();
let custPrices = {};
let priceSeq = 0;
let recentKeys = [];
const RECENT = "🕘 הזמנתי לאחרונה";
async function loadRecent() {
  const { data: os } = await sb.from("orders").select("id").eq("created_by", me.id).order("created_at", { ascending: false }).limit(20);
  if (!os?.length) { recentKeys = []; return; }
  const { data: ls } = await sb.from("order_lines").select("item_key,order_id").in("order_id", os.map((o) => o.id));
  const seen = new Set(); recentKeys = [];
  for (const o of os) for (const l of (ls || []).filter((x) => x.order_id === o.id)) if (!seen.has(l.item_key)) { seen.add(l.item_key); recentKeys.push(l.item_key); }
}
// אחוז הנחה: גם פסיק עשרוני (7,5), בין 0 ל-100
const pct = (v) => Math.min(100, Math.max(0, Number(String(v).replace(",", ".").replace(/[^\d.]/g, "")) || 0));
const canDiscount = () => me && me.role !== "customer";
// לקוח עם כמה סניפים (חשבונות) בוחר סניף; לקוח עם חשבון אחד לא רואה בחירה
const hasBranches = () => me.role === "customer" && customers.length > 1;
const picksCustomer = () => me.role !== "customer" || hasBranches();
async function loadCustPrices() {
  if (hasBranches() && !customers.some((c) => c.account === priceCust)) priceCust = "";
  const acc = picksCustomer() ? priceCust : me.customer_account;
  const seq = ++priceSeq;
  custPrices = {};
  if (!acc) return;
  const { data } = await sb.from("customer_prices").select("item_key,price").eq("customer_account", acc).limit(5000);
  if (seq !== priceSeq) return; // בינתיים נבחר סניף אחר
  for (const r of data || []) custPrices[r.item_key] = Number(r.price);
}
const priceOf = (it) => (it && custPrices[it.item_key] != null ? custPrices[it.item_key] : Number(it?.price || 0));
const lineNet = (it, l) => lineUnits(it, l) * priceOf(it) * (1 - (Number(l.disc) || 0) / 100);
let favs = (() => { try { return new Set(JSON.parse(localStorage.getItem("favs") || "[]")); } catch { return new Set(); } })();
const saveFavs = () => { try { localStorage.setItem("favs", JSON.stringify([...favs])); } catch {} };
const FAV = "★ מועדפים";

function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2600); }
function loadCart() { try { return JSON.parse(localStorage.getItem("cart") || "{}"); } catch { return {}; } }
function saveCart() { try { localStorage.setItem("cart", JSON.stringify(cart)); } catch {} }
const IS_ANDROID = /android/i.test(navigator.userAgent) && !/wv\)/.test(navigator.userAgent) && !navigator.userAgent.includes("; wv");
const IS_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const IN_APP = matchMedia("(display-mode: standalone)").matches || navigator.userAgent.includes("; wv");
function installBox() {
  if (IN_APP) return "";
  if (IS_ANDROID) return `<a class="btn gold dl" href="inbar.apk" download>📲 הורדת האפליקציה לטלפון</a><div class="mut dlhelp">אחרי ההורדה: לפתוח את הקובץ ← "התקנה". אם הטלפון שואל — לאשר התקנה ממקור זה.</div>`;
  if (IS_IOS) return `<div class="mut dlhelp">📲 להתקנה באייפון: כפתור השיתוף ← "הוספה למסך הבית"</div>`;
  return `<a class="link" href="inbar.apk" download>📲 הורדת האפליקציה לאנדרואיד</a>`;
}
const isStaff = () => me && (me.role === "admin" || me.role === "approver");
const itemByKey = (k) => items.find((i) => i.item_key === k);
const lineUnits = (it, l) => (Number(l.packs) || 0) * (Number(it?.pack_qty) || 0) + (Number(l.units) || 0);

/* ---------- auth ---------- */
async function boot() {
  if (!cfg.url) { view.innerHTML = `<div class="empty">חסרה הגדרת שרת</div>`; return; }
  const { data } = await sb.auth.getSession();
  if (!data.session) return showLogin();
  const { data: row, error } = await sb.from("app_users").select("*").eq("id", data.session.user.id).single();
  if (error || !row || !row.active) { await sb.auth.signOut(); return showLogin("המשתמש לא מוגדר במערכת. פנו לברכי."); }
  me = { ...row, email: data.session.user.email };
  $("#top").hidden = false;
  if (NEED_PW) { history.replaceState(null, "", location.pathname + "#reset"); }
  $("#who").textContent = `${me.full_name} · ${ROLE_HE[me.role] || ""}`;
  await loadData();
  await loadCustPrices(); // אחרי שרשימת הסניפים ידועה
  buildNav();
  addEventListener("hashchange", route);
  addEventListener("keydown", (e) => { if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); if (location.hash !== "#catalog") location.hash = "#catalog"; setTimeout(() => $("#q")?.focus(), 50); } });
  route();
}
function showLogin(msg = "") {
  $("#top").hidden = true;
  view.innerHTML = `<form class="login card" id="lf">
    <img src="logo.png" alt="ענבר" class="loginlogo">
    <h1>כניסה למערכת ההזמנות</h1>
    ${msg ? `<div class="mut" style="color:var(--bad)">${esc(msg)}</div>` : ""}
    <label>מייל<input id="le" type="email" autocomplete="username" required></label>
    <label>סיסמה<input id="lp" type="password" autocomplete="current-password" required></label>
    <button class="pri">כניסה</button>
    <button type="button" class="link" id="forgot">שכחתי סיסמה</button>
    <div class="install">${installBox()}</div>
    <div class="signup"><b>לקוח של ענבר?</b> פתחו משתמש לבד: כתבו למעלה את המייל שרשום אצלנו ולחצו <button type="button" class="link" id="signup">פתיחת משתמש ללקוח</button></div>
  </form>`;
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: $("#le").value.trim(), password: $("#lp").value });
    if (error) return toast("מייל או סיסמה לא נכונים");
    location.reload();
  };
  $("#signup").onclick = async () => {
    const email = $("#le").value.trim();
    if (!email) { $("#le").focus(); return toast("כתבו קודם את המייל"); }
    try {
      const r = await fetch(cfg.url + "/functions/v1/customer-signup", { method: "POST", headers: { "Content-Type": "application/json", apikey: cfg.anonKey, Authorization: "Bearer " + cfg.anonKey }, body: JSON.stringify({ email, redirect: location.origin + location.pathname }) });
      const j = await r.json(); toast(j.message || j.error || "נשלח");
    } catch { toast("השליחה נכשלה, נסו שוב"); }
  };
  $("#forgot").onclick = async () => {
    const email = $("#le").value.trim();
    if (!email) return toast("כתבו קודם את המייל");
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    toast(error ? "השליחה נכשלה, נסו שוב מאוחר יותר" : "נשלח מייל לאיפוס סיסמה");
  };
}
$("#logout").onclick = async () => { await sb.auth.signOut(); location.hash = ""; location.reload(); };

/* ---------- data ---------- */
async function loadAll(table, cols, filter) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from(table).select(cols).range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
async function loadData() {
  setTimeout(loadRecent, 0);
  try { imgSet = new Set(await (await fetch("img/list.json")).json()); } catch {}
  items = await loadAll("items", "item_key,name,barcode,sort_code,sort_name,pack_qty,price,image_url,category", (q) => q.eq("active", true).order("sort_name").order("name"));
  customers = await loadAll("customers", "account,name,agent_no,address,city,phone,region", (q) => q.eq("active", true).order("name"));
}

/* ---------- nav / routing ---------- */
function buildNav() {
  const links = [["#home", "ראשי"], ["#catalog", "קטלוג והזמנה"], ["#orders", isStaff() ? "כל ההזמנות" : "ההזמנות שלי"]];
  if (isStaff()) links.push(["#approve", "לאישור"], ["#export", "לחשבשבת"]);
  if (me.role === "admin") links.push(["#users", "משתמשים"]);
  $("#nav").innerHTML = links.map(([h, t]) => `<a href="${h}" data-h="${h}">${t}${h === "#approve" ? ' <span class="badge" id="pendN" hidden></span>' : ""}</a>`).join("");
  if (isStaff()) refreshPending();
  updateCartIcon();
}
function updateCartIcon() {
  const el = $("#cartIcon"); if (!el) return;
  const { lines } = cartTotals();
  el.querySelector("span").textContent = lines || "";
  el.querySelector("span").hidden = !lines;
}
async function refreshPending() {
  const { count } = await sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "ממתין לאישור");
  const b = $("#pendN"); if (b) { b.hidden = !count; b.textContent = count || ""; }
}
function route() {
  const h = location.hash || "#home";
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", h.startsWith(a.dataset.h)));
  if (h === "#reset") return showReset();
  if (h.startsWith("#order/")) return showOrder(Number(h.split("/")[1]));
  window.scrollTo(0, 0);
  ({ "#home": showHome, "#catalog": showCatalog, "#orders": showOrders, "#approve": showApprove, "#export": showExport, "#users": showUsers, "#cart": showCart }[h] || showHome)();
}
function showReset() {
  view.innerHTML = `<form class="login card" id="rf"><h1>סיסמה חדשה</h1>
    <label>סיסמה חדשה (8 תווים לפחות)<input id="np" type="password" minlength="8" required></label>
    <button class="pri">שמירה</button></form>`;
  $("#rf").onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: $("#np").value });
    if (error) return toast("השמירה נכשלה");
    toast("הסיסמה עודכנה"); location.hash = "#catalog";
  };
}

/* ---------- home ---------- */
async function showHome() {
  const hr = new Date().getHours();
  const hello = hr < 12 ? "בוקר טוב" : hr < 17 ? "צהריים טובים" : hr < 21 ? "ערב טוב" : "לילה טוב";
  const { lines, sum } = cartTotals();
  view.innerHTML = `<section class="hero">
      <div><div class="hello">${hello}, ${esc(me.full_name || "")}</div>
      <div class="sub">${new Date().toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div></div>
      <div class="row"><a class="btn gold" href="#catalog">הזמנה חדשה</a>${IS_ANDROID && !IN_APP ? `<a class="btn ghost" href="inbar.apk" download>📲 הורדת האפליקציה</a>` : ""}${lines ? `<a class="btn ghost" href="#cart">לסל (${lines})</a>` : ""}</div>
    </section>
    <div class="tiles" id="tiles">
      <a class="tile" href="#catalog"><div class="t">פריטים בקטלוג</div><div class="v">${items.length.toLocaleString("he-IL")}</div></a>
      <a class="tile" href="#cart"><div class="t">בסל עכשיו</div><div class="v">${lines}</div><div class="s">₪${money(sum)}</div></a>
    </div>
    <div class="dash">
      <div class="card wide"><div class="row"><h2 class="grow">הזמנות ב־14 הימים האחרונים</h2><span class="mut" id="sum14"></span></div><div class="bars" id="chart"></div></div>
      <div class="card"><h2>לפי סטטוס</h2><div id="bystat" class="grow"></div></div>
      <div class="card"><div class="row"><h2 class="grow">הזמנות אחרונות</h2><a href="#orders">לכל ההזמנות</a></div><div id="recent" class="mut">טוען…</div></div>
      <div class="card"><h2>${isStaff() ? "לקוחות מובילים החודש" : "הפריטים שהזמנתי הכי הרבה"}</h2><div id="topc" class="mut">טוען…</div></div>
      <div class="card"><div class="row"><h2 class="grow">${FAV}</h2><a href="#catalog" id="toFav">לקטלוג</a></div><div id="favl"></div></div>
    </div>`;
  $("#toFav").onclick = () => { catFilter = FAV; };
  const fl = items.filter((i) => favs.has(i.item_key)).slice(0, 8);
  $("#favl").innerHTML = fl.length ? fl.map((i) => `<div class="mini">${thumb(i, 34)}<span class="grow">${esc(i.name)}</span><b>₪${money(i.price)}</b></div>`).join("")
    : `<div class="mut">סמנו ☆ על פריטים בקטלוג כדי למצוא אותם מהר.</div>`;
  const list = await fetchOrders("");
  const month = list.filter((o) => new Date(o.created_at).getMonth() === new Date().getMonth());
  const pend = list.filter((o) => o.status === "ממתין לאישור").length;
  const appr = list.filter((o) => o.status === "מאושר").length;
  $("#tiles").insertAdjacentHTML("afterbegin", `
    <a class="tile" href="${isStaff() ? "#approve" : "#orders"}"><div class="t">ממתינות לאישור</div><div class="v ${pend ? "warnv" : ""}">${pend}</div></a>
    ${isStaff() ? `<a class="tile" href="#export"><div class="t">מאושרות לחשבשבת</div><div class="v">${appr}</div></a>` : ""}
    <a class="tile" href="#orders"><div class="t">הזמנות החודש</div><div class="v">${month.length}</div></a>`);
  const sums = await orderSums(list.slice(0, 6).map((o) => o.id));
  $("#recent").innerHTML = list.length ? list.slice(0, 6).map((o) => `<a class="mini" href="#order/${o.id}"><span class="oid">#${o.id}</span><span class="grow">${esc(o.customer_name)}<span class="mut"> · ${new Date(o.created_at).toLocaleDateString("he-IL")}</span></span><b>₪${money(sums[o.id])}</b><span class="st ${STATUS_CLASS[o.status] || ""}">${esc(o.status)}</span></a>`).join("")
    : `<div class="mut">עוד אין הזמנות.</div>`;
  // גרף 14 ימים
  const days = [...Array(14)].map((_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 13 + i); return d; });
  const per = days.map((d) => list.filter((o) => { const t = new Date(o.created_at); return t >= d && t < new Date(d.getTime() + 864e5); }).length);
  const mx = Math.max(1, ...per);
  $("#chart").innerHTML = days.map((d, i) => `<div class="b" title="${d.toLocaleDateString("he-IL")}: ${per[i]}"><em>${per[i] || ""}</em><i style="height:${(per[i] / mx) * 85}%"></i><span>${d.getDate()}/${d.getMonth() + 1}</span></div>`).join("");
  $("#sum14").textContent = `סה"כ ${per.reduce((a, b) => a + b, 0)} הזמנות`;
  // לפי סטטוס
  const st = {}; for (const o of list) st[o.status] = (st[o.status] || 0) + 1;
  const smx = Math.max(1, ...Object.values(st));
  $("#bystat").innerHTML = Object.keys(st).length ? Object.entries(st).map(([k, v]) => `<div class="rank"><span class="lbl"><span class="st ${STATUS_CLASS[k] || ""}">${esc(k)}</span></span><span class="meter"><i style="width:${(v / smx) * 100}%"></i></span><b>${v}</b></div>`).join("") : `<div class="mut">אין עדיין נתונים</div>`;
  // מובילים
  const allSums = await orderSums(month.map((o) => o.id));
  if (isStaff()) {
    const byC = {}; for (const o of month) byC[o.customer_name] = (byC[o.customer_name] || 0) + (allSums[o.id] || 0);
    const top = Object.entries(byC).sort((a, b) => b[1] - a[1]).slice(0, 6); const tmx = Math.max(1, ...top.map((t) => t[1]));
    $("#topc").innerHTML = top.length ? top.map(([k, v]) => `<div class="rank"><span class="lbl">${esc(k)}</span><span class="meter"><i style="width:${(v / tmx) * 100}%"></i></span><b>₪${money(v)}</b></div>`).join("") : `<div class="mut">אין עדיין הזמנות החודש</div>`;
  } else {
    const { data: ls } = list.length ? await sb.from("order_lines").select("item_key,item_name,packs,units").in("order_id", list.slice(0, 50).map((o) => o.id)) : { data: [] };
    const byI = {}; for (const l of ls || []) byI[l.item_name] = (byI[l.item_name] || 0) + lineUnits(itemByKey(l.item_key), l);
    const top = Object.entries(byI).sort((a, b) => b[1] - a[1]).slice(0, 6); const tmx = Math.max(1, ...top.map((t) => t[1]));
    $("#topc").innerHTML = top.length ? top.map(([k, v]) => `<div class="rank"><span class="lbl">${esc(k)}</span><span class="meter"><i style="width:${(v / tmx) * 100}%"></i></span><b>${v} יח'</b></div>`).join("") : `<div class="mut">עוד אין הזמנות</div>`;
  }
}
const PALETTE = ["#1e293b", "#334155", "#be123c", "#0f766e", "#475569", "#9f1239", "#1e3a8a", "#3f3f46"];
function thumb(i, size = 56) {
  const src = i.image_url || (imgSet.has(i.item_key) ? `img/${encodeURIComponent(i.item_key)}.jpg` : "");
  if (src) return `<img class="thumb" src="${esc(src)}" alt="" loading="lazy" style="width:${size}px;height:${size}px">`;
  const b = i.sort_name || "?"; let h = 0; for (const ch of b) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<span class="thumb ph" style="width:${size}px;height:${size}px;background:${PALETTE[h % PALETTE.length]};font-size:${Math.round(size / 2.6)}px">${esc(b.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2))}</span>`;
}

/* ---------- catalog ---------- */
function showCatalog() {
  const groups = {};
  for (const i of items) groups[groupOf(i)] = (groups[groupOf(i)] || 0) + 1;
  const names = Object.keys(groups).sort((a, b) => groupBy === "cat" ? (CAT_ORDER.indexOf(a) + 1 || 99) - (CAT_ORDER.indexOf(b) + 1 || 99) : a.localeCompare(b, "he"));
  const favN = items.filter((i) => favs.has(i.item_key)).length;
  view.innerHTML = `
    <div class="row"><h1 class="grow">קטלוג</h1>
      <div class="search"><input id="q" placeholder="חיפוש לפי שם, ברקוד או מפתח  ( / )" value="${esc(search)}"></div>
      <select id="sortBy" style="max-width:170px"><option value="name">מיון: שם</option><option value="pa">מחיר: מהזול</option><option value="pd">מחיר: מהיקר</option><option value="cart">בסל קודם</option></select></div>
    <div class="mut" id="cnt" style="margin:-6px 0 10px"></div>
    <div class="cat">
      <div class="side">${!picksCustomer() ? "" : `<div class="card pcust"><label>${hasBranches() ? "סניף" : "מחירון של לקוח"}<select id="pc"><option value="">${hasBranches() ? "בחרו סניף…" : "מחירון כללי"}</option>${customers.map((c) => `<option value="${esc(c.account)}" ${c.account === priceCust ? "selected" : ""}>${esc(c.name)} · ${esc(c.account)}${hasBranches() && c.city ? " · " + esc(c.city) : ""}</option>`).join("")}</select></label></div>`}<div id="cartbar"></div><div class="cats card">
        <div class="gtog"><button data-g="cat" class="${groupBy === "cat" ? "on" : ""}">לפי קטגוריה</button><button data-g="co" class="${groupBy === "co" ? "on" : ""}">לפי חברה</button></div>
        <button data-c="" class="${catFilter ? "" : "on"}"><span>הכל</span><span class="c mut">${items.length}</span></button>
        ${recentKeys.length ? `<button data-c="${RECENT}" class="${catFilter === RECENT ? "on" : ""}"><span>${RECENT}</span><span class="c mut">${recentKeys.length}</span></button>` : ""}
        <button data-c="${FAV}" class="${catFilter === FAV ? "on" : ""}"><span>${FAV}</span><span class="c mut">${favN}</span></button>
        ${names.map((n) => `<button data-c="${esc(n)}" class="${catFilter === n ? "on" : ""}"><span>${esc(n)}</span><span class="c mut">${groups[n]}</span></button>`).join("")}
      </div></div>
      <div><div class="items" id="items"></div><div id="more"></div></div>
    </div>`;
  $(".cats").onclick = (e) => {
    const g = e.target.closest("button[data-g]");
    if (g) { groupBy = g.dataset.g; try { localStorage.setItem("groupBy", groupBy); } catch {} if (catFilter !== FAV && catFilter !== RECENT) catFilter = ""; return showCatalog(); }
    const b = e.target.closest("button[data-c]"); if (!b) return; catFilter = b.dataset.c; showCatalog(); };
  $("#q").oninput = (e) => { search = e.target.value; renderItems(); };
  if ($("#pc")) $("#pc").onchange = async (e) => { priceCust = e.target.value; try { localStorage.setItem("priceCust", priceCust); } catch {} await loadCustPrices(); renderItems(); renderCartBar(); };
  $("#sortBy").value = sortBy; $("#sortBy").onchange = (e) => { sortBy = e.target.value; renderItems(); };
  renderItems(); renderCartBar();
}
function filteredItems() {
  const q = search.trim();
  const words = q.split(/\s+/).filter(Boolean);
  const list = items.filter((i) => (!catFilter || (catFilter === FAV ? favs.has(i.item_key) : catFilter === RECENT ? recentKeys.includes(i.item_key) : groupOf(i) === catFilter)) &&
    (!words.length || words.every((w) => i.name.includes(w) || (i.barcode || "").includes(w) || i.item_key === w || (i.sort_name || "").includes(w) || (i.category || "").includes(w))));
  const inC = (i) => (cart[i.item_key] ? 0 : 1);
  if (sortBy === "pa") list.sort((a, b) => a.price - b.price);
  else if (sortBy === "pd") list.sort((a, b) => b.price - a.price);
  else if (sortBy === "cart") list.sort((a, b) => inC(a) - inC(b));
  return list;
}
function renderItems(limit = 120) {
  const list = filteredItems();
  if ($("#cnt")) $("#cnt").textContent = `${list.length.toLocaleString("he-IL")} פריטים${catFilter ? " · " + catFilter : ""}${search ? ` · חיפוש: "${search}"` : ""}`;
  $("#items").innerHTML = list.slice(0, limit).map((i) => {
    const l = cart[i.item_key] || { packs: 0, units: 0 };
    const inCart = lineUnits(i, l) > 0;
    return `<div class="item ${inCart ? "inCart" : ""}" data-k="${esc(i.item_key)}">
      <div class="pic">${thumb(i, 150)}<button class="fav ${favs.has(i.item_key) ? "on" : ""}" data-fav title="מועדף">${favs.has(i.item_key) ? "★" : "☆"}</button></div>
      <div class="n">${esc(i.name)}</div>
      <div class="mut">${esc(i.sort_name)} · ${esc(i.barcode || "בלי ברקוד")} · מפתח ${esc(i.item_key)}</div>
      <div class="row"><span>₪${money(priceOf(i))} ליח'${custPrices[i.item_key] != null && custPrices[i.item_key] !== Number(i.price) ? ` <s class="mut">₪${money(i.price)}</s>` : ""}</span><span class="mut">${i.pack_qty ? `${i.pack_qty} באריזה` : ""}</span></div>
      <div class="qty"><span class="mut">אריזות</span><button data-d="-1" data-f="packs">−</button><input data-f="packs" inputmode="numeric" value="${l.packs || ""}"><button data-d="1" data-f="packs">+</button></div>
    </div>`;
  }).join("") || `<div class="empty">לא נמצאו פריטים</div>`;
  $("#more").innerHTML = list.length > limit ? `<div class="row" style="justify-content:center;margin:14px"><button id="mb">עוד ${list.length - limit} פריטים</button></div>` : "";
  if ($("#mb")) $("#mb").onclick = () => renderItems(limit + 240);
  $("#items").onclick = (e) => {
    const fv = e.target.closest("button[data-fav]");
    if (fv) { const k = fv.closest(".item").dataset.k; favs.has(k) ? favs.delete(k) : favs.add(k); saveFavs(); fv.classList.toggle("on"); fv.textContent = favs.has(k) ? "★" : "☆"; return; }
    const b = e.target.closest("button[data-d]"); if (!b) return;
    const card = b.closest(".item"); const k = card.dataset.k; const f = b.dataset.f;
    const l = cart[k] || { packs: 0, units: 0 }; l[f] = Math.max(0, (Number(l[f]) || 0) + Number(b.dataset.d));
    setLine(k, l); card.querySelector(`input[data-f=${f}]`).value = l[f] || "";
    card.classList.toggle("inCart", lineUnits(itemByKey(k), l) > 0);
  };
  $("#items").onchange = (e) => {
    const inp = e.target.closest("input[data-f]"); if (!inp) return;
    const card = inp.closest(".item"); const k = card.dataset.k;
    const l = cart[k] || { packs: 0, units: 0 }; l[inp.dataset.f] = Math.max(0, Number(inp.value.replace(/[^\d.]/g, "")) || 0);
    setLine(k, l); card.classList.toggle("inCart", lineUnits(itemByKey(k), l) > 0);
  };
}
function setLine(k, l) {
  if (!(Number(l.packs) || Number(l.units))) delete cart[k]; else cart[k] = l;
  saveCart(); renderCartBar(); updateCartIcon();
}
function cartTotals() {
  let lines = 0, sum = 0;
  for (const [k, l] of Object.entries(cart)) { const it = itemByKey(k); if (!it) continue; lines++; sum += lineNet(it, l); }
  return { lines, sum };
}
function renderCartBar() {
  const el = $("#cartbar"); if (!el) return;
  const { lines, sum } = cartTotals();
  el.innerHTML = lines ? `<div class="cartbar"><div><b>${lines} פריטים</b> · ₪${money(sum)} לפני מע"מ</div><button id="goCart">לסל ולשליחה ←</button></div>` : "";
  if ($("#goCart")) $("#goCart").onclick = () => (location.hash = "#cart");
}

/* ---------- cart / send order ---------- */
function showCart() {
  const entries = Object.entries(cart).filter(([k]) => itemByKey(k));
  const { sum } = cartTotals();
  const custSel = !picksCustomer() ? "" : `<label>${hasBranches() ? "סניף" : "לקוח"}<select id="cust"><option value="">${hasBranches() ? "בחרו סניף…" : "בחירת לקוח…"}</option>
      ${customers.map((c) => `<option value="${esc(c.account)}" ${c.account === priceCust ? "selected" : ""}>${esc(c.name)} · ${esc(c.account)}${c.city ? " · " + esc(c.city) : ""}</option>`).join("")}</select></label>`;
  view.innerHTML = `<h1>סל הזמנה</h1>
    ${entries.length ? `<div class="cartlay">
    <aside class="card sendbox">
      ${custSel}
      <label>תאריך אספקה רצוי<input id="dd" type="date"></label>
      <label>הערות להזמנה<textarea id="notes" rows="2"></textarea></label>
      <div class="tot">${entries.length} פריטים · <b data-sum>₪${money(sum)}</b> לפני מע"מ</div>
      <button class="pri" id="send">שליחה לאישור</button>
      <a href="#catalog">חזרה לקטלוג להוספת פריטים</a>
    </aside>
    <div class="cartmain"><table><thead><tr><th>פריט</th><th class="num">אריזות</th><th class="num">סה"כ יח'</th><th class="num">מחיר</th>${canDiscount() ? '<th class="num">הנחה %</th>' : ""}<th class="num">סכום</th><th></th></tr></thead><tbody>
      ${entries.map(([k, l]) => { const it = itemByKey(k); const u = lineUnits(it, l); return `<tr>
        <td>${esc(it.name)}<div class="mut">${esc(it.sort_name)} · ${esc(k)}</div></td>
        <td class="num">${l.packs || ""}</td><td class="num">${u}</td>
        <td class="num">${money(priceOf(it))}</td>${canDiscount() ? `<td class="num"><input class="disc" data-disc="${esc(k)}" inputmode="decimal" value="${l.disc || ""}" placeholder="0"></td>` : ""}<td class="num" data-net="${esc(k)}">${money(lineNet(it, l))}</td>
        <td><button class="link" data-del="${esc(k)}">הסרה</button></td></tr>`; }).join("")}
      <tr><th colspan="${canDiscount() ? 6 : 5}">סה"כ לפני מע"מ</th><th class="num" data-sum>₪${money(sum)}</th><th></th></tr></tbody></table>
    <div class="row" style="margin-top:14px"><span class="grow"></span><button class="bad" id="clr">ריקון הסל</button></div></div></div>`
    : `<div class="empty">הסל ריק. <a href="#catalog">לקטלוג</a></div>`}`;
  view.onclick = (e) => { const d = e.target.closest("[data-del]"); if (d) { delete cart[d.dataset.del]; saveCart(); showCart(); } };
  if (!entries.length) return;
  // ההנחה נשמרת תוך כדי הקלדה, בלי לבנות את המסך מחדש (אחרת הלחיצה על "שליחה" הולכת לאיבוד)
  view.oninput = (e) => {
    const d = e.target.closest("input[data-disc]"); if (!d) return; const k = d.dataset.disc; if (!cart[k]) return;
    cart[k].disc = pct(d.value); saveCart();
    d.closest("tr").querySelector("[data-net]").textContent = money(lineNet(itemByKey(k), cart[k]));
    view.querySelectorAll("[data-sum]").forEach((x) => (x.textContent = `₪${money(cartTotals().sum)}`));
  };
  view.onchange = async (e) => {
    const d = e.target.closest("input[data-disc]");
    if (d) { d.value = cart[d.dataset.disc]?.disc || ""; return; }
    if (e.target.id === "cust") {
      priceCust = e.target.value; try { localStorage.setItem("priceCust", priceCust); } catch {}
      $("#send").disabled = true; // לא שולחים לפני שהמחירון החדש נטען
      await loadCustPrices(); if ($("#cust")?.value !== priceCust) return; // עברו מסך או בחרו שוב
      const dd = $("#dd").value, notes = $("#notes").value;
      showCart(); $("#dd").value = dd; $("#notes").value = notes;
    }
  };
  $("#clr").onclick = () => { if (confirmTwice($("#clr"))) { cart = {}; saveCart(); showCart(); } };
  $("#send").onclick = sendOrder;
}
function confirmTwice(btn) { if (btn.dataset.sure) return true; btn.dataset.sure = "1"; btn.textContent = "ללחוץ שוב לאישור"; return false; }
async function sendOrder() {
  const btn = $("#send");
  let acc = picksCustomer() ? $("#cust").value : me.customer_account;
  if (!acc) return toast(hasBranches() ? "צריך לבחור סניף" : "צריך לבחור לקוח");
  const c = customers.find((x) => x.account === acc);
  const agent_no = me.role === "agent" ? me.agent_no : (c?.agent_no ?? null);
  btn.disabled = true; btn.textContent = "שולח…";
  const { data: order, error } = await sb.from("orders").insert({
    customer_account: acc, customer_name: c?.name || "", agent_no, created_by: me.id,
    status: "ממתין לאישור", notes: $("#notes").value.trim(), delivery_date: $("#dd").value || null,
  }).select().single();
  if (error) { btn.disabled = false; btn.textContent = "שליחה לאישור"; return toast("השליחה נכשלה: " + error.message); }
  const lines = Object.entries(cart).map(([k, l]) => { const it = itemByKey(k); return { order_id: order.id, item_key: k, item_name: it?.name || "", packs: Number(l.packs) || 0, units: Number(l.units) || 0, price: priceOf(it), discount_pct: Number(l.disc) || 0 }; });
  const { error: e2 } = await sb.from("order_lines").insert(lines);
  if (e2) { toast("ההזמנה נשמרה בלי שורות — פנו לברכי"); return; }
  cart = {}; saveCart();
  toast(`הזמנה ${order.id} נשלחה לאישור`);
  location.hash = `#order/${order.id}`;
}

/* ---------- orders ---------- */
async function fetchOrders(status) {
  let q = sb.from("orders").select("id,customer_account,customer_name,agent_no,status,created_at,notes,delivery_date").order("created_at", { ascending: false }).limit(300);
  if (status) q = q.eq("status", status);
  const { data, error } = await q; if (error) { toast(error.message); return []; }
  return data;
}
async function orderSums(ids) {
  if (!ids.length) return {};
  const { data } = await sb.from("order_lines").select("order_id,item_key,packs,units,price,discount_pct").in("order_id", ids);
  const s = {};
  for (const l of data || []) { const it = itemByKey(l.item_key); s[l.order_id] = (s[l.order_id] || 0) + lineUnits(it, l) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100); }
  return s;
}
function ordersTable(list, sums) {
  if (!list.length) return `<div class="empty">אין הזמנות</div>`;
  return `<table><thead><tr><th>מס'</th><th>תאריך</th><th>לקוח</th><th>סוכן</th><th class="num">סכום</th><th>סטטוס</th></tr></thead><tbody>
    ${list.map((o) => `<tr class="click" data-o="${o.id}"><td>${o.id}</td><td>${new Date(o.created_at).toLocaleDateString("he-IL")}</td>
      <td>${esc(o.customer_name)}<div class="mut">${esc(o.customer_account)}</div></td><td>${o.agent_no ?? ""}</td>
      <td class="num">${money(sums[o.id])}</td><td><span class="st ${STATUS_CLASS[o.status] || ""}">${esc(o.status)}</span></td></tr>`).join("")}</tbody></table>`;
}
async function showOrders() {
  view.innerHTML = `<div class="row"><h1 class="grow">${isStaff() ? "כל ההזמנות" : "ההזמנות שלי"}</h1>
    <select id="sf" style="max-width:200px"><option value="">כל הסטטוסים</option>${Object.keys(STATUS_CLASS).map((s) => `<option>${s}</option>`).join("")}</select></div><div id="ol">טוען…</div>`;
  const load = async () => { const list = await fetchOrders($("#sf").value); $("#ol").innerHTML = ordersTable(list, await orderSums(list.map((o) => o.id))); };
  $("#sf").onchange = load; view.onclick = (e) => { const r = e.target.closest("tr[data-o]"); if (r) location.hash = `#order/${r.dataset.o}`; };
  load();
}
async function showApprove() {
  if (!isStaff()) return showCatalog();
  view.innerHTML = `<h1>הזמנות שממתינות לאישור</h1><div id="ol">טוען…</div>`;
  const list = await fetchOrders("ממתין לאישור");
  $("#ol").innerHTML = ordersTable(list, await orderSums(list.map((o) => o.id)));
  view.onclick = (e) => { const r = e.target.closest("tr[data-o]"); if (r) location.hash = `#order/${r.dataset.o}`; };
}
async function showOrder(id) {
  view.innerHTML = "טוען…";
  const { data: o } = await sb.from("orders").select("*").eq("id", id).single();
  if (!o) { view.innerHTML = `<div class="empty">ההזמנה לא נמצאה</div>`; return; }
  const { data: lines } = await sb.from("order_lines").select("*").eq("order_id", id).order("id");
  const canEdit = isStaff() ? ["ממתין לאישור", "מאושר"].includes(o.status) : (o.created_by === me.id && o.status === "ממתין לאישור");
  const c = customers.find((x) => x.account === o.customer_account);
  let sum = 0;
  view.innerHTML = `<div class="row"><h1 class="grow">הזמנה ${o.id}</h1><span class="st ${STATUS_CLASS[o.status] || ""}">${esc(o.status)}</span></div>
    <div class="card grid2">
      <div><div class="mut">לקוח</div><b>${esc(o.customer_name)}</b> · ${esc(o.customer_account)}<div class="mut">${esc(c?.address || "")} ${esc(c?.city || "")} ${esc(c?.phone || "")}</div></div>
      <div><div class="mut">סוכן</div>${o.agent_no ?? "—"}</div>
      <div><div class="mut">נוצרה</div>${new Date(o.created_at).toLocaleString("he-IL")}</div>
      <div><div class="mut">אספקה רצויה</div>${o.delivery_date ? new Date(o.delivery_date).toLocaleDateString("he-IL") : "—"}</div>
      ${o.notes ? `<div style="grid-column:1/-1"><div class="mut">הערות</div>${esc(o.notes)}</div>` : ""}
      ${o.reject_reason ? `<div style="grid-column:1/-1;color:var(--bad)">סיבת דחייה: ${esc(o.reject_reason)}</div>` : ""}
    </div>
    <h2>שורות</h2>
    <table id="lt"><thead><tr><th>פריט</th><th class="num">אריזות</th><th class="num">סה"כ יח'</th><th class="num">מחיר</th><th class="num">הנחה %</th><th class="num">סכום</th></tr></thead><tbody>
      ${(lines || []).map((l) => { const it = itemByKey(l.item_key); const u = lineUnits(it, l); const net = u * Number(l.price) * (1 - Number(l.discount_pct || 0) / 100); sum += net; return `<tr data-l="${l.id}">
        <td>${esc(l.item_name)}<div class="mut">${esc(l.item_key)} · ${esc(it?.barcode || "")}</div></td>
        <td class="num">${canEdit ? `<input data-f="packs" value="${l.packs}" style="width:70px">` : l.packs}</td>
        
        <td class="num">${u}</td><td class="num">${money(l.price)}</td>
        <td class="num">${canEdit && canDiscount() ? `<input data-f="discount_pct" value="${Number(l.discount_pct || 0) || ""}" placeholder="0" style="width:60px">` : (Number(l.discount_pct) ? l.discount_pct + "%" : "")}</td>
        <td class="num" data-lnet>${money(net)}</td></tr>`; }).join("")}
      <tr><th colspan="6">סה"כ לפני מע"מ</th><th class="num" id="osum">${money(sum)}</th></tr></tbody></table>
    <div class="row" style="margin-top:14px" id="acts"></div>`;
  const acts = $("#acts");
  if (canEdit) acts.insertAdjacentHTML("beforeend", `<button id="sv">שמירת כמויות</button>`);
  if (isStaff() && o.status === "ממתין לאישור") acts.insertAdjacentHTML("beforeend", `<button class="pri" id="ap">אישור</button><input id="rr" placeholder="סיבת דחייה" style="max-width:260px"><button class="bad" id="rj">דחייה</button>`);
  if (!isStaff() && o.created_by === me.id && o.status === "ממתין לאישור") acts.insertAdjacentHTML("beforeend", `<button class="bad" id="cn">ביטול ההזמנה</button>`);
  acts.insertAdjacentHTML("beforeend", `<button id="re">הזמנה חוזרת</button><button id="pr">הדפסה</button><span class="grow"></span><a href="${isStaff() ? "#approve" : "#orders"}">חזרה</a>`);
  $("#re").onclick = () => { for (const l of lines || []) if (itemByKey(l.item_key)) cart[l.item_key] = { packs: l.packs, units: l.units, disc: Number(l.discount_pct) || 0 }; saveCart(); updateCartIcon(); toast("השורות הועתקו לסל"); location.hash = "#cart"; };
  $("#pr").onclick = () => print();
  const edits = () => [...document.querySelectorAll("#lt tr[data-l]")].map((tr) => {
    const l = (lines || []).find((x) => String(x.id) === tr.dataset.l), dEl = tr.querySelector("[data-f=discount_pct]");
    // היחידות לא מוצגות לעריכה, ולכן נשמרות כמו שהיו
    return { tr, l, packs: Number(tr.querySelector("[data-f=packs]").value) || 0, units: Number(l.units) || 0, discount_pct: dEl ? pct(dEl.value) : Number(l.discount_pct || 0) };
  });
  const saveLines = async () => {
    const ch = edits().filter((x) => x.packs !== Number(x.l.packs) || x.discount_pct !== Number(x.l.discount_pct || 0));
    for (const { l, packs, units, discount_pct } of ch) {
      const { error } = packs || units ? await sb.from("order_lines").update({ packs, units, discount_pct }).eq("id", l.id) : await sb.from("order_lines").delete().eq("id", l.id);
      if (error) { toast("השמירה נכשלה: " + error.message); return false; }
    }
    if (ch.length) await sb.from("events").insert({ entity: "order", entity_id: String(id), action: "כמויות עודכנו", by_user: me.id }).then(() => {}, () => {});
    return true;
  };
  if (canEdit) $("#lt").oninput = () => { let t = 0; for (const x of edits()) { const n = lineUnits(itemByKey(x.l.item_key), x) * Number(x.l.price) * (1 - x.discount_pct / 100); t += n; x.tr.querySelector("[data-lnet]").textContent = money(n); } $("#osum").textContent = money(t); };
  if ($("#sv")) $("#sv").onclick = async () => { if (await saveLines()) toast("נשמר"); showOrder(id); };
  if ($("#ap")) $("#ap").onclick = async () => { if (!(await saveLines())) return; /* מה שהוקלד נשמר לפני האישור */ const { error } = await sb.from("orders").update({ status: "מאושר" }).eq("id", id); if (error) return toast(error.message); toast("אושר"); refreshPending(); showOrder(id); };
  if ($("#rj")) $("#rj").onclick = async () => { const r = $("#rr").value.trim(); if (!r) { $("#rr").focus(); return toast("כתבו סיבה"); } const { error } = await sb.from("orders").update({ status: "נדחה", reject_reason: r }).eq("id", id); if (error) return toast(error.message); toast("נדחה"); refreshPending(); showOrder(id); };
  if ($("#cn")) $("#cn").onclick = async () => { if (!confirmTwice($("#cn"))) return; const { error } = await sb.from("orders").update({ status: "בוטל" }).eq("id", id); if (error) return toast(error.message); showOrder(id); };
}

/* ---------- export to Hashavshevet (manual for now) ---------- */
async function showExport() {
  if (!isStaff()) return showCatalog();
  view.innerHTML = `<h1>הזמנות מאושרות לקליטה בחשבשבת</h1>
    <p class="mut">עד שהסוכן על השרת יהיה מוכן: מורידים קובץ, קולטים בחשבשבת, ומסמנים "נקלט".</p><div id="ol">טוען…</div>`;
  const list = await fetchOrders("מאושר");
  $("#ol").innerHTML = ordersTable(list, await orderSums(list.map((o) => o.id))) +
    (list.length ? `<div class="row" style="margin-top:14px"><button class="pri" id="dl">הורדת קובץ (CSV)</button><button id="mk">סימון "נקלט"</button></div>` : "");
  view.onclick = (e) => { const r = e.target.closest("tr[data-o]"); if (r) location.hash = `#order/${r.dataset.o}`; };
  if (!list.length) return;
  $("#dl").onclick = async () => {
    const { data: lines } = await sb.from("order_lines").select("*").in("order_id", list.map((o) => o.id)).order("order_id");
    const rows = [["מס הזמנה", "חשבון לקוח", "שם לקוח", "סוכן", "מפתח פריט", "ברקוד", "שם פריט", "אריזות", "יחידות", "סה\"כ יחידות", "מחיר", "הנחה %", "סכום", "הערות"]];
    for (const l of lines || []) {
      const o = list.find((x) => x.id === l.order_id); const it = itemByKey(l.item_key); const u = lineUnits(it, l);
      rows.push([l.order_id, o.customer_account, o.customer_name, o.agent_no ?? "", l.item_key, it?.barcode || "", l.item_name, l.packs, l.units, u, l.price, Number(l.discount_pct || 0), (u * l.price * (1 - Number(l.discount_pct || 0) / 100)).toFixed(2), o.notes || ""]);
    }
    const csv = "\ufeff" + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `הזמנות עינבר ${new Date().toLocaleDateString("he-IL").replace(/\./g, "-")}.csv`; a.click();
  };
  $("#mk").onclick = async () => {
    if (!confirmTwice($("#mk"))) return;
    const { error } = await sb.from("orders").update({ status: "נקלט", export_batch: new Date().toISOString() }).in("id", list.map((o) => o.id));
    if (error) return toast(error.message); toast("סומן"); showExport();
  };
}

/* ---------- users (admin) ---------- */
async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
  if (data?.error) throw new Error(data.error);
  return data;
}
async function showUsers() {
  if (me.role !== "admin") return showCatalog();
  view.innerHTML = `<h1>משתמשים</h1>
    <form class="card grid2" id="uf">
      <label>שם<input name="full_name" required></label>
      <label>מייל<input name="email" type="email" required></label>
      <label>סיסמה ראשונית (ריק = נשלחת הזמנה במייל)<input name="password" minlength="8"></label>
      <label>תפקיד<select name="role">${Object.entries(ROLE_HE).map(([k, v]) => `<option value="${k}" ${k === "agent" ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label>מספר סוכן (לסוכן)<input name="agent_no" inputmode="numeric"></label>
      <label>חשבון לקוח (ללקוח)<input name="customer_account" list="custs"></label>
      <datalist id="custs">${customers.map((c) => `<option value="${esc(c.account)}">${esc(c.name)}</option>`).join("")}</datalist>
      <div class="row"><button class="pri">הוספת משתמש</button></div>
    </form>
    <h2>קיימים</h2><div id="ul">טוען…</div>`;
  $("#uf").onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { await callAdmin({ action: "create", ...f, password: f.password || undefined, redirect: location.origin + location.pathname, agent_no: f.agent_no ? Number(f.agent_no) : null }); toast("נוסף"); showUsers(); } catch (err) { toast(err.message); }
  };
  try {
    const { users } = await callAdmin({ action: "list" });
    $("#ul").innerHTML = `<table><thead><tr><th>שם</th><th>מייל</th><th>תפקיד</th><th>סוכן</th><th>לקוח</th><th>פעיל</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr data-u="${u.id}"><td>${esc(u.full_name)}</td><td>${esc(u.email)}</td><td>${ROLE_HE[u.role] || u.role}</td><td>${u.agent_no ?? ""}</td><td>${esc(u.customer_account || "")}</td>
        <td>${u.active ? "כן" : "לא"}</td><td>${u.id === me.id ? "" : `<button class="link" data-act="${u.active ? "off" : "on"}">${u.active ? "השבתה" : "הפעלה"}</button> · <button class="link" data-act="pw">סיסמה חדשה</button>`}</td></tr>`).join("")}</tbody></table>`;
    $("#ul").onclick = async (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return; const id = b.closest("tr").dataset.u;
      try {
        if (b.dataset.act === "pw") { const p = prompt("סיסמה חדשה (8 תווים לפחות)"); if (!p) return; await callAdmin({ action: "update", id, password: p }); }
        else await callAdmin({ action: "update", id, active: b.dataset.act === "on" });
        toast("עודכן"); showUsers();
      } catch (err) { toast(err.message); }
    };
  } catch (err) { $("#ul").innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

boot().catch((e) => { view.innerHTML = `<div class="empty">שגיאה: ${esc(e.message || e)}</div>`; });

/* ---------- הודעה על גרסה חדשה ---------- */
const APP_V = Number(new URL(import.meta.url).searchParams.get("v")) || 0;
let lastCheck = 0;
async function checkVersion() {
  if (!APP_V || document.hidden || $("#newver") || Date.now() - lastCheck < 30000) return;
  lastCheck = Date.now();
  try {
    const r = await fetch(location.pathname, { cache: "no-store" });
    if (!r.ok) return;
    const v = Number(((await r.text()).match(/app\.js\?v=(\d+)/) || [])[1]) || 0;
    if (v <= APP_V || $("#newver")) return;
    const b = document.createElement("button");
    b.id = "newver"; b.type = "button";
    b.textContent = "🔄 יש גרסה חדשה, לחצו לרענון";
    b.onclick = () => { b.disabled = true; b.textContent = "מרענן..."; location.reload(); };
    document.body.append(b);
  } catch { /* אין רשת, ננסה בפעם הבאה */ }
}
document.addEventListener("visibilitychange", checkVersion);
addEventListener("focus", checkVersion);
setInterval(checkVersion, 5 * 60 * 1000);
checkVersion();
