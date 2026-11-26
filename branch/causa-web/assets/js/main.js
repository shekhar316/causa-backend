/* Causa site — shared behaviour: theme, nav, search, tabs, copy, reveal. No dependencies. */
(function () {
  'use strict';
  var doc = document.documentElement;
  var root = (document.querySelector('meta[name="site-root"]') || {}).content || './';

  /* ---------- theme ---------- */
  function setTheme(t, persist) {
    doc.dataset.theme = t;
    if (persist) { try { localStorage.setItem('causa-theme', t); } catch (e) {} }
    document.dispatchEvent(new CustomEvent('themechange', { detail: t }));
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.theme-toggle');
    if (b) setTheme(doc.dataset.theme === 'dark' ? 'light' : 'dark', true);
  });
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  var follow = function (ev) {
    var saved = null;
    try { saved = localStorage.getItem('causa-theme'); } catch (e) {}
    if (!saved) setTheme(ev.matches ? 'dark' : 'light', false);
  };
  if (mq.addEventListener) mq.addEventListener('change', follow);

  /* ---------- mobile nav ---------- */
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('site-nav');
  function closeNav() { if (nav) { nav.classList.remove('open'); if (toggle) toggle.setAttribute('aria-expanded', 'false'); } }
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) closeNav(); });
  }

  /* ---------- tabs ---------- */
  document.querySelectorAll('[role="tablist"]').forEach(function (tl) {
    var tabs = Array.prototype.slice.call(tl.querySelectorAll('[role="tab"]'));
    function select(t) {
      tabs.forEach(function (x) {
        var on = x === t;
        x.setAttribute('aria-selected', String(on));
        x.tabIndex = on ? 0 : -1;
        var p = document.getElementById(x.getAttribute('aria-controls'));
        if (p) p.hidden = !on;
      });
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(t); });
      t.addEventListener('keydown', function (e) {
        var n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
        if (n === null) return;
        e.preventDefault();
        var tgt = tabs[(n + tabs.length) % tabs.length];
        tgt.focus(); select(tgt);
      });
    });
  });

  /* ---------- copy buttons ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.copy-btn');
    if (!b) return;
    var code = b.closest('.code-block').querySelector('code');
    var text = code.innerText.replace(/\n$/, '');
    var done = function () {
      var old = b.textContent;
      b.textContent = 'Copied'; b.classList.add('done');
      setTimeout(function () { b.textContent = old; b.classList.remove('done'); }, 1600);
    };
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (err) {}
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  });

  /* ---------- reveal on scroll ---------- */
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && reveals.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    reveals.forEach(function (el) { io.observe(el); });
  } else reveals.forEach(function (el) { el.classList.add('in'); });

  /* ---------- search ---------- */
  var overlay = document.getElementById('search');
  var input = document.getElementById('search-input');
  var list = document.getElementById('search-results');
  var index = null, loading = null, sel = -1, lastFocus = null;

  function loadIndex() {
    if (index) return Promise.resolve(index);
    if (!loading) {
      loading = fetch(root + 'assets/search-index.json').then(function (r) { return r.json(); })
        .then(function (j) { index = j; return j; })
        .catch(function () { index = []; });
    }
    return loading;
  }
  function esc(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function mark(text, terms) {
    var out = esc(text);
    terms.forEach(function (t) {
      if (!t) return;
      out = out.replace(new RegExp('(' + esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>');
    });
    return out;
  }
  function snippet(text, terms) {
    var low = text.toLowerCase(), pos = -1;
    for (var i = 0; i < terms.length && pos < 0; i++) pos = low.indexOf(terms[i]);
    if (pos < 0) return text.slice(0, 120);
    var s = Math.max(0, pos - 50);
    return (s > 0 ? '…' : '') + text.slice(s, s + 150) + '…';
  }
  function search(q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    var res = [];
    index.forEach(function (d) {
      var title = d.t.toLowerCase(), body = d.x.toLowerCase(), score = 0, ok = true;
      terms.forEach(function (t) {
        var s = 0;
        if (title === t) s += 60;
        else if (title.indexOf(t) === 0) s += 40;
        else if (title.indexOf(t) > -1) s += 28;
        if (d.h.some(function (h) { return h.t.toLowerCase().indexOf(t) > -1; })) s += 14;
        var bi = body.indexOf(t);
        if (bi > -1) { s += 4; var c = 0, p = bi; while (p > -1 && c < 6) { c++; p = body.indexOf(t, p + 1); } s += c; }
        if (!s) ok = false;
        score += s;
      });
      if (ok) res.push({ d: d, score: score });
    });
    res.sort(function (a, b) { return b.score - a.score; });
    return res.slice(0, 12);
  }
  function paint() {
    var items = list.querySelectorAll('a');
    items.forEach(function (a, i) { a.setAttribute('aria-selected', String(i === sel)); });
    if (items[sel]) items[sel].scrollIntoView({ block: 'nearest' });
  }
  function renderResults(q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) { list.innerHTML = '<li class="search-empty">Type to search the documentation and site.</li>'; sel = -1; return; }
    var res = search(q);
    if (!res.length) { list.innerHTML = '<li class="search-empty">No results for “' + esc(q) + '”.</li>'; sel = -1; return; }
    list.innerHTML = res.map(function (r, i) {
      var d = r.d, anchor = '';
      var h = d.h.filter(function (x) { return terms.some(function (t) { return x.t.toLowerCase().indexOf(t) > -1; }); })[0];
      if (h) anchor = '#' + h.id;
      return '<li role="option"><a href="' + esc(root + d.u + anchor) + '" data-i="' + i + '"><span class="r-title"><span>' + mark(d.t, terms) + (h ? ' <span class="muted">› ' + mark(h.t, terms) + '</span>' : '') + '</span><span class="r-group">' + esc(d.g) + '</span></span><span class="r-snip">' + mark(snippet(d.x, terms), terms) + '</span></a></li>';
    }).join('');
    sel = 0; paint();
  }
  function openSearch() {
    lastFocus = document.activeElement;
    overlay.hidden = false; document.body.style.overflow = 'hidden';
    input.value = ''; list.innerHTML = '<li class="search-empty">Loading…</li>';
    input.focus();
    loadIndex().then(function () { renderResults(input.value); });
  }
  function closeSearch() {
    if (overlay.hidden) return;
    overlay.hidden = true; document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  if (overlay) {
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-search-open]')) { e.preventDefault(); openSearch(); }
      else if (e.target.closest('[data-search-close]') || e.target === overlay) closeSearch();
      else if (!overlay.hidden && e.target.closest('#search-results a')) closeSearch();
    });
    input.addEventListener('input', function () { if (index) renderResults(input.value); });
    input.addEventListener('keydown', function (e) {
      var n = list.querySelectorAll('a').length;
      if (e.key === 'ArrowDown') { e.preventDefault(); if (n) { sel = (sel + 1) % n; paint(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (n) { sel = (sel - 1 + n) % n; paint(); } }
      else if (e.key === 'Enter') { var a = list.querySelectorAll('a')[sel]; if (a) { e.preventDefault(); location.href = a.href; closeSearch(); } }
    });
    document.addEventListener('keydown', function (e) {
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
      if ((e.key === '/' && !typing && overlay.hidden) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); openSearch(); }
      else if (e.key === 'Escape') { closeSearch(); closeNav(); }
    });
  }
})();
