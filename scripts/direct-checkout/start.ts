import { disposableCheckout } from "./database";
import { startBuyer } from "./server";

async function run() {
  if (process.env.VERCEL || process.env.LIVE_PAYMENTS === "on" || process.env.HELLODROP_ALLOW_SMS === "true")
    throw new Error("Local isolated checkout only");
  const db = await disposableCheckout();
  try {
    const app = await startBuyer(db.store);
    console.log("Fictional numbers 202-555-0100 to 202-555-0199 only. No charges or messages.");
    console.log(app.origin);
    await new Promise<void>(resolve => {
      process.once("SIGINT", () => resolve());
      process.once("SIGTERM", () => resolve());
    });
    await app.close();
  } finally { db.close(); }
}
void run();
