// ELVON AI Company — فريق الوكلاء المستقلين (Vercel Serverless Function)
// كيتشغل كل ساعة، 24/24، من GitHub Actions (ملف .github/workflows/agents.yml) بطلب مؤمّن بسر.
// كل وكيل كيقرا بيانات المتجر الحقيقية من Firestore، كيكتشف مشاكل وفرص، وكيحفظ المهام والسجلات ف قاعدة البيانات.
// القواعد: عمليات آمنة تلقائيا • عمليات بموافقة المدير • عمليات محظورة (ما كتتنفذ أبدا).
// المتغيرات المطلوبة ف Vercel: AGENTS_CRON_SECRET, FIREBASE_SERVICE_ACCOUNT_JSON (اختياري: GROQ_API_KEY للتقارير المكتوبة بالذكاء الاصطناعي، META_ADS_TOKEN + META_AD_ACCOUNT_ID لقراءة أرقام الإعلانات)
const crypto = require('crypto');

const PROJECT = 'elvon-store';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const SITE = 'https://elvon-store.vercel.app/';
const AI_ENDPOINT = 'https://elvon-store.vercel.app/api/ai';
const DAY = 864e5, HOUR = 36e5;
const PAID = 'تم التسليم', CANCEL = 'ملغي';

// ===== الوكلاء =====
const AGENTS = [
  { id: 'marketing', ar: 'سلمى', role: 'التسويق', color: '#f59e0b', duty: 'كتختار المنتجات اللي يستاهلو إشهار وكتراقب نتائج الإعلانات' },
  { id: 'sales', ar: 'ياسين', role: 'المبيعات', color: '#34d399', duty: 'كيتبع الطلبات، المخزون والمداخيل، وكيكتب تقرير المتجر' },
  { id: 'security', ar: 'أمين', role: 'حماية الموقع', color: '#ef4444', duty: 'كيراقب الطلبات المشبوهة وأكواد التخفيض' },
  { id: 'developer', ar: 'ماهر', role: 'المبرمج', color: '#60a5fa', duty: 'كيراقب الموقع، كيصلح الأخطاء وكيطور الجديد' },
  { id: 'content', ar: 'هاشم', role: 'المحتوى والسوشيال ميديا', color: '#f472b6', duty: 'كيوجد منشورات إنستغرام وفيسبوك ورسائل واتساب' },
];

// ===== مستويات الصلاحيات =====
// آمنة: كتتنفذ/تتسجل تلقائيا (تحليل، تقارير، تنبيهات، مسودات)
const SAFE_TYPES = ['report', 'analysis', 'alert', 'draft', 'auto_fix'];
// بموافقة: كتبقى awaiting_approval حتى توافق عليها (تغيير أسعار/مخزون، حملات، نشر إعلانات)
const APPROVAL_TYPES = ['set_price', 'set_stock', 'set_desc', 'campaign', 'publish_ad'];
// محظورة: ما كتتنفذ أبدا، كتتسجل كمحاولة مرفوضة
const FORBIDDEN_TYPES = ['delete_data', 'edit_order', 'db_settings'];
// التنفيذ التلقائي بعد الموافقة (فقط تغييرات بسيطة ومحددة على المنتجات)
const AUTO_EXEC = ['set_price', 'set_stock', 'set_desc'];

// ===== Firestore REST (حساب الخدمة) =====
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let tokCache = { t: '', exp: 0 };
async function accessToken(sa) {
  if (tokCache.t && Date.now() < tokCache.exp - 60e3) return tokCache.t;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const claim = b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }) });
  const d = await r.json();
  if (!d.access_token) throw new Error('TOKEN_FAIL');
  tokCache = { t: d.access_token, exp: Date.now() + (d.expires_in || 3600) * 1000 };
  return d.access_token;
}
const enc = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
  return { stringValue: String(v) };
};
const dec = (f) => {
  if ('stringValue' in f) return f.stringValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('doubleValue' in f) return f.doubleValue;
  if ('booleanValue' in f) return f.booleanValue;
  if ('timestampValue' in f) return new Date(f.timestampValue).getTime();
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(dec);
  if ('mapValue' in f) return Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  return null;
};
const decDoc = (d) => ({ _id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)])) });

function makeFs(sa) {
  async function call(method, path, body, query = '') {
    let last;
    for (let i = 0; i < 3; i++) {
      try {
        const t = await accessToken(sa);
        const r = await fetch(`${BASE}${path}${query}`, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        if (r.status === 429 || r.status >= 500) { last = new Error('HTTP ' + r.status); await sleep(800 * (i + 1)); continue; }
        const j = await r.json();
        if (!r.ok) throw new Error(j.error?.message || ('HTTP ' + r.status));
        return j;
      } catch (e) { last = e; await sleep(800 * (i + 1)); }
    }
    throw last;
  }
  return {
    async list(col, max = 5000) {
      const out = []; let tok = '';
      do {
        const j = await call('GET', `/${col}`, null, `?pageSize=300${tok ? '&pageToken=' + tok : ''}`);
        (j.documents || []).forEach(d => out.push(decDoc(d)));
        tok = j.nextPageToken || '';
      } while (tok && out.length < max);
      return out;
    },
    // قراءة جزء من المجموعة (باش ما نستهلكوش القراءات ديال Firestore ف كل دورة)
    async where(col, field, op, value) {
      const j = await call('POST', ':runQuery', { structuredQuery: { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: field }, op, value: enc(value) } }, limit: 1000 } });
      return (Array.isArray(j) ? j : []).filter(x => x.document).map(x => decDoc(x.document));
    },
    async set(col, id, data) {
      const mask = Object.keys(data).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
      return call('PATCH', `/${col}/${encodeURIComponent(id)}`, { fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }, `?${mask}`);
    },
    async add(col, data) {
      return call('POST', `/${col}`, { fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) });
    },
  };
}

// ===== الذكاء الاصطناعي (اختياري) =====
// نفس الدالة ديال المبرمج: النموذج الكبير هو الأول، وإلا ما جاوبش كيدوز للاحتياط
const AI_SYS = 'أنت خبير تجارة إلكترونية ف المغرب. جاوب بالدارجة المغربية البسيطة بالحروف العربية وبإيجاز، واعتمد فقط على الأرقام اللي كتعطيك، ومتخترعش أرقام ولا مواصفات.';
async function askAI(prompt, key) {
  if (!key) return null;
  try { return String(await require('./dev.js').llm(AI_SYS, prompt, { temperature: 0.4 })).replace(/<think>[\s\S]*?<\/think>/g, '').trim() || null; } catch (e) { return null; }
}

