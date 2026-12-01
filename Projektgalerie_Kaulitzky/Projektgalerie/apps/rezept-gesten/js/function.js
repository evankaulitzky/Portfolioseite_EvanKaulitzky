// A single cooking timer follows the recipe as the active step changes.
var TIMER_DURATION = 10 * 60 * 1000;
var recipeTimer = { deadline: null, remaining: TIMER_DURATION, state: 'idle', tick: null };

function toggleRecipeTimer() {
  if (recipeTimer.state === 'running') stopRecipeTimer();
  else startRecipeTimer();
}

function startRecipeTimer() {
  if (recipeTimer.state === 'running') return;
  var resuming = recipeTimer.state === 'paused';
  if (!resuming) recipeTimer.remaining = TIMER_DURATION;
  recipeTimer.state = 'running';
  recipeTimer.deadline = Date.now() + recipeTimer.remaining;
  updateRecipeTimer();
  hfToast(resuming ? 'Timer läuft weiter.' : 'Timer gestartet · 10 Minuten');
}

function stopRecipeTimer() {
  if (recipeTimer.state !== 'running') return;
  recipeTimer.remaining = Math.max(0, recipeTimer.deadline - Date.now());
  if (!recipeTimer.remaining) { updateRecipeTimer(); return; }
  clearTimeout(recipeTimer.tick);
  recipeTimer.deadline = null;
  recipeTimer.state = 'paused';
  renderRecipeTimer();
  hfToast('Timer pausiert. Die Restzeit bleibt erhalten.');
}

function resetRecipeTimer() {
  clearTimeout(recipeTimer.tick);
  recipeTimer.deadline = null;
  recipeTimer.remaining = TIMER_DURATION;
  recipeTimer.state = 'idle';
  renderRecipeTimer();
  hfToast('Timer zurückgesetzt.');
}

function updateRecipeTimer() {
  clearTimeout(recipeTimer.tick);
  recipeTimer.remaining = Math.max(0, recipeTimer.deadline - Date.now());
  if (recipeTimer.remaining > 0) {
    recipeTimer.tick = setTimeout(updateRecipeTimer, recipeTimer.remaining % 1000 || 1000);
  } else {
    recipeTimer.deadline = null;
    recipeTimer.state = 'done';
    hfToast('Die Kochzeit ist abgelaufen.');
  }
  renderRecipeTimer();
}

function renderRecipeTimer() {
  var timerBox = document.getElementById('timerbox');
  timerBox.hidden = recipeTimer.state === 'idle';
  timerBox.dataset.state = recipeTimer.state;
  var status = document.getElementById('hf-timer-state');
  status.textContent = {
    idle: 'Koch-Timer', running: 'Koch-Timer', paused: 'Timer pausiert', done: 'Kochzeit abgelaufen'
  }[recipeTimer.state];
  var seconds = Math.ceil(recipeTimer.remaining / 1000);
  var time = [Math.floor(seconds / 60), seconds % 60]
    .map(function (part) { return String(part).padStart(2, '0'); }).join(':');
  document.getElementById('hms').textContent = time;
  var action = { idle: 'starten', running: 'pausieren', paused: 'fortsetzen', done: 'neu starten' }[recipeTimer.state];
  var label = 'Timer ' + action;
  var timerButton = document.querySelector('.hf-bar [data-act="timer"]');
  timerButton.textContent = recipeTimer.state === 'idle' ? 'Timer' : time;
  timerButton.setAttribute('aria-label', recipeTimer.state === 'idle' ? label : time + ' Restzeit, ' + label);
  document.querySelectorAll('[data-timer-action]').forEach(function (button) {
    button.textContent = button.closest('#timerbox')
      ? action.charAt(0).toUpperCase() + action.slice(1)
      : label;
  });
}
