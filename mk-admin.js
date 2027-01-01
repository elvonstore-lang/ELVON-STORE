// ELVON Marketing: عمليات الإدارة الحقيقية (طلبات، مخزون، عملات، منتجات، أكواد، إعدادات).
// منقولة حرفيا من لوحة الإدارة القديمة ديال المتجر باش تبقى نفس القواعد: مخزون، عملات الزبناء، تتبع الطلب.
// الدوال كتاخد Firestore من برا (F) باش تخدم ف المتصفح (CDN) وف الاختبارات (Emulator).

const COIN_CODE_SALT = 'elvon-coin-v1';
// 12 د الليل ديال اليوم بتوقيت المغرب
function casaMidnight(now) {
  now = now || Date.now();
  try {
    const pr = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Casablanca', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(now));
    const g = k => Number((pr.find(x => x.type === k) || {}).value) || 0;
    return now - (((g('hour') % 24) * 3600 + g('minute') * 60 + g('second')) * 1000) - (now % 1000);
  } catch (e) { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); }
}
const WHEEL_START = Date.UTC(2026, 10, 24);
const WHEEL_GAP = 24 * 3600 * 1000;
const WHEEL_VALUES = [5, 0, 10, 1, 50, 2, 20, 3];
const WHEEL_WEIGHTS = [0, 26, 0, 22, 0, 19, 0, 11];
const STATUSES = ['جديد', 'قيد التجهيز', 'تم الشحن', 'تم التسليم', 'ملغي'];

export const normPhone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('212')) d = d.slice(3); return d.replace(/^0+/, '').slice(-9); };
const resQty = (q) => Math.max(0, Math.floor(Number(q)) || 0);
const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const GAL = (id) => ['track', 'g_' + id, 'orders', 'imgs'];

