import type { Transaction } from "@electric-sql/pglite";
import { pilot, type Store } from "../creators/candidate";
import { operator } from "../creators/operations";
import { testDropList } from "../droplist/candidate";
export const staff = "36400000-0000-4000-8000-000000000001";
export function localServices(db: Transaction, phone: string) {
  const store: Store = { transaction: async (fn) => fn(db) };
  // These inputs authorize only the #323 SQL inbox for one fictional number.
  const list = testDropList(store, {
    HELLODROP_ENV: "staging",
    DROPLIST_ENABLED: "on",
    HELLODROP_ALLOW_SMS: "true",
    HELLODROP_ALLOW_TRANSACTIONAL_SMS: "true",
    HELLODROP_ALLOW_MARKETING_SMS: "true",
    HELLODROP_SMS_ALLOWLIST: phone,
  });
  return {
    list,
    creator: pilot(store, { HELLODROP_ENV: "staging", CREATOR_PROGRAM_ENABLED: "on" }),
    admin: operator(store, staff),
  };
}
