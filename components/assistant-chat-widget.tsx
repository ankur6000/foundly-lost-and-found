"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Bot, ChevronDown, FileText, ImagePlus, Languages, LoaderCircle, Mic, MicOff, Send, Sparkles, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { formatISTDate } from "@/lib/time-format";

type ChatMessage = { id?: string; role: "assistant" | "user"; content: string; imageDataUrl?: string };
type Match = { id: string; type: string; title: string; category: string; status: string; hasApprovedClaim: boolean; createdAt: string };
type DashboardAction = "OPEN_FOUND_NEARBY" | "OPEN_CLAIMS";
type NameScan = { recognizedName: string; confidence: number; status: "READ" | "NEEDS_REVIEW" };
type LanguageMode = "auto" | ChatLanguage;
const CHAT_LANGUAGES = [
  { code: "en", label: "English", locale: "en-IN" },
  { code: "bn", label: "বাংলা (Bengali)", locale: "bn-IN" },
  { code: "pa", label: "ਪੰਜਾਬੀ (Punjabi)", locale: "pa-IN" },
  { code: "hi", label: "हिन्दी (Hindi)", locale: "hi-IN" },
  { code: "mr", label: "मराठी (Marathi)", locale: "mr-IN" },
  { code: "ur", label: "اردو (Urdu)", locale: "ur-PK" },
  { code: "ta", label: "தமிழ் (Tamil)", locale: "ta-IN" },
  { code: "te", label: "తెలుగు (Telugu)", locale: "te-IN" },
  { code: "ml", label: "മലയാളം (Malayalam)", locale: "ml-IN" },
  { code: "xnr", label: "पहाड़ी (हिमाचली/कांगड़ी) · Pahari (Himachali/Kangri)", locale: "xnr-IN" },
  { code: "phr", label: "پوٹھوہاری پہاڑی · Pahari-Pothwari (Mirpuri)", locale: "phr-PK" },
  { code: "ks", label: "کٲشُر · Kashmiri", locale: "ks-IN" },
  { code: "zh", label: "中文 (Chinese)", locale: "zh-CN" },
  { code: "ja", label: "日本語 (Japanese)", locale: "ja-JP" },
  { code: "es", label: "Español (Spanish)", locale: "es-ES" },
] as const;
type ChatLanguage = typeof CHAT_LANGUAGES[number]["code"];
type RecognitionResultList = ArrayLike<ArrayLike<{ transcript: string }>>;
interface VoiceRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { resultIndex: number; results: RecognitionResultList }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type VoiceRecognitionConstructor = new () => VoiceRecognition;

function greetingFor(name: string, language: ChatLanguage) {
  const greetings: Record<ChatLanguage, string> = {
    en: `Hello, ${name}! I'm Zerg, your Foundly assistant. How can I help?`,
    bn: `নমস্কার, ${name}! আমি Foundly-এর সহায়ক Zerg। কীভাবে সাহায্য করতে পারি?`,
    pa: `ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ${name}! ਮੈਂ Foundly ਦਾ ਸਹਾਇਕ Zerg ਹਾਂ। ਮੈਂ ਤੁਹਾਡੀ ਕੀ ਮਦਦ ਕਰ ਸਕਦਾ ਹਾਂ?`,
    hi: `नमस्ते, ${name}! मैं Foundly का सहायक Zerg हूँ। मैं आपकी कैसे मदद कर सकता हूँ?`,
    mr: `नमस्कार, ${name}! मी Foundly चा सहाय्यक Zerg आहे. मी तुमची कशी मदत करू शकतो?`,
    ur: `السلام علیکم، ${name}! میں Foundly کا معاون Zerg ہوں۔ میں آپ کی کیا مدد کر سکتا ہوں؟`,
    ta: `வணக்கம், ${name}! நான் Foundly உதவியாளர் Zerg. நான் உங்களுக்கு எப்படி உதவலாம்?`,
    te: `నమస్కారం, ${name}! నేను Foundly సహాయకుడు Zerg. మీకు ఎలా సహాయం చేయగలను?`,
    ml: `നമസ്കാരം, ${name}! ഞാൻ Foundly സഹായിയായ Zerg ആണ്. എങ്ങനെ സഹായിക്കണം?`,
    xnr: `नमस्कार, ${name}! मैं Foundly दा सहायक Zerg आं। मैं तुंदी केहड़ी मदद करी सकदा?`,
    phr: `السلام علیکم، ${name}! میں Foundly دا معاون Zerg آں۔ میں تہاڈی کیہ مدد کر سکدا آں؟`,
    ks: `آداب، ${name}! بہٕ چھُس Foundly ہُند مددگار Zerg۔ بہٕ کیٛاہ مدد کرٕہ؟`,
    zh: `你好，${name}！我是 Foundly 助手 Zerg。有什么可以帮你？`,
    ja: `こんにちは、${name}さん！FoundlyアシスタントのZergです。どのようにお手伝いできますか？`,
    es: `¡Hola, ${name}! Soy Zerg, tu asistente de Foundly. ¿Cómo puedo ayudarte?`,
  };
  return greetings[language];
}

