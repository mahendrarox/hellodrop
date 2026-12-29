"use client";
import {brandRed} from "../../lib/brand";
import { useState, type ReactNode } from "react";
import { LogoIcon } from "../logo-icon";

export const ACCENT = brandRed;
export const TABS = ["Discover", "Agents", "Merchants", "Demand", "Customers"] as const;

/** Studio shell: brand header + top navigation. Discover is the landing tab. */
export function StudioShell({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<(typeof TABS)[number]>("Discover");
  return (
    <div style={{ minHeight: "100vh", background: "#f6f6f6", color: "#111" }}>
      <header style={{ background: "#000", color: "#fff", padding: "12px 16px 0" }}>
        <div style={{ maxWidth: 720, margin: "0 auto" }}>
          <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8, display: "flex", alignItems: "center", gap: 8 }}>
            <LogoIcon size={28} />
            <span>
            Hello<span style={{ color: ACCENT }}>Drop</span> <span style={{ fontWeight: 400, color: "#bbb" }}>Studio</span></span>
          </div>
          <nav aria-label="Studio" data-testid="studio-nav" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {TABS.map((t) => {
              const on = t === active;
              return (
                <button
                  key={t}
                  type="button"
                  data-testid="studio-tab"
                  aria-current={on ? "page" : undefined}
                  onClick={() => setActive(t)}
                  style={{
                    minHeight: 44, minWidth: 44, padding: "0 14px", fontSize: 15, fontWeight: 600,
                    fontFamily: "inherit", cursor: "pointer", background: "transparent",
                    color: on ? "#fff" : "#aaa", border: 0,
                    borderBottom: `3px solid ${on ? ACCENT : "transparent"}`,
                  }}
                >
                  {t}
                </button>
              );
            })}
          </nav>
        </div>
      </header>
      <main style={{ maxWidth: 720, margin: "0 auto", padding: 16 }}>
        {/* Discover stays mounted so its Pick, filters, run results and stale state survive tab switches. */}
        <div hidden={active !== "Discover"}>{children}</div>
        {active !== "Discover" && (
          <section data-testid="coming-soon" style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 24 }}>
            <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{active}</h1>
            <p style={{ margin: 0, fontSize: 15, color: "#555" }}>Coming soon. This screen is a later slice.</p>
          </section>
        )}
      </main>
    </div>
  );
}
