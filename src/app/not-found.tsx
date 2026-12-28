import { ErrorScreen } from "./_errors/error-screen";

export const metadata = { title: "Nie ma takiej strony · Life OS" };

/** Unknown addresses and every `notFound()`: a missing item and one without access read the same on purpose. */
export default function NotFound() {
  return <ErrorScreen title="Nie ma takiej strony" text="Adres jest nieprawidłowy, strona została usunięta albo nie masz do niej dostępu." />;
}
