# DynAmic React app

A guided front end for the n8n workflows: plan a trip with a form, review the plan, drive, throw problems at
it with one click, and answer the agent's proposals. The chat on the side is for questions and answers.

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
| `src/App.jsx` | Works out the current phase (plan, review, drive, decide, arrived) and shows one panel for it |
| `src/components/Panels.jsx` | One panel per phase: trip form, agent-working checklist, your plan, drive + what-ifs, decision card, arrived |
| `src/components/Chat.jsx` | Side chat: short replies, "How did it decide?" with the tool calls and a link to the n8n run |
| `src/components/RouteStrip.jsx` | The road: towns, ghat, chargers, stops, Plan B, problems, the car |
| `src/lib/narrate.js` | Turns tool calls into plain sentences |
| `vite.config.js` | Forwards `/n8n/*` to your n8n, so the browser needs no CORS setup |

To try it without n8n or model quota: `node ../code/test/mock_n8n.mjs` in one terminal, then
`N8N_URL=http://localhost:5679 npm run dev`.
