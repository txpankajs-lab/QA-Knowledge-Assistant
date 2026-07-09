# QA Knowledge Assistant (AI Powered)

An internal QA Copilot. Anyone in your organization can open a URL and ask things like:

- "Explain Gaming testing."
- "Explain OTT testing."
- "How do we test leaderboards?"
- "Generate test cases for Login."
- "Explain this API error."
- "Create a Test Strategy."
- "Search our KT documents."

It automatically loads **every JSON file** in `data/knowledge/`, searches across all domains at once, and (if you provide an Anthropic API key) uses Claude to turn the matched knowledge into clear, conversational, client-ready answers. Without a key, it still works — it just returns the raw matched KT entries instead of a synthesized answer.

---

## 1. What's included

```
qa-knowledge-assistant/
├── data/
│   └── knowledge/
│       ├── gaming.json         (51 entries)
│       ├── ott.json            (10 entries)
│       ├── playwright.json     (10 entries)
│       ├── api.json            (10 entries)
│       ├── sql.json            (10 entries)
│       ├── automation.json     (10 entries)
│       └── qa-process.json     (10 entries)
├── public/
│   ├── index.html      ← chat UI
│   ├── style.css        (navy / teal / gold theme)
│   └── app.js
├── server.js            ← Express backend (loads KB, search, chat API)
├── package.json
├── .env.example
├── .gitignore
└── README.md
```

Every knowledge file follows the same simple schema:

```json
{
  "id": "KT-OTT-002",
  "topic": "Adaptive Bitrate (ABR) Testing",
  "keywords": ["adaptive bitrate testing", "abr testing"],
  "answer": "Full explanation text..."
}
```

**To add a new domain**, just drop a new `yourdomain.json` file (array of objects in this schema) into `data/knowledge/` — no code changes needed. The server auto-loads every `.json` file in that folder on startup, and you can hot-reload without restarting via `POST /api/reload`.

---

## 2. Requirements

- **Node.js 18+** (check with `node -v`). Node 18 is needed because the server uses the built-in global `fetch`.
- An **Anthropic API key** (optional, but recommended) — get one at [console.anthropic.com](https://console.anthropic.com). Without it, the assistant runs in "extractive" mode (returns matched KT text directly, no AI synthesis).

---

## 3. Setup — step by step (VS Code)

1. **Unzip / open the folder** in VS Code:
   `File → Open Folder... → qa-knowledge-assistant`

2. **Open a terminal** in VS Code: `` Ctrl+` `` (or `View → Terminal`)

3. **Install dependencies:**
   ```bash
   npm install
   ```

4. **Configure your API key (optional but recommended):**
   ```bash
   cp .env.example .env
   ```
   Then open `.env` and paste your key:
   ```
   ANTHROPIC_API_KEY=sk-ant-xxxxxxxxxxxxxxxx
   ```

5. **Run it:**
   ```bash
   npm start
   ```
   You should see:
   ```
   [knowledge] Loaded 51 entries from gaming.json
   [knowledge] Loaded 10 entries from ott.json
   ...
   QA Knowledge Assistant running at http://localhost:3000
   AI generation: ENABLED
   ```

6. **Open your browser** to **http://localhost:3000** — the chat UI loads automatically.

That's it. Anyone on your network who can reach that URL/port can use it as their QA Copilot.

### Optional: auto-restart on file changes during development
```bash
npm run dev
```
(uses `nodemon`, already listed as a dev dependency)

---

## 4. How it works

1. **On startup**, `server.js` reads every `.json` file in `data/knowledge/`, tags each entry with its `domain` (the filename, e.g. `ott`), and flattens everything into one in-memory knowledge base.
2. When a question comes in via the chat UI, the server runs a **weighted keyword search** across `topic`, `keywords`, and `answer` fields for every entry, across all domains simultaneously — so a question can match Gaming, SQL, and QA Process entries at once if relevant.
3. The top 5 matches are packaged as **context** and sent to Claude (Anthropic API) along with a system prompt that tells it to act as the internal QA Copilot and ground its answer in that context — this is a lightweight RAG (retrieval-augmented generation) pattern.
4. Claude's synthesized answer is returned to the chat UI along with **source chips** showing which KT topics were used, so answers stay traceable back to your internal documents.
5. If no `ANTHROPIC_API_KEY` is set, step 3–4 are skipped and the top matched entries are returned directly (still fully functional, just not conversational/synthesized).

---

## 5. API endpoints (for testing/integration)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Server status, entry count, domain breakdown, AI enabled flag |
| `GET` | `/api/domains` | List of domains and entry counts |
| `POST` | `/api/search` | `{ "query": "leaderboard" }` → raw matched KT entries, no AI |
| `POST` | `/api/chat` | `{ "message": "How do we test leaderboards?" }` → AI-synthesized (or extractive) answer + sources |
| `POST` | `/api/reload` | Reload all knowledge files from disk without restarting the server |

Example:
```bash
curl -X POST http://localhost:3000/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "How do we test leaderboards?"}'
```

---

## 6. Adding / editing knowledge

- Each domain is just a JSON array of `{ id, topic, keywords, answer }` objects — edit any file directly, or add a brand new file for a new domain (e.g. `security.json`, `mobile.json`).
- Keep `keywords` short, lowercase phrases a user might actually type — they're weighted heavily in search.
- Multi-paragraph answers read best with `\n\n` line breaks between sections (the UI renders these as real paragraph breaks).
- After editing files while the server is running, either restart it or call `POST /api/reload`.

---

## 7. Deploying beyond localhost

This is a plain Node/Express app, so it deploys anywhere Node runs: a company VM, Render, Railway, an internal Docker host, etc. Key things to set in production:
- `ANTHROPIC_API_KEY` as a real environment variable/secret (never commit `.env`)
- `PORT` if your host requires a specific port
- Put it behind your organization's SSO/VPN if it should only be internally accessible — this app has no built-in authentication.

---

## 8. Troubleshooting

- **"Cannot reach server"** in the UI → make sure `npm start` is still running in the terminal.
- **Status badge shows "Extractive mode"** → no `ANTHROPIC_API_KEY` found; check your `.env` file exists and is spelled correctly (must be named exactly `.env`, not `.env.example`).
- **A domain doesn't show up in the sidebar** → check the terminal output on startup for a `[knowledge] Failed to parse ...` error; it means that file isn't valid JSON.
- **Port already in use** → set `PORT=3001` (or any free port) in `.env`.
