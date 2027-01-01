// ELVON Dev: الوكلاء كيقترحو تعديلات ف الكود كـ Pull Request، والمدير وحده كيوافق (دمج) ولا كيرفض.
// ما كيتبدل حتى شي ف الموقع بلا نقرة الموافقة. المتغيرات ف Vercel: GITHUB_TOKEN (fine-grained: Contents + Pull requests RW ف هاد الريبو فقط)،
// GROQ_API_KEY (نفس المفتاح ديال ELVON AI)، GITHUB_REPO (اختياري).
const ADMIN_EMAIL = 'elvonstore1@gmail.com';
const FB_KEY = 'AIzaSyDcDjOPHkKFTQ2mc-GDWllqo7QfzjzAV64';
const ORIGINS = ['https://elvonstore-lang.github.io', 'https://elvon-store.vercel.app', 'https://elvon-groupe.vercel.app', 'https://elvon-marketing.vercel.app'];
const REPO = () => process.env.GITHUB_REPO || 'elvonstore-lang/ELVON-STORE';
const ALLOWED_FILES = ['index.html', 'marketing.html', 'mk-admin.js', 'elvon-ai-boost.js'];
const MAX_CHANGE = 12000, MAX_EDITS = 12;
const FORBIDDEN = [/\beval\s*\(/, /new Function\s*\(/, /document\.cookie/, /AIza[0-9A-Za-z_-]{30,}/, /\bghp_[0-9A-Za-z]{20,}/, /github_pat_/, /<script[^>]+src=["']https?:\/\/(?!(www\.gstatic\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com))/i];
const GROQ_MODELS = [process.env.GROQ_MODEL, 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'].filter(Boolean);
const GEMINI_MODELS = [process.env.GEMINI_MODEL, 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean);

async function verifyAdmin(idToken) {
  if (!idToken) return false;
  try {
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FB_KEY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }), signal: AbortSignal.timeout(8000) });
    const u = ((await r.json()).users || [])[0];
    // نفس الشرط ديال قواعد Firestore: الإيميل ديال المدير (الحساب واحد ف Firebase، ما يمكنش يتعاود بنفس الإيميل)
    return !!(u && String(u.email || '').toLowerCase() === ADMIN_EMAIL);
  } catch { return false; }
}

// ===== دوال صافية (مختبرة) =====
function bracketDelta(s) { const d = { '{': 0, '(': 0, '[': 0, '`': 0 }; for (const c of String(s)) { if (c === '{') d['{']++; else if (c === '}') d['{']--; else if (c === '(') d['(']++; else if (c === ')') d['(']--; else if (c === '[') d['[']++; else if (c === ']') d['[']--; else if (c === '`') d['`']++; } d['`'] %= 2; return d; }
function validateEdits(content, edits) {
  if (!Array.isArray(edits) || !edits.length) return { ok: false, error: 'ما كاين حتى تعديل' };
  if (edits.length > MAX_EDITS) return { ok: false, error: 'تعديلات بزاف' };
  let out = content, size = 0;
  for (const e of edits) {
    const o = String(e && e.old || ''), n = String(e && e.new != null ? e.new : '');
    if (o.length < 12) return { ok: false, error: 'النص القديم قصير بزاف باش نحددو البلاصة' };
    if (o === n) return { ok: false, error: 'تعديل فارغ' };
    const c = out.split(o).length - 1;
    if (c !== 1) return { ok: false, error: c ? 'النص القديم كيتكرر ' + c + ' مرات' : 'النص القديم ما لقيتوش ف الملف' };
    size += o.length + n.length;
    const a = bracketDelta(o), b = bracketDelta(n);
    if (Object.keys(a).some(k => a[k] !== b[k])) return { ok: false, error: 'الأقواس ما متوازناش ف التعديل (كود ناقص)' };
    for (const f of FORBIDDEN) if (f.test(n)) return { ok: false, error: 'التعديل فيه حاجة ممنوعة (' + f.source.slice(0, 24) + ')' };
    out = out.replace(o, () => n);
  }
  if (size > MAX_CHANGE) return { ok: false, error: 'التعديل كبير بزاف (' + size + ' حرف). قسمو لطلبات صغار' };
  return { ok: true, content: out, size };
}
function windows(content, keywords, per = 28, cap = 9000) {
  const lines = content.split('\n'), hits = new Set();
  const kws = (keywords || []).map(k => String(k).toLowerCase()).filter(k => k.length >= 3).slice(0, 8);
  lines.forEach((l, i) => { const L = l.toLowerCase(); if (kws.some(k => L.includes(k))) hits.add(i); });
  const vis = (i) => kws.some(k => lines[i].toLowerCase().includes('>' + k) || lines[i].toLowerCase().includes(k + '<')) ? 0 : 1;
  const idx = [...hits].sort((x, y) => vis(x) - vis(y) || x - y).slice(0, 12); let out = '', used = new Set();
  for (const i of idx) {
    const a = Math.max(0, i - per / 2), b = Math.min(lines.length, i + per / 2);
    if ([...Array(b - a).keys()].every(k => used.has(a + k))) continue;
    for (let k = a; k < b; k++) used.add(k);
    out += `--- سطر ${a + 1} ---\n` + lines.slice(a, b).join('\n').slice(0, 2500) + '\n';
    if (out.length > cap) break;
  }
  return out;
}
const parseJson = (t) => { try { const m = String(t).match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; } catch { return null; } };

async function llm(system, user, opts = {}) {
  const temp = Number.isFinite(opts.temperature) ? opts.temperature : 0.2;
  const key = process.env.GROQ_API_KEY, gkey = process.env.GEMINI_API_KEY;
  if (!key && !gkey) throw new Error('GROQ_API_KEY غير موجود ف Vercel');
  const errs = [], maxT = Number(process.env.LLM_MAX_TOKENS) || 2500;
  if (key) for (const model of GROQ_MODELS) {
    try {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ model, temperature: temp, max_tokens: maxT, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { errs.push(model + ': ' + ((d.error && d.error.message) || 'HTTP ' + r.status).slice(0, 90)); continue; }
      const t = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
      if (t) return t; errs.push(model + ': جواب خاوي');
    } catch (e) { errs.push(model + ': ' + String(e.message || e).slice(0, 90)); }
  }
  // احتياط: Gemini (نفس المفتاح ديال ELVON AI إلا كان)
  if (gkey) for (const model of GEMINI_MODELS) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { temperature: temp, maxOutputTokens: 4096 } }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { errs.push(model + ': ' + ((d.error && d.error.message) || 'HTTP ' + r.status).slice(0, 90)); continue; }
      const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
      const t = parts.filter(p => !p.thought).map(p => p.text || '').join('').trim();
      if (t) return t; errs.push(model + ': جواب خاوي');
    } catch (e) { errs.push(model + ': ' + String(e.message || e).slice(0, 90)); }
  }
  throw new Error('الذكاء الاصطناعي ما جاوبش: ' + errs.join(' | ').slice(0, 400));
}

