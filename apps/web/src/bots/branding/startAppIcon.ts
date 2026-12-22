import { syncAppIcon } from "./appIcon";

const unsubscribe = syncAppIcon();
if (import.meta.hot) import.meta.hot.dispose(unsubscribe);
