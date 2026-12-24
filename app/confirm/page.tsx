import { notFound } from "next/navigation";
import { ConfirmPage } from "./confirm-page";

/** Offer confirm link (UC-399): a static shell; the Drop lives in the browser's storage, so it is read there. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ConfirmPage />;
}