export function createAdmin({ db, F, getProducts, onChange = () => {}, notify = () => {}, compress = async (x) => x, stockDebounceMs = 1500, upload = null, getOrders = null }) {
  const { doc, getDoc, setDoc, getDocs, deleteDoc, collection } = F;
  const clean = (o) => { const c = JSON.parse(JSON.stringify(o)); delete c._docId; return c; };

  // ===== طبقة السحابة (نفس سلوك ElvonCloud ف المتجر: كلشي merge) =====
  const C = {
    lastError: null, _bumpT: null,
    bump() { clearTimeout(C._bumpT); C._bumpT = setTimeout(() => { setDoc(doc(db, 'settings', 'main'), { catalogV: Date.now() }, { merge: true }).catch(() => {}); }, 1200); },
    async getPath(a) { try { const s = await getDoc(doc(db, ...a)); C.lastError = null; return s.exists() ? s.data() : null; } catch (e) { C.lastError = (e && e.code) || 'unknown'; return null; } },
    async setPath(a, p) { try { await setDoc(doc(db, ...a), clean(p), { merge: true }); return true; } catch (e) { C.lastError = (e && e.code) || 'unknown'; return false; } },
    async listPath(a) { try { const s = await getDocs(collection(db, ...a)); const out = []; s.forEach(d => out.push({ ...d.data(), _docId: d.id })); C.lastError = null; return out; } catch (e) { C.lastError = (e && e.code) || 'unknown'; return []; } },
    async saveItem(col, id, p) {
      try {
        const c = clean(p); await setDoc(doc(db, col, String(id)), c, { merge: true });
        if (col === 'products' && Object.keys(c).some(k => k !== 'stock' && k !== 'updatedAt')) C.bump();
        return true;
      } catch (e) { C.lastError = (e && e.code) || 'unknown'; notify('تعذر الحفظ ف السحابة (تحقق من الصلاحيات)'); return false; }
    },
    async deleteItem(col, id) {
      try { await deleteDoc(doc(db, col, String(id))); if (col === 'products') C.bump(); return true; }
      catch (e) { C.lastError = (e && e.code) || 'unknown'; notify('تعذر الحذف من السحابة (تحقق من الصلاحيات)'); return false; }
    }
  };

  // ===== أماكن العملات + أكواد محمية (PBKDF2) =====
  const WP = {
    code: (c) => ['promos', 'COIN_' + c],
    main: (uid) => ['settings', 'wal_' + uid],
    items: (uid) => ['track', 'w_' + uid, 'orders'],
    order: (uid, id) => ['track', 'w_' + uid, 'orders', id]
  };
  const usesPath = (code) => ['track', 'c_' + code, 'orders'];
  const codeKeyCache = {}; const coinValueCache = {};
  async function codeKey(code) {
    if (codeKeyCache[code]) return codeKeyCache[code];
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(COIN_CODE_SALT), iterations: 120000, hash: 'SHA-256' }, base, 96);
    return (codeKeyCache[code] = hex(bits));
  }
  const refHashed = (ck) => ({ id: 'h' + ck, doc: ['promos', 'CH_' + ck], uses: ['track', 'c_h' + ck, 'orders'], redeemId: 'R_h' + ck, ck });
  const refLegacy = (code) => ({ id: code, doc: WP.code(code), uses: usesPath(code), redeemId: 'R_' + code, code });
  const refOf = (r) => (r && r.ck ? refHashed(String(r.ck)) : refLegacy(String(r && r.code || '')));
  async function codeUsers(ref) {
    const list = await C.listPath(ref.uses);
    return list.sort((a, b) => (a.at || 0) - (b.at || 0) || String(a._docId).localeCompare(String(b._docId))).map(x => x._docId);
  }
  async function coinValue(ref, uid) {
    const k = ref.id + '|' + (uid || '');
    if (k in coinValueCache) return coinValueCache[k];
    const d = await C.getPath(ref.doc);
    let failed = !d && !!C.lastError;
    let v = d && d.type === 'coin' ? Math.floor(Number(d.coins) || 0) : 0;
    if (v && Number(d.maxUses) > 0 && uid) {
      const users = await codeUsers(ref);
      if (!users.length && C.lastError) failed = true;
      const i = users.indexOf(uid); if (i < 0 || i >= Number(d.maxUses)) v = 0;
    }
    if (!failed) coinValueCache[k] = v;
    return v;
  }
  function validSpins(list) {
    const ok = [];
    list.map(x => ({ ...x, at: Math.floor(Number(x.at) || 0), coins: Math.floor(Number(x.coins)) }))
      .filter(x => String(x._docId) === 'S_' + x.at && x.at >= WHEEL_START && x.at <= Date.now() + 10 * 60000 && [0, 1, 2, 3, 5, 10, 15].includes(x.coins))
      .sort((a, b) => a.at - b.at)
      .forEach(x => { if (!ok.length || x.at - ok[ok.length - 1].at >= WHEEL_GAP - 60000) ok.push(x); });
    return ok;
  }
  async function cloudWalletItems(uid) {
    const items = await C.listPath(WP.items(uid));
    const red = items.filter(x => x.kind === 'redeem');
    const games = await Promise.all(red.map(async r => ({ ...r, coins: await coinValue(refOf(r), uid) })));
    return { games: games.concat(validSpins(items.filter(x => x.kind === 'spin'))), ords: items.filter(x => x.kind === 'order') };
  }
  async function adjustWallet(uid, delta) {
    if (!uid) return { ok: false };
    const main = await C.getPath(WP.main(uid));
    const { games } = await cloudWalletItems(uid);
    const gameCoins = games.reduce((sum, g) => sum + (Number(g.coins) || 0), 0);
    const cur = Math.floor(Number(main && main.balance) || 0);
    const next = Math.max(-gameCoins, cur + delta);
    const ok = await C.setPath(WP.main(uid), { balance: next, updatedAt: Date.now() });
    return { ok, before: Math.max(0, cur + gameCoins), after: Math.max(0, next + gameCoins) };
  }

  // ===== المخزون: الحجوزات ديال الزبناء كتتطوى ف المنتجات، وخريطة settings/stock =====
  const STOCK_PATH = ['track', 'stock', 'orders'];
  let stockRes = [], folding = false, stockMapT = null, lastPushedMap = '', stockMapRemote = null;
  const products = () => getProducts() || [];
  function scheduleStockMap() {
    clearTimeout(stockMapT);
    stockMapT = setTimeout(pushStockMap, stockDebounceMs);
  }
  async function pushStockMap() {
    clearTimeout(stockMapT);
    const m = {}; products().forEach(p => { if (p && typeof p.stock === 'number') m[p.id] = p.stock; });
    const j = JSON.stringify(m);
    if (j === lastPushedMap || j === JSON.stringify(stockMapRemote || {})) return false;
    lastPushedMap = j;
    return C.saveItem('settings', 'stock', { map: m, at: Date.now() });
  }
  async function loadStock() {
    const d = await C.getPath(['settings', 'stock']);
    stockMapRemote = d && d.map && typeof d.map === 'object' ? d.map : null;
    stockRes = (await C.listPath(STOCK_PATH)).filter(r => r && Array.isArray(r.items));
  }
  async function foldStock() {
    if (folding) return 0;
    folding = true; let n = 0;
    try {
      for (const r of stockRes.slice()) {
        // الحجز خاصو يكون ديال طلب حقيقي: حجز بلا طلب (مزيف) كيتحيد بلا ما ينقص المخزون
        const all = getOrders ? getOrders() : undefined;
        if (all === null) break; // الطلبات باقي ما تحملوش
        const ord = all ? all.find(o => (o._id || o.id) === r._docId) : undefined;
        if (all && !ord) {
          if (Date.now() - Number(r.createdAt || 0) < 2 * 3600000) continue;
          if (await C.deleteItem(STOCK_PATH.join('/'), r._docId)) stockRes = stockRes.filter(x => x._docId !== r._docId);
          continue;
        }
        const ok = await C.deleteItem(STOCK_PATH.join('/'), r._docId);
        if (!ok) break;
        stockRes = stockRes.filter(x => x._docId !== r._docId);
        n++;
        if (r.status === 'ملغي') continue;
        const changed = new Map();
        (r.items || []).forEach(i => {
          const p = products().find(x => x.id === i.id);
          // الكمية ما تفوتش اللي ف الطلب
          const oi = ord ? (ord.items || []).find(x => x.id === i.id) : null;
          if (ord && !oi) return;
          const q = oi ? Math.min(resQty(i.qty), resQty(oi.qty)) : resQty(i.qty);
          if (p && typeof p.stock === 'number') { p.stock = Math.max(0, p.stock - q); changed.set(p.id, p.stock); }
        });
        for (const [id, st] of changed) await C.saveItem('products', id, { stock: st });
      }
    } finally { folding = false; }
    if (n) { scheduleStockMap(); onChange('stock'); }
    return n;
  }
  function setReservations(list) { stockRes = (list || []).filter(r => r && Array.isArray(r.items)); }
  // الإلغاء كيرجع الكمية، والرجوع من الإلغاء كينقصها عاوتاني
  async function applyOrderStock(o, newStatus) {
    if (!o || !o.stockReserved) return;
    const cancel = newStatus === 'ملغي' && !o.stockReturned;
    const undo = newStatus !== 'ملغي' && !!o.stockReturned;
    if (!cancel && !undo) return;
    for (let k = 0; k < 40 && folding; k++) await new Promise(r => setTimeout(r, 150));
    const oid = o._id || o.id;
    if (cancel && stockRes.some(r => r._docId === oid)) {
      await C.deleteItem(STOCK_PATH.join('/'), oid);
      stockRes = stockRes.filter(r => r._docId !== oid);
    } else {
      const sign = cancel ? 1 : -1;
      for (const it of (o.items || [])) {
        const p = products().find(x => x.id === it.id);
        if (p && typeof p.stock === 'number') { p.stock = Math.max(0, p.stock + sign * resQty(it.qty)); await C.saveItem('products', p.id, { stock: p.stock }); }
      }
      scheduleStockMap();
    }
    o.stockReturned = cancel;
    await C.saveItem('orders', oid, { stockReturned: cancel });
    notify(cancel ? '↩️ رجعات الكمية ديال هاد الطلب للمخزون' : '📦 تنقصات الكمية من المخزون عاوتاني');
    onChange('stock');
  }

  // ===== العملات ديال الزبون ملي كتبدل حالة الطلب =====
  async function syncAccountOrder(o) {
    if (!o.uid) return;
    const rec = { status: o.status, coinsSpentApplied: !!o.coinsSpentApplied, coinsEarnedApplied: !!o.coinsEarnedApplied, updatedAt: Date.now() };
    await C.setPath(WP.order(o.uid, o._id || o.id), rec);
  }
  async function applyOrderCoins(o, newStatus) {
    if (!o.uid) return;
    const used = Math.floor(Number(o.coinsUsed) || 0);
    const expected = (o.items || []).reduce((sum, it) => sum + Math.floor(Number((products().find(p => p.id === it.id) || {}).coinsEarn) || 0) * (it.qty || 1), 0);
    const earn = Math.min(Math.floor(Number(o.coinsEarn) || 0), expected || 0);
    let delta = 0; const patch = {};
    if (used) {
      if (newStatus === 'تم التسليم' && !o.coinsSpentApplied) { delta -= used; patch.coinsSpentApplied = true; }
      if (newStatus !== 'تم التسليم' && o.coinsSpentApplied) { delta += used; patch.coinsSpentApplied = false; }
    }
    if (earn) {
      if (newStatus === 'تم التسليم' && !o.coinsEarnedApplied) { delta += earn; patch.coinsEarnedApplied = true; }
      if (newStatus !== 'تم التسليم' && o.coinsEarnedApplied) { delta -= earn; patch.coinsEarnedApplied = false; }
    }
    if (Object.keys(patch).length) {
      const r = await adjustWallet(o.uid, delta);
      if (!r.ok) { notify('ما قدرناش نحدثو عملات الزبون، عاود من بعد'); return false; }
      if (patch.coinsSpentApplied && r.before < used) notify(`انتبه: الزبون كان عندو غير ${r.before} عملة وخلص بـ ${used}`);
      Object.assign(o, patch);
      await C.saveItem('orders', o._id || o.id, patch);
      if (delta) notify(delta > 0 ? `تزادو ${delta} عملة ف حساب ${o.accountName || 'الزبون'} (الرصيد: ${r.after})` : `تنقصو ${-delta} عملة من حساب ${o.accountName || 'الزبون'}`);
    }
    await syncAccountOrder(o);
    return true;
  }
  async function phoneHash(p) {
    const n = normPhone(p);
    if (n.length < 9) return null;
    return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('elvon|' + n)));
  }
  async function pushTracking(o) {
    try {
      const h = await phoneHash(o.phone); if (!h) return;
      await C.setPath(['track', h, 'orders', o._id || o.id], { status: o.status, updatedAt: Date.now(), coinsSpentApplied: !!o.coinsSpentApplied, coinsEarnedApplied: !!o.coinsEarnedApplied });
    } catch (e) { /* التتبع اختياري */ }
  }

  // ===== تغيير حالة الطلب (نفس ترتيب لوحة المتجر القديمة) =====
  async function updateOrderStatus(o, newStatus, extra = {}) {
    if (!o || !STATUSES.includes(newStatus)) return false;
    const oid = o._id || o.id;
    o.status = newStatus;
    await applyOrderCoins(o, newStatus);
    await applyOrderStock(o, newStatus);
    const patch = { status: newStatus, ...extra };
    if (newStatus === 'تم التسليم' && !o.deliveredAt) patch.deliveredAt = Date.now();
    Object.assign(o, patch);
    const ok = await C.saveItem('orders', oid, patch);
    await pushTracking(o);
    onChange('order');
    return ok;
  }

  // ===== المنتجات =====
  async function loadGallery(p) {
    if (!p || !p.hasGallery) return p && p.images ? [...p.images] : [];
    const d = await C.getPath(GAL(p.id));
    return d && Array.isArray(d.images) && d.images.length ? d.images : (p.images || []);
  }
  async function packImages(list) {
    const full = [];
    for (const src of list) full.push(String(src).startsWith('data:image/') ? await compress(src, 640, 0.68) : src);
    const thumb = full.length ? (String(full[0]).startsWith('data:image/') ? await compress(full[0], 360, 0.62) : full[0]) : '';
    return { full, thumb };
  }
  // ===== Firebase Storage: التصاور كيتحطو كملفات (روابط) بلاصة ما يكونو جوا قاعدة البيانات =====
  let uploader = upload;
  function setUploader(fn) { uploader = fn || null; }
  const isData = (x) => String(x || '').startsWith('data:image/');
  async function toStorage(list, id, tag) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const src = list[i];
      if (!isData(src)) { out.push(src); continue; }
      const url = await uploader(src, `products/${id}/${tag}${i}-${Date.now().toString(36)}.jpg`);
      if (!/^https:\/\//.test(String(url || ''))) throw new Error('upload failed');
      out.push(url);
    }
    return out;
  }
  // نقل التصاور القدام: منتج بمنتج. ما كنبدلو والو ف المنتج حتى يتسيفطو التصاور ديالو كاملين
  async function migrateImages(onProgress = () => {}) {
    if (!uploader) return { ok: false, error: 'Firebase Storage ما مربوطش' };
    const list = products().slice(); let done = 0, moved = 0, failed = [];
    for (const p of list) {
      try {
        const gal = await loadGallery(p);
        const src = gal.length ? gal : (p.images || []);
        if (src.some(isData) || (p.images || []).some(isData)) {
          const { full, thumb } = await packImages(src);
          const fullUrls = await toStorage(full, p.id, 'g');
          const thumbUrl = isData(thumb) ? (await toStorage([thumb], p.id, 't'))[0] : (thumb || fullUrls[0]);
          const okG = await C.setPath(GAL(p.id), { images: fullUrls, updatedAt: Date.now() });
          if (!okG) throw new Error('gallery');
          const patch = { images: [thumbUrl], hasGallery: true, imagesCount: fullUrls.length, updatedAt: Date.now() };
          if (!(await C.saveItem('products', p.id, patch))) throw new Error('product');
          Object.assign(p, patch); moved++;
        }
      } catch (e) { failed.push(p.name || p.id); }
      done++; onProgress(done, list.length, p);
    }
    if (moved) onChange('product');
    return { ok: !failed.length, moved, failed, total: list.length };
  }
  async function saveProduct(f) {
    const list = products();
    const id = f.id || ('acc-' + Date.now());
    const old = list.find(x => x.id === f.id);
    const images = [...(f.images || [])];
    if (!images.length) return { ok: false, error: 'خاص على الأقل تصويرة وحدة' };
    const savedObj = {
      id, name: String(f.name || '').trim(), brand: String(f.brand || '').trim() || 'Universal', category: f.category, deal: f.deal || 'none',
      price: Number(f.price), oldPrice: f.oldPrice ? Number(f.oldPrice) : 0, stock: parseInt(f.stock, 10) || 0, desc: String(f.desc || '').trim(),
      coins: Math.max(0, Math.floor(Number(f.coins) || 0)), coinsEarn: Math.max(0, Math.floor(Number(f.coinsEarn) || 0)),
      images, hasGallery: false, updatedAt: Date.now()
    };
    // وقت الدخول للعرض: كيبقى كيف هو إلا المنتج باقي ف نفس العرض
    // عرض البرق يومي: كل مرة كيتسجل ف البرق كيتحسب من اليوم (إلا كان ديجا ف برق ديال اليوم كيبقى نفس الوقت)
    savedObj.dealAt = (savedObj.deal === 'lightning' || savedObj.deal === 'clearance') ? ((old && old.deal === savedObj.deal && Number(old.dealAt) >= casaMidnight()) ? old.dealAt : Date.now()) : 0;
    if (!savedObj.name || !(savedObj.price >= 0) || !savedObj.category) return { ok: false, error: 'السمية، الثمن والقسم ضروريين' };
    if (typeof f.freeShip === 'boolean') savedObj.freeShip = f.freeShip;
    if (images.some(x => String(x).startsWith('data:image/'))) {
      let { full, thumb } = await packImages(images);
      if (uploader) { try { const fu = await toStorage(full, id, 'g'); const tu = await toStorage([thumb], id, 't'); full = fu; thumb = tu[0]; } catch (e) { /* إلا Storage ما خدمش كنبقاو على الطريقة القديمة */ } }
      const ok = await C.setPath(GAL(id), { status: 'جديد', images: full, updatedAt: Date.now() });
      if (ok) { savedObj.images = [thumb]; savedObj.hasGallery = true; savedObj.imagesCount = full.length; }
    }
    if (JSON.stringify(savedObj).length > 900000) return { ok: false, error: 'حجم الصور كبير بزاف، نقص الصور' };
    const ok = await C.saveItem('products', id, savedObj);
    if (!ok) return { ok: false, error: 'ما تسجلش ف السحابة' };
    if (old) Object.assign(old, savedObj); else list.unshift(savedObj);
    const demoted = (savedObj.deal === 'lightning' || savedObj.deal === 'clearance') ? await capDeals(savedObj.deal, id) : [];
    scheduleStockMap();
    onChange('product');
    return { ok: true, product: savedObj, demoted };
  }
  // ماكس 3 منتجات ف كل عرض (برق / تصفية): الأقدم كيرجع عادي أوتوماتيك
  const DEAL_MAX = 3;
  async function capDeals(type, keepId) {
    const when = (p) => Number(p.dealAt) || 0;
    const out0 = [];
    // البرق ديال الأيام اللي فاتو كيرجع عادي
    if (type === 'lightning') { const since = casaMidnight(); for (const p of products().filter(x => x.deal === 'lightning' && x.id !== keepId && when(x) < since)) { if (await patchProduct(p.id, { deal: 'none', dealAt: 0 })) out0.push(p.name); } }
    const inDeal = products().filter(p => p.deal === type).sort((a, b) => (a.id === keepId ? -1 : b.id === keepId ? 1 : when(b) - when(a)));
    const out = [];
    for (const p of inDeal.slice(DEAL_MAX)) { if (await patchProduct(p.id, { deal: 'none', dealAt: 0 })) out.push(p.name); }
    return out0.length > 6 ? [...out, out0.length + ' منتج قديم ديال البرق'] : [...out, ...out0];
  }
  // تعديل سريع (ثمن، مخزون، التوصيل المجاني...) بلا ما نخسرو الصور
  async function patchProduct(id, patch) {
    const p = products().find(x => x.id === id); if (!p) return false;
    const body = { ...patch, updatedAt: Date.now() };
    const ok = await C.saveItem('products', id, body);
    if (!ok) return false;
    Object.assign(p, body);
    if ('stock' in patch) scheduleStockMap();
    onChange('product');
    return true;
  }
  async function deleteProduct(id) {
    const ok = await C.deleteItem('products', id);
    if (!ok) return false;
    try { await C.deleteItem('track/g_' + id + '/orders', 'imgs'); } catch (e) {}
    const list = products(); const i = list.findIndex(p => p.id === id); if (i > -1) list.splice(i, 1);
    scheduleStockMap();
    onChange('product');
    return true;
  }

  // ===== إعدادات المتجر =====
  async function loadStoreSettings() { return (await C.getPath(['settings', 'main'])) || {}; }
  async function saveStoreSettings(s) {
    const body = {
      waPhone: String(s.waPhone || '').replace(/\D/g, ''),
      shippingFee: Math.max(0, Number(s.shippingFee) || 0),
      otherCitiesFee: Math.max(0, Number(s.otherCitiesFee) || 0),
      freeShippingThreshold: Math.max(0, Number(s.freeShippingThreshold) || 0)
    };
    const ok = await C.saveItem('settings', 'main', body);
    return ok ? body : null;
  }

  // ===== أكواد عملات ELVON =====
  const cleanCoinCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  async function addCoinCode(codeRaw, coinsRaw, maxUsesRaw) {
    const code = cleanCoinCode(codeRaw), coins = Math.floor(Number(coinsRaw) || 0), maxUses = Math.floor(Number(maxUsesRaw) || 0);
    if (code.length < 6 || coins < 1) return { ok: false, error: 'دخل كود فيه 6 حروف/أرقام ولا أكثر (مثلا ELVON28X)، وعدد العملات' };
    const rec = { type: 'coin', coins, maxUses, active: true, createdAt: Date.now() };
    const ck = await codeKey(code);
    if (!(await C.saveItem('promos', 'CH_' + ck, { ...rec, deleted: false }))) return { ok: false, error: 'ما تسجلش' };
    if (!(await C.saveItem('orders', 'CODE_' + ck, { ...rec, type: 'coincode', code, ck, status: 'جديد', total: 0 }))) return { ok: false, error: 'ما تسجلش' };
    return { ok: true, code, ck };
  }
  async function toggleCoinCode(ck, active) {
    return (await C.saveItem('promos', 'CH_' + ck, { active })) && (await C.saveItem('orders', 'CODE_' + ck, { active }));
  }
  async function deleteCoinCode(ck) { // كنوقفو وكنخبيو (الزبناء كيحتافظو بالعملات ديالهم)
    return (await C.saveItem('promos', 'CH_' + ck, { active: false, deleted: true })) && (await C.saveItem('orders', 'CODE_' + ck, { active: false, deleted: true }));
  }
  async function coinCodeUses(ck) { return (await C.listPath(refHashed(ck).uses)).length; }

  // ===== التقييمات =====
  const revPath = (pid) => ['track', 'rv_' + pid, 'orders'];
  async function listReviews() {
    const all = await Promise.all(products().map(async p => (await C.listPath(revPath(p.id))).map(r => ({ ...r, id: r.id || r._docId, productId: p.id, productName: p.name }))));
    return all.flat().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
  // مسح طلب نهائيا (غير للطلبات الوهمية): كنلغيو الأول باش ترجع الكمية/العملات صحيحة، من بعد كنمسحو الطلب والتتبع ديالو
  async function deleteOrder(o) {
    if (!o) return false;
    const oid = o._id || o.id;
    if (o.status !== 'ملغي') await updateOrderStatus(o, 'ملغي');
    const h = await phoneHash(o.phone).catch(() => '');
    if (h) await C.deleteItem('track/' + h + '/orders', oid);
    const ok = await C.deleteItem('orders', oid);
    if (ok) onChange('order');
    return ok;
  }
  async function deleteReview(pid, id) { return C.deleteItem('track/rv_' + pid + '/orders', id); }

  return {
    C, STATUSES, loadStock, setReservations, foldStock, pushStockMap, scheduleStockMap,
    updateOrderStatus, deleteOrder, applyOrderStock, applyOrderCoins, adjustWallet, phoneHash, cloudWalletItems,
    loadGallery, saveProduct, patchProduct, deleteProduct, setUploader, migrateImages,
    loadStoreSettings, saveStoreSettings,
    addCoinCode, toggleCoinCode, deleteCoinCode, coinCodeUses, cleanCoinCode,
    listReviews, deleteReview,
    _debug: { get stockRes() { return stockRes; } }
  };
}