async function gh(path, opt = {}) {
  const r = await fetch('https://api.github.com/repos/' + REPO() + path, { ...opt, headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json', ...(opt.headers || {}) }, signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((d && d.message) || 'GitHub HTTP ' + r.status); e.status = r.status; throw e; }
  return d;
}
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

async function propose(body) {
  const file = String(body.file || 'index.html');
  if (!ALLOWED_FILES.includes(file)) return { ok: false, error: 'الملف ما مسموحش' };
  const request = String(body.request || '').trim().slice(0, 800);
  if (request.length < 8) return { ok: false, error: 'وصف الطلب قصير' };
  const meta = await gh('/contents/' + file + '?ref=main');
  const content = Buffer.from(meta.content, 'base64').toString('utf8');
  const kw = parseJson(await llm('كتجاوب غير بـ JSON: {"keywords":["..."]}. عطي 3 حتى 6 كلمات مفتاحية (بالإنجليزية أو كما كتبات ف الكود ف HTML/JS) كتساعد باش نلقاو الكود المعني بهاد الطلب ف ملف الموقع.', 'الطلب: ' + request));
  // النصوص اللي بين "..." ف الطلب كتجي هي الأولى (باش نلقاو البلاصة الصحيحة ديال النص الظاهر)
  const quoted = (request.match(/["«“'](.{3,60}?)["»”']/g) || []).map(q => q.slice(1, -1));
  const ctx = windows(content, [...quoted, ...((kw && kw.keywords) || request.split(/\s+/))]);
  if (!ctx) return { ok: false, error: 'ما لقيتش الجزء المعني ف ' + file + '. بدل الملف ولا وضح الطلب' };
  const sys = 'نتا مطور حذر ف متجر ELVON (HTML/JS). كتجاوب غير بـ JSON: {"title":"عنوان قصير","why":"علاش بالدارجة","edits":[{"old":"نص حرفي كامل كيتلقى مرة وحدة ف الملف","new":"النص الجديد"}]}. القواعد: old خاصو ينسخ حرفيا من الكود لي عطيتك (ماشي تلخيص) وطولو 12 حرف على الأقل وكيتلقى مرة وحدة (ديما زيد السطر كامل ولا الوسم HTML كامل لي فيه النص، ماشي غير الكلمة)؛ إلا النص كيتكرر ف بزاف ديال البلايص، دير تعديل منفصل لكل بلاصة بسياق فريد؛ تعديلات صغيرة وآمنة؛ ما تلمسش الأمان ولا الأسرار ولا الطلبات ولا المدفوعات؛ ما تزيدش مكتبات خارجية؛ الستايل: استعمل غير classes ديال Tailwind لي ديجا كاينين ف الكود ولا style="..." مباشر (ملف tw.css مبني مسبقا وما كيتبدلش)؛ حافظ على التوازن ديال الأقواس.';
  // كنعطيو للذكاء الاصطناعي حتى 3 فرص: إلا التعديل ترفض، كنرجعو ليه السبب باش يصلحو
  let out = null, v = { ok: false, error: '' }, feedback = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    out = parseJson(await llm(sys, `الملف: ${file}\nالطلب: ${request}\n\nمقاطع من الملف:\n${ctx}${feedback}`));
    if (!out) { v = { ok: false, error: 'جواب غير مفهوم' }; feedback = '\n\nالمحاولة اللي فاتت ما كانتش JSON صحيح. جاوب غير بـ JSON.'; continue; }
    v = validateEdits(content, out.edits);
    if (v.ok) break;
    feedback = `\n\nالمحاولة اللي فاتت ترفضات: ${v.error}. صلحها: خلي old أطول (زيد السطر كامل ولا الوسم HTML لي فيه النص) باش يكون فريد ويتلقى مرة وحدة بالضبط، ونسخو حرفيا من المقاطع.`;
  }
  if (!v.ok) return { ok: false, error: 'التعديل المقترح مرفوض: ' + v.error };
  const ref = await gh('/git/ref/heads/main');
  const branch = 'ai/' + Date.now().toString(36);
  await gh('/git/refs', { method: 'POST', body: JSON.stringify({ ref: 'refs/heads/' + branch, sha: ref.object.sha }) });
  const title = String(out.title || request).slice(0, 80);
  await gh('/contents/' + file, { method: 'PUT', body: JSON.stringify({ message: 'AI: ' + title, content: b64(v.content), sha: meta.sha, branch }) });
  // نسخة جديدة ديال الكاش (sw.js) باش الزبناء يشوفو التبديل ديريكت من بعد الموافقة، بلا ما يبقاو على النسخة القديمة
  try {
    const sw = await gh('/contents/sw.js?ref=' + branch);
    const swTxt = Buffer.from(sw.content, 'base64').toString('utf8');
    const bumped = swTxt.replace(/(elvon-static-v)(\d+)/, (m, a, n) => a + (Number(n) + 1));
    if (bumped !== swTxt) await gh('/contents/sw.js', { method: 'PUT', body: JSON.stringify({ message: 'AI: cache bump', content: b64(bumped), sha: sw.sha, branch }) });
  } catch {}
  const pr = await gh('/pulls', { method: 'POST', body: JSON.stringify({ title: '🤖 ' + title, head: branch, base: 'main', body: `**الطلب:** ${request}\n\n**علاش:** ${String(out.why || '').slice(0, 600)}\n\nاقتراح من وكيل ELVON AI. ما كيتدمج حتى كتوافق عليه المدير ف ELVON Marketing.` }) });
  return { ok: true, number: pr.number, url: pr.html_url, title };
}
async function list() {
  const prs = await gh('/pulls?state=open&per_page=30');
  const mine = prs.filter(p => p.head && /^ai\//.test(p.head.ref));
  const out = [];
  for (const p of mine.slice(0, 10)) {
    const files = await gh('/pulls/' + p.number + '/files');
    out.push({ number: p.number, title: p.title, url: p.html_url, created: p.created_at, body: String(p.body || '').slice(0, 700), files: files.map(f => ({ name: f.filename, add: f.additions, del: f.deletions, patch: String(f.patch || '').slice(0, 5000) })) });
  }
  return { ok: true, prs: out };
}
async function decide(number, merge) {
  const n = Number(number); if (!Number.isInteger(n) || n < 1) return { ok: false, error: 'رقم غالط' };
  const p = await gh('/pulls/' + n);
  if (!p.head || !/^ai\//.test(p.head.ref) || p.state !== 'open') return { ok: false, error: 'هاد الـ PR ماشي اقتراح AI مفتوح' };
  if (merge) { const m = await gh('/pulls/' + n + '/merge', { method: 'PUT', body: JSON.stringify({ merge_method: 'squash' }) }); if (!m.merged) return { ok: false, error: 'GitHub ما دمجش' }; return { ok: true, merged: true }; }
  await gh('/pulls/' + n, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) });
  try { await gh('/git/refs/heads/' + p.head.ref, { method: 'DELETE' }); } catch {}
  return { ok: true, closed: true };
}

module.exports = async (req, res) => {
  const origin = String(req.headers.origin || '').replace(/\/+$/, '');
  res.setHeader('Access-Control-Allow-Origin', ORIGINS.includes(origin) ? origin : ORIGINS[0]); res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization'); res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!(await verifyAdmin(String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')))) return res.status(401).json({ error: 'unauthorized' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};
  const missing = [!process.env.GITHUB_TOKEN && 'GITHUB_TOKEN', !process.env.GROQ_API_KEY && 'GROQ_API_KEY'].filter(Boolean);
  if (b.action === 'status') return res.status(200).json({ ok: true, configured: !missing.length, missing, files: ALLOWED_FILES });
  if (!process.env.GITHUB_TOKEN) return res.status(200).json({ ok: false, configured: false, missing, error: 'GITHUB_TOKEN غير موجود' });
  try {
    if (b.action === 'propose') return res.status(200).json(await propose(b));
    if (b.action === 'list') return res.status(200).json(await list());
    if (b.action === 'merge') return res.status(200).json(await decide(b.number, true));
    if (b.action === 'close') return res.status(200).json(await decide(b.number, false));
    return res.status(400).json({ error: 'action' });
  } catch (e) { return res.status(200).json({ ok: false, error: String(e.message || e).split(process.env.GITHUB_TOKEN).join('***').slice(0, 220) }); }
};
Object.assign(module.exports, { validateEdits, windows, bracketDelta, llm, verifyAdmin, parseJson, propose });
