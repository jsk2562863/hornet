import react from "@vitejs/plugin-react"
import path from "path"
import { defineConfig, loadEnv } from "vite"
import checker from "vite-plugin-checker"
import svgr from "vite-plugin-svgr"

export default defineConfig(({ command, mode }) => {
  const hostEnvDir = path.resolve(__dirname, "..")
  const env = loadEnv(mode, hostEnvDir, "")
  const hostToken = (
    env["HORNET_HOST_TOKEN"] ||
    process.env.HORNET_HOST_TOKEN ||
    ""
  ).trim()
  const hostTarget = (
    env["HORNET_HOST_URL"] ||
    process.env.HORNET_HOST_URL ||
    "http://127.0.0.1:8320"
  ).trim()
  if (command === "serve" && !hostToken) {
    console.warn(
      "[hornet-host] HORNET_HOST_TOKEN is not configured. The /host dev proxy will not inject authentication; a Host Core started with its generated token will reject requests with 401.",
    )
  }
  return {
    plugins: [
      checker({
        typescript: true,
      }),
      react(),
      svgr({
        include: "**/*.svg",
        svgrOptions: {
          plugins: ["@svgr/plugin-svgo", "@svgr/plugin-jsx"],
          exportType: "default",
        },
      }),
    ],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, "edit.html"),
        },
      },
      minify: false,
      sourcemap: true,
    },
    publicDir: "public",
    server: {
      port: 3000,
      host: "127.0.0.1",
      open: "/edit",
      watch: {
        ignored: ["**/*.tmpdir/**", "**/*.tmpdir", "**/*.tmp"],
      },
      proxy: {
        "/ms-small": {
          target: "http://127.0.0.1:8222",
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/ms-small/, ""),
        },
        "/ms-medium": {
          target: "http://127.0.0.1:8223",
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/ms-medium/, ""),
        },
        "/host": {
          target: hostTarget,
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/host/, ""),
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq) => {
              // The Vite proxy is the trusted local bridge in development.
              // Never forward a browser origin to the Host, and add the
              // per-Host token server-side so it never reaches renderer JS.
              proxyReq.removeHeader("origin")
              if (hostToken) {
                proxyReq.setHeader("authorization", `Bearer ${hostToken}`)
              }
            })
          },
        },
      },
    },
    resolve: {
      alias: {
        react: path.resolve(__dirname, "node_modules/react"),
      },
      dedupe: [
        "react",
        "react-dom",
      ],
    },
    envDir: hostEnvDir,
    define: {
      "process.env": {},
    },
  }
})
