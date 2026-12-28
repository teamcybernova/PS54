import { useId } from "react";
import { PRIORITY_COLOURS } from "../services/format.js";

// A drawing of a dustbin, filled to its real level.
export default function BinGauge({ fill, priority }) {
  const clip = useId();
  const top = 20;
  const height = 72;
  const level = (height * fill) / 100;
  const body = "M9 20H61L56 87Q55.6 92 50.6 92H19.4Q14.4 92 14 87Z";

  return (
    <svg viewBox="0 0 70 96" className="gauge" aria-hidden="true">
      <clipPath id={clip}><path d={body} /></clipPath>
      <path d={body} className="gauge-body" />
      <rect
        className="gauge-fill" clipPath={`url(#${clip})`} fill={PRIORITY_COLOURS[priority]}
        x="0" width="70" y={top + height - level} height={level}
      />
      <path d={body} className="gauge-outline" />
      <path d="M27 9V4.5H43V9" className="gauge-outline" />
      <rect x="4" y="9" width="62" height="7" rx="2.5" className="gauge-lid" />
    </svg>
  );
}
