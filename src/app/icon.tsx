import { appIcon } from "./_brand/app-icon";

// Browser tab icon: the mark as in the app's sidebar.
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return appIcon(size.width, "tile");
}
