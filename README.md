# Eth Explore

Eth Explore is a polished React travel guide for Ethiopia. It presents an image-led hero, culture-aware prompt starters, and a streaming chat interface designed for planning food, history, festivals, layovers, and respectful local experiences.

## Run locally

```bash
npm install
npm run dev
```

## Scripts

- `npm run dev` starts the Vite dev server.
- `npm run build` creates a production build in `dist`.
- `npm run typecheck` runs TypeScript without emitting files.

## API contract

The frontend expects a backend that provides these endpoints:

```text
GET    /api/openai/conversations/:id
POST   /api/openai/conversations
DELETE /api/openai/conversations/:id
POST   /api/openai/conversations/:id/messages
```

Message responses should stream server-sent lines in this format:

```text
data: {"content":"..."}
data: {"done":true}
```
