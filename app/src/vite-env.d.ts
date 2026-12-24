/// <reference types="vite-plugin-svgr/client" />

interface ImportMetaEnv {
  readonly VITE_HORNET_PROJECTS_ROOT?: string
  readonly VITE_HORNET_INBOX_DIR?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
