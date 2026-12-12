# Web (React + TypeScript + Redux Toolkit, Vite)

```
src/api/client.ts       API client
src/store/              Redux store and typed hooks
src/features/<name>/    slices and components
src/pages/              routed pages
src/features/notes, src/pages/NotesPage.tsx   example feature (notes)
```

`npm install && npm run dev` serves http://localhost:3000, with /api proxied to port 8080.
In Docker, nginx serves the built app on port 3000 and forwards /api to the API container.
`npm run typecheck` checks types.
