(function setupLandingMotion() {
  const intro = document.getElementById('landingIntro');
  if (intro?.open) {
    intro.addEventListener('close', setupLandingMotion, { once: true });
    return;
  }

  const preview = document.querySelector('.hero-devices');
  if (preview) {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    function playDevices() {
      if (!reducedMotion.matches) preview.classList.add('is-playing');
    }

    preview.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') playDevices();
    });
    preview.addEventListener('pointerup', event => {
      if (event.pointerType === 'touch' && event.isPrimary) playDevices();
    });
    preview.addEventListener('animationend', event => {
      if (event.animationName === 'hero-phone-spin') preview.classList.remove('is-playing');
    });
    reducedMotion.addEventListener('change', () => {
      if (reducedMotion.matches) preview.classList.remove('is-playing');
    });
  }

  if (!('IntersectionObserver' in window)) return;

  const sections = document.querySelectorAll('.landing-panel, #contact');
  const revealTargets = [
    '.hero-copy > *', '.hero-devices', '.section-head',
    '.about-story', '.about-chart', '.about-feature', '.about-privacy',
    '.showcase-card', '.guide-steps > li', '.pet-guide-layout > .guide-art',
    '.privacy-intro', '.privacy-summary-card',
    '.final-cta > .container > *', '.footer-top > *', '.footer-bottom',
  ].join(', ');

  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      target.classList.add('landing-motion-enter');
      observer.unobserve(target);
    }
  });

  for (const section of sections) {
    section.querySelectorAll(revealTargets).forEach(target => observer.observe(target));
  }
})();
