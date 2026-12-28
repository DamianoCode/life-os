export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { registrationWarnings } = await import("./lib/registration");
  for (const warning of registrationWarnings()) console.warn(warning);
  const { startNotifications } = await import("./modules/notifications/scheduler");
  startNotifications();
}
