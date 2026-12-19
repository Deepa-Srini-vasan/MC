/**
 * Draft Telugu, Malayalam and Kannada names + descriptions for the 6 starter categories (translated from
 * the English text; have native speakers review). Fills only missing translations — anything staff have
 * entered in Admin → Translations is kept. Run once per database:  npx tsx prisma/categoryLanguages.ts
 */
import { PrismaClient } from "@prisma/client";

type Row = { name: string; description: string };
const TEXT: Record<string, Record<"te" | "ml" | "kn", Row>> = {
  "noodles-pasta": {
    te: { name: "నూడుల్స్ & పాస్తా", description: "మిల్లెట్ మరియు సంపూర్ణ ధాన్యాల నూడుల్స్, పాస్తా. మైదా లేదు, పామ్ ఆయిల్ లేదు." },
    ml: { name: "നൂഡിൽസ് & പാസ്ത", description: "മില്ലറ്റും മുഴുധാന്യങ്ങളും കൊണ്ടുള്ള നൂഡിൽസും പാസ്തയും. മൈദയില്ല, പാം ഓയിലില്ല." },
    kn: { name: "ನೂಡಲ್ಸ್ & ಪಾಸ್ತಾ", description: "ಸಿರಿಧಾನ್ಯ ಮತ್ತು ಸಂಪೂರ್ಣ ಧಾನ್ಯದ ನೂಡಲ್ಸ್ ಮತ್ತು ಪಾಸ್ತಾ. ಮೈದಾ ಇಲ್ಲ, ಪಾಮ್ ಎಣ್ಣೆ ಇಲ್ಲ." },
  },
  breakfast: {
    te: { name: "ఆరోగ్యకరమైన అల్పాహారం", description: "మిల్లెట్ ఫ్లేక్స్, క్రంచ్ మరియు త్వరగా తయారయ్యే అల్పాహారాలు." },
    ml: { name: "ആരോഗ്യകരമായ പ്രഭാതഭക്ഷണം", description: "മില്ലറ്റ് ഫ്ലേക്സ്, ക്രഞ്ച്, പെട്ടെന്ന് തയ്യാറാക്കാവുന്ന പ്രഭാതഭക്ഷണങ്ങൾ." },
    kn: { name: "ಆರೋಗ್ಯಕರ ಉಪಾಹಾರ", description: "ಸಿರಿಧಾನ್ಯ ಫ್ಲೇಕ್ಸ್, ಕ್ರಂಚ್ ಮತ್ತು ಬೇಗ ತಯಾರಾಗುವ ಉಪಾಹಾರಗಳು." },
  },
  muesli: {
    te: { name: "మ్యూస్లీ", description: "పండ్లు, గింజలు, విత్తనాలతో సంపూర్ణ ధాన్యాల మ్యూస్లీ." },
    ml: { name: "മ്യൂസ്‌ലി", description: "പഴങ്ങൾ, നട്സ്, വിത്തുകൾ ചേർത്ത മുഴുധാന്യ മ്യൂസ്‌ലി." },
    kn: { name: "ಮ್ಯೂಸ್ಲಿ", description: "ಹಣ್ಣುಗಳು, ಒಣಬೀಜಗಳು ಮತ್ತು ಬೀಜಗಳಿರುವ ಸಂಪೂರ್ಣ ಧಾನ್ಯದ ಮ್ಯೂಸ್ಲಿ." },
  },
  snacks: {
    te: { name: "ఆరోగ్యకరమైన స్నాక్స్", description: "ప్రతి కోరికకు బేక్ చేసిన మిల్లెట్ స్నాక్స్." },
    ml: { name: "ആരോഗ്യകരമായ സ്നാക്സ്", description: "ഓരോ കൊതിക്കും ബേക്ക് ചെയ്ത മില്ലറ്റ് സ്നാക്സ്." },
    kn: { name: "ಆರೋಗ್ಯಕರ ತಿಂಡಿಗಳು", description: "ಪ್ರತಿ ಹಸಿವಿಗೂ ಬೇಕ್ ಮಾಡಿದ ಸಿರಿಧಾನ್ಯ ತಿಂಡಿಗಳು." },
  },
  "kids-health-mix": {
    te: { name: "పిల్లల హెల్త్ మిక్స్", description: "పెరిగే పిల్లల కోసం తయారైన పోషకమైన మిల్లెట్ మిక్స్‌లు." },
    ml: { name: "കുട്ടികളുടെ ഹെൽത്ത് മിക്സ്", description: "വളരുന്ന കുട്ടികൾക്കായി തയ്യാറാക്കിയ പോഷകസമൃദ്ധമായ മില്ലറ്റ് മിക്സുകൾ." },
    kn: { name: "ಮಕ್ಕಳ ಹೆಲ್ತ್ ಮಿಕ್ಸ್", description: "ಬೆಳೆಯುವ ಮಕ್ಕಳಿಗಾಗಿ ತಯಾರಿಸಿದ ಪೌಷ್ಟಿಕ ಸಿರಿಧಾನ್ಯ ಮಿಶ್ರಣಗಳು." },
  },
  "health-mix-porridge": {
    te: { name: "హెల్త్ మిక్స్ & జావ", description: "సాంప్రదాయ బహుళ-మిల్లెట్ హెల్త్ మిక్స్‌లు మరియు జావలు." },
    ml: { name: "ഹെൽത്ത് മിക്സ് & കഞ്ഞി", description: "പരമ്പരാഗത മൾട്ടി-മില്ലറ്റ് ഹെൽത്ത് മിക്സുകളും കഞ്ഞികളും." },
    kn: { name: "ಹೆಲ್ತ್ ಮಿಕ್ಸ್ & ಗಂಜಿ", description: "ಸಾಂಪ್ರದಾಯಿಕ ಬಹು-ಸಿರಿಧಾನ್ಯ ಹೆಲ್ತ್ ಮಿಕ್ಸ್‌ಗಳು ಮತ್ತು ಗಂಜಿಗಳು." },
  },
};

async function main() {
  const db = new PrismaClient();
  let added = 0;
  for (const [slug, langs] of Object.entries(TEXT)) {
    const cat = await db.category.findUnique({ where: { slug } });
    if (!cat) continue;
    for (const [locale, row] of Object.entries(langs)) {
      const have = await db.categoryTranslation.findUnique({ where: { categoryId_locale: { categoryId: cat.id, locale } } });
      if (have) continue;
      await db.categoryTranslation.create({ data: { categoryId: cat.id, locale, ...row } });
      added++;
    }
  }
  console.log(`${added} category translations added.`);
  await db.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
