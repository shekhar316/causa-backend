/* Docs page behaviour: TOC scroll-spy, mobile sidebar, mermaid theming. */
(function () {
  'use strict';

  /* ---------- sidebar (mobile) ---------- */
  var side = document.querySelector('.docs-side');
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-docs-nav]') && side) { side.classList.toggle('open'); return; }
    if (side && side.classList.contains('open') && (!e.target.closest('.docs-side') || e.target.closest('.docs-side a'))) side.classList.remove('open');
  });
  var cur = document.querySelector('.docs-side a[aria-current="page"]');
  if (cur && side && window.innerWidth > 980) {
    var r = cur.getBoundingClientRect(), s = side.getBoundingClientRect();
    if (r.top < s.top || r.bottom > s.bottom) side.scrollTop += r.top - s.top - s.height / 3;
  }

  /* ---------- TOC scroll spy ---------- */
  var links = Array.prototype.slice.call(document.querySelectorAll('.docs-toc a'));
  if (links.length && 'IntersectionObserver' in window) {
    var map = {};
    links.forEach(function (a) { map[decodeURIComponent(a.hash.slice(1))] = a; });
    var heads = Object.keys(map).map(function (id) { return document.getElementById(id); }).filter(Boolean);
    var visible = new Set();
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) visible.add(en.target.id); else visible.delete(en.target.id); });
      var first = heads.filter(function (h) { return visible.has(h.id); })[0];
      if (!first) return;
      links.forEach(function (a) { a.classList.remove('active'); });
      map[first.id].classList.add('active');
    }, { rootMargin: '-72px 0px -70% 0px' });
    heads.forEach(function (h) { io.observe(h); });
  }

  /* ---------- mermaid (re-rendered when the theme changes) ---------- */
  var nodes = Array.prototype.slice.call(document.querySelectorAll('.mermaid'));
  if (nodes.length && window.mermaid) {
    var sources = nodes.map(function (n) { return n.getAttribute('data-source'); });
    var run = function () {
      var dark = document.documentElement.dataset.theme === 'dark';
      window.mermaid.initialize({
        startOnLoad: false, securityLevel: 'strict',
        theme: dark ? 'dark' : 'neutral',
        fontFamily: 'ui-sans-serif, -apple-system, "Segoe UI", sans-serif'
      });
      nodes.forEach(function (n, i) { n.removeAttribute('data-processed'); n.textContent = sources[i]; });
      window.mermaid.run({ nodes: nodes }).catch(function () {
        nodes.forEach(function (n, i) { n.textContent = sources[i]; });
      });
    };
    run();
    document.addEventListener('themechange', run);
  }
})();