// ===== منطق الوكلاء (دالة نقية: كتقرا بيانات وكترجع نتائج) =====
const mad = (n) => Math.round(Number(n) || 0).toLocaleString('fr-MA') + ' MAD';
const realOf = (orders) => orders.filter(o => !/تجربة/.test(o.customer || ''));
const inWin = (o, a, b) => (o.createdAt || 0) >= a && (o.createdAt || 0) < b;
function sumDelivered(list) { return list.filter(o => o.status === PAID).reduce((s, o) => s + (Number(o.total) || 0), 0); }
function soldBy(list) { const m = {}; list.filter(o => o.status === PAID).forEach(o => (o.items || []).forEach(it => { m[it.id] = (m[it.id] || 0) + (Number(it.qty) || 1); })); return m; }
const hasStock = (p) => p.stock !== undefined && p.stock !== null && p.stock !== '';

function analyze(ctx) {
  const { now, products, orders: allOrders, prev } = ctx;
  const orders = realOf(allOrders), findings = {};
  const add = (agent, f) => { (findings[agent] = findings[agent] || []).push(f); };
  const d7 = orders.filter(o => inWin(o, now - 7 * DAY, now)), p7 = orders.filter(o => inWin(o, now - 14 * DAY, now - 7 * DAY));
  const d14 = orders.filter(o => inWin(o, now - 14 * DAY, now));
  const soldDay = soldBy(d14);
  const salesNow = sumDelivered(d7), salesPrev = sumDelivered(p7);

  // 💰 المبيعات: تقرير المتجر (صباح/مساء)
  add('sales', { type: 'report', key: 'daily-report', title: 'تقرير المتجر', detail: { salesNow, salesPrev, orders7: d7.length, delivered7: d7.filter(o => o.status === PAID).length, cancelled7: d7.filter(o => o.status === CANCEL).length, pendingNow: orders.filter(o => o.status === 'جديد').length, lowStock: products.filter(p => hasStock(p) && Number(p.stock) <= 3).length, outStock: products.filter(p => hasStock(p) && Number(p.stock) === 0).length } });

  // 📣 التسويق: أكثر منتج مبيعا ومخزونه كافي → اقتراح (الحملة كتصاوب من صفحة الإعلانات)
  const topId = Object.entries(soldDay).sort((a, b) => b[1] - a[1])[0];
  if (topId) {
    const p = products.find(x => x.id === topId[0]);
    if (p && (!hasStock(p) || Number(p.stock) > 3)) add('marketing', { type: 'analysis', key: 'promote-' + p.id, title: `منتج يستاهل إشهار: ${String(p.name).slice(0, 50)}`, detail: { productId: p.id, sold14: topId[1], stock: hasStock(p) ? Number(p.stock) : null, reason: `بيع ${topId[1]} قطعة ف 14 يوم` } });
  }

  // 💰 المبيعات: نسبة الإلغاء + طلبات ما تأكدات
  const cancelRate = d7.length ? d7.filter(o => o.status === CANCEL).length / d7.length : 0;
  if (d7.length >= 5 && cancelRate > 0.25) add('sales', { type: 'alert', key: 'cancel-rate', title: 'نسبة إلغاء مرتفعة', detail: { rate: Math.round(cancelRate * 100), total: d7.length } });
  const stuck = orders.filter(o => o.status === 'جديد' && now - (o.createdAt || 0) > 2 * HOUR);
  if (stuck.length) add('sales', { type: 'alert', key: 'stuck-new-' + stuck.length, title: `${stuck.length} طلب جديد ما تأكدش منو (أكثر من ساعتين)`, detail: { count: stuck.length } });
  if (topId) add('sales', { type: 'analysis', key: 'best-seller-' + topId[0], title: 'المنتج الأنجح (14 يوم)', detail: { name: (products.find(x => x.id === topId[0]) || {}).name, qty: topId[1] } });

  // 📦 المنتجات: نفاد المخزون، قرب النفاد، أسعار ناقصة
  products.filter(p => hasStock(p) && Number(p.stock) === 0 && soldDay[p.id]).forEach(p => add('sales', { type: 'alert', key: 'out-' + p.id, title: `نفد: ${String(p.name).slice(0, 50)} (بيع ${soldDay[p.id]} قطعة مؤخرا)`, detail: { productId: p.id } }));
  products.filter(p => hasStock(p) && Number(p.stock) > 0 && Number(p.stock) <= 3).forEach(p => add('sales', { type: 'alert', key: 'low-' + p.id, title: `قرب ينفد: ${String(p.name).slice(0, 50)} (${Number(p.stock)} باقيين)`, detail: { productId: p.id, stock: Number(p.stock) } }));
  products.filter(p => !(Number(p.price) > 0)).forEach(p => add('sales', { type: 'alert', key: 'price-' + p.id, title: `ثمن ناقص أو غالط: ${String(p.name).slice(0, 50)}`, detail: { productId: p.id } }));

  // 📊 محلل البيانات: مقارنة الأسبوع
  if (salesPrev > 0) {
    const ch = Math.round((salesNow - salesPrev) / salesPrev * 100);
    add('sales', { type: Math.abs(ch) >= 20 ? 'alert' : 'analysis', key: 'week-' + Math.floor(now / (7 * DAY)), title: `المبيعات ${ch >= 0 ? '+' : ''}${ch}% مقارنة بالأسبوع اللي فات`, detail: { salesNow, salesPrev, change: ch } });
  }



  // 🛡️ الأمن: طلبات مشبوهة
  const byPhone = {};
  orders.forEach(o => { const k = String(o.phone || ''); (byPhone[k] = byPhone[k] || []).push(o); });
  Object.entries(byPhone).forEach(([ph, list]) => { const recent = list.filter(o => now - (o.createdAt || 0) < HOUR); if (recent.length >= 4) add('security', { type: 'alert', key: 'burst-' + ph.slice(-4) + '-' + Math.floor(now / HOUR), title: `نشاط غريب: ${recent.length} طلبات من نفس الرقم ف ساعة`, detail: { count: recent.length } }); });
  orders.filter(o => o.status !== CANCEL && Array.isArray(o.items) && o.items.length && Math.abs((Number(o.total) || 0) - (o.items.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.qty) || 1), 0) - (Number(o.discount) || 0) - (Number(o.coinsUsed) || 0) + (Number(o.shipping) || 0))) > 1 && !o.paidWithCoins).slice(0, 20)
    .forEach(o => add('security', { type: 'alert', key: 'total-mismatch-' + o._id, title: `مجموع طلب ما كيتطابقش (${o._id})`, detail: { orderId: o._id, total: o.total } }));
  const priceOf = Object.fromEntries(products.map(p => [p.id, Number(p.price) || 0]));
  orders.filter(o => o.status === 'جديد' && !o.paidWithCoins && (o.items || []).some(it => priceOf[it.id] > 0 && (Number(it.price) || 0) > 0 && Number(it.price) < priceOf[it.id] * 0.5)).slice(0, 20)
    .forEach(o => add('security', { type: 'alert', key: 'price-tamper-' + o._id, title: `طلب فيه ثمن أقل من نص الثمن الحقيقي (${o._id})`, detail: { orderId: o._id, advice: 'تأكد من الثمن مع الزبون قبل ما تصيفط السلعة' } }));
  if (orders.some(o => o.status === 'جديد' && (o.total || 0) === 0 && !o.paidWithCoins)) add('security', { type: 'alert', key: 'zero-total', title: 'طلب بمجموع 0 بلا الدفع بالعملات', detail: {} });

  // 🛠️ التطوير: صحة الموقع (تتحسب ف الدالة الرئيسية)
  if (ctx.health) ctx.health.forEach(h => { if (!h.ok) add('developer', { type: 'alert', key: 'site-down-' + h.name + '-' + Math.floor(now / HOUR), title: `${h.name} ماشي مزيان (${h.ms} ms)`, detail: h }); else if (h.ms > 4000) add('developer', { type: 'alert', key: 'slow-' + h.name + '-' + Math.floor(now / (6 * HOUR)), title: `${h.name} بطيء (${h.ms} ms)`, detail: h }); });

  // 💰 طلبات بقات بلا جواب كثر من 24 ساعة
  const abandoned = orders.filter(o => o.status === 'جديد' && now - (o.createdAt || 0) > DAY);
  if (abandoned.length >= 3) add('sales', { type: 'analysis', key: 'ux-abandon-' + Math.floor(now / DAY), title: `${abandoned.length} طلب بقا جديد أكثر من 24 ساعة`, detail: { count: abandoned.length, hint: 'عيط ليهم ولا صيفط ليهم واتساب' } });
  return findings;
}

