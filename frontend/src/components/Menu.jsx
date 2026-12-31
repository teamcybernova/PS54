// A button that opens a small list of actions. The browser's popover handles opening,
// closing with Esc or a click outside, and returning the focus to the button.
import { useId, useRef } from "react";
import { ChevronDown } from "lucide-react";

// items: [{ label, Icon, onClick, danger, disabled }]. Empty entries are skipped.
export default function Menu({ label, name, items }) {
  const id = useId();
  const trigger = useRef(null);
  const list = useRef(null);
  const byKeyboard = useRef(false);

  const options = () => [...list.current.querySelectorAll("button:not(:disabled)")];

  function onTriggerKey(event) {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    if (list.current.matches(":popover-open")) options()[0]?.focus();
    else trigger.current.click();
  }

  function onListKey(event) {
    const all = options();
    const now = all.indexOf(document.activeElement);
    const next = { ArrowDown: (now + 1) % all.length, ArrowUp: (now - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[event.key];
    if (event.key === "Tab") list.current.hidePopover(); // Tab then moves on from the button
    if (next === undefined) return;
    event.preventDefault();
    all[next].focus();
  }

  return (
    <>
      <button
        ref={trigger} id={`${id}-button`} type="button" className="button menu-button" popoverTarget={id}
        aria-haspopup="menu" aria-label={`${label}: ${name}`} onKeyDown={onTriggerKey}
        onClick={(event) => { byKeyboard.current = event.detail === 0; }}
      >
        {label} <ChevronDown size={17} aria-hidden="true" />
      </button>
      <div
        ref={list} id={id} popover="auto" className="menu" role="menu" aria-labelledby={`${id}-button`} onKeyDown={onListKey}
        onToggle={(event) => { if (event.newState === "open" && byKeyboard.current) options()[0]?.focus(); }}
      >
        {items.filter(Boolean).map(({ label: text, Icon, onClick, danger, disabled }) => (
          <button
            key={text} type="button" role="menuitem" tabIndex={-1} disabled={disabled} className={danger ? "danger" : undefined}
            onClick={() => { list.current.hidePopover(); onClick(); }}
          >
            <Icon size={18} aria-hidden="true" /> {text}
          </button>
        ))}
      </div>
    </>
  );
}
