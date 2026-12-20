/// <reference types="vite/client" />
declare const __APP_VERSION__: string;
interface ImportMetaEnv {
  /** Public web address of the deployed web build; shared gift links point here (required for links shared from the native apps). */
  readonly VITE_PUBLIC_URL?: string;
}