// ===== Meta Ads (قراءة فقط): أرقام الإعلانات الحقيقية من Graph API =====
// المتغيرات (ف Vercel فقط): META_ADS_TOKEN, META_AD_ACCOUNT_ID — بلا توكن الوكيل كيتجاوز هاد الخطوة بلا ما يكسر شي.
// هاد الجزء ما كيكتب والو ف حساب الإعلانات (GET فقط) وما كيصرف حتى درهم.
const META_V = 'v23.0';
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
async function fetchMetaInsights(env = process.env) {
  const token = env.META_ADS_TOKEN || '', acc = String(env.META_AD_ACCOUNT_ID || '').replace(/^act_/, '');
  if (!token || !/^\d+$/.test(acc)) return { configured: false };
  const fields = 'campaign_id,campaign_name,spend,impressions,clicks,ctr,cpc,account_currency,actions';
  const url = `https://graph.facebook.com/${META_V}/act_${acc}/insights?level=campaign&date_preset=last_7d&limit=50&fields=${fields}`;
  try {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) return { configured: true, ok: false, error: String((d.error && d.error.message) || ('HTTP ' + r.status)).replace(token, '***').slice(0, 200) };
    const campaigns = (d.data || []).map(c => {
      const act = Array.isArray(c.actions) ? c.actions : [];
      const pick = (t) => num((act.find(a => a.action_type === t) || {}).value);
      return { id: String(c.campaign_id), name: String(c.campaign_name || '').slice(0, 60), spend: num(c.spend), impressions: num(c.impressions), clicks: num(c.clicks), ctr: num(c.ctr), cpc: num(c.cpc), results: pick('link_click') || pick('landing_page_view'), messages: pick('onsite_conversion.messaging_conversation_started_7d'), currency: c.account_currency || '' };
    });
    return { configured: true, ok: true, campaigns };
  } catch (e) { return { configured: true, ok: false, error: String(e.message || e).replace(token, '***').slice(0, 200) }; }
}

// كيحول أرقام Meta لمهام آمنة فقط (report/alert) — بلا أي تغيير ف الحملات
function analyzeAds(meta, ctx) {
  const { now, orders } = ctx;
  if (!meta || !meta.configured) return [];
  const day = new Date(now + HOUR).toISOString().slice(0, 10);
  if (!meta.ok) return [{ type: 'alert', key: 'ads-meta-error-' + day, title: 'ما قدرتش نقرا أرقام Meta Ads', detail: { error: meta.error } }];
  const cs = meta.campaigns || [];
  const out = [];
  const spend = cs.reduce((a, c) => a + c.spend, 0), clicks = cs.reduce((a, c) => a + c.clicks, 0), imp = cs.reduce((a, c) => a + c.impressions, 0);
  const cur = (cs[0] && cs[0].currency) || '';
  const orders7 = (orders || []).filter(o => o.createdAt && now - Number(o.createdAt) < 7 * DAY && o.status !== CANCEL).length;
  const costPerOrder = orders7 > 0 && spend > 0 ? +(spend / orders7).toFixed(2) : null;
  out.push({ type: 'report', key: 'ads-meta-' + day, title: `تقرير الإعلانات (7 أيام): صرفنا ${spend.toFixed(2)} ${cur} • ${clicks} كليك`, detail: { spend: +spend.toFixed(2), currency: cur, clicks, impressions: imp, cpc: clicks ? +(spend / clicks).toFixed(3) : 0, orders7d: orders7, costPerOrder, note: 'الطلبات كلها (مش غير ديال الإعلان)، المؤشر تقريبي', campaigns: cs.slice(0, 10) } });
  for (const c of cs) {
    if (c.spend >= 3 && c.clicks < 5) out.push({ type: 'alert', key: `ads-weak-${c.id}-${day}`, title: `إعلان ضعيف: "${c.name}" صرف ${c.spend} ${c.currency} وغير ${c.clicks} كليك`, detail: { campaign: c, advice: 'ممكن تبدل الفيديو/الجمهور أو توقفو (القرار ديالك)' } });
    else if (c.clicks >= 20 && c.ctr >= 1.5) out.push({ type: 'analysis', key: `ads-win-${c.id}-${day}`, title: `إعلان ناجح: "${c.name}" CTR ${c.ctr.toFixed(2)}% بـ ${c.clicks} كليك`, detail: { campaign: c, advice: 'نفس المحتوى يستاهل ميزانية شوية أكثر' } });
  }
  return out;
}

