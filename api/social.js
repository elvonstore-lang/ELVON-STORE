// ELVON Social: قراءة حسابات Instagram + Facebook (قراءة فقط) وتوليد أفكار فيديوهات وستوريات من الأرقام الحقيقية.
// المتغيرات (ف Vercel فقط): META_SOCIAL_TOKEN (ولا META_ADS_TOKEN) فيه الصلاحيات: pages_show_list, pages_read_engagement, instagram_basic, instagram_manage_insights. META_PAGE_ID اختياري.
// YouTube: مربوط بالقراءة (YOUTUBE_API_KEY + YOUTUBE_CHANNEL_ID). TikTok: ما مربوطش (خاصو تطبيق TikTok معتمد + OAuth). هاد الملف ما كينشر والو، ما كيصرف والو.
const { llm, verifyAdmin, parseJson } = require('./dev.js');
const copy = require('./_copy.js');
const ORIGINS = ['https://elvonstore-lang.github.io', 'https://elvon-store.vercel.app', 'https://elvon-groupe.vercel.app', 'https://elvon-marketing.vercel.app'];
const V = 'v23.0';
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const tok = () => process.env.META_SOCIAL_TOKEN || process.env.META_ADS_TOKEN || '';

async function g(path) {
  const t = tok();
  const r = await fetch(`https://graph.facebook.com/${V}/${path}`, { headers: { Authorization: 'Bearer ' + t }, signal: AbortSignal.timeout(15000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) { const e = new Error(String((d.error && d.error.message) || 'HTTP ' + r.status)); e.code = d.error && d.error.code; throw e; }
  return d;
}
const safe = async (p) => { try { return await g(p); } catch { return null; } };

async function overview() {
  const out = { ok: true, ig: null, fb: null, notes: [] };
  let pageId = process.env.META_PAGE_ID || '', igId = '';
  let pg = null;
  const pages = await safe('me/accounts?fields=id,name,instagram_business_account&limit=20');
  pg = ((pages && pages.data) || []).find(p => !pageId || p.id === pageId) || (!pageId ? ((pages && pages.data) || [])[0] : null);
  // System User: me/accounts كتجي خاوية غالبا، كنجيبو الصفحة مباشرة بالـID
  let why = '';
  if (!pg && pageId) { try { pg = await g(`${pageId}?fields=id,name,instagram_business_account`); } catch (e) { why = ' | Meta: ' + String(e.message).slice(0, 160) + (e.code ? ' (code ' + e.code + ')' : ''); } }
  const which = process.env.META_SOCIAL_TOKEN ? 'SOCIAL' : 'ADS(fallback: META_SOCIAL_TOKEN ما مقروياش)';
  if (!pg) return { ok: false, error: 'ما لقيت الصفحة. تأكد META_SOCIAL_TOKEN فيه pages_show_list + pages_read_engagement، وأن elvon-agent عندو صلاحية على الصفحة. [token=' + which + ']' + why };
  pageId = pg.id; igId = pg.instagram_business_account && pg.instagram_business_account.id;
  // Facebook
  const fb = await safe(`${pageId}?fields=name,fan_count,followers_count`);
  const fp = await safe(`${pageId}/posts?limit=15&fields=message,created_time,permalink_url,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0)`);
  if (fb) out.fb = { name: fb.name, followers: num(fb.followers_count || fb.fan_count), posts: ((fp && fp.data) || []).map(p => ({ id: p.id, text: String(p.message || '').slice(0, 140), at: p.created_time, url: p.permalink_url, reactions: num(p.reactions && p.reactions.summary && p.reactions.summary.total_count), comments: num(p.comments && p.comments.summary && p.comments.summary.total_count), shares: num(p.shares && p.shares.count) })) };
  else out.notes.push('صفحة Facebook: ما قدرتش نقرا (صلاحية pages_read_engagement)');
  // Instagram
  if (igId) {
    const prof = await safe(`${igId}?fields=username,followers_count,media_count`);
    const med = await safe(`${igId}/media?limit=25&fields=caption,media_type,media_product_type,like_count,comments_count,timestamp,permalink`);
    if (prof && med) {
      const posts = [];
      for (const m of (med.data || []).slice(0, 25)) {
        const ins = await safe(`${m.id}/insights?metric=reach,saved,shares,total_interactions`);
        const mt = {}; ((ins && ins.data) || []).forEach(x => { mt[x.name] = num(x.values && x.values[0] && x.values[0].value); });
        posts.push({ id: m.id, text: String(m.caption || '').slice(0, 140), type: m.media_product_type || m.media_type, at: m.timestamp, url: m.permalink, likes: num(m.like_count), comments: num(m.comments_count), reach: mt.reach || null, saved: mt.saved || null, shares: mt.shares || null });
      }
      const fol = num(prof.followers_count);
      posts.forEach(p => { p.er = fol ? +(((p.likes + p.comments + (p.saved || 0) + (p.shares || 0)) / fol) * 100).toFixed(2) : null; });
      out.ig = { username: prof.username, followers: fol, mediaCount: num(prof.media_count), posts };
    } else out.notes.push('Instagram: ما قدرتش نقرا (صلاحية instagram_basic / instagram_manage_insights)');
  } else out.notes.push('هاد الصفحة ما مربوطاش بحساب Instagram Business.');
  return out;
}

// YouTube: أرقام حقيقية من YouTube Data API v3 (قراءة فقط). المتغيرات ف Vercel: YOUTUBE_API_KEY + YOUTUBE_CHANNEL_ID (ولا YOUTUBE_HANDLE بحال @elvon)
async function youtube() {
  const key = process.env.YOUTUBE_API_KEY || '', cid = process.env.YOUTUBE_CHANNEL_ID || '', handle = String(process.env.YOUTUBE_HANDLE || '').replace(/^@?/, '@');
  if (!key || (!cid && handle === '@')) return { configured: false, missing: [!key && 'YOUTUBE_API_KEY', !cid && handle === '@' && 'YOUTUBE_CHANNEL_ID'].filter(Boolean) };
  const yg = async (path) => { const r = await fetch('https://www.googleapis.com/youtube/v3/' + path + '&key=' + encodeURIComponent(key), { signal: AbortSignal.timeout(15000) }); const d = await r.json().catch(() => ({})); if (!r.ok || d.error) throw new Error(String((d.error && d.error.message) || 'HTTP ' + r.status)); return d; };
  try {
    const ch = await yg('channels?part=snippet,statistics,contentDetails&' + (cid ? 'id=' + encodeURIComponent(cid) : 'forHandle=' + encodeURIComponent(handle)));
    const c = (ch.items || [])[0]; if (!c) return { configured: true, ok: false, error: 'ما لقيتش القناة' };
    const up = c.contentDetails && c.contentDetails.relatedPlaylists && c.contentDetails.relatedPlaylists.uploads;
    const pl = up ? await yg('playlistItems?part=contentDetails&maxResults=15&playlistId=' + up) : { items: [] };
    const ids = (pl.items || []).map(i => i.contentDetails && i.contentDetails.videoId).filter(Boolean);
    const vs = ids.length ? await yg('videos?part=snippet,statistics&id=' + ids.join(',')) : { items: [] };
    const videos = (vs.items || []).map(v => ({ id: v.id, title: String(v.snippet.title || '').slice(0, 120), at: v.snippet.publishedAt, url: 'https://www.youtube.com/watch?v=' + v.id, views: num(v.statistics.viewCount), likes: num(v.statistics.likeCount), comments: num(v.statistics.commentCount) }));
    return { configured: true, ok: true, title: String(c.snippet.title || '').slice(0, 80), subs: num(c.statistics.subscriberCount), views: num(c.statistics.viewCount), videoCount: num(c.statistics.videoCount), videos };
  } catch (e) { return { configured: true, ok: false, error: String(e.message || e).split(key).join('***').slice(0, 200) }; }
}

const IDEAS_SYS = 'نتا مدير إبداع ديال متجر ELVON (إكسسوارات الهواتف، طنجة، المغرب). كتجاوب غير بـ JSON صحيح: {"summary":"شنو خدام وشنو لا بالدارجة بناء على الأرقام","ideas":[{"product":"","format":"reel|tiktok|story|carousel","title":"","hook":"أول 3 ثواني","scenes":["مشهد 1","مشهد 2"],"caption":"","hashtags":["#.."],"cta":"","why":"علاش هاد الفكرة بناء على الأرقام"}],"stories":[{"product":"","goal":"","frames":[{"headline":"نص قصير جدا","sub":"","sticker":"استطلاع|سؤال|عد تنازلي|رابط|","cta":"","visual":"وصف الصورة"}]}]}. القواعد: دارجة مغربية بحروف عربية (وكلمات فرنسية ف المصطلحات)، 4 أفكار و2 ستوريات (4 frames) بحد أقصى؛ بني على الأرقام المعطاة فقط وما تخترعش أرقام؛ ما تعدش بنتائج؛ الثمن بالدرهم؛ الدفع عند الاستلام والتوصيل مزايا حقيقية.\n\nقواعد الكتابة (الكابشن والهوك والنصوص):\n' + copy.RULES.split('\n').slice(1).join('\n') + '\n- المميزات: استعمل غير اللي مكتوب ف سمية المنتج ولا الوصف ديالو ف لائحة المنتجات.';

module.exports = async (req, res) => {
  const origin = String(req.headers.origin || '').replace(/\/+$/, '');
  res.setHeader('Access-Control-Allow-Origin', ORIGINS.includes(origin) ? origin : ORIGINS[0]); res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization'); res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!(await verifyAdmin(String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')))) return res.status(401).json({ error: 'unauthorized' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};
  try {
    if (b.action === 'overview') {
      const yt = await youtube();
      if (!tok()) return res.status(200).json({ configured: false, missing: ['META_SOCIAL_TOKEN (ولا META_ADS_TOKEN)'], yt });
      return res.status(200).json({ configured: true, ...(await overview()), yt });
    }
    if (b.action === 'ideas') {
      const ctx = String(b.context || '').slice(0, 5000), posts = String(b.posts || '').slice(0, 3000), prods = String(b.products || '').slice(0, 2600), brief = String(b.brief || '').slice(0, 300);
      const raw = await llm(IDEAS_SYS, `أرقام المتجر:\n${ctx}\n\nأداء المنشورات الحقيقية:\n${posts || 'غير متوفر (الحسابات ما مربوطاش)، بني غير على أرقام المتجر والمنتجات.'}\n\nمنتجات:\n${prods}\n\nطلب خاص: ${brief || 'لا'}`);
      const j = parseJson(raw);
      if (!j || !Array.isArray(j.ideas)) return res.status(200).json({ ok: false, error: 'الذكاء الاصطناعي رجع جواب غير مفهوم، عاود' });
      const cl = (x, n) => String(x == null ? '' : x).slice(0, n);
      return res.status(200).json({ ok: true, summary: cl(j.summary, 700),
        ideas: j.ideas.slice(0, 6).map(i => ({ product: cl(i.product, 80), format: cl(i.format, 12), title: cl(i.title, 120), hook: cl(i.hook, 200), scenes: (Array.isArray(i.scenes) ? i.scenes : []).slice(0, 8).map(s => cl(s, 200)), caption: cl(i.caption, 500), hashtags: (Array.isArray(i.hashtags) ? i.hashtags : []).slice(0, 10).map(h => cl(h, 30)), cta: cl(i.cta, 100), why: cl(i.why, 250) })),
        stories: (Array.isArray(j.stories) ? j.stories : []).slice(0, 3).map(s => ({ product: cl(s.product, 80), goal: cl(s.goal, 120), frames: (Array.isArray(s.frames) ? s.frames : []).slice(0, 5).map(f => ({ headline: cl(f.headline, 60), sub: cl(f.sub, 90), sticker: cl(f.sticker, 30), cta: cl(f.cta, 40), visual: cl(f.visual, 160) })) })) });
    }
    return res.status(400).json({ error: 'action' });
  } catch (e) { return res.status(200).json({ ok: false, configured: true, error: String(e.message || e).split(tok() || '\u0000').join('***').slice(0, 220), code: e.code || null }); }
};
module.exports.overview = overview;
module.exports.youtube = youtube;
