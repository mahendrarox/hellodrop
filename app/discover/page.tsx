import { redirect } from "next/navigation";

/** The screen was renamed Scout; keep the old link working. */
export default function DiscoverRedirect() {
  redirect("/scout");
}