// المهام اللي محتاجين: ديال آخر 14 يوم + اللي مازال كتسنى ولا معتمدة
async function recentTasks(fs, now) {
  const l = await Promise.all([fs.where('agent_tasks', 'createdAt', 'GREATER_THAN', now - 14 * DAY), fs.where('agent_tasks', 'status', 'EQUAL', 'approved'), fs.where('agent_tasks', 'status', 'EQUAL', 'awaiting_approval')]);
  return [...new Map(l.flat().map(t => [t._id, t])).values()];
}
// ===== الدورة الكاملة (قابلة للاختبار: deps كتعطي الاتصال بالداتا) =====
async function runOnce(deps) {
  const { now, fs, aiKey, fetchHealth, fetchMeta, fetchSocial, fetchGuard } = deps;
  const started = Date.now();
  const [products, orders, cfgRows, statusRows, tasks, promos] = await Promise.all([fs.list('products'), fs.list('orders'), fs.list('agent_config'), fs.list('agent_status'), recentTasks(fs, now), fs.list('promos').catch(() => [])]);
  const cfg = cfgRows.find(x => x._id === 'main') || {};
  const status = Object.fromEntries(statusRows.map(s => [s._id, s]));
  const report = { at: now, agents: {}, executed: [], created: 0 };
  const log = async (agent, action, st, message, ms) => { try { await fs.add('agent_logs', { agent, action, status: st, message: String(message || '').slice(0, 400), ms: ms || 0, createdAt: Date.now() }); } catch (e) { /* السجل ما يوقفش الفريق */ } };
  const open = new Set(tasks.filter(t => ['queued', 'awaiting_approval', 'approved'].includes(t.status)).map(t => t._id));
  const seenKeys = new Map(tasks.filter(t => t.key).map(t => [t.key, t.createdAt || 0]));
  const openKeys = new Set(tasks.filter(t => t.key && ['queued', 'awaiting_approval', 'approved'].includes(t.status)).map(t => t.key));
  const rejectedKeys = new Map(tasks.filter(t => t.key && t.status === 'rejected').map(t => [t.key, t.decidedAt || t.createdAt || 0]));
  const alreadyKey = (k) => { if (openKeys.has(k)) return true; const r = rejectedKeys.get(k); if (r !== undefined && now - r < 7 * DAY) return true; const t = seenKeys.get(k); return t !== undefined && now - t < DAY; };

  // 1) تنفيذ المهام المعتمدة (فقط الأنواع الآمنة المحددة)
  for (const t of tasks.filter(x => x.status === 'approved' && AUTO_EXEC.includes(x.type))) {
    const v = Number(t.value);
    try {
      const pid = t.productId || (t.detail && t.detail.productId);
      if (!pid || !products.some(p => p.id === pid || p._id === pid)) throw new Error('المنتج ما كاينش');
      let result;
      if (t.type === 'set_desc') {
        const txt = String((t.detail && t.detail.text) || '').trim();
        if (txt.length < 20 || txt.length > 1500) throw new Error('وصف غير مقبول');
        await fs.set('products', pid, { desc: txt });
        result = 'تبدل الوصف ديال المنتج';
      } else {
        if (!Number.isFinite(v) || v < 0 || (t.type === 'set_price' && v > 100000) || (t.type === 'set_stock' && v > 100000)) throw new Error('قيمة غير مقبولة');
        const field = t.type === 'set_price' ? 'price' : 'stock';
        await fs.set('products', pid, { [field]: v });
        result = `تحدد ${field} = ${v}`;
      }
      await fs.set('agent_tasks', t._id, { status: 'done', result, finishedAt: Date.now() });
      report.executed.push({ id: t._id, ok: true });
      await log(t.agent || 'sales', 'execute', 'ok', `نفذنا: ${t.title}`);
    } catch (e) {
      await fs.set('agent_tasks', t._id, { status: 'failed', error: String(e.message || e).slice(0, 200), finishedAt: Date.now() });
      report.executed.push({ id: t._id, ok: false });
      await log(t.agent || 'sales', 'execute', 'error', `فشل: ${t.title} — ${e.message || e}`);
    }
  }

  // 2) فحص صحة الموقع (تطوير)
  const health = await fetchHealth();

  report.siteDown = health.some(h => h.name === 'الموقع' && !h.ok);
  const isPaused = (id) => !!(cfg.teamPaused || (cfg.paused && cfg.paused[id]));
  const pname = (p) => String(p.name || p.id).slice(0, 50);

  // 2.5) إصلاحات تلقائية آمنة (كترجع، ما كتمسش الطلبات ولا الزبناء)
  const fixes = [];
  for (const p of promos) {
    if (String(p._id).startsWith('DC_') && p.active === true && Number(p.expiresAt) > 0 && Number(p.expiresAt) < now)
      fixes.push({ agent: 'security', key: 'fix-promo-' + p._id, title: `وقفنا كود تخفيض سالا: ${String(p._id).slice(3)}`, detail: { promo: p._id, before: { active: true } }, run: () => fs.set('promos', p._id, { active: false, autoDisabledAt: now }) });
  }
  for (const p of products) {
    const id = p.id || p._id;
    if (typeof p.price === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(p.price))
      fixes.push({ agent: 'developer', key: 'fix-price-type-' + id, title: `صلحنا ثمن مسجل كنص: ${pname(p)}`, detail: { productId: id, before: { price: p.price } }, run: () => fs.set('products', id, { price: Number(p.price) }) });
    if (typeof p.stock === 'string' && /^\s*\d+\s*$/.test(p.stock))
      fixes.push({ agent: 'developer', key: 'fix-stock-type-' + id, title: `صلحنا مخزون مسجل كنص: ${pname(p)}`, detail: { productId: id, before: { stock: p.stock } }, run: () => fs.set('products', id, { stock: Number(p.stock) }) });
    else if (hasStock(p) && Number(p.stock) < 0)
      fixes.push({ agent: 'developer', key: 'fix-stock-neg-' + id, title: `صلحنا مخزون سالب: ${pname(p)}`, detail: { productId: id, before: { stock: p.stock } }, run: () => fs.set('products', id, { stock: 0 }) });
  }
  report.fixed = 0;
  for (const f of fixes.slice(0, 20)) {
    if (isPaused(f.agent) || alreadyKey(f.key)) continue;
    try {
      await f.run();
      await fs.add('agent_tasks', { agent: f.agent, type: 'auto_fix', key: f.key, title: f.title, detail: f.detail, tier: 'auto', status: 'done', createdAt: Date.now(), source: 'agent' });
      await log(f.agent, 'auto_fix', 'ok', f.title); report.fixed++;
    } catch (e) { await log(f.agent, 'auto_fix', 'error', `${f.title} — ${e.message || e}`); }
  }

  // 3) الوكلاء يشتغلو
  const found = analyze({ now, products, orders, health });
  // 📣 سلمى: أرقام Meta Ads الحقيقية (قراءة فقط، كتتجاوز إلا ما كاين توكن)
  let meta = null;
  if (fetchMeta && !isPaused('marketing')) { try { meta = await fetchMeta(); } catch (e) { meta = { configured: true, ok: false, error: String(e.message || e).slice(0, 200) }; } }
  const adsItems = analyzeAds(meta, { now, orders });
  if (adsItems.length) found.marketing = [...(found.marketing || []), ...adsItems];
  report.meta = !meta || !meta.configured ? 'not_configured' : meta.ok ? 'ok' : 'error';
  // ✍️ هاشم: وصف منتج مكتوب بالذكاء الاصطناعي (كيتسنى موافقتك، ومن بعد كيتطبق بوحدو)
  if (aiKey && !isPaused('content')) {
    const weak = products.filter(p => p.name && String(p.desc || '').trim().length < 25 && !alreadyKey('desc-' + (p.id || p._id))).slice(0, 2);
    for (const p of weak) {
      const id = p.id || p._id;
      const txt = await askAI(`اكتب وصف قصير لمنتج ف متجر إكسسوارات الهاتف ف المغرب. 4 حتى 6 سطور، كل سطر كيبدا بـ "* " وإيموجي مناسب، بالعربية البسيطة. اعتمد غير على اسم المنتج والقسم، وما تخترعش مواصفات تقنية (أرقام، قوة، سعة، ضمان) إلا كانو مكتوبين ف الاسم. رجع الوصف فقط.\nاسم المنتج: ${p.name}\nالقسم: ${p.category || ''}`, aiKey);
      if (txt && txt.length >= 20) (found.content = found.content || []).push({ type: 'set_desc', key: 'desc-' + id, productId: id, title: `وصف جديد مقترح: ${pname(p)}`, detail: { productId: id, before: p.desc || '', text: txt.slice(0, 1200) } });
    }
  }
  // 📱 هاشم: منشور ديال اليوم (مسودة واجدة للنسخ) + أرقام الحسابات الحقيقية (قراءة فقط)
  const today = new Date(now + HOUR).toISOString().slice(0, 10);
  if (!isPaused('content')) {
    if (!alreadyKey('post-' + today)) { const post = await makePost(products, orders, now, aiKey); if (post) (found.content = found.content || []).push({ type: 'draft', key: 'post-' + today, title: `منشور اليوم: ${pname(post.product)}`, detail: { productId: post.product.id || post.product._id, text: post.text, whatsapp: post.whatsapp } }); }
    if (fetchSocial && !alreadyKey('social-' + today)) {
      let so = null; try { so = await fetchSocial(); } catch (e) { so = null; }
      const item = socialReport(so, today, meta); if (item) (found.content = found.content || []).push(item);
    }
  }
  // 💡 سلمى: أفكار تسويقية كل نهار من الأرقام الحقيقية
  if (aiKey && !isPaused('marketing') && !alreadyKey('ideas-' + today)) {
    const t = await askAI(`عطيني 3 أفكار تسويقية قوية وساهلة التطبيق لهاد المتجر اليوم. كل فكرة: شنو نديرو، على أشمن منتج، وعلاش (بالأرقام). بلا تخفيض كيخسر وبلا أرقام مخترعة.\n${askContext({ now, products, orders, promos }, 'marketing')}\n${deepContext({ now, orders, products })}`, aiKey);
    if (t && t.length >= 30) (found.marketing = found.marketing || []).push({ type: 'analysis', key: 'ideas-' + today, title: '3 أفكار تسويقية ديال اليوم', detail: { text: t.slice(0, 2000) } });
  }
  // 🛡️ أمين: فحص حماية حقيقي من برا (بحال أي واحد غريب كيجرب يدخل)
  let guard = null;
  if (fetchGuard && !isPaused('security')) {
    try { guard = await fetchGuard(); } catch (e) { guard = null; }
    for (const g of (guard || []).filter(x => x.ok === false)) (found.security = found.security || []).push({ type: 'alert', key: 'guard-' + g.id + '-' + today, title: g.bad, detail: { advice: g.fix } });
  }
  const CHECKED = checkedText({ now, products, orders, promos, health, guard });
  const CEO_KEY_SLOT = (new Date(now + HOUR).getUTCHours() < 12 ? 'am' : 'pm') + '-' + new Date(now + HOUR).toISOString().slice(0, 10);
  for (const a of AGENTS) {
    const t0 = Date.now();
    const st = status[a.id] || {};
    const paused = cfg.teamPaused || (cfg.paused && cfg.paused[a.id]);
    if (paused) { await fs.set('agent_status', a.id, { state: 'paused', updatedAt: now }); report.agents[a.id] = 'paused'; await log(a.id, 'run', 'skipped', 'موقوف من المدير'); continue; }
    try {
      let items = found[a.id] || [];
      if (a.id === 'sales') {
        // تقرير صباحي/مسائي مرة وحدة لكل فترة
        items = items.map(i => i.type === 'report' ? { ...i, key: 'ceo-' + CEO_KEY_SLOT } : i);
        const r = items.find(i => i.type === 'report');
        if (r && !alreadyKey(r.key)) {
          const txt = await askAI(`أرقام المتجر آخر 7 أيام: ${JSON.stringify(r.detail)}. اكتب تقرير قصير (5 نقط): الوضع العام، أهم مشكل، أهم فرصة، وتوصية واحدة.`, aiKey);
          r.detail = { ...r.detail, summary: txt || 'تقرير بالأرقام (بلا ذكاء اصطناعي حاليا)' };
        }
      }
      let created = 0;
      for (const it of items) {
        if (alreadyKey(it.key)) continue;
        const kind = it.type;
        const tier = FORBIDDEN_TYPES.includes(kind) ? 'blocked' : APPROVAL_TYPES.includes(kind) ? 'approval' : 'auto';
        const status = tier === 'blocked' ? 'blocked' : tier === 'approval' ? 'awaiting_approval' : 'done';
        await fs.add('agent_tasks', { agent: a.id, type: kind, key: it.key, title: it.title, detail: it.detail, tier, status, createdAt: Date.now(), source: 'agent', ...(it.productId ? { productId: it.productId } : {}) });
        created++; report.created++;
      }
      await fs.set('agent_status', a.id, { state: 'active', lastRun: now, lastOk: now, lastDurationMs: Date.now() - t0, lastFindings: items.length, lastCreated: created, lastNote: CHECKED[a.id], lastError: '', updatedAt: now });
      report.agents[a.id] = `ok:${items.length}/${created}`;
      await log(a.id, 'run', 'ok', `${CHECKED[a.id]}${created ? ` • ${created} جديد` : ' • ما كاين جديد'}`, Date.now() - t0);
    } catch (e) {
      await fs.set('agent_status', a.id, { state: 'error', lastRun: now, lastError: String(e.message || e).slice(0, 200), updatedAt: now });
      report.agents[a.id] = 'error';
      await log(a.id, 'run', 'error', e.message || e, Date.now() - t0);
    }
  }
  report.ms = Date.now() - started; report.openBefore = open.size;
  return report;
}

