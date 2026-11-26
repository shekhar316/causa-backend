/* Home page: simulated RCA pipeline. All data is illustrative and rendered client-side. */
(function () {
  'use strict';
  var root = document.getElementById('sim');
  if (!root) return;

  var logEl = document.getElementById('sim-log');
  var resEl = document.getElementById('sim-result');
  var statusEl = document.getElementById('sim-status');
  var stepsEl = document.getElementById('sim-steps');
  var playBtn = document.getElementById('sim-play');
  var stepBtn = document.getElementById('sim-step');
  var resetBtn = document.getElementById('sim-reset');
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Log line helpers: [class, text] */
  var D = 't-dim', O = 't-ok', W = 't-warn', B = 't-bad', A = 't-acc', T = 't-teal';

  var SCENARIOS = {
    oom: {
      status: 'Incident: orders-api OOMKilled',
      stages: [
        { label: 'Alert received', lines: [
          [D, '12:03:41 '], [A, 'POST /api/v1/webhooks/alerts'],
          [O, '  alertname=CausaAppOOMKilled severity=critical'],
          [O, '  pod=orders-api-7d9f6c5b8-x2k4q namespace=shop-prod']] },
        { label: 'Filter & cooldown', lines: [
          [O, '✓ severity critical ≥ minimum (critical)'],
          [O, '✓ namespace shop-prod not in ignore list'],
          [O, '✓ no analysis for this pod in the last 15 min'],
          [A, '→ diagnostic diag_8fQ2… created, status IN_PROGRESS']] },
        { label: 'Collect context', lines: [
          [A, 'kubernetes   '], [O, 'POD_STATUS: Running, restarts=4, lastState.terminated exit 137 OOMKilled'],
          [A, 'kubernetes   '], [O, 'POD_EVENTS: 3 × OOMKilling in last 20 min'],
          [A, 'kubernetes   '], [O, 'APPLICATION_LOGS: java.lang.OutOfMemoryError: Java heap space'],
          [A, 'kruize       '], [O, 'memory p99 ≈ 640 MiB, recommended limit ≈ 768 MiB'],
          [A, 'cryostat     '], [W, 'JFR: heap live set grew 180 → 470 MiB, top type SessionCache$Entry'],
          [D, 'context assembled: 6 signals, 0 servers skipped']] },
        { label: 'Reason', lines: [
          [D, 'template: vertex-ai-anthropic-rca v1.0'],
          [D, 'temperature=0.1 max_tokens=4096'],
          [A, '→ calling LLM…'],
          [O, '← 3 solutions parsed, anomaly_type=OOM_KILLED']] },
        { label: 'Validate & deliver', lines: [
          [O, '✓ rule: exit code 137 present → OOM supported'],
          [O, '✓ rule: heap growth in JFR → leak pattern supported'],
          [O, '✓ 2 evidence items stored with raw snippets'],
          [T, 'diagnosis COMPLETED in 38.2 s']] }
      ],
      result: {
        type: 'OOM_KILLED', typeBadge: 'crit', sev: 'critical', conf: 91,
        title: 'orders-api killed by the kernel after heap exhaustion',
        cause: 'An unbounded in-memory session cache grows until the 512 MiB container limit is reached. The kernel OOM killer terminates the JVM (exit code 137) and Kubernetes restarts the pod.',
        evidence: [
          'Container terminated: exitCode 137, reason OOMKilled',
          'Log: OutOfMemoryError: Java heap space',
          'JFR: live set grew from 180 MiB to 470 MiB, dominated by SessionCache$Entry',
          'Kruize: observed p99 memory ≈ 640 MiB vs 512 MiB limit'
        ],
        fixes: [
          { t: 'Immediate mitigation', n: 'Raise the memory limit to 768 MiB', d: 'Stops the restart loop while the code fix is prepared.', c: 'kubectl set resources deploy/orders-api -n shop-prod \\\n  --limits=memory=768Mi --requests=memory=768Mi' },
          { t: 'Root cause fix', n: 'Bound the session cache', d: 'Add a maximum size and a TTL so entries are evicted.', c: 'quarkus.cache.caffeine."sessions".maximum-size=10000\nquarkus.cache.caffeine."sessions".expire-after-write=30M' },
          { t: 'Validate & monitor', n: 'Confirm heap stays below 80%', d: 'Watch for 30 minutes with no new OOMKilling events.', c: '' }
        ]
      }
    },
    gc: {
      status: 'Incident: inventory-svc slow, probes failing',
      stages: [
        { label: 'Alert received', lines: [
          [D, '09:41:07 '], [A, 'POST /api/v1/webhooks/alerts'],
          [O, '  alertname=CausaAppHighMemoryUsage severity=critical'],
          [O, '  pod=inventory-svc-5c8b7d6f9-m4t2p namespace=shop-prod']] },
        { label: 'Filter & cooldown', lines: [
          [O, '✓ severity and namespace checks passed'],
          [O, '✓ cooldown clear'],
          [A, '→ diagnostic created, status IN_PROGRESS']] },
        { label: 'Collect context', lines: [
          [A, 'kubernetes   '], [O, 'POD_STATUS: Running, restarts=0, readiness probe failing intermittently'],
          [A, 'kubernetes   '], [W, 'no OOMKilled events, no exit code 137'],
          [A, 'quarkus      '], [W, 'jvm.gc.pause p99 = 1.8 s, old gen 94% after GC'],
          [A, 'cryostat     '], [W, 'JFR: 41 promotion failures in 10 min, G1 full GC × 6'],
          [A, 'kruize       '], [O, 'memory request/limit unset'],
          [D, 'context assembled: 5 signals, 0 servers skipped']] },
        { label: 'Reason', lines: [
          [D, 'template: vertex-ai-anthropic-rca v1.0'],
          [A, '→ calling LLM…'],
          [O, '← anomaly_type=POSSIBLE_GC_PAUSE (OOM considered, rejected: no kill signal)']] },
        { label: 'Validate & deliver', lines: [
          [O, '✓ rule: promotion failures + full GC → GC pressure supported'],
          [W, '! rule: OOM not supported, classification kept as GC'],
          [O, '✓ 3 evidence items stored'],
          [T, 'diagnosis COMPLETED in 41.7 s']] }
      ],
      result: {
        type: 'POSSIBLE_GC_PAUSE', typeBadge: 'warn', sev: 'critical', conf: 78,
        title: 'inventory-svc suffers long GC pauses from promotion pressure',
        cause: 'Short-lived objects are promoted to the old generation faster than G1 can reclaim them. Full GCs of 1–2 s make readiness probes time out. No OOM kill occurred, so this is not a memory-limit problem.',
        evidence: [
          'Quarkus metrics: GC pause p99 1.8 s, old gen 94% after collection',
          'JFR: 41 promotion failures and 6 full GCs in 10 minutes',
          'No OOMKilled event and no exit code 137 in pod history'
        ],
        fixes: [
          { t: 'Immediate mitigation', n: 'Set explicit limits and a heap ratio', d: 'Lets the JVM size the heap against the container.', c: 'JAVA_OPTS_APPEND="-XX:MaxRAMPercentage=70 -XX:+UseG1GC"' },
          { t: 'Root cause fix', n: 'Reduce allocation churn in the hot path', d: 'JFR allocation profile points to per-request list copies.', c: '' },
          { t: 'Validate & monitor', n: 'Track GC pause p99 under 200 ms', d: 'Alert on pause time as well as heap usage.', c: '' }
        ]
      }
    },
    healthy: {
      status: 'Alert: checkout-api flagged, workload healthy',
      stages: [
        { label: 'Alert received', lines: [
          [D, '16:20:55 '], [A, 'POST /api/v1/webhooks/alerts'],
          [O, '  alertname=CausaAppHighMemoryUsage severity=critical'],
          [O, '  pod=checkout-api-6f7c9d8b4-q9z8w namespace=shop-prod']] },
        { label: 'Filter & cooldown', lines: [
          [O, '✓ checks passed'],
          [A, '→ diagnostic created, status IN_PROGRESS']] },
        { label: 'Collect context', lines: [
          [A, 'kubernetes   '], [O, 'POD_STATUS: Running, restarts=0, all probes passing'],
          [A, 'kubernetes   '], [O, 'POD_EVENTS: none in the last hour'],
          [A, 'prometheus   '], [O, 'memory 81% of limit for 3 min, now 62% and falling'],
          [A, 'cryostat     '], [O, 'JFR: no leak suspects, GC pause p99 38 ms'],
          [D, 'context assembled: 4 signals, 0 servers skipped']] },
        { label: 'Reason', lines: [
          [A, '→ calling LLM…'],
          [O, '← anomaly_type=HEALTHY, transient spike after a batch job']] },
        { label: 'Validate & deliver', lines: [
          [O, '✓ no failure signals contradict a healthy classification'],
          [O, '✓ evidence stored'],
          [T, 'diagnosis COMPLETED in 29.4 s']] }
      ],
      result: {
        type: 'HEALTHY', typeBadge: 'ok', sev: 'info', conf: 84,
        title: 'checkout-api is healthy; the alert was a transient spike',
        cause: 'Memory crossed 80% briefly during a scheduled batch job, then returned to 62%. There were no restarts, kill events, probe failures or GC anomalies.',
        evidence: [
          'Pod Running with 0 restarts, all probes passing',
          'Memory peaked at 81% for 3 minutes, now 62% and falling',
          'JFR shows no leak suspects and GC pause p99 of 38 ms'
        ],
        fixes: [
          { t: 'Validate & monitor', n: 'No action needed', d: 'Optionally raise the alert threshold or add a for: clause so short spikes do not page.', c: '' }
        ]
      }
    }
  };

  var state = { scn: 'oom', stage: -1, timer: null, playing: false };
  var lis = Array.prototype.slice.call(stepsEl.querySelectorAll('li'));

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function sc() { return SCENARIOS[state.scn]; }

  function paintSteps() {
    lis.forEach(function (li, i) {
      li.classList.toggle('done', i < state.stage || (state.stage === 4 && !state.playing && i <= 4 && state.finished));
      li.classList.toggle('active', i === state.stage && !state.finished);
      if (i === state.stage && !state.finished) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
  }

  function addLines(lines) {
    // lines alternate: a prefix pair [cls, text] followed by its value pair when prefix ends with spaces
    var i = 0;
    while (i < lines.length) {
      var l = lines[i];
      var span = document.createElement('span');
      span.className = 'ln';
      if (!reduce) span.style.animationDelay = (i * 0.06) + 's';
      else { span.style.opacity = 1; span.style.transform = 'none'; span.style.animation = 'none'; }
      var html = '<span class="' + l[0] + '">' + esc(l[1]) + '</span>';
      // merge a prefix label (ends with a space, accent) with the following line
      if (/ $/.test(l[1]) && lines[i + 1] && /^(t-acc)$/.test(l[0])) {
        var n = lines[i + 1];
        html += '<span class="' + n[0] + '">' + esc(n[1]) + '</span>';
        i++;
      }
      span.innerHTML = html;
      logEl.appendChild(span);
      i++;
    }
    logEl.scrollTop = logEl.scrollHeight;
  }

  function renderResult() {
    var r = sc().result;
    var fixes = r.fixes.map(function (f) {
      return '<div class="sol"><span class="st">' + esc(f.t) + '</span><strong>' + esc(f.n) + '</strong><p>' + esc(f.d) + '</p>' + (f.c ? '<code>' + esc(f.c) + '</code>' : '') + '</div>';
    }).join('');
    resEl.innerHTML =
      '<div class="kv"><span class="badge ' + r.typeBadge + '">' + esc(r.type) + '</span><span class="badge ' + (r.sev === 'critical' ? 'crit' : 'info') + '">' + esc(r.sev) + '</span></div>' +
      '<h4>' + esc(r.title) + '</h4>' +
      '<div class="conf" aria-label="Confidence ' + r.conf + ' percent"><span class="muted small">Confidence</span><div class="bar"><b id="conf-bar"></b></div><span>' + r.conf + '%</span></div>' +
      '<p style="font-size:.9rem;color:var(--text-2)">' + esc(r.cause) + '</p>' +
      '<h4>Evidence</h4><ul>' + r.evidence.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>' +
      '<h4>Recommendations</h4>' + fixes;
    var bar = document.getElementById('conf-bar');
    requestAnimationFrame(function () { requestAnimationFrame(function () { bar.style.width = r.conf + '%'; }); });
  }

  function reset() {
    clearTimeout(state.timer);
    state.stage = -1; state.playing = false; state.finished = false;
    logEl.innerHTML = '<span class="t-dim">Press “Run simulation” or “Step” to begin.</span>';
    resEl.innerHTML = '<div class="placeholder">The diagnosis appears here when the pipeline finishes.</div>';
    statusEl.textContent = 'Idle';
    playBtn.textContent = 'Run simulation';
    playBtn.disabled = false; stepBtn.disabled = false;
    paintSteps();
  }

  function advance() {
    if (state.finished) return false;
    if (state.stage === -1) logEl.innerHTML = '';
    state.stage++;
    var s = sc().stages[state.stage];
    var pre = document.createElement('span');
    pre.className = 'ln';
    if (reduce) { pre.style.opacity = 1; pre.style.transform = 'none'; pre.style.animation = 'none'; }
    pre.innerHTML = '<span class="t-dim">── ' + (state.stage + 1) + '/5 ' + esc(s.label) + ' ──</span>';
    logEl.appendChild(pre);
    addLines(s.lines);
    statusEl.textContent = sc().status + ' · stage ' + (state.stage + 1) + ' of 5: ' + s.label;
    if (state.stage === 4) {
      state.finished = true; state.playing = false;
      renderResult();
      statusEl.textContent = 'Completed · ' + sc().status;
      playBtn.textContent = 'Run again';
      stepBtn.disabled = true;
    }
    paintSteps();
    return !state.finished;
  }

  function loop() {
    if (!state.playing) return;
    var more = advance();
    if (more) state.timer = setTimeout(loop, reduce ? 300 : 1500);
    else { state.playing = false; playBtn.textContent = 'Run again'; }
  }

  playBtn.addEventListener('click', function () {
    if (state.finished) reset();
    if (state.playing) { state.playing = false; clearTimeout(state.timer); playBtn.textContent = 'Resume'; return; }
    state.playing = true; playBtn.textContent = 'Pause';
    loop();
  });
  stepBtn.addEventListener('click', function () {
    state.playing = false; clearTimeout(state.timer);
    playBtn.textContent = state.stage === -1 ? 'Run simulation' : 'Resume';
    advance();
  });
  resetBtn.addEventListener('click', reset);

  root.querySelectorAll('.scenario').forEach(function (b) {
    b.addEventListener('click', function () {
      root.querySelectorAll('.scenario').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      state.scn = b.getAttribute('data-scn');
      reset();
    });
  });

  reset();
})();
