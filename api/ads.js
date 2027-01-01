// ELVON Ads: قراءة أرقام Meta Ads الحقيقية للمدير فقط (GET على Graph API، ما كيكتب والو وما كيصرف حتى درهم).
// المتغيرات (ف Vercel فقط): META_ADS_TOKEN (System User, ads_read), META_AD_ACCOUNT_ID
// الدخول: Firebase ID token ديال المدير ف Authorization: Bearer ...
const ADMIN = 'elvonstore1@gmail.com';
const FB_KEY = 'AIzaSyDcDjOPHkKFTQ2mc-GDWllqo7QfzjzAV64'; // مفتاح الويب العمومي ديال Firebase (ماشي سر)
const META_V = 'v23.0';
const ORIGINS = ['https://elvonstore-lang.github.io', 'https://elvon-store.vercel.app', 'https://elvon-groupe.vercel.app', 'https://elvon-marketing.vercel.app'];
const PRESETS = ['today', 'yesterday', 'last_7d', 'last_14d', 'last_30d', 'this_month'];
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };

async function verifyAdmin(idToken) {
  if (!idToken) return false;
  try {
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FB_KEY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }), signal: AbortSignal.timeout(8000) });
    const d = await r.json();
    const u = d && d.users && d.users[0];
    return !!(u && String(u.email || '').toLowerCase() === ADMIN);
  } catch { return false; }
}

const pickAct = (arr, types) => { for (const t of types) { const a = (arr || []).find(x => x.action_type === t); if (a) return num(a.value); } return 0; };
const PURCHASE = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase'];
const MESSAGES = ['onsite_conversion.messaging_conversation_started_7d', 'onsite_conversion.total_messaging_connection'];

function shape(c) {
  const spend = num(c.spend), purchases = pickAct(c.actions, PURCHASE), revenue = pickAct(c.action_values, PURCHASE);
  const messages = pickAct(c.actions, MESSAGES), clicks = num(c.inline_link_clicks || c.clicks);
  const results = purchases || messages;
  return {
    id: String(c.campaign_id || c.id || ''), name: String(c.campaign_name || c.name || '').slice(0, 80), status: c.effective_status || '',
    spend, impressions: num(c.impressions), reach: num(c.reach), clicks, ctr: num(c.ctr), cpc: num(c.cpc),
    purchases, messages, revenue,
    cpa: results ? +(spend / results).toFixed(2) : null, cpaKind: purchases ? 'purchase' : (messages ? 'message' : null),
    roas: spend && revenue ? +(revenue / spend).toFixed(2) : null
  };
}

module.exports = async (req, res) => {
  const origin = String(req.headers.origin || '').replace(/\/+$/, '');
  res.setHeader('Access-Control-Allow-Origin', ORIGINS.includes(origin) ? origin : ORIGINS[0]);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!(await verifyAdmin(bearer))) return res.status(401).json({ error: 'unauthorized' });

  let body = req.body; if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const preset = PRESETS.includes(body && body.preset) ? body.preset : 'last_7d';
  const token = process.env.META_ADS_TOKEN || '', acc = String(process.env.META_AD_ACCOUNT_ID || '').replace(/^act_/, '');
  if (!token || !/^\d+$/.test(acc)) return res.status(200).json({ configured: false, missing: [!token && 'META_ADS_TOKEN', !/^\d+$/.test(acc) && 'META_AD_ACCOUNT_ID'].filter(Boolean) });

  const H = { Authorization: `Bearer ${token}` };
  const get = async (path) => {
    const r = await fetch(`https://graph.facebook.com/${META_V}/${path}`, { headers: H, signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) { const e = new Error(String((d.error && d.error.message) || ('HTTP ' + r.status))); e.code = d.error && d.error.code; throw e; }
    return d;
  };
  try {
    const fields = 'campaign_id,campaign_name,spend,impressions,reach,inline_link_clicks,clicks,ctr,cpc,actions,action_values';
    const [ins, camps, accInfo] = await Promise.all([
      get(`act_${acc}/insights?level=campaign&date_preset=${preset}&limit=100&fields=${fields}`),
      get(`act_${acc}/campaigns?limit=100&fields=id,name,effective_status,daily_budget,lifetime_budget`),
      get(`act_${acc}?fields=name,currency,account_status,amount_spent`)
    ]);
    const meta = {}; (camps.data || []).forEach(c => { meta[c.id] = c; });
    const rows = (ins.data || []).map(shape).map(r => ({ ...r, status: (meta[r.id] || {}).effective_status || '', dailyBudget: num((meta[r.id] || {}).daily_budget) / 100 }));
    // الحملات اللي ما صرفات والو ف هاد المدة
    (camps.data || []).filter(c => !rows.some(r => r.id === c.id)).forEach(c => rows.push({ id: c.id, name: c.name, status: c.effective_status, spend: 0, impressions: 0, reach: 0, clicks: 0, ctr: 0, cpc: 0, purchases: 0, messages: 0, revenue: 0, cpa: null, cpaKind: null, roas: null, dailyBudget: num(c.daily_budget) / 100 }));
    const t = rows.reduce((a, r) => ({ spend: a.spend + r.spend, impressions: a.impressions + r.impressions, clicks: a.clicks + r.clicks, purchases: a.purchases + r.purchases, messages: a.messages + r.messages, revenue: a.revenue + r.revenue }), { spend: 0, impressions: 0, clicks: 0, purchases: 0, messages: 0, revenue: 0 });
    const results = t.purchases || t.messages;
    const totals = { ...t, cpa: results ? +(t.spend / results).toFixed(2) : null, cpaKind: t.purchases ? 'purchase' : (t.messages ? 'message' : null), roas: t.spend && t.revenue ? +(t.revenue / t.spend).toFixed(2) : null, ctr: t.impressions ? +(t.clicks / t.impressions * 100).toFixed(2) : 0 };
    return res.status(200).json({ configured: true, ok: true, preset, currency: accInfo.currency || '', account: String(accInfo.name || '').slice(0, 60), fetchedAt: Date.now(), totals, campaigns: rows });
  } catch (e) {
    return res.status(200).json({ configured: true, ok: false, error: String(e.message || e).split(token).join('***').slice(0, 220), code: e.code || null });
  }
};
module.exports.shape = shape;
