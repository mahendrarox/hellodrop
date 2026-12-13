"use client";
import { useEffect } from "react";

/** Issue #205: render-only. Marks the site header as scrolled (data-scrolled) past a small threshold. No state is stored. */
export function ScrollState({ threshold = 60 }: { threshold?: number }) {
  useEffect(() => {
    const header = document.querySelector<HTMLElement>(".hd-site header");
    if (!header) return;
    const update = () => { header.dataset.scrolled = window.scrollY > threshold ? "true" : "false"; };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [threshold]);
  return null;
}