// ===== هاشم: منشور واجد من منتج حقيقي ف المخزون (كل نهار منتج آخر) =====
async function makePost(products, orders, now, aiKey) {
  const inStock = products.filter(p => p.name && Number(p.price) > 0 && !(hasStock(p) && Number(p.stock) <= 0));
  if (!inStock.length) return null;
  const sold = soldBy(realOf(orders).filter(o => now - (o.createdAt || 0) < 30 * DAY));
  // الأكثر مبيعا هما الأولين، وكندورو عليهم نهار بنهار
  const pool = inStock.slice().sort((a, b) => (sold[b.id] || 0) - (sold[a.id] || 0) || String(a.id).localeCompare(String(b.id))).slice(0, 12);
  const product = pool[Math.floor(now / DAY) % pool.length];
  const base = `${product.name}\n💰 الثمن: ${product.price} درهم\n🚚 التوصيل لجميع المدن • الدفع عند الاستلام`;
  const txt = await askAI(`اكتب منشور قصير لإنستغرام وفيسبوك (4 حتى 6 سطور) بالدارجة المغربية على هاد المنتج. زيد: التوصيل لجميع المدن، الدفع عند الاستلام، الرابط فالبيو، و4 هاشتاغات. استعمل غير هاد المعلومات وما تخترع لا مواصفات لا تخفيضات لا ضمان. رجع النص فقط.\nالمنتج: ${product.name}\nالثمن: ${product.price} درهم\nالوصف: ${String(product.desc || '').slice(0, 400)}`, aiKey);
  return { product, text: (txt && txt.length >= 20 ? txt : base + '\n🔗 الرابط فالبيو').slice(0, 1200), whatsapp: `السلام 👋 عندنا ف ELVON GROUPE:\n${base}\n🔗 ${SITE}` };
}
function socialReport(so, today, meta) {
  const yt = so && so.yt && so.yt.ok ? so.yt : null;
  const spend = meta && meta.ok && (meta.campaigns || []).length ? { total: +meta.campaigns.reduce((a, c) => a + c.spend, 0).toFixed(2), cur: meta.campaigns[0].currency || '' } : null;
  if (!so || (!so.ig && !so.fb && !yt)) return null;
  const parts = [so.ig && `إنستغرام ${so.ig.followers} متابع`, so.fb && `فيسبوك ${so.fb.followers}`, yt && `يوتيوب ${yt.subs}`].filter(Boolean);
  const best = ((so.ig && so.ig.posts) || []).slice().sort((a, b) => (b.er || 0) - (a.er || 0))[0];
  return { type: 'report', key: 'social-' + today, title: parts.join(' • '), detail: { ig: so.ig ? so.ig.followers : null, fb: so.fb ? so.fb.followers : null, yt: yt ? yt.subs : null, ytViews: yt ? yt.views : null, spend7: spend ? spend.total : null, cur: spend ? spend.cur : '', text: best ? `أحسن منشور ف الأخير: "${best.text.slice(0, 90)}" (${best.likes} إعجاب، ${best.comments} تعليق)` : '', url: best ? best.url : '' } };
}
async function fetchSocial() {
  const S = require('./social.js'), meta = process.env.META_SOCIAL_TOKEN || process.env.META_ADS_TOKEN;
  const [o, yt] = await Promise.all([meta ? S.overview().catch(() => null) : null, S.youtube().catch(() => null)]);
  return { ...(o || {}), yt };
}
// شنو تراجع بصح ف هاد الدورة (كيبان ف بطاقة كل موظف)
function checkedText({ now, products, orders, promos, health, guard }) {
  const gOk = (guard || []).filter(g => g.ok).length, gAll = (guard || []).filter(g => g.ok !== null).length;
  const real = realOf(orders), w = real.filter(o => now - (o.createdAt || 0) < 7 * DAY).length, site = (health || []).find(h => h.name === 'الموقع');
  return {
    marketing: `راجعات مبيعات ${products.length} منتج`,
    sales: `راجع ${real.length} طلب (${w} ف 7 أيام) والمخزون`,
    security: `${gAll ? `دوز ${gOk} من ${gAll} فحوصات الحماية • ` : ''}راجع ${real.length} طلب و${promos.filter(p => String(p._id).startsWith('DC_')).length} كود تخفيض`,
    developer: site ? (site.ok ? `الموقع خدام (${(site.ms / 1000).toFixed(1)} ثانية)` : 'الموقع ما جاوبش') : 'راجع الموقع',
    content: `راجع ${products.length} منتج باش يوجد المحتوى`,
  };
}

