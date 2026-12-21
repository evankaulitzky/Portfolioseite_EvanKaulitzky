(() => {
  'use strict';

  const root = document.querySelector('app-root');
  const main = document.getElementById('clinic-main');
  const dashboard = document.getElementById('clinic-dashboard');
  const navigation = [...document.querySelectorAll('.clinic-navigation a')];
  const sectionLabel = document.getElementById('clinic-section-label');
  const addOwner = document.getElementById('clinic-add-owner');
  const visitList = document.getElementById('clinic-visit-list');
  const visitStatus = document.getElementById('clinic-visit-status');
  const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });
  let currentPath;

  function getRoute() {
    const path = location.hash.replace(/^#\/?/, '').split('?')[0] || 'welcome';
    return { path, section: path.split('/')[0] };
  }

  async function getRecords(collection) {
    const response = await fetch('/petclinic/api/' + collection);
    if (response.status === 404) return [];
    if (!response.ok) throw new Error('Unable to load ' + collection);
    return response.json();
  }

  function visitRow(visit, pets) {
    const pet = pets.get(visit.petId);
    const row = document.createElement('li');
    const name = document.createElement(pet ? 'a' : 'strong');
    const date = document.createElement('time');
    const description = document.createElement('span');

    name.textContent = pet ? pet.name : 'Pet record';
    if (pet) name.href = '#/owners/' + pet.ownerId;
    date.dateTime = visit.date;
    const parsedDate = new Date(visit.date + 'T00:00:00');
    date.textContent = Number.isNaN(parsedDate.getTime()) ? visit.date : dateFormat.format(parsedDate);
    description.textContent = visit.description;
    row.append(name, date, description);
    return row;
  }

  async function refreshDashboard() {
    try {
      const keys = ['owners', 'pets', 'visits', 'vets'];
      const [owners, pets, visits, vets] = await Promise.all(keys.map(getRecords));
      const counts = [owners.length, pets.length, visits.length, vets.length];
      keys.forEach((key, index) => {
        document.querySelector('[data-total="' + key + '"]').textContent = counts[index];
      });
      const petsById = new Map(pets.map(pet => [pet.id, pet]));
      const recent = visits.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, 4);
      visitList.replaceChildren(...recent.map(visit => visitRow(visit, petsById)));
      visitStatus.textContent = recent.length ? '' : 'No visits recorded yet.';
      visitStatus.hidden = recent.length > 0;
    } catch {
      visitStatus.hidden = false;
      visitStatus.textContent = 'Practice records could not be loaded. Reload this page to try again.';
    }
  }

  function updatePage() {
    const { path, section } = getRoute();
    if (path === currentPath) return;
    const hasNavigated = currentPath !== undefined;
    currentPath = path;

    const active = navigation.find(link => link.dataset.section === section);
    const label = active ? active.textContent.trim() : section === 'pets' ? 'Pets' : section === 'visits' ? 'Visits' : 'Practice';
    sectionLabel.textContent = label;
    navigation.forEach(link => {
      const matches = link === active || (['pets', 'visits'].includes(section) && link.dataset.section === 'owners');
      if (matches) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    document.title = 'Petclinic · ' + (section === 'welcome' ? 'Practice overview' : label);
    dashboard.hidden = section !== 'welcome';
    addOwner.hidden = path !== 'welcome' && path !== 'owners';
    if (!dashboard.hidden) refreshDashboard();
    if (hasNavigated) {
      window.scrollTo(0, 0);
      main.focus({ preventScroll: true });
    }
  }

  function improveControls() {
    root.querySelectorAll('button').forEach(button => {
      button.classList.toggle('clinic-delete', /^delete\b/i.test(button.textContent.trim()));
    });
    root.querySelectorAll('app-pettype-list input[readonly], app-specialty-list input[readonly]').forEach(input => {
      input.tabIndex = -1;
      input.setAttribute('aria-label', input.closest('app-pettype-list') ? 'Pet type' : 'Specialty');
    });
    root.querySelectorAll('label:not([for])').forEach(label => {
      const field = label.parentElement.querySelector('input:not([type="hidden"]), select, textarea');
      if (field && field.id) label.htmlFor = field.id;
    });
    root.querySelectorAll('.alert-danger, app-owner-list .xd-container > div:not(.table-responsive)').forEach(element => {
      element.setAttribute('role', element.classList.contains('alert-danger') ? 'alert' : 'status');
    });

    const owners = root.querySelector('#ownersTable table');
    if (owners) {
      // Keep table semantics when narrow screens lay out the rows as cards.
      owners.setAttribute('role', 'table');
      owners.setAttribute('aria-label', 'Owners');
      owners.querySelectorAll('thead, tbody').forEach(group => group.setAttribute('role', 'rowgroup'));
      const headers = Array.from(owners.tHead.rows[0].cells);
      headers.forEach(header => {
        header.setAttribute('role', 'columnheader');
        header.scope = 'col';
      });
      Array.from(owners.rows).forEach(row => {
        row.setAttribute('role', 'row');
        if (row.parentElement === owners.tHead) return;
        Array.from(row.cells).forEach((cell, column) => {
          cell.setAttribute('role', 'cell');
          cell.dataset.label = headers[column].textContent.trim();
        });
      });
    }
  }

  document.querySelector('.clinic-skip').addEventListener('click', event => {
    event.preventDefault();
    main.focus();
  });
  const fieldNames = { birthDate: 'Birth date', date: 'Date', name: 'Name', type: 'Type', description: 'Description',
    firstName: 'First name', lastName: 'Last name', address: 'Address', city: 'City', telephone: 'Telephone' };
  let notice;
  window.addEventListener('petclinic:invalid', event => {
    const label = fieldNames[event.detail.field] || event.detail.field;
    if (!notice) {
      notice = document.createElement('div');
      notice.className = 'clinic-notice';
      notice.setAttribute('role', 'alert');
    }
    notice.textContent = `Not saved: ${label} is required. Please fill it in and try again.`;
    const form = root.querySelector('form');
    (form || main).prepend(notice);
    const input = form && form.querySelector(`[name="${event.detail.field}"], #${CSS.escape(event.detail.field)}`);
    input?.focus();
  });
  window.addEventListener('hashchange', () => notice?.remove());
  window.addEventListener('hashchange', updatePage);
  window.addEventListener('popstate', updatePage);
  new MutationObserver(() => {
    updatePage();
    improveControls();
  }).observe(root, { childList: true, subtree: true });
  updatePage();
  improveControls();
})();
