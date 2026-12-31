// Demo control: empties a simulated dustbin, completely or only partly. A real sensor has no such button.
import { Trash2 } from "lucide-react";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { t } from "../i18n/index.js";

export default function EmptyingButtons({ id }) {
  const { run } = useData();
  return [5, 25].map((level) => (
    <button
      key={level} className="button" aria-label={`${t("simulateEmptying", { x: level })}: ${id}`}
      onClick={() => run(() => api.simulateEmptying(id, level), t("emptiedToast", { id, x: level }))}
    >
      <Trash2 size={17} aria-hidden="true" /> {t("simulateEmptying", { x: level })}
    </button>
  ));
}