function nameScanReviewMessage(name: string, language: ChatLanguage) {
  const messages: Record<ChatLanguage, string> = {
    en: `I read this name from your PDF: ${name}. Review it below and confirm if it is correct. The name update is not submitted until you confirm.`,
    bn: `আপনার PDF থেকে এই নামটি পড়েছি: ${name}। নিচে দেখে সঠিক হলে নিশ্চিত করুন। নিশ্চিত না করা পর্যন্ত নাম পরিবর্তনের অনুরোধ জমা হবে না।`,
    pa: `ਤੁਹਾਡੇ PDF ਤੋਂ ਇਹ ਨਾਮ ਪੜ੍ਹਿਆ ਹੈ: ${name}। ਹੇਠਾਂ ਜਾਂਚੋ ਅਤੇ ਸਹੀ ਹੋਣ ਤੇ ਪੁਸ਼ਟੀ ਕਰੋ। ਤੁਹਾਡੀ ਪੁਸ਼ਟੀ ਤੋਂ ਪਹਿਲਾਂ ਨਾਮ ਬਦਲਣ ਦੀ ਬੇਨਤੀ ਜਮ੍ਹਾਂ ਨਹੀਂ ਹੋਵੇਗੀ।`,
    hi: `आपकी PDF से यह नाम पढ़ा गया: ${name}। नीचे जाँचें और सही होने पर पुष्टि करें। पुष्टि करने से पहले नाम बदलने का अनुरोध जमा नहीं होगा।`,
    mr: `तुमच्या PDF मधून हे नाव वाचले: ${name}. खाली तपासा आणि योग्य असल्यास पुष्टी करा. पुष्टी करण्यापूर्वी नाव बदलण्याची विनंती सबमिट होणार नाही.`,
    ur: `آپ کی PDF سے یہ نام پڑھا گیا: ${name}۔ نیچے دیکھیں اور درست ہونے پر تصدیق کریں۔ آپ کی تصدیق سے پہلے نام کی تبدیلی کی درخواست جمع نہیں ہوگی۔`,
    ta: `உங்கள் PDF-இலிருந்து இந்தப் பெயரைப் படித்தேன்: ${name}. கீழே சரிபார்த்து சரியாக இருந்தால் உறுதிப்படுத்துங்கள். உறுதிப்படுத்தும் வரை பெயர் மாற்றக் கோரிக்கை சமர்ப்பிக்கப்படாது.`,
    te: `మీ PDF నుంచి ఈ పేరును చదివాను: ${name}. క్రింద పరిశీలించి సరైనదైతే నిర్ధారించండి. మీరు నిర్ధారించే వరకు పేరు మార్పు అభ్యర్థన సమర్పించబడదు.`,
    ml: `നിങ്ങളുടെ PDF-ൽ നിന്ന് ഈ പേര് വായിച്ചു: ${name}. താഴെ പരിശോധിച്ച് ശരിയാണെങ്കിൽ സ്ഥിരീകരിക്കുക. നിങ്ങൾ സ്ഥിരീകരിക്കുന്നതുവരെ പേര് മാറ്റത്തിനുള്ള അപേക്ഷ സമർപ്പിക്കില്ല.`,
    xnr: `तुसांदी PDF थमां एह् नां पढ़ेआ: ${name}। नीचे जांचो ते ठीक होए तां पुष्टि करो। पुष्टि तों पैह्लें नां बदलने दी अर्ज़ी जमा नेईं होनी।`,
    phr: `تہاڈی PDF توں ایہہ ناں پڑھیا: ${name}۔ تھلے ویکھو تے ٹھیک ہوئے تاں تصدیق کرو۔ تصدیق توں پہلاں ناں بدلݨ دی درخواست جمع نئیں تھیندی۔`,
    ks: `تُہٕندِ PDF پٮ۪ٹھ یہِ ناوٕ پڑھم: ${name}۔ تھلٕہ وُچھِو تہٕ اگر صحیح چھُ تہٕ تصدیق کٔرِو۔ تصدیق کرنہٕ برونہہ ناوٕ بدلٕنۍ درخواست جمع نہٕ گژھِ۔`,
    zh: `我从你的 PDF 中读取到这个姓名：${name}。请在下方核对，确认无误后再确认提交。在你确认之前，不会提交姓名变更。`,
    ja: `PDFから次の名前を読み取りました：${name}。下で確認し、正しければ確定してください。確定するまで名前の変更は送信されません。`,
    es: `He leído este nombre en tu PDF: ${name}. Revísalo y confírmalo si es correcto. El cambio no se enviará hasta que lo confirmes.`,
  };
  return messages[language];
}

