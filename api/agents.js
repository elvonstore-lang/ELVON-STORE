// ELVON AI Company — فريق الوكلاء المستقلين (Vercel Serverless Function)
// كيتشغل كل 30 دقيقة من GitHub Actions (ملف .github/workflows/agents.yml) بطلب مؤمّن بسر.
// كل وكيل كيقرا بيانات المتجر الحقيقية من Firestore، كيكتشف مشاكل وفرص، وكيحفظ المهام والسجلات ف قاعدة البيانات.
// القواعد: عمليات آمنة تلقائيا • عمليات بموافقة المدير • عمليات محظورة (ما كتتنفذ أبدا).
// المتغيرات المطلوبة ف Vercel: AGENTS_CRON_SECRET, FIREBASE_SERVICE_ACCOUNT_JSON (اختياري: GROQ_API_KEY للتقارير المكتوبة بالذكاء الاصطناعي، META_ADS_TOKEN + META_AD_ACCOUNT_ID لقراءة أرقام الإعلانات)
const crypto = require('crypto');

const PROJECT = 'elvon-store';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const SITE = 'https://elvonstore-lang.github.io/ELVON-STORE/';
const AI_ENDPOINT = 'https://elvon-store.vercel.app/api/ai';
const DAY = 864e5, HOUR = 36e5;
const PAID = 'تم التسليم', CANCEL = 'ملغي';

