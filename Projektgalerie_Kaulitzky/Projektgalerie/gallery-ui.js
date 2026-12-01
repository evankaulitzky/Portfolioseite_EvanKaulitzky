(() => {
  const projects = window.EXHIBITS || [];
  const portal = document.getElementById('portal');
  const canvas = document.getElementById('scene');
  const heroScene = document.getElementById('heroScene');
  const room = document.getElementById('room');
  const catalog = document.getElementById('projectList');
  const overview = document.getElementById('overview');
  const overviewButton = document.getElementById('overviewBtn');
  const roomStarts = [...document.querySelectorAll('[data-enter-room]')];
  const sceneStatus = document.getElementById('sceneStatus');
  const viewer = document.getElementById('viewer');
  const viewerTitle = document.getElementById('viewerTitle');
  const frame = document.getElementById('viewerFrame');
  const closeButton = document.getElementById('viewerClose');
  const newTab = document.getElementById('viewerNewTab');
  const repo = document.getElementById('viewerRepo');
  const info = document.getElementById('viewerInfo');
  const documentView = document.getElementById('viewerDocument');
  const documentPage = document.getElementById('viewerDocumentPage');
  const documentError = document.getElementById('viewerDocumentError');
  const desktop = /(?:^|[?&])programm=1(?:&|$)/.test(location.search);
  const documents = [...document.querySelectorAll('.document-list a')].map(link => {
    const url = link.getAttribute('href');
    return {
      title: link.querySelector('strong').textContent,
      subtitle: link.querySelector('span').textContent,
      kind: 'document',
      url,
      preview: url.replace('unterlagen/', 'unterlagen/vorschau/').replace(/\.pdf$/, '.webp'),
    };
  });
  let mode = 'portal';
  let previousMode = mode;
  let catalogScroll = 0;
  let returnFocus;
  let roomOpener;
  let project;
  let lastEscape = -Infinity;
  let scene;

  function toggleOverview(show, moveFocus) {
    overview.hidden = !show;
    overviewButton.setAttribute('aria-expanded', String(show));
    if (show) scene?.releasePointer();
    if (moveFocus) (show ? overview.querySelector('button') : overviewButton)?.focus();
  }

  function setMode(next) {
    if (mode === 'portal' && next !== 'portal') catalogScroll = window.scrollY;
    if (next === 'room' && canvas.parentElement !== document.body) document.body.prepend(canvas);
    if (next === 'portal' && canvas.parentElement !== heroScene) heroScene.append(canvas);
    mode = next;
    document.body.dataset.mode = next;
    portal.hidden = next !== 'portal';
    room.hidden = next !== 'room';
    viewer.hidden = next !== 'viewer';
    if (next !== 'room') {
      toggleOverview(false, false);
      scene?.releasePointer();
    }
    if (next === 'portal') window.scrollTo(0, catalogScroll);
  }

  function openExhibit(ex, opener = document.activeElement) {
    if (mode === 'viewer') return;
    previousMode = mode;
    returnFocus = opener;
    project = ex;
    lastEscape = -Infinity;
    viewerTitle.textContent = ex.title;
    frame.title = ex.title;
    const isDocument = ex.kind === 'document';
    const needsServer = ex.kind === 'game' && location.protocol === 'file:';
    newTab.hidden = !ex.url || needsServer || (desktop && !isDocument);
    newTab.textContent = isDocument
      ? (desktop ? 'Vollständiges PDF öffnen' : 'Vollständiges PDF öffnen ↗')
      : 'Neuer Tab ↗';
    repo.hidden = !ex.repo;
    if (ex.url) newTab.href = ex.url;
    if (ex.repo) repo.href = ex.repo;
    frame.hidden = isDocument || !ex.url || needsServer;
    info.hidden = isDocument || !frame.hidden;
    documentView.hidden = !isDocument;
    if (isDocument) {
      documentPage.hidden = false;
      documentError.hidden = true;
      documentPage.alt = `${ex.title}, Vorschau der ersten Seite`;
      documentPage.src = ex.preview;
      documentView.scrollTop = 0;
    } else if (frame.hidden) {
      const title = document.createElement('h2');
      const description = document.createElement('p');
      title.textContent = ex.title;
      description.textContent = ex.description || ex.subtitle || '';
      info.replaceChildren(title, description);
      if (needsServer || ex.note) {
        const note = document.createElement('p');
        note.textContent = needsServer
          ? 'Starte „Projektgalerie starten.cmd“, um dieses Spiel zu öffnen.'
          : ex.note;
        info.append(note);
      }
    } else {
      frame.src = ex.url;
    }
    setMode('viewer');
    closeButton.focus();
  }

  function showFullDocument(show) {
    documentView.hidden = show;
    frame.hidden = !show;
    frame.src = show ? project.url : 'about:blank';
    newTab.textContent = show ? 'Zur ersten Seite' : 'Vollständiges PDF öffnen';
  }

  if (desktop) {
    newTab.removeAttribute('target');
    newTab.addEventListener('click', event => {
      event.preventDefault();
      showFullDocument(!documentView.hidden);
    });
    for (const link of portal.querySelectorAll('a[href^="unterlagen/"]')) {
      const exhibit = documents.find(item => item.url === link.getAttribute('href'));
      if (!exhibit) continue;
      link.removeAttribute('target');
      link.addEventListener('click', event => {
        event.preventDefault();
        openExhibit(exhibit, link);
        showFullDocument(true);
      });
    }
  }

  function closeViewer() {
    setMode(previousMode);
    frame.src = 'about:blank';
    documentPage.removeAttribute('src');
    project = undefined;
    if (previousMode === 'room') scene?.focus();
    else returnFocus?.focus({ preventScroll: true });
  }

  function viewerEscape(event) {
    if (mode !== 'viewer' || event.key !== 'Escape' || event.repeat || event.defaultPrevented) return;
    if (event.currentTarget !== window && frame.contentDocument?.querySelector('dialog:modal')) return;
    if (project?.kind === 'game' && event.currentTarget !== window) {
      const now = performance.now();
      if (now - lastEscape > 700) {
        lastEscape = now;
        return;
      }
    }
    event.preventDefault();
    event.stopPropagation();
    closeViewer();
  }

  function leaveRoom() {
    if (mode !== 'room') return;
    setMode('portal');
    roomOpener?.focus({ preventScroll: true });
  }

  const standList = document.getElementById('overviewList');
  projects.forEach(ex => {
    const row = document.createElement('li');
    const card = document.createElement('a');
    const title = document.createElement('span');
    const arrow = document.createElement('span');
    const subtitle = document.createElement('span');
    card.className = 'project-card';
    card.href = ex.url || ex.repo || '#projekte';
    card.style.setProperty('--project-color', ex.accent || '');
    title.className = 'project-title';
    title.textContent = ex.title;
    arrow.className = 'arrow';
    arrow.textContent = '↗';
    arrow.setAttribute('aria-hidden', 'true');
    subtitle.className = 'project-subtitle';
    subtitle.textContent = ex.subtitle;
    card.append(title, arrow, subtitle);
    card.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openExhibit(ex, card);
    });
    row.append(card);
    catalog.append(row);
  });

  function addDestination(list, ex, index, label) {
    const stand = document.createElement('li');
    const button = document.createElement('button');
    const number = document.createElement('span');
    button.type = 'button';
    button.className = 'stand-button';
    if (ex.accent) button.style.setProperty('--project-color', ex.accent);
    number.className = 'stand-number';
    number.textContent = label;
    number.setAttribute('aria-hidden', 'true');
    button.append(number, ex.title);
    button.addEventListener('click', () => {
      scene?.teleport(index);
      toggleOverview(false, false);
      scene?.focus();
    });
    stand.append(button);
    list.append(stand);
  }
  projects.forEach((ex, index) => addDestination(standList, ex, index, index + 1));
  const documentList = document.getElementById('roomDocumentList');
  documents.forEach((ex, index) => addDestination(documentList, ex, projects.length + index, 'PDF'));

  document.getElementById('projectCount').textContent = `${projects.length} Projekte zum Ausprobieren`;
  if (!projects.length) sceneStatus.textContent = 'Die Projektliste konnte nicht geladen werden.';
  for (const button of roomStarts) {
    button.addEventListener('click', () => {
      if (!scene) return;
      roomOpener = button;
      setMode('room');
      scene.enter(button.dataset.enterRoom);
    });
  }
  document.getElementById('documentWallBtn').addEventListener('click', () => {
    toggleOverview(false, false);
    scene?.showDocuments();
  });
  document.getElementById('roomExit').addEventListener('click', leaveRoom);
  overviewButton.addEventListener('click', () => toggleOverview(overview.hidden, true));
  closeButton.addEventListener('click', closeViewer);
  documentPage.addEventListener('error', () => {
    if (documentView.hidden) return;
    documentPage.hidden = true;
    documentError.hidden = false;
  });
  window.addEventListener('keydown', viewerEscape);
  frame.addEventListener('load', () => {
    try {
      if (frame.contentWindow.location.href !== 'about:blank') {
        frame.contentWindow.addEventListener('keydown', viewerEscape);
      }
    } catch {
      // Local files may use separate origins. The viewer toolbar is still available.
    }
  });

  const sceneLoadTimer = setTimeout(() => {
    if (!scene && projects.length) sceneStatus.textContent = 'Der 3D-Raum konnte nicht geladen werden.';
  }, 3500);

  window.galleryUi = {
    documents,
    registerScene(controls) {
      scene = controls;
      clearTimeout(sceneLoadTimer);
      sceneStatus.textContent = '';
      for (const button of roomStarts) button.disabled = false;
    },
    sceneUnavailable() {
      clearTimeout(sceneLoadTimer);
      sceneStatus.textContent = '3D ist in diesem Browser nicht verfügbar.';
    },
    isRoom: () => mode === 'room',
    isOverview: () => !overview.hidden,
    toggleOverview: () => toggleOverview(overview.hidden, true),
    closeOverview: () => toggleOverview(false, false),
    openExhibit,
    leaveRoom,
  };
})();
