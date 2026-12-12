"use client";
import { useEffect, useState } from "react";
import type { Drop } from "../../lib/drops/drop";
import { CustomerDrop } from "../studio/drops/drop-views";
import { loadDrops } from "../studio/drops/store";

/** The Drop id is the last path segment of the address the browser shows (`/d/<id>`). */
export function dropIdFromPath(pathname: string): string {
  const seg = pathname.replace(/\/+$/, "").split("/").pop() ?? "";
  try { return decodeURIComponent(seg); } catch { return seg; }
}

export function CustomerPage() {
  const [drop, setDrop] = useState<Drop | null | undefined>(undefined);
  useEffect(() => { const id = dropIdFromPath(window.location.pathname); setDrop(loadDrops().find((d) => d.id === id) ?? null); }, []);
  if (drop === undefined) return null;
  if (drop === null) return <main style={{ padding: 16 }}>Drop not found.</main>;
  return <><div data-testid="preview-label" style={{ textAlign: "center", fontSize: 13, fontWeight: 600, padding: 8, background: "#eee" }}>Customer preview</div><CustomerDrop drop={drop} /></>;
}