// ===== الوكلاء =====
const AGENTS = [
  { id: 'ceo', ar: 'نور', role: 'المدير التنفيذي', en: 'AI CEO', color: '#DC0A14', duty: 'يدير الفريق، يوزع المهام، ويكتب التقرير اليومي' },
  { id: 'marketing', ar: 'سلمى', role: 'مدير التسويق', en: 'AI Marketing Manager', color: '#f59e0b', duty: 'يحلل المنتجات ويقترح الحملات' },
  { id: 'sales', ar: 'ياسين', role: 'خبير المبيعات', en: 'AI Sales Expert', color: '#34d399', duty: 'يحلل الطلبات والمبيعات والمنتجات الناجحة' },
  { id: 'product', ar: 'هدى', role: 'مسؤول المنتجات', en: 'AI Product Manager', color: '#a78bfa', duty: 'يراقب المنتجات والأسعار والمخزون' },
  { id: 'data', ar: 'آدم', role: 'محلل البيانات', en: 'AI Data Analyst', color: '#38bdf8', duty: 'يحلل البيانات ويقدم إحصائيات وتوقعات' },
  { id: 'support', ar: 'ليلى', role: 'خدمة الزبائن', en: 'AI Customer Support', color: '#f472b6', duty: 'يتابع الطلبات الجديدة والاستفسارات' },
  { id: 'ads', ar: 'رضا', role: 'خبير الإعلانات', en: 'AI Ads Specialist', color: '#fb923c', duty: 'يجهز نصوص الإعلانات ويحلل النتائج' },
  { id: 'security', ar: 'أمين', role: 'حماية الموقع', en: 'AI Security Agent', color: '#ef4444', duty: 'يراقب الطلبات المشبوهة وسلامة الموقع' },
  { id: 'developer', ar: 'ماهر', role: 'التطوير', en: 'AI Developer', color: '#60a5fa', duty: 'يفحص أداء الموقع والخدمات التقنية' },
  { id: 'ux', ar: 'زينب', role: 'تجربة الزبون', en: 'AI UX Expert', color: '#2dd4bf', duty: 'يكتشف ما يمنع الزبون من إكمال الطلب' },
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
async function askAI(prompt, key) {
  if (!key) return null;
  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b', messages: [{ role: 'system', content: 'أنت محلل متجر إلكتروني مغربي. جاوب بالدارجة المغربية بإيجاز، واعتمد فقط على الأرقام اللي كتعطيك، ومتخترعش أرقام.' }, { role: 'user', content: prompt }], temperature: 0.3, max_tokens: 500 }) });
    const j = await r.json();
    return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '').trim() || null;
  } catch (e) { return null; }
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

  // 🧠 المدير التنفيذي: تقرير ملخص
  add('ceo', { type: 'report', key: 'daily-report', title: 'تقرير المتجر', detail: { salesNow, salesPrev, orders7: d7.length, delivered7: d7.filter(o => o.status === PAID).length, cancelled7: d7.filter(o => o.status === CANCEL).length, pendingNow: orders.filter(o => o.status === 'جديد').length, lowStock: products.filter(p => hasStock(p) && Number(p.stock) <= 3).length, outStock: products.filter(p => hasStock(p) && Number(p.stock) === 0).length } });

  // 📣 التسويق: أكثر منتج مبيعا ومخزونه كافي → حملة (بموافقة)
  const topId = Object.entries(soldDay).sort((a, b) => b[1] - a[1])[0];
  if (topId) {
    const p = products.find(x => x.id === topId[0]);
    if (p && (!hasStock(p) || Number(p.stock) > 3)) add('marketing', { type: 'campaign', key: 'campaign-' + p.id, title: `حملة على: ${String(p.name).slice(0, 50)}`, detail: { productId: p.id, sold14: topId[1], stock: hasStock(p) ? Number(p.stock) : null, reason: `بيع ${topId[1]} قطعة ف 14 يوم` } });
  }

  // 💰 المبيعات: نسبة الإلغاء + طلبات ما تأكدات
  const cancelRate = d7.length ? d7.filter(o => o.status === CANCEL).length / d7.length : 0;
  if (d7.length >= 5 && cancelRate > 0.25) add('sales', { type: 'alert', key: 'cancel-rate', title: 'نسبة إلغاء مرتفعة', detail: { rate: Math.round(cancelRate * 100), total: d7.length } });
  const stuck = orders.filter(o => o.status === 'جديد' && now - (o.createdAt || 0) > 2 * HOUR);
  if (stuck.length) add('sales', { type: 'alert', key: 'stuck-new-' + stuck.length, title: `${stuck.length} طلب جديد ما تأكدش منو (أكثر من ساعتين)`, detail: { count: stuck.length } });
  if (topId) add('sales', { type: 'analysis', key: 'best-seller-' + topId[0], title: 'المنتج الأنجح (14 يوم)', detail: { name: (products.find(x => x.id === topId[0]) || {}).name, qty: topId[1] } });

  // 📦 المنتجات: نفاد المخزون، قرب النفاد، أسعار ناقصة
  products.filter(p => hasStock(p) && Number(p.stock) === 0 && soldDay[p.id]).forEach(p => add('product', { type: 'alert', key: 'out-' + p.id, title: `نفد: ${String(p.name).slice(0, 50)} (بيع ${soldDay[p.id]} قطعة مؤخرا)`, detail: { productId: p.id } }));
  products.filter(p => hasStock(p) && Number(p.stock) > 0 && Number(p.stock) <= 3).forEach(p => add('product', { type: 'alert', key: 'low-' + p.id, title: `قرب ينفد: ${String(p.name).slice(0, 50)} (${Number(p.stock)} باقيين)`, detail: { productId: p.id, stock: Number(p.stock) } }));
  products.filter(p => !(Number(p.price) > 0)).forEach(p => add('product', { type: 'alert', key: 'price-' + p.id, title: `ثمن ناقص أو غالط: ${String(p.name).slice(0, 50)}`, detail: { productId: p.id } }));

  // 📊 محلل البيانات: مقارنة الأسبوع
  if (salesPrev > 0) {
    const ch = Math.round((salesNow - salesPrev) / salesPrev * 100);
    add('data', { type: Math.abs(ch) >= 20 ? 'alert' : 'analysis', key: 'week-' + Math.floor(now / (7 * DAY)), title: `المبيعات ${ch >= 0 ? '+' : ''}${ch}% مقارنة بالأسبوع اللي فات`, detail: { salesNow, salesPrev, change: ch } });
  }

  // 🤝 خدمة الزبناء: طلبات جديدة ما تجاوبوش
  if (stuck.length) add('support', { type: 'alert', key: 'support-stuck-' + stuck.length, title: `خاص تتصل بـ ${stuck.length} زبون ف الطلبات الجديدة`, detail: { count: stuck.length } });

  // 📢 الإعلانات: مسودة نص لأفضل منتج (مسودة فقط، ماشي نشر)
  if (topId) { const p = products.find(x => x.id === topId[0]); if (p) add('ads', { type: 'draft', key: 'ad-draft-' + p.id, title: `مسودة إعلان: ${String(p.name).slice(0, 50)}`, detail: { productId: p.id, text: `🔥 ${p.name} دابا بثمن ${p.price} MAD. التوصيل لجميع المدن، والدفع عند الاستلام 🚚 الرابط ف البيو` } }); }

  // 🛡️ الأمن: طلبات مشبوهة
  const byPhone = {};
  orders.forEach(o => { const k = String(o.phone || ''); (byPhone[k] = byPhone[k] || []).push(o); });
  Object.entries(byPhone).forEach(([ph, list]) => { const recent = list.filter(o => now - (o.createdAt || 0) < HOUR); if (recent.length >= 4) add('security', { type: 'alert', key: 'burst-' + ph.slice(-4) + '-' + Math.floor(now / HOUR), title: `نشاط غريب: ${recent.length} طلبات من نفس الرقم ف ساعة`, detail: { count: recent.length } }); });
  orders.filter(o => o.status !== CANCEL && Array.isArray(o.items) && o.items.length && Math.abs((Number(o.total) || 0) - (o.items.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.qty) || 1), 0) - (Number(o.discount) || 0) - (Number(o.coinsUsed) || 0) + (Number(o.shipping) || 0))) > 1 && !o.paidWithCoins).slice(0, 20)
    .forEach(o => add('security', { type: 'alert', key: 'total-mismatch-' + o._id, title: `مجموع طلب ما كيتطابقش (${o._id})`, detail: { orderId: o._id, total: o.total } }));
  if (orders.some(o => o.status === 'جديد' && (o.total || 0) === 0 && !o.paidWithCoins)) add('security', { type: 'alert', key: 'zero-total', title: 'طلب بمجموع 0 بلا الدفع بالعملات', detail: {} });

  // 🛠️ التطوير: صحة الموقع (تتحسب ف الدالة الرئيسية)
  if (ctx.health) ctx.health.forEach(h => { if (!h.ok) add('developer', { type: 'alert', key: 'site-down-' + h.name + '-' + Math.floor(now / HOUR), title: `${h.name} ماشي مزيان (${h.ms} ms)`, detail: h }); else if (h.ms > 4000) add('developer', { type: 'alert', key: 'slow-' + h.name + '-' + Math.floor(now / (6 * HOUR)), title: `${h.name} بطيء (${h.ms} ms)`, detail: h }); });

  // 🧭 تجربة الزبون: طلبات ما تكملاتش بعد 24 ساعة (مؤشر لاحتكاك)
  const abandoned = orders.filter(o => o.status === 'جديد' && now - (o.createdAt || 0) > DAY);
  if (abandoned.length >= 3) add('ux', { type: 'analysis', key: 'ux-abandon-' + Math.floor(now / DAY), title: `${abandoned.length} طلب بقا جديد أكثر من 24 ساعة`, detail: { count: abandoned.length, hint: 'راجع خطوات الكوموند والحقول ديال الطلب' } });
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

