// ELVON Launch: الـAI كيقترح حملة Meta Ads، وملي المدير كيوافق كيصاوبها **متوقفة (PAUSED)**.
// ما كيفعل والو بلا ضغطة تأكيد صريحة من المدير. حدود صارمة ف السيرفر (ماشي ف المتصفح).
// المتغيرات ف Vercel فقط: META_ADS_WRITE_TOKEN (System User, ads_management)، META_AD_ACCOUNT_ID، META_PAGE_ID،
// GROQ_API_KEY، اختياري: META_MAX_DAILY_MAD (الافتراضي 50)، SITE_URL.
// ملاحظة: التوكن ديال القراءة (META_ADS_TOKEN) كيبقى منفصل وما كيكتبش.
const dev = require('./dev.js');
const copy = require('./_copy.js');
const META_V = 'v23.0';
const ORIGINS = ['https://elvonstore-lang.github.io', 'https://elvon-store.vercel.app', 'https://elvon-groupe.vercel.app', 'https://elvon-marketing.vercel.app'];
const SITE = () => (process.env.SITE_URL || 'https://elvon-store.vercel.app/').replace(/\/?$/, '/');
const RATE = (cur) => cur === 'MAD' ? 1 : cur === 'USD' ? (Number(process.env.META_MAD_PER_USD) || 10) : (cur === 'EUR' ? (Number(process.env.META_MAD_PER_EUR) || 10.8) : 0);
const MAX_BUDGET = () => Math.min(500, Math.max(10, Number(process.env.META_MAX_DAILY_MAD) || 50));
const MIN_BUDGET = 10;
const CTA = ['SHOP_NOW', 'LEARN_MORE', 'ORDER_NOW'];
const clamp = (n, a, b) => Math.min(b, Math.max(a, Number.isFinite(+n) ? +n : a));
const strML = (x, n) => String(x == null ? '' : x).replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const str = (x, n) => String(x == null ? '' : x).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

// نتيجة LLM ديما كنعقموها: ما كنثقو ف حتى رقم جا منها
function sanitizePlan(raw, product, budget) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const aud = p.audience && typeof p.audience === 'object' ? p.audience : {};
  let amin = Math.round(clamp(aud.ageMin, 18, 65)), amax = Math.round(clamp(aud.ageMax, 18, 65));
  if (amax < amin) [amin, amax] = [amax, amin];
  return {
    campaignName: (n => /^ELVON/.test(n) ? n : str('ELVON • ' + n, 80))(str(p.campaignName || product.name, 72)),
    headline: str(p.headline || product.name, 40),
    primaryText: strML(p.primaryText, 300),
    cta: CTA.includes(p.cta) ? p.cta : 'SHOP_NOW',
    audience: { ageMin: amin, ageMax: amax, gender: ['all', 'women', 'men'].includes(aud.gender) ? aud.gender : 'all', notes: str(aud.notes, 200) },
    dailyBudgetMAD: Math.round(clamp(budget, MIN_BUDGET, MAX_BUDGET())),
    reasoning: str(p.reasoning, 400),
    expectations: str(p.expectations, 300)
  };
}

async function propose(body) {
  const pr = body && body.product || {};
  const product = { id: str(pr.id, 80), name: str(pr.name, 120), price: Number(pr.price) || 0, cost: Number(pr.cost) || 0, desc: str(pr.desc, 1500) };
  if (!product.id || !product.name || !(product.price > 0)) return { status: 400, data: { ok: false, error: 'المنتج ناقص' } };
  const budget = clamp(body.budget, MIN_BUDGET, MAX_BUDGET());
  const ctx = body.context && typeof body.context === 'object' ? JSON.stringify(body.context).slice(0, 900) : '';
  const margin = product.cost ? Math.round((product.price - product.cost) / product.price * 100) : null;
  const sys = 'نتا "نادية"، خبيرة إعلانات Meta ف فريق ELVON للمتاجر الصغيرة ف المغرب. ما كتكتبش النص (ريم كتكتبو)، نتي كتختاري الجمهور والزاوية. جاوب غير بـ JSON صحيح: {"campaignName":"","audience":{"ageMin":18,"ageMax":45,"gender":"all","notes":"شكون بالضبط وعلاش"},"reasoning":"(علاش هاد الجمهور، مبني على نوع المنتج والثمن)","expectations":"(توقعات واقعية ومتواضعة بصيغة تقدير، بلا نسب مخترعة)"}. ما تخترعيش أرقام ولا مميزات.';
  const usr = `المنتج: ${product.name}\nالثمن: ${product.price} MAD${margin !== null ? `\nهامش الربح: ${margin}%` : ''}\nالوصف: ${product.desc}\nالميزانية ف النهار: ${budget} MAD\nمعطيات المتجر: ${ctx}`;
  let plan, variants;
  try {
    [plan, variants] = await Promise.all([
      dev.llm(sys, usr).then(dev.parseJson),
      copy.write(dev.llm, dev.parseJson, { name: product.name, price: product.price, oldPrice: Number(pr.oldPrice) || 0, desc: product.desc }, { brief: str(body.brief, 200) }),
    ]);
  } catch (e) { return { status: 200, data: { ok: false, error: String(e.message || e).slice(0, 160) } }; }
  if (!variants.length) return { status: 200, data: { ok: false, error: 'الـAI ما كتبش النص، عاود' } };
  const best = variants[0];
  const clean = sanitizePlan({ ...(plan || {}), headline: best.headline, primaryText: best.primaryText }, product, budget);
  clean.variants = variants.map(v => ({ angle: str(v.angle, 12), headline: str(v.headline, 40), primaryText: strML(v.primaryText, 300), warnings: v.warnings.slice(0, 8).map(w => str(w, 30)) }));
  return { status: 200, data: { ok: true, plan: clean, margin } };
}

