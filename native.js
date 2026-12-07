import { Capacitor } from "@capacitor/core";

// Keep native startup independent from Firebase. Push registration is enabled
// only after a Firebase Android app and google-services.json are configured.
if (Capacitor.isNativePlatform()) {
  window.VK_MLYN_NATIVE_APP = true;
}