// ===== الدورة الكاملة (قابلة للاختبار: deps كتعطي الاتصال بالداتا) =====
async function runOnce(deps) {
  const { now, fs, sa, aiKey, fetchHealth, fetchMeta } = deps;
  const started = Date.now();
  const [products, orders, cfgRows, statusRows, tasks, promos] = await Promise.all([fs.list('products'), fs.list('orders'), fs.list('agent_config'), fs.list('agent_status'), fs.list('agent_tasks'), fs.list('promos').catch(() => [])]);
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
      await log('ceo', 'execute', 'ok', `نفذنا: ${t.title}`);
    } catch (e) {
      await fs.set('agent_tasks', t._id, { status: 'failed', error: String(e.message || e).slice(0, 200), finishedAt: Date.now() });
      report.executed.push({ id: t._id, ok: false });
      await log('ceo', 'execute', 'error', `فشل: ${t.title} — ${e.message || e}`);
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
      fixes.push({ agent: 'product', key: 'fix-price-type-' + id, title: `صلحنا ثمن مسجل كنص: ${pname(p)}`, detail: { productId: id, before: { price: p.price } }, run: () => fs.set('products', id, { price: Number(p.price) }) });
    if (typeof p.stock === 'string' && /^\s*\d+\s*$/.test(p.stock))
      fixes.push({ agent: 'product', key: 'fix-stock-type-' + id, title: `صلحنا مخزون مسجل كنص: ${pname(p)}`, detail: { productId: id, before: { stock: p.stock } }, run: () => fs.set('products', id, { stock: Number(p.stock) }) });
    else if (hasStock(p) && Number(p.stock) < 0)
      fixes.push({ agent: 'product', key: 'fix-stock-neg-' + id, title: `صلحنا مخزون سالب: ${pname(p)}`, detail: { productId: id, before: { stock: p.stock } }, run: () => fs.set('products', id, { stock: 0 }) });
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
  // 📣 رضا: أرقام Meta Ads الحقيقية (قراءة فقط، كتتجاوز إلا ما كاين توكن)
  let meta = null;
  if (fetchMeta && !isPaused('ads')) { try { meta = await fetchMeta(); } catch (e) { meta = { configured: true, ok: false, error: String(e.message || e).slice(0, 200) }; } }
  const adsItems = analyzeAds(meta, { now, orders });
  if (adsItems.length) found.ads = [...(found.ads || []), ...adsItems];
  report.meta = !meta || !meta.configured ? 'not_configured' : meta.ok ? 'ok' : 'error';
  // ✍️ هدى: وصف منتج مكتوب بالذكاء الاصطناعي (كيتسنى موافقتك، ومن بعد كيتطبق بوحدو)
  if (aiKey && !isPaused('product')) {
    const weak = products.filter(p => p.name && String(p.desc || '').trim().length < 25 && !alreadyKey('desc-' + (p.id || p._id))).slice(0, 2);
    for (const p of weak) {
      const id = p.id || p._id;
      const txt = await askAI(`اكتب وصف قصير لمنتج ف متجر إكسسوارات الهاتف ف المغرب. 4 حتى 6 سطور، كل سطر كيبدا بـ "* " وإيموجي مناسب، بالعربية البسيطة. اعتمد غير على اسم المنتج والقسم، وما تخترعش مواصفات تقنية (أرقام، قوة، سعة، ضمان) إلا كانو مكتوبين ف الاسم. رجع الوصف فقط.\nاسم المنتج: ${p.name}\nالقسم: ${p.category || ''}`, aiKey);
      if (txt && txt.length >= 20) (found.product = found.product || []).push({ type: 'set_desc', key: 'desc-' + id, productId: id, title: `وصف جديد مقترح: ${pname(p)}`, detail: { productId: id, before: p.desc || '', text: txt.slice(0, 1200) } });
    }
  }
  const CEO_KEY_SLOT = (new Date(now + HOUR).getUTCHours() < 12 ? 'am' : 'pm') + '-' + new Date(now + HOUR).toISOString().slice(0, 10);
  for (const a of AGENTS) {
    const t0 = Date.now();
    const st = status[a.id] || {};
    const paused = cfg.teamPaused || (cfg.paused && cfg.paused[a.id]);
    if (paused) { await fs.set('agent_status', a.id, { state: 'paused', updatedAt: now }); report.agents[a.id] = 'paused'; await log(a.id, 'run', 'skipped', 'موقوف من المدير'); continue; }
    try {
      let items = found[a.id] || [];
      if (a.id === 'ceo') {
        // تقرير صباحي/مسائي مرة وحدة لكل فترة
        items = items.map(i => ({ ...i, key: 'ceo-' + CEO_KEY_SLOT }));
        const r = items[0];
        if (r && !alreadyKey(r.key)) {
          const txt = await askAI(`أرقام المتجر آخر 7 أيام: ${JSON.stringify(r.detail)}. اكتب تقرير قصير (5 نقط): الوضع العام، أهم مشكل، أهم فرصة، وتوصية واحدة.`, aiKey);
          r.detail = { ...r.detail, summary: txt || 'تقرير بالأرقام (بلا ذكاء اصطناعي حاليا)' };
        }
      }
      if (a.id === 'ads' && aiKey) {
        for (const it of items) {
          if (alreadyKey(it.key) || !it.detail || !it.detail.productId) continue;
          const p = products.find(x => (x.id || x._id) === it.detail.productId); if (!p) continue;
          const ad = await askAI(`اكتب نص إعلان إنستغرام قصير (4 سطور) بالدارجة المغربية لمنتج: ${p.name} بثمن ${p.price} درهم. زيد: التوصيل لجميع المدن، الدفع عند الاستلام، الرابط فالبيو. استعمل إيموجي. ما تخترعش مواصفات ولا تخفيضات.`, aiKey);
          if (ad) it.detail = { ...it.detail, text: ad.slice(0, 800) };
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
      await fs.set('agent_status', a.id, { state: 'active', lastRun: now, lastOk: now, lastDurationMs: Date.now() - t0, lastFindings: items.length, lastCreated: created, lastError: '', updatedAt: now });
      report.agents[a.id] = `ok:${items.length}/${created}`;
      await log(a.id, 'run', 'ok', `فحص ${items.length} نقطة، أنشأ ${created} مهمة`, Date.now() - t0);
    } catch (e) {
      await fs.set('agent_status', a.id, { state: 'error', lastRun: now, lastError: String(e.message || e).slice(0, 200), updatedAt: now });
      report.agents[a.id] = 'error';
      await log(a.id, 'run', 'error', e.message || e, Date.now() - t0);
    }
  }
  report.ms = Date.now() - started; report.openBefore = open.size;
  return report;
}

async function fetchHealth() {
  const targets = [{ name: 'الموقع', url: SITE }, { name: 'ELVON AI', url: AI_ENDPOINT + '?ping=1' }];
  return Promise.all(targets.map(async (t) => {
    const t0 = Date.now();
    try { const r = await fetch(t.url, { method: t.name === 'ELVON AI' ? 'GET' : 'HEAD', signal: AbortSignal.timeout(8000) }); return { name: t.name, ok: r.status < 500, status: r.status, ms: Date.now() - t0 }; }
    catch (e) { return { name: t.name, ok: false, status: 0, ms: Date.now() - t0 }; }
  }));
}

// مقارنة السر بزمن ثابت (باش ما يتخمنش بالقياس ديال الوقت)
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest(); return crypto.timingSafeEqual(x, y); };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.AGENTS_CRON_SECRET || '';
  if (req.method !== 'POST' || !secret || !safeEq(String(req.headers.authorization || ''), `Bearer ${secret}`)) return res.status(401).json({ ok: false, error: 'unauthorized' });
  let sa;
  try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || ''); } catch (e) { sa = null; }
  if (!sa || !sa.private_key) return res.status(503).json({ ok: false, error: 'FIREBASE_SERVICE_ACCOUNT_JSON غير مضبوط ف Vercel' });
  try {
    const report = await runOnce({ now: Date.now(), fs: makeFs(sa), sa, aiKey: process.env.GROQ_API_KEY || '', fetchHealth, fetchMeta: () => fetchMetaInsights(process.env) });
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
