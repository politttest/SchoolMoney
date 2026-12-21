/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "false" = use the real backend; anything else = MSW mocks */
  readonly VITE_USE_MOCKS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
