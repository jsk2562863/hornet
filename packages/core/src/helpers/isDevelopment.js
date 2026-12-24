// Vite and Vitest replace `import.meta.env` at build time. Where it is not
// defined, the code counts as production.
export const isDevelopment = () => import.meta.env?.DEV === true;
//# sourceMappingURL=isDevelopment.js.map