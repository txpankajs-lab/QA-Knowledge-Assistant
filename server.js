require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';
const KNOWLEDGE_DIR = path.join(__dirname, 'data', 'knowledge');

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Knowledge base loading
// ---------------------------------------------------------------------------

let knowledgeBase = []; // flat array of { id, topic, keywords, answer, domain, sourceFile }
let domainStats = {};   // { domain: count }

function loadKnowledgeBase() {
  const entries = [];
  const stats = {};

  if (!fs.existsSync(KNOWLEDGE_DIR)) {
    console.warn(`[knowledge] Directory not found: ${KNOWLEDGE_DIR}`);
    knowledgeBase = [];
    domainStats = {};
    return;
  }

  const files = fs
    .readdirSync(KNOWLEDGE_DIR)
    .filter((f) => f.toLowerCase().endsWith('.json'));

  for (const file of files) {
    const domain = path.basename(file, '.json');
    const fullPath = path.join(KNOWLEDGE_DIR, file);
    try {
      const raw = fs.readFileSync(fullPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        console.warn(`[knowledge] Skipping ${file}: expected a JSON array at top level`);
        continue;
      }
      let count = 0;
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        entries.push({
          id: item.id || `${domain}-${count}`,
          topic: item.topic || 'Untitled',
          keywords: Array.isArray(item.keywords) ? item.keywords : [],
          answer: item.answer || '',
          domain,
          sourceFile: file,
        });
        count++;
      }
      stats[domain] = count;
      console.log(`[knowledge] Loaded ${count} entries from ${file}`);
    } catch (err) {
      console.error(`[knowledge] Failed to parse ${file}:`, err.message);
    }
  }

  knowledgeBase = entries;
  domainStats = stats;
  console.log(`[knowledge] Total entries loaded: ${entries.length} across ${files.length} files`);
}

loadKnowledgeBase();

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

function stem(word) {
  // Very lightweight stemmer: just enough to match common plurals/verb forms
  // against the knowledge base without pulling in a full NLP dependency.
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .map(stem);
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of',
  'in', 'on', 'for', 'and', 'or', 'how', 'what', 'do', 'does', 'we',
  'our', 'i', 'you', 'your', 'this', 'that', 'with', 'about', 'explain',
  'can', 'please', 'me', 'us', 'it', 'my',
]);

function searchKnowledge(query, topN = 6) {
  const queryTokens = tokenize(query).filter((t) => !STOPWORDS.has(t));
  if (queryTokens.length === 0) return [];

  const scored = knowledgeBase.map((entry) => {
    let score = 0;
    const topicTokens = tokenize(entry.topic);
    const answerTokens = tokenize(entry.answer);
    const keywordTokens = entry.keywords.flatMap((k) => tokenize(k));

    for (const qt of queryTokens) {
      if (topicTokens.includes(qt)) score += 4;
      if (keywordTokens.includes(qt)) score += 5;
      if (answerTokens.includes(qt)) score += 1;

      // partial / substring boost for keyword phrases
      for (const kw of entry.keywords) {
        if (kw.toLowerCase().includes(qt)) score += 2;
      }
      if (entry.topic.toLowerCase().includes(qt)) score += 2;
    }

    // Full-phrase bonus: exact keyword phrase match against the raw query
    const lowerQuery = query.toLowerCase();
    for (const kw of entry.keywords) {
      if (lowerQuery.includes(kw.toLowerCase())) score += 8;
    }

    return { entry, score };
  });

  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .map((s) => ({ ...s.entry, score: s.score }));
}

// ---------------------------------------------------------------------------
// Anthropic API call
// ---------------------------------------------------------------------------

