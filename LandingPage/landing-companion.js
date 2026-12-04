function setupLandingCompanion({ apiBase, getSession, getAudience }) {
  const byId = id => document.getElementById(id);
  const panel = byId('companionPanel');
  const launcher = byId('companionLauncher');
  const launcherTitle = byId('companionLauncherTitle');
  const launcherHint = byId('companionLauncherHint');
  const announcement = byId('companionAnnouncement');
  const greeting = byId('companionGreeting');
  const waiting = byId('companionWaiting');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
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
  const bellyRubDuration = 1350;
  let greetingTimer;
  let panelAnimation;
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
      const welcome = bubble('Pinku', 'Pick a topic and I’ll guide you to the right section, or send a message to the VetIntel team below.', false);
      const portrait = document.createElement('span');
      portrait.className = 'companion-pinku';
      portrait.setAttribute('aria-hidden', 'true');
      const copy = document.createElement('div');
      copy.append(...welcome.childNodes);
      welcome.classList.add('companion-welcome');
      welcome.append(portrait, copy);
      bubbles.push(welcome);
    }
    thread.replaceChildren(...bubbles);
    thread.scrollTop = thread.scrollHeight;
  }

  async function loadMessages(showWaiting = false) {
    if (!panel.open) return;
    const token = session?.token || guestToken;
    if (!token) {
      renderMessages([]);
      return;
    }
    request?.abort();
    const controller = new AbortController();
    request = controller;
    waiting.hidden = !showWaiting;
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
    } finally {
      if (request === controller) waiting.hidden = true;
    }
  }

  function hideGreeting() {
    window.clearTimeout(greetingTimer);
    greeting.hidden = true;
    launcher.removeAttribute('data-greeting');
  }

  function animatePanel(closing) {
    panelAnimation?.cancel();
    panelAnimation = null;
    if (reduceMotion.matches || typeof panel.animate !== 'function') return null;
    const from = launcher.getBoundingClientRect();
    const to = panel.getBoundingClientRect();
    const compact = {
      opacity: 0,
      transform: `translate(${from.right - to.right}px, ${from.bottom - to.bottom}px) scale(${from.width / to.width}, ${from.height / to.height})`,
      borderRadius: '48px',
    };
    const expanded = { opacity: 1, transform: 'none', borderRadius: '22px' };
    panelAnimation = panel.animate(closing ? [expanded, compact] : [compact, expanded], {
      duration: closing ? 220 : 300,
      easing: 'cubic-bezier(.2,.75,.25,1)',
      fill: closing ? 'forwards' : 'none',
    });
    return panelAnimation;
  }

  function minimizePanel() {
    if (!panel.open || panel.hasAttribute('data-minimizing')) return;
    panel.setAttribute('data-minimizing', '');
    const animation = animatePanel(true);
    const finish = () => {
      if (!panel.open) return;
      panel.close();
      launcher.focus({ preventScroll: true });
    };
    if (animation) animation.finished.then(finish, () => {});
    else finish();
  }

  function openConversation() {
    if (panel.open) return;
    hideGreeting();
    if (session !== getSession()) {
      session = getSession();
      renderMessages([]);
      status.textContent = '';
    }
    panel.showModal();
    animatePanel(false);
    byId('companionChatHint').textContent = session
      ? 'Messages and replies are linked to your account.'
      : 'Guest replies stay in this tab.';
    tourButton.focus();
    void loadMessages(true);
    poll = window.setInterval(() => { void loadMessages(); }, 15000);
  }

  function showTiredPinku() {
    window.clearTimeout(happyTimer);
    launcher.dataset.mood = 'tired';
    launcher.setAttribute('data-celebrating', '');
    happyTimer = window.setTimeout(() => launcher.removeAttribute('data-celebrating'), 560);
    launcher.removeAttribute('aria-haspopup');
    launcherTitle.textContent = 'Pinku is tired';
    launcherHint.textContent = 'Pet Pinku';
    announcement.textContent = 'Pinku is tired. Choose Pet Pinku to help her recharge.';
    launcher.focus({ preventScroll: true });
  }

  function petPinku() {
    window.clearTimeout(happyTimer);
    launcher.removeAttribute('data-celebrating');
    launcher.dataset.mood = 'belly-up';
    launcherTitle.textContent = 'Belly rubs!';
    launcherHint.textContent = 'Pinku is enjoying her rub';
    announcement.textContent = 'Pinku lies on her back for a belly rub.';
    happyTimer = window.setTimeout(showHappyPinku, bellyRubDuration);
  }

  function showHappyPinku() {
    launcher.dataset.mood = 'happy';
    launcher.setAttribute('aria-haspopup', 'dialog');
    launcherTitle.textContent = 'Pinku is happy again!';
    launcherHint.textContent = 'I’m ready to explore again!';
    announcement.textContent = 'Pinku is happy again. You can ask her for help.';
    happyTimer = window.setTimeout(() => {
      delete launcher.dataset.mood;
      launcherTitle.textContent = 'Meet Pinku';
      launcherHint.textContent = 'Take a tour or get help';
    }, 3200);
  }

  const startTour = setupLandingTour({ openConversation, onTourComplete: showTiredPinku });
  document.querySelectorAll('.companion-form-mascot').forEach(mascot => {
    let bellyRubTimer;
    mascot.addEventListener('click', () => {
      window.clearTimeout(bellyRubTimer);
      mascot.setAttribute('data-belly-up', '');
      bellyRubTimer = window.setTimeout(() => mascot.removeAttribute('data-belly-up'), bellyRubDuration);
    });
  });
  panel.querySelectorAll('[data-pinku-topic]').forEach(button => {
    button.addEventListener('click', () => {
      const origin = panel.querySelector('.companion-pinku').getBoundingClientRect();
      panel.close();
      startTour(button.dataset.pinkuTopic, origin);
    });
  });
  launcher.addEventListener('click', () => {
    if (launcher.dataset.mood === 'tired') petPinku();
    else if (launcher.dataset.mood !== 'belly-up') openConversation();
  });
  byId('companionMinimize').addEventListener('click', minimizePanel);
  panel.addEventListener('cancel', event => {
    event.preventDefault();
    minimizePanel();
  });
  panel.addEventListener('click', event => {
    if (event.target !== panel) return;
    const box = panel.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) {
      minimizePanel();
    }
  });
  panel.addEventListener('close', () => {
    panelAnimation?.cancel();
    panel.removeAttribute('data-minimizing');
    request?.abort();
    waiting.hidden = true;
    window.clearInterval(poll);
  });
  renderMessages([]);
  const queueGreeting = () => {
    const intro = byId('landingIntro');
    if (intro?.open) {
      intro.addEventListener('close', queueGreeting, { once: true });
      return;
    }
    launcher.setAttribute('data-entered', '');
    greetingTimer = window.setTimeout(() => {
      if (panel.open || document.querySelector('dialog[open], .registration-modal.is-open, .demo-modal.is-open')) return;
      greeting.hidden = false;
      launcher.setAttribute('data-greeting', '');
      announcement.textContent = greeting.textContent;
      greetingTimer = window.setTimeout(hideGreeting, 5200);
    }, 1100);
  };
  if (document.readyState === 'complete') queueGreeting();
  else window.addEventListener('load', queueGreeting, { once: true });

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
      void loadMessages(true);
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
