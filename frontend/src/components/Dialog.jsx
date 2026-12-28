import { useEffect, useRef } from "react";

// A pop-up window. The browser's own <dialog> handles focus and the Esc key.
export default function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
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
