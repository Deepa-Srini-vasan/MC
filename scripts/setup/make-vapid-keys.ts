// Prints a VAPID key pair for browser push notifications. Put both in the production environment:
//   npx tsx scripts/setup/make-vapid-keys.ts
// Keep the private key secret. Changing keys later means every browser has to subscribe again.
import { makeVapidKeys } from "../../src/lib/messaging/webPushRules";

const k = makeVapidKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\nVAPID_SUBJECT=mailto:support@your-domain.example`);
