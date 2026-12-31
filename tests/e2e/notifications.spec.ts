import { createECDH, randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page, type Worker } from "./test";
import { addButton } from "./add-button";
import { addDays } from "../../src/lib/iso-day";
import { todayInWarsaw, timeInWarsaw } from "../../src/lib/warsaw-date";
import { pushBrowser, pushService, readVapid, type Received } from "../fixtures/push-browser";
import { startExtraServer } from "./extra-server";

// The browser's own push service is not there in tests, so the page gets a made-up subscription and the server sends to
// `pushService` on this machine. The rest is real: the worker, the notifications, the encryption and the sender.
// Headless shell has no notifications ("denied" whatever is granted), the full Chromium does.
test.use({ serviceWorkers: "allow", channel: "chromium" });
// One server and one receiver for the file: a second sender on the same database would take its messages.
test.describe.configure({ mode: "default" });

let service: Awaited<ReturnType<typeof pushService>>;
let server: Awaited<ReturnType<typeof startExtraServer>>;

test.beforeAll(async () => {
  service = await pushService();
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  server = await startExtraServer({
    REGISTRATION_OPEN: "true", LIFE_OS_DISABLE_RATE_LIMIT: "1", LIFE_OS_PUSH_RECEIVER: service.url,
    VAPID_PRIVATE_KEY: Buffer.from(ecdh.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url"),
  });
});
test.afterAll(async () => {
  await server?.stop();
  service?.close();
});

/** The browser's side of a subscription; survives reloads like the real one. */
async function fakePush(context: BrowserContext) {
  const { endpoint, p256dh, auth, decrypt } = pushBrowser();
  await context.grantPermissions(["notifications"], { origin: server.url });
  await context.addInitScript((keys) => {
    const at = "test-push";
    const make = (key: string) => ({
      endpoint: keys.endpoint, options: { applicationServerKey: Uint8Array.from(JSON.parse(key) as number[]).buffer },
      toJSON: () => ({ endpoint: keys.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }),
      unsubscribe: async () => { localStorage.removeItem(at); return true; },
    });
    PushManager.prototype.subscribe = async function (options) {
      localStorage.setItem(at, JSON.stringify([...options!.applicationServerKey as Uint8Array]));
      return make(localStorage.getItem(at)!) as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function () {
      const key = localStorage.getItem(at);
      return key ? make(key) as unknown as PushSubscription : null;
    };
  }, { endpoint, p256dh, auth });
  return { endpoint, decrypt, received: () => service.received.filter(({ path }) => endpoint.endsWith(path.replace("/fcm.googleapis.com", ""))) };
}

async function signUp(page: Page) {
  const person = { email: `${randomUUID()}@example.test`, password: randomUUID() };
  await page.goto(`${server.url}/logowanie`);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(person.email);
  await page.getByLabel("Hasło").fill(person.password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  return person;
}

async function signIn(page: Page, { email, password }: { email: string; password: string }) {
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
}

const panel = (page: Page) => page.getByRole("region", { name: "Powiadomienia" });
const state = (page: Page) => panel(page).locator(".notice-state");

async function turnOn(page: Page) {
  await page.goto(`${server.url}/konto`);
  await expect(state(page)).toHaveText("To urządzenie: wyłączone");
  await panel(page).getByRole("button", { name: "Włącz na tym urządzeniu" }).click();
  await expect(state(page)).toHaveText("To urządzenie: włączone", { timeout: 15_000 });
}

/**
 * Hands a message to the worker the way the browser does and waits until the only notification shown has this body. The
 * session stays open until then: closing it earlier can drop the message.
 */
async function deliver(page: Page, worker: Worker, text: string, body: string) {
  const client = await page.context().newCDPSession(page);
  const registration = new Promise<string>((resolve) => {
    client.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const found = registrations.find(({ scopeURL }) => scopeURL === `${server.url}/`);
      if (found) resolve(found.registrationId);
    });
  });
  await client.send("ServiceWorker.enable");
  const registrationId = await registration;
  // Sent again when nothing shows: about one message in 3,000 handed over like this never arrives. A copy only replaces it.
  await expect(async () => {
    await client.send("ServiceWorker.deliverPushMessage", { origin: server.url, registrationId, data: text });
    await expect.poll(async () => (await shown(worker)).map((notification) => notification.body), { timeout: 2_000 }).toEqual([body]);
  }).toPass({ timeout: 10_000 });
  await client.detach();
}

const shown = (worker: Worker) => worker.evaluate(async () => {
  const scope = globalThis as unknown as { registration: ServiceWorkerRegistration };
  return (await scope.registration.getNotifications()).map(({ title, body, data }) => ({ title, body, data }));
});

/** A tap on the shown notification or on its button; a window opened by it is only noted, because opening needs a real tap. */
const tap = (worker: Worker, action = "") => worker.evaluate(async (pressed) => {
  const scope = globalThis as unknown as {
    registration: ServiceWorkerRegistration; clients: { openWindow: (url: string) => Promise<null> }; dispatchEvent: (event: Event) => boolean;
  };
  const opened: string[] = [];
  scope.clients.openWindow = async (url) => { opened.push(url); return null; };
  const [notification] = await scope.registration.getNotifications();
  const waiting: Promise<unknown>[] = [];
  const event = new Event("notificationclick");
  Object.assign(event, { notification, action: pressed, waitUntil: (promise: Promise<unknown>) => { waiting.push(promise); } });
  scope.dispatchEvent(event);
  await Promise.all(waiting);
  return opened;
}, action);

const workerOf = async (context: BrowserContext) => context.serviceWorkers()[0] ?? context.waitForEvent("serviceworker");
const contentOf = (decrypt: (body: Buffer) => string, { body }: Received) => JSON.parse(decrypt(body)) as { notification: { title: string; body: string } };

async function addTimedTask(page: Page, title: string, day: string, time: string, reminder?: string) {
  await page.goto(`${server.url}/zadania`);
  await addButton(page, "zadanie").click();
  const form = page.getByRole("form", { name: "Dodaj zadanie" });
  await form.getByLabel("Nazwa zadania").fill(title);
  await expect(form.getByLabel("Przypomnienie")).toHaveCount(0);
  await form.getByLabel(/^Zaplanowany dzień/).fill(day);
  await form.getByLabel("Godzina").fill(time);
  await expect(form.getByLabel("Przypomnienie").locator("option:checked")).toHaveText("O czasie");
  if (reminder) await form.getByLabel("Przypomnienie").selectOption({ label: reminder });
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByText("Dodano zadanie.")).toBeVisible();
  await form.getByRole("button", { name: "Zamknij" }).click();
}

