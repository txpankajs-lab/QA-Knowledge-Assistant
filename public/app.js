const messagesEl = document.getElementById('messages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const clearBtn = document.getElementById('clearBtn');
const domainListEl = document.getElementById('domainList');
const statusBadge = document.getElementById('statusBadge');
const promptList = document.getElementById('promptList');

let conversationStarted = false;

// ---------------------------------------------------------------------------
// Init: health check + domain list
// ---------------------------------------------------------------------------

async function init() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();

    if (data.aiEnabled) {
      statusBadge.textContent = `● AI Enabled · ${data.entriesLoaded} KT entries`;
      statusBadge.className = 'status-badge status-ok';
    } else {
      statusBadge.textContent = `● Extractive mode (no API key) · ${data.entriesLoaded} entries`;
      statusBadge.className = 'status-badge status-warn';
    }

    renderDomains(data.domains || {});
  } catch (err) {
    statusBadge.textContent = '● Cannot reach server';
    statusBadge.className = 'status-badge status-warn';
    domainListEl.innerHTML = '<div class="domain-loading">Server unreachable</div>';
  }
}

function renderDomains(domains) {
  const entries = Object.entries(domains);
  if (entries.length === 0) {
    domainListEl.innerHTML = '<div class="domain-loading">No knowledge files found</div>';
    return;
  }
  domainListEl.innerHTML = '';
  entries
    .sort((a, b) => b[1] - a[1])
    .forEach(([domain, count]) => {
      const div = document.createElement('div');
      div.className = 'domain-item';
      div.innerHTML = `<span>${formatDomainName(domain)}</span><span class="count">${count}</span>`;
      div.addEventListener('click', () => {
        chatInput.value = `Explain ${formatDomainName(domain)} testing`;
        chatInput.focus();
      });
      domainListEl.appendChild(div);
    });
}

function formatDomainName(domain) {
  const map = {
    gaming: 'Gaming',
    ott: 'OTT',
    playwright: 'Playwright',
    api: 'API',
    sql: 'SQL',
    automation: 'Automation',
    'qa-process': 'QA Process',
  };
  if (map[domain]) return map[domain];
  return domain
    .split(/[-_]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Chat rendering
// ---------------------------------------------------------------------------

function clearWelcome() {
  if (!conversationStarted) {
    messagesEl.innerHTML = '';
    conversationStarted = true;
  }
}

function addUserMessage(text) {
  clearWelcome();
  const div = document.createElement('div');
  div.className = 'msg user';
  div.innerHTML = `<div class="bubble"></div>`;
  div.querySelector('.bubble').textContent = text;
  messagesEl.appendChild(div);
  scrollToBottom();
}

function addTypingIndicator() {
  clearWelcome();
  const div = document.createElement('div');
  div.className = 'msg assistant';
  div.id = 'typingIndicator';
  div.innerHTML = `<div class="bubble"><div class="typing"><span></span><span></span><span></span></div></div>`;
  messagesEl.appendChild(div);
  scrollToBottom();
}

function removeTypingIndicator() {
  const el = document.getElementById('typingIndicator');
  if (el) el.remove();
}

function addAssistantMessage(reply, sources, aiGenerated, errorText) {
  clearWelcome();
  const div = document.createElement('div');
  div.className = 'msg assistant';

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = errorText || reply;
  div.appendChild(bubble);

  if (!aiGenerated && !errorText) {
    const note = document.createElement('div');
    note.className = 'fallback-note';
    note.textContent = 'Extractive answer (set ANTHROPIC_API_KEY for AI-synthesized responses)';
    div.appendChild(note);
  }

  if (sources && sources.length > 0) {
    const sourcesEl = document.createElement('div');
    sourcesEl.className = 'sources';
    sources.forEach((s) => {
      const chip = document.createElement('span');
      chip.className = 'source-chip';
      chip.innerHTML = `${escapeHtml(s.topic)}<span class="domain-tag">· ${formatDomainName(s.domain)}</span>`;
      sourcesEl.appendChild(chip);
    });
    div.appendChild(sourcesEl);
  }

  messagesEl.appendChild(div);
  scrollToBottom();
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

// ---------------------------------------------------------------------------
// Send message
// ---------------------------------------------------------------------------

async function sendMessage(text) {
  addUserMessage(text);
  addTypingIndicator();
  sendBtn.disabled = true;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text }),
    });
    const data = await res.json();
    removeTypingIndicator();

    if (!res.ok) {
      addAssistantMessage(null, data.sources || [], false, data.error || 'Something went wrong.');
      return;
    }

    addAssistantMessage(data.reply, data.sources, data.aiGenerated);
  } catch (err) {
    removeTypingIndicator();
    addAssistantMessage(null, [], false, 'Could not reach the server. Is it running?');
  } finally {
    sendBtn.disabled = false;
  }
}

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  autoResize();
  sendMessage(text);
});

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

function autoResize() {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + 'px';
}
chatInput.addEventListener('input', autoResize);

clearBtn.addEventListener('click', () => {
  conversationStarted = false;
  messagesEl.innerHTML = `
    <div class="welcome">
      <div class="welcome-icon">🧭</div>
      <h2>Welcome to the QA Copilot</h2>
      <p>Ask a question, pick a domain, or try one of the suggestions on the left. Every answer is grounded in your team's internal KT knowledge base — sources are shown below each reply.</p>
    </div>`;
});

promptList.addEventListener('click', (e) => {
  const btn = e.target.closest('.prompt-chip');
  if (!btn) return;
  const prompt = btn.getAttribute('data-prompt');
  chatInput.value = prompt;
  chatForm.requestSubmit();
});

init();