// ===== سؤال/مهمة من المدير: الموظف كيجاوب من الأرقام الحقيقية (بلا أسماء وأرقام هواتف الزبناء) =====
const ASK_ROLE = {
  marketing: 'نتي سلمى، خبيرة تسويق قوية ف السوق المغربي. كتختاري المنتج على حساب المبيعات والمخزون والثمن، كتقترحي عروض ما كتخسرش (هدية، باك، توصيل فابور من مبلغ معين) قبل التخفيض، وكل فكرة فيها: شنو نديرو، لمن، الجملة ديال الإشهار، وكيفاش نعرفو واش نجحات.',
  sales: 'نتا ياسين، خبير مبيعات قوي. كتقارن الفترات، كتلقى فين كيضيع البيع (زيارة، سلة، طلب، تأكيد، توصيل)، وكتعطي الخطوات مرتبين: اللي كيجيب الفلوس دغيا هو الأول.',
  security: 'نتا أمين، خبير حماية المتاجر. كتقيم الخطر (عالي، متوسط، ضعيف)، كتشرح العلامة اللي بانت ليك، وكتعطي الخطوة اللي خاص تتدار دابا. ما كتخوفش المدير بلا دليل.',
  content: 'نتا هاشم، خبير محتوى وسوشيال ميديا. كتكتب نصوص واجدة للنسخ وسيناريوهات قصار: أول 3 ثواني قوية، المشاهد، الكتابة على الشاشة، والنص ديال المنشور. ملي كيعطيك المدير ميساج ديال زبون، كتب غير الجواب المؤدب اللي يتصيفط ليه.',
};
// المعطيات الزايدة للجواب الذكي: مقارنة، مدن، سلة، مسار الزوار
function deepContext({ now, orders, products, sessions }) {
  const real = realOf(orders).filter(o => o.createdAt), pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  const a = real.filter(o => inWin(o, now - 7 * DAY, now)), b = real.filter(o => inWin(o, now - 14 * DAY, now - 7 * DAY)), m = real.filter(o => now - o.createdAt < 30 * DAY);
  const count = (l, f) => Object.entries(l.reduce((t, x) => { const k = f(x); if (k) t[k] = (t[k] || 0) + 1; return t; }, {})).sort((x, y) => y[1] - x[1]);
  const sold = soldBy(m), paid = m.filter(o => o.status === PAID);
  const out = [
    `هاد 7 أيام ضد 7 اللي قبل: طلبات ${a.length} ضد ${b.length}، مداخيل ${mad(sumDelivered(a))} ضد ${mad(sumDelivered(b))}، إلغاء ${pct(a.filter(o => o.status === CANCEL).length, a.length)} ضد ${pct(b.filter(o => o.status === CANCEL).length, b.length)}`,
    `معدل السلة ف 30 يوم: ${paid.length ? mad(sumDelivered(paid) / paid.length) : 'ما كايناش'}`,
    `المدن (30 يوم): ${count(m, o => String(o.city || '').trim().slice(0, 25)).slice(0, 5).map(([k, n]) => `${k} ${n}`).join('، ') || 'ما كايناش'}`,
    `الساعات اللي كيطلبو فيها: ${count(m, o => new Date(o.createdAt + HOUR).getUTCHours() + 'h').slice(0, 4).map(([k, n]) => `${k} (${n})`).join('، ') || 'ما كايناش'}`,
    `مخزون بزاف وما تباعش ف 30 يوم: ${products.filter(p => Number(p.stock) >= 10 && !sold[p.id]).slice(0, 6).map(p => String(p.name).slice(0, 35)).join('، ') || 'حتى واحد'}`,
  ];
  if (sessions && sessions.length) {
    const n = (f) => sessions.filter(f).length;
    out.push(`الزوار ف 7 أيام${sessions.length >= 1000 ? ' (عينة)' : ''}: ${sessions.length} زيارة، ${n(x => x.stage >= 1)} حطو ف السلة، ${n(x => x.stage >= 2)} بداو الطلب، ${n(x => x.stage >= 3)} كملو. منين جاو: ${count(sessions, x => String(x.src || 'direct').split(':')[0].slice(0, 20)).slice(0, 5).map(([k, v]) => `${k} ${v}`).join('، ')}`);
  }
  return out.join('\n');
}
function askContext({ now, products, orders, promos }, agent) {
  const real = realOf(orders), sum = (d) => { const l = real.filter(o => now - (o.createdAt || 0) < d * DAY); return `${d} يوم: ${l.length} طلب، ${l.filter(o => o.status === PAID).length} توصلو، ${l.filter(o => o.status === CANCEL).length} ملغاة، مداخيل ${mad(sumDelivered(l))}`; };
  const sold = soldBy(real.filter(o => now - (o.createdAt || 0) < 30 * DAY));
  const list = products.slice().sort((a, b) => (sold[b.id] || 0) - (sold[a.id] || 0)).slice(0, 40).map(p => `- ${String(p.name).slice(0, 60)} | ${p.price} درهم | مخزون ${hasStock(p) ? p.stock : 'غير مسجل'} | تباع ${sold[p.id] || 0} ف 30 يوم`).join('\n');
  let extra = '';
  if (agent === 'security') {
    const f = analyze({ now, products, orders }).security || [];
    extra = `\nتنبيهات الحماية دابا: ${f.map(x => x.title).join(' • ') || 'حتى واحد'}\nأكواد التخفيض الخدامة: ${promos.filter(p => String(p._id).startsWith('DC_') && p.active === true).map(p => `${String(p._id).slice(3)} -${p.percent || '?'}%`).join('، ') || 'حتى واحد'}`;
  }
  return `${sum(1)}\n${sum(7)}\n${sum(30)}\nطلبات جديدة كتسنى: ${real.filter(o => o.status === 'جديد').length}\nالمنتجات (${products.length}):\n${list}${extra}`;
}
async function ask(deps, agent, text, more) {
  const q = String(text || '').trim().slice(0, 500);
  if (!ASK_ROLE[agent]) return { ok: false, error: 'الموظف ما كاينش' };
  if (q.length < 4) return { ok: false, error: 'كتب شنو بغيتي' };
  const { now, fs, llm } = deps;
  const [products, orders, promos, tasks] = await Promise.all([fs.list('products'), fs.list('orders'), fs.list('promos').catch(() => []), recentTasks(fs, now).catch(() => [])]);
  const sessions = await fs.where('sessions', 't0', 'GREATER_THAN', now - 7 * DAY).catch(() => []);
  const talk = tasks.filter(t => t.agent === agent && t.type === 'answer').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 3).reverse().map(t => `المدير: ${t.title}\nالجواب: ${String((t.detail && t.detail.text) || '').slice(0, 500)}`).join('\n');
  const lastOf = (k) => tasks.filter(t => String(t.key || '').startsWith(k)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  const so = lastOf('social-'), ads = lastOf('ads-meta-20');
  const nums = `\nالحسابات: ${so ? so.title + (so.detail && so.detail.text ? ' • ' + so.detail.text : '') : 'الأرقام ما متوفراش'} • تيكتوك: ما مربوطش\nالإعلانات: ${ads ? ads.title : 'الأرقام ما متوفراش'}`;
  const sys = `${ASK_ROLE[agent]} المتجر: ELVON GROUPE، إكسسوارات الهاتف، طنجة، التوصيل لجميع مدن المغرب والدفع عند الاستلام. جاوب بالدارجة المغربية البسيطة وبالحروف العربية، بدا بالجواب المباشر، ومن بعد حتى 3 خطوات عملية بالأرقام ديالهم. حتى 12 سطر، نص عادي بلا جداول وبلا نجوم. إلا الأرقام قلال بزاف باش نحكمو، قولها. استعمل غير الأرقام والمعلومات اللي كاينين ف المعطيات. إلا شي معلومة ما كايناش قول ما كايناش. ما تقولش بلي درتي ولا نشرتي ولا بدلتي شي حاجة: نتا كتجاوب وكتوجد النصوص، والتنفيذ كيديرو المدير.`;
  const out = String(await llm(sys, `المعطيات ديال المتجر دابا:\n${askContext({ now, products, orders, promos }, agent)}\n${deepContext({ now, orders, products, sessions })}${nums}${talk ? '\n\nشنو دار بيناتكم من قبل:\n' + talk : ''}${more ? '\n\nمعلومات زايدة من اللوحة:\n' + String(more).slice(0, 2000) : ''}\n\nطلب المدير: ${q}`)).replace(/<think>[\s\S]*?<\/think>/g, '').trim().slice(0, 3000);
  if (!out) return { ok: false, error: 'الذكاء الاصطناعي ما جاوبش، عاود من بعد شوية' };
  await fs.add('agent_tasks', { agent, type: 'answer', key: 'ask-' + now, title: q, detail: { text: out }, tier: 'auto', status: 'done', createdAt: now, source: 'manual' });
  return { ok: true, text: out };
}