function targeting(a) {
  const t = { geo_locations: { countries: ['MA'] }, age_min: a.ageMin, age_max: a.ageMax, publisher_platforms: ['facebook', 'instagram'], targeting_automation: { advantage_audience: 0 } };
  if (a.gender === 'women') t.genders = [2]; else if (a.gender === 'men') t.genders = [1];
  return t;
}

// أخطاء Meta المعروفة بالدارجة (باش تعرف شنو تدير)
function explain(er) {
  const c = er.code, sub = er.error_subcode, raw = String(er.error_user_msg || er.message || '').slice(0, 160);
  if (c === 190) return 'التوكن ديال META_ADS_WRITE_TOKEN سالا ولا تبدل: صاوب توكن جديد للـ System User وبدلو ف Vercel. (' + raw + ')';
  if (c === 200 || c === 10 || c === 294) return 'الـ System User ما عندوش الصلاحية على هاد الحساب الإعلاني ولا الصفحة: Business Settings ← System Users ← Assign assets ← الحساب الإعلاني (Manage campaigns) والصفحة (Create ads). (' + raw + ')';
  if (c === 100 && /page/i.test(raw)) return 'مشكل ف الصفحة (META_PAGE_ID): تأكد من الرقم وبلي الـ System User عندو الصفحة. (' + raw + ')';
  if (sub === 1359188 || /payment/i.test(raw)) return 'ما كاينش طريقة دفع صالحة ف هاد الحساب الإعلاني. (' + raw + ')';
  if (c === 17 || c === 4 || c === 80004) return 'Meta كتقول بزاف ديال الطلبات، تسنى شوية وعاود. (' + raw + ')';
  return raw ? `${raw}${c ? ` [${c}${sub ? '/' + sub : ''}]` : ''}` : '';
}

async function meta(token, path, form) {
  const opt = { signal: AbortSignal.timeout(25000), headers: { Authorization: 'Bearer ' + token } };
  let url = `https://graph.facebook.com/${META_V}/${path}`;
  if (form) { opt.method = 'POST'; opt.body = new URLSearchParams(Object.entries(form).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])); }
  const r = await fetch(url, opt); const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) { const er = d.error || {}; const e = new Error(explain(er) || String(er.error_user_msg || er.message || ('HTTP ' + r.status))); e.code = er.code; e.sub = er.error_subcode; throw e; }
  return d;
}