test("bez klucza konto mówi, że powiadomienia są wyłączone na instancji", async ({ page }) => {
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/konto");
  await expect(panel(page)).toContainText("Powiadomienia są wyłączone na tej instancji.");
  await expect(panel(page).getByRole("button")).toHaveCount(0);
});

test("włączenie, próbne, ustawienia i wyłączenie", async ({ page, context }) => {
  const push = await fakePush(context);
  await signUp(page);
  await turnOn(page);
  await panel(page).getByRole("button", { name: "Wyślij próbne" }).click();
  await expect(panel(page).getByText("Wysłano. Powiadomienie powinno przyjść w ciągu kilku sekund.")).toBeVisible();
  const [message] = push.received();
  expect(readVapid(message.headers.authorization!).claims.aud).toBe("https://fcm.googleapis.com");
  expect(contentOf(push.decrypt, message).notification).toMatchObject({ title: "Life OS", body: "Powiadomienia działają na tym urządzeniu." });

  const worker = await workerOf(context);
  await deliver(page, worker, push.decrypt(message.body), "Powiadomienia działają na tym urządzeniu.");
  expect(await tap(worker)).toEqual([`${server.url}/powiadomienia/otworz?cel=${encodeURIComponent("/konto#powiadomienia")}`]);
  await expect.poll(() => shown(worker)).toEqual([]);
  // Damaged or foreign content still shows something, as iPhones require.
  await deliver(page, worker, "nie JSON", "Masz przypomnienie.");

  const form = page.getByRole("form", { name: "Ustawienia powiadomień" });
  await expect(form.getByLabel("Godzina skrótu")).toHaveValue("07:30");
  await form.getByLabel("Godzina skrótu").fill("06:45");
  await form.getByLabel(/^Zadania dla mnie/).uncheck();
  await form.getByLabel("Od", { exact: true }).fill("23:00");
  await form.getByLabel(/^Ukryj treść/).check();
  await form.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(form.getByText("Zapisano ustawienia powiadomień.")).toBeVisible();
  await page.reload();
  await expect(state(page)).toHaveText("To urządzenie: włączone");
  await expect(form.getByLabel("Godzina skrótu")).toHaveValue("06:45");
  await expect(form.getByLabel(/^Zadania dla mnie/)).not.toBeChecked();
  await expect(form.getByLabel("Od", { exact: true })).toHaveValue("23:00");
  await expect(form.getByLabel(/^Ukryj treść/)).toBeChecked();
  await form.getByLabel(/^Nie przeszkadzaj w nocy/).uncheck();
  await expect(form.getByLabel("Od", { exact: true })).toBeHidden();

  // The push service says that the browser is gone.
  service.answer = ({ path }) => push.endpoint.endsWith(path.replace("/fcm.googleapis.com", "")) ? 410 : 201;
  await panel(page).getByRole("button", { name: "Wyślij próbne" }).click();
  await expect(panel(page).getByRole("alert")).toHaveText("Przeglądarka wyłączyła powiadomienia na tym urządzeniu. Włącz je ponownie.");
  await expect(state(page)).toHaveText("To urządzenie: wyłączone");
  service.answer = () => 201;
  await turnOn(page);
  await panel(page).getByRole("button", { name: "Wyłącz", exact: true }).click();
  await expect(panel(page).getByText("Wyłączono na tym urządzeniu.")).toBeVisible();
  await page.reload();
  await expect(state(page)).toHaveText("To urządzenie: wyłączone");
});