// ===== فحوصات الحماية: كنجربو من برا بلا دخول، خاص كلشي يترفض =====
const SECRET_RE = /(gsk_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|EAA[A-Za-z0-9]{60,}|-----BEGIN [A-Z ]*PRIVATE KEY)/;
async function fetchGuard() {
  const get = (u) => fetch(u, { signal: AbortSignal.timeout(8000) });
  // ok: true مزيان، false مشكل، null ما قدرناش نفحصو (ما كنعطيوش تنبيه كاذب)
  const t = async (id, bad, fix, fn) => { try { return { id, bad, fix, ok: await fn() }; } catch (e) { return { id, bad, fix, ok: null }; } };
  const closed = (col) => async () => { const r = await get(`${BASE}/${col}?pageSize=1`); return r.status === 200 ? false : (r.status === 401 || r.status === 403) ? true : null; };
  const page = await get(SITE).then(async r => ({ h: r.headers, body: await r.text(), ok: r.ok })).catch(() => null);
  return Promise.all([
    t('orders', 'خطير: الطلبات ديال الزبناء كيتقراو بلا دخول', 'صلح قواعد Firestore ديال orders دابا', closed('orders')),
    t('config', 'خطير: إعدادات الفريق كيتقراو بلا دخول', 'صلح قواعد Firestore ديال agent_config', closed('agent_config')),
    t('sessions', 'معطيات الزوار كيتقراو بلا دخول', 'صلح قواعد Firestore ديال sessions', closed('sessions')),
    t('env', 'خطير: ملف الأسرار .env باين ف الموقع', 'حيد الملف وبدل كاع المفاتيح', async () => { const r = await get(SITE + '.env'); return !(r.status === 200 && /^[A-Z_]+=/m.test(await r.text())); }),
    t('leak', 'خطير: كاين مفتاح سري ف الكود ديال الموقع', 'بدل المفتاح دابا وحيدو من الكود', async () => page && page.ok ? !SECRET_RE.test(page.body) : null),
    t('headers', 'ناقصين شي حمايات ف المتصفح (security headers)', 'زيد HSTS وnosniff وX-Frame-Options ف vercel.json', async () => page && page.ok ? ['strict-transport-security', 'x-content-type-options', 'x-frame-options'].every(k => page.h.get(k)) : null),
  ]);
}

