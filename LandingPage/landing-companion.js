function setupLandingCompanion({ apiBase, getSession, getAudience, openPrivacyPolicy }) {
  const byId = id => document.getElementById(id);
  const panel = byId('companionPanel');
  const launcher = byId('companionLauncher');
  const launcherTitle = byId('companionLauncherTitle');
  const launcherHint = byId('companionLauncherHint');
  const announcement = byId('companionAnnouncement');
  const tourButton = byId('companionTourButton');
  const thread = byId('companionThread');
  const status = byId('companionChatStatus');
  const form = byId('companionForm');
  const input = byId('companionMessage');
  const sendButton = form.querySelector('button[type="submit"]');
  const guestPath = '/api/landing-companion/messages';
  const guestStorageKey = 'vetintel-companion-guest';
  let guestToken = null;
  try { guestToken = sessionStorage.getItem(guestStorageKey); } catch { /* The open page can still keep a conversation. */ }
  let messages = [];
  let request;
  let poll;
  let happyTimer;
  let loadError = '';
  let session = getSession();

  function bubble(author, body, mine) {
    const message = document.createElement('div');
    message.className = mine ? 'companion-bubble is-mine' : 'companion-bubble';
    const label = document.createElement('strong');
    label.textContent = author;
    const text = document.createElement('p');
    text.textContent = body;
    message.append(label, text);
    return message;
  }

  function renderMessages(records) {
    messages = records;
    const bubbles = [...records].reverse().flatMap(message => [
      bubble('You', message.body, true),
      ...(message.replies || []).map(reply => bubble('VetIntel Super Admin', reply.body, false)),
    ]);
    if (!bubbles.length) {
      bubbles.push(bubble('Pinku', 'Pick a topic and I’ll show you where to go, or send a message to the VetIntel team below.', false));
    }
    thread.replaceChildren(...bubbles);
    thread.scrollTop = thread.scrollHeight;
  }

  async function loadMessages() {
    if (!panel.open) return;
    const token = session?.token || guestToken;
    if (!token) {
      renderMessages([]);
      return;
    }
    request?.abort();
    const controller = new AbortController();
    request = controller;
    try {
      const response = await fetch(apiBase + (session ? '/api/my-messages' : guestPath), {
        headers: { Authorization: 'Bearer ' + token },
        signal: controller.signal,
        cache: 'no-store',
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(result)) throw new Error(result?.error || 'Unable to load messages.');
      if (controller.signal.aborted) return;
      if (loadError && status.textContent === loadError) status.textContent = '';
      loadError = '';
      if (JSON.stringify(result) !== JSON.stringify(messages)) renderMessages(result);
    } catch (error) {
      if (!controller.signal.aborted && !sendButton.disabled) {
        loadError = error.message || 'Unable to load messages.';
        status.textContent = loadError;
      }
    }
  }

  function openConversation() {
    if (session !== getSession()) {
      session = getSession();
      renderMessages([]);
      status.textContent = '';
    }
    panel.showModal();
    byId('companionChatHint').textContent = session
      ? 'Messages and replies appear here while you are signed in.'
      : 'Guest replies are available in this tab. Keep it open to return to your conversation.';
    tourButton.focus();
    void loadMessages();
    poll = window.setInterval(() => { void loadMessages(); }, 15000);
  }

  function showTiredPinku() {
    window.clearTimeout(happyTimer);
    launcher.dataset.mood = 'tired';
    launcher.removeAttribute('aria-haspopup');
    launcherTitle.textContent = 'Pinku is tired';
    launcherHint.textContent = 'Tap to pet her';
    announcement.textContent = 'Pinku is tired. Tap or press Enter on Pinku to pet her.';
    launcher.focus({ preventScroll: true });
  }

  function petPinku() {
    launcher.dataset.mood = 'happy';
    launcher.setAttribute('aria-haspopup', 'dialog');
    launcherTitle.textContent = 'Pinku is happy again!';
    launcherHint.textContent = 'Thanks for petting me!';
    announcement.textContent = 'Pinku is happy again. You can ask her for help.';
    happyTimer = window.setTimeout(() => {
      delete launcher.dataset.mood;
      launcherTitle.textContent = 'Meet Pinku';
      launcherHint.textContent = 'Take a tour or get help';
    }, 3200);
  }

  const startTour = setupLandingTour({ openConversation, openPrivacyPolicy, onTourComplete: showTiredPinku });
  panel.querySelectorAll('[data-pinku-topic]').forEach(button => {
    button.addEventListener('click', () => {
      const origin = panel.querySelector('.companion-pinku').getBoundingClientRect();
      panel.close();
      startTour(button.dataset.pinkuTopic, origin);
    });
  });
  launcher.addEventListener('click', () => {
    if (launcher.dataset.mood === 'tired') petPinku();
    else openConversation();
  });
  panel.addEventListener('close', () => {
    request?.abort();
    window.clearInterval(poll);
  });
  renderMessages([]);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body) {
      status.textContent = 'Enter a message before sending.';
      input.focus();
      return;
    }
    if (sendButton.disabled) return;
    const sender = session;
    const token = sender?.token || guestToken;
    sendButton.disabled = true;
    status.textContent = 'Sending…';
    try {
      const response = await fetch(apiBase + (sender ? '/api/messages' : guestPath), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: JSON.stringify(sender ? { body, audience: getAudience(), subject: 'Landing page help' } : { body }),
      });
      const result = await response.json().catch(() => null);
      const message = sender ? result : result?.message;
      if (!response.ok || !message?.id) throw new Error(result?.error || 'Unable to send your message.');
      if (!sender) {
        guestToken = result.conversationToken;
        try { sessionStorage.setItem(guestStorageKey, guestToken); } catch { /* Keep the key in memory. */ }
      }
      if (sender !== session) return;
      input.value = '';
      status.textContent = 'Message sent.';
      renderMessages([message, ...messages.filter(item => item.id !== message.id)]);
      void loadMessages();
    } catch (error) {
      if (sender === session) status.textContent = error.message || 'Unable to send your message.';
    } finally {
      sendButton.disabled = false;
    }
  });

  return {
    resetSession() {
      panel.close();
      session = getSession();
      input.value = '';
      status.textContent = '';
      renderMessages([]);
    },
  };
}