test("zadanie z godziną przypomina samo, a „Zrobione” je kończy", async ({ page, context }) => {
  test.setTimeout(120_000);
  const push = await fakePush(context);
  await signUp(page);
  await turnOn(page);
  // The nearest minute that leaves time to fill the form.
  const at = new Date(Date.now() + 68_000);
  await addTimedTask(page, "Odebrać paczkę", todayInWarsaw(at), timeInWarsaw(at));
  await expect.poll(() => push.received().length, { timeout: 90_000, intervals: [500] }).toBe(1);
  const [message] = push.received();
  const text = push.decrypt(message.body);
  expect(contentOf(push.decrypt, message).notification).toMatchObject({ title: "Odebrać paczkę", body: `Dziś o ${timeInWarsaw(at).replace(/^0/, "")}` });
  expect(message.headers).toMatchObject({ urgency: "high" });

  const worker = await workerOf(context);
  const { body } = contentOf(push.decrypt, message).notification;
  await deliver(page, worker, text, body);
  // Another copy of the same notification replaces the first one.
  await deliver(page, worker, text.replace(body, "Druga kopia"), "Druga kopia");
  expect(await tap(worker, "zrobione")).toEqual([]);
  expect(await shown(worker)).toEqual([]);
  await page.reload();
  await expect(page.getByText("Wszystko zrobione. Nowe zadania pojawią się tutaj.")).toBeVisible();
  // Pressed once more (a second device): nothing changes and nothing complains.
  await deliver(page, worker, text, body);
  await tap(worker, "zrobione");
  expect(await shown(worker)).toEqual([]);
  // Without a connection it says so.
  await deliver(page, worker, text, body);
  // Not `setOffline`: it does not always reach the worker before its request.
  await worker.evaluate(() => { globalThis.fetch = () => Promise.reject(new TypeError("offline")); });
  await tap(worker, "zrobione");
  await expect.poll(() => shown(worker)).toEqual([expect.objectContaining({ title: "Nie oznaczono jako zrobione", body: "Brak połączenia. Oznacz je w aplikacji." })]);
});

test("dotknięcie po wylogowaniu wraca po zalogowaniu do zadania, a inne konto nie przejmuje powiadomień", async ({ page, context }) => {
  await fakePush(context);
  const person = await signUp(page);
  await turnOn(page);
  await addTimedTask(page, "Kwiaty", addDays(todayInWarsaw(), 2), "09:00", "Godzinę wcześniej");
  const row = page.locator(".task-row", { hasText: "Kwiaty" });
  const id = (await row.getAttribute("id"))!.replace("zadanie-", "");
  await page.locator(".shell-sidebar").getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie$/);
  expect(await page.evaluate(() => [localStorage.getItem("test-push"), localStorage.getItem("life-os-powiadomienia")])).toEqual([null, null]);

  await page.goto(`${server.url}/powiadomienia/otworz?cel=${encodeURIComponent(`/zadania?zadanie=${id}`)}`);
  await expect(page).toHaveURL(/\/logowanie\?powrot=/);
  await signIn(page, person);
  await expect(page).toHaveURL(`${server.url}/zadania`);
  await expect(row.locator(".task-row-details")).toHaveAttribute("open", "");
  await row.getByText("Edytuj zadanie").click();
  await expect(row.getByLabel("Przypomnienie").locator("option:checked")).toHaveText("Godzinę wcześniej");
  await page.goto(`${server.url}/konto`);
  await expect(state(page)).toHaveText("To urządzenie: wyłączone");

  // The session ends without signing out and someone else signs in on this device.
  await turnOn(page);
  await context.clearCookies();
  await signUp(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("test-push"))).toBeNull();
  await page.goto(`${server.url}/zadania?zadanie=${id}`);
  await expect(page.getByText(/^Tego zadania nie ma już na liście\./)).toBeVisible();
});