function nameChangeReply(language: ChatLanguage, autoVerified: boolean) {
  const messages: Record<ChatLanguage, { approved: string; review: string }> = {
    en: { approved: "Your ID name was verified and your profile name has been updated.", review: "Your name change was submitted for administrator review because the PDF scan needs verification." },
    bn: { approved: "আপনার পরিচয়পত্রের নাম যাচাই হয়েছে এবং আপনার প্রোফাইলের নাম আপডেট করা হয়েছে।", review: "PDF স্ক্যানে যাচাই প্রয়োজন হওয়ায় আপনার নাম পরিবর্তনের অনুরোধটি প্রশাসকের পর্যালোচনার জন্য পাঠানো হয়েছে।" },
    pa: { approved: "ਤੁਹਾਡੇ ID ਉੱਤੇ ਦਿੱਤਾ ਨਾਮ ਤਸਦੀਕ ਹੋ ਗਿਆ ਹੈ ਅਤੇ ਤੁਹਾਡੀ ਪ੍ਰੋਫ਼ਾਈਲ ਅੱਪਡੇਟ ਕਰ ਦਿੱਤੀ ਗਈ ਹੈ।", review: "PDF ਸਕੈਨ ਦੀ ਜਾਂਚ ਲੋੜੀਂਦੀ ਹੈ, ਇਸ ਲਈ ਤੁਹਾਡੀ ਨਾਮ ਬਦਲਣ ਦੀ ਬੇਨਤੀ ਪ੍ਰਸ਼ਾਸਕ ਦੀ ਸਮੀਖਿਆ ਲਈ ਭੇਜੀ ਗਈ ਹੈ।" },
    hi: { approved: "आपके ID पर दिया गया नाम सत्यापित हो गया है और आपकी प्रोफ़ाइल अपडेट कर दी गई है।", review: "PDF स्कैन की जाँच आवश्यक होने के कारण आपका नाम बदलने का अनुरोध व्यवस्थापक समीक्षा के लिए भेजा गया है।" },
    mr: { approved: "तुमच्या ID वरील नावाची पडताळणी झाली असून तुमचे प्रोफाइल अपडेट केले आहे.", review: "PDF स्कॅनची तपासणी आवश्यक असल्याने नाव बदलण्याची विनंती प्रशासकाच्या पुनरावलोकनासाठी पाठवली आहे." },
    ur: { approved: "آپ کے شناختی کارڈ پر درج نام کی تصدیق ہوگئی ہے اور آپ کا پروفائل اپ ڈیٹ کردیا گیا ہے۔", review: "PDF اسکین کی جانچ ضروری ہے، اس لیے نام کی تبدیلی کی درخواست منتظم کے جائزے کے لیے بھیج دی گئی ہے۔" },
    ta: { approved: "உங்கள் அடையாள ஆவணத்தில் உள்ள பெயர் சரிபார்க்கப்பட்டு உங்கள் சுயவிவரம் புதுப்பிக்கப்பட்டது.", review: "PDF ஸ்கேன் சரிபார்க்கப்பட வேண்டியதால், உங்கள் பெயர் மாற்றக் கோரிக்கை நிர்வாகி மதிப்பாய்வுக்கு அனுப்பப்பட்டது." },
    te: { approved: "మీ గుర్తింపు పత్రంలోని పేరు ధృవీకరించబడింది, మీ ప్రొఫైల్ నవీకరించబడింది.", review: "PDF స్కాన్‌ను పరిశీలించాల్సి ఉన్నందున మీ పేరు మార్పు అభ్యర్థన నిర్వాహకుని సమీక్షకు పంపబడింది." },
    ml: { approved: "നിങ്ങളുടെ തിരിച്ചറിയൽ രേഖയിലെ പേര് പരിശോധിച്ച് ഉറപ്പാക്കി, പ്രൊഫൈൽ അപ്‌ഡേറ്റ് ചെയ്തു.", review: "PDF സ്കാൻ പരിശോധിക്കേണ്ടതിനാൽ പേര് മാറ്റാനുള്ള അപേക്ഷ അഡ്മിനിസ്ട്രേറ്ററുടെ പരിശോധനയ്ക്കായി അയച്ചു." },
    xnr: { approved: "ID कार्ड उप्पर दित्ता नां पक्का होई गेआ, ते तुंदा प्रोफ़ाइल अपडेट होई गेआ।", review: "PDF स्कैन दी जांच लोड़चदी ऐ, इसलेई नां बदलने दी अर्ज़ी प्रशासक दी जांच लेई भेजी गेई ऐ।" },
    phr: { approved: "تہاڈے شناختی کارڈ دا ناں تصدیق تھی گیا اے تے تہاڈا پروفائل اپ ڈیٹ تھی گیا اے۔", review: "PDF سکین دی جانچ لوڑیںدی اے، ایس لئی ناں بدلݨ دی درخواست منتظم دے جائزے کیتے بھیجی گئی اے۔" },
    ks: { approved: "شناختی کارڈس پٮ۪ٹھ ناوٕ تصدیق گژھِ تہٕ تُہٕند پروفایل اپ ڈیٹ گژھِ۔", review: "PDF سکین چھُ جانچنچ ضرورت، تمہِ خاطر ناوٕ بدلٕنۍ درخواست منتظمچ جائزہٕ خٲطرٕ روان کٔرمژ۔" },
    zh: { approved: "身份证上的姓名已通过验证，个人资料也已更新。", review: "由于 PDF 扫描需要进一步验证，你的姓名变更已提交管理员审核。" },
    ja: { approved: "本人確認書類の名前を確認し、プロフィールを更新しました。", review: "PDFの確認が必要なため、名前の変更を管理者の審査に提出しました。" },
    es: { approved: "El nombre de tu documento de identidad se verificó y tu perfil se actualizó.", review: "El cambio de nombre se envió a revisión administrativa porque es necesario verificar el PDF." },
  };
  return autoVerified ? messages[language].approved : messages[language].review;
}

