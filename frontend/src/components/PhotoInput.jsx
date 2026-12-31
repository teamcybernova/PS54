// An optional photo, from the camera or a file. onChange gets the picture as text, or null.
import { useState } from "react";
import { shrinkPhoto } from "../services/photo.js";
import { t } from "../i18n/index.js";

export default function PhotoInput({ onChange }) {
  const [preview, setPreview] = useState(null);
  const [failed, setFailed] = useState(false);

  async function choose(event) {
    const [file] = event.target.files;
    let photo = null;
    setFailed(false);
    try {
      if (file) photo = await shrinkPhoto(file);
    } catch {
      setFailed(true); // not a picture
    }
    setPreview(photo);
    onChange(photo);
  }

  return (
    <label className="field">
      {t("photo")}
      <input type="file" accept="image/*" capture="environment" onChange={choose} />
      {failed && <span className="field-error" role="alert">{t("badPhoto")}</span>}
      {preview && <img className="photo" src={`data:image/jpeg;base64,${preview}`} alt={t("photo")} />}
    </label>
  );
}
