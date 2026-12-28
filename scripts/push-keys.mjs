// Nowy klucz VAPID dla powiadomień: `pnpm run push:keys`. Wypisuje wiersz do .env albo do zmiennych w panelu.
// Sam klucz prywatny wystarcza, bo aplikacja wylicza z niego publiczny.
import { createECDH } from "node:crypto";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
console.log(`VAPID_PRIVATE_KEY=${Buffer.from(ecdh.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url")}`);