const cfg = () => ({ token: process.env.META_ADS_WRITE_TOKEN || '', acc: String(process.env.META_AD_ACCOUNT_ID || '').replace(/^act_/, ''), page: String(process.env.META_PAGE_ID || '') });
// الحسابات الإعلانية اللي كيوصل ليهم التوكن (باش نختارو الخدام بلا ما نبدلو Vercel)
const ST = { 1: 'نشيط', 2: 'موقوف', 3: 'فيه فلوس خاصها تتخلص', 7: 'تحت المراجعة', 8: 'كيتسنى التخليص', 9: 'فترة سماح', 100: 'كيتسد', 101: 'مسدود' };
async function accounts(token) {
  const d = await meta(token, 'me/adaccounts?fields=account_id,name,account_status,currency&limit=50');
  return (d.data || []).map(a => ({ id: String(a.account_id), name: str(a.name, 60), status: a.account_status, statusText: ST[a.account_status] || String(a.account_status), currency: a.currency, active: a.account_status === 1 }));
}
// كيرجع الحساب اللي غادي نخدمو بيه: اللي اختار المدير (خاصو يكون ف اللائحة)، ولا ديال Vercel، ولا أول حساب نشيط
async function pickAccount(c, wanted) {
  let list = [];
  try { list = await accounts(c.token); } catch (e) { if (!/^\d+$/.test(c.acc)) throw e; }
  const w = String(wanted || '').replace(/^act_/, '');
  if (w) { if (!list.some(a => a.id === w)) throw new Error('هاد الحساب الإعلاني ما واصلش ليه الـ System User'); return w; }
  const envA = list.find(a => a.id === c.acc);
  if (c.acc && (!list.length || (envA && envA.active))) return c.acc;
  const act = list.find(a => a.active);
  if (act) return act.id;
  return c.acc || (list[0] && list[0].id) || '';
}
const missing = (c) => [!c.token && 'META_ADS_WRITE_TOKEN', !/^\d+$/.test(c.page) && 'META_PAGE_ID'].filter(Boolean);

// قراءة فقط: أداء الحساب الإعلاني (آخر 7/30 يوم). ما كيبدل والو ف Meta.
async function insights(body) {
  const c = cfg();
  if (!c.token) return { status: 200, data: { ok: false, configured: false, missing: ['META_ADS_WRITE_TOKEN'] } };
  const days = [7, 30, 90].includes(Number(body.days)) ? Number(body.days) : 30;
  let acc;
  try { acc = await pickAccount(c, body.account); } catch (e) { return { status: 200, data: { ok: false, error: String(e.message || e).slice(0, 220) } }; }
  if (!/^\d+$/.test(String(acc))) return { status: 200, data: { ok: false, error: 'ما كاينش حساب إعلاني' } };
  const preset = days === 7 ? 'last_7d' : days === 90 ? 'last_90d' : 'last_30d';
  const f = 'spend,impressions,clicks,ctr,cpc,cpm,reach,actions,account_currency';
  try {
    const [tot, daily, camps] = await Promise.all([
      meta(c.token, `act_${acc}/insights?fields=${f}&date_preset=${preset}`),
      meta(c.token, `act_${acc}/insights?fields=spend,clicks,impressions&date_preset=${preset}&time_increment=1&limit=100`),
      meta(c.token, `act_${acc}/insights?level=campaign&fields=campaign_name,spend,clicks,ctr,cpc,actions&date_preset=${preset}&limit=20`),
    ]);
    const n = (x) => Number(x) || 0;
    const act = (a, t) => n(((a || []).find(x => x.action_type === t) || {}).value);
    const conv = (a) => act(a, 'offsite_conversion.fb_pixel_purchase') || act(a, 'purchase') || act(a, 'omni_purchase');
    const t = (tot.data || [])[0] || {};
    const cur = t.account_currency || '';
    return { status: 200, data: { ok: true, account: acc, days, currency: cur, rate: RATE(cur),
      total: { spend: n(t.spend), impressions: n(t.impressions), clicks: n(t.clicks), ctr: n(t.ctr), cpc: n(t.cpc), cpm: n(t.cpm), reach: n(t.reach), linkClicks: act(t.actions, 'link_click'), purchases: conv(t.actions) },
      daily: (daily.data || []).map(d => ({ day: str(d.date_start, 10), spend: n(d.spend), clicks: n(d.clicks), impressions: n(d.impressions) })),
      campaigns: (camps.data || []).map(x => ({ name: str(x.campaign_name, 80), spend: n(x.spend), clicks: n(x.clicks), ctr: n(x.ctr), cpc: n(x.cpc), purchases: conv(x.actions) })).sort((a, b) => b.spend - a.spend) } };
  } catch (e) { return { status: 200, data: { ok: false, error: String(e.message || e).slice(0, 240) } }; }
}

