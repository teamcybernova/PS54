// Opens the phone app with the saved number of a driver.
import { Phone, PhoneOff } from "lucide-react";
import { t } from "../i18n/index.js";

export default function CallDriver({ driver }) {
  if (!driver.phone) {
    return <button type="button" className="button" disabled aria-label={`${t("noPhone")}: ${driver.name}`}><PhoneOff size={17} aria-hidden="true" /> {t("noPhone")}</button>;
  }
  return (
    <a className="button" href={`tel:${driver.phone}`} title={driver.phone} aria-label={`${t("callDriver")}: ${driver.name}, ${driver.phone}`}>
      <Phone size={17} aria-hidden="true" /> {t("callDriver")}
    </a>
  );
}
