// Short title transitions on navigation, with the system motion preference respected.
(() => {
  'use strict';
  const title = document.getElementById('page-title');
  if (!title) return;
  let animation;
  window.addEventListener('hashchange', () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !title.animate) return;
    animation?.cancel();
    animation = title.animate(
      [{ opacity: .65, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 200, easing: 'ease-out' }
    );
  });
})();
