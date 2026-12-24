import { notFound } from "next/navigation";
import { CustomerPage } from "./customer-page";

/**
 * The customer page is a static shell. A Drop lives in the browser's own storage, so there is nothing for a server to
 * render per id: `/d/:id` is rewritten to this page (next.config.mjs) and the id is read from the address in the browser.
 * Being static, it is served without starting a server function, so it cannot 500 when the function refuses to boot.
 */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <CustomerPage />;
}
