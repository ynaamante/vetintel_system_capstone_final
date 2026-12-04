function setupLandingTour({ openConversation, onTourComplete }) {
  const tour = document.getElementById('companionTour');
  const card = document.getElementById('companionTourCard');
  const avatar = document.getElementById('companionTourAvatar');
  const runner = document.getElementById('companionTourRunner');
  const spotlight = document.getElementById('companionSpotlight');
  const pause = document.getElementById('companionPause');
  const done = document.getElementById('companionDone');
  const doneLabel = document.getElementById('companionDoneLabel');
  const summaryIcons = document.getElementById('companionSummaryIcons').content;
  done.prepend(summaryIcons.querySelector('[data-icon="explore"]').cloneNode(true));
  done.append(summaryIcons.querySelector('[data-icon="arrow"]').cloneNode(true));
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
    petwatch: { selector: '.pet-guide-layout', title: 'Get Started with PetWatch', text: 'Connect your pet to a participating clinic to request appointments, get reminders, and see care updates.' },
    privacy: { selector: '#privacyNoticeBtn', title: 'Privacy Notice', text: 'Read how VetIntel uses information, who can access it, and what rights you have.', actions: [{ selector: '#privacyNoticeBtn', label: 'Open Privacy Notice' }] },
  };
  const overview = [
    { selector: '#tourHomeIntro', title: 'Welcome to VetIntel', text: 'VetIntel brings clinic operations, digital patient records, and disease monitoring together in one platform, helping veterinary clinics manage their daily responsibilities.' },
    { selector: '.about-chart', title: 'Reported Confirmed Cases per Week', text: 'Participating clinics in Santa Maria, Bulacan can review shared counts of confirmed infectious disease cases to better understand local disease trends. This chart uses sample data to demonstrate how it works.' },
    { selector: '.showcase-main > .showcase-card:has(.art-monitoring, .art-signals)', title: 'Disease Monitoring and Signal Review', text: 'VetIntel helps clinics monitor reported infectious disease cases and identify potential disease signals. Veterinarians can review these signals before sending appropriate health advisories to pet owners.' },
    { selector: '.showcase-secondary', title: 'Daily Clinic Operations', text: 'From scheduling appointments and organizing medical records to managing billing, inventory, and staff access, VetIntel brings essential clinic management tasks into one place.' },
    { selector: '.clinic-steps', title: 'How It Works', text: 'Getting started is simple. Submit your clinic application, complete the approval and setup process, and begin managing your clinic operations and monitoring disease trends.' },
    { selector: '.pet-guide-layout', title: 'Connecting with Pet Owners', text: "VetIntel also connects clinics with pet owners through the mobile app. Pet owners can request appointments, receive medication reminders, view their pet's health records, and stay informed about health advisories." },
    { selector: '.privacy-summary', title: 'Private Records and Shared Case Counts', text: "Your clinic's individual patient records are kept separate from shared disease monitoring. Participating clinics can review eligible grouped case counts without receiving individual patient records or pet owner details." },
    {
      selector: '.final-cta > .container',
      title: 'Ready to Get Started?',
      text: "Ready to explore VetIntel? Apply for clinic access to get started, or request a demo if you'd like to see how the system works before applying.",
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
  let showingSummary = false;
  let completed = false;

  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  const canAnimate = () => !reduceMotion.matches && typeof runner.animate === 'function';

  function getTargetBounds(targets) {
    const rects = targets.map(target => target.getBoundingClientRect());
    return {
      left: Math.min(...rects.map(rect => rect.left)),
      top: Math.min(...rects.map(rect => rect.top)),
      right: Math.max(...rects.map(rect => rect.right)),
      bottom: Math.max(...rects.map(rect => rect.bottom)),
    };
  }

  function placeGuide(targets, scrollOffset = 0) {
    const rect = getTargetBounds(targets);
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
    const avatarGap = 8;
    const avatarSpace = avatar.offsetHeight + avatarGap;
    let cardX = (x + right - cardWidth) / 2;
    let cardY = bottom + gap;
    let avatarBelow = true;
    if (width - right >= cardWidth + gap + edge) {
      cardX = right + gap;
      cardY = (y + bottom - cardHeight) / 2;
      avatarBelow = cardY < edge + avatarSpace;
    } else if (x >= cardWidth + gap + edge) {
      cardX = x - cardWidth - gap;
      cardY = (y + bottom - cardHeight) / 2;
      avatarBelow = cardY < edge + avatarSpace;
    } else if (height - bottom < cardHeight + avatarSpace + gap + edge && y > height - bottom) {
      cardY = y - cardHeight - gap;
      avatarBelow = false;
    }
    cardX = clamp(cardX, edge, width - cardWidth - edge);
    cardY = clamp(cardY, edge + (avatarBelow ? 0 : avatarSpace),
      height - cardHeight - edge - (avatarBelow ? avatarSpace : 0));
    card.style.left = cardX + 'px';
    card.style.top = cardY + 'px';

    const avatarWidth = avatar.offsetWidth;
    const avatarHeight = avatar.offsetHeight;
    const avatarCenterY = cardY + (cardHeight - avatarHeight) / 2;
    const positions = [
      { x: cardX + cardWidth + avatarGap, y: avatarCenterY },
      { x: cardX + 12, y: cardY + cardHeight + avatarGap },
      { x: cardX - avatarWidth - avatarGap, y: avatarCenterY },
      { x: cardX + cardWidth - avatarWidth - 12, y: cardY + cardHeight + avatarGap },
      { x: cardX + 12, y: cardY - avatarSpace },
      { x: cardX + cardWidth - avatarWidth - 12, y: cardY - avatarSpace },
    ];
    const preferred = positions.slice(index % positions.length).concat(positions.slice(0, index % positions.length));
    const visible = preferred.filter(({ x, y }) =>
      x >= edge && x + avatarWidth <= width - edge &&
      y >= edge && y + avatarHeight <= height - edge
    );
    const landing = visible.find(position =>
      position.x + avatarWidth <= x || position.x >= right ||
      position.y + avatarHeight <= y || position.y >= bottom
    ) ?? visible[0] ?? positions[avatarBelow ? 1 : 4];
    avatar.style.left = landing.x + 'px';
    avatar.style.top = landing.y + 'px';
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
    const buttons = actions.flatMap(({ selector, label, icon, className = 'companion-tour-link' }) => {
      const target = document.querySelector(selector);
      if (!target) return [];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = className;
      button.textContent = label;
      if (icon) {
        button.prepend(summaryIcons.querySelector('[data-icon="' + icon + '"]').cloneNode(true));
        button.append(summaryIcons.querySelector('[data-icon="arrow"]').cloneNode(true));
      }
      button.addEventListener('click', () => {
        if (traveling) return;
        afterClose = () => {
          target.focus({ preventScroll: true });
          target.click();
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
    doneLabel.textContent = steps.length > 1 && pause.hidden ? 'Finish tour' : 'Back to Pinku';
    hint.textContent = pause.hidden ? (steps.length > 1 ? 'Tap outside or press the right arrow key to finish the tour.' : 'Tap outside to end the guide.')
      : 'Tap outside or press the right arrow key to continue.';
    if (pause.hidden && document.activeElement === pause) {
      done.focus({ preventScroll: true });
    }

    const navBottom = Math.max(0, nav.getBoundingClientRect().bottom);
    const targetTop = window.scrollY + getTargetBounds(current.targets).top;
    const scrollTop = clamp(targetTop - navBottom - 35, 0, document.documentElement.scrollHeight - tour.clientHeight);
    if (motion) placeGuide(current.targets, scrollTop - window.scrollY);
    const running = motion ? runBetween(origin, avatar.getBoundingClientRect()) : null;
    window.scrollTo({ top: scrollTop, behavior: motion ? 'smooth' : 'instant' });
    if (running) await running;
    if (version !== travelVersion) return;
    if (Math.abs(window.scrollY - scrollTop) > 2) window.scrollTo({ top: scrollTop, behavior: 'instant' });
    placeGuide(current.targets);
    runner.hidden = true;
    window.clearTimeout(turnTimer);
    runAnimation?.cancel();
    traveling = false;
    tour.removeAttribute('data-traveling');
    tour.toggleAttribute('data-invite', Boolean(current.invite));
    if (motion && !reduceMotion.matches) {
      card.animate([{ opacity: 0, scale: '.96' }, { opacity: 1, scale: '1' }], { duration: 230, easing: 'ease-out' });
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
    if (!tour.open || traveling || showingSummary || advance()) return;
    if (steps.length > 1) {
      showingSummary = true;
      tour.setAttribute('data-summary', '');
      stepCount.hidden = true;
      stepTitle.textContent = "You're all set!";
      stepText.textContent = 'Thanks for exploring VetIntel with me! You can now take the next step with one of the options below.';
      showActions([
        { selector: '#getStartedTodayBtn', label: 'Apply for Your Clinic', className: 'btn btn-primary', icon: 'apply' },
        { selector: '#requestDemoBtn2', label: 'Request a Demo', className: 'btn btn-outline', icon: 'demo' },
      ]);
      hint.hidden = true;
      doneLabel.textContent = 'Continue Exploring';
      card.style.removeProperty('left');
      card.style.removeProperty('top');
      if (canAnimate()) {
        card.animate([{ opacity: 0, scale: '.96' }, { opacity: 1, scale: '1' }], { duration: 230, easing: 'ease-out' });
      }
      done.focus({ preventScroll: true });
      return;
    }
    await returnToLauncher();
  }

  async function returnToLauncher() {
    if (canAnimate()) {
      const version = ++travelVersion;
      traveling = true;
      tour.setAttribute('data-traveling', '');
      runner.hidden = false;
      const origin = avatar.getBoundingClientRect();
      if (showingSummary) {
        const summary = card.getBoundingClientRect();
        await runBetween({ left: summary.left + 12, top: summary.top + 12, width: origin.width, height: origin.height },
          launcherPinku.getBoundingClientRect());
      } else {
        await runBetween(origin, launcherPinku.getBoundingClientRect());
      }
      if (version !== travelVersion) return;
    }
    completed = showingSummary;
    tour.close();
  }

  function reposition() {
    if (!tour.open || traveling || showingSummary) return;
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(() => {
      if (tour.open && !traveling && !showingSummary) placeGuide(steps[index].targets);
    });
  }

  pause.addEventListener('click', () => {
    paused = !paused;
    pause.textContent = paused ? 'Resume' : 'Pause';
    scheduleAdvance();
  });
  done.addEventListener('click', () => {
    if (traveling) return;
    if (showingSummary) {
      void returnToLauncher();
      return;
    }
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
    if (event.key !== 'ArrowRight' || traveling || showingSummary || steps.length <= 1) return;
    event.preventDefault();
    void continueFromOutside();
  });
  tour.addEventListener('close', () => {
    travelVersion += 1;
    traveling = false;
    runner.hidden = true;
    tour.removeAttribute('data-traveling');
    tour.removeAttribute('data-invite');
    tour.removeAttribute('data-summary');
    showingSummary = false;
    runAnimation?.cancel();
    window.clearTimeout(advanceTimer);
    window.clearTimeout(turnTimer);
    window.cancelAnimationFrame(frame);
    const callback = afterClose;
    afterClose = null;
    if (completed) onTourComplete();
    completed = false;
    if (callback) callback();
  });
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, { passive: true });
  reduceMotion.addEventListener('change', event => {
    if (event.matches) runAnimation?.cancel();
  });

  return (topic, origin) => {
    const selection = topic === 'all' ? overview : [topics[topic]].filter(Boolean);
    steps = selection.map(step => ({ ...step, targets: [...document.querySelectorAll(step.selector)] }))
      .filter(step => step.targets.length);
    if (!steps.length) return;
    index = 0;
    paused = false;
    stepCount.hidden = false;
    hint.hidden = false;
    pause.textContent = 'Pause';
    tour.showModal();
    void travelToStep(origin);
  };
}
