// ELVON Copy: كاتب الإعلانات المحترف ديال الفريق + مدقق الحقائق.
// الملف كيبدا بـ "_" باش Vercel ما يديرهش endpoint؛ كيتستعمل من launch.js و social.js و ai.js.
// القاعدة الذهبية: أي ميزة ولا رقم ماشي مكتوب ف السمية/الوصف ديال المنتج = ممنوع ف الإعلان.

const RULES = [
  'نتا "ريم"، كاتبة الإعلانات (Copywriter) ديال ELVON GROUPE: متجر إكسسوارات الهواتف ف طنجة، الدفع عند الاستلام، التوصيل لكل المغرب.',
  'كتكتب بالدارجة المغربية بالحروف العربية، بحال شي واحد مغربي ذكي كيهضر مع صاحبو، ماشي ترجمة ولا عربية فصحى ولا لغة روبو.',
  'البنية ديال النص الرئيسي (primaryText):',
  '1) سطر الهوك (أقل من 60 حرف): سؤال على مشكل حقيقي كيعيشو الزبون، ولا موقف من الحياة اليومية ف المغرب (الطوموبيل، الطريق، الصور مع العائلة، البطارية خاوية...). ماشي "اكتشف منتجنا الجديد".',
  '2) سطرين ولا 3 ديال الفوائد: حوّل كل ميزة مكتوبة ف الوصف لفائدة ملموسة (شنو غادي يربح الزبون ف حياتو)، كل فائدة ف سطر بإيموجي ✅ ولا 🔹.',
  '3) العرض: الثمن بالضبط "غير X درهم" + "الدفع عند الاستلام" + "التوصيل لجميع المدن".',
  '4) دعوة للفعل واضحة: "اطلب دابا من الرابط 👇" ولا "صيفط لينا ف واتساب".',
  '- جمل قصيرة، سطور منفصلة (\\n)، إيموجي بين 2 و 5 ف النص كامل، بلا هاشتاغات ف الإعلان الممول.',
  '- العنوان (headline): حتى 40 حرف، فيه الفائدة الأولى ولا الثمن، ماشي غير سمية المنتج.',
  'ممنوع منعا كليا (الإعلان كيترفض ولا الزبون كيرجع السلعة):',
  '- تخترع أي ميزة، مادة، رقم، قياس، درجة (°)، واط، mAh، Bluetooth، LED، فلاش، ضد الما، لاسلكي، ضمان، ولا توافق مع تيليفون، إلا كان مكتوب بالحرف ف السمية ولا الوصف ديال المنتج.',
  '- إلا الوصف قصير ولا خاوي: كتب على الاستعمال والراحة والثمن والدفع عند الاستلام، وما تزيدش مواصفات.',
  '- تخفيضات ولا "ثمن قديم" ماشي معطيين، "باقي غير 3 حبات"، "العرض كيسالي اليوم"، "الأفضل ف المغرب"، "100%"، ولا أي وعد ما نقدروش نثبتوه.',
  '- كلمات Meta كترفضها: "واش نتا/نتي..." مع صفة شخصية سلبية (بحال "واش عندك الكرش؟")، ولا ادعاءات طبية.',
].join('\n');

