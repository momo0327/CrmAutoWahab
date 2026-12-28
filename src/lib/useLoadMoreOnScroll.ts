import { useEffect, useRef, useState } from "react";

function scrollParent(el: HTMLElement) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * Calls onMore shortly before the element holding the returned ref scrolls into view.
 * Pass the number of rows shown, so it keeps loading while the end is still in view.
 */
export function useLoadMoreOnScroll(enabled: boolean, shown: number, onMore: () => void) {
  const [end, setEnd] = useState<HTMLDivElement | null>(null);
  const latest = useRef(onMore);
  useEffect(() => { latest.current = onMore; });

  useEffect(() => {
    if (!end || !enabled) return;
    // The page scrolls inside the app shell, and the margin only applies to the element given as root.
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) latest.current(); },
      { root: scrollParent(end), rootMargin: "600px 0px" },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [end, enabled, shown]);

  return setEnd;
}
