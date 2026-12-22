// TypeScript 6 enables checking side-effect imports by default. Next.js handles
// plain CSS imports through its bundler, so declare that asset module explicitly.
declare module '*.css' {}