function nameChangeCancelledReply(language: ChatLanguage) {
  const messages: Record<ChatLanguage, string> = {
    en: "The name update was cancelled. Your profile was not changed.",
    bn: "নাম পরিবর্তন বাতিল করা হয়েছে। আপনার প্রোফাইলে কোনো পরিবর্তন করা হয়নি।",
    pa: "ਨਾਮ ਬਦਲਣ ਦੀ ਕਾਰਵਾਈ ਰੱਦ ਕਰ ਦਿੱਤੀ ਗਈ ਹੈ। ਤੁਹਾਡੀ ਪ੍ਰੋਫ਼ਾਈਲ ਵਿੱਚ ਕੋਈ ਤਬਦੀਲੀ ਨਹੀਂ ਕੀਤੀ ਗਈ।",
    hi: "नाम बदलने की प्रक्रिया रद्द कर दी गई है। आपकी प्रोफ़ाइल में कोई बदलाव नहीं किया गया।",
    mr: "नाव बदलण्याची प्रक्रिया रद्द केली आहे. तुमच्या प्रोफाइलमध्ये कोणताही बदल केलेला नाही.",
    ur: "نام کی تبدیلی منسوخ کردی گئی ہے۔ آپ کے پروفائل میں کوئی تبدیلی نہیں کی گئی۔",
    ta: "பெயர் மாற்றம் ரத்து செய்யப்பட்டது. உங்கள் சுயவிவரத்தில் எந்த மாற்றமும் செய்யப்படவில்லை.",
    te: "పేరు మార్పు రద్దు చేయబడింది. మీ ప్రొఫైల్‌లో ఎలాంటి మార్పు చేయలేదు.",
    ml: "പേര് മാറ്റം റദ്ദാക്കി. നിങ്ങളുടെ പ്രൊഫൈലിൽ മാറ്റമൊന്നും വരുത്തിയിട്ടില്ല.",
    xnr: "नां बदलने दा कम्म रद्द करी दित्ता। तुंदे प्रोफ़ाइल च कोई बदलाव नेईं कीता गेआ।",
    phr: "ناں بدلݨ دا کم منسوخ تھی گیا اے۔ تہاڈے پروفائل وچ کوئی تبدیلی نئیں کیتی گئی۔",
    ks: "ناوٕ بدلٕنۍ منسوخ کٔرمژ۔ تُہٕند پروفایلہِ منز کانہہ تبدیلی نہٕ آو۔",
    zh: "姓名变更已取消。你的个人资料没有更改。",
    ja: "名前の変更をキャンセルしました。プロフィールは変更されていません。",
    es: "Se canceló el cambio de nombre. Tu perfil no se modificó.",
  };
  return messages[language];
}

function typingLabel(language: ChatLanguage) {
  const labels: Record<ChatLanguage, string> = {
    en: "Zerg is typing",
    bn: "Zerg লিখছে",
    pa: "Zerg ਲਿਖ ਰਿਹਾ ਹੈ",
    hi: "Zerg लिख रहा है",
    mr: "Zerg लिहित आहे",
    ur: "Zerg لکھ رہا ہے",
    ta: "Zerg தட்டச்சு செய்கிறார்",
    te: "Zerg టైప్ చేస్తున్నారు",
    ml: "Zerg ടൈപ്പ് ചെയ്യുന്നു",
    xnr: "Zerg लिखदा ऐ",
    phr: "Zerg لکھ رہیا اے",
    ks: "Zerg چھُ لیکھان",
    zh: "Zerg 正在输入",
    ja: "Zergが入力中",
    es: "Zerg está escribiendo",
  };
  return labels[language];
}

function detectChatLanguage(text: string, preferred: ChatLanguage): ChatLanguage {
  if (/[\u3040-\u30ff\u31f0-\u31ff]/u.test(text)) return "ja";
  if (/[\u3400-\u4dbf\u4e00-\u9fff]/u.test(text)) return "zh";
  if (/[áéíóúüñ¿¡]/iu.test(text) || /\b(?:hola|gracias|por favor|buenos días|buenas tardes|buenas noches|quiero|necesito|puedo|español)\b/iu.test(text)) return "es";
  let hasLatinText = false;
  for (const character of text) {
    const code = character.codePointAt(0);
    if (code === undefined) continue;
    if (code >= 0x0980 && code <= 0x09ff) return "bn";
    if (code >= 0x0a00 && code <= 0x0a7f) return preferred === "phr" ? "phr" : "pa";
    if (code >= 0x0900 && code <= 0x097f) return preferred === "xnr" ? "xnr" : preferred === "mr" ? "mr" : preferred === "ks" ? "ks" : "hi";
    if (code >= 0x0600 && code <= 0x06ff) return preferred === "phr" ? "phr" : preferred === "ks" ? "ks" : "ur";
    if (code >= 0x0b80 && code <= 0x0bff) return "ta";
    if (code >= 0x0c00 && code <= 0x0c7f) return "te";
    if (code >= 0x0d00 && code <= 0x0d7f) return "ml";
    if ((code >= 0x0041 && code <= 0x005a) || (code >= 0x0061 && code <= 0x007a)) hasLatinText = true;
  }
  return hasLatinText ? "en" : preferred;
}

