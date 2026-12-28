(function () {
  'use strict';

  const TOTAL_SECONDS = 3 * 60 * 60; // 3 Hours = 180 min
  const MAX_VIOLATIONS = 2; // 1st = Warning modal, 2nd = Auto-submit

  const TYPE_LABELS = {
    conceptual: 'अवधारणात्मक',
    scenario: 'परिस्थिति आधारित',
    negative: 'गलत कथन / नहीं है',
    multi: 'बहु-कथन (A–D)'
  };

  let state = {
    setNumber: 1,
    questions: [],
    studentName: '',
    studentRoll: '',
    currentIndex: 0,
    answers: {},
    visited: {},
    review: {},
    remainingSeconds: TOTAL_SECONDS,
    timerHandle: null,
    examActive: false,
    startedAt: null,
    endedAt: null,
    violations: 0,
    lastViolationTs: 0,
    submitReason: 'manual',
    pendingAutoSubmit: false,
    reviewFilter: 'all',
    lastResult: null
  };

  // ==================== HELPERS ====================
  function $(id) { return document.getElementById(id); }

  function showView(viewId) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    $(viewId).classList.add('active');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  function formatDuration(sec) {
    const s = Math.max(1, sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const parts = [];
    if (h > 0) parts.push(`${h} घंटे`);
    if (m > 0) parts.push(`${m} मिनट`);
    if (h === 0) parts.push(`${r} सेकंड`);
    return parts.join(' ');
  }

  function getSetQuestions(num) {
    return num === 2 ? window.DECE02_SET2 : window.DECE02_SET1;
  }

  function getShareUrl(setNum) {
    const baseDir = window.location.href.split('?')[0].replace(/\/[^/]*\.html$/i, '/');
    const cleanBase = baseDir.endsWith('/') ? baseDir : baseDir + '/';
    return `${cleanBase}set${setNum}.html`;
  }

  function playWarningBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(640, ctx.currentTime);
      osc.frequency.setValueAtTime(480, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.14, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch (_) { /* ignore audio errors */ }
  }

  function requestFullScreenSafe() {
    const el = document.documentElement;
    try {
      if (el.requestFullscreen) {
        const p = el.requestFullscreen();
        if (p && p.catch) p.catch(() => {});
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      } else if (el.msRequestFullscreen) {
        el.msRequestFullscreen();
      }
    } catch (_) {}
  }

  function exitFullScreenSafe() {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    } catch (_) {}
  }

  function pushBackTrap() {
    try {
      window.history.pushState({ examGuard: true, ts: Date.now() }, '', window.location.href);
    } catch (_) {}
  }

  // ==================== HUB & SHARE ====================
  window.goHome = function () {
    if (state.examActive) {
      triggerSecurityViolation('बैक नेविगेशन का प्रयास');
      return;
    }
    try {
      const cleanUrl = window.location.origin + window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    } catch (_) {}
    showView('view-hub');
  };

  window.copyShareLink = function (setNum, btn) {
    const url = getShareUrl(setNum);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => {
        showToast(`सेट ${setNum} का लिंक कॉपी हो गया!`);
        if (btn) {
          const orig = btn.textContent;
          btn.textContent = '✓ कॉपी हुआ';
          setTimeout(() => { btn.textContent = orig; }, 1800);
        }
      }).catch(() => fallbackCopy(url, setNum));
    } else {
      fallbackCopy(url, setNum);
    }
  };

  function fallbackCopy(text, setNum) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
    showToast(`सेट ${setNum} का लिंक कॉपी हो गया!`);
  }

  window.shareOnWhatsApp = function (setNum) {
    const url = getShareUrl(setNum);
    const msg = `📚 *IGNOU DECE-02 मॉक टेस्ट — सेट ${setNum}*\n` +
      `(बाल स्वास्थ्य एवं पोषण | 28 दिसंबर 2026 पैटर्न आधारित)\n\n` +
      `✅ 100 प्रश्न | 100 अंक | 3 घंटे समय\n` +
      `🔒 एंटी-बैक लॉक व ऑटो-सबमिट सुरक्षा\n` +
      `📊 तुरंत परिणाम व हिंदी व्याख्या\n\n` +
      `यहाँ से टेस्ट दें:\n${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };

  // ==================== INSTRUCTIONS ====================
  window.openInstructions = function (setNum) {
    state.setNumber = setNum === 2 ? 2 : 1;
    $('inst-set-pill').textContent = `DECE-02 सेट ${state.setNumber}`;
    $('inst-title').textContent = `DECE-02 मॉडल पेपर — सेट ${state.setNumber}`;
    $('consent-check').checked = false;
    showView('view-instructions');
    try {
      window.history.replaceState({}, '', `${window.location.pathname}?set=${state.setNumber}`);
    } catch (_) {}
  };

  // ==================== START EXAM ====================
  window.handleStartExam = function (e) {
    e.preventDefault();
    const name = $('student-name').value.trim();
    if (!name) {
      showToast('कृपया अपना पूरा नाम लिखें।');
      $('student-name').focus();
      return;
    }
    if (!$('consent-check').checked) {
      showToast('कृपया सुरक्षा चेतावनी सहमति बॉक्स पर टिक करें।');
      return;
    }

    const qs = getSetQuestions(state.setNumber);
    if (!Array.isArray(qs) || qs.length !== 100) {
      showToast('प्रश्न सेट लोड करने में त्रुटि हुई।');
      return;
    }

    state.questions = qs;
    state.studentName = name;
    state.studentRoll = $('student-roll').value.trim();
    state.currentIndex = 0;
    state.answers = {};
    state.visited = { 0: true };
    state.review = {};
    state.remainingSeconds = TOTAL_SECONDS;
    state.examActive = true;
    state.startedAt = Date.now();
    state.endedAt = null;
    state.violations = 0;
    state.lastViolationTs = 0;
    state.submitReason = 'manual';
    state.pendingAutoSubmit = false;

    $('exam-set-label').textContent = `DECE-02 सेट ${state.setNumber}`;
    $('exam-student-label').textContent = state.studentRoll
      ? `${state.studentName} (${state.studentRoll})`
      : state.studentName;

    updateViolationBadge();
    renderPalette();
    renderQuestion();
    updateTimerDisplay();
    showView('view-exam');

    // Enter fullscreen & arm back-button trap (3 history entries)
    requestFullScreenSafe();
    pushBackTrap();
    pushBackTrap();
    pushBackTrap();

    // Start live 3-hour timer
    clearInterval(state.timerHandle);
    state.timerHandle = setInterval(() => {
      if (!state.examActive) return;
      state.remainingSeconds--;
      updateTimerDisplay();
      if (state.remainingSeconds <= 0) {
        submitExam('timeout');
      }
    }, 1000);
  };

  function updateTimerDisplay() {
    const el = $('exam-timer');
    const wrap = $('exam-timer-wrap');
    el.textContent = formatTime(state.remainingSeconds);
    wrap.classList.remove('warning', 'danger');
    if (state.remainingSeconds <= 300) {
      wrap.classList.add('danger');
    } else if (state.remainingSeconds <= 900) {
      wrap.classList.add('warning');
    }
  }

  function updateViolationBadge() {
    const b = $('violation-badge');
    b.textContent = `सुरक्षा: ${state.violations}/${MAX_VIOLATIONS}`;
    b.className = 'violation-badge ' + (
      state.violations === 0 ? 'safe' : state.violations === 1 ? 'warn' : 'crit'
    );
  }

  // ==================== SECURITY / ANTI-BACK LOCK ====================
  function triggerSecurityViolation(reasonLabel) {
    if (!state.examActive) return;
    const now = Date.now();
    // Debounce simultaneous events (e.g. tab switch + blur + fullscreen exit together)
    if (now - state.lastViolationTs < 1200) {
      pushBackTrap();
      return;
    }
    state.lastViolationTs = now;
    state.violations++;
    updateViolationBadge();
    playWarningBeep();
    pushBackTrap();

    if (state.violations >= MAX_VIOLATIONS) {
      submitExam('violation', reasonLabel);
      return;
    }

    $('warn-title').textContent = '⚠️ चेतावनी! स्क्रीन से बाहर न जाएँ';
    $('warn-message').innerHTML =
      `आपने <strong>${reasonLabel}</strong> का प्रयास किया है। ` +
      `अगर आप इस स्क्रीन से बाहर गए, तो आपका टेस्ट <strong>अपने आप (Automatically) सबमिट</strong> हो जाएगा!`;
    $('warn-counter-pill').textContent = `चेतावनी: ${state.violations} / ${MAX_VIOLATIONS} (अगली बार ऑटो-सबमिट)`;
    $('modal-warning').classList.add('open');
  }

  window.dismissWarningAndResume = function () {
    $('modal-warning').classList.remove('open');
    if (state.examActive) {
      pushBackTrap();
      requestFullScreenSafe();
    }
  };

  window.forceExitAndSubmit = function () {
    $('modal-warning').classList.remove('open');
    submitExam('exit_confirm', 'चेतावनी के बाद स्क्रीन से बाहर निकलने का चयन');
  };

  // Back button trap
  window.addEventListener('popstate', () => {
    if (!state.examActive) return;
    pushBackTrap();
    triggerSecurityViolation('बैक बटन (Back) दबाकर बाहर निकलने');
  });

  // Tab switch / app minimize detection
  document.addEventListener('visibilitychange', () => {
    if (!state.examActive) return;
    if (document.hidden) {
      triggerSecurityViolation('टैब बदलने या ऐप मिनिमाइज़ करने');
    }
  });

  // Fullscreen exit detection
  document.addEventListener('fullscreenchange', () => {
    if (!state.examActive) return;
    if (!document.fullscreenElement) {
      triggerSecurityViolation('फ़ुलस्क्रीन मोड से बाहर आने');
    }
  });

  // Browser close / refresh prompt
  window.addEventListener('beforeunload', (e) => {
    if (!state.examActive) return;
    e.preventDefault();
    e.returnValue = 'अगर आप इस स्क्रीन से बाहर गए तो आपका टेस्ट स्वतः सबमिट हो जाएगा!';
    return e.returnValue;
  });

  // Block copy / context menu / devtools shortcuts during active exam
  document.addEventListener('contextmenu', (e) => {
    if (state.examActive) e.preventDefault();
  });
  document.addEventListener('copy', (e) => {
    if (state.examActive) {
      e.preventDefault();
      showToast('परीक्षा के दौरान Copy करना प्रतिबंधित है।');
    }
  });
  document.addEventListener('cut', (e) => {
    if (state.examActive) e.preventDefault();
  });
  document.addEventListener('keydown', (e) => {
    if (!state.examActive) return;
    const key = e.key.toLowerCase();
    if (
      key === 'f12' ||
      (e.ctrlKey && ['c', 'u', 'p', 's', 'a'].includes(key)) ||
      (e.ctrlKey && e.shiftKey && ['i', 'j', 'c'].includes(key)) ||
      (e.altKey && (key === 'arrowleft' || key === 'arrowright'))
    ) {
      e.preventDefault();
      showToast('परीक्षा के दौरान यह शॉर्टकट लॉक है।');
    }
  });

  // ==================== QUESTION RENDERING ====================
  function renderQuestion() {
    const q = state.questions[state.currentIndex];
    state.visited[state.currentIndex] = true;

    $('q-number-badge').textContent = `प्रश्न ${state.currentIndex + 1} / 100`;
    $('q-block-badge').textContent = q.block;
    $('q-type-badge').textContent = TYPE_LABELS[q.type] || 'MCQ';
    $('q-text').textContent = q.question;

    const optsEl = $('q-options');
    optsEl.innerHTML = '';
    const selected = state.answers[state.currentIndex];

    q.options.forEach((optText, oi) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'opt-btn' + (selected === oi ? ' selected' : '');
      btn.innerHTML = `<span class="opt-index">${oi + 1}</span><span></span>`;
      btn.querySelector('span:last-child').textContent = optText;
      btn.onclick = () => selectOption(oi);
      optsEl.appendChild(btn);
    });

    $('btn-prev').disabled = state.currentIndex === 0;
    const nextBtn = $('btn-next');
    if (state.currentIndex === state.questions.length - 1) {
      nextBtn.textContent = 'समीक्षा / सबमिट →';
      nextBtn.onclick = confirmManualSubmit;
    } else {
      nextBtn.textContent = 'अगला प्रश्न →';
      nextBtn.onclick = () => navigateQuestion(1);
    }

    const revBtn = $('btn-review');
    if (state.review[state.currentIndex]) {
      revBtn.classList.add('marked');
      revBtn.textContent = '★ समीक्षा चिह्नित (हटाएँ)';
    } else {
      revBtn.classList.remove('marked');
      revBtn.textContent = '★ समीक्षा हेतु चिह्नित';
    }

    updatePaletteStates();
  }

  function selectOption(oi) {
    state.answers[state.currentIndex] = oi;
    const btns = $('q-options').querySelectorAll('.opt-btn');
    btns.forEach((b, idx) => b.classList.toggle('selected', idx === oi));
    updatePaletteStates();
  }

  window.clearResponse = function () {
    delete state.answers[state.currentIndex];
    renderQuestion();
  };

  window.toggleReviewMark = function () {
    if (state.review[state.currentIndex]) {
      delete state.review[state.currentIndex];
    } else {
      state.review[state.currentIndex] = true;
    }
    renderQuestion();
  };

  window.navigateQuestion = function (delta) {
    const next = state.currentIndex + delta;
    if (next < 0 || next >= state.questions.length) return;
    state.currentIndex = next;
    renderQuestion();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  function jumpToQuestion(idx) {
    state.currentIndex = idx;
    renderQuestion();
    togglePaletteDrawer(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderPalette() {
    const grid = $('palette-grid');
    grid.innerHTML = '';
    for (let i = 0; i < state.questions.length; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'p-btn';
      b.textContent = i + 1;
      b.onclick = () => jumpToQuestion(i);
      grid.appendChild(b);
    }
  }

  function updatePaletteStates() {
    const buttons = $('palette-grid').querySelectorAll('.p-btn');
    let answered = 0;
    let reviewed = 0;
    let visited = 0;

    buttons.forEach((b, i) => {
      const isAns = state.answers[i] !== undefined;
      const isRev = !!state.review[i];
      const isVis = !!state.visited[i];
      if (isAns) answered++;
      if (isRev) reviewed++;
      if (isVis) visited++;

      b.className = 'p-btn';
      if (isRev) b.classList.add('review');
      if (isAns) b.classList.add('answered');
      else if (isVis && !isRev) b.classList.add('visited');
      if (i === state.currentIndex) b.classList.add('current');
    });

    $('stat-answered').textContent = answered;
    $('stat-unanswered').textContent = state.questions.length - answered;
    $('stat-review').textContent = reviewed;
    $('stat-unvisited').textContent = state.questions.length - visited;
    $('mobile-answered-count').textContent = answered;
    $('exam-progress-fill').style.width = `${(answered / state.questions.length) * 100}%`;
  }

  window.togglePaletteDrawer = function (open) {
    $('palette-drawer').classList.toggle('open', open);
    $('palette-backdrop').classList.toggle('open', open);
  };

  // ==================== SUBMIT & RESULT ====================
  window.confirmManualSubmit = function () {
    const answered = Object.keys(state.answers).length;
    const reviewed = Object.keys(state.review).length;
    $('sub-sum-answered').textContent = answered;
    $('sub-sum-unanswered').textContent = state.questions.length - answered;
    $('sub-sum-review').textContent = reviewed;
    $('modal-submit').classList.add('open');
  };

  window.closeSubmitModal = function () {
    $('modal-submit').classList.remove('open');
  };

  window.submitExam = function (reason, detail) {
    if (!state.examActive) return;
    state.examActive = false;
    state.submitReason = reason || 'manual';
    state.endedAt = Date.now();

    clearInterval(state.timerHandle);
    $('modal-submit').classList.remove('open');
    $('modal-warning').classList.remove('open');
    togglePaletteDrawer(false);
    exitFullScreenSafe();

    // Calculate score & block stats
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    const blockStats = {};

    state.questions.forEach((q, idx) => {
      if (!blockStats[q.block]) {
        blockStats[q.block] = { total: 0, correct: 0 };
      }
      blockStats[q.block].total++;
      const ans = state.answers[idx];
      if (ans === undefined) {
        skipped++;
      } else if (ans === q.answer) {
        correct++;
        blockStats[q.block].correct++;
      } else {
        wrong++;
      }
    });

    const attempted = correct + wrong;
    const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
    const timeTakenSec = TOTAL_SECONDS - Math.max(0, state.remainingSeconds);

    state.lastResult = { correct, wrong, skipped, accuracy, timeTakenSec, blockStats, detail };

    // Populate UI
    const banner = $('res-reason-banner');
    if (reason === 'violation') {
      banner.className = 'reason-banner violation';
      banner.textContent = `⚠️ स्क्रीन सुरक्षा उल्लंघन (${detail || 'स्क्रीन छोड़ना'}) के कारण आपका टेस्ट अपने आप (Automatically) सबमिट कर दिया गया है!`;
    } else if (reason === 'exit_confirm') {
      banner.className = 'reason-banner violation';
      banner.textContent = `⚠️ आप चेतावनी के बाद स्क्रीन से बाहर निकले, इसलिए आपका टेस्ट स्वतः सबमिट कर दिया गया।`;
    } else if (reason === 'timeout') {
      banner.className = 'reason-banner timeout';
      banner.textContent = `⏰ 3 घंटे की समय-सीमा पूरी होने पर आपका टेस्ट स्वतः सबमिट कर दिया गया।`;
    } else {
      banner.className = 'reason-banner normal';
      banner.textContent = `✅ आपका DECE-02 (सेट ${state.setNumber}) टेस्ट सफलतापूर्वक सबमिट हो गया है!`;
    }

    $('res-header-sub').textContent = `IGNOU DECE-02 • सेट ${state.setNumber}`;
    $('res-set-title').textContent = `DECE-02 मॉडल पेपर — सेट ${state.setNumber}`;
    $('res-student-name').textContent = state.studentName;
    if (state.studentRoll) {
      $('res-student-roll').textContent = state.studentRoll;
      $('res-student-roll-wrap').style.display = 'inline';
    } else {
      $('res-student-roll-wrap').style.display = 'none';
    }
    $('res-date').textContent = new Date(state.endedAt).toLocaleString('hi-IN');
    $('res-time-taken').textContent = formatDuration(timeTakenSec);

    $('res-score').textContent = correct;
    $('res-correct').textContent = correct;
    $('res-wrong').textContent = wrong;
    $('res-skipped').textContent = skipped;
    $('res-accuracy').textContent = `${accuracy}%`;

    const gradeEl = $('res-grade');
    if (correct >= 80) gradeEl.textContent = 'उत्कृष्ट प्रदर्शन 🏆';
    else if (correct >= 65) gradeEl.textContent = 'बहुत अच्छा 🌟';
    else if (correct >= 50) gradeEl.textContent = 'संतोषजनक / उत्तीर्ण 👍';
    else gradeEl.textContent = 'अधिक अभ्यास आवश्यक 📚';

    // Render Block-wise bars
    const bList = $('block-report-list');
    bList.innerHTML = '';
    Object.keys(blockStats).forEach(blockName => {
      const { total, correct: c } = blockStats[blockName];
      const pct = Math.round((c / total) * 100);
      const color = pct >= 70 ? '#059669' : pct >= 45 ? '#d97706' : '#dc2626';
      const row = document.createElement('div');
      row.innerHTML = `
        <div class="b-row-head">
          <span></span>
          <strong>${c} / ${total} (${pct}%)</strong>
        </div>
        <div class="b-track"><div class="b-fill" style="width:${pct}%; background:${color};"></div></div>
      `;
      row.querySelector('.b-row-head span').textContent = blockName;
      bList.appendChild(row);
    });

    state.reviewFilter = 'all';
    document.querySelectorAll('.f-pill').forEach(p => {
      p.classList.toggle('active', p.dataset.filter === 'all');
    });
    renderReviewList();
    showView('view-result');
  };

  window.filterReview = function (filter) {
    state.reviewFilter = filter;
    document.querySelectorAll('.f-pill').forEach(p => {
      p.classList.toggle('active', p.dataset.filter === filter);
    });
    renderReviewList();
  };

  function renderReviewList() {
    const container = $('review-list');
    container.innerHTML = '';
    let rendered = 0;

    state.questions.forEach((q, idx) => {
      const userAns = state.answers[idx];
      let status = 'skipped';
      if (userAns !== undefined) {
        status = userAns === q.answer ? 'correct' : 'wrong';
      }
      if (state.reviewFilter !== 'all' && state.reviewFilter !== status) return;
      rendered++;

      const statusText = status === 'correct'
        ? '✓ सही (+1)'
        : status === 'wrong'
          ? '✕ गलत (0)'
          : '— छोड़ा गया (0)';

      const card = document.createElement('article');
      card.className = `rev-card rev-${status}`;

      const optsHtml = q.options.map((opt, oi) => {
        let cls = 'rev-opt';
        let tag = '';
        if (oi === q.answer) { cls += ' is-correct'; tag = '  ✓ सही उत्तर'; }
        else if (oi === userAns && userAns !== q.answer) { cls += ' is-wrong'; tag = '  ✕ आपका उत्तर'; }
        return `<div class="${cls}" data-opt="${oi}">(${oi + 1}) </div>`;
      }).join('');

      card.innerHTML = `
        <div class="rev-head">
          <span class="q-num-badge">प्रश्न ${idx + 1}</span>
          <span class="q-block-badge"></span>
          <span class="rev-status s-${status}">${statusText}</span>
        </div>
        <div class="rev-q"></div>
        <div class="rev-opts">${optsHtml}</div>
        <div class="rev-exp"><strong>व्याख्या:</strong> <span></span></div>
      `;

      card.querySelector('.q-block-badge').textContent = q.block;
      card.querySelector('.rev-q').textContent = q.question;
      card.querySelectorAll('.rev-opt').forEach((el, oi) => {
        let suffix = '';
        if (oi === q.answer) suffix = ' — ✓ सही उत्तर';
        else if (oi === userAns && userAns !== q.answer) suffix = ' — ✕ आपका उत्तर';
        el.textContent = `(${oi + 1}) ${q.options[oi]}${suffix}`;
      });
      card.querySelector('.rev-exp span').textContent = q.explanation;
      container.appendChild(card);
    });

    if (rendered === 0) {
      container.innerHTML = `<div class="rev-card" style="text-align:center;color:#64748b;">इस श्रेणी में कोई प्रश्न नहीं है।</div>`;
    }
  }

  window.shareResultOnWhatsApp = function () {
    const r = state.lastResult;
    if (!r) return;
    const url = getShareUrl(state.setNumber);
    const msg = `📊 *IGNOU DECE-02 मॉक टेस्ट परिणाम — सेट ${state.setNumber}*\n` +
      `विद्यार्थी: *${state.studentName}*\n` +
      `प्राप्तांक: *${r.correct} / 100*\n` +
      `सही: ${r.correct} | गलत: ${r.wrong} | छोड़े: ${r.skipped}\n` +
      `सटीकता: ${r.accuracy}% | समय: ${formatDuration(r.timeTakenSec)}\n\n` +
      `आप भी यह टेस्ट दें:\n${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };

  window.switchToOtherSet = function () {
    const other = state.setNumber === 1 ? 2 : 1;
    openInstructions(other);
  };

  window.retakeCurrentSet = function () {
    openInstructions(state.setNumber);
  };

  // ==================== INIT (DEEP LINK SUPPORT) ====================
  function init() {
    const params = new URLSearchParams(window.location.search);
    const setParam = params.get('set');
    if (setParam === '1' || setParam === '2') {
      openInstructions(parseInt(setParam, 10));
    } else {
      showView('view-hub');
    }
  }

  init();
})();
