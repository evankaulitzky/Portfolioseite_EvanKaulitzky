(function () {
  const buttons = document.querySelectorAll('[data-demo-role]');
  const feedback = document.getElementById('entry-feedback');
  const reset = document.getElementById('entry-reset');

  reset.addEventListener('click', () => {
    if (!window.confirm('Alle Änderungen an den lokalen Demo-Daten zurücksetzen?')) return;
    window.DCA_DEMO.reset();
    reset.hidden = true;
    feedback.textContent = 'Die Beispieldaten sind wieder verfügbar.';
  });

  for (const button of buttons) {
    button.addEventListener('click', async () => {
      for (const option of buttons) option.disabled = true;
      feedback.textContent = 'Die Demo wird geöffnet…';

      try {
        const response = await fetch('/api/demo/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: button.dataset.demoRole })
        });
        if (response.status === 404) {
          const result = await response.json();
          feedback.textContent = result.error;
          reset.hidden = false;
          for (const option of buttons) option.disabled = false;
          return;
        }
        if (!response.ok) throw new Error('Demo login failed');
        location.assign('index.html');
      } catch {
        feedback.textContent = 'Die Demo-Anmeldung ist gerade fehlgeschlagen. Bitte versuchen Sie es noch einmal.';
        for (const option of buttons) option.disabled = false;
      }
    });
  }
})();
