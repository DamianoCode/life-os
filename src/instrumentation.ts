export function register() {
  if (process.env.NODE_ENV === "production" && process.env.REGISTRATION_OPEN === "true") {
    console.warn("[auth] REGISTRATION_OPEN=true: każdy może założyć konto bez zaproszenia. Wyłącz to na publicznej instancji.");
  }
}
