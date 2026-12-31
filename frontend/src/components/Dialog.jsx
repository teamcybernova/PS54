import { useLayoutEffect, useRef } from "react";

// A pop-up window. The browser's own <dialog> handles focus and the Esc key.
export default function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  // A layout effect closes it before React removes it, so the focus goes back to the button that opened it.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
