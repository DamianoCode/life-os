import { appIcon, manifestIcons } from "../../_brand/app-icon";

// The installed app's icons, generated from the mark at build time. Plain, stable addresses: the manifest needs
// exact sizes and a separate `maskable` file, which `icon.tsx` does not give. Public, like the manifest.
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(manifestIcons).map((plik) => ({ plik }));
}

export async function GET(_request: Request, { params }: RouteContext<"/ikony/[plik]">) {
  const { plik } = await params;
  if (!Object.hasOwn(manifestIcons, plik)) return new Response(null, { status: 404 });
  const icon = manifestIcons[plik as keyof typeof manifestIcons];
  return appIcon(icon.size, icon.shape);
}
