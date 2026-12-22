"use client";

import { useEffect, useState } from "react";
import { reportClientError } from "@/components/reportClientError";

// Outside every provider (and the root layout), so the language comes straight from the mc_lang cookie.
// Draft translations — have native speakers review before launch.
const TEXT = {
  en: { title: "Nutri Foodzee is having a moment", body: "Something went wrong on our side. Please try again in a minute.", retry: "Try again", home: "Home", ref: "Error reference:" },
  ta: { title: "Nutri Foodzee-இல் சிறு சிக்கல்", body: "எங்கள் பக்கத்தில் ஏதோ தவறு நடந்தது. ஒரு நிமிடம் கழித்து மீண்டும் முயலுங்கள்.", retry: "மீண்டும் முயலுங்கள்", home: "முகப்பு", ref: "பிழைக் குறிப்பு:" },
  hi: { title: "Nutri Foodzee में थोड़ी दिक्कत है", body: "हमारी तरफ़ से कुछ गड़बड़ हो गई। कृपया एक मिनट बाद फिर से कोशिश करें।", retry: "फिर से कोशिश करें", home: "होम", ref: "त्रुटि संदर्भ:" },
  te: { title: "Nutri Foodzee లో చిన్న సమస్య", body: "మా వైపు ఏదో పొరపాటు జరిగింది. దయచేసి ఒక నిమిషం తర్వాత మళ్లీ ప్రయత్నించండి.", retry: "మళ్లీ ప్రయత్నించండి", home: "హోమ్", ref: "లోపం సూచన:" },
  ml: { title: "Nutri Foodzee-ൽ ഒരു ചെറിയ പ്രശ്നം", body: "ഞങ്ങളുടെ ഭാഗത്ത് എന്തോ പിഴവ് സംഭവിച്ചു. ഒരു മിനിറ്റിന് ശേഷം വീണ്ടും ശ്രമിക്കുക.", retry: "വീണ്ടും ശ്രമിക്കുക", home: "ഹോം", ref: "പിശക് റഫറൻസ്:" },
  kn: { title: "Nutri Foodzee ನಲ್ಲಿ ಸಣ್ಣ ತೊಂದರೆ", body: "ನಮ್ಮ ಕಡೆಯಿಂದ ಏನೋ ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಒಂದು ನಿಮಿಷದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", retry: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ", home: "ಮುಖಪುಟ", ref: "ದೋಷ ಉಲ್ಲೇಖ:" },
} as const;
const HTML_LANG = { en: "en-IN", ta: "ta-IN", hi: "hi-IN", te: "te-IN", ml: "ml-IN", kn: "kn-IN" } as const;
type Lang = keyof typeof TEXT;

function cookieLang(): Lang {
  const m = document.cookie.match(/(?:^|;\s*)mc_lang=(en|ta|hi|te|ml|kn)(?:;|$)/);
  return (m?.[1] as Lang | undefined) ?? "en";
}

/** Last-resort page when the root layout itself fails. Plain styles: globals.css may not have loaded. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError(error, "global"), [error]);
  // Read after mount so the server-rendered English and the first client render match.
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => setLang(cookieLang()), []);
  const x = TEXT[lang];
  return (
    <html lang={HTML_LANG[lang]}>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f7f5ee", color: "#1f2a1f" }}>
        <main style={{ maxWidth: 480, margin: "15vh auto", padding: "0 16px", textAlign: "center" }}>
          <h1 style={{ fontSize: 26, marginBottom: 8 }}>{x.title}</h1>
          <p style={{ lineHeight: 1.5, opacity: 0.8 }}>{x.body}</p>
          <div style={{ marginTop: 24, display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
            <button type="button" onClick={reset} style={{ padding: "10px 20px", borderRadius: 999, border: 0, background: "#2f6b3a", color: "#fff", fontWeight: 600, cursor: "pointer" }}>
              {x.retry}
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={{ padding: "10px 20px", borderRadius: 999, border: "1px solid #c9c3b0", color: "inherit", textDecoration: "none" }}>{x.home}</a>
          </div>
          {error.digest && <p style={{ marginTop: 24, fontSize: 12, opacity: 0.6 }}>{x.ref} {error.digest}</p>}
        </main>
      </body>
    </html>
  );
}
