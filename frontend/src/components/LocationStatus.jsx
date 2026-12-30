// The location line on the login page.
import { MapPin } from "lucide-react";
import { useLocationSharing } from "../services/LocationContext.jsx";

// Text the app's language files do not have. Other languages show English.
const TEXT = {
  en: {
    asking: "Finding your location. Choose “Allow” if your browser asks.",
    shared: "Location shared.",
    denied: "Location not shared. If no pop-up appears, allow location for this site in your browser settings.",
    unavailable: "Could not find your location. Check that location is turned on for this device.",
    insecure: "Location works only on localhost or an https address.",
    button: "Share my location",
    note: "Used to show the dustbins closest to you. Saved on our server and removed after 24 hours without an update.",
  },
  hi: {
    asking: "आपका स्थान खोजा जा रहा है। ब्राउज़र पूछे तो “अनुमति दें” चुनें।",
    shared: "स्थान साझा किया गया।",
    denied: "स्थान साझा नहीं हुआ। पॉप-अप न दिखे तो ब्राउज़र सेटिंग में इस साइट के लिए स्थान की अनुमति दें।",
    unavailable: "आपका स्थान नहीं मिला। देखें कि इस डिवाइस पर स्थान (लोकेशन) चालू है।",
    insecure: "स्थान केवल localhost या https पते पर काम करता है।",
    button: "मेरा स्थान साझा करें",
    note: "आपके सबसे पास के कूड़ेदान दिखाने के लिए। हमारे सर्वर पर सहेजा जाता है और 24 घंटे तक अपडेट न होने पर हटा दिया जाता है।",
  },
  mr: {
    asking: "तुमचे स्थान शोधत आहे. ब्राउझरने विचारल्यास “परवानगी द्या” निवडा.",
    shared: "स्थान शेअर केले.",
    denied: "स्थान शेअर झाले नाही. पॉप-अप दिसत नसल्यास ब्राउझर सेटिंगमध्ये या साइटला स्थानाची परवानगी द्या.",
    unavailable: "तुमचे स्थान सापडले नाही. या डिव्हाइसवर स्थान (लोकेशन) चालू आहे का ते पहा.",
    insecure: "स्थान फक्त localhost किंवा https पत्त्यावर चालते.",
    button: "माझे स्थान शेअर करा",
    note: "तुमच्या सर्वात जवळच्या कचराकुंड्या दाखवण्यासाठी. आमच्या सर्व्हरवर जतन होते आणि 24 तास अपडेट न झाल्यास काढले जाते.",
  },
};

export default function LocationStatus() {
  const { status, share } = useLocationSharing();
  const text = TEXT[document.documentElement.lang] ?? TEXT.en;
  return (
    <div className="location-status">
      <MapPin size={20} aria-hidden="true" />
      <div>
        <p role="status">{text[status]}</p>
        <small>{text.note}</small>
      </div>
      {["denied", "unavailable"].includes(status) && (
        <button type="button" className="button" onClick={share}>{text.button}</button>
      )}
    </div>
  );
}
