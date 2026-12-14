import { useEffect } from "react";

// how many popups are open now, and how the page scrolled before the first of them
let open = 0;
let before = "";

// the page behind doesn't scroll while a popup is open (`on`). One over another, closed in any order or together: it
// scrolls again once the last has closed
export function useScrollLock(on = true) {
  useEffect(() => {
    if (!on) return;
    if (open === 0) {
      before = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    open += 1;
    return () => {
      open -= 1;
      if (open === 0) document.body.style.overflow = before;
    };
  }, [on]);
}
