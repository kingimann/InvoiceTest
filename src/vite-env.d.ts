/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** True in the single-file demo build, which stubs /api in the browser. */
  readonly VITE_STANDALONE: boolean
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
