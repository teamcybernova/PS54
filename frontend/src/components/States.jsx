// What a page or a panel shows while loading, and when there is nothing to show.
import { CircleCheck } from "lucide-react";
import { t } from "../i18n/index.js";

export function Loading() {
  return <p className="state" role="status"><i className="spinner" aria-hidden="true" /> {t("loading")}</p>;
}

export function Empty({ Icon = CircleCheck, text, children }) {
  return (
    <div className="state">
      <Icon size={28} aria-hidden="true" />
      <p>{text}</p>
      {children}
    </div>
  );
}
