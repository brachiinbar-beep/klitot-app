import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const cfg = window.KLITOT_CONFIG || {};
const NEED_PW = /type=(recovery|invite|signup)/.test(location.hash);
const sb = createClient(cfg.url, cfg.anonKey);
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => (Number(n) || 0).toLocaleString("he-IL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const view = $("#view");
const ROLE_HE = { admin: "מנהלת", approver: "מאשר", agent: "סוכן", customer: "לקוח", uploader: "מעלה מסמכים", picker: "מלקט ומחסנאי", connector: "חיבור לחשבשבת", driver: "נהג" };
const STATUS_CLASS = { "ממתין לאישור": "wait", "מאושר": "ok", "בליקוט": "pick", "לוקט": "pick", "אושר לחשבונית": "ok", "יוצא לחשבשבת": "done", "נקלט": "done", "נדחה": "bad", "בוטל": "" };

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
let custBought = new Set(); // פריטים שהלקוח הזמין בעבר
let promos = []; const PROMO = "🔥 מבצעים";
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
// כמה הנחה הסוכן יכול לתת לבד: לפי חברה (קוד מיון), ואם לא נקבע לחברה, לפי האחוז הכללי. null = לא נטען, והשרת בודק
let discMax = null;
async function loadDiscMax() {
  if (me.role !== "agent") return;
  const { data, error } = await sb.from("agent_discounts").select("sort_code,max_pct").eq("user_id", me.id);
  discMax = error ? null : new Map(data.map((r) => [Number(r.sort_code), Number(r.max_pct)]));
}
const maxDisc = (it) => (me.role !== "agent" || !discMax ? 100 : (it?.sort_code && discMax.get(Number(it.sort_code))) ?? discMax.get(0) ?? 0);
const overDisc = (it, v) => Number(v || 0) > maxDisc(it);
const discHint = (it) => (me.role === "agent" && discMax ? `<div class="mut">עד ${maxDisc(it)}%</div>` : "");
// הנחה מיוחדת: כמה אגורות ליחידה, אחרי אחוז ההנחה, ולמה. נכנסת למחיר רק אחרי אישור מנהל
const agorot = (v) => Math.round(Math.max(0, Number(String(v).replace(",", ".").replace(/[^\d.]/g, "")) || 0)) / 100;
const agTxt = (off) => `${+(Number(off) * 100).toFixed(2)} אג' ליחידה`;
const dealFinal = (price, pc, off) => Math.round((Number(price) * (1 - Number(pc || 0) / 100) - Number(off || 0)) * 100) / 100;
const dealFields = (off, note) => `<div class="dealf"><label>להוריד עוד, באגורות ליחידה<input data-doff inputmode="decimal" value="${off ? +(off * 100).toFixed(2) : ""}" placeholder="5"></label><label class="grow">למה<input data-dnote value="${esc(note || "")}" maxlength="300" placeholder="לקח 10 ארגזים"></label></div>`;
// לקוח עם כמה סניפים (חשבונות) בוחר סניף; לקוח עם חשבון אחד לא רואה בחירה
const hasBranches = () => me.role === "customer" && customers.length > 1;
const picksCustomer = () => me.role !== "customer" || hasBranches();
async function loadCustPrices() {
  if (hasBranches() && !customers.some((c) => c.account === priceCust)) priceCust = "";
  const acc = picksCustomer() ? priceCust : me.customer_account;
  const seq = ++priceSeq;
  custPrices = {}; custBought = new Set();
  if (!acc) return;
  sb.from("order_lines").select("item_key,orders!inner(customer_account)").eq("orders.customer_account", acc).limit(2000).then(({ data }) => { if (seq === priceSeq && data) { custBought = new Set(data.map((r) => r.item_key)); if ($("#items")) renderItems(); } });
  // השרת מחזיר עד 1,000 שורות בבקשה, לכן טוענים במנות
  const get = () => loadAll("customer_prices", "item_key,price", (q) => q.eq("customer_account", acc).order("item_key"));
  let data = null;
  try { data = await get(); } catch { try { data = await get(); } catch {} }
  if (seq !== priceSeq) return; // בינתיים נבחר סניף אחר
  if (!data) return toast("המחירון של הלקוח לא נטען. רעננו את הדף לפני שמזמינים");
  for (const r of data) custPrices[r.item_key] = Number(r.price);
}
const basePrice = (it) => (it && custPrices[it.item_key] != null ? custPrices[it.item_key] : Number(it?.price || 0));
const promoOf = (it) => { if (!it) return null; const acc = picksCustomer() ? priceCust : me.customer_account; const p = promos.filter((x) => x.item_key === it.item_key && (!x.customer_account || x.customer_account === acc)).sort((a, b) => a.promo_price - b.promo_price)[0]; return p && Number(p.promo_price) < basePrice(it) ? p : null; };
const priceOf = (it) => { const p = promoOf(it); return p ? Number(p.promo_price) : basePrice(it); };
async function loadPromos() { const t = new Date().toISOString().slice(0, 10); const { data } = await sb.from("promos").select("*").eq("active", true).lte("start_date", t).gte("end_date", t); promos = data || []; }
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
  if (OLD_APP) return `<a class="btn gold dl" href="${APK_URL}">📲 יש אפליקציה חדשה, עם מצלמה. לעדכון</a>`;
  if (IN_APP) return "";
  if (IS_ANDROID) return `<a class="btn gold dl" href="inbar.apk" download>📲 הורדת האפליקציה לטלפון</a><div class="mut dlhelp">אחרי ההורדה: לפתוח את הקובץ ← "התקנה". אם הטלפון שואל — לאשר התקנה ממקור זה.</div>`;
  if (IS_IOS) return `<div class="mut dlhelp">📲 להתקנה באייפון: כפתור השיתוף ← "הוספה למסך הבית"</div>`;
  return `<a class="link" href="inbar.apk" download>📲 הורדת האפליקציה לאנדרואיד</a>`;
}
const IN_WEBVIEW = navigator.userAgent.includes("; wv"), APK_VER = Number(/InbarApp\/(\d+)/.exec(navigator.userAgent)?.[1] || 0), OLD_APP = IN_WEBVIEW && APK_VER < 5;
const APK_URL = "https://github.com/brachiinbar-beep/klitot-app/raw/main/inbar.apk"; // נפתח בדפדפן, כי האפליקציה הישנה לא יודעת להוריד
// חלון הדפסה: בדפדפן חלון חדש, באפליקציה הדפסה של אנדרואיד
const printWin = () => { if (!APK_VER) return window.open("", "_blank"); let h = ""; return { document: { write: (t) => { h += t; }, close: () => window.InbarApp.printHtml(h.replace(/<script>[\s\S]*?<\/script>/g, "")) } }; };
if (APK_VER) window.print = () => window.InbarApp.printPage();
const isStaff = () => me && (me.role === "admin" || me.role === "approver");
const itemByKey = (k) => items.find((i) => i.item_key === k);
const lineUnits = (it, l) => (Number(l.packs) || 0) * (Number(it?.pack_qty) || 0) + (Number(l.units) || 0);

/* ---------- auth ---------- */
async function boot() {
  if (!cfg.url) { view.innerHTML = `<div class="empty">חסרה הגדרת שרת</div>`; return; }
  const eta = location.hash.match(/^#eta\/([0-9a-f-]{36})$/i); if (eta) return showEta(eta[1]); // הספק קובע מועד, בלי משתמש
  const { data } = await sb.auth.getSession();
  if (!data.session) return showLogin();
  const { data: row, error } = await sb.from("app_users").select("*").eq("id", data.session.user.id).single();
  if (error || !row || !row.active) { await sb.auth.signOut(); return showLogin("המשתמש לא מוגדר במערכת. פנו לברכי."); }
  me = { ...row, email: data.session.user.email }; document.body.classList.remove("booting", "authbg");
  $("#top").hidden = false;
  if (NEED_PW) { history.replaceState(null, "", location.pathname + "#reset"); }
  $("#who").textContent = `${me.full_name} · ${ROLE_HE[me.role] || ""}`;
  await loadData();
  hasDocs = !!(await sb.from("customer_balances").select("account").limit(1)).data?.length;
  await Promise.all([loadCustPrices(), loadPromos().catch(() => {}), loadDiscMax()]); // אחרי שרשימת הסניפים ידועה
  buildNav();
  if (!NEED_PW && !/^#(order|pick|doc|goods|routes)\//.test(location.hash)) history.replaceState(null, "", location.pathname + "#home"); // כניסה תמיד לראשי
  addEventListener("hashchange", route);
  addEventListener("keydown", (e) => { if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); if (location.hash !== "#catalog") location.hash = "#catalog"; setTimeout(() => $("#q")?.focus(), 50); } });
  route();
}
// מחסנאי או נהג בלי מייל נכנס עם שם משתמש. מאחורי הקלעים זו כתובת פנימית שלא מקבלת דואר
const USER_DOM = "@users.inbarshv.co.il";
const asMail = (v) => { const t = v.trim().toLowerCase(); return !t || t.includes("@") ? t : t + USER_DOM; };
function showLogin(msg = "") {
  $("#top").hidden = true; document.body.classList.remove("booting"); document.body.classList.add("authbg");
  view.innerHTML = `<img src="logo-dark.png?v=3" alt="עינבר" class="authlogo"><form class="login card" id="lf">
    <h1>כניסה למערכת ההזמנות</h1>
    ${msg ? `<div class="mut" style="color:var(--bad)">${esc(msg)}</div>` : ""}
    <label>מייל או שם משתמש<input id="le" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
    <label>סיסמה או קוד<input id="lp" type="password" autocomplete="current-password" required></label>
    <button class="pri">כניסה</button>
    <button type="button" class="link" id="forgot">שכחתי סיסמה</button>
    <div class="install">${installBox()}</div>
    <div class="signup"><b>לקוח של ענבר?</b> פתחו משתמש לבד: כתבו למעלה את המייל שרשום אצלנו ולחצו <button type="button" class="link" id="signup">פתיחת משתמש ללקוח</button></div>
  </form>`;
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: asMail($("#le").value), password: $("#lp").value });
    if (error) return toast("השם או הסיסמה לא נכונים");
    location.reload();
  };
  $("#signup").onclick = async () => {
    const email = $("#le").value.trim();
    if (!email.includes("@")) { $("#le").focus(); return toast("כתבו קודם את המייל"); }
    try {
      const r = await fetch(cfg.url + "/functions/v1/customer-signup", { method: "POST", headers: { "Content-Type": "application/json", apikey: cfg.anonKey, Authorization: "Bearer " + cfg.anonKey }, body: JSON.stringify({ email, redirect: location.origin + location.pathname }) });
      const j = await r.json(); toast(j.message || j.error || "נשלח");
    } catch { toast("השליחה נכשלה, נסו שוב"); }
  };
  $("#forgot").onclick = async () => {
    const email = $("#le").value.trim();
    if (!email) return toast("כתבו קודם את המייל");
    if (!email.includes("@")) return toast("מי שנכנס עם שם משתמש מבקש קוד חדש מהמשרד");
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    toast(error ? "השליחה נכשלה, נסו שוב מאוחר יותר" : "נשלח מייל לאיפוס סיסמה");
  };
}
$("#themeBtn").onclick = () => { const d = document.body.classList.toggle("dark"); try { localStorage.setItem("theme", d ? "dark" : "light"); } catch {} $("#themeBtn").innerHTML = ico(d ? "sun" : "moon"); };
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
  try { links = new Map((await loadAll("item_links", "supplier,code,item_key", (q) => q.eq("supplier", "").order("code"))).map((l) => [l.code, l.item_key])); } catch { links = new Map(); }
  customers = await loadAll("customers", "account,name,agent_no,address,city,phone,region", (q) => q.eq("active", true).order("name"));
}

/* ---------- nav / routing ---------- */
function buildNav() {
  const links = me.role === "picker" ? [["#picking", "ליקוט"], ["#goods", "קבלת סחורה"], ["#shelf", "מחסן"], ["#routes", "העמסה"]] : me.role === "driver" ? [["#routes", "הקו שלי"]] : [["#home", "ראשי"], ["#catalog", "קטלוג והזמנה"], ["#orders", isStaff() ? "כל ההזמנות" : "ההזמנות שלי"]];
  if (me.role === "agent" || isStaff()) links.splice(1, 0, ["#day", me.role === "agent" ? "הלקוחות של היום" : "ימי סוכנים"]);
  if (hasDocs || isStaff()) links.push(["#docs", me.role === "customer" ? "החשבוניות שלי" : "חשבוניות וחוב"]);
  if (me.role === "agent" || isStaff()) links.push(["#notes", isStaff() ? "הערות סוכנים" : "הערות למשרד"]);
  if (isStaff()) links.push(["#approve", "לאישור"], ["#picking", "ליקוט"], ["#goods", "קבלת סחורה"], ["#shelf", "מחסן"], ["#invoices", "אישור חשבוניות"], ["#routes", "קווים"]);
  if (isStaff() || me.role === "agent" || me.role === "customer") links.push(["#receipts", me.role === "customer" ? "הקבלות שלי" : "קבלות"]);
  if (isStaff() || me.role === "agent") links.push(["#credits", "זיכויים"]);
  if (isStaff()) links.push(["#promos", "מבצעים"]);
  if (me.role === "admin") links.push(["#profit", "רווחיות"]);
  if (me.role === "admin") links.push(["#users", "משתמשים"]);
  $("#nav").innerHTML = links.map(([h, t]) => `<a href="${h}" data-h="${h}">${ico(h.slice(1))}<span class="nl">${t}</span>${h === "#approve" ? ' <span class="badge" id="pendN" hidden></span>' : h === "#goods" ? `${isStaff() ? ' <span class="badge" id="newN" title="מוצרים חדשים לפתיחה" hidden></span>' : ""} <span class="badge" id="inN" title="עדכונים במה שצפוי להגיע" hidden></span>` : h === "#notes" && isStaff() ? ' <span class="badge" id="noteN" hidden></span>' : h === "#credits" && isStaff() ? ' <span class="badge" id="crN" title="זיכויים שמחכים לאישור" hidden></span>' : ""}</a>`).join("");
  if (links.length > 4) { // בטלפון: כפתור שפותח את כל המסכים במקום לגלול הצידה
    $("#nav").insertAdjacentHTML("afterbegin", `<button type="button" id="navAll" aria-expanded="false">☰ תפריט</button>`);
    const open = (v) => { $("#nav").classList.toggle("open", v); $("#navAll").setAttribute("aria-expanded", v); $("#navAll").textContent = v ? "✕ סגירה" : "☰ תפריט"; };
    $("#navAll").onclick = () => open(!$("#nav").classList.contains("open"));
    $("#nav").onclick = (e) => { if (e.target.closest("a")) open(false); };
  }
  if (isStaff()) { refreshPending(); refreshNotes(); refreshNewItems(); refreshCredits(); setInterval(refreshCredits, 60000); }
  if (canReceive()) { watchIncoming(); setInterval(watchIncoming, 60000); }
  if (me.role === "admin") { $("#palBtn").hidden = false; $("#palBtn").onclick = openPal; }
  if (me.role === "driver") { const g = $("#gs"); if (g) g.parentNode.style.display = "none"; } else setupGlobalSearch();
  $("#palBtn").innerHTML = ico("palette"); $("#themeBtn").innerHTML = ico(document.body.classList.contains("dark") ? "sun" : "moon");
  $("#cartIcon").insertAdjacentHTML("afterbegin", ico("cart")); [...$("#cartIcon").childNodes].forEach((n) => { if (n.nodeType === 3) n.remove(); });
  $("#logout").innerHTML = ico("logout") + "<span>יציאה</span>";
  updateCartIcon();
}
function updateCartIcon() {
  const el = $("#cartIcon"); if (!el) return;
  if (["picker", "driver"].includes(me?.role)) { el.style.display = "none"; return; } // מלקט לא מזמין
  const { lines } = cartTotals();
  el.querySelector("span").textContent = lines || "";
  el.querySelector("span").hidden = !lines;
}
async function refreshPending() {
  const { count } = await sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "ממתין לאישור");
  const b = $("#pendN"); if (b) { b.hidden = !count; b.textContent = count || ""; }
}
function route() {
  let h = location.hash || "#home";
  if (me.role === "picker" && h !== "#reset" && !/^#(pick|goods|shelf|routes)/.test(h)) h = "#picking"; // מלקט רואה רק מחסן
  if (me.role === "driver" && h !== "#reset" && !h.startsWith("#routes")) h = "#routes"; // נהג רואה רק את הקו שלו
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", h.startsWith(a.dataset.h)));
  { const n = $("#nav"), a = $("#nav a.on"); if (a && n.scrollWidth > n.clientWidth) n.scrollLeft += a.getBoundingClientRect().left - n.getBoundingClientRect().left - (n.clientWidth - a.offsetWidth) / 2; } // הלשונית הפעילה תמיד נראית
  if (h === "#reset") return showReset();
  if (h.startsWith("#pick/")) { window.scrollTo(0, 0); return showPick(Number(h.split("/")[1])); }
  if (h.startsWith("#routes/")) { window.scrollTo(0, 0); return showRoute(Number(h.split("/")[1])); }
  if (h.startsWith("#goods-po/")) { window.scrollTo(0, 0); return showPo(Number(h.split("/")[1])); }
  if (h.startsWith("#goods/")) { window.scrollTo(0, 0); return showReceive(Number(h.split("/")[1])); }
  if (h.startsWith("#doc/")) { window.scrollTo(0, 0); return showDoc(Number(h.split("/")[1])); }
  if (h.startsWith("#order/")) return showOrder(Number(h.split("/")[1]));
  window.scrollTo(0, 0);
  ({ "#home": showHome, "#catalog": showCatalog, "#orders": showOrders, "#approve": showApprove, "#picking": showPicking, "#goods": showGoods, "#goods-in": showIncoming, "#goods-orders": showPos, "#goods-late": showLate, "#goods-po": () => showPo(null), "#goods-returns": showReturns, "#goods-rules": showRules, "#goods-new": showNewItems, "#goods-hash": showGoodsHash, "#shelf": showShelf, "#day": showDay, "#routes": showRoutes, "#invoices": showInvoices, "#docs": showDocs, "#notes": showNotes, "#export": showInvoices, "#users": showUsers, "#promos": showPromos, "#receipts": showReceipts, "#receipts-money": showMoney, "#credits": showCredits, "#credits-report": showCreditReport, "#profit": showProfit, "#cart": showCart }[h] || showHome)();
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
      <div class="row"><a class="btn gold" href="#catalog">הזמנה חדשה</a>${OLD_APP ? `<a class="btn ghost" href="${APK_URL}">📲 עדכון האפליקציה</a>` : ""}${IS_ANDROID && !IN_APP ? `<a class="btn ghost" href="inbar.apk" download>📲 הורדת האפליקציה</a>` : ""}${lines ? `<a class="btn ghost" href="#cart">לסל (${lines})</a>` : ""}</div>
    </section>
    <div class="tiles" id="tiles">
      <a class="tile" href="#catalog" style="--g:${Math.round(items.filter((i) => imgSet.has(i.item_key)).length / Math.max(1, items.length) * 100)}" data-gl="עם תמונה"><div class="t">פריטים בקטלוג</div><div class="v">${items.length.toLocaleString("he-IL")}</div></a>
      <a class="tile" href="#cart" style="--g:${Math.min(100, lines * 4)}" data-gl="שורות"><div class="t">בסל עכשיו</div><div class="v">${lines}</div><div class="s">₪${money(sum)}</div></a>
    </div>
    <div class="dash">
      <div class="card wide"><div class="row"><h2 class="grow">הזמנות ב־14 הימים האחרונים</h2><span class="mut" id="sum14"></span></div><div class="bars" id="chart"></div></div>
      <div class="card"><h2>לפי סטטוס</h2><div id="bystat" class="grow"></div></div>
      <div class="card"><div class="row"><h2 class="grow">הזמנות אחרונות</h2><a href="#orders">לכל ההזמנות</a></div><div id="recent" class="mut"><div class="sk"><i></i><i></i><i></i><i></i></div></div></div>
      <div class="card"><h2>${isStaff() ? "לקוחות מובילים החודש" : "הפריטים שהזמנתי הכי הרבה"}</h2><div id="topc" class="mut"><div class="sk"><i></i><i></i><i></i><i></i></div></div></div>
      <div class="card"><div class="row"><h2 class="grow">${FAV}</h2><a href="#catalog" id="toFav">לקטלוג</a></div><div id="favl"></div></div>
    </div>`;
  $("#toFav").onclick = () => { catFilter = FAV; };
  if (me.role === "customer") custDash();
  if (me.role === "agent") missingToday();
  const pr = items.filter((i) => promoOf(i)).slice(0, 8);
  if (pr.length) $(".dash").insertAdjacentHTML("afterbegin", `<div class="card wide promobox"><div class="row"><h2 class="grow">🔥 מבצעים עכשיו</h2><a href="#catalog" id="toPromo">לכל המבצעים</a></div><div class="pgrid">${pr.map((i) => `<a href="#catalog" class="pcard" data-promo>${thumb(i, 70)}<span class="pn">${esc(i.name)}</span><span><b>₪${money(priceOf(i))}</b> <s class="mut">₪${money(i.price)}</s></span><span class="ptag">${promoOf(i).kind === "month" ? "מבצע החודש" : "מבצע השבוע"}</span></a>`).join("")}</div></div>`);
  document.querySelectorAll("[data-promo],#toPromo").forEach((a) => a.addEventListener("click", () => { catFilter = PROMO; search = ""; }));
  const fl = items.filter((i) => favs.has(i.item_key)).slice(0, 8);
  $("#favl").innerHTML = fl.length ? fl.map((i) => `<div class="mini">${thumb(i, 34)}<span class="grow">${esc(i.name)}</span><b>₪${money(i.price)}</b></div>`).join("")
    : `<div class="mut">סמנו ☆ על פריטים בקטלוג כדי למצוא אותם מהר.</div>`;
  const list = await fetchOrders("");
  if (!$("#topc")) return; // עברו למסך אחר בזמן הטעינה
  const month = list.filter((o) => new Date(o.created_at).getMonth() === new Date().getMonth());
  const pm = new Date(); pm.setDate(1); pm.setMonth(pm.getMonth() - 1);
  const prevM = list.filter((o) => { const t = new Date(o.created_at); return t.getMonth() === pm.getMonth() && t.getFullYear() === pm.getFullYear(); }).length;
  const pend = list.filter((o) => o.status === "ממתין לאישור").length;
  const appr = list.filter((o) => o.status === "מאושר").length;
  $("#tiles").insertAdjacentHTML("afterbegin", `
    <a class="tile" style="--g:${Math.round(pend / Math.max(1, month.length) * 100)}" data-gl="מהחודש" href="${isStaff() ? "#approve" : "#orders"}"><div class="t">ממתינות לאישור</div><div class="v ${pend ? "warnv" : ""}">${pend}</div></a>
    ${isStaff() ? `<a class="tile" style="--g:${Math.round(appr / Math.max(1, month.length) * 100)}" data-gl="מהחודש" href="#picking"><div class="t">מאושרות, מחכות לליקוט</div><div class="v">${appr}</div></a>` : ""}
    <a class="tile" style="--g:${Math.round(month.length / Math.max(1, list.length) * 100)}" data-gl="מכל ההזמנות" href="#orders"><div class="t">הזמנות החודש</div><div class="v">${month.length}</div>${trendHtml(month.length, prevM)}</a>`);
  const sums = await orderSums(list.slice(0, 6).map((o) => o.id));
  if (!$("#topc")) return; // עברו למסך אחר בזמן הטעינה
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
  if (!$("#topc")) return; // עברו למסך אחר בזמן הטעינה
  if (isStaff()) {
    const byC = {}; for (const o of month) byC[o.customer_name] = (byC[o.customer_name] || 0) + (allSums[o.id] || 0);
    const top = Object.entries(byC).sort((a, b) => b[1] - a[1]).slice(0, 6); const tmx = Math.max(1, ...top.map((t) => t[1]));
    $("#topc").innerHTML = top.length ? top.map(([k, v]) => `<div class="rank"><span class="lbl">${esc(k)}</span><span class="meter"><i style="width:${(v / tmx) * 100}%"></i></span><b>₪${money(v)}</b></div>`).join("") : `<div class="mut">אין עדיין הזמנות החודש</div>`;
  } else {
    const { data: ls } = list.length ? await sb.from("order_lines").select("item_key,item_name,packs,units").in("order_id", list.slice(0, 50).map((o) => o.id)) : { data: [] };
    if (!$("#topc")) return; // עברו למסך אחר בזמן הטעינה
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



const trendHtml = (cur, prev) => { if (!prev) return `<div class="trend">חודש קודם: 0</div>`; const d = Math.round((cur - prev) / prev * 100); return `<div class="trend ${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${Math.abs(d)}% מהחודש שעבר</div>`; };
/* מיון טבלאות בלחיצה על כותרת */
document.addEventListener("click", (e) => {
  const th = e.target.closest("th"); if (!th || th.closest("#pal")) return;
  const tb = th.closest("table")?.tBodies[0]; if (!tb) return;
  const i = [...th.parentNode.children].indexOf(th), asc = th.dataset.sort !== "asc";
  th.parentNode.querySelectorAll("th").forEach((x) => delete x.dataset.sort); th.dataset.sort = asc ? "asc" : "desc";
  const val = (tr) => { const c = tr.children[i]; const t = (c?.querySelector("input")?.value ?? c?.textContent ?? "").trim(); const n = Number(t.replace(/[₪,%\s]/g, "")); return t !== "" && !isNaN(n) ? n : t; };
  [...tb.rows].sort((a, b) => { const x = val(a), y = val(b); const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "he"); return asc ? r : -r; }).forEach((r) => tb.appendChild(r));
});
/* אייקונים */
const ICO = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  catalog: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  orders: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  docs: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  notes: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  approve: '<path d="M20 6L9 17l-5-5"/>',
  day: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4"/>',
  routes: '<path d="M2 6h12v11H2zM14 10h4l4 4v3h-8z"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  goods: '<path d="M12 3v11M8 10l4 4 4-4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  shelf: '<path d="M4 3v18M20 3v18M4 9h16M4 17h16M8 5h4v4H8zM12 13h5v4h-5z"/>',
  picking: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8"/>',
  invoices: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.5.7 4 2.8 4 6"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.5 12h12l2-8H6.2"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
  receipts: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  profit: '<path d="M3 20h18M6 16l4-5 4 3 6-8"/>',
  promos: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
};
const ico = (n) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICO[n] || ""}</svg>`;



/* לוח הלקוח: יתרה, חשבוניות וזיכויים אחרונים */
async function missingToday() { // לקוחות של היום שעוד לא הזמינו
  const t0 = ilDay(new Date()), day = new Date().getDay();
  const [v, o, l] = await Promise.all([sb.from("customer_visits").select("account,seq").eq("day", day).order("seq"), sb.from("orders").select("customer_account,created_at,status").gte("created_at", new Date(Date.now() - 864e5).toISOString()), sb.from("visit_log").select("account").eq("visit_date", t0)]);
  if (v.error || o.error || l.error || !$(".dash")) return;
  const done = new Set([...o.data.filter((x) => ilDay(x.created_at) === t0 && !["טיוטה", "בוטל", "נדחה"].includes(x.status)).map((x) => x.customer_account), ...l.data.map((x) => x.account)]);
  const names = v.data.filter((x) => !done.has(x.account)).map((x) => customers.find((c) => c.account === x.account)?.name).filter(Boolean); if (!names.length) return;
  $(".dash").insertAdjacentHTML("beforebegin", `<a class="card missing" href="#day"><b>🔔 ${names.length === 1 ? "לקוח אחד של היום עוד לא הזמין" : `${names.length} לקוחות של היום עוד לא הזמינו`}</b><div class="mut">${esc(names.slice(0, 5).join(", "))}${names.length > 5 ? ` ועוד ${names.length - 5}` : ""}</div></a>`);
}
async function custDash() {
  const accs = customers.map((c) => c.account); if (!accs.length && me.customer_account) accs.push(me.customer_account);
  if (!accs.length) return;
  $(".dash").insertAdjacentHTML("afterbegin", `<div class="card wide" id="cdash"><div class="row"><h2 class="grow">החשבון שלי</h2><a href="#docs">לכל החשבוניות</a></div><div class="sk"><i></i><i></i><i></i></div></div>`);
  const [b, d] = await Promise.all([
    sb.from("customer_balances").select("balance,as_of").in("account", accs),
    sb.from("customer_docs").select("id,kind,doc_no,doc_date,total").in("account", accs).order("doc_date", { ascending: false }).limit(8)]);
  const el = $("#cdash"); if (!el) return;
  const bal = (b.data || []).reduce((x, r) => x + Number(r.balance), 0);
  const docs = d.data || [];
  const inv = docs.filter((x) => x.kind === "invoice"), cr = docs.filter((x) => x.kind === "credit");
  el.innerHTML = `<div class="row"><h2 class="grow">החשבון שלי</h2><a href="#docs">לכל החשבוניות</a></div>
    <div class="cgrid">
      <div class="kpi"><div class="t">${bal > 0 ? "יתרה לתשלום" : bal < 0 ? "יתרת זכות" : "יתרה"}</div><div class="v ${bal > 0 ? "owe" : ""}">₪${money(Math.abs(bal))}</div></div>
      <div class="kpi"><div class="t">חשבוניות אחרונות</div><div class="v">${inv.length}</div></div>
      <div class="kpi"><div class="t">זיכויים אחרונים</div><div class="v">${cr.length}</div></div>
    </div>
    ${docs.length ? docs.map((x) => `<a class="mini" href="#doc/${x.id}"><span class="grow"><b>${KIND_HE[x.kind] || "מסמך"} ${esc(x.doc_no)}</b><span class="mut"> · ${dmy(x.doc_date)}</span></span><b dir="ltr" class="${x.kind === "credit" ? "cr" : ""}">${x.kind === "credit" ? "-" : ""}₪${money(x.total)}</b></a>`).join("") : `<div class="mut">עוד אין חשבוניות להצגה</div>`}`;
}


/* ---------- ניהול מבצעים (משרד) ---------- */
async function showPromos() {
  if (!isStaff()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>מבצעים</h1>
    <div class="card"><h2>מבצע חדש</h2>
      <div class="pform">
        <label>פריט<input id="pi" list="pil" placeholder="שם או מפתח"><datalist id="pil">${items.map((i) => `<option value="${esc(i.item_key)} · ${esc(i.name)}">`).join("")}</datalist></label>
        <label>סוג<select id="pk"><option value="week">מבצע השבוע</option><option value="month">מבצע החודש</option></select></label>
        <label>מחיר מבצע ליח' (₪)<input id="pp" inputmode="decimal"></label>
        <label>עד תאריך<input id="pe" type="date"></label>
        <label>ללקוח מסוים (לא חובה)<select id="pcu"><option value="">לכל הלקוחות</option>${customers.map((c) => `<option value="${esc(c.account)}">${esc(c.name)} · ${esc(c.account)}</option>`).join("")}</select></label>
        <label>הערה (לא חובה)<input id="pn" placeholder="למשל: 1+1, עד גמר המלאי"></label>
      </div><div id="pinfo" class="mut"></div>
      <button class="pri" id="padd">הוספת מבצע</button></div>
    <div class="card"><h2>מבצעים פעילים</h2><div id="plist"><div class="sk"><i></i><i></i><i></i></div></div></div>`;
  const endOf = (k) => { const d = new Date(); if (k === "month") { d.setMonth(d.getMonth() + 1, 0); } else { d.setDate(d.getDate() + (6 - d.getDay() + 7) % 7 || 7); } return d.toISOString().slice(0, 10); };
  $("#pe").value = endOf("week"); $("#pk").onchange = (e) => { $("#pe").value = endOf(e.target.value); };
  const pick = () => items.find((i) => i.item_key === $("#pi").value.split(" · ")[0].trim());
  $("#pi").oninput = () => { const i = pick(); $("#pinfo").textContent = i ? `מחיר רגיל: ₪${money(i.price)} ליח'` : ""; };
  $("#padd").onclick = async () => {
    const i = pick(), price = Number($("#pp").value);
    if (!i) return toast("בחרו פריט מהרשימה"); if (!(price >= 0) || $("#pp").value === "") return toast("הקלידו מחיר מבצע");
    const { error } = await sb.from("promos").insert({ item_key: i.item_key, kind: $("#pk").value, promo_price: price, end_date: $("#pe").value, customer_account: $("#pcu").value || null, note: $("#pn").value.trim() });
    if (error) return toast("השמירה נכשלה: " + error.message);
    toast("המבצע נוסף ✔"); $("#pi").value = ""; $("#pp").value = ""; $("#pn").value = ""; $("#pinfo").textContent = ""; await loadPromos(); list();
  };
  const list = async () => {
    const { data, error } = await sb.from("promos").select("*").eq("active", true).order("end_date");
    if (error) { $("#plist").innerHTML = `<div class="empty">הטבלה עוד לא קיימת – נסו שוב בעוד כמה דקות</div>`; return; }
    $("#plist").innerHTML = data.length ? `<table><thead><tr><th>פריט</th><th>סוג</th><th class="num">רגיל</th><th class="num">מבצע</th><th>עד</th><th>לקוח</th><th>הערה</th><th></th></tr></thead><tbody>${data.map((p) => { const i = items.find((x) => x.item_key === p.item_key); const c = customers.find((x) => x.account === p.customer_account); return `<tr><td>${esc(i?.name || p.item_key)}</td><td>${p.kind === "month" ? "החודש" : "השבוע"}</td><td class="num">${i ? money(i.price) : ""}</td><td class="num"><b>${money(p.promo_price)}</b></td><td>${dmy(p.end_date)}</td><td>${esc(c?.name || (p.customer_account ? p.customer_account : "כולם"))}</td><td>${esc(p.note)}</td><td><button data-del="${p.id}">הסרה</button></td></tr>`; }).join("")}</tbody></table>` : `<div class="empty">אין מבצעים פעילים</div>`;
  };
  $("#plist").onclick = async (e) => { const b = e.target.closest("[data-del]"); if (!b) return; await sb.from("promos").update({ active: false }).eq("id", b.dataset.del); await loadPromos(); list(); };
  list();
}


/* ---------- רווחיות לפי לקוח ולפי ספק (מנהל בלבד) ---------- */
async function showProfit() {
  if (me.role !== "admin") return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10), n0d = new Date();
  view.innerHTML = `<h1>רווחיות</h1><div class="row gtabs" id="pv"><button data-v="cust">לפי לקוח</button><button data-v="agent">לפי סוכן</button><button data-v="sup">לפי ספק</button></div>
    <div class="grid2"><label>לקוח<select id="pc"><option value="">כל הלקוחות</option></select></label><label>סוכן<select id="pa"><option value="">כל הסוכנים</option></select></label></div>
    <div class="row"><select id="pq" style="max-width:190px"><option value="m">החודש</option><option value="pm">חודש קודם</option><option value="y">השנה</option><option value="all">כל הנתונים</option><option value="c">טווח חופשי</option></select>
      <label class="inl">מתאריך <input type="date" id="pf"></label><label class="inl">עד <input type="date" id="pt"></label></div>
    <div id="pk" class="cgrid k2"></div><div id="pw" class="mut"></div><div class="card" id="pr"></div>`;
  let rows = [], info = {}, mode = "agent", open = new Set(), seq = 0, first = true;
  const agents = Object.fromEntries(((await sb.from("agents").select("agent_no,name")).data || []).map((a) => [a.agent_no, a.name])); if (!$("#pa")) return;
  const ag = (n) => (n ? agents[n] || "סוכן " + n : "בלי סוכן"), cn = (a) => customers.find((c) => c.account === a)?.name || a;
  const w0 = (v) => Math.round(v).toLocaleString("he-IL"), range = (a, b) => { $("#pf").value = iso(a); $("#pt").value = iso(b); }, pcp = (p, s) => (s ? (p / s * 100).toFixed(1) + "%" : "—");
  const load = async () => { const my = ++seq; $("#pr").innerHTML = `<div class="sk"><i></i><i></i><i></i><i></i></div>`;
    let d; try { d = await rpc("profit_report", { p_from: $("#pf").value, p_to: $("#pt").value }); } catch (e) { if (my === seq && $("#pr")) $("#pr").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; }
    if (my !== seq || !$("#pr")) return;
    if (first && !d.rows.length && d.last) { first = false; const l = new Date(d.last + "T12:00"); range(new Date(l.getFullYear(), l.getMonth(), 1), l); $("#pq").value = "c"; return load(); } // בתחילת חודש עוד אין נתונים: פותחים על האחרונים שיש
    first = false; info = d; rows = d.rows.map(([a, g, s, sales, known, cost]) => ({ a, g, s, sales, known, cost }));
    const keep = $("#pa").value, nos = [...new Set(rows.map((r) => r.g))].sort((x, y) => x - y); $("#pa").innerHTML = `<option value="">כל הסוכנים</option>${nos.map((n) => `<option value="${n}">${esc(ag(n))}</option>`).join("")}`; if (nos.includes(Number(keep)) && keep !== "") $("#pa").value = keep; draw(); };
  const sum = (a) => a.reduce((o, r) => { o.sales += r.sales; o.known += r.known; o.cost += r.cost; return o; }, { sales: 0, known: 0, cost: 0 });
  const grp = (a, f) => { const m = new Map(); for (const r of a) { const k = f(r); m.has(k) ? m.get(k).push(r) : m.set(k, [r]); } return [...m].map(([k, x]) => ({ k, x, ...sum(x) })).sort((p, q) => q.sales - p.sales); };
  const NAME = { cust: cn, agent: ag, sup: (x) => x }, KEY = { cust: (r) => r.a, agent: (r) => r.g, sup: (r) => r.s }, DRILL = { agent: ["agent", "cust", "sup"], cust: ["cust", "sup"], sup: ["sup", "cust"] };
  const draw = () => {
    const c = $("#pc").value, g = $("#pa").value, rs = rows.filter((r) => (!c || r.a === c) && (g === "" || String(r.g) === g)), t = sum(rs), p = t.known - t.cost; view.querySelectorAll("[data-v]").forEach((b) => b.classList.toggle("on", b.dataset.v === mode));
    $("#pk").innerHTML = [["מכירות לפני מע\"מ", "₪" + w0(t.sales)], ["רווח גולמי", "₪" + w0(p)], ["אחוז רווח", pcp(p, t.known)], ["חסר ל-25%", "₪" + w0(Math.max(0, t.known * 0.25 - p))]].map(([a, b]) => `<div class="kpi"><div class="t">${a}</div><div class="v">${b}</div></div>`).join("");
    $("#pw").textContent = [info.last ? `הנתונים במערכת: ${dmy(info.first)} עד ${dmy(info.last)}` : "", t.sales - t.known > 1 ? `מכירות של ₪${w0(t.sales - t.known)} בלי מחיר קנייה לא נכללו ברווח` : ""].filter(Boolean).join(" · ");
    const rec = (a, lv, path) => grp(a, KEY[DRILL[mode][lv]]).map((b) => { const id = path + "|" + b.k, more = lv < DRILL[mode].length - 1, q = b.known - b.cost, o = open.has(id);
      return `<tr class="${more ? "prow" : ""} lv${lv}" ${more ? `data-o="${esc(id)}"` : ""}><td style="padding-inline-start:${10 + lv * 16}px">${more ? (o ? "▲ " : "▼ ") : ""}<b>${esc(NAME[DRILL[mode][lv]](b.k))}</b></td><td class="num">${w0(b.sales)}</td><td class="num">${w0(q)}</td><td class="num ${b.known && q / b.known < 0.13 ? "neg" : ""}">${pcp(q, b.known)}</td><td class="num">${w0(Math.max(0, b.known * 0.25 - q))}</td></tr>${o && more ? rec(b.x, lv + 1, id) : ""}`; }).join("");
    $("#pr").innerHTML = rs.length ? `<table><thead><tr><th>${{ cust: "לקוח", agent: "סוכן", sup: "ספק" }[mode]}</th><th class="num">מכירות</th><th class="num">רווח</th><th class="num">% רווח</th><th class="num">חסר ל-25%</th></tr></thead><tbody>${rec(rs, 0, "")}</tbody></table>` : `<div class="empty">${c ? "ללקוח הזה אין מכירות בתאריכים האלה" : "אין מכירות בתאריכים האלה"}${info.last ? `. יש נתונים עד ${dmy(info.last)}` : ""}</div>`;
  };
  $("#pv").onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) { mode = b.dataset.v; open.clear(); draw(); } };
  $("#pr").onclick = (e) => { const r = e.target.closest("[data-o]"); if (!r) return; open.has(r.dataset.o) ? open.delete(r.dataset.o) : open.add(r.dataset.o); draw(); };
  custCombo($("#pc")); $("#pc").onchange = () => { if ($("#pc").value && mode === "agent") mode = "cust"; draw(); }; $("#pa").onchange = draw;
  $("#pf").onchange = $("#pt").onchange = () => { $("#pq").value = "c"; load(); };
  $("#pq").onchange = (e) => { const v = e.target.value, n = new Date(); if (v === "m") range(new Date(n.getFullYear(), n.getMonth(), 1), n); else if (v === "pm") range(new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0)); else if (v === "y") range(new Date(n.getFullYear(), 0, 1), n); else if (v === "all" && info.first) { $("#pf").value = info.first; $("#pt").value = info.last; } else return; load(); };
  range(new Date(n0d.getFullYear(), n0d.getMonth(), 1), n0d); load();
}

/* ---------- קבלות ---------- */
const RC_ST = { "ממתין לאישור": "wait", "מאושר": "ok", "נדחה": "bad", "נקלט": "done" };
async function showReceipts() {
  if (!(isStaff() || me.role === "agent" || me.role === "customer")) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  const canNew = isStaff() || me.role === "agent";
  view.innerHTML = `<div class="row"><h1 class="grow">${me.role === "customer" ? "הקבלות שלי" : "קבלות"}</h1>${canNew ? `<button class="pri" id="rnew">+ קבלה חדשה</button>` : ""}${isStaff() ? `<button id="rexp">ייצוא מאושרות לחשבשבת (CSV)</button>` : ""}</div>${rcTabs("#receipts")}
    <div id="rform"></div>
    <div class="row" style="margin:6px 0 10px"><select id="rst" style="max-width:200px"><option value="">כל הסטטוסים</option>${Object.keys(RC_ST).map((x) => `<option>${x}</option>`).join("")}</select><input id="rq" placeholder="חיפוש לקוח" style="max-width:260px"></div>
    <div class="card" id="rlist"><div class="sk"><i></i><i></i><i></i></div></div>`;
  let all = [];
  const load = async () => {
    const { data, error } = await sb.from("receipts").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) { $("#rlist").innerHTML = `<div class="empty">הקבלות עוד לא זמינות – נסו שוב בעוד כמה דקות</div>`; return; }
    all = data; draw();
  };
  const cname = (a) => customers.find((c) => c.account === a)?.name || a;
  const how = (r) => [r.cash > 0 ? `מזומן ₪${money(r.cash)}` : "", (r.checks || []).length ? `${r.checks.length} שיקים ₪${money(r.checks_total)}` : "", r.transfer_amount > 0 ? `העברה ₪${money(r.transfer_amount)}` : ""].filter(Boolean).join(" · ");
  const draw = () => { if (!$("#rst")) return;
    const st = $("#rst").value, w = $("#rq").value.trim(), hit = new Set(w ? custFind(w).map((c) => c.account) : []);
    const rs = all.filter((r) => (!st || r.status === st) && (!w || hit.has(r.account)));
    $("#rlist").innerHTML = rs.length ? `<table><thead><tr><th>#</th><th>תאריך</th><th>לקוח</th><th>אמצעי תשלום</th><th class="num">סה"כ</th><th>סטטוס</th><th>קבלה בחשבשבת</th>${canNew ? "<th></th>" : ""}</tr></thead><tbody>${rs.map((r) => `<tr><td>${r.id}</td><td>${dmy(r.receipt_date)}</td><td>${esc(cname(r.account))}</td><td>${esc(how(r))}</td><td class="num"><b>${money(r.total)}</b></td><td><span class="st ${RC_ST[r.status]}">${r.status}</span>${r.reject_reason ? `<div class="mut">${esc(r.reject_reason)}</div>` : ""}</td><td>${esc(r.hash_no || "")}</td>${canNew ? `<td class="nowrap">${isStaff() && r.status === "ממתין לאישור" ? `<button class="pri" data-ok="${r.id}">אישור</button> ${r.handover_id ? "" : `<button data-no="${r.id}">דחייה</button>`}` : isStaff() && r.status === "מאושר" ? `<button data-hn="${r.id}">נקלט – מספר קבלה</button>` : ""} ${r.status === "נדחה" ? "" : `<button data-snd="${r.id}">שליחה ללקוח</button>`} <button data-pr="${r.id}">הדפסה</button></td>` : ""}</tr>`).join("")}</tbody></table>` : `<div class="empty">אין קבלות</div>`;
  };
  $("#rst").onchange = draw; $("#rq").oninput = draw;
  $("#rlist").onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const upd = async (id, v) => { const { error } = await sb.from("receipts").update(v).eq("id", id); if (error) return toast("נכשל: " + error.message); toast("עודכן ✔"); load(); };
    if (b.dataset.ok) upd(b.dataset.ok, { status: "מאושר", approved_by_name: me.full_name || me.email, approved_at: new Date().toISOString() });
    if (b.dataset.no) { const why = prompt("סיבת הדחייה:"); if (why !== null) upd(b.dataset.no, { status: "נדחה", reject_reason: why, approved_by_name: me.full_name || me.email, approved_at: new Date().toISOString() }); }
    if (b.dataset.hn) { const n = prompt("מספר הקבלה שהופקה בחשבשבת:"); if (n) upd(b.dataset.hn, { status: "נקלט", hash_no: n.trim(), hash_at: new Date().toISOString() }); }
    if (b.dataset.pr) printReceipt(all.find((r) => r.id == b.dataset.pr));
    if (b.dataset.snd) sendReceipt(all.find((r) => r.id == b.dataset.snd));
  };
  if ($("#rexp")) $("#rexp").onclick = () => {
    const rs = all.filter((r) => r.status === "מאושר"); if (!rs.length) return toast("אין קבלות מאושרות לייצוא");
    const rows = [["מס' באתר", "תאריך", "חשבון לקוח", "שם לקוח", "סוג", "סכום", "מס' שיק/אסמכתא", "בנק", "סניף", "חשבון", "תאריך פירעון", "הערות"]];
    for (const r of rs) {
      if (r.cash > 0) rows.push([r.id, dmy(r.receipt_date), r.account, cname(r.account), "מזומן", r.cash, "", "", "", "", dmy(r.receipt_date), r.notes]);
      for (const c of r.checks || []) rows.push([r.id, dmy(r.receipt_date), r.account, cname(r.account), "שיק", c.amount, c.no, c.bank, c.branch, c.acct, c.due ? dmy(c.due) : "", r.notes]);
      if (r.transfer_amount > 0) rows.push([r.id, dmy(r.receipt_date), r.account, cname(r.account), "העברה", r.transfer_amount, r.transfer_ref, "", "", "", r.transfer_date ? dmy(r.transfer_date) : "", r.notes]);
    }
    const csv = "\ufeff" + rows.map((x) => x.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `קבלות לחשבשבת ${new Date().toLocaleDateString("he-IL").replace(/\./g, "-")}.csv`; a.click();
  };
  if ($("#rnew")) $("#rnew").onclick = () => receiptForm(load);
  load();
}
/* ---------- זיכויים ללקוחות: לא יוצא זיכוי בלי אישור מנהל ---------- */
const CR_ST = { "ממתין לאישור": "wait", "מאושר": "ok", "יצא": "done", "נדחה": "bad" }, CR_GOOD = "החזיר סחורה טובה", CR_WHY = [CR_GOOD, "פג תוקף", "סחורה פגומה", "חסר במשלוח", "טעות במחיר", "ביטול חשבונית", "אחר"];
const CR_RET = ["סחורה פגומה", "פג תוקף"]; // רק בהן האחוז של הספק חל. אותו כלל ב-credit_is_return
const crDest = (w) => (w === CR_GOOD ? "חזר למלאי" : CR_RET.includes(w) ? "להשמדה" : w === "הלקוח החזיר" ? "לא סומן" : "בלי סחורה"); // לאן הלכה הסחורה
const crAmt = (l) => l.amount ?? l.units * l.price, crLine = (l) => `${n0(l.units)} יח' × ₪${money(l.price)} = ₪${money(l.units * l.price)}${(l.pct ?? 100) < 100 ? `, זיכוי ${Number(l.pct)}% = <b>₪${money(crAmt(l))}</b>` : ""}`;
const crCust = (a) => customers.find((c) => c.account === a);
const crTabs = (on) => isStaff() ? `<div class="row gtabs">${[["#credits", "בקשות ואישורים"], ["#credits-report", "דוח זיכויים"]].map(([h, t]) => `<a class="${h === on ? "on" : ""}" href="${h}">${t}</a>`).join("")}</div>` : "";
async function refreshCredits() { const { count, error } = await sb.from("credit_requests").select("id", { count: "exact", head: true }).eq("status", "ממתין לאישור"), b = $("#crN"); if (b && !error) { b.hidden = !count; b.textContent = count || ""; } }
async function showCredits() {
  if (!(isStaff() || me.role === "agent")) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<div class="row"><h1 class="grow">זיכויים ללקוחות</h1>${me.role === "admin" ? `<a class="btn" href="#goods-rules">אחוז זיכוי לפי ספק</a>` : ""}<button class="pri" id="cnew">+ בקשת זיכוי</button></div>${crTabs("#credits")}<div id="cform"></div><div id="cl"><div class="sk"><i></i><i></i></div></div>`;
  let all = []; const load = async () => { const { data, error } = await sb.from("credit_requests").select("*").order("id", { ascending: false }).limit(400); if (!$("#cl")) return; if (error) { $("#cl").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(error.message)}</div>`; return; } all = data; draw(); if (isStaff()) refreshCredits(); };
  const month = Date.now() - 30 * 864e5;
  const card = (c) => { const more = all.filter((x) => x.account === c.account && x.id !== c.id && x.status !== "נדחה" && new Date(x.created_at) > month), dup = c.invoice_no && all.some((x) => x.id !== c.id && x.account === c.account && x.invoice_no === c.invoice_no && x.status !== "נדחה");
    return `<div class="card" data-c="${c.id}"><div class="row"><b class="grow">${esc(crCust(c.account)?.name || c.account)} · ₪${money(c.net)} לפני מע"מ</b><span class="st ${CR_ST[c.status]}">${c.status === "יצא" ? `יצא, זיכוי ${esc(c.credit_no)}` : c.status}</span></div>
      <div>${esc(c.reason)}${crDest(c.reason) === "בלי סחורה" ? "" : ` · <b>${crDest(c.reason)}</b>`}${c.full_credit ? " · זיכוי מלא באישור מנהל" : ""}${c.invoice_no ? ` · חשבונית ${esc(c.invoice_no)}` : ` · <span class="warntxt">בלי מספר חשבונית</span>`}${c.note ? ` · ${esc(c.note)}` : ""}</div>
      ${c.lines.map((l) => `<div class="mut">${esc(l.item_name)}: ${crLine(l)}${l.exp ? `, תוקף ${dmy(l.exp)}` : c.reason === CR_GOOD ? ", בלי תאריך תוקף" : ""}</div>${c.status === "ממתין לאישור" && l.co_pct < 100 && l.pct === 100 ? `<div class="warntxt">על סחורה פגומה או פגת תוקף של הספק הזה מזכים ${Number(l.co_pct)}%. כאן 100%, כי הסיבה היא "${esc(c.reason)}"</div>` : ""}${c.status === "ממתין לאישור" && l.pct && !l.item_key && CR_RET.includes(c.reason) ? `<div class="warntxt">הפריט לא נבחר מהקטלוג, ולכן חושב 100%</div>` : ""}`).join("")}
      <div class="mut">ביקש ${esc(c.created_by_name)}, ${dmy(ilDay(c.created_at))}${c.decided_by_name ? ` · ${c.status === "נדחה" ? "דחה" : "אישר"} ${esc(c.decided_by_name)}` : ""}</div>
      ${c.reject_reason ? `<div class="warntxt">נדחה: ${esc(c.reject_reason)}</div>` : ""}
      ${isStaff() && c.status === "ממתין לאישור" ? `${dup ? `<div class="warntxt">יש כבר זיכוי על אותה חשבונית</div>` : ""}${more.length ? `<div class="warntxt">ללקוח הזה עוד ${more.length === 1 ? "זיכוי אחד" : n0(more.length) + " זיכויים"} ב-30 הימים האחרונים, ₪${money(more.reduce((s, x) => s + Number(x.net), 0))}</div>` : ""}<div class="row"><button class="pri" data-act="approve">אישור הזיכוי</button>${c.lines.some((l) => (l.pct ?? 100) < 100) ? `<button data-act="approve_full">אישור בזיכוי מלא, ₪${money(c.lines.reduce((s, l) => s + Math.round(l.units * l.price * 100) / 100, 0))}</button>` : ""}<button data-act="reject">דחייה</button></div>` : ""}
      ${isStaff() && c.status === "מאושר" ? `${crDest(c.reason) === "בלי סחורה" ? "" : `<div class="card">בחשבשבת: ${crDest(c.reason) === "להשמדה" ? "הסחורה הולכת להשמדה, לא להחזיר אותה למלאי" : "הסחורה חוזרת למלאי"}</div>`}<div class="row"><button class="pri" data-act="issued">הזיכוי יצא בחשבשבת</button></div>` : ""}</div>`; };
  const draw = () => { $("#cl").innerHTML = [["ממתין לאישור", "מחכים לאישור מנהל"], ["מאושר", "אושרו, צריך להוציא בחשבשבת"], ["יצא", "יצאו"], ["נדחה", "נדחו"]].map(([t, h]) => { const a = all.filter((c) => c.status === t); return a.length ? `<h2>${h} (${a.length})</h2>${a.slice(0, t === "יצא" || t === "נדחה" ? 30 : 400).map(card).join("")}` : ""; }).join("") || `<div class="empty">אין זיכויים</div>`; };
  $("#cl").onclick = (e) => { const b = e.target.closest("[data-act]"); if (!b) return; const a = b.dataset.act; let t = ""; if (!a.startsWith("approve")) { t = prompt(a === "reject" ? "למה הזיכוי נדחה?" : "מספר הזיכוי בחשבשבת:"); if (!t?.trim()) return; } busy(b, async () => { await rpc("credit_step", { p_id: Number(b.closest("[data-c]").dataset.c), p_act: a, p_text: t }); toast(a.startsWith("approve") ? "הזיכוי אושר" : a === "reject" ? "הזיכוי נדחה" : "נרשם"); load(); }); };
  $("#cnew").onclick = () => creditForm(load); load();
}
function creditForm(after) {
  const box = $("#cform"); if (box.querySelector("#cf")) { box.innerHTML = ""; return; } let ls = [], it = null, prices = {}, pcts = {};
  box.innerHTML = `<form class="card gform" id="cf"><h2>בקשת זיכוי</h2><div class="grid2"><label>לקוח<select id="cc" required><option value="">בחרו לקוח…</option>${customers.map((c) => `<option value="${esc(c.account)}">${esc(c.name)} · ${esc(c.account)}</option>`).join("")}</select></label><label>מספר חשבונית<input id="ci"></label><label>סיבה<select id="cw" required><option value="">בחרו סיבה…</option>${CR_WHY.map((w) => `<option>${w}</option>`).join("")}</select></label><label>פירוט<input id="cn"></label></div><div id="cls"></div><div id="cip"></div><div class="grid2"><label>יחידות<input id="cu" inputmode="decimal"></label><label>מחיר ליחידה לפני מע"מ<input id="cp" inputmode="decimal"></label></div><div id="cex" hidden><label class="grow">תוקף על המוצר<input id="ce" type="date"></label><label><input id="cne" type="checkbox" style="width:auto"> אין תוקף על המוצר</label></div><button type="button" id="cadd">הוספת פריט</button><div class="row" style="margin-top:10px"><button class="pri" id="csend">שליחה לאישור מנהל</button></div></form>`;
  const pick = itemPicker($("#cip"), (i) => { it = i; if (i) $("#cp").value = prices[i.item_key] ?? (Number(i.price) || ""); });
  $("#cc").onchange = async () => { prices = {}; const a = $("#cc").value; if (!a) return; try { const d = await loadAll("customer_prices", "item_key,price", (q) => q.eq("customer_account", a).order("item_key")); if ($("#cc")?.value === a) { prices = Object.fromEntries(d.map((x) => [x.item_key, Number(x.price)])); if (it) $("#cp").value = prices[it.item_key] ?? $("#cp").value; } } catch { toast("המחירון של הלקוח לא נטען, לבדוק את המחיר"); } };
  // האחוז שנקבע לספק, להצגה. החישוב הקובע נעשה בשרת
  rpc("return_pcts").then((d) => { pcts = d || {}; if ($("#cls")) draw(); }).catch(() => toast("אחוזי הזיכוי לא נטענו. הסכום הסופי יחושב בשליחה"));
  const calc = (l) => { const pct = CR_RET.includes($("#cw").value) && l.item_key ? Number(pcts[l.item_key] ?? 100) : 100; return { ...l, pct, amount: Math.round(l.units * l.price * pct + 1e-6) / 100 }; };
  const draw = () => { $("#cls").innerHTML = ls.map(calc).map((l, n) => `<div class="row poli"><span class="grow">${esc(l.item_name)}<div class="mut">${crLine(l)}${l.exp ? `, תוקף ${dmy(l.exp)}` : ""}</div></span><b>₪${money(l.amount)}</b><button type="button" data-rm="${n}">הסרה</button></div>`).join("") + (ls.length ? `<b>סה"כ לזיכוי ₪${money(ls.map(calc).reduce((s, l) => s + l.amount, 0))} לפני מע"מ</b>` : ""); };
  $("#cls").onclick = (e) => { const b = e.target.closest("[data-rm]"); if (b) { ls.splice(b.dataset.rm, 1); draw(); } };
  const add = () => { const u = numIn($("#cu").value), p = numIn($("#cp").value); if (!pick.input.value.trim()) throw new Error("צריך לבחור פריט"); if (!(u > 0) || !(p > 0)) throw new Error("צריך לרשום כמות ומחיר"); const good = $("#cw").value === CR_GOOD, exp = good ? $("#ce").value : ""; if (good && !exp && !$("#cne").checked) throw new Error("בסחורה טובה צריך לרשום תוקף, או לסמן שאין"); if (exp && exp < ilDay(new Date())) throw new Error("התוקף עבר. הסיבה צריכה להיות פג תוקף"); ls.push({ item_key: it?.item_key || "", exp, no_exp: good && !exp, item_name: pick.input.value.trim(), units: u, price: p }); it = null; pick.input.value = $("#cu").value = $("#cp").value = $("#ce").value = ""; $("#cne").checked = false; draw(); };
  $("#cw").onchange = () => { const good = $("#cw").value === CR_GOOD; $("#cex").hidden = !good; if (good && ls.some((l) => !l.exp && !l.no_exp)) { ls = []; toast("בסחורה טובה צריך תוקף לכל פריט. נא להוסיף את הפריטים שוב"); } draw(); };
  $("#cadd").onclick = () => { try { add(); } catch (e) { rpcErr(e); } };
  $("#cf").onsubmit = (e) => { e.preventDefault(); busy($("#csend"), async () => { if (pick.input.value.trim()) add(); await rpc("credit_ask", { p: { account: $("#cc").value, invoice_no: $("#ci").value, reason: $("#cw").value, note: $("#cn").value, lines: ls } }); toast("הבקשה נשלחה לאישור מנהל"); box.innerHTML = ""; after(); }); };
}
async function showCreditReport() { // דוח יומי וחודשי
  if (!isStaff()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null; const today = ilDay(new Date()); let mode = "day";
  view.innerHTML = `<h1>דוח זיכויים</h1>${crTabs("#credits-report")}<div class="row noprint"><button class="crm on" data-m="day">יומי</button><button class="crm" data-m="month">חודשי</button><input type="date" id="cd" value="${today}" max="${today}" style="max-width:180px"><button id="cwa">שליחה בוואטסאפ</button><button id="cpr">הדפסה</button></div><div id="crep"></div>`;
  let txt = "", seq = 0; const agents = Object.fromEntries(((await sb.from("agents").select("agent_no,name")).data || []).map((a) => [a.agent_no, a.name])); if (!$("#crep")) return;
  const load = async () => {
    const my = ++seq, d = $("#cd").value || today, m = mode === "month", from = m ? d.slice(0, 8) + "01" : d, to = m ? new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).toISOString().slice(0, 10) : d; $("#crep").innerHTML = `<div class="sk"><i></i><i></i></div>`;
    let rq, hs; try { // יום בישראל: מושכים יום לכל צד ומסננים לפי התאריך המקומי
      const lo = new Date(new Date(from) - 864e5).toISOString(), hi = new Date(+new Date(to) + 2 * 864e5).toISOString();
      [rq, hs] = await Promise.all([loadAll("credit_requests", "*", (q) => q.gte("created_at", lo).lt("created_at", hi).order("id")), loadAll("customer_docs", "id,account,doc_no,doc_date,net,total", (q) => q.eq("kind", "credit").gte("doc_date", from).lte("doc_date", to).order("id"))]);
      if (hs.length) { const { data, error } = await sb.from("credit_requests").select("credit_no").in("credit_no", hs.map((x) => x.doc_no)); if (error) throw error; const ok = new Set(data.map((x) => x.credit_no)); hs = hs.filter((x) => !ok.has(x.doc_no)); }
    } catch (e) { if (my === seq && $("#crep")) $("#crep").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; } if (my !== seq || !$("#crep")) return;
    rq = rq.filter((c) => { const x = ilDay(c.created_at); return x >= from && x <= to; });
    const live = rq.filter((c) => c.status !== "נדחה"), sum = (a) => a.reduce((s, c) => s + Number(c.net), 0), by = (f) => Object.entries(live.reduce((o, c) => { const k = f(c); (o[k] ||= []).push(c); return o; }, {})).sort((a, b) => sum(b[1]) - sum(a[1])), name = (c) => crCust(c.account)?.name || c.account, ag = (c) => { const n = crCust(c.account)?.agent_no; return n == null ? "בלי סוכן" : agents[n] || "סוכן " + n; };
    const title = m ? `חודש ${from.slice(5, 7)}/${from.slice(0, 4)}` : dmy(d), tbl = (t, f) => { const a = by(f); return a.length ? `<h2>${t}</h2><table><thead><tr><th></th><th class="num">זיכויים</th><th class="num">סכום לפני מע"מ</th></tr></thead><tbody>${a.map(([k, x]) => `<tr><td>${esc(k)}</td><td class="n">${x.length}</td><td class="n">₪${money(sum(x))}</td></tr>`).join("")}</tbody></table>` : ""; };
    const cnt = (s) => rq.filter((c) => c.status === s);
    $("#crep").innerHTML = `<h2>${title}</h2><div class="crk">${[["סך הזיכויים", `₪${money(sum(live))}`], ["מחכים לאישור", cnt("ממתין לאישור").length], ["אושרו ולא יצאו", cnt("מאושר").length], ["יצאו", cnt("יצא").length], ["נדחו", cnt("נדחה").length]].map(([t, v]) => `<div class="kpi"><div class="t">${t}</div><div class="v">${v}</div></div>`).join("")}</div>
      ${hs.length ? `<div class="card"><h2 class="warntxt">יצאו בחשבשבת בלי אישור באפליקציה (${hs.length})</h2>${hs.map((x) => `<div>${esc(name(x))} · זיכוי ${esc(x.doc_no)} · ${dmy(x.doc_date)} · ₪${money(x.net ?? x.total)}${x.net == null ? ' כולל מע"מ' : ""}</div>`).join("")}</div>` : ""}
      ${tbl("לאן הלכה הסחורה", (c) => crDest(c.reason))}${tbl("לפי סוכן", ag)}${tbl("לפי לקוח", name)}${tbl("לפי סיבה", (c) => c.reason)}${rq.length ? `<h2>הפירוט</h2><table><thead><tr><th>תאריך</th><th>לקוח</th><th>חשבונית</th><th>סיבה</th><th>פריטים</th><th class="num">סכום</th><th>מצב</th></tr></thead><tbody>${rq.map((c) => `<tr><td>${dmy(ilDay(c.created_at))}</td><td>${esc(name(c))}</td><td>${esc(c.invoice_no)}</td><td>${esc(c.reason)}</td><td>${c.lines.map((l) => esc(l.item_name) + " × " + n0(l.units) + ((l.pct ?? 100) < 100 ? ` (${Number(l.pct)}%)` : "")).join("<br>")}</td><td class="n">₪${money(c.net)}</td><td>${c.status}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">אין זיכויים ${m ? "בחודש הזה" : "ביום הזה"}</div>`}`;
    txt = [`דוח זיכויים ${title}`, `סה"כ ₪${money(sum(live))} לפני מע"מ, ${live.length} זיכויים`, `מחכים לאישור: ${cnt("ממתין לאישור").length}, אושרו ולא יצאו: ${cnt("מאושר").length}, יצאו: ${cnt("יצא").length}, נדחו: ${cnt("נדחה").length}`, ...by((c) => crDest(c.reason)).map(([k, x]) => `${k}: ₪${money(sum(x))}`), ...(hs.length ? [`יצאו בלי אישור: ${hs.length}`] : []), ...(m ? by(name).slice(0, 15).map(([k, x]) => `- ${k}: ₪${money(sum(x))}`) : rq.map((c) => `- ${name(c)}: ₪${money(c.net)}, ${c.reason}, ${c.status}`))].join("\n");
  };
  view.onclick = (e) => { const b = e.target.closest("[data-m]"); if (!b) return; mode = b.dataset.m; view.querySelectorAll("[data-m]").forEach((x) => x.classList.toggle("on", x === b)); load(); };
  $("#cd").onchange = load; $("#cwa").onclick = () => txt && window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, "_blank", "noopener"); $("#cpr").onclick = () => window.print(); load();
}
/* קבלה זמנית: מצלמים את השיק ורושמים רק סכום ותאריך. שאר הפרטים נקראים מהצילום במשרד */
function receiptForm(after) {
  const box = $("#rform"); if (box.innerHTML) { box.innerHTML = ""; return; }
  const today = ilDay(new Date()); let chk = [];
  box.innerHTML = `<div class="card"><h2>קבלה חדשה</h2>${webviewNote()}
    <div class="pform">
      <label>לקוח<select id="rc"><option value="">בחרו לקוח…</option>${customers.map((c) => `<option value="${esc(c.account)}">${esc(c.name)} · ${esc(c.account)}${c.city ? " · " + esc(c.city) : ""}</option>`).join("")}</select></label>
      <label>תאריך<input type="date" id="rd" value="${today}"></label>
      <label>מזומן (₪)<input id="rcash" inputmode="decimal" placeholder="0"></label>
    </div>
    <h3 style="margin:8px 0">שיקים</h3><div id="rchk"></div>
    <div class="row">${camBtn("rcam", "צילום שיק")}<button type="button" id="raddc">שיק בלי צילום</button></div>
    <details style="margin-top:10px"><summary>העברה בנקאית</summary><div class="pform"><label>סכום (₪)<input id="rtr" inputmode="decimal" placeholder="0"></label><label>אסמכתה<input id="rtref"></label><label>תאריך<input type="date" id="rtd"></label></div></details>
    <label style="display:block;margin-top:10px">הערות<input id="rn"></label>
    <div class="row" style="margin-top:12px"><div class="grow" style="font-size:18px">סה"כ: <b id="rtot">₪0.00</b></div><button class="pri" id="rsave">שמירת הקבלה</button><button id="rcancel">ביטול</button></div></div>`;
  const tot = () => { const t = numIn($("#rcash").value || 0) + numIn($("#rtr").value || 0) + chk.reduce((x, c) => x + (numIn(c.amount) || 0), 0); $("#rtot").textContent = "₪" + money(t || 0); return t; };
  const draw = () => { $("#rchk").innerHTML = chk.map((c, i) => `<div class="chkc" data-i="${i}">${c.photo ? photoBox([c.photo]) : ""}<label>סכום<input data-c="amount" inputmode="decimal" value="${esc(c.amount)}"></label><label>תאריך פירעון<input type="date" data-c="due" value="${esc(c.due)}"></label>${c.photo ? "" : [["no", "מספר שיק"], ["bank", "בנק"], ["branch", "סניף"], ["acct", "חשבון"]].map(([k, t]) => `<label>${t}<input data-c="${k}" inputmode="numeric" value="${esc(c[k])}"></label>`).join("")}<button type="button" data-rm>הסרה</button></div>`).join(""); fillPhotos($("#rchk"), "checks"); tot(); };
  const blank = (photo = "") => ({ no: "", bank: "", branch: "", acct: "", due: "", amount: "", photo });
  box.oninput = (e) => { const k = e.target.dataset?.c; if (k) chk[e.target.closest("[data-i]").dataset.i][k] = e.target.value.trim(); tot(); };
  $("#raddc").onclick = () => { chk.push(blank()); draw(); };
  $("#rcam").onchange = async (e) => { const fl = [...e.target.files]; e.target.value = ""; if (!fl.length) return; try { toast("מעלה..."); const ps = await uploadPhotos(me.id, fl, "checks"); if (!$("#rchk")) return; chk.push(...ps.map(blank)); draw(); } catch (x) { rpcErr(x); } };
  $("#rchk").onclick = (e) => { const b = e.target.closest("[data-rm]"); if (b) { chk.splice(b.closest("[data-i]").dataset.i, 1); draw(); } };
  custCombo($("#rc"));
  $("#rcancel").onclick = () => { box.innerHTML = ""; };
  $("#rsave").onclick = (e) => busy(e.target, async () => {
    const acc = $("#rc").value, cash = numIn($("#rcash").value || 0), tr = numIn($("#rtr").value || 0), ch = chk.map((c) => ({ ...c, amount: numIn(c.amount) }));
    if (!acc) throw new Error("בחרו לקוח"); if (!(cash >= 0) || !(tr >= 0)) throw new Error("הסכום לא תקין");
    if (ch.some((c) => !(c.amount > 0) || !c.due)) throw new Error("בכל שיק צריך סכום ותאריך פירעון");
    if (ch.some((c) => !c.photo && !c.no)) throw new Error("צריך לצלם את השיק או לרשום את המספר שלו");
    const sum = ch.reduce((x, c) => x + c.amount, 0), t = cash + tr + sum; if (!(t > 0)) throw new Error("הקלידו סכום");
    if (tr > 0 && !$("#rtref").value.trim()) throw new Error("הקלידו אסמכתת העברה");
    const c = customers.find((x) => x.account === acc);
    const { data, error } = await sb.from("receipts").insert({ account: acc, agent_no: c?.agent_no ?? me.agent_no ?? null, created_by_name: me.full_name || me.email, receipt_date: $("#rd").value, cash, transfer_amount: tr, transfer_ref: $("#rtref").value.trim(), transfer_date: $("#rtd").value || null, checks: ch, checks_total: sum, total: t, notes: $("#rn").value.trim() }).select().single();
    if (error) throw new Error("השמירה נכשלה: " + error.message);
    box.innerHTML = ""; toast("הקבלה נשמרה"); after(); sendReceipt(data);
  });
}
/* שליחה ללקוח: נפתח וואטסאפ או מייל עם הנוסח, והסוכן לוחץ שליחה */
function receiptText(r) {
  const c = customers.find((x) => x.account === r.account);
  return [r.hash_no ? `קבלה מס' ${r.hash_no}` : `קבלה זמנית מס' ${r.id}`, `עינבר שיווק והפצה בע"מ`, `התקבל מ: ${c?.name || r.account}`, `תאריך: ${dmy(r.receipt_date)}`,
    ...(r.cash > 0 ? [`מזומן: ₪${money(r.cash)}`] : []), ...(r.checks || []).map((k) => `שיק${k.no ? " " + k.no : ""} לתאריך ${dmy(k.due)}: ₪${money(k.amount)}`), ...(r.transfer_amount > 0 ? [`העברה בנקאית: ₪${money(r.transfer_amount)}`] : []),
    `סה"כ: ₪${money(r.total)}`, ...(r.hash_no ? [] : ["זו קבלה זמנית. הקבלה הרשמית תישלח מהמשרד."])].join("\n");
}
async function sendReceipt(r) {
  const c = customers.find((x) => x.account === r.account), txt = receiptText(r), mob = ((c?.phone || "").replace(/[-\s]/g, "").match(/(?:\+?972|0)5\d{8}/) || [""])[0];
  const box = $("#rform"); if (!box) return; box.oninput = null;
  box.innerHTML = `<div class="card"><h2>שליחת הקבלה ל${esc(c?.name || r.account)}</h2><pre class="rtxt">${esc(txt)}</pre><div class="pform"><label>נייד<input id="spn" inputmode="tel" value="${esc(mob)}"></label><label>מייל<input id="sem" type="email" dir="ltr"></label></div>
    <div class="row"><button class="pri" id="swa">שליחה בוואטסאפ</button><button id="sml">שליחה במייל</button><button id="scl">סגירה</button></div></div>`;
  box.scrollIntoView({ block: "start" });
  $("#swa").onclick = () => waOpen($("#spn").value, txt);
  $("#sml").onclick = () => { if (!$("#sem").value.trim()) return toast("צריך לרשום מייל"); location.href = `mailto:${encodeURIComponent($("#sem").value.trim())}?subject=${encodeURIComponent(txt.split("\n")[0] + " - עינבר")}&body=${encodeURIComponent(txt.replace(/\n/g, "\r\n"))}`; };
  $("#scl").onclick = () => { box.innerHTML = ""; };
  const { data } = await sb.from("customers").select("email").eq("account", r.account).maybeSingle(); if (data?.email && $("#sem") && !$("#sem").value) $("#sem").value = data.email;
}
/* ---------- הכסף: אצל כל סוכן, ספירה במשרד, קבלה רשמית, בנק ---------- */
const chks = (n) => (Number(n) === 1 ? "שיק אחד" : `${n0(n)} שיקים`);
const rcTabs = (on) => isStaff() || me.role === "agent" ? `<div class="row gtabs">${[["#receipts", "קבלות"], ["#receipts-money", me.role === "agent" ? "הכסף שאצלי" : "כסף אצל סוכנים"]].map(([h, t]) => `<a class="${h === on ? "on" : ""}" href="${h}">${t}</a>`).join("")}</div>` : "";
async function showMoney() {
  if (!(isStaff() || me.role === "agent")) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>${me.role === "agent" ? "הכסף שאצלי" : "כסף אצל סוכנים"}</h1>${rcTabs("#receipts-money")}<div id="mon"><div class="sk"><i></i><i></i></div></div>`;
  const nm = (a) => customers.find((c) => c.account === a)?.name || a, sm = (a, f) => a.reduce((s, r) => s + Number(f(r)), 0), nc = (a) => sm(a, (r) => r.checks.length);
  const line = (r) => `<div class="row poli"><span class="grow">${esc(nm(r.account))} · ${dmy(r.receipt_date)}<div class="mut">${[r.cash > 0 ? `מזומן ₪${money(r.cash)}` : "", ...r.checks.map((k) => `שיק לתאריך ${dmy(k.due)} ₪${money(k.amount)}`)].filter(Boolean).join(" · ")}</div></span>${photoBox(r.checks.map((k) => k.photo).filter(Boolean))}</div>`;
  const kpis = (c, n, k) => `<div class="crk">${[["מזומן", `₪${money(c)}`], ["שיקים", n0(n)], ["סכום השיקים", `₪${money(k)}`], ["סך הכול", `₪${money(Number(c) + Number(k))}`]].map(([t, v]) => `<div class="kpi"><div class="t">${t}</div><div class="v">${v}</div></div>`).join("")}</div>`;
  let rs = [], hs = [], ds = [];
  const load = async () => {
    try {
      [rs, hs, ds] = await Promise.all([loadAll("receipts", "*", (q) => q.eq("before_tracking", false).not("holder", "is", null).neq("status", "נדחה").is("deposit_id", null).order("id")), sb.from("cash_handovers").select("*").order("id", { ascending: false }).limit(100).then((x) => { if (x.error) throw x.error; return x.data; }), isStaff() ? sb.from("bank_deposits").select("*").order("id", { ascending: false }).limit(20).then((x) => { if (x.error) throw x.error; return x.data; }) : []]);
    } catch (e) { if ($("#mon")) $("#mon").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; }
    if ($("#mon")) draw();
  };
  const draw = () => {
    const open = rs.filter((r) => !r.handover_id), by = Object.entries(open.reduce((o, r) => { (o[r.holder] ||= []).push(r); return o; }, {})).sort((a, b) => sm(b[1], (r) => r.cash) + sm(b[1], (r) => r.checks_total) - sm(a[1], (r) => r.cash) - sm(a[1], (r) => r.checks_total));
    const wait = hs.filter((h) => !h.received_at), hist = hs.filter((h) => h.received_at).slice(0, 20), H = new Map(hs.map((h) => [h.id, h]));
    if (me.role === "agent") {
      const my = open.filter((r) => r.holder === me.id), w = wait.filter((h) => h.holder === me.id);
      $("#mon").innerHTML = kpis(sm(my, (r) => r.cash), nc(my), sm(my, (r) => r.checks_total)) + (my.length ? `<div class="card">${my.map(line).join("")}<div class="row" style="margin-top:10px"><button class="pri" data-rep="${me.id}">הגעתי למשרד, שליחת הדוח</button></div></div>` : `<div class="empty">אין אצלך כסף למסירה</div>`)
        + w.map((h) => `<div class="card">דוח ${h.id} נשלח למשרד, ${dmy(ilDay(h.created_at))} · ₪${money(Number(h.exp_cash) + Number(h.exp_checks))}<div class="mut">מחכה לספירה במשרד</div></div>`).join("") + (hist.length ? `<h2>דוחות קודמים</h2>${hist.filter((h) => h.holder === me.id).map(hrow).join("")}` : "");
    } else {
      const inOff = rs.filter((r) => r.handover_id && (H.get(r.handover_id)?.received_at || !H.has(r.handover_id))), toHash = inOff.filter((r) => r.status === "מאושר"), toBank = inOff.filter((r) => r.status === "נקלט");
      $("#mon").innerHTML = `<div class="row noprint"><button id="mwa">שליחת הדוח בוואטסאפ</button><button id="mpr">הדפסה</button></div><h2>אצל הסוכנים עכשיו</h2>
        ${by.length ? `<table><thead><tr><th>סוכן</th><th class="num">מזומן</th><th class="num">שיקים</th><th class="num">סכום השיקים</th><th class="num">סך הכול</th><th>הקבלה הישנה ביותר</th></tr></thead><tbody>${by.map(([, a]) => `<tr><td><b>${esc(a[0].holder_name)}</b></td><td class="n">₪${money(sm(a, (r) => r.cash))}</td><td class="n">${nc(a)}</td><td class="n">₪${money(sm(a, (r) => r.checks_total))}</td><td class="n"><b>₪${money(sm(a, (r) => r.cash) + sm(a, (r) => r.checks_total))}</b></td><td>${dmy(a.map((r) => r.receipt_date).sort()[0])}</td></tr>`).join("")}</tbody><tfoot><tr><td><b>סך הכול</b></td><td class="n">₪${money(sm(open, (r) => r.cash))}</td><td class="n">${nc(open)}</td><td class="n">₪${money(sm(open, (r) => r.checks_total))}</td><td class="n"><b>₪${money(sm(open, (r) => r.cash) + sm(open, (r) => r.checks_total))}</b></td><td></td></tr></tfoot></table>
          ${by.map(([h, a]) => `<details class="card noprint"><summary>${esc(a[0].holder_name)}: פירוט</summary>${a.map(line).join("")}<div class="row" style="margin-top:8px"><button data-rep="${h}">הכסף הגיע למשרד בלי דוח</button></div></details>`).join("")}` : `<div class="empty">אין כסף אצל סוכנים</div>`}
        ${wait.length ? `<h2>הגיעו למשרד, צריך לספור (${wait.length})</h2>${wait.map((h) => `<form class="card" data-cnt="${h.id}"><b>${esc(h.holder_name)} · דוח ${h.id} · ${dmy(ilDay(h.created_at))}</b>${kpis(h.exp_cash, h.exp_checks_n, h.exp_checks)}<details><summary>הקבלות בדוח</summary>${rs.filter((r) => r.handover_id === h.id).map(line).join("")}</details>
          <div class="pform"><label>מזומן שנספר (₪)<input name="c" inputmode="decimal" required></label><label>כמה שיקים<input name="n" inputmode="numeric" required></label><label>סכום השיקים (₪)<input name="k" inputmode="decimal" required></label><label>אם יש הפרש, למה<input name="t"></label></div><div class="warntxt" data-diff></div><div class="row"><button class="pri">הכסף נספר והתקבל</button><button type="button" data-back="${h.id}">החזרת הדוח לסוכן</button></div></form>`).join("")}` : ""}
        ${toHash.length ? `<h2>להפיק קבלה בחשבשבת (${toHash.length})</h2>${toHash.map((r) => `<div class="card" data-r="${r.id}"><div class="row"><b class="grow">${esc(nm(r.account))} · ₪${money(r.total)}</b><span class="mut">${esc(r.holder_name)}, ${dmy(r.receipt_date)}</span></div>${r.cash > 0 ? `<div>מזומן ₪${money(r.cash)}</div>` : ""}${r.checks.map((k, i) => `<div class="chkc" data-k="${i}">${k.photo ? photoBox([k.photo]) : ""}<div>₪${money(k.amount)}<div class="mut">לתאריך ${dmy(k.due)}</div></div>${[["no", "מספר שיק"], ["bank", "בנק"], ["branch", "סניף"], ["acct", "חשבון"]].map(([f, t]) => `<label>${t}<input data-f="${f}" inputmode="numeric" value="${esc(k[f] || "")}"></label>`).join("")}</div>`).join("")}
          <div class="row">${r.checks.length ? `<button data-sv="${r.id}">שמירת פרטי השיקים</button>` : ""}<button class="pri" data-hn="${r.id}">הקבלה הופקה</button></div></div>`).join("")}` : ""}
        ${toBank.length ? `<h2>מוכן לבנק (${toBank.length})</h2><form class="card" id="bk">${kpis(sm(toBank, (r) => r.cash), nc(toBank), sm(toBank, (r) => r.checks_total))}${toBank.map((r) => `<label class="ck"><input type="checkbox" value="${r.id}" checked>${esc(nm(r.account))} · קבלה ${esc(r.hash_no)} · ₪${money(Number(r.cash) + Number(r.checks_total))}</label>`).join("")}<div class="pform"><label>תאריך הפקדה<input type="date" name="d" value="${ilDay(new Date())}" required></label><label>מזומן שהופקד בפועל (₪)<input name="c" inputmode="decimal" required></label><label>אסמכתה<input name="f"></label></div><div class="row"><b class="grow" id="bks"></b><button class="pri">הופקד בבנק</button></div></form>` : ""}
        ${hist.length ? `<h2>דוחות שהתקבלו</h2>${hist.map(hrow).join("")}` : ""}
        ${ds.length ? `<h2>הפקדות אחרונות</h2>${ds.map((d) => `<div class="card">${dmy(d.deposit_date)} · מזומן ₪${money(d.cash)} · ${chks(d.checks_n)} ₪${money(d.checks)}${d.ref ? ` · אסמכתה ${esc(d.ref)}` : ""} · ${esc(d.created_by_name)}${Number(d.cash) !== Number(d.exp_cash) ? `<div class="warntxt">לפי הקבלות היה אמור להיות מזומן ₪${money(d.exp_cash)}</div>` : ""}</div>`).join("")}` : ""}`;
      $("#mpr").onclick = () => window.print();
      $("#mwa").onclick = () => waOpen("", [`כסף אצל סוכנים, ${dmy(ilDay(new Date()))}`, ...by.map(([, a]) => `${a[0].holder_name}: מזומן ₪${money(sm(a, (r) => r.cash))}, ${chks(nc(a))} ₪${money(sm(a, (r) => r.checks_total))}`), `סך הכול ₪${money(sm(open, (r) => r.cash) + sm(open, (r) => r.checks_total))}`].join("\n"));
      if ($("#bk")) { const picked = () => toBank.filter((r) => $("#bk").querySelector(`[value="${r.id}"]`).checked), s = () => { $("#bk").c.value = sm(picked(), (r) => r.cash) || 0; $("#bks").textContent = `להפקדה: מזומן ₪${money(sm(picked(), (r) => r.cash))}, ${chks(nc(picked()))} ₪${money(sm(picked(), (r) => r.checks_total))}`; }; s(); $("#bk").onchange = (e) => { if (e.target.type === "checkbox") s(); };
        $("#bk").onsubmit = (e) => { e.preventDefault(); const f = e.target; busy(f.querySelector("button.pri"), async () => { const ids = picked().map((r) => r.id); if (!ids.length) throw new Error("צריך לסמן קבלות"); const cash = numIn(f.c.value); if (!(cash >= 0) || cash === null) throw new Error("צריך לרשום כמה מזומן הופקד"); await rpc("receipts_deposit", { p_ids: ids, p_cash: cash, p_date: f.d.value, p_ref: f.f.value }); toast("ההפקדה נרשמה"); load(); }); }; }
      $("#mon").querySelectorAll("[data-cnt]").forEach((f) => { const h = H.get(Number(f.dataset.cnt)), v = () => [f.c, f.n, f.k].map((i) => (i.value.trim() === "" ? NaN : numIn(i.value)));
        f.oninput = () => { const [c, n, k] = v(), p = [[c - h.exp_cash, "במזומן ₪", money], [n - h.exp_checks_n, "בשיקים ", n0], [k - h.exp_checks, "בסכום השיקים ₪", money]].filter(([d]) => Math.abs(d) > 0.004); f.querySelector("[data-diff]").textContent = p.map(([d, t, m]) => `${d < 0 ? "חסר" : "יותר"} ${t}${m(Math.abs(d))}`).join(" · "); };
        f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector("button.pri"), async () => { const [c, n, k] = v(); if (!(c >= 0) || !Number.isInteger(n) || !(k >= 0)) throw new Error("צריך לרשום כמה התקבל"); await rpc("receipts_count", { p_id: h.id, p_cash: c, p_checks_n: n, p_checks: k, p_note: f.t.value }); toast("הכסף התקבל במשרד"); load(); }); }; });
    }
    fillPhotos($("#mon"), "checks");
  };
  const hrow = (h) => { const d = Number(h.got_cash) + Number(h.got_checks) - h.exp_cash - h.exp_checks, x = Math.abs(d) > 0.004 || h.got_checks_n !== h.exp_checks_n || h.got_cash !== h.exp_cash; return `<div class="card">${esc(h.holder_name)} · דוח ${h.id} · ${dmy(ilDay(h.received_at))} · מזומן ₪${money(h.got_cash)} · ${chks(h.got_checks_n)} ₪${money(h.got_checks)}<div class="mut">קיבל ${esc(h.received_by_name)}</div>${x ? `<div class="warntxt">לא תאם לדוח: היה אמור להיות מזומן ₪${money(h.exp_cash)}, ${chks(h.exp_checks_n)} ₪${money(h.exp_checks)}. ${esc(h.note)}</div>` : ""}</div>`; };
  $("#mon").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return; const card = b.closest("[data-r]"), r = card && rs.find((x) => x.id == card.dataset.r);
    const details = async () => { const ch = r.checks.map((k, i) => ({ ...k, ...Object.fromEntries([...card.querySelectorAll(`[data-k="${i}"] [data-f]`)].map((x) => [x.dataset.f, x.value.trim()])) })); if (JSON.stringify(ch) === JSON.stringify(r.checks)) return; const { error } = await sb.from("receipts").update({ checks: ch }).eq("id", r.id); if (error) throw error; r.checks = ch; };
    if (b.dataset.rep) { if (confirm(me.role === "agent" ? "לשלוח את הדוח למשרד? הסכום אצלך יתאפס." : "הכסף של הסוכן הגיע למשרד?")) busy(b, async () => { await rpc("receipts_report", { p_holder: b.dataset.rep }); toast(me.role === "agent" ? "הדוח נשלח למשרד" : "עכשיו סופרים את הכסף"); load(); }); }
    if (b.dataset.back && confirm("להחזיר את הדוח לסוכן?")) busy(b, async () => { await rpc("receipts_count", { p_id: Number(b.dataset.back), p_cash: null, p_checks_n: null, p_checks: null, p_back: true }); toast("הדוח חזר לסוכן"); load(); });
    if (b.dataset.sv) busy(b, async () => { await details(); toast("נשמר"); });
    if (b.dataset.hn) { const n = prompt("מספר הקבלה שהופקה בחשבשבת:"); if (n?.trim()) busy(b, async () => { await details(); const { error } = await sb.from("receipts").update({ status: "נקלט", hash_no: n.trim(), hash_at: new Date().toISOString() }).eq("id", r.id); if (error) throw error; toast("נרשם. עכשיו זה מוכן לבנק"); load(); }); }
  };
  load();
}
function printReceipt(r) {
  if (!r) return;
  const c = customers.find((x) => x.account === r.account);
  const w = printWin();
  if (!w) return toast("הדפדפן חסם חלון הדפסה");
  w.document.write(`<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>אישור תשלום ${r.id}</title><style>body{font-family:Heebo,Arial,sans-serif;max-width:720px;margin:30px auto;color:#0a2537}h1{margin:0}table{width:100%;border-collapse:collapse;margin-top:14px}td,th{border:1px solid #cbd5e1;padding:6px 8px;text-align:right}th{background:#f1f5f9}.tot{font-size:22px;margin-top:14px}.mut{color:#64748b}.box{border:2px solid #0a2537;padding:16px;border-radius:6px}</style></head><body><div class="box">
    <img src="${location.origin}${location.pathname.replace(/[^/]*$/, "")}logo.png?v=3" style="height:60px;float:left">
    <h1>${r.hash_no ? `קבלה מס' ${esc(r.hash_no)}` : "אישור קבלת תשלום (זמני)"}</h1>
    <div class="mut">עינבר שיווק והפצה בע"מ · מס' אישור באתר: ${r.id} · ${dmy(r.receipt_date)}</div>
    <p><b>התקבל מאת:</b> ${esc(c?.name || r.account)} (${esc(r.account)})</p>
    <table><thead><tr><th>אמצעי תשלום</th><th>פרטים</th><th>תאריך</th><th>סכום</th></tr></thead><tbody>
      ${r.cash > 0 ? `<tr><td>מזומן</td><td></td><td>${dmy(r.receipt_date)}</td><td>₪${money(r.cash)}</td></tr>` : ""}
      ${(r.checks || []).map((k) => `<tr><td>שיק</td><td>${[["מס'", k.no], ["בנק", k.bank], ["סניף", k.branch], ["ח-ן", k.acct]].filter(([, v]) => v).map(([t, v]) => `${t} ${esc(v)}`).join(" · ")}</td><td>${k.due ? dmy(k.due) : ""}</td><td>₪${money(k.amount)}</td></tr>`).join("")}
      ${r.transfer_amount > 0 ? `<tr><td>העברה בנקאית</td><td>אסמכתא ${esc(r.transfer_ref)}</td><td>${r.transfer_date ? dmy(r.transfer_date) : ""}</td><td>₪${money(r.transfer_amount)}</td></tr>` : ""}
    </tbody></table>
    <div class="tot">סה"כ התקבל: <b>₪${money(r.total)}</b></div>
    ${r.notes ? `<p>הערות: ${esc(r.notes)}</p>` : ""}
    <p class="mut">${r.hash_no ? "" : "מסמך זה אינו קבלה רשמית. קבלה רשמית תופק מהנהלת החשבונות ותישלח בהמשך."}</p>
    <p class="mut">התקבל ע"י: ${esc(r.created_by_name)}</p></div><script>onload=()=>print()<\/script></body></html>`);
  w.document.close();
}

/* ---------- חיפוש כללי: מוצרים, ספקים, לקוחות, הזמנות, חשבוניות ---------- */
function setupGlobalSearch() {
  const inp = $("#gs"); if (!inp) return;
  inp.placeholder = me.role === "customer" ? "חיפוש מוצר, חשבונית, הזמנה…" : me.role === "picker" ? "חיפוש הזמנה…" : "חיפוש מוצר, ספק, לקוח, הזמנה…";
  let box = $("#gsr"); if (!box) { box = document.createElement("div"); box.id = "gsr"; inp.parentNode.appendChild(box); }
  let tmr, seq = 0;
  const close = () => { box.hidden = true; };
  const go = (fn) => { close(); inp.value = ""; inp.blur(); fn(); };
  const run = async () => {
    const q = inp.value.trim(); const my = ++seq;
    if (q.length < 2) return close();
    const w = q.split(/\s+/);
    const has = (t) => w.every((x) => (t || "").includes(x));
    const groups = [];
    if (me.role !== "picker") {
      const it = items.filter((i) => has(i.name) || i.barcode === q || i.item_key === q || has(i.barcode)).slice(0, 6);
      if (it.length) groups.push(["מוצרים", it.map((i) => ({ t: i.name, s: `₪${money(priceOf(i))} · ${i.sort_name || ""}`, f: () => { search = q; catFilter = ""; if (location.hash === "#catalog") showCatalog(); else location.hash = "#catalog"; } }))]);
      const sup = [...new Set(items.map((i) => i.sort_name).filter(Boolean))].filter((n) => has(n)).slice(0, 5);
      if (sup.length) groups.push(["ספקים / חברות", sup.map((n) => ({ t: n, s: `${items.filter((i) => i.sort_name === n).length} מוצרים`, f: () => { groupBy = "co"; catFilter = n; search = ""; if (location.hash === "#catalog") showCatalog(); else location.hash = "#catalog"; } }))]);
    }
    if (me.role !== "customer" && me.role !== "picker") {
      const cu = custFind(q).slice(0, 8);
      if (cu.length) groups.push(["לקוחות", cu.map((c) => ({ t: c.name, s: custSub(c), f: () => { docCust = c.account; priceCust = c.account; try { localStorage.setItem("priceCust", c.account); } catch {} if (hasDocs || isStaff()) { if (location.hash === "#docs") showDocs(); else location.hash = "#docs"; } else location.hash = "#catalog"; } }))]);
    }
    if (/^\d+$/.test(q)) {
      const [o, d] = await Promise.all([
        sb.from("orders").select("id,customer_name,status").eq("id", Number(q)).limit(1),
        me.role === "picker" ? { data: [] } : sb.from("customer_docs").select("id,kind,doc_no,doc_date").ilike("doc_no", `%${q}%`).limit(5)]);
      if (my !== seq) return;
      if (o.data?.length) groups.push(["הזמנות", o.data.map((x) => ({ t: `הזמנה #${x.id}`, s: `${x.customer_name || ""} · ${x.status}`, f: () => { location.hash = me.role === "picker" ? `#pick/${x.id}` : `#order/${x.id}`; } }))]);
      if (d.data?.length) groups.push(["חשבוניות", d.data.map((x) => ({ t: `${KIND_HE[x.kind] || "מסמך"} ${x.doc_no}`, s: dmy(x.doc_date), f: () => { location.hash = `#doc/${x.id}`; } }))]);
    }
    if (my !== seq) return;
    const flat = []; box.innerHTML = groups.length ? groups.map(([g, rows]) => `<div class="gh">${g}</div>` + rows.map((r) => { flat.push(r); return `<button type="button" data-i="${flat.length - 1}"><b>${esc(r.t)}</b><span>${esc(r.s)}</span></button>`; }).join("")).join("") : `<div class="gempty">לא נמצא דבר עבור "${esc(q)}"</div>`;
    box.hidden = false;
    box.onclick = (e) => { const b = e.target.closest("button[data-i]"); if (b) go(flat[b.dataset.i].f); };
  };
  inp.oninput = () => { clearTimeout(tmr); tmr = setTimeout(run, 180); };
  inp.onkeydown = (e) => { if (e.key === "Enter") { const b = box.querySelector("button[data-i]"); if (b) b.click(); } if (e.key === "Escape") close(); };
  inp.onfocus = () => { if (inp.value.trim().length > 1) run(); };
  document.addEventListener("click", (e) => { if (!e.target.closest(".gsearch")) close(); });
  close();
}

/* ---------- עורך צבעים (מנהלת) ---------- */
const PAL_FIELDS = [["--c-h1", "כותרת – צד א"], ["--c-h2", "כותרת – צד ב"], ["--c-bg", "רקע הדף"], ["--c-card", "רקע כרטיסים"], ["--c-acc", "צבע הדגשה (כפתורים)"], ["--c-bar", "פס עליון בכרטיסים"], ["--c-ink", "צבע טקסט"]];
const PAL_PRESETS = [
  { "--c-h1": "#062c43", "--c-h2": "#0b4f6c", "--c-bg": "#e8eff3", "--c-card": "#ffffff", "--c-acc": "#f0641e", "--c-bar": "#0b4f6c", "--c-ink": "#0a2537" },
  { "--c-h1": "#0f1d3d", "--c-h2": "#1b3263", "--c-bg": "#e6ebf2", "--c-card": "#ffffff", "--c-acc": "#e11d48", "--c-bar": "#24396b", "--c-ink": "#152238" },
  { "--c-h1": "#0b1a33", "--c-h2": "#123b5e", "--c-bg": "#e8eef3", "--c-card": "#ffffff", "--c-acc": "#d61f3a", "--c-bar": "#123b5e", "--c-ink": "#10233a" },
  { "--c-h1": "#1a1f36", "--c-h2": "#2e3561", "--c-bg": "#ecedf3", "--c-card": "#ffffff", "--c-acc": "#e0313f", "--c-bar": "#2e3561", "--c-ink": "#1a1f36" },
  { "--c-h1": "#062c43", "--c-h2": "#0b4f6c", "--c-bg": "#e7f0f4", "--c-card": "#ffffff", "--c-acc": "#e4572e", "--c-bar": "#0b4f6c", "--c-ink": "#062c43" },
  { "--c-h1": "#7a1219", "--c-h2": "#a3162a", "--c-bg": "#f6f1ea", "--c-card": "#ffffff", "--c-acc": "#a3162a", "--c-bar": "#7a1219", "--c-ink": "#2b2622" },
];
const curVar = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
function applyPal(p) { for (const [k, v] of Object.entries(p)) document.documentElement.style.setProperty(k, v); try { localStorage.setItem("palette", JSON.stringify({ ...JSON.parse(localStorage.getItem("palette") || "{}"), ...p })); } catch {} }

const rgb2hex = (c) => { const m = c.match(/\d+(\.\d+)?/g); if (!m) return null; if (m.length > 3 && Number(m[3]) === 0) return null; return "#" + m.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, "0")).join(""); };
async function brushPick(k) {
  const done = (hex) => { if (!hex) return toast("לא נקלט צבע"); applyPal({ [k]: hex }); const i = document.querySelector(`#pal input[data-k="${k}"]`); if (i) i.value = hex; toast("הצבע הועבר ✔"); };
  if (window.EyeDropper) { try { const r = await new EyeDropper().open(); return done(r.sRGBHex); } catch { return; } }
  toast("לחצי על משהו במסך כדי לקחת את הצבע שלו");
  document.body.style.cursor = "crosshair";
  const h = (e) => {
    if (e.target.closest("#pal")) return; e.preventDefault(); e.stopPropagation();
    document.removeEventListener("click", h, true); document.body.style.cursor = "";
    let el = e.target, hex = null;
    while (el && !hex) { hex = rgb2hex(getComputedStyle(el).backgroundColor); el = el.parentElement; }
    done(hex || rgb2hex(getComputedStyle(e.target).color));
  };
  document.addEventListener("click", h, true);
}
function openPal() {
  if ($("#pal")) return $("#pal").remove();
  const d = document.createElement("div"); d.id = "pal";
  d.innerHTML = `<h3>🎨 עורך צבעים</h3><div class="mut" style="font-size:12px;margin-bottom:6px">🖌 = לוקחים צבע מכל מקום במסך ומעבירים לשורה</div>${PAL_FIELDS.map(([k, t]) => `<label>${t}<span style="display:flex;gap:4px"><button type="button" class="brush" data-b="${k}" title="מברשת: לחצי ואז על צבע במסך">🖌</button><input type="color" data-k="${k}" value="${curVar(k)}"></span></label>`).join("")}
    <div class="mut" style="margin-top:8px">ערכות מוכנות:</div><div class="pre">${PAL_PRESETS.map((p, i) => `<button data-p="${i}" title="ערכה ${i + 1}" style="background:linear-gradient(135deg,${p["--c-h1"]} 50%,${p["--c-acc"]} 50%)"></button>`).join("")}</div>
    <div class="acts"><button id="palCopy">העתקת הקודים</button><button id="palReset">איפוס</button><button id="palClose">סגירה</button></div>`;
  document.body.appendChild(d);
  d.oninput = (e) => { const k = e.target.dataset.k; if (k) applyPal({ [k]: e.target.value }); };
  d.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.b) return brushPick(b.dataset.b);
    if (b.dataset.p) { applyPal(PAL_PRESETS[b.dataset.p]); d.remove(); openPal(); }
    else if (b.id === "palClose") d.remove();
    else if (b.id === "palReset") { try { localStorage.removeItem("palette"); } catch {} PAL_FIELDS.forEach(([k]) => document.documentElement.style.removeProperty(k)); d.remove(); openPal(); }
    else if (b.id === "palCopy") { const t = PAL_FIELDS.map(([k, n]) => `${n}: ${curVar(k)}`).join("\n"); navigator.clipboard?.writeText(t).then(() => toast("הקודים הועתקו – הדביקי לי בצ'אט"), () => toast(t)); }
  };
}

/* ---------- catalog ---------- */
function showCatalog() {
  const groups = {};
  for (const i of items) groups[groupOf(i)] = (groups[groupOf(i)] || 0) + 1;
  const names = Object.keys(groups).sort((a, b) => groupBy === "cat" ? (CAT_ORDER.indexOf(a) + 1 || 99) - (CAT_ORDER.indexOf(b) + 1 || 99) : a.localeCompare(b, "he"));
  const favN = items.filter((i) => favs.has(i.item_key)).length;
  const promoN = items.filter((i) => promoOf(i)).length;
  view.innerHTML = `
    <div class="row"><h1 class="grow">קטלוג</h1>
      <div class="search"><input id="q" placeholder="חיפוש לפי שם, ברקוד או מפתח  ( / )" value="${esc(search)}"></div>${scanBtn("cscan")}
      <select id="sortBy" style="max-width:170px"><option value="name">מיון: שם</option><option value="pa">מחיר: מהזול</option><option value="pd">מחיר: מהיקר</option><option value="cart">בסל קודם</option></select></div>
    <div class="mut" id="cnt" style="margin:-6px 0 10px"></div>
    <div class="cat">
      <div class="side">${!picksCustomer() ? "" : `<div class="card pcust"><label>${hasBranches() ? "סניף" : "מחירון של לקוח"}<select id="pc"><option value="">${hasBranches() ? "בחרו סניף…" : "מחירון כללי"}</option>${customers.map((c) => `<option value="${esc(c.account)}" ${c.account === priceCust ? "selected" : ""}>${esc(c.name)} · ${esc(c.account)}${hasBranches() && c.city ? " · " + esc(c.city) : ""}</option>`).join("")}</select></label></div>`}<div id="cartbar"></div><div class="cats card">
        <div class="gtog"><button data-g="cat" class="${groupBy === "cat" ? "on" : ""}">לפי קטגוריה</button><button data-g="co" class="${groupBy === "co" ? "on" : ""}">לפי חברה</button></div>
        <button data-c="" class="${catFilter ? "" : "on"}"><span>הכל</span><span class="c mut">${items.length}</span></button>
        ${promoN ? `<button data-c="${PROMO}" class="promo ${catFilter === PROMO ? "on" : ""}"><span>${PROMO}</span><span class="c mut">${promoN}</span></button>` : ""}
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
  $("#cscan").onclick = () => scanOrder(() => { if ($("#items")) renderItems(); });
  if (!hasBranches()) custCombo($("#pc"));
  if ($("#pc")) $("#pc").onchange = async (e) => { priceCust = e.target.value; try { localStorage.setItem("priceCust", priceCust); } catch {} await loadCustPrices(); renderItems(); renderCartBar(); };
  $("#sortBy").value = sortBy; $("#sortBy").onchange = (e) => { sortBy = e.target.value; renderItems(); };
  renderItems(); renderCartBar();
}
function filteredItems() {
  const q = search.trim();
  const words = q.split(/\s+/).filter(Boolean);
  const list = items.filter((i) => (!catFilter || (catFilter === FAV ? favs.has(i.item_key) : catFilter === RECENT ? recentKeys.includes(i.item_key) : catFilter === PROMO ? !!promoOf(i) : groupOf(i) === catFilter)) &&
    (!words.length || words.every((w) => i.name.includes(w) || (i.barcode || "").includes(w) || i.item_key === w || (i.sort_name || "").includes(w) || (i.category || "").includes(w))));
  const inC = (i) => (cart[i.item_key] ? 0 : 1);
  const acc = picksCustomer() ? priceCust : me.customer_account;
  if (acc && sortBy === "name") { const rk = (i) => (promoOf(i) ? 0 : custPrices[i.item_key] != null ? 1 : custBought.has(i.item_key) ? 2 : 3); list.sort((a, b) => rk(a) - rk(b)); }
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
      ${promoOf(i) ? `<div class="ptag">${promoOf(i).kind === "month" ? "מבצע החודש" : "מבצע השבוע"}${promoOf(i).note ? " · " + esc(promoOf(i).note) : ""}</div>` : custPrices[i.item_key] != null ? `<div class="ctag">מחירון הלקוח</div>` : custBought.has(i.item_key) ? `<div class="ctag b">הזמין בעבר</div>` : ""}
      <div class="n">${esc(i.name)}</div>
      <div class="mut">${esc(i.sort_name)} · ${esc(i.barcode || "בלי ברקוד")} · מפתח ${esc(i.item_key)}</div>
      <div class="row"><span>₪${money(priceOf(i))} ליח'${priceOf(i) < Number(i.price) ? ` <s class="mut">₪${money(i.price)}</s>` : ""}</span><span class="mut">${i.pack_qty ? `${i.pack_qty} באריזה` : ""}</span></div>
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

/* ---------- מה עוד להציע ללקוח, לפני שליחת הזמנה (סוכן ומשרד) ---------- */
let tips = { acc: "", usual: [], fresh: [] }; const tipNo = new Set(); // מה שסומן "לא רוצה", עד סגירת הדף
const canTips = () => me && (me.role === "agent" || isStaff());
async function loadTips(acc) {
  if (!canTips() || !acc || tips.acc === acc) return false;
  const { data, error } = await sb.rpc("order_tips", { p_account: acc });
  if (error || acc !== priceCust) return false;
  tips = { acc, usual: data.usual || [], fresh: data.fresh || [] }; return true;
}
function tipGroups() {
  const acc = priceCust; if (!canTips() || !acc || tips.acc !== acc) return [];
  const used = new Set(), had = new Set(tips.usual.map((u) => u.k));
  const free = (i) => i && !used.has(i.item_key) && !lineUnits(i, cart[i.item_key] || {}) && !tipNo.has(acc + "|" + i.item_key);
  const take = (l, n) => { const out = l.filter(({ i }) => free(i)).slice(0, n); out.forEach(({ i }) => used.add(i.item_key)); return out; };
  const day = (d) => d.split("-").reverse().slice(0, 2).map(Number).join(".");
  return [
    ["🔥 מבצעים", "הצעת לו?", take(items.filter((i) => promoOf(i)).map((i) => ({ i, note: `מבצע ₪${money(priceOf(i))} במקום ₪${money(basePrice(i))}` })), 6)],
    ["🔁 בדרך כלל מזמין", "ועכשיו לא הזמין", take(tips.usual.map((u) => ({ i: itemByKey(u.k), note: `${u.t > 1 ? `קנה ${u.t} פעמים, ` : ""}לאחרונה ב-${day(u.l)}${Number(u.u) ? `, בערך ${n0(u.u)} יח'` : ""}` })), 8)],
    ["✨ מוצרים חדשים", "עוד לא קנה", take(tips.fresh.filter((k) => !had.has(k) && !custBought.has(k)).map((k) => ({ i: itemByKey(k), note: `₪${money(priceOf(itemByKey(k)))} ליח'` })), 6)],
  ].filter((g) => g[2].length);
}
const tipsHtml = (g) => g.length ? `<section class="card tips" id="tips"><h2>מה עוד להציע ללקוח</h2>${g.map(([t, sub, l]) => `<h3>${t} <span class="mut">${sub}</span></h3>${l.map(({ i, note }) => `<div class="tip" data-tip="${esc(i.item_key)}">${thumb(i, 44)}<div class="grow"><b>${esc(i.name)}</b><div class="mut">${esc(note)}${i.pack_qty ? ` · ${i.pack_qty} באריזה` : ""}</div></div><button class="pri" data-ta>+ אריזה</button><button data-tn>לא רוצה</button></div>`).join("")}`).join("")}</section>` : "";

/* ---------- cart / send order ---------- */
function redrawCart() { const dd = $("#dd")?.value, no = $("#notes")?.value; showCart(); if ($("#dd")) { $("#dd").value = dd || ""; $("#notes").value = no || ""; } }
function showCart() {
  const tg = tipGroups(), tn = tg.reduce((a, g) => a + g[2].length, 0);
  if (canTips() && priceCust && tips.acc !== priceCust) loadTips(priceCust).then((ok) => { if (ok && location.hash === "#cart") redrawCart(); });
  const entries = Object.entries(cart).filter(([k]) => itemByKey(k));
  const { sum } = cartTotals();
  const custSel = !picksCustomer() ? "" : `<label>${hasBranches() ? "סניף" : "לקוח"}<select id="cust"><option value="">${hasBranches() ? "בחרו סניף…" : "בחירת לקוח…"}</option>
      ${customers.map((c) => `<option value="${esc(c.account)}" ${c.account === priceCust ? "selected" : ""}>${esc(c.name)} · ${esc(c.account)}${c.city ? " · " + esc(c.city) : ""}</option>`).join("")}</select></label>`;
  view.innerHTML = `<div class="row"><h1 class="grow">סל הזמנה</h1>${scanBtn("kscan")}</div>
    ${entries.length ? `<div class="cartlay">
    <aside class="card sendbox">
      ${custSel}
      <label>תאריך אספקה רצוי<input id="dd" type="date"></label>
      <label>הערות להזמנה<textarea id="notes" rows="2"></textarea></label>
      <div class="tot">${entries.length} פריטים · <b data-sum>₪${money(sum)}</b> לפני מע"מ</div>
      <button class="pri" id="send">שליחה לאישור</button>
      <a href="#catalog">חזרה לקטלוג להוספת פריטים</a>
    </aside>
    <div class="cartmain">${tipsHtml(tg)}<table class="lines"><thead><tr><th>פריט</th><th class="num">אריזות</th><th class="num">סה"כ יח'</th><th class="num">מחיר</th>${canDiscount() ? '<th class="num">הנחה %</th>' : ""}<th class="num">סכום</th><th></th></tr></thead><tbody>
      ${entries.map(([k, l]) => { const it = itemByKey(k); const u = lineUnits(it, l); return `<tr>
        <td>${esc(it.name)}<div class="mut">${esc(it.sort_name)} · ${esc(k)}</div></td>
        <td class="num" data-h="אריזות">${l.packs || ""}</td><td class="num" data-h="סה&quot;כ יח'">${u}</td>
        <td class="num" data-h="מחיר">${money(priceOf(it))}</td>${canDiscount() ? `<td class="num" data-h="הנחה %"><input class="disc" data-disc="${esc(k)}" inputmode="decimal" value="${l.disc || ""}" placeholder="0">${discHint(it)}</td>` : ""}<td class="num" data-h="סכום" data-net="${esc(k)}">${money(lineNet(it, l))}</td>
        <td><button class="link" data-del="${esc(k)}">הסרה</button></td></tr>${canDiscount() ? `<tr class="dealr" data-deal="${esc(k)}"><td colspan="7">${l.deal ? `${dealFields(l.deal.off, l.deal.note)}<div class="mut" data-dsum>${dealSum(it, l)}</div><button class="link" data-dx>ביטול ההנחה המיוחדת</button>` : `<button class="link" data-dopen>+ הנחה מיוחדת (באישור מנהל)</button>`}</td></tr>` : ""}`; }).join("")}
      <tr><th colspan="${canDiscount() ? 6 : 5}">סה"כ לפני מע"מ</th><th class="num" data-sum>₪${money(sum)}</th><th></th></tr></tbody></table>
    <div class="row" style="margin-top:14px"><span class="grow"></span><button class="bad" id="clr">ריקון הסל</button></div></div></div>`
    : `<div class="empty">הסל ריק. <a href="#catalog">לקטלוג</a></div>`}`;
  $("#kscan").onclick = () => scanOrder(() => { if (location.hash === "#cart") redrawCart(); });
  view.onclick = (e) => { const dr = e.target.closest("[data-deal]"), dk = dr?.dataset.deal;
    if (dk && cart[dk] && e.target.closest("[data-dopen]")) { cart[dk].deal = { off: 0, note: "" }; saveCart(); redrawCart(); view.querySelector(`[data-deal="${CSS.escape(dk)}"] [data-doff]`)?.focus(); return; }
    if (dk && cart[dk] && e.target.closest("[data-dx]")) { delete cart[dk].deal; saveCart(); redrawCart(); return; }
    const d = e.target.closest("[data-del]"); if (d) { delete cart[d.dataset.del]; saveCart(); redrawCart(); return; }
    const t = e.target.closest("[data-tip]"), k = t?.dataset.tip; if (!k) return;
    if (e.target.closest("[data-ta]")) { const it = itemByKey(k); setLine(k, it.pack_qty ? { packs: 1, units: 0 } : { packs: 0, units: 1 }); toast("נוסף לסל"); redrawCart(); }
    else if (e.target.closest("[data-tn]")) { tipNo.add(priceCust + "|" + k); redrawCart(); } };
  if (!entries.length) return;
  // ההנחה נשמרת תוך כדי הקלדה, בלי לבנות את המסך מחדש (אחרת הלחיצה על "שליחה" הולכת לאיבוד)
  view.oninput = (e) => {
    const dr = e.target.closest("[data-deal]"), dl = cart[dr?.dataset.deal];
    if (dl?.deal) { dl.deal = { off: agorot(dr.querySelector("[data-doff]").value), note: dr.querySelector("[data-dnote]").value }; saveCart(); dr.querySelector("[data-dsum]").textContent = dealSum(itemByKey(dr.dataset.deal), dl); return; }
    const d = e.target.closest("input[data-disc]"); if (!d) return; const k = d.dataset.disc; if (!cart[k]) return;
    cart[k].disc = pct(d.value); saveCart(); d.classList.toggle("over", overDisc(itemByKey(k), cart[k].disc));
    const ds = view.querySelector(`[data-deal="${CSS.escape(k)}"] [data-dsum]`); if (ds) ds.textContent = dealSum(itemByKey(k), cart[k]);
    d.closest("tr").querySelector("[data-net]").textContent = money(lineNet(itemByKey(k), cart[k]));
    view.querySelectorAll("[data-sum]").forEach((x) => (x.textContent = `₪${money(cartTotals().sum)}`));
  };
  view.onchange = async (e) => {
    const d = e.target.closest("input[data-disc]");
    if (d) { const it = itemByKey(d.dataset.disc), l = cart[d.dataset.disc]; if (l && overDisc(it, l.disc)) toast(`אפשר לתת עד ${maxDisc(it)}% על ${it.sort_name || "הפריט"}. ליותר מזה מבקשים הנחה מיוחדת`); d.value = l?.disc || ""; return; }
    if (e.target.id === "cust") {
      priceCust = e.target.value; try { localStorage.setItem("priceCust", priceCust); } catch {}
      $("#send").disabled = true; // לא שולחים לפני שהמחירון החדש נטען
      await loadCustPrices(); if ($("#cust")?.value !== priceCust) return; // עברו מסך או בחרו שוב
      redrawCart();
    }
  };
  if (!hasBranches()) custCombo($("#cust"));
  $("#clr").onclick = () => { if (confirmTwice($("#clr"))) { cart = {}; saveCart(); showCart(); } };
  // פעם אחת לפני השליחה: מזכירים לסוכן מה עוד אפשר להציע. לא חוסם
  $("#send").onclick = () => { const b = $("#send"); if (!tn || b.dataset.sure) return sendOrder(); b.dataset.sure = "1"; b.textContent = "לשלוח בלי להוסיף"; $("#tips").classList.add("hot"); $("#tips").scrollIntoView({ behavior: "smooth", block: "start" }); toast(`רגע לפני: עוד ${tn} הצעות ללקוח`); };
}
const dealSum = (it, l) => { const f = dealFinal(priceOf(it), l.disc, l.deal?.off); return !l.deal?.off ? "הסכום למעלה לא משתנה עד שהמנהל מאשר" : f <= 0 ? "ההנחה גבוהה מהמחיר" : `אם המנהל יאשר: ₪${money(f)} ליחידה, ₪${money(f * lineUnits(it, l))} לשורה. עד אז הסכום לא משתנה`; };
function cartProblem() { // null = אפשר לשלוח
  for (const [k, l] of Object.entries(cart)) {
    const it = itemByKey(k); if (!it) continue;
    if (overDisc(it, l.disc)) return `${it.name}: אפשר לתת עד ${maxDisc(it)}%. ליותר מזה מבקשים הנחה מיוחדת`;
    if (l.deal && (!l.deal.off || !l.deal.note?.trim())) return `${it.name}: בהנחה המיוחדת צריך לרשום כמה אגורות ולמה`;
    if (l.deal && dealFinal(priceOf(it), l.disc, l.deal.off) <= 0) return `${it.name}: ההנחה המיוחדת גבוהה מהמחיר`;
  }
  return null;
}
function confirmTwice(btn) { if (btn.dataset.sure) return true; btn.dataset.sure = "1"; btn.textContent = "ללחוץ שוב לאישור"; return false; }
async function sendOrder() {
  const btn = $("#send"), bad = cartProblem(); if (bad) return toast(bad);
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
  const lines = Object.entries(cart).map(([k, l]) => { const it = itemByKey(k); return { order_id: order.id, item_key: k, item_name: it?.name || "", packs: Number(l.packs) || 0, units: Number(l.units) || 0, price: priceOf(it), discount_pct: Number(l.disc) || 0, ...(canDiscount() ? { deal_off: l.deal?.off || 0, deal_note: l.deal?.note?.trim() || "" } : {}) }; });
  const { error: e2 } = await sb.from("order_lines").insert(lines);
  if (e2) { // הסל נשאר, וההזמנה הריקה מתבטלת
    await sb.from("orders").update({ status: "בוטל" }).eq("id", order.id);
    btn.disabled = false; btn.textContent = "שליחה לאישור"; return toast("ההזמנה לא נשלחה: " + e2.message);
  }
  cart = {}; saveCart();
  toast(`הזמנה ${order.id} נשלחה לאישור`);
  location.hash = `#order/${order.id}`;
}

/* ---------- orders ---------- */
async function fetchOrders(status) {
  let q = sb.from("orders").select("id,customer_account,customer_name,agent_no,status,created_at,notes,delivery_date,arrival_date,arrival_note,ship_status").order("created_at", { ascending: false }).limit(300);
  if (status) q = q.eq("status", status);
  const { data, error } = await q; if (error) { toast(error.message); return []; }
  return data;
}
async function orderSums(ids) {
  if (!ids.length) return {};
  const { data } = await sb.from("order_lines").select("order_id,item_key,packs,units,picked_packs,picked_units,price,discount_pct").in("order_id", ids);
  const s = {};
  for (const l of data || []) { const it = itemByKey(l.item_key); const q = l.picked_units != null ? { packs: l.picked_packs, units: l.picked_units } : l; s[l.order_id] = (s[l.order_id] || 0) + lineUnits(it, q) * Number(l.price || 0) * (1 - Number(l.discount_pct || 0) / 100); }
  return s;
}
function ordersTable(list, sums) {
  if (!list.length) return `<div class="empty">אין הזמנות</div>`;
  return `<table><thead><tr><th>מס'</th><th>תאריך</th><th>לקוח</th><th>סוכן</th><th class="num">סכום</th><th>סטטוס</th></tr></thead><tbody>
    ${list.map((o) => `<tr class="click" data-o="${o.id}"><td>${o.id}</td><td>${new Date(o.created_at).toLocaleDateString("he-IL")}</td>
      <td>${esc(o.customer_name)}<div class="mut">${esc(o.customer_account)}</div></td><td>${o.agent_no ?? ""}</td>
      <td class="num">${money(sums[o.id])}</td><td><span class="st ${STATUS_CLASS[o.status] || ""}">${esc(o.ship_status || o.status)}</span>${o.arrival_date && o.ship_status !== "נמסר" ? `<div class="mut">מגיע ${esc(arrivalText(o))}</div>` : ""}</td></tr>`).join("")}</tbody></table>`;
}
async function showOrders() {
  view.innerHTML = `<div class="row"><h1 class="grow">${isStaff() ? "כל ההזמנות" : "ההזמנות שלי"}</h1>
    <select id="sf" style="max-width:200px"><option value="">כל הסטטוסים</option>${Object.keys(STATUS_CLASS).map((s) => `<option>${s}</option>`).join("")}</select></div><div id="ol"><div class="sk"><i></i><i></i><i></i><i></i></div></div>`;
  const load = async () => { const list = await fetchOrders($("#sf").value); $("#ol").innerHTML = ordersTable(list, await orderSums(list.map((o) => o.id))); };
  $("#sf").onchange = load; view.onclick = (e) => { const r = e.target.closest("tr[data-o]"); if (r) location.hash = `#order/${r.dataset.o}`; };
  load();
}
async function showApprove() {
  if (!isStaff()) return showCatalog();
  view.innerHTML = `<h1>הזמנות שממתינות לאישור</h1><div id="ol"><div class="sk"><i></i><i></i><i></i><i></i></div></div>`;
  const list = await fetchOrders("ממתין לאישור");
  const { data: dl } = list.length ? await sb.from("order_lines").select("order_id").in("order_id", list.map((o) => o.id)).eq("deal_state", "ממתין") : { data: [] };
  const withDeal = new Set((dl || []).map((x) => x.order_id));
  $("#ol").innerHTML = ordersTable(list, await orderSums(list.map((o) => o.id)));
  for (const id of withDeal) $(`#ol tr[data-o="${id}"] td:last-child`)?.insertAdjacentHTML("beforeend", `<div><span class="st wait">הנחה מיוחדת</span></div>`);
  view.onclick = (e) => { const r = e.target.closest("tr[data-o]"); if (r) location.hash = `#order/${r.dataset.o}`; };
}
function dealRow(o, l, canEdit, cols) { // מה ביקשו, מה הוחלט, ומי מחליט. לקוח לא רואה
  if (!canDiscount()) return "";
  const st = l.deal_state, off = Number(l.deal_off || 0), who = [l.deal_by_name, l.deal_note].filter(Boolean).map(esc).join(": ");
  const ask = canEdit && st !== "אושר" ? `<button class="link" data-dask="${l.id}">${off && st === "ממתין" ? "שינוי הבקשה" : "+ הנחה מיוחדת (באישור מנהל)"}</button>` : "";
  const body = st === "ממתין" ? `<div class="grow"><b>הנחה מיוחדת מחכה לאישור: ${agTxt(off)}</b><div class="mut">${who}</div><div>מחיר ליחידה אחרי ההנחה: ₪${money(dealFinal(l.price, l.discount_pct, off))}</div></div>${canApprove() && o.status === "ממתין לאישור" ? `<button class="pri" data-dok="${l.id}">אישור ההנחה</button><button class="bad" data-dno="${l.id}">בלי ההנחה</button>` : ""}`
    : st === "אושר" ? `<div class="grow mut">הנחה מיוחדת אושרה: ${agTxt(off)}, במקום ₪${money(l.deal_price)}${Number(l.deal_pct) ? ` פחות ${Number(l.deal_pct)}%` : ""} · ${who} · אישור: ${esc(l.deal_decided_by_name)}</div>`
    : st === "נדחה" ? `<div class="grow mut">הנחה מיוחדת לא אושרה: ${agTxt(off)} · ${who} · ${esc(l.deal_decided_by_name)}</div>` : "";
  return body || ask ? `<tr class="dealr"><td colspan="${cols}"><div class="row">${body}${ask}</div></td></tr>` : "";
}
async function showOrder(id) {
  view.innerHTML = `<div class="sk"><i></i><i></i><i></i><i></i></div>`;
  const { data: o } = await sb.from("orders").select("*").eq("id", id).single();
  if (!o) { view.innerHTML = `<div class="empty">ההזמנה לא נמצאה</div>`; return; }
  const { data: lines } = await sb.from("order_lines").select("*").eq("order_id", id).order("id");
  const canEdit = isStaff() ? ["ממתין לאישור", "מאושר"].includes(o.status) && !agentDocSent(o) : (o.created_by === me.id && o.status === "ממתין לאישור");
  const c = customers.find((x) => x.account === o.customer_account);
  const picked = ["לוקט", "אושר לחשבונית", "יוצא לחשבשבת", "נקלט"].includes(o.status) && (lines || []).some((l) => l.picked_units != null);
  let sum = 0;
  view.innerHTML = `<div class="row"><h1 class="grow">הזמנה ${o.id}</h1><span class="st ${STATUS_CLASS[o.status] || ""}">${esc(o.status)}</span></div>
    <div class="card grid2">
      <div><div class="mut">לקוח</div><b>${esc(o.customer_name)}</b> · ${esc(o.customer_account)}<div class="mut">${esc(c?.address || "")} ${esc(c?.city || "")} ${esc(c?.phone || "")}</div></div>
      <div><div class="mut">סוכן</div>${o.agent_no ?? "—"}</div>
      <div><div class="mut">נוצרה</div>${new Date(o.created_at).toLocaleString("he-IL")}</div>
      <div><div class="mut">אספקה רצויה</div>${o.delivery_date ? new Date(o.delivery_date).toLocaleDateString("he-IL") : "—"}</div>
      ${o.notes ? `<div style="grid-column:1/-1"><div class="mut">הערות</div>${esc(o.notes)}</div>` : ""}
      ${o.hash_doc_no ? `<div><div class="mut">חשבונית</div><b>${esc(o.hash_doc_no)}</b></div>` : ""}
      ${o.reject_reason ? `<div style="grid-column:1/-1;color:var(--bad)">סיבת דחייה: ${esc(o.reject_reason)}</div>` : ""}
    </div>
    ${o.reapprove_reason && o.status === "ממתין לאישור" ? `<div class="card warntxt">צריך לאשר שוב: ${esc(o.reapprove_reason)}</div>` : ""}
    ${trackHtml(o)}${agentDocHtml(o)}
    <h2>שורות</h2>
    <table id="lt" class="lines"><thead><tr><th>פריט</th><th class="num">אריזות</th><th class="num">סה"כ יח'</th>${picked ? '<th class="num">נאסף יח\'</th>' : ""}<th class="num">מחיר</th><th class="num">הנחה %</th><th class="num">סכום</th></tr></thead><tbody>
      ${(lines || []).map((l) => { const it = itemByKey(l.item_key); const u = lineUnits(it, l); const pu = picked ? lineUnits(it, { packs: l.picked_packs, units: l.picked_units }) : u; const net = pu * Number(l.price) * (1 - Number(l.discount_pct || 0) / 100); sum += net; return `<tr data-l="${l.id}">
        <td>${esc(l.item_name)}<div class="mut">${esc(l.item_key)} · ${esc(it?.barcode || "")}</div></td>
        <td class="num" data-h="אריזות">${canEdit ? `<input data-f="packs" value="${l.packs}" style="width:70px">` : l.packs}</td>
        <td class="num" data-h="סה&quot;כ יח'">${u}</td>${picked ? `<td class="num" data-h="נאסף" ${pu < u ? 'style="color:var(--bad);font-weight:700"' : ""}>${pu}</td>` : ""}<td class="num" data-h="מחיר">${money(l.price)}</td>
        <td class="num" data-h="הנחה">${canEdit && canDiscount() ? `<input data-f="discount_pct" value="${Number(l.discount_pct || 0) || ""}" placeholder="0" style="width:60px">` : (Number(l.discount_pct) ? l.discount_pct + "%" : "")}</td>
        <td class="num" data-h="סכום" data-lnet>${money(net)}</td></tr>${dealRow(o, l, canEdit, picked ? 7 : 6)}`; }).join("")}
      <tr><th colspan="${picked ? 6 : 5}">סה"כ לפני מע"מ</th><th class="num" id="osum">${money(sum)}</th></tr></tbody></table>
    <div class="row" style="margin-top:14px" id="acts"></div>`;
  rpc("order_delivery", { p_order: id }).then((d) => { if (!d?.done_at || !d.photos?.length || !$("#acts") || location.hash !== "#order/" + id) return; $("#acts").insertAdjacentHTML("beforebegin", `<div class="card row"><span class="grow">נמסר ב-${dmy(ilDay(d.done_at))} בשעה ${etaText(d.done_at)}${isStaff() ? ` · נהג: ${esc(d.driver)}` : ""} · החשבונית החתומה:</span>${photoBox(d.photos)}</div>`); fillPhotos(view, "delivery"); }).catch(() => {});
  const acts = $("#acts");
  if ($("#asv")) $("#asv").onclick = async () => { const { error } = await sb.from("orders").update({ arrival_date: $("#ad").value || null, arrival_note: $("#an").value.trim(), ship_status: $("#as").value }).eq("id", id); if (error) return toast(error.message); toast("המועד נשמר והלקוח רואה אותו"); showOrder(id); };
  const docClose = async (p_done) => { const p_doc = $("#adn").value.trim(); if (p_done && !p_doc) { $("#adn").focus(); return toast("כתבו את מספר הזמנת הסוכן"); } const { error } = await sb.rpc("agent_doc_close", { p_order: id, p_done, p_doc: p_done ? p_doc : "" }); if (error) return rpcErr(error); toast("עודכן"); showOrder(id); };
  if ($("#add2")) $("#add2").onclick = () => docClose(true);
  if ($("#adu")) $("#adu").onclick = () => { if (confirmTwice($("#adu"))) docClose(false); };
  if (canEdit) acts.insertAdjacentHTML("beforeend", `<button id="sv">שמירת כמויות</button>${o.status === "מאושר" ? `<span class="mut">שינוי יחזיר את ההזמנה לאישור</span>` : ""}`);
  if (isStaff() && o.status === "ממתין לאישור") acts.insertAdjacentHTML("beforeend", `${canApprove() ? `<button class="pri" id="ap">אישור</button>` : `<span class="mut">מחכה לאישור של מי שמסומן "מאשר הזמנות"</span>`}<input id="rr" placeholder="סיבת דחייה" style="max-width:260px"><button class="bad" id="rj">דחייה</button>`);
  if (!isStaff() && o.created_by === me.id && o.status === "ממתין לאישור") acts.insertAdjacentHTML("beforeend", `<button class="bad" id="cn">ביטול ההזמנה</button>`);
  acts.insertAdjacentHTML("beforeend", `<button id="re">הזמנה חוזרת</button><button id="pr">הדפסה</button><span class="grow"></span><a href="${isStaff() ? "#approve" : "#orders"}">חזרה</a>`);
  $("#re").onclick = () => { for (const l of lines || []) if (itemByKey(l.item_key)) cart[l.item_key] = { packs: l.packs, units: l.units, disc: Math.min(Number(l.deal_state === "אושר" ? l.deal_pct : l.discount_pct) || 0, maxDisc(itemByKey(l.item_key))) }; saveCart(); updateCartIcon(); toast("השורות הועתקו לסל"); location.hash = "#cart"; };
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
  $("#lt").onclick = async (e) => {
    const b = e.target.closest("[data-dok],[data-dno],[data-dask],[data-dsave]"); if (!b) return;
    const lid = b.dataset.dok || b.dataset.dno || b.dataset.dask || b.dataset.dsave, l = (lines || []).find((x) => String(x.id) === lid), box = b.closest("td");
    if (b.dataset.dask) { box.innerHTML = `${dealFields(l.deal_state === "ממתין" ? Number(l.deal_off) : 0, l.deal_state === "ממתין" ? l.deal_note : "")}<button class="pri" data-dsave="${lid}">שליחה לאישור מנהל</button>${l.deal_state === "ממתין" ? ` <span class="mut">ריק = ביטול הבקשה</span>` : ""}`; box.querySelector("input").focus(); return; }
    if (b.dataset.dsave) {
      const deal_off = agorot(box.querySelector("[data-doff]").value), deal_note = box.querySelector("[data-dnote]").value.trim();
      if (!deal_off && l.deal_state !== "ממתין") return toast("צריך לרשום כמה אגורות להוריד");
      if (deal_off && !deal_note) return toast("צריך לרשום למה");
      b.disabled = true; if (canEdit && !(await saveLines())) { b.disabled = false; return; }
      const { error } = await sb.from("order_lines").update({ deal_off, deal_note: deal_off ? deal_note : "" }).eq("id", lid); if (error) { b.disabled = false; return rpcErr(error); }
      toast(deal_off ? "הבקשה נשלחה למנהל" : "הבקשה בוטלה"); return showOrder(id);
    }
    b.disabled = true; if (canEdit && !(await saveLines())) { b.disabled = false; return; }
    const { error } = await sb.rpc("deal_decide", { p_line: Number(lid), p_ok: !!b.dataset.dok, p_off: Number(l.deal_off) });
    if (error) rpcErr(error); else toast(b.dataset.dok ? "ההנחה אושרה ונכנסה למחיר" : "ההנחה לא אושרה"); showOrder(id);
  };
  if (canEdit) $("#lt").oninput = (e) => { if (e.target.closest(".dealr")) return; let t = 0; for (const x of edits()) { const n = lineUnits(itemByKey(x.l.item_key), x) * Number(x.l.price) * (1 - x.discount_pct / 100); t += n; x.tr.querySelector("[data-lnet]").textContent = money(n); } $("#osum").textContent = money(t); };
  if ($("#sv")) $("#sv").onclick = async () => { if (await saveLines()) { toast(o.status === "מאושר" && edits().some((x) => x.packs !== Number(x.l.packs) || x.discount_pct !== Number(x.l.discount_pct || 0)) ? "נשמר. ההזמנה חזרה לאישור" : "נשמר"); refreshPending(); } showOrder(id); };
  if ($("#ap")) $("#ap").onclick = async () => { if ((lines || []).some((l) => l.deal_state === "ממתין")) return toast("קודם מחליטים על ההנחות המיוחדות שמחכות"); if (!(await saveLines())) return; /* מה שהוקלד נשמר לפני האישור */ // שולחים מה שהמאשר רואה. אם מישהו שינה בינתיים, השרת מסרב
    const p_seen = edits().filter((x) => x.packs || x.units).map((x) => ({ id: x.l.id, item_key: x.l.item_key, packs: x.packs, units: x.units, price: Number(x.l.price), discount_pct: x.discount_pct }));
    const { error } = await sb.rpc("order_approve", { p_order: id, p_account: o.customer_account, p_seen }); if (error) { rpcErr(error); return showOrder(id); } toast("אושר"); refreshPending(); showOrder(id); };
  if ($("#rj")) $("#rj").onclick = async () => { const r = $("#rr").value.trim(); if (!r) { $("#rr").focus(); return toast("כתבו סיבה"); } const { error } = await sb.from("orders").update({ status: "נדחה", reject_reason: r }).eq("id", id); if (error) return toast(error.message); toast("נדחה"); refreshPending(); showOrder(id); };
  if ($("#cn")) $("#cn").onclick = async () => { if (!confirmTwice($("#cn"))) return; const { error } = await sb.from("orders").update({ status: "בוטל" }).eq("id", id); if (error) return toast(error.message); showOrder(id); };
}

/* ---------- picking ---------- */
const canPick = () => me && (me.role === "picker" || isStaff());
const canInvoice = () => isStaff() && me.can_invoice;
const canApprove = () => isStaff() && me.can_approve;
const agentDocSent = (o) => ["בהעברה", "נקלטה"].includes(o.agent_doc_state);
// הזמנת הסוכן בחשבשבת: מצב, מספר וטיפול ידני. למשרד בלבד
function agentDocHtml(o) {
  if (!isStaff() || ["טיוטה", "ממתין לאישור", "נדחה"].includes(o.status) || (o.status === "בוטל" && !o.agent_doc_no)) return "";
  const t = { "": "עוד לא נרשמה", "ממתינה": "ממתינה להעברה", "בהעברה": "בהעברה לחשבשבת", "נקלטה": `נקלטה, מספר ${o.agent_doc_no}`, "תקלה": "לא עברה" }[o.agent_doc_state], can = (canApprove() || canInvoice()) && o.status !== "בוטל";
  return `<div class="card" id="ad2"><b>הזמנת סוכן בחשבשבת: ${esc(t)}</b>
    ${o.agent_doc_error ? `<div class="warntxt">${esc(o.agent_doc_error)}</div>` : ""}
    ${o.status === "בוטל" ? `<div class="warntxt">ההזמנה בוטלה באתר. צריך לסגור גם את הזמנת הסוכן בחשבשבת</div>` : agentDocSent(o) ? `<div class="mut">אי אפשר לשנות את ההזמנה באתר. שינוי עושים ידנית מול חשבשבת.</div>` : ""}
    ${can && o.agent_doc_state !== "נקלטה" ? `<div class="row"><input id="adn" placeholder="מספר הזמנת סוכן" style="max-width:190px"><button id="add2">נקלטה בחשבשבת</button>${["בהעברה", "תקלה"].includes(o.agent_doc_state) ? `<button class="bad" id="adu">לא נקלטה, להעביר שוב</button>` : ""}</div>${o.agent_doc_state === "בהעברה" ? `<div class="mut">לבדוק בחשבשבת לפני שמעבירים שוב, כדי שלא תצא פעמיים.</div>` : ""}` : ""}</div>`;
}
const rpcErr = (e) => toast(e.message || "הפעולה נכשלה, נסו שוב");
// פרטי הפריט מגיעים עם השורה, כדי שגם פריט שכבר לא בקטלוג יחושב נכון
const LINE_COLS = "*,items(item_key,pack_qty,barcode,sort_name,category,image_url)";
const qtyText = (p, u) => [Number(p) ? `${Number(p)} אריזות` : "", Number(u) ? `${Number(u)} יחידות` : ""].filter(Boolean).join(" + ") || "0";
const orderedUnits = (l) => Number(l.packs) * (Number(l.items?.pack_qty) || 0) + Number(l.units);
const pickedUnits = (l) => Number(l.picked_packs || 0) * (Number(l.items?.pack_qty) || 0) + Number(l.picked_units || 0);
const isMarked = (l) => l.picked_units != null;
const noPack = (l) => !(Number(l.items?.pack_qty) > 0) && Number(l.packs) > 0;
const isFull = (l) => isMarked(l) && (noPack(l) ? pickedUnits(l) > 0 : pickedUnits(l) === orderedUnits(l));
async function linesOf(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 20) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("order_lines").select(LINE_COLS).in("order_id", ids.slice(i, i + 20)).order("id").range(from, from + 999);
      if (error) throw error;
      out.push(...data); if (data.length < 1000) break;
    }
  }
  return out;
}
async function ordersIn(statuses) {
  const { data, error } = await sb.from("orders").select("*").in("status", statuses).order("approved_at").order("id").limit(300);
  if (error) throw error;
  return data;
}
async function showPicking() {
  if (!canPick()) return showHome();
  view.innerHTML = `<div class="row"><h1 class="grow">ליקוט</h1><button id="rf">רענון</button></div><div id="pl"><div class="sk"><i></i><i></i><i></i><i></i></div></div>`;
  $("#rf").onclick = showPicking;
  try {
    const list = await ordersIn(["מאושר", "בליקוט"]);
    const lines = await linesOf(list.map((o) => o.id));
    if (!$("#pl")) return;
    const mine = list.filter((o) => o.status === "בליקוט" && o.picker_id === me.id), free = list.filter((o) => o.status === "מאושר"), other = list.filter((o) => o.status === "בליקוט" && o.picker_id !== me.id);
    const row = (o) => { const ls = lines.filter((l) => l.order_id === o.id); const dn = ls.filter(isMarked).length;
      return `<a class="pickrow" href="#pick/${o.id}"><span class="oid">#${o.id}</span><span class="grow"><b>${esc(o.customer_name)}</b><span class="mut">${o.delivery_date ? `אספקה ${new Date(o.delivery_date).toLocaleDateString("he-IL")} · ` : ""}${ls.length} שורות${dn ? ` · סומנו ${dn}` : ""}</span>${o.return_reason ? `<span class="warntxt">הוחזר מהמשרד: ${esc(o.return_reason)}</span>` : ""}</span><span>←</span></a>`; };
    const sec = (t, a) => (a.length ? `<h2>${t} (${a.length})</h2>${a.map(row).join("")}` : "");
    $("#pl").innerHTML = sec("אצלי בליקוט", mine) + sec("מחכות לליקוט", free) + sec("אצל מלקט אחר", other) || `<div class="empty">אין הזמנות לליקוט</div>`;
  } catch (e) { if ($("#pl")) $("#pl").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; }
}
async function showPick(id) {
  if (!canPick()) return showHome();
  view.innerHTML = `<div class="sk"><i></i><i></i><i></i><i></i></div>`; view.onclick = null; view.onchange = null;
  const { data: o } = await sb.from("orders").select("*").eq("id", id).single();
  if (!o) { view.innerHTML = `<div class="empty">ההזמנה לא נמצאה</div>`; return; }
  let lines; try { lines = await linesOf([id]); } catch (e) { return rpcErr(e); }
  let at = []; try { at = (await sb.from("shelf_stock").select("item_key,level,place,expiry").in("item_key", lines.map((l) => l.item_key)).gt("units", 0).order("expiry")).data || []; } catch {}
  const where = (l) => ["למטה", "למעלה"].map((v) => { const s = at.find((x) => x.item_key === l.item_key && x.level === v); return s ? `${v} ${s.place}` : ""; }).filter(Boolean).join(" · ") || (homePlace.has(l.item_key) ? `למטה ${homePlace.get(l.item_key)}` : "");
  const cat = (l) => l.items?.category || "שונות";
  try { await loadPlaces(); } catch {}
  const spot = (l) => at.find((x) => x.item_key === l.item_key && x.level === "למטה")?.place || homePlace.get(l.item_key) || "";
  const grp = (l) => (homePlace.size || at.length ? (spot(l) ? `מעבר ${spot(l).replace(/[\s-]*\d.*$/, "") || spot(l)}` : "בלי מקום רשום") : cat(l));
  lines.sort((a, b) => cmpPlace(spot(a), spot(b)) || (CAT_ORDER.indexOf(cat(a)) + 1 || 99) - (CAT_ORDER.indexOf(cat(b)) + 1 || 99) || (a.items?.sort_name || "").localeCompare(b.items?.sort_name || "", "he") || a.item_name.localeCompare(b.item_name, "he"));
  const edit = o.status === "בליקוט" && (o.picker_id === me.id || isStaff());
  view.innerHTML = `<div class="row"><h1 class="grow">ליקוט הזמנה ${o.id}</h1><a href="#picking">לכל ההזמנות</a></div>
    <div class="card"><b>${esc(o.customer_name)}</b>${o.delivery_date ? `<div class="mut">אספקה ${new Date(o.delivery_date).toLocaleDateString("he-IL")}</div>` : ""}${o.notes ? `<div>הערה: ${esc(o.notes)}</div>` : ""}${o.return_reason ? `<div class="warntxt">הוחזר מהמשרד: ${esc(o.return_reason)}</div>` : ""}
      ${o.status === "מאושר" ? `<button class="pri big" id="ps">התחלת ליקוט</button>` : edit ? "" : `<div class="mut">${o.status === "בליקוט" ? "ההזמנה בליקוט אצל מלקט אחר" : "מצב: " + esc(o.status)}</div>`}</div>
    ${edit ? scanBtn("pscan", "סריקת פריט") : ""}<div id="pls"></div>
    ${edit ? `<div class="pickbar"><span class="grow" id="pp"></span><button id="prl">שחרור</button><button class="pri" id="pf">סיום ליקוט</button></div>` : ""}`;
  const html = (l) => {
    const st = !isMarked(l) ? "" : isFull(l) ? "full" : "part"; const it = { item_key: l.item_key, sort_name: l.items?.sort_name, image_url: l.items?.image_url };
    return `<div class="pline ${st}" data-l="${l.id}">${thumb(it, 64)}<div class="grow"><b>${esc(l.item_name)}</b><div class="mut">${esc(l.items?.sort_name || "")} · ${esc(l.items?.barcode || "בלי ברקוד")} · מפתח ${esc(l.item_key)}</div>${where(l) ? `<div>📍 ${esc(where(l))}</div>` : ""}
      <div class="ord">להביא: <b>${qtyText(l.packs, l.units)}</b>${Number(l.items?.pack_qty) ? ` <span class="mut">(${Number(l.items.pack_qty)} באריזה)</span>` : ""}</div>
      ${noPack(l) ? `<div class="warntxt">לא רשום כמה יש באריזה. לספור ולרשום ביחידות.</div>` : ""}
      ${isMarked(l) ? `<div class="res">${st === "full" ? "✔ נאסף" : pickedUnits(l) ? `נאסף חלק: ${qtyText(l.picked_packs, l.picked_units)}` : "✖ חסר"}</div>` : ""}
      ${edit ? `<div class="row">${noPack(l) ? "" : `<button class="okb" data-a="all">נאסף הכל</button>`}<button class="bad" data-a="none">חסר</button><button data-a="part">כמות אחרת</button></div>
      <div class="row partial" hidden>${noPack(l) || !Number(l.items?.pack_qty) ? "" : `<label>אריזות<input data-q="packs" inputmode="numeric" value="${isMarked(l) ? Number(l.picked_packs) : ""}"></label>`}<label>יחידות<input data-q="units" inputmode="numeric" value="${isMarked(l) ? Number(l.picked_units) : ""}"></label><button class="pri" data-a="save">שמירה</button></div>` : ""}</div></div>`;
  };
  const draw = () => {
    let g = ""; $("#pls").innerHTML = lines.map((l) => (grp(l) !== g ? `<h2>${esc((g = grp(l)))}</h2>` : "") + html(l)).join("");
    prog();
  };
  const prog = () => { if (!edit) return; const n = lines.filter(isMarked).length; $("#pp").textContent = `סומנו ${n} מתוך ${lines.length}`; $("#pf").disabled = n < lines.length; };
  draw();
  if ($("#ps")) $("#ps").onclick = async () => { $("#ps").disabled = true; const { error } = await sb.rpc("pick_start", { p_order: id }); if (error) rpcErr(error); showPick(id); };
  if (!edit) return;
  $("#pls").onclick = async (e) => {
    const b = e.target.closest("button[data-a]"); if (!b) return;
    const el = b.closest(".pline"), l = lines.find((x) => String(x.id) === el.dataset.l), act = b.dataset.a;
    if (act === "part") { const p = el.querySelector(".partial"); p.hidden = !p.hidden; if (!p.hidden) p.querySelector("input").focus(); return; }
    let packs = 0, units = 0;
    if (act === "all") { packs = Number(l.packs); units = Number(l.units); }
    if (act === "save") {
      const v = [...el.querySelectorAll("input[data-q]")].map((i) => [i.dataset.q, i.value.trim()]);
      if (v.every(([, x]) => x === "") || v.some(([, x]) => x !== "" && !/^\d+(\.\d+)?$/.test(x))) return toast("צריך לרשום כמות במספרים");
      const q = Object.fromEntries(v); packs = Number(q.packs || 0); units = Number(q.units || 0);
    }
    el.querySelectorAll("button").forEach((x) => (x.disabled = true));
    const { error } = await sb.rpc("pick_line", { p_line: l.id, p_packs: packs, p_units: units, p_note: "" });
    if (error) rpcErr(error); else { l.picked_packs = packs; l.picked_units = units; }
    if (!el.isConnected) return;
    el.outerHTML = html(l); prog();
  };
  $("#pscan").onclick = () => openScan((code, s) => { // רק פריט שבהזמנה. פריט אחר: אזהרה
    const h = byCode(code, lines, (l) => l.items?.barcode), l = h.find((x) => !isMarked(x)) || h[0], o2 = l ? null : byCode(code)[0];
    if (!l) { scanNone(s, code); return s.msg(o2 ? `לא בהזמנה הזאת: ${o2.name}` : `הברקוד ${code} לא בהזמנה הזאת`); }
    s.close(); const r = $("#pls").querySelector(`[data-l="${l.id}"]`); if (!r) return; $("#pls").querySelectorAll(".hit").forEach((x) => x.classList.remove("hit")); r.classList.add("hit"); r.scrollIntoView({ block: "center" }); toast(l.item_name); }, "סריקת פריט");
  $("#prl").onclick = async () => { if (!confirmTwice($("#prl"))) return; const { error } = await sb.rpc("pick_release", { p_order: id, p_reason: "" }); if (error) return rpcErr(error); toast("ההזמנה שוחררה"); location.hash = "#picking"; };
  $("#pf").onclick = async () => {
    if (!confirmTwice($("#pf"))) return; $("#pf").disabled = true;
    const { error } = await sb.rpc("pick_finish", { p_order: id }); if (error) { rpcErr(error); return showPick(id); }
    toast("הליקוט הסתיים ועבר לאישור חשבונית"); location.hash = "#picking";
  };
}

/* ---------- קבלת סחורה, חזרות לספק ונוהל ספקים ---------- */
const canReceive = () => me && (me.role === "picker" || isStaff());
const GR_ST = { "בקבלה": "pick", "ממתין לחתימות": "wait", "ממתין להתאמה": "wait", "הותאם": "done", "הפרש מול חשבונית": "bad" };
const n0 = (v) => Number(v || 0).toLocaleString("he-IL", { maximumFractionDigits: 2 });
const numIn = (v) => { const t = String(v ?? "").replace(/[,\s]/g, ""); return t === "" ? null : /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };
const ilDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
let suppliers = null, supOf = new Map(), supItems = new Map(); // ספקים מכרטיסי חשבשבת, ומה קונים מכל אחד
async function loadSuppliers() {
  if (suppliers) return; try {
    const [a, b] = await Promise.all([loadAll("suppliers", "name,account_key", (q) => q.order("name")), loadAll("supplier_items", "supplier,item_key,last_at", (q) => q.order("last_at", { ascending: false }).order("supplier").order("item_key"))]);
    for (const x of b) { if (!supOf.has(x.item_key)) supOf.set(x.item_key, x.supplier); if (!supItems.has(x.supplier)) supItems.set(x.supplier, new Set()); supItems.get(x.supplier).add(x.item_key); }
    suppliers = a.map((x) => ({ account: x.account_key, name: x.name, n: supItems.get(x.name)?.size || 0 }));
  } catch { /* הרשימה הישנה ממשיכה לעבוד */ }
}
const itemSupplier = (i) => (i ? supOf.get(i.item_key) || i.sort_name || "" : "");
function supCombo(inp, onPick = () => {}) { // חיפוש ספק: מקישים כמה אותיות ובוחרים. ספק שלא ברשימה נשאר כמו שנכתב
  if (!inp || !suppliers) return; inp.removeAttribute("list"); inp.autocomplete = "off"; const box = document.createElement("div"); box.className = "ccb"; inp.before(box); box.append(inp); const res = document.createElement("div"); res.className = "ccr"; res.hidden = true; box.append(res); let hits = [];
  const draw = () => { const v = inp.value.trim(), all = custFind(v, suppliers); hits = all.slice(0, 40); res.hidden = false; res.innerHTML = hits.map((c, i) => `<button type="button" data-i="${i}"><b>${esc(c.name)}</b><span>${c.n ? `${c.n} פריטים · ` : ""}חשבון ${esc(c.account)}</span></button>`).join("") + (v && !suppliers.some((x) => x.name === v) ? `<button type="button" data-i="-1"><b>${esc(v)}</b><span>ספק חדש, לא ברשימה</span></button>` : ""); };
  const set = (v) => { inp.value = v; res.hidden = true; inp.dispatchEvent(new Event("change", { bubbles: true })); onPick(v); };
  inp.onfocus = draw; inp.oninput = draw; inp.onblur = () => setTimeout(() => { res.hidden = true; }, 150);
  inp.onkeydown = (e) => { if (e.key === "Enter" && !res.hidden && hits[0]) { e.preventDefault(); set(hits[0].name); inp.blur(); } };
  res.onmousedown = (e) => e.preventDefault(); res.onclick = (e) => { e.preventDefault(); const b = e.target.closest("button"); if (b) { set(b.dataset.i === "-1" ? inp.value.trim() : hits[b.dataset.i].name); inp.blur(); } };
}
const supplierNames = (rules = []) => [...new Set([...(suppliers ? suppliers.map((x) => x.name) : items.map((i) => i.sort_name)), ...rules.map((r) => r.supplier)].filter(Boolean))].sort((a, b) => a.localeCompare(b, "he"));
const webviewNote = () => (OLD_APP ? `<div class="card warntxt">כדי לצלם צריך את האפליקציה החדשה. <a class="btn gold" href="${APK_URL}">עדכון האפליקציה</a></div>` : "");
const busy = async (b, fn) => { if (b.disabled) return; b.disabled = true; try { await fn(); } catch (e) { rpcErr(e); } finally { b.disabled = false; } };
const goodsTabs = (on) => `<div class="row gtabs">${[["#goods", "קבלות"], ["#goods-in", "צפוי להגיע"], ...(isStaff() ? [["#goods-orders", "הזמנות רכש"]] : []), ["#goods-returns", "חזרות לספק"], ["#goods-rules", "הגדרות ספק"], ...(isStaff() ? [["#goods-new", "מוצרים חדשים"], ["#goods-hash", "לחשבשבת"]] : [])].map(([h, t]) => `<a href="${h}" class="${h === on ? "on" : ""}">${t}</a>`).join("")}</div>`;

async function shrink(file, max = 1600) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("התמונה לא נקראה"))), "image/jpeg", 0.8));
}
async function uploadPhotos(id, files, bucket = "goods", max = 1600) {
  const out = [];
  for (const f of files) {
    const pdf = f.type === "application/pdf"; let body = f;
    if (!pdf) { try { body = await shrink(f, max); } catch { throw new Error("התמונה לא נקראה, צריך לצלם שוב"); } }
    const path = `${id}/${crypto.randomUUID()}.${pdf ? "pdf" : "jpg"}`;
    const { error } = await sb.storage.from(bucket).upload(path, body, { contentType: pdf ? "application/pdf" : "image/jpeg" });
    if (error) throw new Error("ההעלאה נכשלה, צריך לנסות שוב");
    out.push(path);
  }
  return out;
}
const photoBox = (paths, del = false) => `<span class="phs">${(paths || []).map((p) => `<span class="ph1"><a data-ph="${esc(p)}" target="_blank" rel="noopener">${p.endsWith(".pdf") ? "PDF" : ""}</a>${del ? `<button type="button" data-delph="${esc(p)}" aria-label="הסרת התמונה">✕</button>` : ""}</span>`).join("")}</span>`;
async function fillPhotos(root = view, bucket = "goods") {
  const els = [...root.querySelectorAll("a[data-ph]:not([href])")]; if (!els.length) return;
  const { data } = await sb.storage.from(bucket).createSignedUrls([...new Set(els.map((e) => e.dataset.ph))], 3600);
  const m = new Map((data || []).map((d) => [d.path, d.signedUrl]));
  els.forEach((e) => { const u = m.get(e.dataset.ph); if (!u) return; e.href = u; if (!e.dataset.ph.endsWith(".pdf")) e.innerHTML = `<img src="${esc(u)}" alt="צילום">`; });
}
const camBtn = (id, text, pdf = false) => `<label class="cam">📷 ${text}<input type="file" id="${id}" accept="image/*${pdf ? ",application/pdf" : ""}" ${pdf ? "" : `capture="environment"`} multiple hidden></label>`;

async function showGoods() {
  if (!canReceive()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>קבלת סחורה</h1>${goodsTabs("#goods")}${webviewNote()}
    <form class="card row" id="gn"><label class="grow wide">ספק<input id="gsup" list="sups" autocomplete="off" required></label><label>מספר תעודת משלוח<input id="gno" autocomplete="off"></label><button class="pri">התחלת קבלה</button></form>
    <datalist id="sups">${supplierNames().map((s) => `<option value="${esc(s)}">`).join("")}</datalist><div id="gl"><div class="sk"><i></i><i></i><i></i></div></div>`;
  const startGr = () => busy($("#gn .pri"), async () => { if (!$("#gsup").value.trim()) throw new Error("צריך לבחור ספק"); location.hash = "#goods/" + (await rpc("goods_start", { p_supplier: $("#gsup").value, p_note_no: $("#gno").value })); });
  $("#gn").onsubmit = (e) => { e.preventDefault(); startGr(); };
  loadSuppliers().then(() => $("#gsup") && !$("#gsup").closest(".ccb") && supCombo($("#gsup")));
  const { data, error } = await sb.from("goods_receipts").select("*,goods_lines(accepted_units,stored_at,refused)").order("created_at", { ascending: false }).limit(200);
  if (!$("#gl")) return;
  if (error) { $("#gl").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(error.message)}</div>`; return; }
  const toStore = (r) => !["בקבלה", "ממתין לחתימות"].includes(r.status) && r.goods_lines.some((l) => l.accepted_units > 0 && !l.stored_at);
  const row = (r) => `<a class="pickrow" href="#goods/${r.id}"><span class="oid">#${r.id}</span><span class="grow"><b>${esc(r.supplier)}</b><span class="mut">${dmy(ilDay(r.created_at))} · ${esc(r.received_by_name)} · ${r.goods_lines.length} פריטים${r.goods_lines.some((l) => l.refused) ? ` · ${r.goods_lines.filter((l) => l.refused).length} לא התקבלו` : ""}</span>${r.return_reason ? `<span class="warntxt">הוחזר לתיקון: ${esc(r.return_reason)}</span>` : ""}</span><span class="st ${GR_ST[r.status]}">${r.status}</span></a>`;
  const seen = new Set(), sec = (t, f) => { const a = data.filter((r) => !seen.has(r.id) && f(r)); a.forEach((r) => seen.add(r.id)); return a.length ? `<h2>${t} (${a.length})</h2>${a.map(row).join("")}` : ""; };
  $("#gl").innerHTML = sec("בקבלה", (r) => r.status === "בקבלה") + sec("מחכות לחתימת הנהג", (r) => r.status === "ממתין לחתימות") + sec("מחכות לאחסון", toStore)
    + (isStaff() ? sec("להתאמה מול חשבונית", (r) => r.status === "ממתין להתאמה") : "") + sec("קודמות", () => true) || `<div class="empty">אין עדיין קבלות</div>`;
}

/* ---------- הזמנות רכש ומה שצפוי להגיע ---------- */
const palTxt = (n) => { n = Number(n) || 0; return n === 0.5 ? "חצי משטח" : n === 1 ? "משטח אחד" : `${n0(n)} משטחים`; };
const poPal = (o) => (o.lines || []).reduce((s, l) => s + Number(l.pallets), 0);
const poLine = (l) => `<div>${esc(l.item_name)} · <b>${[Number(l.pallets) ? palTxt(l.pallets) : "", Number(l.packs) ? `${n0(l.packs)} קרטונים` : ""].filter(Boolean).join(", ")}</b></div>`;
const dayName = (d) => new Date(d + "T12:00").toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "numeric" });
const tm5 = (t) => (t ? String(t).slice(0, 5) : "");
let inbound = null;
async function loadIncoming() { inbound = await rpc("incoming_json"); return inbound; }
const inSeen = () => { try { return JSON.parse(localStorage.getItem("inSeen") || "{}"); } catch { return {}; } };
const inNews = () => (inbound?.orders || []).filter((o) => inSeen()[o.id] !== o.changed_at);
function inBadge() { const b = $("#inN"); if (b) { const n = inNews().length; b.hidden = !n; b.textContent = n || ""; } }
async function watchIncoming() { // כל דקה כשהאתר פתוח: הזמנה חדשה או מועד חדש
  try { await loadIncoming(); } catch { return; }
  let told = {}; try { told = JSON.parse(localStorage.getItem("inTold") || "{}"); } catch {}
  const fresh = inNews().filter((o) => told[o.id] !== o.changed_at); inBadge(); if (!fresh.length) return;
  try { localStorage.setItem("inTold", JSON.stringify(Object.fromEntries(inbound.orders.map((o) => [o.id, o.changed_at])))); } catch {}
  const o = fresh[0], msg = fresh.length > 1 ? `${fresh.length} עדכונים במה שצפוי להגיע` : `${o.supplier}: ${palTxt(poPal(o))}${o.eta_date ? `, ${dayName(o.eta_date)} ${tm5(o.eta_time)}` : ", עוד אין מועד"}`;
  toast(msg); try { navigator.vibrate?.(300); if (window.Notification?.permission === "granted") (await navigator.serviceWorker.ready).showNotification("צפוי להגיע למחסן", { body: msg, icon: "icon-192.png", tag: "incoming", dir: "rtl", lang: "he" }); } catch {}
  if (location.hash === "#goods-in") drawIncoming();
}
async function showIncoming() {
  if (!canReceive()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>קבלת סחורה</h1>${goodsTabs("#goods-in")}<div id="inb"><div class="sk"><i></i><i></i><i></i></div></div>`;
  try { await loadIncoming(); } catch (e) { if ($("#inb")) $("#inb").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; }
  drawIncoming();
}
function drawIncoming() {
  const box = $("#inb"); if (!box || !inbound) return; const { orders, routes, max, today } = inbound, st = isStaff(), seen = inSeen();
  const card = (o) => `<div class="card inc ${seen[o.id] !== o.changed_at ? "newc" : ""}" data-po="${o.id}"><div class="row"><b class="grow">${o.eta_time ? `<span class="tm">${tm5(o.eta_time)}</span> ` : ""}${esc(o.supplier)} · ${palTxt(poPal(o))}</b>${o.urgent ? `<span class="st bad">דחוף</span>` : ""}${seen[o.id] !== o.changed_at ? `<span class="st pick">חדש</span>` : ""}</div>
      ${o.lines.map(poLine).join("")}${o.note ? `<div class="mut">${esc(o.note)}</div>` : ""}${o.supplier_note ? `<div class="mut">הספק כתב: ${esc(o.supplier_note)}</div>` : ""}
      <div class="mut">${o.eta_date ? (o.eta_by === "ספק" ? "הספק קבע את המועד" : "המשרד קבע את המועד") : o.status === "מאושר" ? "אושרה, עוד לא נשלחה לספק" : "נשלחה, הספק עוד לא החזיר מועד"}</div>
      <div class="row"><button class="pri" data-a="rcv">${o.receipt_id ? "המשך קבלה" : "הסחורה הגיעה"}</button>${st ? `<a class="btn wz" href="#goods-po/${o.id}">פרטים ומועד</a>` : ""}</div></div>`;
  const late = orders.filter((o) => o.eta_date && o.eta_date < today), none = orders.filter((o) => !o.eta_date);
  const days = [...new Set([today, ...orders.filter((o) => o.eta_date >= today).map((o) => o.eta_date), ...routes.map((r) => r.date)])].sort();
  const day = (d) => { const a = orders.filter((o) => o.eta_date === d), out = routes.filter((r) => r.date === d), p = a.reduce((s, o) => s + poPal(o), 0), over = max && p > max;
    return `<section class="dayb"><h2>${d === today ? "היום, " : ""}${dayName(d)}</h2>
      <div class="load ${over ? "over" : ""}"><div class="row"><b class="grow">${a.length ? `נכנסים ${palTxt(p)}${max ? ` מתוך ${n0(max)}` : ""}` : "לא צפויה סחורה"}</b><span>${a.length ? `${a.length === 1 ? "ספק אחד" : a.length + " ספקים"}` : ""}</span></div>${max ? `<i style="--w:${Math.min(100, p / max * 100)}%"></i>` : ""}${over ? `<div class="warntxt">יותר מדי ליום אחד. כדאי להעביר ספק ליום אחר</div>` : ""}</div>
      ${a.map(card).join("")}
      ${out.length ? `<div class="card out"><b>יוצאות ${out.length === 1 ? "משאית אחת" : out.length + " משאיות"}</b>${out.map((r) => `<div><a href="#routes/${r.id}"><span class="tm">${tm5(r.start)}</span> ${esc(r.name)} · ${r.stops} לקוחות · ${r.status}</a></div>`).join("")}</div>` : ""}</section>`; };
  const ask = window.Notification && Notification.permission === "default";
  box.innerHTML = `${st ? `<div class="card row"><a class="btn pri" href="#goods-po">+ הזמנת רכש</a><a class="btn wz" href="#goods-orders">מעקב הזמנות</a><form id="mxf" class="row grow"><label>מקסימום משטחים ליום<input id="mx" inputmode="decimal" value="${max ? Number(max) : ""}" placeholder="בלי הגבלה"></label><button>שמירה</button></form></div>` : `<div class="card row"><span class="grow">חסר משהו במחסן?</span><a class="btn pri" href="#goods-po">+ צריך להזמין</a></div>`}
    ${ask ? `<div class="card row"><span class="grow">רוצים התראה בטלפון או במחשב כשיש הזמנה חדשה?</span><button id="ntf">הפעלת התראות</button></div>` : ""}
    ${late.length ? `<h2 class="warntxt">היו אמורות להגיע ולא הגיעו (${late.length})</h2>${late.map(card).join("")}` : ""}${days.map(day).join("")}${none.length ? `<h2>עוד בלי מועד (${none.length})</h2>${none.map(card).join("")}` : ""}`;
  try { localStorage.setItem("inSeen", JSON.stringify(Object.fromEntries(orders.map((o) => [o.id, o.changed_at])))); } catch {} inBadge();
  if ($("#ntf")) $("#ntf").onclick = async () => { await Notification.requestPermission(); drawIncoming(); };
  if ($("#mxf")) $("#mxf").onsubmit = (e) => { e.preventDefault(); busy($("#mxf button"), async () => { const v = numIn($("#mx").value); if (Number.isNaN(v) || v === 0) throw new Error("צריך לרשום מספר"); await rpc("wh_max_save", { p_max: v }); toast("נשמר"); showIncoming(); }); };
  box.onclick = (e) => { const b = e.target.closest("[data-a=rcv]"); if (b) busy(b, async () => { location.hash = "#goods/" + (await rpc("po_receive", { p_po: Number(b.closest("[data-po]").dataset.po) })); }); };
}
function poCompare(po, lines) { // הוזמן מול הגיע, לפי קרטונים
  const used = new Set();
  const row = (l) => { const g = lines.filter((x) => x.item_key && x.item_key === l.item_key && !x.refused); g.forEach((x) => used.add(x.id)); const want = Number(l.packs) * Number(l.pack_qty), got = g.reduce((s, x) => s + Number(x.total_units), 0);
    const res = !g.length ? `<span class="mut">עוד לא נרשם</span>` : !want ? `הגיעו ${n0(got)} יחידות` : got === want ? `<b class="res">✔ הכול הגיע</b>` : `<span class="warntxt">${got < want ? "חסר" : "עודף"} ${n0(Math.abs(want - got))} יחידות</span>`;
    return `<div class="row"><span class="grow">${esc(l.item_name)}<span class="mut"> · הוזמנו ${[Number(l.pallets) ? palTxt(l.pallets) : "", Number(l.packs) ? n0(l.packs) + " קרטונים" : ""].filter(Boolean).join(", ")}</span></span>${res}</div>`; };
  const body = po.lines.map(row).join(""), extra = lines.filter((x) => !used.has(x.id) && !x.refused);
  return `<div class="card"><h2>הזמנת רכש ${po.id}: הוזמן מול הגיע</h2>${body}${extra.length ? `<div class="warntxt">הגיע ולא הוזמן: ${extra.map((x) => esc(x.item_name)).join(", ")}</div>` : ""}</div>`;
}
const etaMsg = (o) => `שלום, הזמנה ${o.id} מעינבר ל${o.supplier}${o.urgent ? ", דחוף" : ""}:\n${o.lines.map((l) => `- ${l.item_name}: ${[Number(l.pallets) ? palTxt(l.pallets) : "", Number(l.packs) ? n0(l.packs) + " קרטונים" : ""].filter(Boolean).join(", ")}`).join("\n")}\nנא לבחור יום ושעה להגעה:\n${location.origin}${location.pathname}#eta/${o.token}`;
const PO_ST = { "צריך להזמין": "bad", "ממתין לאישור": "wait", "מאושר": "ok", "נשלח לספק": "pick", "נקבע מועד": "ok", "הגיע": "done", "בוטל": "" };
const daysSince = (t) => Math.max(0, Math.round((new Date(ilDay(new Date())) - new Date(ilDay(t))) / 864e5));
const waited = (t) => { const d = daysSince(t); return d === 0 ? "היום" : d === 1 ? "אתמול" : `לפני ${d} ימים`; };
const waOpen = (phone, text) => window.open(`https://wa.me/${(phone || "").replace(/\D/g, "").replace(/^0/, "972")}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
const remindMsg = (o) => `שלום, לגבי הזמנה ${o.id} מעינבר ל${o.supplier}: עוד לא קיבלנו מועד אספקה. נא לבחור יום ושעה:\n${location.origin}${location.pathname}#eta/${o.token}`;
const posAll = async () => { const { data, error } = await sb.from("purchase_orders").select("*,lines:po_lines(*)").order("id", { ascending: false }).limit(500); if (error) throw error; return data; };
async function showPos() { // איפה כל הזמנה עומדת
  if (!isStaff()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>קבלת סחורה</h1>${goodsTabs("#goods-orders")}<div class="row" style="margin-bottom:10px"><a class="btn pri" href="#goods-po">+ הזמנת רכש</a><a class="btn wz" href="#goods-late">דוח: ספקים שלא עדכנו</a></div><div id="pos"><div class="sk"><i></i><i></i></div></div>`;
  let all; try { all = await posAll(); } catch (e) { if ($("#pos")) $("#pos").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; } if (!$("#pos")) return;
  const today = ilDay(new Date()), sub = (o) => o.status === "נשלח לספק" ? `נשלחה ${waited(o.sent_at)}, אין מועד${o.reminders ? ` · ${o.reminders === 1 ? "תזכורת אחת" : o.reminders + " תזכורות"}` : ""}` : o.status === "נקבע מועד" ? `${dayName(o.eta_date)} ${tm5(o.eta_time)}${o.eta_date < today ? " · היה אמור להגיע" : ""}` : o.status === "הגיע" ? `הגיע ${dmy(ilDay(o.arrived_at || o.changed_at))}` : `נפתחה ${waited(o.created_at)} · ${esc(o.created_by_name)}`;
  const row = (o) => `<a class="pickrow" href="#goods-po/${o.id}"><span class="oid">#${o.id}</span><span class="grow"><b>${esc(o.supplier)}${poPal(o) ? " · " + palTxt(poPal(o)) : ""}${o.urgent ? ` <span class="st bad">דחוף</span>` : ""}</b><span class="${(o.status === "נשלח לספק" && daysSince(o.sent_at)) || (o.status === "נקבע מועד" && o.eta_date < today) ? "warntxt" : "mut"}">${sub(o)}</span></span><span class="st ${PO_ST[o.status]}">${o.status === "נשלח לספק" ? "הספק לא החזיר מועד" : o.status}</span></a>`;
  const sts = ["צריך להזמין", "ממתין לאישור", "מאושר", "נשלח לספק", "נקבע מועד", "הגיע"], lab = { "מאושר": "אושרו, צריך לשלוח לספק", "נשלח לספק": "נשלחו, הספק לא החזיר מועד", "נקבע מועד": "יש מועד הגעה", "הגיע": "הגיעו" };
  $("#pos").innerHTML = sts.map((t) => { const a = all.filter((o) => o.status === t); return a.length ? `<h2>${lab[t] || t} (${a.length})</h2>${a.slice(0, t === "הגיע" ? 20 : 500).map(row).join("")}` : ""; }).join("") || `<div class="empty">עוד אין הזמנות רכש</div>`;
}
async function showLate() { // סוף יום: מי לא עדכן מועד. בבוקר: תזכורת לכל אחד
  if (!isStaff()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<div class="row"><h1 class="grow">ספקים שלא עדכנו מועד הגעה</h1><a href="#goods-orders">לכל ההזמנות</a></div><div id="lt"><div class="sk"><i></i><i></i></div></div>`;
  let all; try { all = await posAll(); } catch (e) { return rpcErr(e); } if (!$("#lt")) return; const today = ilDay(new Date());
  const no = all.filter((o) => o.status === "נשלח לספק").sort((a, b) => a.sent_at.localeCompare(b.sent_at)), late = all.filter((o) => o.status === "נקבע מועד" && o.eta_date < today && !o.receipt_id), unsent = all.filter((o) => o.status === "מאושר");
  const txt = [`דוח רכש ${dmy(today)}`, `לא עדכנו מועד: ${no.length}`, ...no.map((o) => `- ${o.supplier}, הזמנה ${o.id}, נשלחה ${waited(o.sent_at)}${o.reminders ? `, תזכורות: ${o.reminders}` : ""}`), ...(late.length ? [`היו אמורים להגיע ולא הגיעו: ${late.length}`, ...late.map((o) => `- ${o.supplier}, הזמנה ${o.id}, ${dayName(o.eta_date)}`)] : []), ...(unsent.length ? [`אושרו ועוד לא נשלחו לספק: ${unsent.length}`, ...unsent.map((o) => `- ${o.supplier}, הזמנה ${o.id}`)] : [])].join("\n");
  const row = (o, act) => `<div class="card row" data-o="${o.id}"><span class="grow"><b><a href="#goods-po/${o.id}">${esc(o.supplier)}</a></b> · הזמנה ${o.id}<div class="mut">${o.status === "נקבע מועד" ? `היה אמור להגיע ${dayName(o.eta_date)}` : o.status === "מאושר" ? "אושרה ולא נשלחה" : `נשלחה ${waited(o.sent_at)}${o.reminders ? ` · תזכורת אחרונה ${waited(o.reminded_at)} (${o.reminders})` : ""}`}${o.phone ? ` · ${esc(o.phone)}` : " · אין טלפון"}</div></span>${act ? `<button class="${o.reminded_at && ilDay(o.reminded_at) === today ? "" : "pri"}" data-rem>${o.reminded_at && ilDay(o.reminded_at) === today ? "✔ נשלחה היום, שוב" : "תזכורת בוואטסאפ"}</button>` : ""}</div>`;
  $("#lt").innerHTML = `<div class="row" style="margin-bottom:10px"><button id="lsend">שליחת הדוח בוואטסאפ</button><button id="lcopy">העתקת הדוח</button></div>${no.length ? `<h2>לא עדכנו מועד (${no.length})</h2>${no.map((o) => row(o, 1)).join("")}` : `<div class="card okc">כל הספקים עדכנו מועד</div>`}${late.length ? `<h2>היו אמורים להגיע ולא הגיעו (${late.length})</h2>${late.map((o) => row(o)).join("")}` : ""}${unsent.length ? `<h2>אושרו ועוד לא נשלחו (${unsent.length})</h2>${unsent.map((o) => row(o)).join("")}` : ""}`;
  $("#lsend").onclick = () => waOpen("", txt); $("#lcopy").onclick = async () => { try { await navigator.clipboard.writeText(txt); toast("הדוח הועתק"); } catch { prompt("להעתקה:", txt); } };
  $("#lt").onclick = (e) => { const b = e.target.closest("[data-rem]"); if (!b) return; const o = no.find((x) => String(x.id) === b.closest("[data-o]").dataset.o); waOpen(o.phone, remindMsg(o)); busy(b, async () => { await rpc("po_step", { p_po: o.id, p_act: "remind" }); showLate(); }); };
}
async function showPo(id) {
  const st = isStaff(); if (!canReceive() || (id && !st)) return showHome(); // מחסנאי יכול רק לבקש הזמנה חדשה
  view.onclick = null; view.onchange = null; view.oninput = null; view.innerHTML = `<div class="sk"><i></i><i></i></div>`;
  let o = { lines: [], log: [], status: "" }; if (id) { const { data } = await sb.from("purchase_orders").select("*,lines:po_lines(*)").eq("id", id).maybeSingle(); if (!data) { view.innerHTML = `<div class="empty">ההזמנה לא נמצאה</div>`; return; } o = data; o.lines.sort((a, b) => a.id - b.id); }
  const lock = id && (["הגיע", "בוטל"].includes(o.status) || o.receipt_id), live = ["מאושר", "נשלח לספק", "נקבע מועד"].includes(o.status); let ls = o.lines.map((l) => ({ ...l }));
  const last = id || !st ? null : (await sb.from("purchase_orders").select("supplier,phone").neq("phone", "").order("id", { ascending: false }).limit(200)).data || [];
  const steps = ["צריך להזמין", "ממתין לאישור", "מאושר", "נשלח לספק", "נקבע מועד", "הגיע"], at = steps.indexOf(o.status);
  view.innerHTML = `<div class="row"><h1 class="grow">${id ? `הזמנת רכש ${id} · ${esc(o.supplier)}` : st ? "הזמנת רכש חדשה" : "צריך להזמין"}</h1><a href="${st ? "#goods-orders" : "#goods-in"}">חזרה לרשימה</a></div>
    ${id ? (o.status === "בוטל" ? `<div class="card"><span class="st">בוטל</span></div>` : `<ol class="stepz">${steps.map((t, n) => `<li class="${n < at ? "dn" : n === at ? "cur" : ""}">${t}</li>`).join("")}</ol>`) : ""}
    ${o.status === "ממתין לאישור" ? `<div class="card"><b>לבדוק מוצרים, כמויות ומחירים, ואז לאשר.</b><div class="row"><button class="pri" data-step="approve">אישור ההזמנה</button><button data-step="back">החזרה לתיקון</button></div></div>` : ""}
    ${id && !lock && live ? `<div class="card"><h2>${o.status === "מאושר" ? "עכשיו שולחים לספק" : "מועד הגעה"}</h2><div>${o.eta_date ? `<b>${dayName(o.eta_date)} ${tm5(o.eta_time)}</b> <span class="mut">(${o.eta_by === "ספק" ? "קבע הספק" : "קבע המשרד"})</span>` : o.status === "נשלח לספק" ? `<span class="warntxt">נשלחה ${waited(o.sent_at)}, הספק עוד לא החזיר מועד</span>` : ""}${o.supplier_note ? `<div>הספק כתב: ${esc(o.supplier_note)}</div>` : ""}</div>
      <div class="row">${o.status === "נשלח לספק" ? `<button class="pri" id="rem">תזכורת לספק בוואטסאפ</button>` : ""}<button class="${o.status === "מאושר" ? "pri" : ""}" id="wa">${o.status === "מאושר" ? "שליחה לספק בוואטסאפ" : "שליחה חוזרת"}</button><button id="cp">העתקת ההודעה</button></div>
      <form class="row" id="ef"><label>או לקבוע כאן: יום<input type="date" id="ed" value="${o.eta_date || ""}" min="${ilDay(new Date())}" required></label><label>שעה<input type="time" id="et" value="${tm5(o.eta_time)}"></label><button>שמירת מועד</button></form></div>` : o.receipt_id ? `<div class="card"><a href="#goods/${o.receipt_id}">לקבלת הסחורה</a></div>` : ""}
    <form class="card gform" id="pf">${live && !lock ? `<div class="warntxt">שינוי בהזמנה מחזיר אותה לאישור, ואז שולחים שוב לספק</div>` : ""}<div class="grid2"><label>ספק<input id="psup" list="sups" value="${esc(o.supplier || "")}" autocomplete="off" required></label>${st ? `<label>טלפון הספק לוואטסאפ<input id="pph" inputmode="tel" value="${esc(o.phone || "")}"></label>` : ""}</div><datalist id="sups">${supplierNames().map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
      <div id="pls"></div>${lock ? "" : `<h2>הוספת פריט</h2><div id="pip"></div><div class="grid2"><label>משטחים<input id="npl" inputmode="decimal"></label><label>קרטונים<input id="npk" inputmode="decimal"></label><label>יחידות בקרטון<input id="npq" inputmode="decimal"></label>${st ? `<label>מחיר ליחידה<input id="npr" inputmode="decimal"></label>` : ""}</div><button type="button" id="padd">הוספה להזמנה</button>`}
      <label>הערה למחסן<input id="pnt" value="${esc(o.note || "")}"></label><label class="ck"><input type="checkbox" id="pur" ${o.urgent ? "checked" : ""}> דחוף</label>
      ${lock ? "" : `<div class="row">${st ? `<button class="pri" id="psv">שמירה והעברה לאישור</button>${!live ? `<button type="button" id="pnd">רק לרשום שצריך להזמין</button>` : ""}` : `<button class="pri" id="psv">שליחת הבקשה למשרד</button>`}${id ? `<button type="button" class="bad" data-step="cancel">ביטול ההזמנה</button>` : ""}</div>`}</form>
    ${o.log.length ? `<div class="card"><h2>מה קרה בהזמנה</h2>${[...o.log].reverse().map((g) => `<div class="mut">${new Date(g.at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })} · ${esc(g.t)}${g.by ? ` · ${esc(g.by)}` : ""}</div>`).join("")}</div>` : ""}`;
  let it = null; const pick = lock ? null : itemPicker($("#pip"), (i) => { it = i; if (i) $("#npq").value = Number(i.pack_qty) || ""; if (i && !$("#psup").value && supOf.has(i.item_key)) $("#psup").value = supOf.get(i.item_key); }, undefined, () => supItems.get($("#psup")?.value)); if (!lock) loadSuppliers().then(() => $("#psup")?.isConnected && !$("#psup").closest(".ccb") && supCombo($("#psup")));
  const draw = () => { const sum = ls.reduce((s, l) => s + (l.price && l.packs && l.pack_qty ? l.price * l.packs * l.pack_qty : 0), 0), miss = ls.some((l) => !(l.price && l.packs && l.pack_qty)); $("#pls").innerHTML = ls.map((l, n) => `<div class="row poli"><span class="grow">${esc(l.item_name)}<div class="mut">${[Number(l.pallets) ? palTxt(l.pallets) : "", Number(l.packs) ? `${n0(l.packs)} קרטונים` : "", l.price != null ? `₪${money(l.price)} ליחידה` : ""].filter(Boolean).join(" · ")}</div></span>${lock ? "" : `<button type="button" data-rm="${n}">הסרה</button>`}</div>`).join("") + (ls.length ? `<div class="row"><b class="grow">${ls.some((l) => Number(l.pallets)) ? palTxt(ls.reduce((s, l) => s + Number(l.pallets), 0)) : ""}</b>${sum ? `<b>₪${money(sum)} לפני מע"מ${miss ? ", לא כולל שורות בלי כמות או מחיר" : ""}</b>` : ""}</div>` : `<div class="mut">עוד אין פריטים</div>`); };
  draw(); $("#pls").onclick = (e) => { const b = e.target.closest("[data-rm]"); if (b) { ls.splice(b.dataset.rm, 1); draw(); } };
  if (st) $("#psup").onchange = () => { if (!$("#pph").value) $("#pph").value = last?.find((x) => x.supplier === $("#psup").value)?.phone || ""; };
  view.onclick = (e) => { const b = e.target.closest("[data-step]"); if (!b) return; const a = b.dataset.step; let why = ""; if (a === "cancel" && !confirmTwice(b)) return; if (a === "back") { why = prompt("מה צריך לתקן?"); if (!why) return; } busy(b, async () => { await rpc("po_step", { p_po: id, p_act: a, p_why: why }); if (a === "approve") toast("אושרה. עכשיו שולחים לספק"); showPo(id); }); };
  if (lock) return;
  const add = () => { const v = [numIn($("#npl").value), numIn($("#npk").value), numIn($("#npq").value), numIn($("#npr")?.value)]; if (!pick.input.value.trim()) throw new Error("צריך לבחור פריט"); if (v.some(Number.isNaN)) throw new Error("צריך לרשום מספרים"); if (!v[0] && !v[1]) throw new Error("צריך לרשום משטחים או קרטונים");
    ls.push({ item_key: it?.item_key || "", item_name: pick.input.value.trim(), pallets: v[0] || 0, packs: v[1] || 0, pack_qty: v[2] || 0, price: v[3] }); it = null; pick.input.value = ""; ["npl", "npk", "npq", "npr"].forEach((x) => { if ($("#" + x)) $("#" + x).value = ""; }); draw(); };
  $("#padd").onclick = () => { try { add(); } catch (e) { rpcErr(e); } };
  const save = (b, need) => busy(b, async () => { if (pick.input.value.trim()) add(); // פריט שמילאו ושכחו להוסיף
    const v = await rpc("po_save", { p: { id: id || "", need, supplier: $("#psup").value, phone: $("#pph")?.value || "", urgent: $("#pur").checked, note: $("#pnt").value, lines: ls } });
    toast(need ? "נרשם שצריך להזמין" : "ההזמנה עברה לאישור"); if (!st) location.hash = "#goods-in"; else if (location.hash === "#goods-po/" + v) showPo(v); else location.hash = "#goods-po/" + v; });
  $("#pf").onsubmit = (e) => { e.preventDefault(); save($("#psv"), !st); }; if ($("#pnd")) $("#pnd").onclick = () => save($("#pnd"), true);
  if ($("#wa")) { const sent = async () => { if (o.status === "מאושר") { await rpc("po_step", { p_po: id, p_act: "sent" }); showPo(id); } };
    $("#wa").onclick = (e) => { waOpen(o.phone, etaMsg(o)); busy(e.target, sent); };
    $("#cp").onclick = async (e) => { try { await navigator.clipboard.writeText(etaMsg(o)); toast("ההודעה הועתקה"); } catch { prompt("להעתקה:", etaMsg(o)); } busy(e.target, sent); };
    if ($("#rem")) $("#rem").onclick = (e) => { waOpen(o.phone, remindMsg(o)); busy(e.target, async () => { await rpc("po_step", { p_po: id, p_act: "remind" }); showPo(id); }); };
    $("#ef").onsubmit = (e) => { e.preventDefault(); busy($("#ef button"), async () => { await rpc("po_eta", { p_po: id, p_date: $("#ed").value, p_time: $("#et").value || null }); const i = await loadIncoming(), p = i.orders.filter((x) => x.eta_date === $("#ed").value).reduce((s, x) => s + poPal(x), 0); toast(i.max && p > i.max ? `נשמר, אבל ביום הזה כבר ${palTxt(p)}` : "המועד נשמר"); showPo(id); }); }; }
}
async function showEta(token) { // הדף שהספק פותח מהקישור
  document.body.classList.remove("booting", "authbg"); $("#top").hidden = true; let o = null; try { o = await rpc("supplier_po", { p_token: token }); } catch {}
  if (!o) { view.innerHTML = `<div class="empty">הקישור לא תקף. אפשר לפנות לעינבר</div>`; return; }
  const closed = !o.open;
  view.innerHTML = `<div class="etap"><h1>הזמנה ${o.id} מעינבר</h1><div class="card"><b>${esc(o.supplier)}</b> · הוזמן ב-${dmy(o.ordered)}${o.urgent ? ` <span class="st bad">דחוף</span>` : ""}${o.lines.map(poLine).join("")}</div>
    ${o.eta_date ? `<div class="card okc">המועד שנקבע: <b>${dayName(o.eta_date)} ${tm5(o.eta_time)}</b></div>` : ""}${closed ? `<div class="empty">${o.cancelled ? "ההזמנה בוטלה" : "אין צורך לעדכן מועד בהזמנה הזאת. תודה"}</div>` : `<form class="card gform" id="et"><h2>${o.eta_date ? "שינוי המועד" : "מתי הסחורה מגיעה?"}</h2>
      <div class="dgrid">${o.days.map((d) => `<label class="dopt ${d.full ? "fulld" : ""}"><input type="radio" name="d" value="${d.d}" ${d.full ? "disabled" : ""} ${d.d === o.eta_date && !d.full ? "checked" : ""}><span>${dayName(d.d)}${d.full ? "<small>מלא</small>" : ""}</span></label>`).join("")}</div>
      <label>שעה משוערת<input type="time" name="t" min="06:00" max="17:00" value="${tm5(o.eta_time)}" required></label><label>הערה<input name="n" maxlength="300" value="${esc(o.supplier_note)}" placeholder="שם הנהג או טלפון"></label><button class="pri big">שליחה לעינבר</button></form>`}</div>`;
  if ($("#et")) $("#et").onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); if (!f.get("d")) return toast("צריך לבחור יום"); busy($("#et button"), async () => { try { await rpc("supplier_po_eta", { p_token: token, p_date: f.get("d"), p_time: f.get("t"), p_note: f.get("n") }); } catch (x) { if (/מלא/.test(x.message)) await showEta(token); throw x; } await showEta(token); toast("תודה, המועד נקלט"); }); };
}

async function showReceive(id) {
  if (!canReceive()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<div class="sk"><i></i><i></i><i></i></div>`;
  const [{ data: r }, { data: lines }] = await Promise.all([sb.from("goods_receipts").select("*").eq("id", id).maybeSingle(), sb.from("goods_lines").select("*").eq("receipt_id", id).order("id")]);
  if (!r || !lines) { view.innerHTML = `<div class="empty">הקבלה לא נמצאה</div>`; return; }
  const [{ data: rule }, { data: rets }] = await Promise.all([sb.from("supplier_rules").select("*").eq("supplier", r.supplier).maybeSingle(),
    sb.from("supplier_returns").select("*").eq("supplier", r.supplier).or(`status.eq.ממתין לנהג,receipt_id.eq.${id}`).order("id")]);
  const po = await rpc("receipt_po", { p_receipt: id }).catch(() => null);
  const docs = (await sb.from("goods_doc_lines").select("*").eq("receipt_id", id).order("id")).data || []; // מה שנקרא מהתעודה
  if (location.hash !== "#goods/" + id) return;
  const again = () => showReceive(id), own = r.received_by === me.id || isStaff(), unread = (r.note_photos || []).filter((p) => !(r.doc_read || []).includes(p)), open = r.status === "בקבלה" && own, sign = r.status === "ממתין לחתימות" && own, closed = !["בקבלה", "ממתין לחתימות"].includes(r.status);
  const red = lines.filter((l) => l.refused && !l.returned), wait = (rets || []).filter((b) => b.status === "ממתין לנהג" && b.skip_receipt !== id);
  const lineHtml = (l) => `<div class="pline ${l.refused ? "red" : ""}" data-l="${l.id}">${photoBox(l.photos)}<div class="grow">
      ${l.refused ? `<div class="stamp">לא לקלוט</div>` : ""}<b>${esc(l.item_name)}</b><div class="mut">${esc(l.barcode)}</div>
      <div class="ord">הגיעו <b>${n0(l.total_units)}</b> יחידות${l.packs > 0 ? ` <span class="mut">(${n0(l.packs)} אריזות של ${n0(l.pack_qty)}${l.units > 0 ? ` + ${n0(l.units)}` : ""})</span>` : ""}</div>
      <div>${l.expiry ? `תוקף ${dmy(l.expiry)}` : l.no_expiry ? "בלי תוקף" : "חסר תוקף"} · ${l.kosher ? esc(l.kosher) : "חסרה כשרות"} · ${l.pesach === "כן" ? "כשר לפסח" : l.pesach === "לא" ? "לא כשר לפסח" : "לא סומן פסח"}</div>
      ${l.damaged_units > 0 ? `<div class="warntxt">שבור או פגום: ${n0(l.damaged_units)}</div>` : ""}${l.expected_units != null && Number(l.expected_units) !== Number(l.total_units) ? `<div class="warntxt">בתעודה ${n0(l.expected_units)}, ${Number(l.expected_units) > Number(l.total_units) ? "חסר" : "עודף"} ${n0(Math.abs(l.expected_units - l.total_units))}</div>` : ""}
      ${l.refused ? `<div class="warntxt">${esc([l.short_text, l.refuse_note].filter(Boolean).join(" · "))}</div>${l.returned ? `<div class="res">✔ חזר לנהג</div>` : ""}` : ""}${l.item_key ? "" : `<div class="warntxt">מוצר חדש, מחכה לפתיחה במשרד</div>`}${l.remark ? `<div class="mut">${esc(l.remark)}</div>` : ""}
      ${open ? `<div class="row">${l.refused ? `<button class="${l.returned ? "" : "bad"}" data-a="ret">${l.returned ? "ביטול: לא חזר לנהג" : "החזרתי לנהג"}</button>` : ""}<button data-a="edit">תיקון</button><button data-a="del">מחיקה</button></div>` : ""}</div></div>`;
  view.innerHTML = `<div class="row"><h1 class="grow">קבלה ${r.id} · ${esc(r.supplier)}</h1><a href="#goods">לכל הקבלות</a></div>${webviewNote()}
    <div class="card"><span class="st ${GR_ST[r.status]}">${r.status}</span> <span class="mut">${dmy(ilDay(r.created_at))} · ${esc(r.received_by_name)}</span>
      ${r.return_reason ? `<div class="warntxt">הוחזר לתיקון: ${esc(r.return_reason)}</div>` : ""}
      <div>${rule ? `<b>נוהל הספק:</b> תוקף של ${rule.min_days} ימים לפחות${rule.rules ? `<div class="pre">${esc(rule.rules)}</div>` : ""}` : `<span class="warntxt">לא הוגדר לספק הזה מינימום תוקף</span>`}</div>
      ${open ? `<div class="row"><label>מספר תעודה<input id="gno" value="${esc(r.note_no)}"></label><label class="grow">הערות<input id="grm" value="${esc(r.remarks)}"></label></div><div class="row">${camBtn("gnp", "סריקת תעודה או חשבונית", true)}${unread.length ? `<button id="rdn" class="pri">קריאת הפריטים (${unread.length} עמודים)</button>` : ""}</div><div class="mut">מצלמים את כל העמודים, והפריטים נפתחים לבדיקה. אפשר גם לבחור קובץ PDF</div>` : `<div>תעודה: ${esc(r.note_no || "לא נרשמה")}${r.remarks ? ` · ${esc(r.remarks)}` : ""}</div>`}${photoBox(r.note_photos)}</div>
    ${open && (red.length || wait.length) ? `<div class="stopbar">⛔ לא לשחרר את הנהג${red.length ? `<div>להחזיר לו: ${red.map((l) => esc(l.item_name)).join(", ")}</div>` : ""}${wait.length ? `<div>צריך לקחת חזרות: ${wait.map((b) => esc(b.item_name)).join(", ")}</div>` : ""}</div>` : ""}
    ${(rets || []).length ? `<h2>חזרות של הספק (${rets.length})</h2>${rets.map((b) => `<div class="card row" data-r="${b.id}"><span class="grow"><b>${esc(b.item_name)}</b> · ${n0(b.units)} יחידות${b.reason ? ` · ${esc(b.reason)}` : ""}${b.skip_receipt === id ? `<div class="warntxt">הנהג לא לקח: ${esc(b.skip_reason)}</div>` : ""}</span>${b.receipt_id === id ? `<b>✔ הנהג לקח</b>` : ""}${open ? (b.receipt_id === id || b.skip_receipt === id ? `<button data-a="undo">ביטול הסימון</button>` : `<button class="pri" data-a="took">הנהג לקח</button><button data-a="skip">לא לקח</button>`) : ""}</div>`).join("")}` : ""}
    ${docHtml(r, docs, open)}${po ? poCompare(po, lines) : ""}<h2>פריטים (${lines.length})</h2>${open ? `<div id="lf"></div><button class="pri big" id="addl">+ פריט שהגיע</button>` : ""}<div id="lines">${lines.map(lineHtml).join("")}</div>
    ${open ? `<div class="card row"><label class="grow">שם הנהג<input id="drv" value="${esc(r.driver_name)}"></label><button class="pri" id="fin" ${lines.length ? "" : "disabled"}>סיום והדפסה לחתימה</button></div>` : ""}
    ${sign ? `<div class="card"><b>המחסנאי והנהג חותמים על הדף שלנו, לא על החשבונית.</b><div class="row"><button class="pri" id="prn">הדפסת הדף</button>${camBtn("sgn", "צילום הדף החתום")}<button id="back">חזרה לתיקון</button></div></div>` : ""}
    ${closed ? `<div class="card row"><span class="grow">נהג: ${esc(r.driver_name)} · הדף החתום:</span>${photoBox(r.signed_photos)}<button id="prn">הדפסה</button></div>${storeHtml(lines)}` : ""}
    ${closed && isStaff() ? matchHtml(r, lines) : ""}`;
  fillPhotos();
  const pr = () => printGoods(r, lines, (rets || []).filter((b) => b.receipt_id === id || b.skip_receipt === id), docs.filter((d) => d.missing));
  if ($("#prn")) $("#prn").onclick = pr;
  if ($("#back")) $("#back").onclick = (e) => busy(e.target, async () => { await rpc("goods_reopen", { p_receipt: id, p_reason: "" }); again(); });
  if ($("#sgn")) $("#sgn").onchange = async (e) => { try { toast("מעלה..."); await rpc("goods_sign", { p_receipt: id, p_photos: await uploadPhotos(id, e.target.files) }); toast("הקבלה נסגרה. אפשר לשחרר את הנהג"); again(); } catch (x) { rpcErr(x); } };
  if (closed) { bindStore(lines, again); if (isStaff()) bindMatch(r, lines, again); }
  if (!open) return;
  const saveHead = (ph = r.note_photos) => rpc("goods_update", { p_receipt: id, p_note_no: $("#gno").value, p_remarks: $("#grm").value, p_note_photos: ph });
  $("#gno").onchange = $("#grm").onchange = () => saveHead().catch(rpcErr);
  const read = async (re) => { const el = document.createElement("div"); el.className = "card rdg"; el.setAttribute("role", "status"); el.innerHTML = `<b>קורא את התעודה...</b><div class="mut">זה לוקח בערך דקה. לא לסגור את המסך</div>`; $("#gnp").closest(".card").after(el);
    try { const n = await readNote(id, re); toast(`נקראו ${n} שורות. עכשיו בודקים כל שורה`); } catch (x) { rpcErr(x); } await again(); };
  $("#gnp").onchange = async (e) => { try { toast("מעלה..."); await saveHead([...r.note_photos, ...(await uploadPhotos(id, e.target.files, "goods", 2400))]); } catch (x) { rpcErr(x); return; } await read(false); };
  if ($("#rdn")) $("#rdn").onclick = (e) => busy(e.target, () => read(false));
  if ($("#rda")) $("#rda").onclick = (e) => { if (confirmTwice(e.target)) busy(e.target, () => read(true)); };
  if ($("#dscan")) $("#dscan").onclick = () => openScan((code, s) => { // סורקים מוצר וקופצים לשורה שלו בתעודה
    const it = byCode(code)[0], z = (x) => String(x || "").replace(/\D/g, "").replace(/^0+/, ""), left = docs.filter((d) => !d.line_id), d = left.find((x) => z(x.barcode) && z(x.barcode) === z(code)) || (it && left.find((x) => x.item_key === it.item_key));
    s.close(); if (d) return lineForm(id, null, again, r.supplier, d);
    toast(it ? `${it.name}: לא מחכה בתעודה` : `הברקוד ${code} לא בתעודה`); lineForm(id, null, again, r.supplier, null, it);
  }, "סריקת מוצר מהתעודה");
  $("#addl").onclick = () => lineForm(id, null, again, r.supplier);
  $("#fin").onclick = (e) => busy(e.target, async () => { await rpc("goods_finish", { p_receipt: id, p_driver: $("#drv").value }); await again(); $("#prn")?.scrollIntoView({ block: "center" }); toast("עכשיו מדפיסים את הדף וחותמים"); });
  view.onclick = (e) => {
    const b = e.target.closest("button[data-a]"); if (!b) return; const a = b.dataset.a, dl = docs.find((x) => String(x.id) === b.closest("[data-d]")?.dataset.d), l = lines.find((x) => String(x.id) === b.closest("[data-l]")?.dataset.l), ret = Number(b.closest("[data-r]")?.dataset.r);
    if (dl) { if (a === "chk") return lineForm(id, null, again, r.supplier, dl);
      if (a === "drop" && !confirmTwice(b)) return; return busy(b, async () => { await rpc("doc_line_mark", { p_receipt: id, p_doc: dl.id, p_act: a }); await again(); }); }
    if (a === "edit") return lineForm(id, l, again, r.supplier);
    if (a === "del" && !confirmTwice(b)) return;
    let why = ""; if (a === "skip") { why = prompt("למה הנהג לא לקח?"); if (!why) return; }
    busy(b, async () => {
      if (a === "ret") await rpc("goods_returned", { p_receipt: id, p_line: l.id, p_on: !l.returned });
      if (a === "del") await rpc("goods_line_delete", { p_receipt: id, p_line: l.id });
      if (["took", "skip", "undo"].includes(a)) await rpc("return_driver", { p_receipt: id, p_return: ret, p_took: a === "undo" ? null : a === "took", p_why: why });
      again();
    });
  };
}

/* ---------- סריקת תעודה: כל השורות של הספק נפתחות, והמחסנאי בודק אחת אחת ---------- */
async function readNote(id, re) {
  const { data, error } = await sb.functions.invoke("read-note", { body: { receipt: id, again: !!re } });
  if (error) { let m = ""; try { m = (await error.context.json()).error; } catch {} throw new Error(m || "הקריאה נכשלה. אפשר לנסות שוב או להמשיך ידנית"); }
  if (data?.error) throw new Error(data.error); return data.lines;
}
const docPer = (d, it) => Number(d.per_pack) || Number(it?.pack_qty) || 0;
function docUnits(d, it) { // סה"כ יחידות לפי התעודה. null = אי אפשר לדעת
  if (d.qty == null || !d.qty_kind) return null; if (d.qty_kind === "יחידה") return Number(d.qty); const p = docPer(d, it); return p ? Number(d.qty) * p : null;
}
function docQty(d) {
  const it = itemByKey(d.item_key), u = docUnits(d, it); if (d.qty == null) return `<span class="warntxt">הכמות לא נקראה</span>`;
  if (!d.qty_kind) return `בתעודה <b>${n0(d.qty)}</b> <span class="warntxt">לא ברור אם קרטונים או יחידות</span>`;
  return d.qty_kind === "קרטון" ? `בתעודה <b>${n0(d.qty)}</b> קרטונים${u ? ` <span class="mut">(${n0(u)} יחידות)</span>` : ""}` : `בתעודה <b>${n0(d.qty)}</b> יחידות`;
}
function docGuess(d) { // הצעות לפריט שלא זוהה: מילים משותפות, עדיפות לספק הזה
  const w = [...new Set(d.name.replace(/["'׳״.,()\-/]/g, " ").split(/\s+/).filter((x) => x.length > 1))]; if (!w.length) return [];
  return items.map((i) => ({ i, n: w.filter((x) => i.name.includes(x)).reduce((s, x) => s + (/\d/.test(x) ? 1 : 2), 0) })).filter((x) => x.n >= Math.max(3, w.length)).sort((a, b) => b.n - a.n).slice(0, 4).map((x) => x.i);
}
function docHtml(r, docs, open) {
  if (!docs.length) return ""; const left = docs.filter((d) => !d.line_id && !d.missing), miss = docs.filter((d) => d.missing), done = docs.length - left.length - miss.length;
  if (!open) return miss.length ? `<div class="card"><h2 class="warntxt">בתעודה ולא הגיע (${miss.length})</h2>${miss.map((d) => `<div>${esc(d.name)} · ${docQty(d)}</div>`).join("")}</div>` : "";
  const sname = (r.doc_supplier || "").trim(), first = sname.split(/\s+/).filter((x) => x.length > 2 && !["חברת", "שיווק", "תעשיות"].includes(x)), odd = first.length && !first.some((x) => r.supplier.includes(x));
  const row = (d) => { const it = itemByKey(d.item_key), nm = it?.name || d.name; return `<div class="pline ${d.missing ? "red" : it ? "" : "part"}" data-d="${d.id}"><div class="grow"><b>${esc(nm)}</b>${it && it.name !== d.name ? `<div class="mut">בתעודה: ${esc(d.name)}</div>` : ""}${d.name_orig ? `<div class="mut" dir="auto">${esc(d.name_orig)}</div>` : ""}<div class="mut">${d.barcode ? `ברקוד ${esc(d.barcode)}` : d.sku ? `מק"ט ספק ${esc(d.sku)}` : "בלי ברקוד בתעודה"}</div>
    ${it ? "" : `<div class="warntxt">לא זוהה אצלנו. בבדיקה בוחרים את הפריט</div>`}<div class="ord">${docQty(d)}</div>
    <div class="row">${d.missing ? `<b class="warntxt">לא הגיע</b><button data-a="undo">ביטול</button>` : `<button class="pri" data-a="chk">בדיקה</button><button data-a="missing">לא הגיע</button><button data-a="drop">לא פריט</button>`}</div></div></div>`; };
  return `<div class="card" id="docb"><div class="row"><h2 class="grow">מהתעודה: נבדקו ${done + miss.length} מתוך ${docs.length}</h2>${left.length ? scanBtn("dscan", "סריקת מוצר") : ""}</div>${sname || r.doc_no ? `<div class="mut">${esc([sname, r.doc_no && `מסמך ${r.doc_no}`].filter(Boolean).join(" · "))}</div>` : ""}
    ${odd ? `<div class="warntxt">על המסמך כתוב ${esc(sname)}, והקבלה נפתחה על ${esc(r.supplier)}. לבדוק שזה הספק הנכון</div>` : ""}${r.doc_note ? `<div class="warntxt">לא היה קריא: ${esc(r.doc_note)}</div>` : ""}
    <div class="mut">הקריאה יכולה לטעות. סופרים כל פריט, ומשווים גם למסמך עצמו</div>${done + miss.length ? "" : `<button id="rda">לקרוא הכול מחדש</button>`}${left.length ? "" : `<b class="res">✔ כל השורות נבדקו</b>`}</div>${left.map(row).join("")}${miss.length ? `<details ${left.length ? "" : "open"}><summary>לא הגיעו (${miss.length})</summary>${miss.map(row).join("")}</details>` : ""}`;
}

/* ---------- סריקת ברקוד במצלמה: הזמנה, זיכוי, חזרה, קבלת סחורה, ליקוט ומחסן ---------- */
const ICO_SCAN = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>`;
const scanBtn = (id, text = "סריקת ברקוד") => `<button type="button" class="scanb" id="${id}">${ICO_SCAN} ${text}</button>`;
let links = new Map(); // ברקודים שהמחסנאי חיבר לפריט שלנו
function byCode(raw, list = items, get = (i) => i.barcode) { // אפסים בהתחלה לא משנים. ברקוד של קרטון (14 ספרות) מוביל לפריט שבתוכו
  const c = String(raw || "").trim(), z = (x) => String(x || "").trim().replace(/^0+/, ""); if (!z(c)) return [];
  if (list === items && links.has(z(c))) { const i = itemByKey(links.get(z(c))); if (i) return [i]; }
  const ex = list.filter((i) => z(get(i)) === z(c)); if (ex.length || !/^\d{14}$/.test(c)) return ex;
  return list.filter((i) => { const b = String(get(i) || "").trim(); return /^\d{8,13}$/.test(b) && b.padStart(13, "0").slice(0, 12) === c.slice(1, 13); });
}
let zxLoad = null;
const loadZx = () => (zxLoad ||= new Promise((ok, no) => { const t = document.createElement("script"); t.src = "zxing.js?v=1"; t.onload = () => ok(window.ZXing); t.onerror = () => { zxLoad = null; no(new Error("הסורק לא נטען, נסו שוב")); }; document.head.appendChild(t); }));
async function codeReader() { // כרום באנדרואיד קורא לבד. באייפון ובשאר נטענת ספרייה מהאתר שלנו
  const F = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "itf"];
  try { const have = "BarcodeDetector" in window ? await BarcodeDetector.getSupportedFormats() : []; if (have.includes("ean_13")) { const d = new BarcodeDetector({ formats: F.filter((f) => have.includes(f)) }); return async (cv) => (await d.detect(cv))[0]?.rawValue || ""; } } catch {}
  const Z = await loadZx(), B = Z.BarcodeFormat, r = new Z.MultiFormatReader(); r.setHints(new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [B.EAN_13, B.EAN_8, B.UPC_A, B.UPC_E, B.CODE_128, B.ITF]], [Z.DecodeHintType.TRY_HARDER, true]]));
  return async (cv) => { try { return r.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))).getText(); } catch { return ""; } finally { r.reset(); } };
}
function openScan(onCode, title = "סריקת ברקוד") { // onCode(code, s): s.panel לתשובה, s.next() לסריקה הבאה, s.close() לסיום
  $("#scan")?._close?.();
  const el = document.createElement("div"); el.id = "scan"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", title);
  el.innerHTML = `<div class="sch"><b class="grow">${title}</b><button type="button" id="sct" hidden>פנס</button><button type="button" id="scx">סגירה</button></div><div class="scv"><video playsinline muted autoplay></video><i></i></div><div id="scm" class="scm">פותח מצלמה...</div><div id="scp"></div>
    <form id="scf" class="row"><input inputmode="numeric" placeholder="או להקליד ברקוד" autocomplete="off" aria-label="ברקוד" class="grow"><button>חיפוש</button></form>`;
  document.body.appendChild(el); const v = el.querySelector("video"), cv = document.createElement("canvas"), m = $("#scm"), inp = el.querySelector("#scf input");
  let stream = null, live = true, paused = false, last = "", tm = 0;
  const close = () => { if (!live) return; live = false; clearTimeout(tm); stream?.getTracks().forEach((t) => t.stop()); removeEventListener("hashchange", close); el.remove(); };
  const s = { panel: $("#scp"), msg: (t) => { m.textContent = t; }, close, next: () => { s.panel.innerHTML = ""; el.classList.remove("got"); inp.value = ""; last = ""; paused = false; m.textContent = stream ? "לכוון את הקו לברקוד" : "אפשר להקליד ברקוד"; } };
  const got = (c) => { paused = true; el.classList.add("got"); navigator.vibrate?.(60); onCode(c, s); };
  el._close = close; addEventListener("hashchange", close); $("#scx").onclick = close;
  $("#scf").onsubmit = (e) => { e.preventDefault(); const c = inp.value.trim(); if (c) got(c); };
  (async () => {
    if (OLD_APP) { s.msg("כדי לסרוק צריך את האפליקציה החדשה. אפשר גם להקליד ברקוד."); s.panel.innerHTML = `<a class="btn gold" href="${APK_URL}">עדכון האפליקציה</a>`; return; }
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
      const [st, read] = await Promise.all([navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } }).then((x) => { stream = x; if (!live) x.getTracks().forEach((t) => t.stop()); return x; }), codeReader()]);
      if (!live) return; v.srcObject = st; await v.play().catch(() => {}); if (!paused) s.msg("לכוון את הקו לברקוד");
      const tr = st.getVideoTracks()[0]; if (tr.getCapabilities?.().torch) { let on = false; $("#sct").hidden = false; $("#sct").onclick = () => { on = !on; tr.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); }; }
      const tick = async () => { if (!live) return;
        if (!paused && v.videoWidth) { const w = v.videoWidth, h = v.videoHeight, sh = Math.round(h * 0.6), k = Math.min(1, 1000 / w); cv.width = w * k; cv.height = sh * k; cv.getContext("2d", { willReadFrequently: true }).drawImage(v, 0, (h - sh) / 2, w, sh, 0, 0, cv.width, cv.height);
          const c = await read(cv).catch(() => ""); if (!live) return; if (c && c === last && !paused) got(c); else if (c) last = c; } // פעמיים אותו מספר, כדי שלא תיכנס קריאה שגויה
        tm = setTimeout(tick, 120); }; tick();
    } catch (e) { if (!live) return; stream?.getTracks().forEach((t) => t.stop()); stream = null; s.msg(e.name === "NotAllowedError" ? "אין אישור למצלמה. צריך לאשר מצלמה לאתר בהגדרות הדפדפן, או להקליד ברקוד." : e.name === "NotFoundError" || e.message === "no camera" ? "לא נמצאה מצלמה. אפשר להקליד ברקוד." : `המצלמה לא נפתחה. אפשר להקליד ברקוד.`); }
  })();
  return s;
}
const scanList = (s, hits, pick) => { s.msg("יש כמה פריטים עם הברקוד הזה. איזה מהם?"); s.panel.innerHTML = `<div class="ires">${hits.slice(0, 40).map((i, n) => `<button type="button" data-n="${n}">${esc(i.name)} <span class="mut">${esc(i.sort_name || "")} · מפתח ${esc(i.item_key)}</span></button>`).join("")}</div>`; s.panel.onclick = (e) => { const b = e.target.closest("[data-n]"); if (b) { s.panel.onclick = null; pick(hits[b.dataset.n]); } }; };
const scanNone = (s, code) => { s.msg(`הברקוד ${code} לא נמצא`); s.panel.innerHTML = `<button type="button" class="pri big">לסרוק שוב</button>`; s.panel.firstChild.onclick = () => s.next(); };
const scanItem = (onItem) => openScan((code, s) => { const h = byCode(code), ok = (i) => { s.close(); onItem(i); }; h.length === 1 ? ok(h[0]) : h.length ? scanList(s, h, ok) : scanNone(s, code); });
function scanOrder(after) { // סורקים, רושמים כמה, וממשיכים לפריט הבא
  let n = 0;
  openScan((code, s) => {
    const h = byCode(code), show = (it) => {
      const f = it.pack_qty ? "packs" : "units", l = cart[it.item_key] || { packs: 0, units: 0 }, was = Number(l[f]) || 0; s.msg(n ? `נוספו ${n} פריטים` : "כמה להזמין?");
      s.panel.innerHTML = `<form class="scit"><div class="row">${thumb(it, 64)}<div class="grow"><b>${esc(it.name)}</b><div class="mut">₪${money(priceOf(it))} ליח'${it.pack_qty ? ` · ${Number(it.pack_qty)} באריזה` : ""}</div></div></div>${was ? `<div class="warntxt">כבר בסל: ${n0(was)} ${f === "packs" ? "אריזות" : "יחידות"}. הכמות כאן תחליף אותה</div>` : ""}
        <label>${f === "packs" ? "אריזות" : "יחידות"}<input name="q" inputmode="decimal" value="${was || ""}" autocomplete="off"></label><div class="row"><button class="pri grow">הוספה וסריקת הבא</button><button type="button" data-skip>דילוג</button></div></form>`;
      const fm = s.panel.querySelector("form"); fm.q.focus(); fm.q.select(); fm.querySelector("[data-skip]").onclick = () => s.next();
      fm.onsubmit = (e) => { e.preventDefault(); const q = numIn(fm.q.value); if (!(q > 0)) return toast("צריך לרשום כמות"); setLine(it.item_key, { ...l, [f]: q }); n++; after(); s.next(); s.msg(`נוסף: ${it.name}, ${n0(q)} ${f === "packs" ? "אריזות" : "יחידות"}. לסרוק את הבא`); };
    };
    h.length === 1 ? show(h[0]) : h.length ? scanList(s, h, show) : scanNone(s, code);
  }, "הזמנה בסריקה");
}

function itemPicker(box, onPick, ph = "שם פריט או ברקוד", prefer = () => null) { // prefer: הפריטים של הספק, מופיעים ראשונים
  box.innerHTML = `<div class="row iqr"><input data-iq class="grow" placeholder="${ph}" autocomplete="off"><button type="button" class="scanb" data-scan>${ICO_SCAN} סריקה</button></div><div class="ires"></div>`;
  const q = box.querySelector("input"), res = box.querySelector(".ires"); let hits = [];
  const find = (t) => { const w = t.trim().split(/\s+/).filter(Boolean); if (!w.length) return []; const ex = /^\d{6,14}$/.test(t.trim()) ? byCode(t) : []; return ex.length ? ex : items.filter((i) => w.every((x) => i.name.includes(x) || (i.barcode || "").includes(x) || i.item_key.includes(x))).sort((a, b) => (prefer()?.has(b.item_key) || 0) - (prefer()?.has(a.item_key) || 0)).slice(0, 12); };
  const list = () => { res.innerHTML = hits.map((i, n) => `<button type="button" data-n="${n}">${esc(i.name)} <span class="mut">${prefer()?.has(i.item_key) ? "" : esc(itemSupplier(i)) + " · "}${esc(i.barcode || "")}</span></button>`).join(""); };
  const own = () => { const p = prefer(); if (q.value.trim() || !p?.size) return; hits = items.filter((i) => p.has(i.item_key)).slice(0, 150); list(); res.insertAdjacentHTML("afterbegin", `<div class="mut">מה שקונים מהספק הזה:</div>`); res.classList.add("long"); };
  const choose = (i) => { q.value = i.name; res.innerHTML = ""; onPick(i); };
  q.oninput = () => { onPick(null); hits = find(q.value); if (hits.length === 1 && /^\d{6,14}$/.test(q.value.trim()) && byCode(q.value)[0] === hits[0]) return choose(hits[0]); res.classList.remove("long"); list(); if (!q.value.trim()) own(); }; q.onfocus = own;
  q.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); if (hits.length === 1) choose(hits[0]); } }; // קורא ברקוד שולח Enter
  res.onclick = (e) => { const b = e.target.closest("button"); if (b) choose(hits[b.dataset.n]); };
  box.querySelector("[data-scan]").onclick = () => scanItem((i) => { if (!q.isConnected) return; choose(i); [...(box.closest("form") || document).querySelectorAll('input[inputmode="decimal"]')].find((x) => box.compareDocumentPosition(x) & 4 && !x.value && x.offsetParent)?.focus(); });
  return { input: q, choose };
}

function lineForm(id, l, done, supplier, dl = null, pre = null) { // dl: שורה מהתעודה. pre: פריט שנסרק
  const box = $("#lf"); let it = l?.item_key ? itemByKey(l.item_key) || { item_key: l.item_key, name: l.item_name } : dl ? itemByKey(dl.item_key) || null : pre, photos = [...(l?.photos || [])];
  box.innerHTML = `<form class="card gform" id="gf"><h2>${l ? "תיקון פריט" : dl ? "בדיקת פריט מהתעודה" : "פריט שהגיע"}</h2>
    ${dl ? `<div><b>${esc(dl.name)}</b><div class="ord">${docQty(dl)}</div>${it ? "" : `<div class="warntxt">לא זוהה. בוחרים את הפריט שלנו:</div><div class="ires" id="dgs">${docGuess(dl).map((i) => `<button type="button" data-k="${esc(i.item_key)}">${esc(i.name)} <span class="mut">${esc(i.barcode || "")}</span></button>`).join("")}</div>`}</div>` : ""}
    <div class="row">${camBtn("lp", "צילום הסחורה")}<span id="lph">${photoBox(photos, true)}</span></div><div class="mut">לצלם כך שרואים את הברקוד, התוקף והכשרות</div>
    <div id="ip"></div><div class="mut" id="newit" hidden>המוצר לא קיים במערכת. ייכנס לפי השם שכתבתם, והמשרד יקבל התראה לפתוח אותו</div>
    ${dl && (dl.barcode || dl.sku) ? `<label class="ck" id="dlk" ${it ? "hidden" : ""}><input type="checkbox" name="link" checked> ${dl.barcode ? `לחבר את הברקוד ${esc(dl.barcode)}` : `לחבר את מק"ט הספק ${esc(dl.sku)}`} לפריט הזה מעכשיו</label>` : ""}
    ${dl ? `<button type="button" id="allin">ספרתי, הגיע הכול כמו בתעודה</button>` : ""}<div class="grid2"><label>אריזות<input name="packs" inputmode="decimal" value="${l && l.packs > 0 ? Number(l.packs) : ""}"></label><label>יחידות באריזה<input name="pack_qty" inputmode="decimal" value="${l ? Number(l.pack_qty) || "" : ""}"></label>
      <label>יחידות בודדות<input name="units" inputmode="decimal" value="${l && l.units > 0 ? Number(l.units) : ""}"></label><label>מתוכן שבור או פגום<input name="damaged_units" inputmode="decimal" value="${l && l.damaged_units > 0 ? Number(l.damaged_units) : ""}"></label>
      <label>סה"כ יחידות בתעודה<input name="expected_units" inputmode="decimal" value="${l?.expected_units != null ? Number(l.expected_units) : dl ? docUnits(dl, it) ?? "" : ""}"></label><label>תוקף<input name="expiry" type="date" value="${l?.expiry || ""}"></label></div>
    <label class="ck"><input type="checkbox" name="no_expiry" ${l?.no_expiry ? "checked" : ""}> מוצר בלי תוקף</label>
    <label>כשרות<input name="kosher" list="kosh" value="${esc(l?.kosher || "")}"></label><datalist id="kosh">${["בד\"ץ העדה החרדית", "הרב לנדא", "חתם סופר", "בד\"ץ בית יוסף", "הרב רובין", "הרב מחפוד", "הרבנות", "לא מזון"].map((k) => `<option value="${esc(k)}">`).join("")}</datalist>
    <div class="row"><b>כשר לפסח?</b>${["כן", "לא"].map((p) => `<label class="ck"><input type="radio" name="pesach" value="${p}" ${l?.pesach === p ? "checked" : ""}> ${p}</label>`).join("")}</div>
    <label>לא מקבלים את הפריט, הסיבה<input name="refuse_note" list="rfs" value="${esc(l?.refuse_note || "")}" placeholder="ריק = מקבלים"></label><datalist id="rfs"><option value="אין כשרות"><option value="לא הוזמן"><option value="הגיע פגום"></datalist>
    <label>הערה<input name="remark" value="${esc(l?.remark || "")}"></label>
    <div class="row"><button class="pri" id="lsv">שמירה</button><button type="button" id="lcx">ביטול</button></div></form>`;
  let expTouched = false; const allIn = () => { const b = $("#allin"); if (b) b.hidden = docUnits(dl, it) == null; };
  const f = $("#gf"), pick = itemPicker($("#ip"), (i) => { it = i; $("#newit").hidden = !!i || !pick?.input.value; if (i && !f.pack_qty.value) f.pack_qty.value = Number(i.pack_qty) || "";
    if (dl) { if (!expTouched) f.expected_units.value = docUnits(dl, i) ?? ""; if ($("#dlk")) $("#dlk").hidden = !!i && i.item_key === dl.item_key; allIn(); } }, undefined, () => supItems.get(supplier));
  if (l) pick.input.value = l.item_name; else if (it) pick.choose(it);
  if (dl) { if (!f.pack_qty.value && docPer(dl, it)) f.pack_qty.value = docPer(dl, it); else if (dl.per_pack) f.pack_qty.value = Number(dl.per_pack); f.expected_units.oninput = () => { expTouched = true; }; allIn();
    if (!it) pick.input.placeholder = "חיפוש הפריט אצלנו"; if ($("#dgs")) $("#dgs").onclick = (e) => { const b = e.target.closest("[data-k]"); if (b) { pick.choose(itemByKey(b.dataset.k)); $("#dgs").innerHTML = ""; } };
    $("#allin").onclick = () => { const u = docUnits(dl, it), p = numIn(f.pack_qty.value) || 0, k = p > 0 ? Math.floor(u / p) : 0; f.packs.value = k || ""; f.units.value = u - k * p || ""; }; }
  $("#lp").onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = ""; $("#lsv").disabled = true; toast("מעלה...");
    try { photos.push(...(await uploadPhotos(id, files))); if (!$("#lph")) return; $("#lph").innerHTML = photoBox(photos, true); fillPhotos(box);
      if (!it && "BarcodeDetector" in window) for (const x of files) { const c = await new BarcodeDetector().detect(await createImageBitmap(x)).catch(() => []); const hs = c.map((k) => byCode(k.rawValue)).find((x) => x.length === 1), hit = hs?.[0]; if (hit) { pick.choose(hit); toast("הפריט זוהה מהברקוד"); break; } }
    } catch (x) { rpcErr(x); } finally { if ($("#lsv")) $("#lsv").disabled = false; }
  };
  $("#lph").onclick = (e) => { const b = e.target.closest("[data-delph]"); if (b) { photos = photos.filter((p) => p !== b.dataset.delph); $("#lph").innerHTML = photoBox(photos, true); fillPhotos(box); } };
  $("#lcx").onclick = () => { box.innerHTML = ""; };
  f.onsubmit = (e) => { e.preventDefault(); busy($("#lsv"), async () => {
    const v = Object.fromEntries(new FormData(f)), nums = {};
    for (const k of ["packs", "pack_qty", "units", "damaged_units", "expected_units"]) { nums[k] = numIn(v[k]); if (Number.isNaN(nums[k])) throw new Error("צריך לרשום כמות במספרים"); }
    if (!photos.length) throw new Error("קודם מצלמים את הסחורה");
    const nm = pick.input.value.trim() || dl?.name || "", p = { ...nums, item_key: it?.item_key || "", item_name: nm, expiry: v.expiry, no_expiry: !!v.no_expiry, kosher: v.kosher, pesach: v.pesach || "", refuse_note: v.refuse_note, remark: v.remark, photos };
    if (dl) { const lk = !!v.link && !!it && it.item_key !== dl.item_key; await rpc("doc_line_receive", { p_receipt: id, p_doc: dl.id, p, p_link: lk }); if (lk && /^\d{6,14}$/.test(dl.barcode)) links.set(dl.barcode.replace(/^0+/, ""), it.item_key); }
    else await rpc("goods_line_save", { p_receipt: id, p_line: l?.id ?? null, p });
    await done();
  }); };
  box.scrollIntoView({ block: "start" }); fillPhotos(box);
}

function printGoods(r, lines, rets, miss = []) {
  const w = printWin(); if (!w) return toast("הדפדפן חסם חלון הדפסה");
  const ok = lines.filter((l) => !l.refused), bad = lines.filter((l) => l.refused), took = rets.filter((b) => b.receipt_id === r.id), skip = rets.filter((b) => b.receipt_id !== r.id);
  w.document.write(`<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>אישור קבלת סחורה ${r.id}</title><style>@page{size:A4;margin:12mm}body{font-family:Heebo,Arial,sans-serif;max-width:190mm;margin:0 auto;color:#111;font-size:13px}h1{margin:0;font-size:24px}h2{font-size:16px;margin:16px 0 4px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #999;padding:5px 6px;text-align:right}th{background:#eee}tr{break-inside:avoid}.n{font-weight:700;font-size:15px}.red{border:3px solid #c00;padding:8px;margin-top:16px;break-inside:avoid}.red h2{color:#c00;margin-top:0;font-size:20px}.sig{display:flex;gap:30px;margin-top:30px;break-inside:avoid}.sig div{flex:1}.sig span{display:block;border-bottom:1px solid #111;height:38px;margin-bottom:4px}</style></head><body>
    <img src="${location.origin}${location.pathname.replace(/[^/]*$/, "")}logo.png?v=3" style="height:56px;float:left"><h1>אישור קבלת סחורה ${r.id}</h1>
    <div>עינבר שיווק והפצה בע"מ</div><p><b>ספק:</b> ${esc(r.supplier)} · <b>תאריך:</b> ${dmy(ilDay(r.created_at))} · <b>תעודת משלוח:</b> ${esc(r.note_no || "לא נרשמה")}</p>
    <h2>התקבל</h2>${ok.length ? `<table><thead><tr><th>פריט</th><th>ברקוד</th><th>התקבל, ביחידות</th><th>תוקף</th><th>כשרות</th><th>פסח</th><th>הערות</th></tr></thead><tbody>${ok.map((l) => `<tr><td>${esc(l.item_name)}</td><td>${esc(l.barcode)}</td><td class="n">${n0(l.accepted_units)}</td><td>${l.expiry ? dmy(l.expiry) : "אין"}</td><td>${esc(l.kosher)}</td><td>${esc(l.pesach)}</td><td>${[l.damaged_units > 0 ? `פגום ${n0(l.damaged_units)}, לא התקבל` : "", l.expected_units != null && Number(l.expected_units) !== Number(l.total_units) ? `בתעודה ${n0(l.expected_units)}` : "", esc(l.remark)].filter(Boolean).join(" · ")}</td></tr>`).join("")}</tbody></table>` : "<p>לא התקבלה סחורה</p>"}
    ${bad.length ? `<div class="red"><h2>לא התקבל, חזר עם הנהג</h2><table><thead><tr><th>פריט</th><th>ברקוד</th><th>יחידות</th><th>תוקף</th><th>הסיבה</th></tr></thead><tbody>${bad.map((l) => `<tr><td>${esc(l.item_name)}</td><td>${esc(l.barcode)}</td><td class="n">${n0(l.total_units)}</td><td>${l.expiry ? dmy(l.expiry) : ""}</td><td>${esc([l.short_text, l.refuse_note].filter(Boolean).join(" · "))}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${miss.length ? `<div class="red"><h2>בתעודה ולא הגיע</h2><table><thead><tr><th>פריט</th><th>ברקוד</th><th>כמות בתעודה</th></tr></thead><tbody>${miss.map((d) => `<tr><td>${esc(d.name)}</td><td>${esc(d.barcode)}</td><td class="n">${d.qty == null ? "לא נקרא" : `${n0(d.qty)} ${d.qty_kind === "קרטון" ? "קרטונים" : d.qty_kind === "יחידה" ? "יחידות" : ""}`}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${took.length ? `<h2>חזרות שהנהג לקח, לזיכוי</h2><table><thead><tr><th>פריט</th><th>יחידות</th><th>הסיבה</th></tr></thead><tbody>${took.map((b) => `<tr><td>${esc(b.item_name)}</td><td class="n">${n0(b.units)}</td><td>${esc(b.reason)}</td></tr>`).join("")}</tbody></table>` : ""}
    ${skip.length ? `<p><b>חזרות שהנהג לא לקח:</b> ${skip.map((b) => `${esc(b.item_name)} ${n0(b.units)} (${esc(b.skip_reason)})`).join(", ")}</p>` : ""}${r.remarks ? `<p><b>הערות:</b> ${esc(r.remarks)}</p>` : ""}
    <div class="sig"><div><span></span>חתימת המחסנאי: ${esc(r.received_by_name)}</div><div><span></span>חתימת הנהג: ${esc(r.driver_name)}</div></div><script>onload=()=>print()<\/script></body></html>`);
  w.document.close();
}

/* אחסון: אחרי שהנהג השתחרר */
function storeHtml(lines) {
  const a = lines.filter((l) => l.accepted_units > 0 && !l.stored_at); if (!a.length) return "";
  return `<h2>איפה הסחורה עומדת? (${a.length})</h2>${a.map((l) => `<form class="card" data-store="${l.id}"><b>${esc(l.item_name)}</b> · ${n0(l.accepted_units)} יחידות${l.expiry ? ` · תוקף ${dmy(l.expiry)}` : ""}
    <div class="row"><label>כמה למטה<input name="dn" inputmode="decimal"></label><label>מקום למטה<input name="pd" placeholder="לדוגמה א-3"></label><label>השאר למעלה, מקום<input name="pu" placeholder="לדוגמה ג-7"></label><button class="pri">שמירה</button></div></form>`).join("")}`;
}
async function bindStore(lines, again) {
  const fs = [...view.querySelectorAll("[data-store]")]; if (!fs.length) return;
  fs.forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector("button"), async () => { const q = numIn(f.dn.value) ?? 0; if (Number.isNaN(q)) throw new Error("צריך לרשום כמות במספרים"); await rpc("goods_store", { p_line: Number(f.dataset.store), p_place_down: f.pd.value, p_units_down: q, p_place_up: f.pu.value }); toast("נשמר"); again(); }); }; });
  const keys = lines.map((l) => l.item_key).filter(Boolean); if (!keys.length) return;
  try { await loadPlaces(); } catch {}
  const { data } = await sb.from("shelf_stock").select("item_key,level,place").in("item_key", keys).order("updated_at", { ascending: false });
  fs.forEach((f) => { const l = lines.find((x) => String(x.id) === f.dataset.store), at = (v) => (data || []).find((s) => s.item_key === l.item_key && s.level === v)?.place || ""; if (l.item_key) { const h = homePlace.get(l.item_key) || at("למטה"); if (h && !f.querySelector(".ord")) f.querySelector(".row").insertAdjacentHTML("beforebegin", `<div class="ord">להביא למקום <b>${esc(h)}</b></div>`); f.pd.value ||= h; f.pu.value ||= at("למעלה"); } });
}

/* התאמה לחשבונית: נקלט רק מה שגם התקבל וגם מופיע בחשבונית */
function matchHtml(r, lines) {
  return `<h2>התאמה לחשבונית הספק</h2><div class="card" id="gm"><div class="row"><label>מספר חשבונית<input id="gmi" value="${esc(r.invoice_no)}"></label>${camBtn("gmp", "סריקת החשבונית", true)}<span id="gmph">${photoBox(r.invoice_photos, true)}</span></div>
    <table><thead><tr><th>פריט</th><th>התקבל</th><th>בחשבונית</th><th>לקלוט</th><th>הפרש</th></tr></thead><tbody>${lines.map((l) => `<tr data-m="${l.id}"><td>${esc(l.item_name)}${l.refused ? ` <span class="warntxt">לא התקבל</span>` : ""}</td><td>${n0(l.accepted_units)}</td><td><input inputmode="decimal" style="width:90px" value="${l.invoice_units != null ? Number(l.invoice_units) : ""}"></td><td class="bk"></td><td class="df"></td></tr>`).join("")}</tbody></table>
    <label>בחשבונית ולא הגיע בכלל, או הערה אחרת<input id="gmn" value="${esc(r.match_note)}"></label>
    ${r.matched_at ? `<div class="mut">הותאם על ידי ${esc(r.matched_by_name)}, ${dmy(ilDay(r.matched_at))}</div>` : ""}<div class="row"><button class="pri" id="gms">שמירת ההתאמה</button><button id="gmb">החזרה למחסן לתיקון</button></div></div>`;
}
function bindMatch(r, lines, again) {
  let ph = [...r.invoice_photos]; const rows = [...$("#gm").querySelectorAll("tr[data-m]")];
  const calc = () => rows.forEach((t) => { const l = lines.find((x) => String(x.id) === t.dataset.m), v = numIn(t.querySelector("input").value), g = Number(l.accepted_units), ok = v != null && !Number.isNaN(v); t.querySelector(".bk").innerHTML = ok ? `<b>${n0(Math.min(v, g))}</b>` : ""; t.querySelector(".df").innerHTML = !ok ? "" : v > g ? `<span class="warntxt">לא לקלוט ${n0(v - g)}, לדרוש זיכוי</span>` : v < g ? `<span class="warntxt">התקבלו ${n0(g - v)} שלא בחשבונית</span>` : "תואם"; });
  rows.forEach((t) => (t.querySelector("input").oninput = calc)); calc();
  $("#gmp").onchange = async (e) => { const fl = [...e.target.files]; e.target.value = ""; try { toast("מעלה..."); ph.push(...(await uploadPhotos(r.id, fl))); $("#gmph").innerHTML = photoBox(ph, true); fillPhotos(); } catch (x) { rpcErr(x); } };
  $("#gmph").onclick = (e) => { const b = e.target.closest("[data-delph]"); if (b) { ph = ph.filter((p) => p !== b.dataset.delph); $("#gmph").innerHTML = photoBox(ph, true); fillPhotos(); } };
  $("#gms").onclick = (e) => busy(e.target, async () => {
    const v = rows.map((t) => ({ id: Number(t.dataset.m), invoice_units: numIn(t.querySelector("input").value) })); if (v.some((x) => x.invoice_units == null || Number.isNaN(x.invoice_units))) throw new Error("צריך לרשום כמות בחשבונית לכל פריט. פריט שלא בחשבונית: 0");
    toast(await rpc("goods_match", { p_receipt: r.id, p_invoice: $("#gmi").value, p_lines: v, p_photos: ph, p_note: $("#gmn").value })); again(); });
  $("#gmb").onclick = (e) => { const why = prompt("מה לתקן?"); if (why) busy(e.target, async () => { await rpc("goods_reopen", { p_receipt: r.id, p_reason: why }); again(); }); };
}

async function showReturns() {
  if (!canReceive()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>קבלת סחורה</h1>${goodsTabs("#goods-returns")}<form class="card gform" id="bf"><h2>חזרה חדשה לספק</h2><div id="bip"></div>
    <div class="row"><label class="grow">ספק<input name="sup" list="sups" autocomplete="off" required></label><label>יחידות<input name="units" inputmode="decimal" required></label><label class="grow">סיבה<input name="why" list="bw"></label><button class="pri">הוספה</button></div></form>
    <datalist id="sups">${supplierNames().map((s) => `<option value="${esc(s)}">`).join("")}</datalist><datalist id="bw"><option value="פג תוקף"><option value="פגום"><option value="חזר מלקוח"></datalist><div id="bl"></div>`;
  const f = $("#bf"); let it = null; const pick = itemPicker($("#bip"), (i) => { it = i; if (i) f.sup.value = itemSupplier(i) || f.sup.value; }, undefined, () => supItems.get(f.sup.value)); loadSuppliers().then(() => f.isConnected && supCombo(f.sup));
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector(".pri"), async () => { const u = numIn(f.units.value); if (!u) throw new Error("כמות לא תקינה"); await rpc("return_add", { p_supplier: f.sup.value, p_key: it?.item_key || "", p_name: pick.input.value, p_units: u, p_reason: f.why.value }); showReturns(); }); };
  const { data, error } = await sb.from("supplier_returns").select("*").order("supplier").order("id", { ascending: false }).limit(1000);
  if (!$("#bl")) return; if (error) return ($("#bl").innerHTML = `<div class="empty">הטעינה נכשלה</div>`);
  const sec = (t, st) => { const a = data.filter((b) => b.status === st); return a.length ? `<h2>${t} (${a.length})</h2><table><thead><tr><th>ספק</th><th>פריט</th><th>יחידות</th><th>סיבה</th><th>נרשם</th><th></th></tr></thead><tbody>${a.map((b) => `<tr data-r="${b.id}"><td>${esc(b.supplier)}</td><td>${esc(b.item_name)}</td><td>${n0(b.units)}</td><td>${esc(b.reason)}${b.skip_reason && st === "ממתין לנהג" ? `<div class="warntxt">הנהג לא לקח: ${esc(b.skip_reason)}</div>` : ""}</td><td>${dmy(ilDay(b.created_at))}</td><td>${st === "ממתין לנהג" ? `<button data-a="del">מחיקה</button>` : `<a href="#goods/${b.receipt_id}">קבלה ${b.receipt_id}</a> ${st === "זוכה" ? `זיכוי ${esc(b.credit_no)}` : isStaff() ? `<button data-a="cr">התקבל זיכוי</button>` : ""}`}</td></tr>`).join("")}</tbody></table>` : ""; };
  $("#bl").innerHTML = sec("מחכות לנהג", "ממתין לנהג") + sec("הנהג לקח, מחכות לזיכוי", "נלקח") + sec("זוכו", "זוכה") || `<div class="empty">אין חזרות</div>`;
  $("#bl").onclick = (e) => { const b = e.target.closest("button[data-a]"); if (!b) return; const id = Number(b.closest("tr").dataset.r); if (b.dataset.a === "del") { if (confirmTwice(b)) busy(b, async () => { await rpc("return_delete", { p_return: id }); showReturns(); }); } else { const n = prompt("מספר הזיכוי:"); if (n) busy(b, async () => { await rpc("return_credit", { p_return: id, p_credit: n }); showReturns(); }); } };
}

async function showRules() {
  if (!canReceive()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>קבלת סחורה</h1>${goodsTabs("#goods-rules")}<div class="card">מינימום תוקף הוא מספר הימים שצריכים להישאר ביום שהסחורה מגיעה. פחות מזה מקבל חותמת אדומה ולא נקלט.</div><input id="rq" placeholder="חיפוש ספק" style="margin:10px 0"><div id="rl"></div>`;
  const [{ data, error }, cr] = await Promise.all([sb.from("supplier_rules").select("*"), sb.from("supplier_credits").select("supplier,pct,full_items")]); if (!$("#rl")) return; if (error || cr.error) return ($("#rl").innerHTML = `<div class="empty">הטעינה נכשלה</div>`);
  await loadSuppliers(); if (!$("#rl")) return; const ed = isStaff(), adm = me.role === "admin", credits = new Map(cr.data.map((x) => [x.supplier, { pct: Number(x.pct), full: x.full_items || [] }])), all = [...new Set([...supplierNames(data), ...credits.keys()])].sort((a, b) => a.localeCompare(b, "he"));
  const row = (s) => { const x = data.find((d) => d.supplier === s), c = credits.get(s) || { pct: 100, full: [] };
    return `<div class="card suprow" data-s="${esc(s)}"><b>${esc(s)}</b><div class="grid2"><label>מינימום ימי תוקף${ed ? `<input name="d" inputmode="numeric" value="${x ? x.min_days : ""}" placeholder="לא הוגדר">` : `<div>${x ? x.min_days : "לא הוגדר"}</div>`}</label><label>הוראות למחסנאי${ed ? `<input name="t" value="${esc(x?.rules || "")}">` : `<div>${esc(x?.rules || "")}</div>`}</label>
      <label>זיכוי ללקוח על פגום או פג תוקף, באחוזים${adm ? `<input name="p" inputmode="decimal" value="${c.pct}">` : `<div>${c.pct}%</div>`}</label></div>
      ${c.full.length ? `<div class="mut">בזיכוי מלא: ${c.full.map((k) => `<span class="pill">${esc(itemByKey(k)?.name || k)}${adm ? ` <button type="button" class="link" data-un="${esc(k)}">הסרה</button>` : ""}</span>`).join(" ")}</div>` : ""}<div class="fip"></div>
      ${ed ? `<div class="row">${adm ? `<button type="button" data-a="fi">+ מוצר בזיכוי מלא</button>` : ""}<button class="pri" data-a="sv">שמירה</button></div>` : ""}</div>`; };
  const draw = () => { const w = heNorm($("#rq").value.trim()), hits = all.filter((s) => heNorm(s).includes(w)).sort((a, b) => ((credits.get(b)?.pct ?? 100) < 100) - ((credits.get(a)?.pct ?? 100) < 100)); $("#rl").innerHTML = hits.slice(0, 40).map(row).join("") + (hits.length > 40 ? `<div class="mut">מוצגים 40 מתוך ${hits.length}. אפשר לחפש לפי שם</div>` : ""); };
  const saveC = async (s, pct, full) => { await rpc("supplier_credit_save", { p_supplier: s, p_pct: pct, p_full: full }); credits.set(s, { pct, full }); };
  $("#rq").oninput = draw; draw();
  $("#rl").onclick = (e) => { const t = e.target.closest(".suprow"), un = e.target.closest("[data-un]"), b = e.target.closest("button[data-a]"); if (!t) return; const s = t.dataset.s, c = credits.get(s) || { pct: 100, full: [] };
    const again = () => { const d = document.createElement("div"); d.innerHTML = row(s); t.replaceWith(d.firstElementChild); };
    if (un) return busy(un, async () => { await saveC(s, c.pct, c.full.filter((k) => k !== un.dataset.un)); toast("הוסר"); again(); });
    if (!b) return;
    if (b.dataset.a === "fi") { const box = t.querySelector(".fip"); box.innerHTML = ""; itemPicker(box, (i) => { if (i) saveC(s, c.pct, [...new Set([...c.full, i.item_key])]).then(() => { toast("המוצר יזוכה במלואו"); again(); }, rpcErr); }, "איזה מוצר מזוכה במלואו?", () => supItems.get(s)); return; }
    busy(b, async () => { const d = t.querySelector("[name=d]").value.trim(), txt = t.querySelector("[name=t]").value, pi = t.querySelector("[name=p]"), pct = pi ? numIn(pi.value.replace("%", "")) : null;
      if (d !== "" && !/^\d+$/.test(d)) throw new Error("ימי התוקף צריכים להיות מספר"); if (d === "" && txt.trim()) throw new Error("צריך לרשום גם מינימום ימי תוקף");
      if (pi && !(pct >= 0 && pct <= 100 && pi.value.trim() !== "")) throw new Error("אחוז הזיכוי צריך להיות בין 0 ל-100");
      if (d !== "") { await rpc("supplier_rule_save", { p_supplier: s, p_min_days: Number(d), p_rules: txt }); const o = data.find((x) => x.supplier === s); if (o) { o.min_days = Number(d); o.rules = txt; } else data.push({ supplier: s, min_days: Number(d), rules: txt }); }
      if (pi && pct !== c.pct) await saveC(s, pct, c.full); toast("נשמר"); }); };
}

/* ---------- סדר המחסן ומוצרים חדשים ---------- */
let whAisles = [], homePlace = new Map();
async function loadPlaces() { const [a, h] = await Promise.all([sb.from("wh_aisles").select("*").order("seq"), loadAll("item_places", "item_key,place", (q) => q.order("item_key"))]); whAisles = a.data || []; homePlace = new Map(h.map((x) => [x.item_key, x.place])); }
const aisleOf = (p) => heNorm(String(p || "").replace(/\d.*$/, "")); // "א-3" הוא מעבר א, מספר 3
function cmpPlace(a, b) { // לפי סדר ההליכה. בלי מקום: בסוף
  if (!a || !b) return (a ? 0 : 1) - (b ? 0 : 1);
  const k = (p) => { const s = aisleOf(p), i = whAisles.findIndex((x) => heNorm(x.name) === s); return [i < 0 ? 999 : i, s, (Number((/\d+/.exec(p) || [0])[0]) || 0) * (whAisles[i]?.back ? -1 : 1)]; }, x = k(a), y = k(b);
  return x[0] - y[0] || x[1].localeCompare(y[1], "he") || x[2] - y[2] || String(a).localeCompare(String(b), "he", { numeric: true });
}
function placesCard() {
  const ed = isStaff();
  $("#wp").innerHTML = `<form class="card gform" id="hpf"><h2>מקום קבוע לפריט</h2><div id="hpi"></div><div class="row"><label class="grow">מקום למטה<input name="p" placeholder="לדוגמה א-3"></label><button class="pri">שמירה</button></div><div class="mut">ל-${homePlace.size} פריטים כבר יש מקום קבוע</div></form>
    ${ed ? `<form class="card gform" id="aif"><h2>סדר ההליכה במחסן</h2><div class="mut">כותבים את המעברים לפי הסדר שהולכים בו, מופרדים בפסיק. הליקוט מסתדר לפי זה. כוכבית אחרי מעבר: הולכים בו מהמספר הגבוה לנמוך.</div><div class="row"><input class="grow" name="a" value="${esc(whAisles.map((x) => x.name + (x.back ? "*" : "")).join(", "))}" placeholder="א, ב*, ג, ד*"><button class="pri">שמירה</button></div></form>` : ""}`;
  let it = null; const f = $("#hpf"); itemPicker($("#hpi"), (i) => { it = i; f.p.value = i ? homePlace.get(i.item_key) || "" : ""; });
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector(".pri"), async () => { if (!it) throw new Error("צריך לבחור פריט מהרשימה"); await rpc("item_place_save", { p_key: it.item_key, p_place: f.p.value }); toast("נשמר"); await loadPlaces(); placesCard(); }); };
  if (ed) $("#aif").onsubmit = (e) => { e.preventDefault(); busy($("#aif button"), async () => { await rpc("aisles_save", { p: $("#aif").a.value.split(",").map((x) => x.trim()).filter(Boolean).map((x) => ({ name: x.replace(/\*/g, "").trim(), back: x.includes("*") })) }); toast("סדר המחסן נשמר"); await loadPlaces(); placesCard(); }); };
}
async function showNewItems() {
  if (!isStaff()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>קבלת סחורה</h1>${goodsTabs("#goods-new")}<div id="ni"><div class="sk"><i></i><i></i></div></div>`;
  let l; try { l = await rpc("new_items"); } catch (e) { $("#ni").innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; } if (!$("#ni")) return;
  const cats = [...new Set(items.map((i) => i.category).filter(Boolean))].sort();
  $("#ni").innerHTML = l.length ? `<div class="card">המוצרים האלה הגיעו למחסן ולא קיימים במערכת. מפתח הפריט צריך להיות אותו מפתח כמו בחשבשבת, ושם פותחים אותו בנפרד.</div><datalist id="cts">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist><datalist id="sups">${supplierNames().map((s) => `<option value="${esc(s)}">`).join("")}</datalist>${l.map((x) => `<form class="card gform" data-l="${x.line_id}"><div class="row">${photoBox(x.photos)}<span class="grow"><b>${esc(x.name)}</b><div class="mut">${esc(x.supplier)} · הגיעו ${n0(x.units)} · קיבל ${esc(x.received_by)}, ${dmy(ilDay(x.at))} · <a href="#goods/${x.receipt_id}">קבלה ${x.receipt_id}</a></div></span></div>
    <div class="grid2"><label>מפתח פריט<input name="k" required></label><label>שם<input name="n" value="${esc(x.name)}" required></label><label>ברקוד<input name="b" value="${esc(x.barcode)}"></label><label>ספק<input name="s" list="sups" value="${esc(x.supplier)}"></label><label>קטגוריה<input name="g" list="cts"></label><label>יחידות באריזה<input name="q" inputmode="decimal" value="${Number(x.pack_qty) || ""}" required></label><label>עלות ליחידה, לפני מע"מ<input name="c" inputmode="decimal" required></label><label>מחיר מכירה ליחידה, לפני מע"מ<input name="p" inputmode="decimal" required></label></div><div class="mut" data-m></div><button class="pri">פתיחת המוצר</button></form>`).join("")}` : `<div class="empty">אין מוצרים חדשים לפתיחה</div>`;
  fillPhotos();
  $("#ni").oninput = (e) => { const f = e.target.form; if (!f) return; const c = numIn(f.c.value), p = numIn(f.p.value); f.querySelector("[data-m]").textContent = c > 0 && p > 0 ? `רווח גולמי ${(((p - c) / p) * 100).toFixed(1)}%` : ""; };
  $("#ni").onsubmit = (e) => { e.preventDefault(); const f = e.target; busy(f.querySelector(".pri"), async () => { const [q, c, p] = [f.q, f.c, f.p].map((i) => numIn(i.value)); if (!(q > 0 && c > 0 && p > 0)) throw new Error("צריך לרשום מחיר, עלות וכמות באריזה"); await rpc("item_open", { p_line: +f.dataset.l, p_key: f.k.value, p_name: f.n.value, p_barcode: f.b.value, p_supplier: f.s.value, p_category: f.g.value, p_pack: q, p_price: p, p_cost: c }); toast("המוצר נפתח"); await loadData(); showNewItems(); refreshNewItems(); }); };
}
async function refreshNewItems() { const b = $("#newN"); if (!b) return; const { data } = await sb.rpc("new_items"); b.hidden = !data?.length; b.textContent = data?.length || ""; }

/* ---------- קבלות לחשבשבת: תעודת משלוח רכש, שמכניסה את הסחורה למלאי ---------- */
function saveText(name, text) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const saveHash = (f) => { saveText("IMOVEIN.PRM", f.prm); setTimeout(() => saveText("IMOVEIN.DOC", f.doc), 600); };
async function showGoodsHash() {
  if (!isStaff()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>קבלת סחורה</h1>${goodsTabs("#goods-hash")}<div id="gh"><div class="sk"><i></i><i></i></div></div>`;
  let l, sent; try { [l, sent] = await Promise.all([rpc("goods_hash_list"), sb.from("goods_receipts").select("id,supplier,hash_batch,hash_at").not("hash_at", "is", null).order("hash_batch", { ascending: false }).limit(200).then((x) => { if (x.error) throw x.error; return x.data; })]); } catch (e) { if ($("#gh")) $("#gh").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; }
  if (!$("#gh")) return; const ok = l.filter((x) => !x.problem), need = [...new Set(l.filter((x) => !x.account_key).map((x) => x.supplier))], bs = new Map(); sent.forEach((x) => bs.set(x.hash_batch, [...(bs.get(x.hash_batch) || []), x]));
  $("#gh").innerHTML = `<div class="card">כל קבלה נכנסת לחשבשבת כ"תעודת משלוח רכש", והסחורה נכנסת למלאי. את חשבונית הספק מפיקים אחר כך על בסיס התעודה, כדי שהמלאי לא ייכנס פעמיים.<div class="row"><b class="grow">${ok.length} קבלות מוכנות</b><button class="pri" id="ght" ${ok.length ? "" : "disabled"}>הורדת הקובץ</button></div></div>
    ${need.map((s) => `<form class="card row" data-s="${esc(s)}"><span class="grow"><b>${esc(s)}</b><div class="mut">מפתח החשבון של הספק בחשבשבת, פעם אחת</div></span><input name="k" style="max-width:140px" required><button>שמירה</button></form>`).join("")}
    ${l.length ? `<table><thead><tr><th>קבלה</th><th>ספק</th><th>תעודה</th><th>פריטים</th><th>יחידות</th><th></th></tr></thead><tbody>${l.map((x) => `<tr><td><a href="#goods/${x.id}">${x.id}</a></td><td>${esc(x.supplier)}</td><td>${esc(x.note_no)}</td><td>${x.lines}</td><td>${n0(x.units)}</td><td>${x.problem ? `<span class="warntxt">${esc(x.problem)}</span>` : "מוכן"}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">אין קבלות שמחכות</div>`}
    ${bs.size ? `<h2>קבצים שכבר ירדו</h2>${[...bs].map(([b, r]) => `<div class="card row" data-b="${b}"><span class="grow"><b>קובץ ${b}</b> · ${new Date(r[0].hash_at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}<div class="mut">קבלות ${r.map((x) => x.id).join(", ")}</div></span><button data-a="ag">הורדה שוב</button><button class="bad" data-a="un">לא נקלט, להחזיר</button></div>`).join("")}` : ""}`;
  $("#ght").onclick = (e) => busy(e.target, async () => { const f = await rpc("goods_hash_take"); if (!f) throw new Error("אין קבלות מוכנות"); saveHash(f); toast(`ירדו שני קבצים, ${f.receipts} קבלות`); showGoodsHash(); });
  $("#gh").onsubmit = (e) => { e.preventDefault(); const f = e.target; busy(f.querySelector("button"), async () => { await rpc("supplier_account_save", { p_supplier: f.dataset.s, p_key: f.k.value }); showGoodsHash(); }); };
  $("#gh").addEventListener("click", (e) => { const b = e.target.closest("button[data-a]"); if (!b) return; const id = +b.closest("[data-b]").dataset.b; if (b.dataset.a === "ag") busy(b, async () => saveHash(await rpc("goods_hash_again", { p_batch: id }))); else if (confirmTwice(b)) busy(b, async () => { await rpc("goods_hash_undo", { p_batch: id }); showGoodsHash(); }); });
}

/* ---------- מחסן: מה להוריד ומה עומד איפה ---------- */
async function showShelf() {
  if (!canReceive()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<div class="row"><h1 class="grow">מחסן</h1><button id="srf">רענון</button></div><h2>להוריד עכשיו למדפים</h2><div id="sr"><div class="sk"><i></i><i></i></div></div>
    <div id="wp"></div><h2>איפה זה עומד?</h2><input id="sq" placeholder="פריט או מקום"><div id="ss"></div>
    <form class="card gform" id="sf"><h2>רישום מלאי שכבר במחסן</h2><div id="sip"></div><div class="row"><label>איפה<select name="lv"><option>למטה</option><option>למעלה</option></select></label><label>מקום<input name="pl" required></label><label>יחידות<input name="un" inputmode="decimal" required></label><label>תוקף<input name="ex" type="date"></label><button class="pri">שמירה</button></div></form>`;
  $("#srf").onclick = showShelf;
  loadPlaces().then(() => $("#wp") && placesCard(), () => {});
  let it = null; const pick = itemPicker($("#sip"), (i) => { it = i; }); const f = $("#sf");
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector(".pri"), async () => { if (!it) throw new Error("צריך לבחור פריט מהרשימה"); const u = numIn(f.un.value); if (!u) throw new Error("כמות לא תקינה"); await rpc("shelf_register", { p_key: it.item_key, p_level: f.lv.value, p_place: f.pl.value, p_expiry: f.ex.value || null, p_units: u }); toast(`נרשם: ${it.name}`); it = null; pick.input.value = ""; f.un.value = ""; f.ex.value = ""; load(); }); };
  let rf = [], st = [];
  const load = async () => { try { [rf, st] = await Promise.all([rpc("shelf_refill"), loadAll("shelf_stock", "*", (q) => q.gt("units", 0).order("id"))]); } catch (e) { if ($("#sr")) $("#sr").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; } if ($("#sr")) { drawR(); drawS(); } };
  const drawR = () => { $("#sr").innerHTML = rf.map((x, n) => { const u = x.ups[0], want = Math.max(Number(x.min_units), Number(x.need_units)) - Number(x.down_units), pq = Number(itemByKey(x.item_key)?.pack_qty) || 1, q = Math.min(Number(u.units), want > 0 ? Math.ceil(want / pq) * pq : pq);
    return `<form class="card" data-n="${n}"><b>${esc(x.item_name)}</b><div>${Number(x.down_units) ? `למטה נשארו ${n0(x.down_units)}` : `<span class="warntxt">למטה נגמר</span>`}${Number(x.need_units) ? ` · ההזמנות צריכות ${n0(x.need_units)}` : ""}</div>
      <div class="ord">להביא מ<b>${esc(u.place)}</b>${u.expiry ? `, תוקף ${dmy(u.expiry)}` : ""} <span class="mut">(יש שם ${n0(u.units)})</span></div>
      <div class="row"><label>כמה הורדת<input name="q" inputmode="decimal" value="${q}"></label><label>לאן<input name="p" value="${esc(x.down_place)}"></label>${x.item_key ? `<label>מינימום למטה<input name="m" inputmode="decimal" value="${Number(x.min_units) || ""}"></label>` : ""}<button class="pri">הורדתי</button></div></form>`; }).join("") || `<div class="empty">אין מה להוריד כרגע</div>`; };
  $("#sr").onchange = (e) => { if (e.target.name !== "m") return; const x = rf[e.target.form.dataset.n], m = numIn(e.target.value) ?? 0; if (Number.isNaN(m)) return toast("צריך לרשום מספר"); rpc("shelf_min_save", { p_key: x.item_key, p_min: m }).then(() => toast("המינימום נשמר"), rpcErr); };
  $("#sr").onsubmit = (e) => { e.preventDefault(); const t = e.target, x = rf[t.dataset.n]; busy(t.querySelector("button"), async () => { const q = numIn(t.q.value); if (!q) throw new Error("כמות לא תקינה"); await rpc("shelf_move", { p_stock: x.ups[0].id, p_units: q, p_place: t.p.value }); toast("נרשם"); load(); }); };
  const drawS = () => { const w = $("#sq").value.trim().split(/\s+/).filter(Boolean), a = w.length ? st.filter((s) => w.every((k) => s.item_name.includes(k) || s.place.includes(k) || (itemByKey(s.item_key)?.barcode || "").includes(k))).slice(0, 100) : []; $("#ss").innerHTML = a.length ? `<table><thead><tr><th>פריט</th><th>איפה</th><th>מקום</th><th>תוקף</th><th>יחידות</th><th></th></tr></thead><tbody>${a.map((s) => `<tr data-id="${s.id}"><td>${esc(s.item_name)}</td><td>${s.level}</td><td>${esc(s.place)}</td><td>${s.expiry ? dmy(s.expiry) : ""}</td><td><input inputmode="decimal" style="width:90px" value="${Number(s.units)}"></td><td><button>תיקון ספירה</button></td></tr>`).join("")}</tbody></table>` : w.length ? `<div class="empty">לא נמצא</div>` : ""; };
  $("#sq").oninput = drawS;
  $("#ss").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; const t = b.closest("tr"); busy(b, async () => { const u = numIn(t.querySelector("input").value); if (u == null || Number.isNaN(u)) throw new Error("כמות לא תקינה"); await rpc("shelf_count", { p_stock: Number(t.dataset.id), p_units: u }); toast("הספירה נשמרה"); load(); }); };
  load();
}

/* ---------- חיפוש לקוח: סלחני לגרשיים, מקפים, קרית/קריית וטעות באות אחת ---------- */
const FINALS = { "ם": "מ", "ן": "נ", "ץ": "צ", "ף": "פ", "ך": "כ" };
const ABBR = { "תא": "תל אביב", "רג": "רמת גנ", "ראשלצ": "ראשונ לציונ", "כס": "כפר סבא", "פת": "פתח תקוה", "בב": "בני ברק" };
const heNorm = (t) => String(t ?? "").toLowerCase().replace(/["'״׳`]/g, "").replace(/[םןץףך]/g, (c) => FINALS[c]).replace(/[^א-תa-z0-9]+/g, " ").replace(/יי/g, "י").replace(/וו/g, "ו").trim().split(" ").map((w) => ABBR[w] || w).join(" ");
const digits = (t) => String(t ?? "").replace(/\D/g, "");
const near = (a, b) => { // טעות אחת: אות חסרה, מיותרת, מוחלפת או שתי אותיות שהתחלפו
  if (a === b) return true; if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};
const custIdx = new WeakMap();
const custKey = (c) => { let k = custIdx.get(c); if (!k) { k = { n: heNorm(c.name).split(" "), p: heNorm(`${c.city || ""} ${c.address || ""}`).split(" "), d: digits(c.phone), nm: heNorm(c.name) }; custIdx.set(c, k); } return k; };
function custScore(c, q, loose) {
  const w = heNorm(q).split(" ").filter(Boolean); if (!w.length) return 1;
  const k = custKey(c), dq = digits(q); if (c.account === q.trim()) return 1000;
  if (dq.length >= 6 && /^[\d\s()+-]+$/.test(q) && k.d.includes(dq.replace(/^972/, ""))) return 900;
  let s = k.nm.startsWith(w.join(" ")) ? 40 : 0;
  for (const x of w) {
    const v = /^\d+$/.test(x) && c.account.startsWith(x) ? 30 : k.n.some((t) => t === x) ? 25 : k.n.some((t) => t.startsWith(x)) ? 20 : k.p.some((t) => t.startsWith(x)) ? 12 : x.length > 1 && k.n.some((t) => t.includes(x)) ? 10 : x.length > 1 && k.p.some((t) => t.includes(x)) ? 6
      : loose && x.length >= 4 && k.n.some((t) => near(x, t) || (t.length > x.length && near(x, t.slice(0, x.length)))) ? 5 : loose && x.length >= 4 && k.p.some((t) => near(x, t)) ? 3 : 0;
    if (!v) return 0; s += v;
  }
  return s;
}
const custFind = (q, list = customers) => { const run = (l) => list.map((c) => [custScore(c, q, l), c]).filter(([s]) => s > 0); let h = run(false); if (!h.length) h = run(true); return h.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name, "he")).map(([, c]) => c); };
const custSub = (c) => [c.account, c.city, c.address && c.address !== c.city ? c.address : "", c.phone].filter(Boolean).join(" · ");
// הופך רשימת בחירה רגילה לשדה חיפוש. הערך נשמר ב-select, כך שכל המסכים ממשיכים לעבוד
function custCombo(sel, ph = "חיפוש לקוח: שם, עיר, כתובת או טלפון", list = () => customers) {
  if (!sel || sel.dataset.cc) return; sel.dataset.cc = "1"; sel.hidden = true; sel.style.display = "none";
  const box = document.createElement("div"); box.className = "ccb"; box.innerHTML = `<input autocomplete="off" type="search" placeholder="${esc(ph)}"><button type="button" class="ccx" aria-label="ניקוי" hidden>✕</button><div class="ccr" hidden></div>`;
  sel.after(box); const inp = box.querySelector("input"), res = box.querySelector(".ccr"), x = box.querySelector(".ccx"); let hits = [], at = 0;
  const name = () => customers.find((c) => c.account === sel.value)?.name || "";
  const sync = () => { inp.value = name(); x.hidden = !sel.value; res.hidden = true; };
  const set = (v) => { if (v && ![...sel.options].some((o) => o.value === v)) sel.add(new Option(v, v)); const ch = sel.value !== v; sel.value = v; sync(); if (ch) sel.dispatchEvent(new Event("change", { bubbles: true })); };
  const draw = () => { hits = custFind(inp.value === name() ? "" : inp.value, list()); const more = hits.length - 30; hits = hits.slice(0, 30); at = 0; res.hidden = false;
    res.innerHTML = hits.map((c, i) => `<button type="button" data-i="${i}" class="${i ? "" : "on"}"><b>${esc(c.name)}</b><span>${esc(custSub(c))}</span></button>`).join("") + (more > 0 ? `<div class="mut">ועוד ${more}. אפשר להוסיף עיר או רחוב</div>` : hits.length ? "" : `<div class="mut">לא נמצא לקוח</div>`); };
  inp.onfocus = () => { inp.select(); draw(); }; inp.oninput = (e) => { e.stopPropagation(); draw(); };
  inp.onkeydown = (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, Math.min(hits.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))); res.querySelectorAll("button").forEach((b, i) => { b.classList.toggle("on", i === at); if (i === at) b.scrollIntoView({ block: "nearest" }); }); } else if (e.key === "Enter") { e.preventDefault(); if (!res.hidden && hits[at]) { set(hits[at].account); inp.blur(); } } else if (e.key === "Escape") { sync(); inp.blur(); } };
  res.onmousedown = (e) => e.preventDefault(); // לא לאבד את הפוקוס לפני הבחירה
  res.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const b = e.target.closest("button"); if (b) { set(hits[b.dataset.i].account); inp.blur(); } };
  x.onclick = (e) => { e.preventDefault(); e.stopPropagation(); set(""); };
  inp.onblur = () => setTimeout(sync, 120);
  sync();
}

/* ---------- סידור מסלול: זמן נסיעה משוער + שעות פתיחה ---------- */
const BASE = { lat: 32.114, lng: 34.976 }; // כפר קאסם
const ENDS = { "כפר קאסם": BASE, "באקה": { lat: 32.419, lng: 35.042 } };
const kmOf = (a, b) => 1.35 * 111.2 * Math.hypot(b.lat - a.lat, (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180));
const minOf = (a, b) => { const k = kmOf(a, b); return (k / (k > 20 ? 70 : 35)) * 60; };
const hm = (t) => { const m = /^(\d\d?):(\d\d)/.exec(t || ""); return m ? m[1] * 60 + +m[2] : null; };
const hmText = (m) => { const r = Math.round(m); return `${String(Math.floor(r / 60) % 24).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`; };
function timeline(seq, o) { // שעת הגעה משוערת לכל לקוח
  let t = o.start ?? 480, p = o.from || null, pen = 0;
  const at = seq.map((n) => { if (n.lat != null) { if (p) t += minOf(p, n); p = n; } else t += 15; const f = hm(n.open_from), c = hm(n.open_to); if (f != null && t < f) t = f; const a = t; if (c != null && a > c) pen += 200 + (a - c) * 10; t += o.service ?? 12; return a; });
  if (o.to && p) t += minOf(p, o.to);
  return { at, cost: t + pen };
}
function bestRoute(nodes, o) {
  const loc = nodes.filter((n) => n.lat != null), rest = nodes.filter((n) => n.lat == null); if (loc.length < 2) return [...loc, ...rest];
  const cost = (s) => timeline(s, o).cost, nn = (first) => { const left = [...loc], out = []; let p = o.from; if (first) { out.push(first); left.splice(left.indexOf(first), 1); p = first; } while (left.length) { left.sort((a, b) => minOf(p, a) - minOf(p, b)); p = left.shift(); out.push(p); } return out; };
  let best = o.from ? nn() : loc.slice(0, 40).map(nn).sort((a, b) => cost(a) - cost(b))[0], bc = cost(best);
  for (let go = true, k = 0; go && k < 40; k++) { go = false;
    for (let i = 0; i < best.length; i++) for (let j = 0; j < best.length; j++) { if (i === j) continue;
      const m = [...best]; m.splice(j, 0, m.splice(i, 1)[0]); let c = cost(m); if (c < bc - 0.01) { best = m; bc = c; go = true; continue; }
      if (i < j) { const r = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)]; c = cost(r); if (c < bc - 0.01) { best = r; bc = c; go = true; } } } }
  return [...best, ...rest];
}
const wazeUrl = (c) => (c.exact && c.lat != null ? `https://waze.com/ul?ll=${c.lat},${c.lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent([c.address, c.city].filter(Boolean).join(" ") || c.name)}&navigate=yes`);
const hoursText = (i) => (i?.open_from || i?.open_to ? `${i.open_from ? `מ-${i.open_from.slice(0, 5)}` : ""}${i.open_to ? ` עד ${i.open_to.slice(0, 5)}` : ""}`.trim() : "");
const getPos = () => new Promise((ok, no) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => ok(p.coords), () => no(new Error("הטלפון לא נתן מיקום. צריך לאשר מיקום בכרום")), { enableHighAccuracy: true, timeout: 15000 }) : no(new Error("אין מיקום במכשיר הזה"))));
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי"];
let routePoints = null; // מיקום לפי לקוח
async function loadPoints() { if (!routePoints) routePoints = new Map((await loadRpcAll("customer_points")).map((p) => [p.account, p])); return routePoints; }
async function loadRpcAll(fn) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await sb.rpc(fn).range(f, f + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; } }
function infoForm(host, account, info, done) {
  host.innerHTML = `<form class="card row"><label>פותח בשעה<input type="time" name="f" value="${(info?.open_from || "").slice(0, 5)}"></label><label>אפשר להגיע עד<input type="time" name="t" value="${(info?.open_to || "").slice(0, 5)}"></label><label class="grow">הערה<input name="n" maxlength="200" value="${esc(info?.note || "")}" placeholder="כניסה מאחור"></label><button class="pri">שמירה</button></form>`;
  host.firstChild.onsubmit = (e) => { e.preventDefault(); const f = e.target; busy(f.querySelector("button"), async () => { await rpc("customer_info_save", { p_account: account, p_from: f.f.value || null, p_to: f.t.value || null, p_note: f.n.value }); toast("נשמר"); done(); }); };
}

/* ---------- הלקוחות של היום (סוכן) ---------- */
let dayAgent = null, dayNo = null;
async function showDay() {
  if (!(isStaff() || me.role === "agent")) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  const today = new Date().getDay(); if (dayNo == null) dayNo = today === 6 ? 0 : today; if (me.role === "agent") dayAgent = me.agent_no;
  view.innerHTML = `<h1>לקוחות לפי יום</h1>${isStaff() ? `<label class="card">סוכן<select id="dag"></select></label>` : ""}<div class="row gtabs">${DAYS.map((d, i) => `<a href="#day" data-d="${i}" class="${i === dayNo ? "on" : ""}">${d}${i === today ? " (היום)" : ""}</a>`).join("")}</div><div id="dv"><div class="sk"><i></i><i></i><i></i></div></div>`;
  view.querySelectorAll("[data-d]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); dayNo = +a.dataset.d; showDay(); }));
  if (isStaff()) { const { data } = await sb.from("agents").select("agent_no,name").order("agent_no"); if (!$("#dag")) return; const has = (data || []).filter((a) => customers.some((c) => c.agent_no === a.agent_no)); dayAgent ??= has[0]?.agent_no; $("#dag").innerHTML = has.map((a) => `<option value="${a.agent_no}" ${a.agent_no === dayAgent ? "selected" : ""}>${esc(a.name)}</option>`).join(""); $("#dag").onchange = (e) => { dayAgent = +e.target.value; showDay(); }; }
  const mine = customers.filter((c) => c.agent_no === dayAgent), ids = new Set(mine.map((c) => c.account)), isToday = dayNo === today, t0 = ilDay(new Date());
  let vis, info, log, ord;
  try { [vis, info, log, ord] = await Promise.all([loadAll("customer_visits", "account,day,seq", (q) => q.order("account").order("day")), loadAll("customer_info", "*", (q) => q.order("account")), sb.from("visit_log").select("account,result").eq("visit_date", t0).then((r) => r.data || []), sb.from("orders").select("customer_account,created_at,status").gte("created_at", new Date(Date.now() - 864e5).toISOString()).then((r) => r.data || []), loadPoints()]); }
  catch (e) { if ($("#dv")) $("#dv").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; }
  if (!$("#dv")) return;
  const inf = new Map(info.map((i) => [i.account, i])), node = (a) => ({ ...customers.find((c) => c.account === a), ...(inf.get(a) || {}), ...(routePoints.get(a) || {}), account: a });
  let list = vis.filter((v) => v.day === dayNo && ids.has(v.account)).sort((a, b) => a.seq - b.seq).map((v) => v.account), edit = false;
  const save = async () => { await rpc("visits_save", { p_agent: dayAgent, p_day: dayNo, p_accounts: list }); };
  const ordered = new Set(ord.filter((o) => ilDay(o.created_at) === t0 && !["טיוטה", "בוטל", "נדחה"].includes(o.status)).map((o) => o.customer_account)), mark = new Map(log.map((l) => [l.account, l.result]));
  const draw = () => {
    const done = isToday ? list.filter((a) => ordered.has(a) || mark.has(a)).length : 0, none = mine.filter((c) => !vis.some((v) => v.account === c.account)).length;
    $("#dv").innerHTML = `<div class="row"><b class="grow">${list.length} לקוחות${isToday && list.length ? ` · טופלו ${done}` : ""}</b>${list.length > 1 ? `<button id="dso">סידור לפי המסלול</button>` : ""}<button id="ded">${edit ? "סיום עריכה" : "עריכת הרשימה"}</button></div>
      ${edit ? `<div class="card"><label>הוספת לקוח ליום ${DAYS[dayNo]}<select id="dad"><option value=""></option></select></label><div class="mut">${none} לקוחות עוד לא שובצו לאף יום</div></div>` : ""}
      ${list.map((a, n) => { const c = node(a), ok = isToday && (ordered.has(a) || mark.get(a) === "ביקרתי"), h = hoursText(c);
        return `<div class="pline ${ok ? "full" : isToday && mark.has(a) ? "part" : ""}" data-a="${esc(a)}"><span class="sqn">${n + 1}</span><div class="grow"><b>${esc(c.name)}</b><div class="mut">${esc([c.address, c.city].filter(Boolean).join(", "))}</div>${h || c.note ? `<div>${h ? `🕘 ${h}` : ""} ${esc(c.note || "")}</div>` : ""}${isToday && ordered.has(a) ? `<div class="res">✔ הזמין היום</div>` : isToday && mark.has(a) ? `<div class="res">${mark.get(a)}</div>` : ""}
        <div class="row">${edit ? `<button data-b="up" ${n ? "" : "disabled"} aria-label="למעלה">▲</button><button data-b="dn" ${n < list.length - 1 ? "" : "disabled"} aria-label="למטה">▼</button><button data-b="in">שעות והערה</button><button data-b="rm" class="bad">הסרה מהיום</button>` : `<button class="pri" data-b="or">הזמנה</button><a class="btn wz" target="_blank" rel="noopener" href="${esc(wazeUrl(c))}">ניווט</a>${c.phone ? `<a class="btn wz" href="tel:${esc(String(c.phone).split(/[^\d-]/)[0])}">חיוג</a>` : ""}${isToday && !ordered.has(a) ? (mark.has(a) ? `<button data-b="un">ביטול הסימון</button>` : `<button data-b="vi">ביקרתי</button><button data-b="no">לא היה</button>`) : ""}${c.exact ? "" : `<button data-b="lo">אני כאן, לשמור מיקום</button>`}`}</div><div class="ih"></div></div></div>`; }).join("") || `<div class="empty">עוד לא שובצו לקוחות ליום ${DAYS[dayNo]}. לוחצים על "עריכת הרשימה" ומוסיפים.</div>`}`;
    $("#ded").onclick = () => { edit = !edit; draw(); };
    if ($("#dso")) $("#dso").onclick = (e) => busy(e.target, async () => { list = bestRoute(list.map(node), { start: 480, service: 20 }).map((c) => c.account); await save(); draw(); const un = list.filter((a) => node(a).lat == null).length; toast(un ? `סודר. ל-${un} לקוחות אין כתובת והם בסוף` : "סודר לפי המסלול"); });
    if (edit) { custCombo($("#dad"), undefined, () => mine.filter((c) => !list.includes(c.account))); $("#dad").onchange = async (e) => { const a = e.target.value; if (!a) return; list.push(a); try { await save(); vis.push({ account: a, day: dayNo, seq: list.length }); draw(); $(".ccb input").focus(); } catch (x) { list.pop(); rpcErr(x); } }; }
  };
  draw();
  $("#dv").onclick = (e) => {
    const b = e.target.closest("button[data-b]"); if (!b) return; const a = b.closest("[data-a]").dataset.a, i = list.indexOf(a), k = b.dataset.b;
    if (k === "or") return busy(b, async () => { priceCust = a; try { localStorage.setItem("priceCust", a); } catch {} await loadCustPrices(); location.hash = "#catalog"; });
    if (k === "in") return infoForm(b.closest("[data-a]").querySelector(".ih"), a, inf.get(a), showDay);
    busy(b, async () => {
      const old = [...list];
      try {
        if (k === "up" || k === "dn") { const j = i + (k === "up" ? -1 : 1); [list[i], list[j]] = [list[j], list[i]]; await save(); }
        if (k === "rm") { list.splice(i, 1); await save(); vis = vis.filter((v) => !(v.account === a && v.day === dayNo)); }
      } catch (x) { list = old; throw x; }
      if (["vi", "no", "un"].includes(k)) { const r = { vi: "ביקרתי", no: "לא היה", un: "" }[k]; await rpc("visit_mark", { p_account: a, p_result: r }); if (r) mark.set(a, r); else mark.delete(a); }
      if (k === "lo") { const p = await getPos(); await rpc("customer_place_save", { p_account: a, p_lat: p.latitude, p_lng: p.longitude }); routePoints.set(a, { account: a, lat: p.latitude, lng: p.longitude, exact: true }); toast("המיקום נשמר"); }
      draw();
    });
  };
}

/* ---------- קווים: סידור (משרד), העמסה (מחסן), נסיעה (נהג) ---------- */
const RT_ST = { "בסידור": "wait", "להעמסה": "pick", "יצא": "ok", "הסתיים": "done" };
const etaText = (t) => (t ? new Date(t).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jerusalem" }) : "");
const canRoutes = () => me && (isStaff() || ["picker", "driver"].includes(me.role));
let gpsWatch = null, gpsRoute = null, gpsLast = 0, wake = null;
function stopGps() { if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; gpsRoute = null; wake?.release?.().catch(() => {}); wake = null; }
function startGps(id) { // רק נהג, רק בזמן שהקו בנסיעה והמסך פתוח
  if (gpsRoute === id || !navigator.geolocation) return; stopGps(); gpsRoute = id; gpsLast = 0;
  gpsWatch = navigator.geolocation.watchPosition(async (p) => { if (Date.now() - gpsLast < 60000) return; gpsLast = Date.now(); await sb.rpc("route_pos", { p_route: id, p_lat: p.coords.latitude, p_lng: p.coords.longitude }); const g = $("#gps"); if (g) g.textContent = `המיקום נשלח ב-${etaText(new Date())}`; }, () => { const g = $("#gps"); if (g) g.textContent = "אין מיקום. צריך לאשר מיקום בכרום"; }, { enableHighAccuracy: true, maximumAge: 30000 });
  navigator.wakeLock?.request("screen").then((w) => (wake = w)).catch(() => {});
}
async function showRoutes() {
  if (!canRoutes()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null; const st = isStaff(), today = ilDay(new Date());
  view.innerHTML = `<h1>${st ? "קווי חלוקה" : me.role === "driver" ? "הקווים שלי" : "העמסת משאיות"}</h1>${st ? `<div id="rnf"></div>` : ""}<div id="rt"><div class="sk"><i></i><i></i></div></div>`;
  let list, ready = [], drivers = [];
  try { [list, ready, drivers] = await Promise.all([rpc("routes_json", { p_from: ilDay(Date.now() - 7 * 864e5) }), st ? rpc("route_ready") : [], st ? sb.from("app_users").select("id,full_name").eq("role", "driver").eq("active", true).then((r) => r.data || []) : []]); } catch (e) { if ($("#rt")) $("#rt").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; }
  if (!$("#rt")) return;
  if (st) { $("#rnf").innerHTML = `<div class="card">${ready.length ? `<b>${ready.length} הזמנות מוכנות עם חשבונית מחכות לקו</b>` : "אין הזמנות שמחכות לקו"}</div>` + routeForm(null, drivers); bindRouteForm($("#rnf form"), null, (id) => { location.hash = "#routes/" + id; }); }
  const row = (r) => `<a class="pickrow" href="#routes/${r.id}"><span class="grow"><b>${esc(r.name)}${r.driver_name ? " · " + esc(r.driver_name) : ""}</b><span class="mut">${dmy(r.route_date)} · יציאה ${r.start_time.slice(0, 5)} · ${r.stops.length} לקוחות${r.status === "יצא" ? ` · נמסרו ${r.stops.filter((s) => s.done_at).length}` : ""}</span></span><span class="st ${RT_ST[r.status]}">${r.status}</span></a>`;
  const cur = list.filter((r) => r.status !== "הסתיים"), old = list.filter((r) => r.status === "הסתיים").reverse();
  $("#rt").innerHTML = cur.map(row).join("") + (old.length ? `<h2>הסתיימו</h2>${old.map(row).join("")}` : "") || `<div class="empty">${st ? "אין קווים" : "אין קו מוכן כרגע"}</div>`;
}
const routeForm = (r, drivers) => { const tm = ilDay(Date.now() + 864e5); return `<form class="card row"><label>תאריך<input type="date" name="d" value="${r?.route_date || tm}" required></label><label>משאית<input name="n" list="trk" value="${esc(r?.name || "")}" required></label><datalist id="trk"><option value="משאית 1, כפר קאסם"><option value="משאית 2, באקה"></datalist><label>נהג<select name="u"><option value="">בלי משתמש</option>${drivers.map((u) => `<option value="${u.id}" ${u.id === r?.driver_id ? "selected" : ""}>${esc(u.full_name)}</option>`).join("")}</select></label><label>שם הנהג<input name="dn" value="${esc(r?.driver_id ? "" : r?.driver_name || "")}" placeholder="אם אין לו משתמש"></label><label>יציאה מכפר קאסם<input type="time" name="s" value="${(r?.start_time || "06:30").slice(0, 5)}" required></label><label>מסיים ב<select name="e">${Object.keys(ENDS).map((x) => `<option ${x === r?.end_name ? "selected" : ""}>${x}</option>`).join("")}</select></label><button class="pri">${r ? "שמירת הפרטים" : "קו חדש"}</button></form>`; };
function bindRouteForm(f, id, done) {
  f.n.onchange = () => { if (f.n.value.includes("באקה")) f.e.value = "באקה"; };
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector(".pri"), async () => done(await rpc("route_save", { p_route: id, p_date: f.d.value, p_name: f.n.value, p_driver: f.u.value || null, p_driver_name: f.dn.value, p_start: f.s.value, p_end: f.e.value }))); };
}
async function showRoute(id) {
  if (!canRoutes()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null; view.innerHTML = `<div class="sk"><i></i><i></i><i></i></div>`;
  const st = isStaff(); let r, ready = [], drivers = [];
  try { const [l, a, d] = await Promise.all([rpc("routes_json", { p_from: "2026-01-01" }), st ? rpc("route_ready") : [], st ? sb.from("app_users").select("id,full_name").eq("role", "driver").eq("active", true).then((x) => x.data || []) : []]); r = l.find((x) => x.id === id); ready = a; drivers = d; } catch (e) { rpcErr(e); }
  if (location.hash !== "#routes/" + id) return; if (!r) { stopGps(); view.innerHTML = `<div class="empty">הקו לא זמין. <a href="#routes">לכל הקווים</a></div>`; return; }
  const again = () => showRoute(id), plan = st && r.status === "בסידור", load = r.status === "להעמסה", go = r.status === "יצא", mineD = r.driver_id === me.id, drive = go && (mineD || st);
  const opt = { start: hm(r.start_time), from: BASE, to: ENDS[r.end_name], service: 12 }; let stops = r.stops.map((s) => ({ ...s, lat: s.plat, lng: s.plng }));
  const lineTxt = (o) => o.lines.map((l) => `<div>${esc(l.name)}: <b>${qtyText(l.packs, l.units)}</b></div>`).join("");
  const ordTxt = (s) => `<details><summary>${s.orders.map((o) => (o.doc ? `חשבונית ${esc(o.doc)}` : `הזמנה ${o.id}`)).join(", ")} · ${s.orders.reduce((n, o) => n + o.lines.length, 0)} שורות</summary>${s.orders.map((o) => `${o.notes ? `<div class="warntxt">${esc(o.notes)}</div>` : ""}${lineTxt(o)}`).join("<hr>")}</details>`;
  const save = async () => rpc("route_set", { p_route: id, p_stops: stops.map((s) => ({ account: s.account, orders: s.orders.map((o) => o.id) })) });
  const tl = timeline(stops, opt), seqOf = (s) => stops.indexOf(s) + 1, next = go ? stops.find((s) => !s.done_at) : null;
  const card = (s, n) => { const late = plan && s.open_to && tl.at[n] > hm(s.open_to);
    return `<div class="pline ${s.status === "נמסר" ? "full" : s.status ? "part" : load && s.loaded ? "full" : s === next ? "nxt" : ""}" data-s="${s.id}"><span class="sqn">${seqOf(s)}</span><div class="grow"><b>${esc(s.name)}</b><div class="mut">${esc([s.address, s.city].filter(Boolean).join(", "))}</div>
      <div>${hoursText(s) ? `🕘 ${hoursText(s)}` : ""} ${esc(s.note)}</div>${plan ? `<div class="${late ? "warntxt" : ""}">הגעה משוערת ${hmText(tl.at[n])}${late ? ", אחרי שסוגרים" : ""}</div>${s.lat == null ? `<div class="warntxt">אין כתובת, המסלול לא מחושב</div>` : ""}` : go && !s.done_at && s.eta ? `<div>הגעה משוערת <b>${etaText(s.eta)}</b></div>` : ""}
      ${s.done_at ? `<div class="res">${s.status} ב-${etaText(s.done_at)}${s.remark ? ` · ${esc(s.remark)}` : ""}</div>${photoBox(s.signed_photos)}` : ordTxt(s)}
      <div class="row">${plan ? `<button data-b="up" ${n ? "" : "disabled"} aria-label="למעלה">▲</button><button data-b="dn" ${n < stops.length - 1 ? "" : "disabled"} aria-label="למטה">▼</button><button data-b="in">שעות והערה</button><button class="bad" data-b="rm">הסרה</button>` : ""}${load && (st || me.role === "picker" || mineD) ? `<button class="${s.loaded ? "" : "okb"}" data-b="ld">${s.loaded ? "ביטול" : "הועמס"}</button>` : ""}
      ${drive && !s.done_at ? `<a class="btn wz" target="_blank" rel="noopener" href="${esc(wazeUrl(s))}">ניווט</a>${s.phone ? `<a class="btn wz" href="tel:${esc(String(s.phone).split(/[^\d-]/)[0])}">חיוג</a>` : ""}${camBtn("sg" + s.id, "נמסר, צילום החשבונית החתומה")}<button data-b="no">לא נמסר</button>${s.exact ? "" : `<button data-b="lo">אני כאן, לשמור מיקום</button>`}` : ""}</div><div class="ih"></div></div></div>`; };
  const order = load ? [...stops].reverse() : stops;
  view.innerHTML = `<div class="row"><h1 class="grow">${esc(r.name)}${r.driver_name ? " · " + esc(r.driver_name) : ""}</h1><a href="#routes">לכל הקווים</a></div>${me.role === "driver" ? webviewNote() : ""}
    <div class="card row"><span class="st ${RT_ST[r.status]}">${r.status}</span><span class="grow">${dmy(r.route_date)} · יציאה ${r.start_time.slice(0, 5)} · מסיים ב${esc(r.end_name)}${plan && stops.length ? ` · חזרה בערך ${hmText(timeline(stops, opt).cost % 1440)}` : ""}</span>${stops.length ? `<button id="rpr">הדפסה</button>` : ""}</div>
    ${go && st ? `<div class="card">${r.lat ? `<a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${r.lat},${r.lng}">איפה הנהג עכשיו</a> <span class="mut">עודכן ב-${etaText(r.pos_at)}</span>` : "עוד לא התקבל מיקום מהנהג"}</div>` : ""}${go && mineD ? `<div class="card" id="gps">המיקום שלך נשלח למשרד עד סוף הקו, כל עוד המסך הזה פתוח</div>` : ""}
    ${plan ? routeForm(r, drivers) + `<h2>הזמנות שמחכות לקו (${ready.length})</h2><div class="card">${ready.length ? `<div class="rdy">${ready.map((o) => `<label class="ck"><input type="checkbox" value="${o.id}"> <span><b>${esc(o.name)}</b> <span class="mut">${esc([o.city, `${o.lines} שורות`, o.delivery_date ? `ביקש ל-${dmy(o.delivery_date)}` : ""].filter(Boolean).join(" · "))}</span></span></label>`).join("")}</div><button class="pri" id="radd">הוספה לקו</button>` : "אין כרגע"}</div>` : ""}
    <div class="row"><h2 class="grow">${load ? "סדר ההעמסה: הראשון ברשימה עולה ראשון, לעומק המשאית" : `המסלול (${stops.length})`}</h2>${plan && stops.length > 1 ? `<button class="pri" id="rso">סידור לפי המסלול והשעות</button>` : ""}</div>
    ${order.map((s) => card(s, stops.indexOf(s))).join("") || `<div class="empty">עוד אין לקוחות בקו</div>`}
    <div class="row">${plan && stops.length ? `<button class="pri big" id="rld">מוכן, להעביר להעמסה</button>` : ""}${load && (st || mineD) ? `<button class="pri big" id="rgo" ${stops.every((s) => s.loaded) ? "" : "disabled"}>יציאה לדרך</button>` : ""}${load && st ? `<button id="rbk">חזרה לסידור</button>` : ""}${st && (plan || load) ? `<button class="bad" id="rdl">מחיקת הקו</button>` : ""}</div>`;
  fillPhotos(view, "delivery"); if (go && mineD) startGps(id); else if (gpsRoute === id) stopGps();
  const on = (s, fn) => { if ($(s)) $(s).onclick = (e) => busy(e.target, () => fn(e.target)); };
  if (plan) bindRouteForm($("#view form"), id, () => { toast("נשמר"); again(); });
  on("#radd", async () => { const ids = [...view.querySelectorAll(".rdy input:checked")].map((i) => +i.value); if (!ids.length) throw new Error("לא סומנו הזמנות"); for (const i of ids) { const o = ready.find((x) => x.id === i); let s = stops.find((x) => x.account === o.account); if (!s) stops.push((s = { account: o.account, orders: [] })); s.orders.push({ id: i }); } await save(); again(); });
  on("#rso", async () => { stops = bestRoute(stops, opt); await save(); toast("סודר לפי נסיעה ושעות פתיחה"); again(); });
  on("#rld", async () => { await rpc("route_status", { p_route: id, p_status: "להעמסה" }); again(); }); on("#rbk", async () => { await rpc("route_status", { p_route: id, p_status: "בסידור" }); again(); });
  on("#rgo", async () => { await rpc("route_depart", { p_route: id }); again(); }); on("#rdl", async (b) => { if (!confirmTwice(b)) return; await rpc("route_delete", { p_route: id }); location.hash = "#routes"; });
  if ($("#rpr")) $("#rpr").onclick = () => printRoute(r, stops, tl);
  stops.forEach((s) => { const i = $("#sg" + s.id); if (i) i.onchange = async (e) => { try { toast("מעלה..."); await rpc("stop_done", { p_stop: s.id, p_ok: true, p_photos: await uploadPhotos(s.id, e.target.files, "delivery"), p_remark: "" }); toast("נמסר"); again(); } catch (x) { rpcErr(x); } }; });
  view.onclick = (e) => {
    const b = e.target.closest("button[data-b]"); if (!b) return; const el = b.closest("[data-s]"), s = stops.find((x) => String(x.id) === el.dataset.s), i = stops.indexOf(s), k = b.dataset.b;
    if (k === "in") return infoForm(el.querySelector(".ih"), s.account, s, again);
    let why; if (k === "no") { why = prompt("למה לא נמסר?"); if (!why) return; }
    busy(b, async () => {
      if (k === "up" || k === "dn") { const j = i + (k === "up" ? -1 : 1); [stops[i], stops[j]] = [stops[j], stops[i]]; await save(); }
      if (k === "rm") { stops.splice(i, 1); await save(); }
      if (k === "ld") await rpc("stop_load", { p_stop: s.id, p_on: !s.loaded });
      if (k === "no") await rpc("stop_done", { p_stop: s.id, p_ok: false, p_photos: [], p_remark: why });
      if (k === "lo") { const p = await getPos(); await rpc("customer_place_save", { p_account: s.account, p_lat: p.latitude, p_lng: p.longitude }); toast("המיקום נשמר"); }
      again();
    });
  };
}
function printRoute(r, stops, tl) {
  const w = printWin(); if (!w) return toast("הדפדפן חסם חלון הדפסה"); const n = stops.length;
  const o = (s) => s.orders.map((x) => (x.doc ? `חשבונית ${esc(x.doc)}` : `הזמנה ${x.id}`)).join(", ");
  w.document.write(`<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>${esc(r.name)} ${dmy(r.route_date)}</title><style>@page{size:A4;margin:12mm}body{font-family:Heebo,Arial,sans-serif;font-size:13px;color:#111}h1{margin:0;font-size:22px}h2{font-size:17px;margin:18px 0 6px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #999;padding:6px;text-align:right;vertical-align:top}th{background:#eee}tr{break-inside:avoid}.pb{break-before:page}</style></head><body>
    <h1>${esc(r.name)}${r.driver_name ? " · " + esc(r.driver_name) : ""}</h1><div>${dmy(r.route_date)} · יציאה ${r.start_time.slice(0, 5)} · מסיים ב${esc(r.end_name)}</div><h2>המסלול</h2><table><thead><tr><th>#</th><th>לקוח</th><th>כתובת</th><th>טלפון</th><th>שעות</th><th>הגעה משוערת</th><th>מסמכים</th></tr></thead><tbody>${stops.map((s, i) => `<tr><td>${i + 1}</td><td><b>${esc(s.name)}</b>${s.note ? `<br>${esc(s.note)}` : ""}</td><td>${esc([s.address, s.city].filter(Boolean).join(", "))}</td><td>${esc(s.phone)}</td><td>${hoursText(s)}</td><td>${s.eta ? etaText(s.eta) : hmText(tl.at[i])}</td><td>${o(s)}</td></tr>`).join("")}</tbody></table>
    <h2 class="pb">סדר העמסה: מתחילים מלמעלה, לעומק המשאית</h2><table><thead><tr><th>עולה</th><th>לקוח</th><th>מה להעמיס</th><th>הועמס</th></tr></thead><tbody>${[...stops].reverse().map((s, i) => `<tr><td>${i + 1}</td><td><b>${esc(s.name)}</b><br>עצירה ${n - i}</td><td>${s.orders.flatMap((x) => x.lines).map((l) => `${esc(l.name)}: ${qtyText(l.packs, l.units)}`).join("<br>")}</td><td></td></tr>`).join("")}</tbody></table><script>onload=()=>print()<\/script></body></html>`);
  w.document.close();
}

/* ---------- invoice approval + transfer to Hashavshevet ---------- */
async function showInvoices() {
  if (!isStaff()) return showHome();
  view.innerHTML = `<div class="row"><h1 class="grow">אישור חשבוניות</h1><button id="rf">רענון</button></div>${canInvoice() ? "" : `<p class="mut">צפייה בלבד. רק מי שמוגדר כמאשר חשבוניות יכול לאשר.</p>`}<div id="il"><div class="sk"><i></i><i></i><i></i><i></i></div></div>`;
  view.onclick = null; view.onchange = null; $("#rf").onclick = showInvoices;
  let list, lines;
  try { list = await ordersIn(["לוקט", "אושר לחשבונית", "יוצא לחשבשבת"]); lines = await linesOf(list.map((o) => o.id)); }
  catch (e) { if ($("#il")) $("#il").innerHTML = `<div class="empty">הטעינה נכשלה: ${esc(e.message)}</div>`; return; }
  if (!$("#il")) return;
  const net = (l) => pickedUnits(l) * Number(l.price) * (1 - Number(l.discount_pct || 0) / 100);
  const card = (o) => {
    const ls = lines.filter((l) => l.order_id === o.id), short = ls.filter((l) => !isFull(l)), zero = ls.filter((l) => pickedUnits(l) > 0 && !(Number(l.price) > 0));
    return `<div class="card inv" data-o="${o.id}"><div class="row"><a class="grow" href="#order/${o.id}"><b>#${o.id} · ${esc(o.customer_name)}</b></a><b>₪${money(ls.reduce((s, l) => s + net(l), 0))}</b><span class="mut">לפני מע"מ</span></div>
      <div class="mut">חשבון ${esc(o.customer_account || "חסר!")} · סוכן ${o.agent_no ?? "—"} · ${ls.length} שורות</div>
      <div class="mut">הזמנת סוכן בחשבשבת: ${o.agent_doc_no ? esc(o.agent_doc_no) : "אין עדיין מספר. החשבונית לא תעבור אוטומטית לפני שיהיה"}</div>
      ${o.export_error ? `<div class="warntxt">${esc(o.export_error)}</div>` : ""}
      ${zero.length ? `<div class="warntxt">מחיר 0: ${zero.map((l) => esc(l.item_name)).join(", ")}</div>` : ""}
      ${short.length ? `<details open><summary>חסרים (${short.length})</summary>${short.map((l) => `<div>${esc(l.item_name)}: הוזמן ${qtyText(l.packs, l.units)}, נאסף ${qtyText(l.picked_packs, l.picked_units)}</div>`).join("")}</details>` : `<div class="mut">הכל נאסף</div>`}
      <div class="row">${o.status === "לוקט" ? `${canInvoice() ? `<button class="pri" data-a="ok">אישור חשבונית</button>` : ""}<input data-r placeholder="סיבה להחזרה לליקוט" style="max-width:240px"><button class="bad" data-a="back">החזרה לליקוט</button>`
        : canInvoice() ? `<input data-doc placeholder="מספר חשבונית" style="max-width:170px"><button data-a="done">נקלט בחשבשבת</button><button class="bad" data-a="undo">לא נקלט, להחזיר לאישור</button>` : ""}</div></div>`;
  };
  const by = (s) => list.filter((o) => o.status === s), sec = (t, a, x = "") => (a.length ? `<h2>${t} (${a.length})</h2>${x}${a.map(card).join("")}` : "");
  const ap = by("אושר לחשבונית");
  $("#il").innerHTML = sec("מחכות לאישור חשבונית", by("לוקט"))
    + sec("אושרו, מחכות למעבר לחשבשבת", ap, `<div class="row" style="margin-bottom:10px"><button id="dl">הורדת קובץ (CSV)</button><span class="mut">לקליטה ידנית, כל עוד התוכנה על השרת לא פועלת</span></div>`)
    + sec("בהעברה לחשבשבת", by("יוצא לחשבשבת"), `<p class="mut">אם הזמנה נתקעה כאן, לבדוק בחשבשבת אם נקלטה לפני שמחזירים, כדי שלא תצא פעמיים.</p>`) || `<div class="empty">אין הזמנות בשלב הזה</div>`;
  if ($("#dl")) $("#dl").onclick = () => invoiceCsv(ap, lines);
  $("#il").onclick = async (e) => {
    const b = e.target.closest("button[data-a]"); if (!b) return; const c = b.closest("[data-o]"), p_order = Number(c.dataset.o), act = b.dataset.a; let r;
    if (act === "back") { const v = c.querySelector("[data-r]"); if (!v.value.trim()) { v.focus(); return toast("כתבו סיבה"); } r = ["pick_release", { p_order, p_reason: v.value.trim() }]; }
    if (act === "done") { const v = c.querySelector("[data-doc]"); if (!v.value.trim()) { v.focus(); return toast("כתבו את מספר החשבונית"); } r = ["invoice_close", { p_order, p_done: true, p_doc: v.value.trim() }]; }
    if (act === "ok" || act === "undo") { if (!confirmTwice(b)) return; r = act === "ok" ? ["invoice_approve", { p_order }] : ["invoice_close", { p_order, p_done: false, p_doc: "" }]; }
    b.disabled = true; const { error } = await sb.rpc(...r); if (error) rpcErr(error); else toast("עודכן"); showInvoices();
  };
}
function invoiceCsv(list, lines) {
  const rows = [["מס הזמנה", "חשבון לקוח", "שם לקוח", "סוכן", "מפתח פריט", "ברקוד", "שם פריט", "אריזות", "יחידות", "סה\"כ יחידות", "מחיר", "הנחה %", "סכום", "הערות"]];
  for (const o of list) for (const l of lines.filter((x) => x.order_id === o.id && pickedUnits(x) > 0)) {
    const u = pickedUnits(l);
    rows.push([o.id, o.customer_account, o.customer_name, o.agent_no ?? "", l.item_key, l.items?.barcode || "", l.item_name, Number(l.picked_packs), Number(l.picked_units), u, l.price, Number(l.discount_pct || 0), (u * l.price * (1 - Number(l.discount_pct || 0) / 100)).toFixed(2), o.notes || ""]);
  }
  const csv = "\ufeff" + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = `חשבוניות עינבר ${new Date().toLocaleDateString("he-IL").replace(/\./g, "-")}.csv`; a.click();
}

/* ---------- customer invoices + debt (from Hashavshevet) ---------- */
let docCust = "", hasDocs = false; // הלשונית מופיעה רק אחרי שהגיעו נתונים מחשבשבת
const KIND_HE = { invoice: "חשבונית", credit: "חשבונית זיכוי" };
const dmy = (d) => String(d).slice(0, 10).split("-").reverse().join("/");
async function showDocs() {
  if (!["customer", "agent"].includes(me.role) && !isStaff()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  const one = me.role === "customer" && !hasBranches();
  if (one) docCust = customers[0]?.account || me.customer_account || "";
  else if (!customers.some((c) => c.account === docCust)) docCust = "";
  view.innerHTML = `<h1>${me.role === "customer" ? "החשבוניות שלי" : "חשבוניות וחוב"}</h1>
    ${one ? "" : `<div class="card"><label>${me.role === "customer" ? "סניף" : "לקוח"}${me.role === "customer" ? "" : ""}<select id="dc"></select></label></div>`}<div id="dl"></div>`;
  const fill = () => {
    const list = customers;
    $("#dc").innerHTML = `<option value="">${me.role === "customer" ? "בחרו סניף…" : `בחרו לקוח… (${list.length})`}</option>` + list.map((c) => `<option value="${esc(c.account)}" ${c.account === docCust ? "selected" : ""}>${esc(c.name)} · ${esc(c.account)}${c.city ? " · " + esc(c.city) : ""}</option>`).join("");
  };
  if (!one) { fill(); $("#dc").onchange = (e) => { docCust = e.target.value; loadDocs(); }; if (me.role !== "customer") custCombo($("#dc")); }
  loadDocs();
}
async function loadDocs() {
  const acc = docCust, box = $("#dl"); if (!acc) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="sk"><i></i><i></i><i></i><i></i></div>`;
  const [b, d] = await Promise.all([
    sb.from("customer_balances").select("*").eq("account", acc),
    sb.from("customer_docs").select("id,kind,doc_no,doc_date,total").eq("account", acc).order("doc_date", { ascending: false }).order("id", { ascending: false }).limit(500)]);
  if (acc !== docCust || !box.isConnected) return;
  if (b.error || d.error) { box.innerHTML = `<div class="empty">הטעינה נכשלה, נסו שוב</div>`; return; }
  const bal = b.data.reduce((s, x) => s + Number(x.balance), 0), at = b.data.map((x) => x.as_of).sort()[0];
  box.innerHTML = `<div class="card debt">${b.data.length ? `<div class="mut">${bal > 0 ? "חוב" : bal < 0 ? "יתרת זכות" : "אין חוב"}</div><div class="v ${bal > 0 ? "owe" : ""}">₪${money(Math.abs(bal))}</div><div class="mut">נכון ל־${new Date(at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}</div>` : `<div class="mut">היתרה עוד לא הגיעה מהנהלת החשבונות</div>`}</div>
    ${d.data.length ? d.data.map((x) => `<a class="pickrow" href="#doc/${x.id}"><span class="grow"><b>${KIND_HE[x.kind]} ${esc(x.doc_no)}</b><span class="mut">${dmy(x.doc_date)}</span></span><b class="${x.kind === "credit" ? "cr" : ""}" dir="ltr">${x.kind === "credit" ? "-" : ""}₪${money(x.total)}</b><span>←</span></a>`).join("") : `<div class="empty">אין חשבוניות להצגה</div>`}`;
}
async function showDoc(id) {
  view.onclick = null; view.onchange = null; view.oninput = null; view.innerHTML = `<div class="sk"><i></i><i></i><i></i><i></i></div>`;
  const { data: d } = await sb.from("customer_docs").select("*").eq("id", id).single();
  if (!d) { view.innerHTML = `<div class="empty">המסמך לא נמצא</div>`; return; }
  const c = customers.find((x) => x.account === d.account) || { account: d.account, name: "" };
  view.innerHTML = `<div class="row"><h1 class="grow">${KIND_HE[d.kind]} ${esc(d.doc_no)}</h1><a href="#docs">לכל החשבוניות</a></div>
    <div class="card"><b>${esc(c.name)}</b> · ${esc(d.account)}<div class="mut">${dmy(d.doc_date)}</div></div>
    <div class="row" style="margin:12px 0"><button class="pri" id="wa">שליחה בוואטסאפ</button><button id="pdf">הורדת PDF</button></div>
    <table class="lines"><thead><tr><th>פריט</th><th class="num">כמות</th><th class="num">מחיר</th><th class="num">הנחה</th><th class="num">סכום</th></tr></thead><tbody>
    ${d.lines.map((l) => `<tr><td>${esc(l.name)}<div class="mut">${esc(l.item_key)}</div></td><td class="num" data-h="כמות">${Number(l.qty)}</td><td class="num" data-h="מחיר">${money(l.price)}</td><td class="num" data-h="הנחה">${Number(l.discount_pct) ? Number(l.discount_pct) + "%" : ""}</td><td class="num" data-h="סכום">${money(l.total)}</td></tr>`).join("")}
    ${d.net != null ? `<tr><th colspan="4">לפני מע"מ</th><th class="num">${money(d.net)}</th></tr>` : ""}${d.vat != null ? `<tr><th colspan="4">מע"מ</th><th class="num">${money(d.vat)}</th></tr>` : ""}
    <tr><th colspan="4">סה"כ</th><th class="num">₪${money(d.total)}</th></tr></tbody></table>`;
  const name = `${KIND_HE[d.kind]} ${d.doc_no}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
  let blob = null; try { blob = docPdf(d, c); } catch (e) { toast("הכנת ה-PDF נכשלה"); return; } // מוכן מראש: שיתוף חייב לבוא מיד אחרי הלחיצה
  const save = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const viaApp = async (mode) => { const u8 = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); window.InbarApp.pdf(btoa(s), name, mode); };
  $("#pdf").onclick = () => (window.InbarApp ? viaApp("open") : IN_WEBVIEW ? toast("צריך לעדכן את האפליקציה כדי להוריד PDF") : save());
  $("#wa").onclick = async () => {
    if (window.InbarApp) return viaApp("whatsapp");
    if (IN_WEBVIEW) return toast("צריך לעדכן את האפליקציה כדי לשלוח PDF");
    const file = new File([blob], name, { type: "application/pdf" });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== "AbortError") { save(); toast("הקובץ ירד. צרפו אותו בוואטסאפ"); } } return; }
    save(); toast("הקובץ ירד. בחרו איש קשר בוואטסאפ וצרפו אותו"); window.open("https://web.whatsapp.com/", "_blank", "noopener");
  };
}
// PDF בלי ספריות: כל עמוד מצויר כתמונה, וכך העברית תמיד יוצאת נכון
function docPdf(d, c) {
  const W = 1240, H = 1754, M = 80, pages = []; let g, y;
  const X = { name: W - M, qty: 560, price: 430, disc: 290, sum: 200 };
  const text = (t, x, yy, o = {}) => { g.font = `${o.b ? "700" : "400"} ${o.s || 26}px Heebo, Arial, sans-serif`; g.textAlign = o.a || "right"; g.direction = o.ltr ? "ltr" : "rtl"; g.fillStyle = o.c || "#111"; g.fillText(t, x, yy); };
  const line = (yy, c2 = "#bbb") => { g.fillStyle = c2; g.fillRect(M, yy, W - 2 * M, 2); };
  const wrap = (t, w) => { g.font = "400 26px Heebo, Arial, sans-serif"; const out = []; let cur = ""; for (const p of String(t).split(/\s+/)) { if (cur && g.measureText(cur + " " + p).width > w) { out.push(cur); cur = p; } else cur = cur ? cur + " " + p : p; } out.push(cur); return out.slice(0, 3); };
  const head = () => { text("פריט", X.name, y, { b: 1 }); text("כמות", X.qty, y, { b: 1 }); text("מחיר", X.price, y, { b: 1 }); text("הנחה", X.disc, y, { b: 1 }); text("סכום", X.sum, y, { b: 1 }); line(y + 14, "#444"); y += 54; };
  const page = () => { const cv = document.createElement("canvas"); cv.width = W; cv.height = H; g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); pages.push(cv); y = 110; };
  page();
  text('ענבר שיווק והפצה בע"מ', W - M, y, { b: 1, s: 38 }); y += 70;
  text(`${KIND_HE[d.kind]} מס' ${d.doc_no}`, W - M, y, { b: 1, s: 46 }); text(dmy(d.doc_date), M, y, { a: "left", ltr: 1, s: 30 }); y += 44;
  text("העתק לעיון, אינו מסמך מקור", W - M, y, { s: 24, c: "#777" }); y += 60;
  text(`לכבוד: ${c.name || ""}`, W - M, y, { b: 1, s: 30 }); y += 42;
  text(`חשבון ${d.account}${c.address ? " · " + c.address : ""}${c.city ? " · " + c.city : ""}`, W - M, y); y += 70; head();
  for (const l of d.lines) {
    const nm = wrap(l.name || l.item_key, X.name - X.qty - 20); if (y + nm.length * 34 > H - 150) { page(); head(); }
    text(String(Number(l.qty)), X.qty, y, { ltr: 1 }); text(money(l.price), X.price, y, { ltr: 1 }); if (Number(l.discount_pct)) text(Number(l.discount_pct) + "%", X.disc, y, { ltr: 1 }); text(money(l.total), X.sum, y, { ltr: 1 });
    for (const t of nm) { text(t, X.name, y); y += 34; } line(y - 16, "#e5e5e5"); y += 22;
  }
  if (y > H - 300) page();
  y += 20; for (const [t, v, b] of [['לפני מע"מ', d.net], ['מע"מ', d.vat], ['סה"כ', d.total, 1]]) if (v != null) { text(t, 520, y, { b, s: b ? 34 : 28 }); text("₪" + money(v), M, y, { a: "left", ltr: 1, b, s: b ? 34 : 28 }); y += 48; }
  pages.forEach((cv, i) => { g = cv.getContext("2d"); text(`עמוד ${i + 1} מתוך ${pages.length}`, W / 2, H - 50, { a: "center", s: 20, c: "#777" }); });
  // כתיבת קובץ ה-PDF
  const enc = new TextEncoder(), parts = [], off = []; let len = 0;
  const put = (x) => { const u = typeof x === "string" ? enc.encode(x) : x; parts.push(u); len += u.length; };
  const obj = (n, f) => { off[n] = len; put(`${n} 0 obj\n`); f(); put("\nendobj\n"); };
  put("%PDF-1.4\n"); const N = pages.length;
  obj(1, () => put("<</Type/Catalog/Pages 2 0 R>>")); obj(2, () => put(`<</Type/Pages/Count ${N}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}]>>`));
  pages.forEach((cv, i) => {
    const n = 3 + i * 3, jpg = Uint8Array.from(atob(cv.toDataURL("image/jpeg", 0.9).split(",")[1]), (ch) => ch.charCodeAt(0)), st = "q 595 0 0 842 0 0 cm /I Do Q";
    obj(n, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`));
    obj(n + 1, () => { put(`<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`); put(jpg); put("\nendstream"); });
    obj(n + 2, () => put(`<</Length ${st.length}>>\nstream\n${st}\nendstream`));
  });
  const xr = len, tot = 3 + N * 3; put(`xref\n0 ${tot}\n0000000000 65535 f \n`); for (let i = 1; i < tot; i++) put(String(off[i]).padStart(10, "0") + " 00000 n \n");
  put(`trailer\n<</Size ${tot}/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}

/* ---------- order tracking for the customer ---------- */
const TRACK = ["התקבלה", "אושרה", "בהכנה", "מוכנה", "יצאה לדרך", "נמסרה"];
const trackStep = (o) => o.ship_status === "נמסר" ? 5 : o.ship_status === "יצא לדרך" ? 4 : ["לוקט", "אושר לחשבונית", "יוצא לחשבשבת", "נקלט"].includes(o.status) ? 3 : o.status === "בליקוט" ? 2 : o.status === "מאושר" ? 1 : 0;
const arrivalText = (o) => o.arrival_date ? `${new Date(o.arrival_date + "T12:00").toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "numeric" })}${o.arrival_note ? ", " + o.arrival_note : ""}` : "";
function trackHtml(o) {
  if (["נדחה", "בוטל", "טיוטה"].includes(o.status)) return "";
  const n = trackStep(o), f = isStaff() && n >= 1;
  return `<div class="card"><div class="track">${TRACK.map((t, i) => `<div class="${i <= n ? "on" : ""}"><i>${i < n || n === 5 ? "✓" : i + 1}</i>${t}</div>`).join("")}</div>
    <div class="arr">${n === 5 ? "ההזמנה נמסרה" : o.arrival_date ? `צפויה להגיע: <b>${esc(arrivalText(o))}</b>` : `<span class="mut">מועד ההגעה עוד לא נקבע</span>`}</div>
    ${f ? `<div class="row"><label>תאריך הגעה<input type="date" id="ad" value="${o.arrival_date || ""}"></label><label>שעות או הערה ללקוח<input id="an" maxlength="80" placeholder="בין 8 ל-12" value="${esc(o.arrival_note)}"></label><label>משלוח<select id="as">${[["", "עוד לא יצא"], ["יצא לדרך", "יצא לדרך"], ["נמסר", "נמסר"]].map(([v, t]) => `<option value="${v}" ${v === o.ship_status ? "selected" : ""}>${t}</option>`).join("")}</select></label><button id="asv">שמירת מועד</button></div>` : ""}</div>`;
}

/* ---------- notes: agent to office ---------- */
async function refreshNotes() {
  const { count } = await sb.from("office_notes").select("id", { count: "exact", head: true }).is("handled_at", null);
  const b = $("#noteN"); if (b) { b.hidden = !count; b.textContent = count || ""; }
}
async function showNotes() {
  if (me.role !== "agent" && !isStaff()) return showHome();
  view.onclick = null; view.onchange = null; view.oninput = null;
  view.innerHTML = `<h1>${isStaff() ? "הערות מהסוכנים" : "הערות למשרד"}</h1>
    ${me.role === "agent" ? `<form class="card" id="nf"><label>לקוח (לא חובה)<select id="na"><option value="">הערה כללית</option>${customers.map((c) => `<option value="${esc(c.account)}">${esc(c.name)} · ${esc(c.account)}</option>`).join("")}</select></label><label>מה לכתוב למשרד<textarea id="nb" rows="3" maxlength="1000" required></textarea></label><button class="pri">שליחה למשרד</button></form>` : ""}<div id="nl"><div class="sk"><i></i><i></i><i></i><i></i></div></div>`;
  if ($("#na")) custCombo($("#na"));
  if ($("#nf")) $("#nf").onsubmit = async (e) => {
    e.preventDefault(); const body = $("#nb").value.trim(); if (!body) return; const b = $("#nf button"); b.disabled = true;
    const { error } = await sb.from("office_notes").insert({ account: $("#na").value || null, body });
    if (error) { b.disabled = false; return toast("השליחה נכשלה, נסו שוב"); }
    toast("נשלח למשרד"); showNotes();
  };
  const box = $("#nl");
  const [{ data, error }, us] = await Promise.all([sb.from("office_notes").select("*").order("created_at", { ascending: false }).limit(300), isStaff() ? sb.from("app_users").select("id,full_name") : { data: [] }]);
  if (!box.isConnected) return; if (error) { box.innerHTML = `<div class="empty">הטעינה נכשלה, נסו שוב</div>`; return; }
  const who = Object.fromEntries((us.data || []).map((u) => [u.id, u.full_name]));
  const row = (n) => { const c = customers.find((x) => x.account === n.account); return `<div class="card note"><div class="mut">${isStaff() ? esc(who[n.created_by] || "סוכן") + " · " : ""}${n.account ? esc(c?.name || "") + " · " + esc(n.account) : "כללי"} · ${new Date(n.created_at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}</div><div class="body">${esc(n.body)}</div>${n.handled_at ? `<span class="st ok">טופל</span>` : isStaff() ? `<button data-n="${n.id}">סימון טופל</button>` : `<span class="st wait">מחכה לטיפול</span>`}</div>`; };
  const open = data.filter((n) => !n.handled_at), done = data.filter((n) => n.handled_at);
  box.innerHTML = open.map(row).join("") + (done.length ? `<details><summary>טופלו (${done.length})</summary>${done.map(row).join("")}</details>` : "") || `<div class="empty">אין הערות</div>`;
  box.onclick = async (e) => { const b = e.target.closest("[data-n]"); if (!b) return; b.disabled = true; const { error: er } = await sb.rpc("note_done", { p_note: Number(b.dataset.n) }); if (er) return rpcErr(er); refreshNotes(); showNotes(); };
}

/* ---------- users (admin) ---------- */
async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
  if (data?.error) throw new Error(data.error);
  return data;
}
// החברות = קודי המיון של הקטלוג
const companies = () => { const m = new Map(); for (const i of items) if (i.sort_code && i.sort_name) m.set(Number(i.sort_code), i.sort_name); return [...m].sort((a, b) => a[1].localeCompare(b[1], "he")); };
const compName = (c) => items.find((i) => Number(i.sort_code) === Number(c))?.sort_name || `חברה ${c}`;
function discForm(u, rows) { // אחוז לכל החברות, ואחוז אחר לחברות מסוימות
  document.querySelector("#discf")?.remove();
  const cs = companies(), all = rows.find((r) => !r.sort_code);
  for (const r of rows) if (r.sort_code && !cs.some(([c]) => c === Number(r.sort_code))) cs.push([Number(r.sort_code), compName(r.sort_code)]);
  const line = (c = "", p = "") => `<div class="row dline"><select data-c aria-label="חברה"><option value="">בחירת חברה…</option>${cs.map(([k, n]) => `<option value="${k}" ${Number(c) === k ? "selected" : ""}>${esc(n)}</option>`).join("")}</select><input data-p inputmode="decimal" value="${p}" placeholder="אחוז" aria-label="אחוז"><button type="button" class="link" data-rm>הסרה</button></div>`;
  $("#ul").insertAdjacentHTML("beforebegin", `<div id="discf"><form class="card"><h3>עד כמה הנחה ${esc(u.full_name)} יכול לתת לבד</h3>
    <label>גורף, על כל החברות, עד 25%<input id="dall" inputmode="decimal" value="${all ? Number(all.max_pct) : ""}" placeholder="0"></label>
    <h3>חברות עם אחוז אחר</h3><div id="dls">${rows.filter((r) => r.sort_code).map((r) => line(r.sort_code, Number(r.max_pct))).join("")}</div>
    <div class="row"><button type="button" id="dadd">+ חברה</button><span class="grow"></span><button type="button" id="dcan">סגירה</button><button class="pri">שמירה</button></div>
    <p class="mut">יותר מזה הסוכן יכול רק לבקש הנחה מיוחדת, והיא מחכה לאישור מנהל. סוכן שהאתר פתוח אצלו יראה את השינוי אחרי רענון.</p></form></div>`);
  const box = $("#discf"); box.scrollIntoView({ block: "center" }); box.querySelector("#dall").focus({ preventScroll: true });
  box.onclick = (e) => { if (e.target.id === "dadd") { $("#dls").insertAdjacentHTML("beforeend", line()); $("#dls").lastElementChild.querySelector("select").focus(); } else if (e.target.id === "dcan") box.remove(); else if (e.target.closest("[data-rm]")) e.target.closest(".dline").remove(); };
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault(); const num = (v) => { const t = v.trim().replace(",", ".").replace("%", ""); return /^\d+(\.\d+)?$/.test(t) && Number(t) <= 25 ? Number(t) : null; };
    const out = [], g = $("#dall").value.trim(), gp = g === "" ? 0 : num(g); if (gp == null) return toast("אפשר לתת לסוכן עד 25%"); out.push({ sort_code: 0, max_pct: gp });
    for (const d of box.querySelectorAll(".dline")) { const c = Number(d.querySelector("[data-c]").value), p = num(d.querySelector("[data-p]").value); if (!c) return toast("צריך לבחור חברה"); if (p == null) return toast(`אפשר לתת עד 25%: ${compName(c)}`); if (out.some((x) => x.sort_code === c)) return toast(`${compName(c)} מופיעה פעמיים`); out.push({ sort_code: c, max_pct: p }); }
    const { error } = await sb.rpc("set_agent_discounts", { p_user: u.id, p_rows: out }); if (error) return rpcErr(error); toast("ההנחות נשמרו"); showUsers();
  };
}
async function showUsers() {
  if (me.role !== "admin") return showCatalog();
  view.innerHTML = `<h1>משתמשים</h1>
    <form class="card grid2" id="uf">
      <label>שם<input name="full_name" required></label>
      <label>מייל, או שם משתמש למי שאין מייל<input name="email" autocapitalize="none" placeholder="לדוגמה mahsan1" required></label>
      <label>סיסמה או קוד, 8 תווים לפחות (ריק = נשלחת הזמנה במייל)<input name="password" minlength="8"></label>
      <label>תפקיד<select name="role">${Object.entries(ROLE_HE).map(([k, v]) => `<option value="${k}" ${k === "agent" ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label>מספר סוכן (לסוכן)<input name="agent_no" inputmode="numeric"></label>
      <label>חשבון לקוח (ללקוח)<input name="customer_account" list="custs"></label>
      <datalist id="custs">${customers.map((c) => `<option value="${esc(c.account)}">${esc(c.name)}</option>`).join("")}</datalist>
      <div class="row"><button class="pri">הוספת משתמש</button></div>
    </form>
    <h2>קיימים</h2><div id="ul"><div class="sk"><i></i><i></i><i></i><i></i></div></div>`;
  $("#uf").onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    if (!f.email.includes("@")) { if (!/^[a-z0-9._-]{2,30}$/i.test(f.email.trim())) return toast("שם משתמש: אותיות באנגלית ומספרים בלבד"); if (!f.password) return toast("למשתמש בלי מייל צריך לתת קוד"); }
    f.email = asMail(f.email);
    try { await callAdmin({ action: "create", ...f, password: f.password || undefined, redirect: location.origin + location.pathname, agent_no: f.agent_no ? Number(f.agent_no) : null }); toast("נוסף"); showUsers(); } catch (err) { toast(err.message); }
  };
  try {
    const [{ users }, dq] = await Promise.all([callAdmin({ action: "list" }), sb.from("agent_discounts").select("user_id,sort_code,max_pct")]);
    const dRows = (id) => (dq.data || []).filter((r) => r.user_id === id).sort((a, b) => a.sort_code - b.sort_code);
    const discSummary = (id) => { const r = dRows(id); return r.length ? r.map((x) => `${x.sort_code ? compName(x.sort_code) : "הכול"} ${Number(x.max_pct)}%`).join(", ") : "לא נקבע, לכן 0%"; };
    $("#ul").innerHTML = `<table><thead><tr><th>שם</th><th>מייל</th><th>תפקיד</th><th>סוכן</th><th>לקוח</th><th>פעיל</th><th>מאשר הזמנות</th><th>מאשר חשבוניות</th><th>הנחות</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr data-u="${u.id}"><td>${esc(u.full_name)}</td><td>${esc(u.email.replace(USER_DOM, ""))}</td><td>${ROLE_HE[u.role] || u.role}</td><td>${u.agent_no ?? ""}</td><td>${esc(u.customer_account || "")}</td>
        <td>${u.active ? "כן" : "לא"}</td><td>${["admin", "approver"].includes(u.role) ? `<button class="link" data-act="${u.can_approve ? "apoff" : "apon"}">${u.can_approve ? "כן (לבטל)" : "לא (להפעיל)"}</button>${u.can_approve_at ? `<div class="mut">${esc(users.find((x) => x.id === u.can_approve_by)?.full_name || "")} · ${new Date(u.can_approve_at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}</div>` : ""}` : ""}</td><td>${["admin", "approver"].includes(u.role) ? `<button class="link" data-act="${u.can_invoice ? "invoff" : "invon"}">${u.can_invoice ? "כן (לבטל)" : "לא (להפעיל)"}</button>` : ""}</td><td>${u.role === "agent" ? `<button class="link" data-act="disc">הנחות</button><div class="mut">${esc(discSummary(u.id))}</div>` : ""}</td><td>${u.id === me.id ? "" : `<button class="link" data-act="${u.active ? "off" : "on"}">${u.active ? "השבתה" : "הפעלה"}</button> · <button class="link" data-act="pw">סיסמה חדשה</button>`}</td></tr>`).join("")}</tbody></table>`;
    $("#ul").onclick = async (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return; const id = b.closest("tr").dataset.u;
      if (b.dataset.act === "disc") { if (dq.error) return toast("ההגדרות לא נטענו, רעננו את הדף"); return discForm(users.find((u) => u.id === id), dRows(id)); }
      try {
        if (b.dataset.act === "pw") { const p = prompt("סיסמה חדשה (8 תווים לפחות)"); if (!p) return; await callAdmin({ action: "update", id, password: p }); }
        else if (b.dataset.act === "apon" || b.dataset.act === "apoff") { const { error } = await sb.rpc("set_can_approve", { p_user: id, p_on: b.dataset.act === "apon" }); if (error) throw error; if (id === me.id) me.can_approve = b.dataset.act === "apon"; }
        else if (b.dataset.act === "invon" || b.dataset.act === "invoff") await callAdmin({ action: "update", id, can_invoice: b.dataset.act === "invon" });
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