async function create(body) {
  const c = cfg(), miss = missing(c);
  if (miss.length) return { status: 200, data: { ok: false, configured: false, missing: miss } };
  const pr = body.product || {}, pid = str(pr.id, 80);
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(pid)) return { status: 400, data: { ok: false, error: 'المنتج غير صالح' } };
  const plan = sanitizePlan(body.plan, { name: str(pr.name, 120) }, body.plan && body.plan.dailyBudgetMAD);
  if (!plan.primaryText) return { status: 400, data: { ok: false, error: 'النص ناقص' } };
  const warn = copy.factCheck(plan.headline + '\n' + plan.primaryText, `${str(pr.name, 120)}\n${str(pr.desc, 1500)}`, [String(Number(pr.price) || ''), String(Number(pr.oldPrice) || ''), ...copy.STORE_NUMS].filter(Boolean));
  if (warn.length && body.ack !== true) return { status: 200, data: { ok: false, needAck: true, warnings: warn.slice(0, 10), error: 'النص فيه حوايج ماشي ف الوصف ديال المنتج: ' + warn.slice(0, 10).join('، ') } };
  let img = String(body.image || '');
  // التصاور ولاو ف Firebase Storage: كنجيبو التصويرة من الرابط ديال المتجر (غير من الـ bucket ديالنا)
  if (/^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/elvon-store\.firebasestorage\.app\/o\/products%2F[^?#\s]+\?alt=media(&token=[A-Za-z0-9-]+)?$/.test(img)) {
    try {
      const r = await fetch(img, { signal: AbortSignal.timeout(15000) });
      const ct = String(r.headers.get('content-type') || '').split(';')[0];
      const buf = Buffer.from(await r.arrayBuffer());
      img = r.ok && /^image\/(jpeg|png|webp)$/.test(ct) && buf.length < 1.8e6 ? `data:${ct};base64,${buf.toString('base64')}` : '';
    } catch (e) { img = ''; }
  }
  const m = img.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[2].length > 2.5e6) return { status: 400, data: { ok: false, error: 'التصويرة غير صالحة ولا كبيرة بزاف' } };
  const done = {}; // باش إلا وقع خطأ ف نص الطريق نعرفو شنو تصاوب (ديما PAUSED)
  try {
    c.acc = await pickAccount(c, body.account);
    if (!c.acc) return { status: 200, data: { ok: false, error: 'ما لقيت حتى حساب إعلاني واصل ليه الـ System User. زيد الحساب ليه ف Business Settings.' } };
    const acct = await meta(c.token, `act_${c.acc}?fields=currency,account_status,disable_reason`);
    const rate = RATE(acct.currency);
    if (!rate) return { status: 200, data: { ok: false, error: `عملة الحساب ${acct.currency} ما مدعومةش (MAD/USD/EUR). ما صاوبتش والو.` } };
    if (acct.account_status !== 1) return { status: 200, data: { ok: false, error: `الحساب الإعلاني ${c.acc} حالتو: ${ST[acct.account_status] || acct.account_status}. اختار حساب نشيط من اللائحة ولا صلحو ف Meta.` } };
    const link = `${SITE()}?utm_source=meta&utm_medium=paid&utm_campaign=elvon_ai#p=${pid}`;
    const tag = new Date().toISOString().slice(0, 10);
    const camp = await meta(c.token, `act_${c.acc}/campaigns`, { name: `${plan.campaignName} • ${tag}`, objective: 'OUTCOME_TRAFFIC', status: 'PAUSED', special_ad_categories: [], is_adset_budget_sharing_enabled: false });
    done.campaign = camp.id;
    const adset = await meta(c.token, `act_${c.acc}/adsets`, { name: `${plan.campaignName} • جمهور`, campaign_id: camp.id, daily_budget: String(Math.max(100, Math.round(plan.dailyBudgetMAD / rate * 100))), billing_event: 'IMPRESSIONS', optimization_goal: 'LANDING_PAGE_VIEWS', destination_type: 'WEBSITE', bid_strategy: 'LOWEST_COST_WITHOUT_CAP', targeting: targeting(plan.audience), status: 'PAUSED' });
    done.adset = adset.id;
    const up = await meta(c.token, `act_${c.acc}/adimages`, { bytes: m[2] });
    const hash = up.images && Object.values(up.images)[0] && Object.values(up.images)[0].hash;
    if (!hash) throw new Error('رفع التصويرة فشل');
    const cr = await meta(c.token, `act_${c.acc}/adcreatives`, { name: plan.campaignName, object_story_spec: { page_id: c.page, link_data: { image_hash: hash, link, message: plan.primaryText, name: plan.headline, call_to_action: { type: plan.cta, value: { link } } } } });
    done.creative = cr.id;
    const ad = await meta(c.token, `act_${c.acc}/ads`, { name: plan.campaignName, adset_id: adset.id, creative: { creative_id: cr.id }, status: 'PAUSED' });
    done.ad = ad.id;
    return { status: 200, data: { ok: true, ids: done, account: c.acc, plan, paused: true, manager: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${c.acc}` } };
  } catch (e) {
    // إلا وقف ف نص الطريق: كنمسحو الحملة الناقصة (كتمسح معاها المجموعة والإعلان) باش ما يبقاوش نسخ خاويين
    let cleaned = false;
    if (done.campaign) { try { await meta(c.token, done.campaign, { status: 'DELETED' }); cleaned = true; } catch { } }
    return { status: 200, data: { ok: false, error: String(e.message || e).slice(0, 260), partial: cleaned ? {} : done, hint: done.campaign ? (cleaned ? 'مسحت الحملة الناقصة، صلح المشكل وعاود.' : 'تصاوب جزء ديال الحملة (متوقف). شوفو ف Ads Manager وحيدو.') : '' } };
  }
}

// تفعيل/إيقاف: التفعيل ما كيتم غير بـ confirm:true، وكنتأكدو بلي الحملة تصاوبات من هنا (سميتها كتبدا بـ "ELVON") وميزانيتها ف الحد
async function setStatus(body) {
  const c = cfg(), miss = missing(c);
  if (miss.length) return { status: 200, data: { ok: false, configured: false, missing: miss } };
  const id = String(body.campaignId || ''), want = body.status;
  if (!/^\d+$/.test(id) || !['ACTIVE', 'PAUSED'].includes(want)) return { status: 400, data: { ok: false, error: 'طلب غير صالح' } };
  if (want === 'ACTIVE' && body.confirm !== true) return { status: 400, data: { ok: false, error: 'التفعيل خاصو تأكيد صريح' } };
  try {
    const camp = await meta(c.token, `${id}?fields=name,account_id`);
    const list = await accounts(c.token).catch(() => []);
    if (list.length ? !list.some(a => a.id === String(camp.account_id)) : String(camp.account_id) !== c.acc) return { status: 403, data: { ok: false, error: 'هاد الحملة ماشي ف حساب ديالك' } };
    c.acc = String(camp.account_id);
    if (!/^ELVON/.test(camp.name || '')) return { status: 403, data: { ok: false, error: 'هاد الحملة ماشي من صنع ELVON AI' } };
    if (want === 'ACTIVE') {
      const acct = await meta(c.token, `act_${c.acc}?fields=currency`);
      const rate = RATE(acct.currency);
      if (!rate) return { status: 200, data: { ok: false, error: 'عملة غير مدعومة' } };
      const sets = await meta(c.token, `${id}/adsets?fields=daily_budget&limit=25`);
      const bad = (sets.data || []).find(s => !(Number(s.daily_budget) > 0) || (Number(s.daily_budget) / 100) * rate > MAX_BUDGET() + 1);
      if (bad) return { status: 200, data: { ok: false, error: `الميزانية فوق الحد (${MAX_BUDGET()} MAD/نهار)` } };
    }
    await meta(c.token, id, { status: want });
    return { status: 200, data: { ok: true, campaignId: id, status: want } };
  } catch (e) { return { status: 200, data: { ok: false, error: String(e.message || e).slice(0, 200) } }; }
}

module.exports = async (req, res) => {
  const origin = String(req.headers.origin || '').replace(/\/+$/, '');
  res.setHeader('Access-Control-Allow-Origin', ORIGINS.includes(origin) ? origin : ORIGINS[0]);
  res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization'); res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!(await dev.verifyAdmin(String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')))) return res.status(401).json({ error: 'unauthorized' });
  let body = req.body; if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } } body = body || {};
  const c = cfg();
  let out;
  if (body.action === 'status') {
    let list = [], accErr = '', chosen = '';
    if (c.token) { try { list = await accounts(c.token); chosen = await pickAccount(c, ''); } catch (e) { accErr = String(e.message || e).slice(0, 220); } }
    out = { status: 200, data: { ok: true, ready: !missing(c).length && !!(chosen || c.acc), missing: missing(c), accounts: list, account: chosen || c.acc, envAccount: c.acc, accountError: accErr, maxDailyMAD: MAX_BUDGET(), minDailyMAD: MIN_BUDGET } };
  }
  else if (body.action === 'propose') out = await propose(body);
  else if (body.action === 'create') out = await create(body);
  else if (body.action === 'setStatus') out = await setStatus(body);
  else if (body.action === 'insights') out = await insights(body);
  else out = { status: 400, data: { ok: false, error: 'action' } };
  return res.status(out.status).json(out.data);
};
Object.assign(module.exports, { sanitizePlan, targeting, MAX_BUDGET });
