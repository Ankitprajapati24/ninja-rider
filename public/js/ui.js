import { formatScore } from './game.js';
import { PORTFOLIO_URL } from './config.js';
import { FIGHTERS, fighterById } from './fighters.js';
import { TIMES, timeById } from './times.js';

const NAME_PATTERN = /^[\p{L}\p{N} ._'-]+$/u;
const MENU_BOARD_SIZE = 5;
const FIGHTER_KEY = 'ninjaRider.fighter', TIME_KEY = 'ninjaRider.time', TRAINED_KEY = 'ninjaRider.trained';
const KEYS = [
  [['KeyW', 'W'], ['ArrowUp', '↑'], 'Ride'], [['KeyA', 'A'], ['KeyD', 'D'], ['ArrowLeft', '←'], ['ArrowRight', '→'], 'Turn'], [['KeyS', 'S'], ['ArrowDown', '↓'], 'Slow'],
  [['ShiftLeft', 'Shift'], 'Gallop'], [['Space', 'Space'], 'Jump, dodge'], [['KeyF', 'F'], 'Sword'], [['KeyG', 'G'], 'Throw star'], [['KeyE', 'E'], 'Rage move'],
];
const SUNS = { morning: '#ffc978', day: '#fff2b8', evening: '#e8602c', night: 'radial-gradient(circle at 70% 35%, transparent 45%, #dfe8ff 47%)' };

function loadFighter() {
  try { return fighterById(localStorage.getItem(FIGHTER_KEY)).id; } catch { return FIGHTERS[0].id; }
}

const cleanName = (value) => value.normalize('NFC').trim().replace(/\s+/g, ' ');

function nameProblem(name) {
  if (name.length < 2 || name.length > 20) return 'Use 2 to 20 characters.';
  if (!NAME_PATTERN.test(name)) return "Use letters, numbers, spaces and . _ ' - only.";
  return null;
}

// Fills a leaderboard list. Names come from other players, so they only ever go in as text.
function renderBoard(list, rows) {
  list.replaceChildren(...rows.map((row, i) => {
    const item = document.createElement('li');
    if (row.you) item.className = 'you';
    const rank = document.createElement('span');
    rank.className = 'rank';
    rank.textContent = String(i + 1);
    const who = document.createElement('span');
    who.className = 'who';
    const name = document.createElement('b');
    name.textContent = row.name;
    who.append(name);
    if (row.place) {
      const place = document.createElement('small');
      place.textContent = row.place;
      who.append(place);
    }
    const score = document.createElement('span');
    score.className = 'pts';
    score.textContent = formatScore(row.score);
    item.append(rank, who, score);
    return item;
  }));
}

// Menu, results and feedback screens, and the link between them and the server.
// onTime(id) changes the time of day; onFighter(id) puts the chosen fighter in the saddle.
export function createUi({ api, game, audio, onFighter, onSkip, onTime }) {
  const $ = (id) => document.getElementById(id);
  const nameInput = $('playerName'), startBtn = $('startBtn'), nameError = $('nameError');
  const feedbackForm = $('feedbackForm'), feedbackSend = $('feedbackSend'), feedbackStatus = $('feedbackStatus');
  const feedbackHome = $('feedbackHome'), dialog = $('feedbackDialog');
  const stars = [...document.querySelectorAll('#stars button')];
  let playIdPromise = Promise.resolve(null), roundOpen = false, lastPlayId = null, rating = 0, feedbackSent = false;

  function showWelcome() {
    const name = api.player?.name;
    if (name) nameInput.value = name;
    $('welcome').textContent = name ? `Welcome back, ${name}.` : '';
    $('welcome').hidden = !name;
  }

  async function refreshMenuBoard() {
    const rows = await api.leaderboard();
    $('menuFeedbackBtn').hidden = !api.online || !api.player?.playerId || feedbackSent;
    $('menuBoardWrap').hidden = rows === null;
    if (rows === null) return;
    $('menuBoardEmpty').hidden = rows.length > 0;
    renderBoard($('menuBoard'), rows.slice(0, MENU_BOARD_SIZE));
  }

  // a new player gets the short training first; later it is only on request
  let training = false;
  const trained = () => { try { return localStorage.getItem(TRAINED_KEY) === 'yes'; } catch { return false; } };
  $('trainingBtn').addEventListener('click', () => { wantTraining = true; $('nameForm').requestSubmit(); });
  $('skipBtn').addEventListener('click', onSkip);
  let wantTraining = false;

  function begin() {
    training = wantTraining || !trained();
    wantTraining = false;
    try { localStorage.setItem(TRAINED_KEY, 'yes'); } catch { /* shown again next time */ }
    lastPlayId = null;
    // restarting an unfinished round keeps its id, so quick restarts do not use up the server's limit
    playIdPromise = roundOpen ? playIdPromise.then((id) => id ?? api.startRound()) : api.startRound();
    roundOpen = true;
    game.start();
  }

  function restart() {
    if (['playing', 'paused', 'countdown'].includes(game.state)) begin();
  }

  for (const list of document.querySelectorAll('.keylist')) {
    list.append(...KEYS.map((row) => {
      const item = document.createElement('span');
      item.append(...row.slice(0, -1).map(([code, label]) => {
        const key = Object.assign(document.createElement('kbd'), { textContent: label });
        key.dataset.key = code;
        return key;
      }), ` ${row.at(-1)}`);
      return item;
    }));
  }

  // --- choosing the time of day, in the menu and while paused
  let time = timeById(null).id;
  try { time = timeById(localStorage.getItem(TIME_KEY)).id; } catch { /* the usual time */ }
  const timeInputs = [...document.querySelectorAll('.times')].flatMap((group, g) => TIMES.map((t) => {
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: `time-${g}`, value: t.id });
    const face = Object.assign(document.createElement('span'), { textContent: t.name });
    face.style.setProperty('--sun', SUNS[t.id]);
    label.append(input, face);
    input.addEventListener('change', () => pickTime(t.id));
    group.append(label);
    return input;
  }));
  function pickTime(id) {
    time = id;
    for (const input of timeInputs) input.checked = input.value === id;
    try { localStorage.setItem(TIME_KEY, id); } catch { /* not remembered */ }
    onTime(id);
  }

  // --- choosing a fighter
  const cards = FIGHTERS.map((fighter) => {
    const label = document.createElement('label');
    label.className = 'fighter';
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'fighter', value: fighter.id });
    const picture = Object.assign(document.createElement('img'), { alt: '', width: 96, height: 96 });
    const name = Object.assign(document.createElement('b'), { textContent: fighter.name });
    label.style.setProperty('--own', fighter.clan);
    label.append(input, picture, name);
    input.addEventListener('change', () => pickFighter(fighter.id));
    return { id: fighter.id, label, input, picture };
  });
  $('fighters').append(...cards.map((c) => c.label));

  const top = (key) => Math.max(...FIGHTERS.map((f) => f[key]));
  const stat = (name, value, max) => {
    const row = document.createElement('div'), bar = document.createElement('i'), fill = document.createElement('i');
    row.className = 'stat';
    // the weakest fighter still shows a good part of the bar, so differences read as style, not as failure
    fill.style.width = `${Math.round(30 + 70 * ((value / max - 0.65) / 0.35))}%`;
    bar.append(fill);
    row.append(Object.assign(document.createElement('small'), { textContent: name }), bar);
    return row;
  };
  function pickFighter(id) {
    const fighter = fighterById(id);
    for (const c of cards) c.input.checked = c.id === id;
    $('fighterName').textContent = $('hudName').textContent = fighter.name;
    document.documentElement.style.setProperty('--clan', fighter.clan);
    for (const use of document.querySelectorAll('.mon')) use.setAttribute('href', `#mon-${id}`);
    $('fighterTitle').textContent = fighter.title;
    $('fighterBio').textContent = fighter.bio;
    $('fighterStats').replaceChildren(stat('Speed', fighter.speed, top('speed')), stat('Power', fighter.power, top('power')), stat('Health', fighter.health, top('health')));
    $('fighterMove').textContent = fighter.special.name;
    $('fighterMoveText').textContent = fighter.special.text;
    try { localStorage.setItem(FIGHTER_KEY, id); } catch { /* not remembered */ }
    onFighter(id);
  }
  const step = (by) => {
    const at = cards.findIndex((c) => c.input.checked);
    pickFighter(cards[(at + by + cards.length) % cards.length].id);
  };
  $('prevFighter').addEventListener('click', () => step(-1));
  $('nextFighter').addEventListener('click', () => step(1));
  // in the lobby the arrow keys walk along the line of fighters
  window.addEventListener('keydown', (e) => {
    if (game.state !== 'menu' || dialog.open || e.target.closest?.('input, textarea')) return;
    if (e.code === 'ArrowLeft') step(-1);
    else if (e.code === 'ArrowRight') step(1);
  });
  pickFighter(loadFighter());
  for (const input of timeInputs) input.checked = input.value === time;

  $('nameForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    audio.unlock();
    const name = cleanName(nameInput.value);
    const problem = nameProblem(name);
    nameError.textContent = problem ?? '';
    nameError.hidden = !problem;
    if (problem) {
      wantTraining = false;
      nameInput.focus();
      return;
    }
    startBtn.disabled = true;
    startBtn.textContent = 'Starting…';
    const result = await api.register(name);
    startBtn.disabled = false;
    startBtn.textContent = 'Fight';
    if (!result.ok) {
      nameError.textContent = result.error;
      nameError.hidden = false;
      return;
    }
    nameInput.blur();
    begin();
  });
  nameInput.addEventListener('input', () => { nameError.hidden = true; });

  $('againBtn').addEventListener('click', begin);
  $('restartBtn').addEventListener('click', restart);
  $('quickRestartBtn').addEventListener('click', restart);
  for (const id of ['menuBtn', 'quitBtn']) {
    $(id).addEventListener('click', () => {
      game.toMenu();
      showWelcome();
      refreshMenuBoard();
    });
  }

  // --- feedback: shown on the results screen, and from the menu in a dialog
  function setRating(value) {
    rating = value;
    stars.forEach((star, i) => star.setAttribute('aria-checked', String(i < value)));
    feedbackSend.disabled = rating === 0;
  }
  stars.forEach((star, i) => star.addEventListener('click', () => setRating(i + 1)));

  feedbackForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!rating) return;
    feedbackSend.disabled = true;
    feedbackStatus.textContent = 'Sending…';
    const result = await api.feedback(rating, $('feedbackText').value, lastPlayId);
    if (!result.ok) {
      feedbackStatus.textContent = result.error;
      feedbackSend.disabled = false;
      return;
    }
    feedbackSent = true;
    feedbackStatus.textContent = 'Thanks! Your feedback was sent.';
    $('feedbackText').value = '';
    setRating(0);
    $('menuFeedbackBtn').hidden = true;
    if (dialog.open) setTimeout(() => dialog.close(), 1200);
  });

  $('menuFeedbackBtn').addEventListener('click', () => {
    feedbackStatus.textContent = '';
    dialog.querySelector('.dialog-body').append(feedbackForm);
    feedbackForm.hidden = false;
    dialog.showModal();
  });
  dialog.addEventListener('close', () => feedbackHome.append(feedbackForm));
  $('closeFeedback').addEventListener('click', () => dialog.close());

  // --- sound
  const muteBtn = $('muteBtn'), musicBtns = [...document.querySelectorAll('.music-toggle')];
  function showSound() {
    muteBtn.setAttribute('aria-pressed', String(audio.muted));
    muteBtn.title = audio.muted ? 'Sound off (M)' : 'Sound on (M)';
    for (const b of musicBtns) {
      b.setAttribute('aria-pressed', String(audio.musicOn));
      b.textContent = audio.musicOn ? 'Music: on' : 'Music: off';
    }
  }
  function toggleMute() {
    audio.unlock();
    audio.setMuted(!audio.muted);
    showSound();
  }
  muteBtn.addEventListener('click', toggleMute);
  for (const b of musicBtns) {
    b.addEventListener('click', () => {
      audio.unlock();
      audio.setMusic(!audio.musicOn);
      showSound();
    });
  }

  const embedded = window.self !== window.top;
  if (PORTFOLIO_URL && !embedded) {
    $('backLink').href = PORTFOLIO_URL;
    $('backLink').hidden = false;
  }
  showWelcome();
  showSound();
  refreshMenuBoard();

  return {
    toggleMute,
    get time() { return time; },
    get training() { return training; },
    playAgain: begin,
    restart,
    setPortrait(id, url) { cards.find((c) => c.id === id).picture.src = url; },
    get dialogOpen() { return dialog.open; },

    async roundOver(result) {
      roundOpen = false;
      const online = Boolean(api.player?.playerId);
      const standing = $('standing');
      standing.textContent = online ? 'Saving your score…' : '';
      $('boardWrap').hidden = true;
      feedbackStatus.textContent = '';
      feedbackForm.hidden = !online || feedbackSent;
      $('feedbackThanks').hidden = !feedbackSent;
      $('overSide').hidden = !online;
      if (!online) return;

      lastPlayId = await playIdPromise;
      const data = await api.finishRound(lastPlayId, result);
      if (!data) {
        standing.textContent = 'Could not save this battle. Check your connection.';
        return;
      }
      standing.textContent = data.flagged
        ? "This battle couldn't be verified, so it isn't on the leaderboard."
        : data.rank ? `You're #${data.rank} of ${data.ranked} riders · best ${formatScore(data.best)}` : '';
      renderBoard($('board'), data.leaderboard);
      $('boardWrap').hidden = data.leaderboard.length === 0;
    },
  };
}