// كلمات تقنية خاصها تكون ف المعطيات باش تتقال
const TECH = [
  ['bluetooth', 'بلوتوث', 'بلوتوت'], ['led', 'ليد'], ['فلاش', 'flash'], ['wireless', 'لاسلكي', 'sans fil', 'بلا خيط', 'بلا سلك'],
  ['waterproof', 'ضد الما', 'ضد الماء', 'étanche'], ['magsafe', 'ماغسيف'], ['مغناطيس', 'magnet', 'magnétique', 'مغناطيسي'],
  ['type-c', 'type c', 'تايب سي', 'usb-c'], ['lightning', 'لايتنينغ'], ['fast charg', 'شحن سريع', 'charge rapide'],
  ['4k', '1080p', 'hd'], ['ريموت', 'télécommande', 'remote', 'تحكم عن بعد'], ['ضمان', 'garantie', 'warranty'],
  ['tripod', 'ترايبود', 'ثلاثي', 'trépied'], ['silicone', 'سيليكون'], ['جلد', 'cuir', 'leather'], ['aluminium', 'ألمنيوم', 'المنيوم'],
  ['anc', 'إلغاء الضوضاء', 'عزل الصوت'], ['gps'], ['wifi', 'واي فاي'], ['nfc'], ['qi'], ['5g'],
];
const norm = (s) => String(s || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

// كيرجع لائحة الادعاءات اللي ماشي ف المعطيات
function factCheck(text, facts, extraNums = []) {
  const t = norm(text), f = norm(facts), issues = [];
  const okNums = new Set(extraNums.map(String));
  (f.match(/\d+(?:[.,]\d+)?/g) || []).forEach(n => okNums.add(n.replace(',', '.')));
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(°|%|w\b|واط|mah|mm|cm|سم|متر|m\b|h\b|ساع|سوايع|ايام|يوم|دقيق|gb|go|v\b)?/g)) {
    const n = m[1].replace(',', '.'); if (!okNums.has(n)) issues.push(m[0].trim());
  }
  for (const group of TECH) {
    const said = group.find(w => t.includes(norm(w)));
    if (said && !group.some(w => f.includes(norm(w)))) issues.push(said);
  }
  return [...new Set(issues)];
}

// ثوابت مسموحة ديما (سياسة المتجر)
const STORE_NUMS = ['24', '48', '300', '7'];

async function write(llm, parseJson, product, opts = {}) {
  const facts = `${product.name}\n${product.desc || ''}`;
  const nums = [String(product.price), product.oldPrice ? String(product.oldPrice) : '', ...STORE_NUMS].filter(Boolean);
  const sys = RULES + '\n' + [
    'كتب 3 نسخ مختلفين بزاويا مختلفين: "problem" (المشكل ← الحل)، "benefit" (الفائدة الكبيرة والراحة)، "offer" (الثمن والسهولة والدفع عند الاستلام).',
    'رجع غير JSON صحيح: {"variants":[{"angle":"problem|benefit|offer","headline":"","primaryText":""}]}',
  ].join('\n');
  const usr = `المنتج: ${product.name}\nالثمن: ${product.price} درهم${product.oldPrice ? `\nالثمن القديم (حقيقي): ${product.oldPrice} درهم` : ''}\nالوصف الحقيقي (المصدر الوحيد للمميزات):\n${product.desc || '(ما كاينش وصف: ما تذكر حتى ميزة تقنية)'}${opts.brief ? `\nطلب خاص من المدير: ${opts.brief}` : ''}`;
  let j = parseJson(await llm(sys, usr, { temperature: 0.75 }));
  let vs = (j && Array.isArray(j.variants) ? j.variants : []).slice(0, 3).map(v => ({ angle: String(v.angle || '').slice(0, 12), headline: String(v.headline || '').trim().slice(0, 40), primaryText: String(v.primaryText || '').trim().slice(0, 300) })).filter(v => v.primaryText);
  // جولة تصحيح: النسخ اللي فيها ادعاءات مخترعة كيتعاودو
  const bad = vs.map(v => factCheck(v.headline + '\n' + v.primaryText, facts, nums));
  if (bad.some(b => b.length)) {
    const fixSys = RULES + '\nصحّح النسخ: حيد كل كلمة ولا رقم مذكور ف "ممنوع"، وخلي الباقي بنفس الأسلوب. رجع غير JSON: {"variants":[{"angle":"","headline":"","primaryText":""}]}';
    const fixUsr = usr + '\n\nالنسخ:\n' + JSON.stringify(vs.map((v, i) => ({ ...v, ممنوع: bad[i] })));
    const j2 = parseJson(await llm(fixSys, fixUsr, { temperature: 0.3 }).catch(() => ''));
    if (j2 && Array.isArray(j2.variants)) vs = j2.variants.slice(0, 3).map((v, i) => ({ angle: String(v.angle || (vs[i] || {}).angle || '').slice(0, 12), headline: String(v.headline || '').trim().slice(0, 40), primaryText: String(v.primaryText || '').trim().slice(0, 300) })).filter(v => v.primaryText);
  }
  return vs.map(v => ({ ...v, warnings: factCheck(v.headline + '\n' + v.primaryText, facts, nums) }))
    .sort((a, b) => a.warnings.length - b.warnings.length);
}

module.exports = { RULES, factCheck, write, STORE_NUMS };
