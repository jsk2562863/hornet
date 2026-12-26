import "@testing-library/jest-dom"
import { beforeAll } from "vitest"

beforeAll(() => {
  // Mock navigator.language
  Object.defineProperty(globalThis.navigator, "language", {
    value: "en",
    writable: true,
  })

  // Mock location
  Object.defineProperty(globalThis, "location", {
    value: {
      href: "http://localhost:3000/",
    },
    writable: true,
  })
})