function FormattedMessage({ text }: { text: string }) {
  const parts: Array<{ type: "text" | "code"; content: string; language?: string }> = [];
  const fence = /```([\w+#.-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let offset = 0;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(text)) !== null) {
    if (match.index > offset) parts.push({ type: "text", content: text.slice(offset, match.index) });
    parts.push({ type: "code", language: match[1] || "code", content: match[2].replace(/\r?\n$/, "") });
    offset = fence.lastIndex;
  }
  if (offset < text.length) parts.push({ type: "text", content: text.slice(offset) });
  return <>{parts.map((part, index) => part.type === "code"
    ? <div className="zerg-code-block" key={index}><small>{part.language}</small><pre><code>{part.content}</code></pre></div>
    : <span key={index}>{part.content}</span>)}</>;
}

function TypingMessage({ text, animate }: { text: string; animate: boolean }) {
  const characters = useMemo(() => Array.from(text), [text]);
  const [visibleCount, setVisibleCount] = useState(animate ? 0 : characters.length);
  useEffect(() => {
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setVisibleCount(characters.length); return; }
    setVisibleCount(0);
    let count = 0;
    let timer = 0;
    const type = () => {
      count = Math.min(characters.length, count + Math.max(1, Math.ceil(characters.length / 140)));
      setVisibleCount(count);
      if (count < characters.length) timer = window.setTimeout(type, 15);
    };
    timer = window.setTimeout(type, 110);
    return () => window.clearTimeout(timer);
  }, [animate, characters.length]);
  const isTyping = animate && visibleCount < characters.length;
  return <><div className="zerg-visible-message" aria-hidden="true">{isTyping ? <>{characters.slice(0, visibleCount).join("")}<i className="zerg-typing-caret" /></> : <FormattedMessage text={text} />}</div><span className="zerg-sr-only">{text}</span></>;
}

export function AssistantChatWidget({ userName }: { userName: string }) {
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typingMessageId, setTypingMessageId] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [dashboardAction, setDashboardAction] = useState<DashboardAction | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chatLanguage, setChatLanguage] = useState<ChatLanguage>("en");
  const [languageMode, setLanguageMode] = useState<LanguageMode>("auto");
  const [speakReplies, setSpeakReplies] = useState(true);
  const speakRepliesRef = useRef(true);
  const [isListening, setIsListening] = useState(false);
  const [speechStatus, setSpeechStatus] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const identityInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<VoiceRecognition | null>(null);
  const speechRequestRef = useRef(0);
  const greetingIdRef = useRef("");
  const [analysisToken, setAnalysisToken] = useState("");
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoStatus, setPhotoStatus] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [identityDocument, setIdentityDocument] = useState<File | null>(null);
  const [nameScan, setNameScan] = useState<NameScan | null>(null);
  const [identityStatus, setIdentityStatus] = useState("");
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityPdfPassword, setIdentityPdfPassword] = useState("");
  const [identityPasswordRequired, setIdentityPasswordRequired] = useState(false);
  const greetingSpoken = useRef(false);
  const clearEpoch = useRef(0);

  useEffect(() => {
    const browserLanguage = navigator.language.split("-")[0].toLowerCase();
    const supportedLanguage = CHAT_LANGUAGES.find((language) => language.code === browserLanguage);
    if (supportedLanguage) setChatLanguage(supportedLanguage.code);
  }, []);

  useEffect(() => {
    let active = true;
    const epoch = clearEpoch.current;
    const showGreeting = () => {
      const greeting: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content: greetingFor(userName, chatLanguage) };
      greetingIdRef.current = greeting.id!;
      setTypingMessageId(greeting.id!);
      setMessages([greeting]);
    };
    void fetch("/api/chat", { cache: "no-store" }).then((response) => response.json()).then((result) => {
      if (!active || epoch !== clearEpoch.current) return;
      const conversation = result.conversation;
      if (conversation) {
        greetingIdRef.current = "";
        setConversationId(conversation.id);
        setMessages(conversation.messages.map((message: ChatMessage) => ({ role: message.role === "user" ? "user" : "assistant", content: message.content })));
      } else showGreeting();
    }).catch(() => { if (active && epoch === clearEpoch.current) showGreeting(); });
    return () => { active = false; };
  }, [userName]);

  useEffect(() => {
    const greetingId = greetingIdRef.current;
    if (greetingId) setMessages((current) => current.map((message) => message.id === greetingId ? { ...message, content: greetingFor(userName, chatLanguage) } : message));
  }, [chatLanguage, messages.length, userName]);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [messages, matches, dashboardAction, open]);

  useEffect(() => {
    speakRepliesRef.current = speakReplies;
    if (speakReplies) return;
    cancelSpeech();
    setSpeechStatus("");
  }, [speakReplies]);

  useEffect(() => {
    if (open) return;
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setIsListening(false);
    cancelSpeech();
  }, [open]);

  useEffect(() => () => {
    recognitionRef.current?.stop();
    cancelSpeech();
  }, []);

  function cancelSpeech() {
    speechRequestRef.current += 1;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  function speakText(text: string, language: ChatLanguage) {
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setSpeechStatus("Speech playback is not supported by this browser.");
      return;
    }
    if (!speakRepliesRef.current) return;
    const languageOption = CHAT_LANGUAGES.find((entry) => entry.code === language) || CHAT_LANGUAGES[0];
    const synthesis = window.speechSynthesis;
    cancelSpeech();
    const requestId = speechRequestRef.current;
    const startSpeaking = () => {
      if (requestId !== speechRequestRef.current || !speakRepliesRef.current) return;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = languageOption.locale;
      const voices = synthesis.getVoices();
      const voice = voices.find((entry) => entry.lang.toLowerCase() === languageOption.locale.toLowerCase())
        || voices.find((entry) => entry.lang.toLowerCase().split("-")[0] === language);
      if (!voice) {
        setSpeechStatus(`No matching ${languageOption.label} speech voice is available here. This reply will remain text-only until an exact-language voice is configured.`);
        return;
      }
      utterance.voice = voice;
      setSpeechStatus(`Speaking in ${languageOption.label}.`);
      utterance.onend = () => { if (requestId === speechRequestRef.current) setSpeechStatus(""); };
      utterance.onerror = () => { if (requestId === speechRequestRef.current) setSpeechStatus("The browser could not play this reply aloud."); };
      synthesis.speak(utterance);
    };
    if (synthesis.getVoices().length) {
      startSpeaking();
      return;
    }
    setSpeechStatus(`Loading ${languageOption.label} voice…`);
    let timeout = 0;
    const onVoicesChanged = () => {
      window.clearTimeout(timeout);
      synthesis.removeEventListener("voiceschanged", onVoicesChanged);
      startSpeaking();
    };
    synthesis.addEventListener("voiceschanged", onVoicesChanged, { once: true });
    timeout = window.setTimeout(() => {
      synthesis.removeEventListener("voiceschanged", onVoicesChanged);
      startSpeaking();
    }, 1200);
  }

  function addAssistantMessage(content: string, shouldSpeak = true, language = chatLanguage, imageDataUrl?: string) {
    const assistantMessage: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content, ...(imageDataUrl ? { imageDataUrl } : {}) };
    setTypingMessageId(assistantMessage.id!);
    setMessages((current) => [...current, assistantMessage]);
    if (shouldSpeak && speakRepliesRef.current) speakText(content, language);
  }

  function toggleVoiceInput() {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setIsListening(false);
      setSpeechStatus("Voice input stopped.");
      return;
    }
    const speechWindow = window as Window & { SpeechRecognition?: VoiceRecognitionConstructor; webkitSpeechRecognition?: VoiceRecognitionConstructor };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setSpeechStatus("Voice input is not supported by this browser. You can still type in the selected language.");
      return;
    }
    const languageOption = CHAT_LANGUAGES.find((entry) => entry.code === chatLanguage) || CHAT_LANGUAGES[0];
    const recognition = new Recognition();
    recognition.lang = languageOption.locale;
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript.trim();
      if (transcript) {
        setDraft((current) => [current.trim(), transcript].filter(Boolean).join(" "));
        setSpeechStatus("Voice captured. Review your text before sending.");
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
      setSpeechStatus("Voice input failed. Check microphone permission and try again.");
    };
    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    setIsListening(true);
    setSpeechStatus(`Listening in ${languageOption.label}…`);
    try {
      recognition.start();
    } catch (caught) {
      recognitionRef.current = null;
      setIsListening(false);
      setSpeechStatus(caught instanceof Error ? caught.message : "Voice input could not start.");
    }
  }

  function changeLanguage(value: string) {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setIsListening(false);
    cancelSpeech();
    setSpeechStatus("");
    if (value === "auto") {
      setLanguageMode("auto");
      return;
    }
    const selected = CHAT_LANGUAGES.find((language) => language.code === value);
    if (!selected) return;
    setLanguageMode(selected.code);
    setChatLanguage(selected.code);
    if (speakRepliesRef.current) speakText(greetingFor(userName, selected.code), selected.code);
  }

  function toggleSpokenReplies() {
    const enabled = !speakRepliesRef.current;
    speakRepliesRef.current = enabled;
    setSpeakReplies(enabled);
    if (enabled) speakText(greetingFor(userName, chatLanguage), chatLanguage);
  }

  async function scanIdentityDocument(file: File, password = "") {
    setIdentityBusy(true);
    setIdentityStatus("Scanning your PDF for the printed name…");
    setNameScan(null);
    setIdentityPasswordRequired(false);
    try {
      const form = new FormData();
      form.set("identityDocument", file, file.name);
      if (password) form.set("documentPassword", password);
      const response = await fetch("/api/profile/name-change/scan", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The PDF could not be scanned.");
      const recognizedName = typeof result.recognizedName === "string" ? result.recognizedName.trim() : "";
      if (recognizedName) {
        setNameScan({
          recognizedName,
          confidence: typeof result.confidence === "number" ? result.confidence : 0,
          status: result.status === "READ" ? "READ" : "NEEDS_REVIEW",
        });
        setIdentityStatus(`${result.message || "Name read from PDF."} Review it, then confirm to submit the name change.`);
        addAssistantMessage(nameScanReviewMessage(recognizedName, chatLanguage), false);
      } else {
        const message = String(result.message || "I could not read a name from this PDF.");
        setIdentityStatus(/my profile/i.test(message) ? message : `${message} Use My Profile to submit the document for administrator review.`);
        setIdentityPasswordRequired(/pdf password|password-protected/i.test(message));
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "The PDF could not be scanned.";
      setIdentityStatus(message);
      setIdentityPasswordRequired(/pdf password|password-protected/i.test(message));
    } finally {
      setIdentityBusy(false);
    }
  }

  function clearIdentityDocument(message = "") {
    setIdentityDocument(null);
    setNameScan(null);
    setIdentityPdfPassword("");
    setIdentityPasswordRequired(false);
    setIdentityStatus(message);
  }

  async function confirmNameChange(language = chatLanguage) {
    if (!identityDocument || !nameScan || identityBusy) return;
    setIdentityBusy(true);
    setIdentityStatus("Submitting the confirmed name change securely…");
    try {
      const form = new FormData();
      form.set("proposedName", nameScan.recognizedName);
      form.set("confirmedOcrName", nameScan.recognizedName);
      form.set("identityDocument", identityDocument, identityDocument.name);
      if (identityPdfPassword) form.set("documentPassword", identityPdfPassword);
      const response = await fetch("/api/profile/name-change", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The name change could not be submitted.");
      const reply = nameChangeReply(language, Boolean(result.autoVerified));
      setIdentityStatus("");
      setIdentityDocument(null);
      setNameScan(null);
      setIdentityPdfPassword("");
      setIdentityPasswordRequired(false);
      addAssistantMessage(reply, true, language);
      if (result.autoVerified) {
        window.dispatchEvent(new Event("foundly:local-profile-updated"));
        try {
          const channel = new BroadcastChannel("foundly-profile-sync");
          channel.postMessage({ type: "profile-updated" });
          channel.close();
        } catch { /* The same-tab profile update event remains available. */ }
      }
    } catch (caught) {
      setIdentityStatus(caught instanceof Error ? caught.message : "The name change could not be submitted.");
    } finally {
      setIdentityBusy(false);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy || identityBusy) return;
    const automaticLanguage = languageMode === "auto";
    const responseLanguage = automaticLanguage ? detectChatLanguage(text, chatLanguage) : languageMode;
    if (responseLanguage !== chatLanguage) setChatLanguage(responseLanguage);
    setDraft(""); setError(""); setMatches([]); setDashboardAction(null); setBusy(true);
    setMessages((current) => [...current, { role: "user", content: text }]);
    if (identityDocument && nameScan && /^(yes|y|confirm|confirmed|update my name|go ahead|submit|हाँ|हां|हो|होय|ਹਾਂ|ਹਾਂ ਜੀ|হ্যাঁ|জি হ্যাঁ|ہاں|جی ہاں|ஆம்|ஆமாம்|అవును|അതെ)[.!?।؟،\s]*$/iu.test(text)) {
      setBusy(false);
      await confirmNameChange(responseLanguage);
      return;
    }
    if (identityDocument && /^(no|cancel|never mind|stop|नहीं|रद्द|नाही|ਰੱਦ ਕਰੋ|ਨਹੀਂ|না|বাতিল|نہیں|منسوخ کریں|இல்லை|ரத்து செய்|కాదు|రద్దు చేయి|ഇല്ല|റദ്ദാക്കുക)[.!?।؟،\s]*$/iu.test(text)) {
      setBusy(false);
      clearIdentityDocument();
      addAssistantMessage(nameChangeCancelledReply(responseLanguage), true, responseLanguage);
      return;
    }
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: conversationId || undefined, message: text, analysisToken: analysisToken || undefined, language: automaticLanguage ? "auto" : responseLanguage }),
      });
      const result = await response.json();
      if (result.conversationId) setConversationId(result.conversationId);
      if (!response.ok) throw new Error(result.error || "Zerg could not send a reply.");
      if (result.dashboardAction === "OPEN_FOUND_NEARBY" || result.dashboardAction === "OPEN_CLAIMS") setDashboardAction(result.dashboardAction);
      if (result.profileUpdated) {
        window.dispatchEvent(new Event("foundly:local-profile-updated"));
        try {
          const channel = new BroadcastChannel("foundly-profile-sync");
          channel.postMessage({ type: "profile-updated" });
          channel.close();
        } catch { /* The same-tab profile update event remains available. */ }
      }
      addAssistantMessage(result.reply, true, responseLanguage, typeof result.generatedImageDataUrl === "string" ? result.generatedImageDataUrl : undefined);
      setMatches(result.matches || []);
      if (result.analysisTokenAttached) { setAnalysisToken(""); setPhotoPreview(""); setPhotoStatus("Photo scan attached to your report conversation."); }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reach Zerg.");
    } finally { setBusy(false); }
  }

  async function clearChat() {
    clearEpoch.current += 1;
    setError(""); setMatches([]); setDashboardAction(null); setConversationId(""); setDraft("");
    setAnalysisToken(""); setPhotoPreview(""); setPhotoStatus("");
    const greeting: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content: greetingFor(userName, chatLanguage) };
    greetingIdRef.current = greeting.id!;
    setTypingMessageId(greeting.id!); setMessages([greeting]);
    const response = await fetch("/api/chat", { method: "DELETE" }).catch(() => null);
    if (!response?.ok) setError("Chat was cleared on screen, but saved history could not be cleared from your account.");
  }

  async function attachPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) { setPhotoStatus("Choose a JPG, PNG, or WebP photo under 8 MB."); return; }
    setPhotoBusy(true); setPhotoStatus("Scanning and masking the photo…"); setError("");
    try {
      const form = new FormData(); form.set("image", file);
      const response = await fetch("/api/analyze-image", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Photo scan failed.");
      setAnalysisToken(result.analysisToken);
      setPhotoPreview(result.maskedImageDataUrl);
      setPhotoStatus(`Groq scan ready: ${result.analysis.category}. Sensitive text is masked.`);
    } catch (caught) {
      setPhotoStatus(caught instanceof Error ? caught.message : "Photo scan failed.");
    } finally { setPhotoBusy(false); }
  }

  async function attachIdentityDocument(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.type !== "application/pdf" || file.size > 8 * 1024 * 1024) {
      clearIdentityDocument("Choose a PDF identity document under 8 MB.");
      return;
    }
    setIdentityDocument(file);
    setNameScan(null);
    setIdentityPdfPassword("");
    setIdentityStatus("");
    await scanIdentityDocument(file);
  }

  return <div className="zerg-widget">
    {open && <section className="zerg-panel" aria-label="Zerg virtual assistant">
      <header className="zerg-head"><span className="zerg-avatar"><Bot size={19} /></span><div><strong>Zerg</strong><small><i /> Your Foundly assistant</small></div><button className="icon-button" onClick={() => void clearChat()} disabled={busy} aria-label="Clear chat history" title="Clear chat"><Trash2 size={15} /></button><button className="icon-button" onClick={() => setOpen(false)} aria-label="Minimize assistant"><ChevronDown size={17} /></button><button className="icon-button" onClick={() => setOpen(false)} aria-label="Close assistant"><X size={16} /></button></header>
      <div className="zerg-message-list" ref={listRef} aria-live="polite">{messages.map((message, index) => <div className={`zerg-message ${message.role}`} key={message.id || index}><span>{message.role === "assistant" ? <Bot size={13} /> : "You"}</span><div className="zerg-message-body"><div className="zerg-message-content">{message.role === "assistant" ? <TypingMessage text={message.content} animate={message.id === typingMessageId} /> : message.content}</div>{message.imageDataUrl && <a className="zerg-generated-image" href={message.imageDataUrl} download="zerg-generated-image.png"><img src={message.imageDataUrl} alt="Image generated by Zerg" /><span>Download image</span></a>}</div></div>)}{matches.length > 0 && <div className="zerg-matches">{matches.map((match) => <article key={match.id}><small>{match.type} · {match.category}</small><strong>{match.title}</strong>{match.hasApprovedClaim ? <small className="zerg-claim-status is-claimed">CLAIMED</small> : match.status === "CLAIM_PENDING" ? <small className="zerg-claim-status is-pending">CLAIM PENDING</small> : null}<time>{formatISTDate(match.createdAt)}</time></article>)}</div>}{dashboardAction && <button className="button button-light small-action" type="button" onClick={() => { const action = dashboardAction; setDashboardAction(null); window.dispatchEvent(new CustomEvent("foundly:dashboard-action", { detail: { action } })); }}>{dashboardAction === "OPEN_FOUND_NEARBY" ? "Open Found nearby" : "Open Claims"}</button>}{busy && <div className="zerg-thinking" role="status"><span>{typingLabel(chatLanguage)}</span><span className="zerg-thinking-dots" aria-hidden="true"><i /><i /><i /></span></div>}</div>
      {error && <p className="zerg-error" role="alert">{error}</p>}
      {photoStatus && <div className="zerg-photo-status">{photoPreview && <img src={photoPreview} alt="Privacy-masked item photo ready for the report" />}<span>{photoStatus}</span>{analysisToken && <button type="button" onClick={() => { setAnalysisToken(""); setPhotoPreview(""); setPhotoStatus("Photo removed from this conversation."); }}>Remove</button>}</div>}
      {identityStatus && <div className="zerg-document-status" role="status">{nameScan && <strong>Name read from PDF: {nameScan.recognizedName} · {Math.round(nameScan.confidence * 100)}% confidence</strong>}<span>{identityStatus}</span>{identityPasswordRequired && identityDocument && <div className="zerg-document-password"><input type="password" autoComplete="off" value={identityPdfPassword} onChange={(event) => setIdentityPdfPassword(event.target.value)} placeholder="PDF password, if required" aria-label="PDF password" /><button className="button button-light small-action" type="button" disabled={identityBusy || !identityPdfPassword} onClick={() => void scanIdentityDocument(identityDocument, identityPdfPassword)}>{identityBusy ? "Scanning…" : "Scan PDF"}</button></div>}<div className="zerg-document-actions">{identityDocument && nameScan && <button className="button button-primary small-action" type="button" disabled={identityBusy} onClick={() => void confirmNameChange()}>{identityBusy ? "Submitting…" : "Confirm & update name"}</button>}{identityDocument && !identityBusy && <button className="button button-light small-action" type="button" onClick={() => { clearIdentityDocument(); addAssistantMessage(nameChangeCancelledReply(chatLanguage), true, chatLanguage); }}>Cancel</button>}</div></div>}
      <div className="zerg-language-tools"><label className="zerg-language-select"><Languages size={14} /><select aria-label="Zerg response language" value={languageMode} onChange={(event) => changeLanguage(event.target.value)}><option value="auto">Auto · match your message</option>{CHAT_LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.label}</option>)}</select></label><button className={`zerg-voice-toggle ${speakReplies ? "enabled" : ""}`} type="button" aria-pressed={speakReplies} aria-label={speakReplies ? "Turn off spoken replies" : "Turn on spoken replies"} title={speakReplies ? "Spoken replies are on" : "Spoken replies are off"} onClick={toggleSpokenReplies}>{speakReplies ? <Volume2 size={15} /> : <VolumeX size={15} />}</button></div>
      {speechStatus && <div className="zerg-speech-status" role="status" aria-live="polite">{speechStatus}</div>}
      <form className="zerg-input-row" onSubmit={send}><input ref={photoInputRef} className="zerg-photo-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void attachPhoto(event)} /><input ref={identityInputRef} className="zerg-photo-input" type="file" accept="application/pdf,.pdf" onChange={(event) => void attachIdentityDocument(event)} /><button className="zerg-attach-button" type="button" onClick={() => photoInputRef.current?.click()} disabled={photoBusy || identityBusy} aria-label="Attach and scan item photo" title="Scan item photo">{photoBusy ? <LoaderCircle className="spin" size={15} /> : <ImagePlus size={15} />}</button><button className="zerg-attach-button" type="button" onClick={() => identityInputRef.current?.click()} disabled={identityBusy} aria-label="Upload PDF to scan your profile name" title="Upload ID PDF for name update">{identityBusy ? <LoaderCircle className="spin" size={15} /> : <FileText size={15} />}</button><button className={`zerg-attach-button ${isListening ? "is-listening" : ""}`} type="button" onClick={toggleVoiceInput} disabled={busy || identityBusy} aria-pressed={isListening} aria-label={isListening ? "Stop voice input" : `Speak in ${CHAT_LANGUAGES.find((language) => language.code === chatLanguage)?.label || "selected language"}`} title={isListening ? "Stop listening" : "Speak your message"}>{isListening ? <MicOff size={15} /> : <Mic size={15} />}</button><input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={8000} placeholder="Ask or describe what happened…" aria-label="Message Zerg" /><button className="button button-primary" disabled={busy || identityBusy || !draft.trim()} aria-label="Send message"><Send size={14} /></button></form>
      <div className="zerg-foot"><Sparkles size={11} /> Enter ownership proof only in the secure claim form · never share passwords or OTPs</div>
    </section>}
    <button className={`zerg-launch ${open ? "is-open" : ""}`} onClick={() => { const nextOpen = !open; setOpen(nextOpen); if (nextOpen && !greetingSpoken.current) { greetingSpoken.current = true; if (speakRepliesRef.current) speakText(greetingFor(userName, chatLanguage), chatLanguage); } }} aria-expanded={open} aria-label={open ? "Close Zerg assistant" : "Open Zerg assistant"}><Bot size={20} /><span>{open ? "Close Zerg" : "Ask Zerg"}</span><i /></button>
  </div>;
}
