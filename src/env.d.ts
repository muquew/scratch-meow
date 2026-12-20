/// <reference types="vite/client" />
declare const __APP_VERSION__: string;
/** Fingerprint of this build; the service worker carries the same one ('dev' outside builds). */
declare const __BUILD_ID__: string;
interface ImportMetaEnv {
  /** Public web address of the deployed web build; shared gift links point here (required for links shared from the native apps). */
  readonly VITE_PUBLIC_URL?: string;
}
