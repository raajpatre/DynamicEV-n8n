# DynAmic React app

A friendlier face on the n8n workflows. Chat with the agent, approve or reject its changes, watch the car on
the route strip, drive and cause problems, and see which tools the agent used, with a link to each run in n8n.

Set up n8n first (Phase 8 of `../docs/02-build-guide.md`), then:

```bash
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173.

| File | What it does |
| --- | --- |
| `src/lib/api.js` | The three n8n calls: chat, get trip, drive |
| `src/App.jsx` | Page layout, status panel, sends messages and drive actions, refreshes the trip |
| `src/components/Chat.jsx` | Messages, quick-start prompts, tool-call list per reply, approve/reject card |
| `src/components/RouteStrip.jsx` | The road: towns, ghat, chargers, stops, Plan B, problems, the car |
| `src/components/Trip.jsx` | Drive controls, battery and position, stop cards with scores |
| `src/lib/narrate.js` | Turns tool calls into plain sentences |
| `vite.config.js` | Forwards `/n8n/*` to your n8n, so the browser needs no CORS setup |

To try it without n8n or model quota: `node ../code/test/mock_n8n.mjs` in one terminal, then
`N8N_URL=http://localhost:5679 npm run dev`.
