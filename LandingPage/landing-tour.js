function setupLandingTour({ openConversation, openPrivacyPolicy, onTourComplete }) {
  const tour = document.getElementById('companionTour');
  const card = document.getElementById('companionTourCard');
  const avatar = document.getElementById('companionTourAvatar');
  const runner = document.getElementById('companionTourRunner');
  const spotlight = document.getElementById('companionSpotlight');
  const pause = document.getElementById('companionPause');
  const done = document.getElementById('companionDone');
  const actionLinks = document.getElementById('companionStepActions');
  const stepCount = document.getElementById('companionStepCount');
  const stepTitle = document.getElementById('companionStepTitle');
  const stepText = document.getElementById('companionStepText');
  const hint = document.getElementById('companionTourHint');
  const launcherPinku = document.querySelector('#companionLauncher .companion-pinku');
  const nav = document.querySelector('.nav');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const topics = {
    apply: { selector: '#applyNowBtn', title: 'Apply for Your Clinic', text: 'Enter your clinic and applicant details, review them, and send your application to Super Admin.', actions: [{ selector: '#applyNowBtn', label: 'Open clinic application' }] },
    demo: { selector: '#requestDemoWorkflow', title: 'Request a Demo', text: 'Leave your contact details and suggest a schedule. The VetIntel team will contact you to arrange the demo.', actions: [{ selector: '#requestDemoWorkflow', label: 'Open demo request' }] },
    petwatch: { selector: '#pet-guide-title', title: 'Get Started with PetWatch', text: 'Connect your pet to a participating clinic to request appointments, get reminders, and see care updates.' },
    privacy: { selector: '#privacyNoticeBtn', title: 'Privacy Policy', text: 'Read how VetIntel uses information, who can access it, and what rights you have.', actions: [{ selector: '#privacyNoticeBtn', label: 'Open Privacy Policy', run: openPrivacyPolicy }] },
  };
  const overview = [
    { selector: '#top h1', title: 'Welcome to VetIntel', text: 'Hi, I’m Pinku! From the home page, you can explore VetIntel, apply for clinic access, or ask for a demo.' },
    { selector: '#about-title', title: 'About VetIntel', text: 'VetIntel helps participating clinics in Santa Maria, Bulacan organize patient care and track shared disease trends.' },
    { selector: '#features-title', title: 'Features', text: 'Clinics can manage appointments, patient records, billing, inventory, and disease monitoring in one place.' },
    { selector: '#clinic-guide-title', title: 'How It Works', text: 'Apply for clinic access and wait for Super Admin to review it. Once approved, your administrator completes account setup before activation.' },
    {
      selector: '.final-cta > .container',
      title: 'Ready to Get Started?',
      text: 'Ready to give it a try? Apply for your clinic, or request a demo and the VetIntel team will walk you through it.',
      invite: true,
      dwell: 12000,
      actions: [
        { selector: '#getStartedTodayBtn', label: 'Apply for your clinic' },
        { selector: '#requestDemoBtn2', label: 'Request a demo' },
      ],
    },
    {
      selector: '#contact .footer-top',
      title: 'Find Your Way from the Footer',
      text: 'The Platform links take you back to About, Features, and How It Works. Under Resources, you can read the Privacy Notice and Terms of Service.',
      actions: [
        { selector: '#privacyPolicyLink', label: 'Read Privacy Notice' },
        { selector: '#termsLink', label: 'Read Terms of Service' },
      ],
    },
  ];
  let steps = [];
  let index = 0;
  let paused = false;
  let advanceTimer;
  let turnTimer;
  let traveling = false;
  let travelVersion = 0;
  let frame = 0;
  let runAnimation;
  let afterClose;

  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  const canAnimate = () => !reduceMotion.matches && typeof runner.animate === 'function';

  function placeGuide(target, scrollOffset = 0) {
    const rect = target.getBoundingClientRect();
    const width = tour.clientWidth;
    const height = tour.clientHeight;
    const edge = 12;
    const gap = 15;
    const x = clamp(rect.left - 7, 4, width - 6);
    const y = clamp(rect.top - scrollOffset - 7, 4, height - 6);
    const right = clamp(rect.right + 7, x + 2, width - 4);
    const bottom = clamp(rect.bottom - scrollOffset + 7, y + 2, height - 4);
    Object.assign(spotlight.style, { left: x + 'px', top: y + 'px', width: (right - x) + 'px', height: (bottom - y) + 'px' });

    const cardWidth = card.offsetWidth;
    const cardHeight = card.offsetHeight;
    let cardX = (x + right - cardWidth) / 2;
    let cardY = bottom + gap;
    if (width - right >= cardWidth + gap + edge) {
      cardX = right + gap;
      cardY = (y + bottom - cardHeight) / 2;
    } else if (x >= cardWidth + gap + edge) {
      cardX = x - cardWidth - gap;
      cardY = (y + bottom - cardHeight) / 2;
    } else if (height - bottom < cardHeight + gap + edge && y > height - bottom) {
      cardY = y - cardHeight - gap;
    }
    card.style.left = clamp(cardX, edge, width - cardWidth - edge) + 'px';
    card.style.top = clamp(cardY, edge, height - cardHeight - edge) + 'px';
  }

  function runBetween(origin, destination) {
    const half = runner.offsetWidth / 2;
    const leftEdge = half;
    const rightEdge = tour.clientWidth - half;
    const point = rect => ({
      x: clamp(rect.left + rect.width / 2, leftEdge, rightEdge),
      y: clamp(rect.top + rect.height / 2, half, tour.clientHeight - half),
    });
    const from = point(origin);
    const to = point(destination);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    if (distance < 100) {
      const roomOnRight = rightEdge - middle.x;
      const roomOnLeft = middle.x - leftEdge;
      middle.x += roomOnRight >= roomOnLeft ? Math.min(105, roomOnRight) : -Math.min(105, roomOnLeft);
    }

    runner.style.left = (from.x - half) + 'px';
    runner.style.top = (from.y - half) + 'px';
    const pose = (p, scale) => ({ transform: 'translate(' + (p.x - from.x) + 'px, ' + (p.y - from.y) + 'px) scale(' + scale + ')' });
    const duration = clamp(680 + distance * .4, 860, 1250);
    const firstDirection = middle.x < from.x ? 'left' : 'right';
    const secondDirection = to.x < middle.x ? 'left' : 'right';
    runner.dataset.direction = firstDirection;
    if (firstDirection !== secondDirection) {
      turnTimer = window.setTimeout(() => { runner.dataset.direction = secondDirection; }, duration / 2);
    }
    runAnimation = runner.animate([
      pose(from, origin.width / runner.offsetWidth), pose(middle, 1), pose(to, destination.width / runner.offsetWidth),
    ], { duration, easing: 'ease-in-out', fill: 'forwards' });
    return runAnimation.finished.catch(() => {});
  }

  function showActions(actions = []) {
    const hadFocus = actionLinks.contains(document.activeElement);
    const buttons = actions.flatMap(({ selector, label, run }) => {
      const target = document.querySelector(selector);
      if (!target) return [];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'companion-tour-link';
      button.textContent = label;
      button.addEventListener('click', () => {
        if (traveling) return;
        afterClose = () => {
          target.focus({ preventScroll: true });
          if (run) run();
          else target.click();
        };
        tour.close('action');
      });
      return [button];
    });
    actionLinks.replaceChildren(...buttons);
    if (hadFocus) done.focus({ preventScroll: true });
  }

  async function travelToStep(origin) {
    const version = ++travelVersion;
    const current = steps[index];
    runAnimation?.cancel();
    const motion = canAnimate();
    traveling = true;
    tour.removeAttribute('data-invite');
    tour.toggleAttribute('data-traveling', motion);
    runner.hidden = !motion;
    stepCount.textContent = steps.length > 1 ? 'Quick tour · ' + (index + 1) + ' of ' + steps.length : 'Pinku’s guide';
    stepTitle.textContent = current.title;
    stepText.textContent = current.text;
    showActions(current.actions);
    pause.hidden = index === steps.length - 1;
    done.textContent = steps.length > 1 && pause.hidden ? 'Finish tour' : 'Back to Pinku';
    hint.textContent = pause.hidden ? 'Tap outside to end the guide.'
      : 'Tap outside or press the right arrow key to continue.';
    if (pause.hidden && document.activeElement === pause) {
      done.focus({ preventScroll: true });
    }

    const navBottom = Math.max(0, nav.getBoundingClientRect().bottom);
    const targetTop = window.scrollY + current.target.getBoundingClientRect().top;
    const scrollTop = clamp(targetTop - navBottom - 35, 0, document.documentElement.scrollHeight - tour.clientHeight);
    if (motion) placeGuide(current.target, scrollTop - window.scrollY);
    const running = motion ? runBetween(origin, avatar.getBoundingClientRect()) : null;
    window.scrollTo({ top: scrollTop, behavior: motion ? 'smooth' : 'instant' });
    if (running) await running;
    if (version !== travelVersion) return;
    if (Math.abs(window.scrollY - scrollTop) > 2) window.scrollTo({ top: scrollTop, behavior: 'instant' });
    placeGuide(current.target);
    runner.hidden = true;
    window.clearTimeout(turnTimer);
    runAnimation?.cancel();
    traveling = false;
    tour.removeAttribute('data-traveling');
    tour.toggleAttribute('data-invite', Boolean(current.invite));
    if (motion && !reduceMotion.matches) {
      card.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 200, easing: 'ease-out' });
    }
    scheduleAdvance();
  }

  function advance() {
    if (!tour.open || traveling || index >= steps.length - 1) return false;
    window.clearTimeout(advanceTimer);
    index += 1;
    void travelToStep(avatar.getBoundingClientRect());
    return true;
  }

  function scheduleAdvance() {
    window.clearTimeout(advanceTimer);
    if (!tour.open || traveling || paused || index >= steps.length - 1) return;
    advanceTimer = window.setTimeout(advance, steps[index].dwell ?? 7000);
  }

  async function continueFromOutside() {
    if (!tour.open || traveling || advance()) return;
    if (canAnimate()) {
      const version = ++travelVersion;
      traveling = true;
      tour.setAttribute('data-traveling', '');
      runner.hidden = false;
      await runBetween(avatar.getBoundingClientRect(), launcherPinku.getBoundingClientRect());
      if (version !== travelVersion) return;
    }
    tour.close();
  }

  function reposition() {
    if (!tour.open || traveling) return;
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(() => {
      if (tour.open && !traveling) placeGuide(steps[index].target);
    });
  }

  pause.addEventListener('click', () => {
    paused = !paused;
    pause.textContent = paused ? 'Resume' : 'Pause';
    scheduleAdvance();
  });
  done.addEventListener('click', () => {
    if (steps.length > 1 && index === steps.length - 1) {
      void continueFromOutside();
      return;
    }
    afterClose = openConversation;
    tour.close();
  });
  tour.addEventListener('click', event => {
    if (event.target === tour) void continueFromOutside();
  });
  tour.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight' && advance()) event.preventDefault();
  });
  tour.addEventListener('close', () => {
    travelVersion += 1;
    traveling = false;
    runner.hidden = true;
    tour.removeAttribute('data-traveling');
    tour.removeAttribute('data-invite');
    runAnimation?.cancel();
    window.clearTimeout(advanceTimer);
    window.clearTimeout(turnTimer);
    window.cancelAnimationFrame(frame);
    const callback = afterClose;
    afterClose = null;
    if (steps.length > 1 && index === steps.length - 1) onTourComplete();
    if (callback) callback();
  });
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, { passive: true });
  reduceMotion.addEventListener('change', event => {
    if (event.matches) runAnimation?.cancel();
  });

  return (topic, origin) => {
    const selection = topic === 'all' ? overview : [topics[topic]].filter(Boolean);
    steps = selection.map(step => ({ ...step, target: document.querySelector(step.selector) })).filter(step => step.target);
    if (!steps.length) return;
    index = 0;
    paused = false;
    pause.textContent = 'Pause';
    tour.showModal();
    void travelToStep(origin);
  };
}
