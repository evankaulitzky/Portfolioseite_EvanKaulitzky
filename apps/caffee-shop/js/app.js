/* Offline gallery version of the CoffeeShop group project. */
(() => {
  'use strict';

  const catalog = [
    { title: 'Filterkaffee', image: 'filter', copy: 'Schwarzer Kaffee, geradlinig und aromatisch.', ids: [110, 111, 112] },
    { title: 'Cappuccino', image: 'cappuccino', copy: 'Espresso und warme Milch mit feinem Schaum.', ids: [120, 122, 123] },
    { title: 'Latte Macchiato', image: 'latte', copy: 'Heiße Milch und Espresso, im Glas geschichtet.', ids: [130] },
    { title: 'Espresso', image: 'espresso', copy: 'Klein, kräftig und mit feiner Crema.', ids: [140] },
  ];
  const sizeNames = ['Klein', 'Mittel', 'Groß'];
  const cartKey = 'coffeeshop.bestellung';
  const usersKey = 'coffeeshop.users';
  const sessionKey = 'coffeeshop.session';
  const memory = new Map();
  const temporaryAccounts = new Map();
  const outlet = document.getElementById('router-outlet');
  const cartCount = document.getElementById('cart-count');
  const accountLink = document.getElementById('account-link');
  const status = document.getElementById('shop-status');
  const formatter = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

  const drinks = new Map();
  const extras = new Map();
  let cart = [];
  let loading = true;
  let loadError = false;
  let currentAccount = null;
  let fulfillment = 'pickup';
  let deliveryAddress = '';
  let confirmation = null;

  function read(key, fallback) {
    try {
      const stored = window.localStorage.getItem(key);
      if (stored !== null) return JSON.parse(stored);
    } catch {
      // A browser can disallow local storage for embedded or local files.
    }
    return memory.has(key) ? memory.get(key) : fallback;
  }

  function save(key, value) {
    memory.set(key, value);
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // In-memory ordering still works for this visit.
    }
  }

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
  const cents = price => Math.round(Number(price) * 100);
  const money = amount => formatter.format(amount / 100);
  const totalQuantity = () => cart.reduce((total, row) => total + row.anzahl, 0);
  const lineTotal = row => row.anzahl * (
    cents(drinks.get(row.g_id).Preis) + row.zusatz.reduce((total, id) => total + cents(extras.get(id).ZusatzstoffPreis), 0)
  );
  const orderTotal = () => cart.reduce((total, row) => total + lineTotal(row), 0);
  const itemCount = quantity => `${quantity} ${quantity === 1 ? 'Getränk' : 'Getränke'}`;

  function normalizeOrder(saved) {
    if (!Array.isArray(saved)) return [];
    return saved.flatMap(row => {
      if (!row || !drinks.has(Number(row.g_id))) return [];
      const quantity = Math.floor(Number(row.anzahl));
      if (!Number.isFinite(quantity) || quantity < 1) return [];
      const addOns = Array.isArray(row.zusatz) ? row.zusatz.map(Number).filter(id => extras.has(id)) : [];
      return [{ g_id: Number(row.g_id), anzahl: Math.min(quantity, 99), zusatz: [...new Set(addOns)].sort((a, b) => a - b) }];
    });
  }

  function currentRoute() {
    const path = window.location.hash.replace(/^#\/?/, '').split('?')[0];
    if (['menu2-component', 'angebote-component', 'karte'].includes(path)) return 'menu';
    if (['registrierung-component', 'konto'].includes(path)) return 'account';
    if (path === 'warenkorb') return 'cart';
    if (path === 'bestaetigung' && confirmation) return 'complete';
    return 'home';
  }

  function updateCount() {
    cartCount.textContent = String(totalQuantity());
  }

  function updateNav(route) {
    for (const link of document.querySelectorAll('nav a[data-route]')) {
      if (link.dataset.route === route) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    accountLink.textContent = currentAccount ? 'Mein Konto' : 'Konto';
    updateCount();
  }

  function photo(name, className) {
    return `<figure class="${className}"><img src="assets/photos/${name}.jpg" alt=""${name === 'hero' ? ' fetchpriority="high"' : ' loading="lazy"'}></figure>`;
  }

  function productCard(product) {
    const variants = product.ids.map(id => drinks.get(id));
    const prices = variants.map(drink => cents(drink.Preis));
    const options = variants.map((drink, index) =>
      `<option value="${drink.Getraenke_ID}">${sizeNames[index]} · ${money(prices[index])}</option>`
    ).join('');
    const addOns = Array.from(extras.values(), extra => `
      <label><input type="checkbox" name="extra" value="${extra.Zusatzstoff_ID}">
        ${escapeHtml(extra.Bezeichnung)} <span class="addon-price">+${money(cents(extra.ZusatzstoffPreis))}</span>
      </label>`).join('');
    return `<article class="product">
      ${photo(product.image, 'product-photo')}
      <div class="product-copy">
        <h3>${product.title}</h3>
        <p>${product.copy}</p>
        <form data-product="${product.image}">
          ${variants.length > 1 ? `<label class="form-field">Größe<select name="drink">${options}</select></label>` :
            `<input type="hidden" name="drink" value="${variants[0].Getraenke_ID}">`}
          <details class="extras"><summary>Extras</summary>${addOns}</details>
          <div class="product-actions">
            <output class="price" data-price>${money(prices[0])}</output>
            <button class="button" type="submit" aria-label="${product.title} in den Warenkorb">Hinzufügen</button>
          </div>
          <div class="inline-feedback" data-feedback></div>
        </form>
      </div>
    </article>`;
  }

  function productList() {
    if (loading) return '<p class="notice">Die Getränkekarte wird geladen …</p>';
    if (loadError) return '<p class="notice">Die Getränkekarte konnte nicht geladen werden.</p>';
    return `<div class="products">${catalog.map(productCard).join('')}</div>`;
  }

  function home() {
    return `<section class="hero" aria-labelledby="home-title">
      <div class="hero-copy">
        <h1 id="home-title">Dein Kaffee.<br>Deine Pause.</h1>
        <p>Wähle deinen Lieblingskaffee, die passende Größe und deine Extras.</p>
        <a class="button light" href="#/menu2-component">Getränkekarte öffnen</a>
      </div>
      ${photo('hero', 'hero-image')}
    </section>
    <section aria-labelledby="selection-title">
      <div class="section-head"><h2 id="selection-title">Unsere Karte</h2><p>Filterkaffee, Espresso und Milchklassiker</p></div>
      ${productList()}
    </section>`;
  }

  function menu() {
    return `<div class="page-intro"><h1>Getränkekarte</h1><p>Wähle eine Größe und ergänze deinen Kaffee nach Geschmack.</p></div>${productList()}`;
  }

  function renderCartRow(row, index) {
    const product = catalog.find(entry => entry.ids.includes(row.g_id));
    const size = product.ids.length > 1 ? sizeNames[product.ids.indexOf(row.g_id)] : '';
    const details = [size, ...row.zusatz.map(id => extras.get(id).Bezeichnung)].filter(Boolean).join(' · ');
    return `<li class="cart-row">
      <div class="cart-item">
        ${photo(product.image, 'cart-photo')}
        <div class="cart-details"><strong>${product.title}</strong>${details ? `<small>${escapeHtml(details)}</small>` : ''}</div>
      </div>
      <strong class="cart-price">${money(lineTotal(row))}</strong>
      <button type="button" data-remove="${index}" aria-label="${product.title} aus dem Warenkorb entfernen">Entfernen</button>
      <div class="cart-controls">
        <button class="stepper" type="button" data-line="${index}" data-step="-1" aria-label="Ein ${product.title} weniger" ${row.anzahl <= 1 ? 'disabled' : ''}>−</button>
        <span>${row.anzahl}</span>
        <button class="stepper" type="button" data-line="${index}" data-step="1" aria-label="Ein ${product.title} mehr" ${row.anzahl >= 99 ? 'disabled' : ''}>+</button>
      </div>
    </li>`;
  }

  function cartPage() {
    const heading = '<div class="page-intro"><h1>Warenkorb</h1></div>';
    if (loading) return heading + '<p class="notice">Dein Warenkorb wird geladen …</p>';
    if (!cart.length) return heading + `<div class="panel empty">
      <h2>Dein Warenkorb ist leer.</h2><a class="button" href="#/menu2-component">Zur Getränkekarte</a></div>`;
    return heading + `<div class="checkout">
      <section class="panel"><h2>${itemCount(totalQuantity())}</h2><ul class="cart-items">${cart.map(renderCartRow).join('')}</ul></section>
      <form class="panel order-form" id="order-form">
        <h2>Bestellung abschließen</h2>
        <fieldset><legend>Wie möchtest du bestellen?</legend>
          <label><input type="radio" name="fulfillment" value="pickup" ${fulfillment === 'pickup' ? 'checked' : ''}> Abholung</label>
          <label><input type="radio" name="fulfillment" value="delivery" ${fulfillment === 'delivery' ? 'checked' : ''}> Lieferung</label>
        </fieldset>
        <label class="form-field" data-delivery ${fulfillment === 'pickup' ? 'hidden' : ''}>Demo-Lieferadresse
          <input name="address" value="${escapeHtml(deliveryAddress)}" placeholder="Musterstraße 12, 12345 Musterstadt"
            autocomplete="off" ${fulfillment === 'delivery' ? 'required' : 'disabled'}>
        </label>
        <div class="total"><span>Gesamtsumme</span><strong>${money(orderTotal())}</strong></div>
        <button class="button" type="submit">Testbestellung aufgeben</button>
        <small>Verwende Beispieldaten. Abholung, Lieferung und Bezahlung werden simuliert.</small>
      </form>
    </div>`;
  }

  function orderComplete() {
    return `<div class="page-intro"><h1>Testbestellung bestätigt</h1></div>
      <div class="panel confirmation"><h2>Deine Bestellübersicht</h2>
        <p>${itemCount(confirmation.quantity)} für ${money(confirmation.total)} · ${confirmation.fulfillment === 'delivery' ? 'Lieferung' : 'Abholung'}</p>
        <a class="button" href="#/menu2-component">Zur Getränkekarte</a>
      </div>`;
  }

  function accountPage() {
    if (currentAccount) {
      return `<div class="page-intro"><h1>Mein Konto</h1><p>Willkommen, ${escapeHtml(currentAccount.vorname)}.</p></div>
        <div class="panel empty"><p>Angemeldet als ${escapeHtml(currentAccount.email)}.</p>
        <button class="button quiet" id="sign-out" type="button">Abmelden</button></div>`;
    }
    return `<div class="page-intro"><h1>Dein Konto</h1><p>Das Demokonto funktioniert lokal. Nutze dafür ausgedachte Zugangsdaten.</p></div>
      <div class="account-grid">
        <section class="panel"><h2>Anmelden</h2>
          <form class="account-form" id="login-form">
            <label class="form-field">E-Mail-Adresse<input type="email" name="email" autocomplete="off" required></label>
            <label class="form-field">Passwort<input type="password" name="password" autocomplete="current-password" required></label>
            <button class="button" type="submit">Anmelden</button>
          </form>
        </section>
        <section class="panel"><h2>Konto erstellen</h2>
          <form class="account-form" id="register-form">
            <label class="form-field">Vorname<input name="name" autocomplete="off" required></label>
            <label class="form-field">E-Mail-Adresse<input type="email" name="email" autocomplete="off" required></label>
            <label class="form-field">Demo-Passwort<input type="password" name="password" autocomplete="new-password" required></label>
            <button class="button" type="submit">Konto erstellen</button>
          </form>
        </section>
      </div><p class="notice account-message" id="account-message" role="status"></p>`;
  }

  const routes = { home, menu, cart: cartPage, account: accountPage, complete: orderComplete };

  function hideBrokenImage(image) {
    if (image.tagName === 'IMG' && image.matches('.hero-image img, .product-photo img, .cart-photo img')) image.hidden = true;
  }

  function render(focusPage = false) {
    const route = currentRoute();
    outlet.innerHTML = routes[route]();
    for (const image of outlet.querySelectorAll('img')) {
      if (image.complete && !image.naturalWidth) hideBrokenImage(image);
    }
    updateNav(route);
    if (focusPage) {
      window.scrollTo(0, 0);
      outlet.focus({ preventScroll: true });
    }
  }

  function productOptions(form) {
    const selected = new FormData(form);
    return {
      id: Number(selected.get('drink')),
      addOns: selected.getAll('extra').map(Number).sort((a, b) => a - b),
    };
  }

  function productChanged(form) {
    const { id, addOns } = productOptions(form);
    const row = { g_id: id, anzahl: 1, zusatz: addOns };
    form.querySelector('[data-price]').textContent = money(lineTotal(row));
    form.querySelector('[data-feedback]').textContent = '';
  }

  function addToCart(form) {
    const { id, addOns } = productOptions(form);
    const existing = cart.find(row => row.g_id === id && row.zusatz.join() === addOns.join());
    const feedback = form.querySelector('[data-feedback]');
    if (existing?.anzahl >= 99) {
      feedback.textContent = 'Maximale Menge erreicht.';
      status.textContent = feedback.textContent;
      return;
    }
    if (existing) existing.anzahl += 1;
    else cart.push({ g_id: id, anzahl: 1, zusatz: addOns });
    save(cartKey, cart);
    updateCount();
    feedback.textContent = `Im Warenkorb · ${itemCount(totalQuantity())}`;
    status.textContent = feedback.textContent;
  }

  async function passwordDigest(password, salt) {
    const encoder = new TextEncoder();
    const key = await window.crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const result = await window.crypto.subtle.deriveBits({
      name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100000, hash: 'SHA-256',
    }, key, 256);
    return Array.from(new Uint8Array(result), value => value.toString(16).padStart(2, '0')).join('');
  }

  async function setPassword(user, password) {
    if (window.crypto?.subtle) {
      user.salt = Array.from(window.crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
      user.digest = await passwordDigest(password, user.salt);
      delete user.pw;
    } else {
      temporaryAccounts.set(user.email, { ...user, password });
    }
  }

  async function accountSubmit(form) {
    const data = new FormData(form);
    const email = data.get('email').trim().toLowerCase();
    const password = data.get('password');
    const stored = read(usersKey, []);
    const users = Array.isArray(stored) ? stored.filter(entry => entry && typeof entry.email === 'string') : [];
    const existing = users.find(user => user.email === email);
    const temporary = temporaryAccounts.get(email);
    const message = document.getElementById('account-message');
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      if (form.id === 'register-form') {
        if (existing || temporary) { message.textContent = 'Diese E-Mail-Adresse ist bereits registriert.'; return; }
        const vorname = data.get('name').trim();
        if (!vorname) { message.textContent = 'Gib einen Vornamen ein.'; return; }
        const user = { email, vorname };
        await setPassword(user, password);
        if (user.digest) {
          const latest = read(usersKey, []);
          if (Array.isArray(latest) && latest.some(entry => entry?.email === email)) {
            message.textContent = 'Diese E-Mail-Adresse ist bereits registriert.';
            return;
          }
          save(usersKey, [...(Array.isArray(latest) ? latest : users), user]);
        }
        currentAccount = user;
      } else {
        const valid = temporary?.password === password || (
          existing?.digest && window.crypto?.subtle ? existing.digest === await passwordDigest(password, existing.salt) :
            typeof existing?.pw === 'string' && existing.pw === password
        );
        if (!valid) { message.textContent = 'E-Mail-Adresse oder Passwort ist falsch.'; return; }
        if (existing?.pw && window.crypto?.subtle) {
          await setPassword(existing, password);
          save(usersKey, users);
        }
        currentAccount = existing || temporary;
      }
      // Stay signed in after a reload, like the original app's session.
      save(sessionKey, currentAccount.digest ? currentAccount.email : null);
      if (currentRoute() === 'account') render(true);
      else updateNav(currentRoute());
    } catch {
      message.textContent = 'Dein Konto konnte gerade nicht geöffnet werden. Versuche es erneut.';
    } finally {
      button.disabled = false;
    }
  }

  outlet.addEventListener('error', event => hideBrokenImage(event.target), true);
  outlet.addEventListener('input', event => {
    if (event.target.name === 'address') {
      deliveryAddress = event.target.value;
      event.target.setCustomValidity('');
    }
  });
  outlet.addEventListener('change', event => {
    const control = event.target;
    if (control.name === 'fulfillment') {
      fulfillment = control.value;
      const address = outlet.querySelector('[data-delivery]');
      const show = fulfillment === 'delivery';
      address.hidden = !show;
      address.querySelector('input').disabled = !show;
      address.querySelector('input').required = show;
    }
    if (control.form?.dataset.product) productChanged(control.form);
  });
  outlet.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.id === 'sign-out') {
      currentAccount = null;
      save(sessionKey, null);
      render(true);
      return;
    }
    if (button.dataset.remove !== undefined) {
      cart.splice(Number(button.dataset.remove), 1);
    } else if (button.dataset.line !== undefined) {
      const row = cart[Number(button.dataset.line)];
      row.anzahl = Math.max(1, Math.min(99, row.anzahl + Number(button.dataset.step)));
    } else {
      return;
    }
    save(cartKey, cart);
    render();
    const target = button.dataset.line !== undefined &&
      outlet.querySelector(`[data-line="${button.dataset.line}"][data-step="${button.dataset.step}"]`);
    if (target && !target.disabled) target.focus();
    else outlet.focus({ preventScroll: true });
  });
  outlet.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    if (form.dataset.product) {
      addToCart(form);
    } else if (form.id === 'order-form' && cart.length) {
      if (fulfillment === 'delivery' && !deliveryAddress.trim()) {
        form.elements.address.setCustomValidity('Gib eine Demo-Lieferadresse ein.');
        form.elements.address.reportValidity();
        return;
      }
      confirmation = { quantity: totalQuantity(), total: orderTotal(), fulfillment };
      cart = [];
      fulfillment = 'pickup';
      deliveryAddress = '';
      save(cartKey, cart);
      updateCount();
      window.location.hash = '#/bestaetigung';
    } else if (form.id === 'login-form' || form.id === 'register-form') {
      accountSubmit(form);
    }
  });

  document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    outlet.focus();
  });
  window.addEventListener('hashchange', () => {
    if (currentRoute() !== 'complete') confirmation = null;
    render(true);
  });

  function query(route) {
    return new Promise((resolve, reject) => {
      window.MockApi.get(route, (data, error) => error ? reject(error) : resolve(data));
    });
  }

  const sessionEmail = read(sessionKey, null);
  const storedUsers = read(usersKey, []);
  if (typeof sessionEmail === 'string' && Array.isArray(storedUsers)) {
    currentAccount = storedUsers.find(user => user?.email === sessionEmail && typeof user.vorname === 'string') || null;
  }

  render();
  Promise.all([query('getraenke'), query('zusatzstoffe')])
    .then(([products, addOns]) => {
      for (const product of products) drinks.set(product.Getraenke_ID, product);
      for (const addon of addOns) extras.set(addon.Zusatzstoff_ID, addon);
      cart = normalizeOrder(read(cartKey, []));
    })
    .catch(() => { loadError = true; })
    .finally(() => {
      loading = false;
      // A guest may already be typing into the account form while the menu loads.
      if (currentRoute() === 'account') updateCount();
      else render();
    });
})();