async function fetchHealth() {
  const targets = [{ name: 'الموقع', url: SITE }, { name: 'ELVON AI', url: AI_ENDPOINT + '?ping=1' }];
  return Promise.all(targets.map(async (t) => {
    const t0 = Date.now();
    try { const r = await fetch(t.url, { method: t.name === 'ELVON AI' ? 'GET' : 'HEAD', signal: AbortSignal.timeout(8000) }); return { name: t.name, ok: r.status < 500, status: r.status, ms: Date.now() - t0 }; }
    catch (e) { return { name: t.name, ok: false, status: 0, ms: Date.now() - t0 }; }
  }));
}

const ORIGINS = ['https://elvon-marketing.vercel.app', 'https://elvon-store.vercel.app', 'https://elvon-groupe.vercel.app', 'https://elvonstore-lang.github.io'];
const MIN_GAP = 2 * 60e3; // ما كنعاودوش الدورة إلا يلاه دازت
module.exports = async (req, res) => {
  const origin = String(req.headers.origin || '').replace(/\/+$/, '');
  res.setHeader('Access-Control-Allow-Origin', ORIGINS.includes(origin) ? origin : ORIGINS[0]); res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  const secret = process.env.AGENTS_CRON_SECRET || '', bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const cron = !!secret && bearer === secret;
  // جوج طرق: الجدولة (بالسر) ولا المدير من لوحة التحكم (بالدخول ديالو)
  if (req.method !== 'POST' || !bearer || !(cron || await require('./dev.js').verifyAdmin(bearer))) return res.status(401).json({ ok: false, error: 'unauthorized' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};
  let sa;
  try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || ''); } catch (e) { sa = null; }
  if (!sa || !sa.private_key) return res.status(503).json({ ok: false, error: 'FIREBASE_SERVICE_ACCOUNT_JSON غير مضبوط ف Vercel' });
  try {
    const now = Date.now(), fs = makeFs(sa);
    if (!cron && b.action === 'ask') return res.status(200).json(await ask({ now, fs, llm: require('./dev.js').llm }, String(b.agent || ''), b.text, b.more));
    if (!cron) {
      const last = Math.max(0, ...(await fs.list('agent_status')).map(x => Number(x.lastRun) || 0));
      if (now - last < MIN_GAP) return res.status(200).json({ ok: true, skipped: true });
    }
    const report = await runOnce({ now, fs, aiKey: process.env.GROQ_API_KEY || '', fetchHealth, fetchMeta: () => fetchMetaInsights(process.env), fetchGuard, fetchSocial });
    return res.status(200).json({ ok: true, ...report });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e.message || e).slice(0, 300) });
  }
};
module.exports.runOnce = runOnce;
module.exports.analyze = analyze;
module.exports.analyzeAds = analyzeAds;
module.exports.fetchMetaInsights = fetchMetaInsights;
module.exports.AGENTS = AGENTS;
module.exports.ask = ask;
module.exports.fetchGuard = fetchGuard;
