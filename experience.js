// Presentation enhancements. Sound is opt-in for this page session.
(() => {
  'use strict';
  const app = window.fitstreakApp;
  if (!app) return;
  const $ = id => document.getElementById(id);
  $('sound-enabled').checked = false;
  $('sound-preview').disabled = true;
  let audio = null;
  let soundOn = false;
  let latestIdea = '';
  let previousCount = app.snapshot().entries.length;
  let milestone = false;
  function greeting() {
    if (location.hash && location.hash !== '#dashboard') return;
    const hour = new Date().getHours();
    const period = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    $('page-subtitle').textContent = 'Good ' + period + '. Small movements. Big consistency.';
  }
  function updateInsights() {
    const { entries, goal } = app.snapshot();
    const today = app.today(), start = app.daysAgo(6), priorStart = app.daysAgo(13);
    const week = entries.filter(e => e.date >= start && e.date <= today);
    const prior = entries.filter(e => e.date >= priorStart && e.date < start);
    const minutes = list => list.reduce((total, e) => total + e.duration, 0);
    const total = minutes(week), priorTotal = minutes(prior);
    const todayEntries = entries.filter(e => e.date === today);
    const recentDates = new Set(entries.filter(e => e.date >= app.daysAgo(2) && e.date <= today).map(e => e.date));
    $('recovery-note').hidden = recentDates.size > 0 || !entries.some(e => e.date < app.daysAgo(2));
    $('today-movement').textContent = 'Today · ' + minutes(todayEntries) + ' min recorded';
    const comparison = prior.length ? ' The preceding seven days contained ' + priorTotal + ' minutes.' :
      ' No activities were recorded in the preceding seven days.';
    $('progress-explanation').textContent = 'In the last seven calendar days, you recorded ' + total +
      ' minutes across ' + new Set(week.map(e => e.date)).size + ' active days. Your chosen goal is ' +
      goal + ' minutes.' + comparison;
    if (entries.length > previousCount && [1, 5, 10].some(n => previousCount < n && entries.length >= n)) {
      milestone = true;
      const hero = document.querySelector('.hero');
      hero.classList.remove('milestone-arrived');
      requestAnimationFrame(() => hero.classList.add('milestone-arrived'));
      setTimeout(() => hero.classList.remove('milestone-arrived'), 900);
    }
    previousCount = entries.length;
  }
  const ideas = {
    Walking: 'a comfortable walk', Running: 'an easy movement break', Cycling: 'a gentle cycle if you have a suitable place',
    Strength: 'a few comfortable bodyweight movements', Yoga: 'a gentle stretch or yoga session',
    Swimming: 'an easy swim if a suitable pool is available', Other: 'a movement break you enjoy'
  };
  $('show-idea').addEventListener('click', () => {
    const { entries } = app.snapshot();
    const counts = new Map();
    for (const entry of entries) {
      if (entry.date >= app.daysAgo(6) && entry.date <= app.today()) {
        counts.set(entry.type, (counts.get(entry.type) || 0) + entry.duration);
      }
    }
    const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const choice = common === 'Yoga' ? 'Walking' : 'Yoga';
    const time = $('idea-time').value;
    latestIdea = 'If it sounds comfortable, consider ' + ideas[choice] + ' within your ' + time +
      '-minute window. A shorter session or rest is also fine.';
    $('idea-result').textContent = latestIdea;
  });
  $('insight-coach').addEventListener('click', () => {
    if (latestIdea && !$('coach-input').value) {
      $('coach-input').value = 'Help me consider a gentle activity within ' + $('idea-time').value + ' minutes.';
    }
  });
  function playTone(kind) {
    if (!soundOn || !audio || audio.state !== 'running') return;
    const now = audio.currentTime;
    const click = kind === 'click';
    const notes = click ? [440] : kind === 'milestone' ? [620, 820] : [620];
    notes.forEach((frequency, index) => {
      const start = now + index * .085;
      const oscillator = audio.createOscillator(), gain = audio.createGain();
      oscillator.type = 'sine'; oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(click ? .008 : .025, start + .012);
      gain.gain.exponentialRampToValueAtTime(.001, start + (click ? .045 : .075));
      oscillator.connect(gain); gain.connect(audio.destination);
      oscillator.start(start); oscillator.stop(start + (click ? .05 : .08));
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    });
  }
  $('sound-enabled').addEventListener('change', async () => {
    soundOn = false;
    $('sound-preview').disabled = true;
    if (!$('sound-enabled').checked) {
      if (audio) { audio.close?.().catch(() => {}); audio = null; }
      $('sound-status').textContent = 'Sounds off.';
      return;
    }
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error();
      audio ||= new Audio();
      await audio.resume();
      if (!$('sound-enabled').checked || audio.state !== 'running') throw new Error();
      soundOn = true;
      $('sound-preview').disabled = false;
      $('sound-status').textContent = 'Sounds on. Use Preview sound to hear the tone.';
    } catch {
      $('sound-enabled').checked = false;
      $('sound-status').textContent = 'Audio is unavailable in this browser.';
    }
  });
  $('sound-preview').addEventListener('click', () => playTone('confirmation'));
  document.addEventListener?.('click', event => {
    const control = event.target?.closest?.('button, .navigation a');
    if (control && !control.disabled && control.id !== 'sound-preview' && control.id !== 'sound-enabled') playTone('click');
  });
  const toast = $('toast');
  new MutationObserver(() => {
    if (['Activity saved.', 'Activity change recorded.', 'Weekly goal change recorded.'].includes(toast.textContent)) {
      playTone(milestone ? 'milestone' : 'confirmation');
      milestone = false;
    }
  }).observe(toast, { childList: true, characterData: true, subtree: true });
  const messages = $('coach-messages');
  new MutationObserver(() => {
    for (const bubble of messages.querySelectorAll('.chat-message')) {
      bubble.classList.toggle('is-thinking', bubble.textContent.includes('Thinking…'));
    }
  }).observe(messages, { childList: true, characterData: true, subtree: true });
  window.addEventListener('fitstreak:updated', updateInsights);
  window.addEventListener('hashchange', greeting);
  greeting(); updateInsights();
})();