test("nowe hasło zostawia powiadomienia na tym urządzeniu", async ({ page, context }) => {
  await fakePush(context);
  const { password } = await signUp(page);
  await turnOn(page);
  await page.locator(".account-password > summary").click();
  await page.getByLabel("Obecne hasło").fill(password);
  const next = randomUUID();
  await page.getByLabel("Nowe hasło", { exact: true }).fill(next);
  await page.getByLabel("Powtórz nowe hasło").fill(next);
  // The new password replaced the session and the server's row with it; a slow phone tells the server about itself only later.
  await page.evaluate(() => {
    const send = window.fetch.bind(window);
    let first = true;
    window.fetch = async (input, init) => {
      if (first && input === "/powiadomienia/subskrypcja") {
        first = false;
        await new Promise((resolve) => { setTimeout(resolve, 3_000); });
      }
      return send(input, init);
    };
  });
  await page.getByRole("button", { name: "Zapisz nowe hasło" }).click();
  await expect(page.getByText("Zmieniono hasło. Pozostałe urządzenia są wylogowane.")).toBeVisible();
  await panel(page).getByRole("button", { name: "Wyślij próbne" }).click();
  await expect(panel(page).getByText(/^Wysłano\./)).toBeVisible();
  await expect(state(page)).toHaveText("To urządzenie: włączone");
});

test("zablokowane w przeglądarce i iPhone w Safari", async ({ page, context, browser }) => {
  const person = await signUp(page);
  await context.addInitScript(() => { Object.defineProperty(Notification, "permission", { get: () => "denied" }); });
  await page.goto(`${server.url}/konto`);
  await expect(state(page)).toHaveText("To urządzenie: zablokowane");
  await expect(panel(page)).toContainText("Odblokuj powiadomienia dla tej strony");
  await expect(panel(page).getByRole("button", { name: /Włącz/ })).toHaveCount(0);

  const phone = await (await browser.newContext({
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
    viewport: { width: 360, height: 780 },
  })).newPage();
  await phone.goto(`${server.url}/logowanie`);
  await signIn(phone, person);
  await expect(phone.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await phone.goto(`${server.url}/konto`);
  await expect(panel(phone)).toContainText("Do ekranu początkowego");
  await expect(panel(phone).getByRole("button", { name: /Włącz/ })).toHaveCount(0);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await phone.context().close();
});

test("przypomnienie serii wydarzeń zmienia się dla całej serii", async ({ page }) => {
  await signUp(page);
  const day = addDays(todayInWarsaw(), 1);
  await page.goto(`${server.url}/kalendarz?panel=${day}&wydarzenie=nowe`);
  const form = page.getByRole("form", { name: "Nowe wydarzenie" });
  await form.getByLabel("Tytuł").fill("Joga");
  await expect(form.getByLabel("Przypomnienie")).toHaveCount(0);
  await form.getByLabel("Od", { exact: true }).fill("18:00");
  await expect(form.getByLabel("Przypomnienie").locator("option:checked")).toHaveText("15 minut wcześniej");
  await form.getByLabel("Powtarzaj").selectOption({ label: "Codziennie" });
  await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
  await page.getByRole("dialog").getByRole("link", { name: /Joga/ }).click();
  const edit = page.getByRole("form", { name: "Edytuj wydarzenie" });
  await expect(edit.getByLabel("Tylko to wydarzenie")).toBeChecked();
  await edit.getByLabel("Przypomnienie").selectOption({ label: "Dzień wcześniej" });
  await expect(edit.getByLabel("Tylko to wydarzenie")).toBeDisabled();
  await expect(edit.getByLabel("To i następne")).toBeChecked();
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  await page.getByRole("dialog").getByRole("link", { name: /Joga/ }).click();
  await expect(edit.getByLabel("Przypomnienie").locator("option:checked")).toHaveText("Dzień wcześniej");
});