async function callClaude(systemPrompt, userMessage) {
  if (!ANTHROPIC_API_KEY) {
    throw new Error('NO_API_KEY');
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 1500,
      system: systemPrompt,
      messages: [{ role: 'user', content: userMessage }],
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Anthropic API error ${response.status}: ${text}`);
  }

  const data = await response.json();
  const textBlocks = (data.content || [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text);
  return textBlocks.join('\n').trim();
}

function buildSystemPrompt(contextEntries) {
  const contextText = contextEntries
    .map(
      (e, i) =>
        `[${i + 1}] Domain: ${e.domain} | Topic: ${e.topic}\n${e.answer}`
    )
    .join('\n\n---\n\n');

  return `You are the "QA Knowledge Assistant" - an internal QA Copilot for a Testing Center of Excellence covering Gaming, OTT/Streaming, Playwright automation, API testing, SQL for QA, general Test Automation, and QA Process domains.

You help QA engineers, test leads, and managers by answering questions, explaining concepts in plain language, generating test cases, drafting test strategies, and summarizing knowledge from the organization's internal KT (Knowledge Transfer) documents.

Below is relevant context retrieved from the internal knowledge base. Use it as your primary source of truth when it's relevant to the question. If the retrieved context doesn't fully cover the question, you may supplement with your own general QA expertise, but prioritize and stay consistent with the internal context when it applies.

When the user asks you to generate test cases, structure them clearly (numbered, with a short title, steps, and expected result). When asked to explain a topic, be clear and structured but conversational - this is an internal tool for busy QA professionals, not a formal document. When relevant, mention which internal topic(s) you drew from.

RETRIEVED CONTEXT:
${contextText || '(No directly matching internal knowledge base entries were found for this query - answer using general QA expertise, and mention that no specific KT document matched.)'}`;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    entriesLoaded: knowledgeBase.length,
    domains: domainStats,
    aiEnabled: Boolean(ANTHROPIC_API_KEY),
  });
});

app.get('/api/domains', (req, res) => {
  res.json({ domains: domainStats });
});

app.post('/api/reload', (req, res) => {
  loadKnowledgeBase();
  res.json({ status: 'reloaded', entriesLoaded: knowledgeBase.length, domains: domainStats });
});

app.post('/api/search', (req, res) => {
  const { query, topN } = req.body || {};
  if (!query || typeof query !== 'string') {
    return res.status(400).json({ error: 'query is required' });
  }
  const results = searchKnowledge(query, topN || 8);
  res.json({ query, results });
});

app.post('/api/chat', async (req, res) => {
  const { message } = req.body || {};
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'message is required' });
  }

  const contextEntries = searchKnowledge(message, 5);
  const sources = contextEntries.map((e) => ({
    id: e.id,
    topic: e.topic,
    domain: e.domain,
    score: e.score,
  }));

  // If no API key configured, fall back to extractive answer from KT entries.
  if (!ANTHROPIC_API_KEY) {
    if (contextEntries.length === 0) {
      return res.json({
        reply:
          "I couldn't find anything matching that in the knowledge base so I can't fall back to a general answer.",
        sources: [],
        aiGenerated: false,
      });
    }
    const extractive = contextEntries
      .slice(0, 3)
      .map((e) => `**${e.topic}** (${e.domain})\n\n${e.answer}`)
      .join('\n\n---\n\n');
    return res.json({
      reply: extractive,
      sources,
      aiGenerated: false,
    });
  }

  try {
    const systemPrompt = buildSystemPrompt(contextEntries);
    const reply = await callClaude(systemPrompt, message);
    res.json({ reply, sources, aiGenerated: true });
  } catch (err) {
    console.error('[chat] Error calling Claude:', err.message);
    res.status(500).json({
      error: 'Failed to generate AI response',
      details: err.message,
      sources,
    });
  }
});

app.listen(PORT, () => {
  console.log(`\nQA Knowledge Assistant running at http://localhost:${PORT}`);
  console.log(`AI generation: ${ANTHROPIC_API_KEY ? 'ENABLED' : 'DISABLED (set ANTHROPIC_API_KEY in .env)'}\n`);
});
