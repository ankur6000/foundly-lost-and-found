import { formatISTDateTime, getISTHour } from "@/lib/time-format";

/** Small offline answers used when the configured language-model service is unavailable. */
function offlineAssistantReplyText(message: string, name = "there", language = "en") {
  const text = message.toLowerCase().trim();
  const firstName = name.trim().split(/\s+/)[0] || "there";

  if (/\b(hello|hi|hey|good morning|good afternoon|good evening)\b/.test(text)) {
    const hour = getISTHour();
    const greeting = hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
    return `${greeting}, ${firstName}. I'm Zerg, your Foundly assistant. How may I help?`;
  }

  if (/\b(world war|wwi|wwii|world war i|world war ii)\b/.test(text)) {
    if (/\b(why|cause|causes|start|started|begin|began)\b/.test(text) && /\b(world war i|wwi|first world war)\b/.test(text)) {
      return "World War I began in 1914 after the assassination of Archduke Franz Ferdinand. Long-running tensions, military alliances, nationalism, and imperial competition helped turn the crisis into a wider war. It ended in 1918.";
    }
    if (/\b(why|cause|causes|start|started|begin|began)\b/.test(text) && /\b(world war ii|wwii|second world war)\b/.test(text)) {
      return "World War II began in Europe in 1939 when Nazi Germany invaded Poland. The invasion followed years of expansion and conflict, and Britain and France declared war on Germany. The war ended in 1945.";
    }
    return "World War I lasted from 1914 to 1918. World War II lasted from 1939 to 1945. They were separate global conflicts involving many countries; tell me which one you want to explore.";
  }

  const arithmetic = text.replace(/[,$?]/g, "").match(/(-?\d+(?:\.\d+)?)\s*([+*/×x÷-])\s*(-?\d+(?:\.\d+)?)\s*$/i);
  if (arithmetic) {
    const left = Number(arithmetic[1]);
    const right = Number(arithmetic[3]);
    const operator = arithmetic[2];
    const answer = operator === "+" ? left + right : operator === "-" ? left - right : operator === "/" || operator === "÷" ? right === 0 ? NaN : left / right : left * right;
    return Number.isFinite(answer) ? `${left} ${operator} ${right} = ${Number(answer.toPrecision(10))}.` : "Division by zero is undefined.";
  }

  const offlineReplies: Record<string, string> = {
    bn: "দুঃখিত, Zerg-এর AI সহায়তা এখন অফলাইনে আছে। আপনি বাংলায় লিখতে বা বলতে পারেন। হারানো/পাওয়া জিনিসের রিপোর্ট, দাবি, প্রোফাইল বা কুরিয়ার সহায়তার জন্য পরে আবার চেষ্টা করুন; জরুরি হলে ড্যাশবোর্ডের সংশ্লিষ্ট বিভাগ খুলুন।",
    pa: "ਮਾਫ਼ ਕਰਨਾ, Zerg ਦੀ AI ਸਹਾਇਤਾ ਇਸ ਵੇਲੇ ਔਫਲਾਈਨ ਹੈ। ਤੁਸੀਂ ਪੰਜਾਬੀ ਵਿੱਚ ਲਿਖ ਜਾਂ ਬੋਲ ਸਕਦੇ ਹੋ। ਗੁੰਮ/ਮਿਲੀ ਚੀਜ਼ਾਂ ਦੀ ਰਿਪੋਰਟ, ਦਾਅਵੇ, ਪ੍ਰੋਫ਼ਾਈਲ ਜਾਂ ਕੋਰੀਅਰ ਮਦਦ ਲਈ ਬਾਅਦ ਵਿੱਚ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ; ਜ਼ਰੂਰੀ ਮਦਦ ਲਈ ਡੈਸ਼ਬੋਰਡ ਖੋਲ੍ਹੋ।",
    hi: "क्षमा करें, Zerg की AI सहायता अभी ऑफ़लाइन है। आप हिंदी में लिख या बोल सकते हैं। खोई/मिली वस्तु की रिपोर्ट, दावा, प्रोफ़ाइल या कूरियर सहायता के लिए बाद में फिर कोशिश करें; तुरंत मदद के लिए डैशबोर्ड का संबंधित अनुभाग खोलें।",
    mr: "क्षमस्व, Zerg ची AI मदत सध्या ऑफलाइन आहे. तुम्ही मराठीत लिहू किंवा बोलू शकता. हरवलेल्या/सापडलेल्या वस्तूचा अहवाल, दावा, प्रोफाइल किंवा कुरिअर मदतीसाठी नंतर पुन्हा प्रयत्न करा; तातडीच्या मदतीसाठी डॅशबोर्डमधील संबंधित विभाग उघडा.",
    ur: "معذرت، Zerg کی AI مدد اس وقت آف لائن ہے۔ آپ اردو میں لکھ یا بول سکتے ہیں۔ گمشدہ/ملی ہوئی چیز کی رپورٹ، دعوے، پروفائل یا کوریئر کی مدد کے لیے بعد میں دوبارہ کوشش کریں؛ فوری مدد کے لیے ڈیش بورڈ کا متعلقہ حصہ کھولیں۔",
    ta: "மன்னிக்கவும், Zerg-ன் AI உதவி இப்போது இணையத்தில் இல்லை. நீங்கள் தமிழில் எழுதலாம் அல்லது பேசலாம். தொலைந்த/கிடைத்த பொருள் அறிக்கை, கோரிக்கை, சுயவிவரம் அல்லது கூரியர் உதவிக்கு பின்னர் மீண்டும் முயற்சிக்கவும்; உடனடி உதவிக்கு டாஷ்போர்டின் தொடர்புடைய பகுதியைத் திறக்கவும்.",
    te: "క్షమించండి, Zerg AI సహాయం ప్రస్తుతం ఆఫ్‌లైన్‌లో ఉంది. మీరు తెలుగులో టైప్ చేయవచ్చు లేదా మాట్లాడవచ్చు. పోయిన/దొరికిన వస్తువు నివేదిక, క్లెయిమ్, ప్రొఫైల్ లేదా కొరియర్ సహాయం కోసం తర్వాత మళ్లీ ప్రయత్నించండి; తక్షణ సహాయం కోసం డాష్‌బోర్డ్‌లోని సంబంధిత విభాగాన్ని తెరవండి.",
    ml: "ക്ഷമിക്കണം, Zerg-ന്റെ AI സഹായം ഇപ്പോൾ ഓഫ്‌ലൈനിലാണ്. നിങ്ങൾക്ക് മലയാളത്തിൽ എഴുതുകയോ സംസാരിക്കുകയോ ചെയ്യാം. നഷ്ടപ്പെട്ട/കിട്ടിയ വസ്തുവിന്റെ റിപ്പോർട്ട്, ക്ലെയിം, പ്രൊഫൈൽ അല്ലെങ്കിൽ കൊറിയർ സഹായത്തിന് പിന്നീട് വീണ്ടും ശ്രമിക്കുക; ഉടൻ സഹായത്തിന് ഡാഷ്ബോർഡിലെ ബന്ധപ്പെട്ട വിഭാഗം തുറക്കുക.",
    xnr: "माफ करना, Zerg दी AI मदद इस्स वक्त ऑफलाइन ऐ। तुसां पहाड़ी (कांगड़ी) च लिखी सकदे ओ। रिपोर्ट, क्लेम, प्रोफ़ाइल या कूरियर मदद लेई बाद च फेर कोशिश करो।",
    phr: "معاف کرنا، Zerg دی AI مدد ایس ویلے آف لائن اے۔ تساں پوٹھوہاری پہاڑی وچ لکھ یا بول سکدے او۔ رپورٹ، کلیم، پروفائل یا کورئیر مدد کیتے بعد وچ فیر کوشش کرو۔",
    ks: "معاف کٔرِو، Zerg ہُند AI مدد چھُ وُن آف لاین۔ تُہۍ کٲشُر منز لیکھِتھ یا وُچھِتھ ہٮ۪کِو۔ رپورٹ، کلیم، پروفایل یا کورئیر مدد خٲطرٕ وٲنسہٕ دوبارٕ کوشش کٔرِو۔",
  };
  if (offlineReplies[language]) return offlineReplies[language];

  if (/\b(claim|owner|ownership|verify|verification)\b/.test(text) && /\b(status|progress|pending|approved|submitted|my)\b/.test(text)) return "Open Claims in your dashboard to review the status of claims you submitted. For help filing a new claim, open Found nearby and choose Claim this item. Never send ownership proof, face photos, or verification codes in chat.";
  if (/\b(claim|owner|ownership|verify|verification)\b/.test(text)) return "To claim a found item, open Found nearby and choose Claim this item. Select one of your own open lost reports, then enter a distinctive private ownership detail only in the secure claim form. Complete the email and live-face checks and review courier consent; the finder decides whether to approve. Never send ownership proof, face photos, or verification codes in chat.";
  if (/\b(report|lost|found|item)\b/.test(text)) return "To report a lost item, choose Report an item in your dashboard. Add its name, category, description, approximate date, and location, then attach a photo and review before submitting. Keep serial numbers and private ownership clues out of the public description.";
  if (/\b(match|matching|search|find)\b/.test(text)) return "Open Possible matches or Latest community reports in your dashboard. A search is more useful with the item's type, color, brand, location, and approximate date.";
  if (/\b(address|location|map|gps|coordinate)\b/.test(text)) return "In Profile settings, allow location access to suggest your current address and map coordinates. Review the values before saving; you can also enter an address manually.";
  if (/\b(profile|phone|name|account|password|sign.?in|login)\b/.test(text)) return "Use Profile settings to update your contact details. Password changes and account recovery are in the account controls. Never share your password or one-time code in chat.";
  if (/\b(courier|delivery|pickup|tracking|dispatch)\b/.test(text)) return "Open Courier tracking in your dashboard to review shipment updates. A shipment is marked as dispatched only after a carrier confirms the booking.";
  if (/\b(complaint|support|admin|message|email|notification)\b/.test(text)) return "Open Complaints in your dashboard to file and track an issue, Messages to contact Foundly support, and Notifications to review account updates. Include what happened and the outcome you need, but never share passwords or one-time codes.";
  if (/\b(today'?s date|what date|current date|what time)\b/.test(text)) return `The current date and time is ${formatISTDateTime(new Date())} IST.`;

  return `I'm Zerg, ${firstName}. I can answer common questions and help with Foundly reports, matches, claims, profile settings, messages, and courier tracking. What would you like to know?`;
}

export function offlineAssistantReply(message: string, name = "there", language = "en") {
  const text = message.toLowerCase();
  const reply = offlineAssistantReplyText(message, name, language);
  const seriousOrPrivate = /\b(grief|death|died|abuse|danger|safety|medical|health|suicid|injur|password|otp|one-time code|identity|security|account|complaint)\b/.test(text);

  if (/\b(thank you|thanks|thx)\b/.test(text) && !seriousOrPrivate) return "You're welcome! I'm glad I could help. 😊";
  if (/\b(hello|hi|hey|good morning|good afternoon|good evening)\b/.test(text)) return `${reply} 👋`;
  if (/\b(frustrated|upset|worried|confused|stressed|anxious|sad|scared|overwhelmed|not working|doesn't work|failed|error)\b/.test(text)) {
    return `I'm sorry you're dealing with that. ${reply}${seriousOrPrivate ? "" : " 🛠️"}`;
  }
  if (seriousOrPrivate) return reply;
  if (/\b(search|find|match|matching)\b/.test(text)) return `${reply} 🔎`;
  if (/\b(report|lost|found|item)\b/.test(text)) return `${reply} 📝`;
  if (/\b(courier|delivery|pickup|tracking|dispatch)\b/.test(text)) return `${reply} 🚚`;
  return reply;
}

export function offlineMessageDraft(subject: string, context: string, tone: "warm" | "formal" | "concise" = "warm") {
  const topic = subject.trim() || "Foundly support request";
  const subjectText = topic.toLowerCase();
  const contextText = context.toLowerCase();
  const signals = `${subjectText} ${contextText}`;
  const greeting = tone === "formal" ? "Dear Foundly member," : "Hello,";
  let opening: string;
  let nextStep: string;

  if (/password|reset|sign.?in|login|security/.test(subjectText)) {
    opening = `Thank you for contacting Foundly about ${topic.toLowerCase()}. Account security is important to us, and we can help you review the next steps.`;
    nextStep = "For a password reset, use the Forgot password link on the Foundly sign-in page. Please do not email your password or one-time verification code.";
  } else if (/name change|change name|profile|account detail/.test(subjectText)) {
    opening = `Thank you for your message about ${topic.toLowerCase()}. We can review the requested profile update and the information attached to your account.`;
    nextStep = "Please use the secure profile controls to submit or review the change. If an identity document is requested, upload it through Foundly rather than replying with sensitive document numbers.";
  } else if (/claim|ownership|verification|verify/.test(subjectText)) {
    opening = `Thank you for contacting Foundly about ${topic.toLowerCase()}. Ownership claims are reviewed against the information provided for the item.`;
    nextStep = "Please review your claim in the Foundly dashboard and provide any requested proof through the secure claim form. Keep private ownership details out of public messages.";
  } else if (/courier|delivery|dispatch|pickup|tracking/.test(subjectText)) {
    opening = `Thank you for contacting Foundly about ${topic.toLowerCase()}. We can help review the collection or delivery information available for your case.`;
    nextStep = "Please reply with the dispatch or service reference shown in your dashboard and tell us which tracking update you need help with.";
  } else if (/complaint|issue|problem|concern/.test(subjectText)) {
    opening = `Thank you for bringing ${topic.toLowerCase()} to our attention. We understand this needs review and will consider the information you have provided.`;
    nextStep = "Please reply with any relevant service reference and the outcome you would like us to review.";
  } else if (/registration|register|welcome|account created/.test(subjectText)) {
    opening = `Thank you for contacting Foundly about ${topic.toLowerCase()}. We can help clarify your registration and account status.`;
    nextStep = "Please reply with your registration reference and describe what you need help with. Do not include your password or full identity-document number.";
  } else if (/lost|found|item|match|report/.test(subjectText) || /lost|found|item|match|report/.test(signals)) {
    opening = `Thank you for contacting Foundly about ${topic.toLowerCase()}. We can review the item report and look at the details relevant to your request.`;
    nextStep = "Please include the item report or service reference, the approximate date and location, and any detail that helps us identify the report. Share ownership proof only through the secure claim flow.";
  } else {
    opening = `Thank you for contacting Foundly regarding ${topic.toLowerCase()}. Our support team is ready to review the details of your request.`;
    nextStep = "Please reply with the relevant service reference and any information needed to understand the issue.";
  }

  const signoff = tone === "concise" ? "Regards,\nFoundly Support" : "Kind regards,\nFoundly Account Services\nFoundly Support";
  return `${greeting}\n\n${opening}\n\n${nextStep}\n\n${signoff}`;
}
