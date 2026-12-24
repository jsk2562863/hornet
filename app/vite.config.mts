import react from "@vitejs/plugin-react"
import path from "path"
import { defineConfig, loadEnv } from "vite"
import checker from "vite-plugin-checker"
import svgr from "vite-plugin-svgr"

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.join(process.cwd(), ".."), "FIREBASE_")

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
      {
        name: "rewrite-path",
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            if (req.url === "/home") {
              req.url = "/community"
            }
            if (req.url === "/profile") {
              req.url = "/community"
            }
            if (req.url?.startsWith("/users/")) {
              req.url = "/community"
            }
            if (req.url?.startsWith("/songs/")) {
              req.url = "/community"
            }
            next()
          })
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, "edit.html"),
          auth: path.resolve(__dirname, "auth.html"),
          community: path.resolve(__dirname, "community.html"),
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
          target: "http://127.0.0.1:8320",
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/host/, ""),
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
        "firebase",
        "firebase/app",
        "firebase/auth",
        "firebase/firestore",
        "firebase/functions",
      ],
    },
    envDir: "..",
    define: {
      "process.env": env,
    },
    optimizeDeps: {
      include: ["firebase/app", "firebase/firestore"],
    },
  }
})
