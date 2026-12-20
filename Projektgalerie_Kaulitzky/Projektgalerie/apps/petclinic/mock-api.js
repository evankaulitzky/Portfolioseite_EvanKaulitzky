/*
 * mock-api.js - in-browser mock of the Spring Petclinic REST API.
 * Loaded before the Angular bundles. Intercepts XMLHttpRequest and fetch for
 * every URL containing "/petclinic/api/" and serves it from an in-memory store
 * (persisted to localStorage when available). Shapes follow the
 * spring-petclinic-rest OpenAPI DTOs that this Angular build expects:
 *   OwnerDto  {id, firstName, lastName, address, city, telephone, pets:[PetDto]}
 *   PetDto    {id, name, birthDate:"YYYY-MM-DD", type:{id,name}, ownerId, visits:[VisitDto]}
 *   VisitDto  {id, date:"YYYY-MM-DD", description, petId}
 *   VetDto    {id, firstName, lastName, specialties:[{id,name}]}
 *   PetType / Specialty {id, name}
 */
(function () {
  'use strict';

  var API_MARK = '/petclinic/api/';
  var STORAGE_KEY = 'petclinic-demo-db-v1';
  var LATENCY = 80;

  // ------------------------------------------------------------------ seed
  function seed() {
    return {
      seq: { owner: 11, pet: 13, visit: 4, vet: 6, type: 6, spec: 3 },
      vets: [
        { id: 1, firstName: 'James', lastName: 'Carter', specs: [] },
        { id: 2, firstName: 'Helen', lastName: 'Leary', specs: [1] },
        { id: 3, firstName: 'Linda', lastName: 'Douglas', specs: [2, 3] },
        { id: 4, firstName: 'Rafael', lastName: 'Ortega', specs: [2] },
        { id: 5, firstName: 'Henry', lastName: 'Stevens', specs: [1] },
        { id: 6, firstName: 'Sharon', lastName: 'Jenkins', specs: [] }
      ],
      specialties: [
        { id: 1, name: 'radiology' },
        { id: 2, name: 'surgery' },
        { id: 3, name: 'dentistry' }
      ],
      types: [
        { id: 1, name: 'cat' }, { id: 2, name: 'dog' }, { id: 3, name: 'lizard' },
        { id: 4, name: 'snake' }, { id: 5, name: 'bird' }, { id: 6, name: 'hamster' }
      ],
      owners: [
        { id: 1, firstName: 'George', lastName: 'Franklin', address: '110 W. Liberty St.', city: 'Madison', telephone: '6085551023' },
        { id: 2, firstName: 'Betty', lastName: 'Davis', address: '638 Cardinal Ave.', city: 'Sun Prairie', telephone: '6085551749' },
        { id: 3, firstName: 'Eduardo', lastName: 'Rodriquez', address: '2693 Commerce St.', city: 'McFarland', telephone: '6085558763' },
        { id: 4, firstName: 'Harold', lastName: 'Davis', address: '563 Friendly St.', city: 'Windsor', telephone: '6085553198' },
        { id: 5, firstName: 'Peter', lastName: 'McTavish', address: '2387 S. Fair Way', city: 'Madison', telephone: '6085552765' },
        { id: 6, firstName: 'Jean', lastName: 'Coleman', address: '105 N. Lake St.', city: 'Monona', telephone: '6085552654' },
        { id: 7, firstName: 'Jeff', lastName: 'Black', address: '1450 Oak Blvd.', city: 'Monona', telephone: '6085555387' },
        { id: 8, firstName: 'Maria', lastName: 'Escobito', address: '345 Maple St.', city: 'Madison', telephone: '6085557683' },
        { id: 9, firstName: 'David', lastName: 'Schroeder', address: '2749 Blackhawk Trail', city: 'Madison', telephone: '6085559435' },
        { id: 10, firstName: 'Carlos', lastName: 'Estaban', address: '2335 Independence La.', city: 'Waunakee', telephone: '6085555487' },
        { id: 11, firstName: 'Max', lastName: 'Mustermann', address: '234 Sample St.', city: 'New York', telephone: '7456378281' }
      ],
      pets: [
        { id: 1, name: 'Leo', birthDate: '2010-09-07', typeId: 1, ownerId: 1 },
        { id: 2, name: 'Basil', birthDate: '2012-08-06', typeId: 6, ownerId: 2 },
        { id: 3, name: 'Rosy', birthDate: '2011-04-17', typeId: 2, ownerId: 3 },
        { id: 4, name: 'Jewel', birthDate: '2010-03-07', typeId: 2, ownerId: 3 },
        { id: 5, name: 'Iggy', birthDate: '2010-11-30', typeId: 3, ownerId: 4 },
        { id: 6, name: 'George', birthDate: '2010-01-20', typeId: 4, ownerId: 5 },
        { id: 7, name: 'Samantha', birthDate: '2012-09-04', typeId: 1, ownerId: 6 },
        { id: 8, name: 'Max', birthDate: '2012-09-04', typeId: 1, ownerId: 6 },
        { id: 9, name: 'Lucky', birthDate: '2011-08-06', typeId: 5, ownerId: 7 },
        { id: 10, name: 'Mulligan', birthDate: '2007-02-24', typeId: 2, ownerId: 8 },
        { id: 11, name: 'Freddy', birthDate: '2010-03-09', typeId: 5, ownerId: 9 },
        { id: 12, name: 'Lucky', birthDate: '2010-06-24', typeId: 2, ownerId: 10 },
        { id: 13, name: 'Sly', birthDate: '2012-06-08', typeId: 1, ownerId: 10 }
      ],
      visits: [
        { id: 1, petId: 7, date: '2013-01-01', description: 'rabies shot' },
        { id: 2, petId: 8, date: '2013-01-02', description: 'rabies shot' },
        { id: 3, petId: 8, date: '2013-01-03', description: 'neutered' },
        { id: 4, petId: 7, date: '2013-01-04', description: 'spayed' }
      ]
    };
  }

  // --------------------------------------------------------------- storage
  var db = seed();
  var storageWritable = true;
  function syncFromStorage() {
    if (!storageWritable) return;
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.seq && parsed.owners) { db = parsed; }
      }
    } catch (e) { /* Retain the current in-memory records. */ }
  }
  function save() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      storageWritable = true;
    } catch (e) {
      storageWritable = false;
    }
  }
  syncFromStorage();

  // --------------------------------------------------------------- helpers
  function byId(list, id) {
    id = Number(id);
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) { return list[i]; } }
    return null;
  }
  function removeWhere(list, pred) {
    for (var i = list.length - 1; i >= 0; i--) { if (pred(list[i])) { list.splice(i, 1); } }
  }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function normDate(d) {
    if (d == null || d === '') { return null; }
    var s = String(d).trim().replace(/\//g, '-');
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?=$|[T\s])/.exec(s);
    if (m) {
      var iso = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
      var check = new Date(iso + 'T00:00:00.000Z');
      return !isNaN(check.getTime()) && check.toISOString().slice(0, 10) === iso ? iso : null;
    }
    var dt = new Date(d);
    if (isNaN(dt.getTime())) { return null; }
    return dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + ('0' + dt.getDate()).slice(-2);
  }
  function str(v) { return v == null ? '' : String(v).trim(); }
  function idOf(v) {
    if (v == null) { return null; }
    if (typeof v === 'object') { return v.id != null ? Number(v.id) : null; }
    var n = Number(v);
    return isNaN(n) ? null : n;
  }
  function resolveType(t) {
    var id = idOf(t);
    var found = id != null ? byId(db.types, id) : null;
    if (!found && t && typeof t === 'object' && t.name) {
      for (var i = 0; i < db.types.length; i++) { if (db.types[i].name === t.name) { found = db.types[i]; } }
    }
    return found;
  }
  function resolveSpecs(list) {
    var ids = [];
    (list || []).forEach(function (s) {
      var found = byId(db.specialties, idOf(s));
      if (!found && s && s.name) {
        db.specialties.forEach(function (x) { if (x.name === s.name) { found = x; } });
      }
      if (found && ids.indexOf(found.id) < 0) { ids.push(found.id); }
    });
    return ids;
  }

  // ------------------------------------------------------------ serializers
  function visitDto(v) {
    return { id: v.id, date: v.date, description: v.description, petId: v.petId };
  }
  function petDto(p) {
    var t = byId(db.types, p.typeId) || { id: p.typeId, name: '' };
    var visits = db.visits.filter(function (v) { return v.petId === p.id; })
      .sort(function (a, b) { return cmp(b.date, a.date); }) // newest first, like Pet.getVisits()
      .map(visitDto);
    return { id: p.id, name: p.name, birthDate: p.birthDate, type: { id: t.id, name: t.name }, ownerId: p.ownerId, visits: visits };
  }
  function ownerDto(o) {
    var pets = db.pets.filter(function (p) { return p.ownerId === o.id; })
      .sort(function (a, b) { return cmp(a.name, b.name); })
      .map(petDto);
    return { id: o.id, firstName: o.firstName, lastName: o.lastName, address: o.address, city: o.city, telephone: o.telephone, pets: pets };
  }
  function vetDto(v) {
    var specs = v.specs.map(function (id) { return byId(db.specialties, id); })
      .filter(Boolean)
      .sort(function (a, b) { return cmp(a.name, b.name); })
      .map(function (s) { return { id: s.id, name: s.name }; });
    return { id: v.id, firstName: v.firstName, lastName: v.lastName, specialties: specs };
  }
  function named(x) { return { id: x.id, name: x.name }; }

  // -------------------------------------------------------------- responses
  function res(status, body, extraHeaders) {
    return { status: status, body: body === undefined ? null : body, headers: extraHeaders || {} };
  }
  function list(items) { return res(200, items); }
  function badRequest(field, message) {
    // Mirrors BindingErrorsResponse: JSON array of field errors in the "errors" header.
    var errors = [{ objectName: 'request', fieldName: field, fieldValue: '', errorMessage: message }];
    // The Angular app only logs failed saves. Let the page tell the user what is missing.
    setTimeout(function () {
      try { window.dispatchEvent(new CustomEvent('petclinic:invalid', { detail: { field: field, message: message } })); } catch (e) { /* old browser */ }
    }, 0);
    return res(400, null, { errors: JSON.stringify(errors) });
  }
  function required(obj, fields) {
    for (var i = 0; i < fields.length; i++) {
      if (!str(obj[fields[i]])) { return badRequest(fields[i], 'must not be blank'); }
    }
    return null;
  }
  function created(body, location) { return res(201, body, { Location: location }); }

  // ----------------------------------------------------------------- owners
  function validateOwner(b) {
    var err = required(b, ['firstName', 'lastName', 'address', 'city', 'telephone']);
    if (err) { return err; }
    if (!/^\d{1,10}$/.test(str(b.telephone))) { return badRequest('telephone', 'numeric value out of bounds (<10 digits>.<0 digits> expected)'); }
    return null;
  }
  function applyOwner(o, b) {
    o.firstName = str(b.firstName); o.lastName = str(b.lastName); o.address = str(b.address);
    o.city = str(b.city); o.telephone = str(b.telephone);
  }
  function validatePet(b) {
    var err = required(b, ['name']);
    if (err) { return err; }
    if (!normDate(b.birthDate)) { return badRequest('birthDate', 'must not be null'); }
    if (!resolveType(b.type)) { return badRequest('type', 'must not be null'); }
    return null;
  }
  function createPet(ownerId, b) {
    var p = { id: ++db.seq.pet, name: str(b.name), birthDate: normDate(b.birthDate), typeId: resolveType(b.type).id, ownerId: ownerId };
    db.pets.push(p);
    return p;
  }
  function updatePet(p, b) {
    p.name = str(b.name);
    p.birthDate = normDate(b.birthDate);
    p.typeId = resolveType(b.type).id;
  }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function validateVisit(b) {
    // Like Spring Petclinic's Visit entity: an empty date means today.
    if (b && (b.date == null || b.date === '' || b.date === 'Invalid date')) { b.date = todayIso(); }
    if (!normDate(b.date)) { return badRequest('date', 'must not be null'); }
    return required(b, ['description']);
  }
  function createVisit(petId, b) {
    var v = { id: ++db.seq.visit, petId: petId, date: normDate(b.date), description: str(b.description) };
    db.visits.push(v);
    return v;
  }
  function deletePetCascade(petId) {
    removeWhere(db.visits, function (v) { return v.petId === petId; });
    removeWhere(db.pets, function (p) { return p.id === petId; });
  }

  // ----------------------------------------------------------------- router
  function route(method, path, query, body) {
    var seg = path.split('/').filter(function (s) { return s !== ''; });
    var r0 = seg[0], id = seg[1];
    var b = body || {};
    var isNum = function (s) { return /^\d+$/.test(s || ''); };

    switch (r0) {
      // ---------------- /owners
      case 'owners': {
        if (seg.length === 1) {
          if (method === 'GET') {
            var ln = query.get('lastName');
            var owners = db.owners.slice().sort(function (a, b2) { return a.id - b2.id; });
            if (ln != null && ln !== '') {
              owners = owners.filter(function (o) { return o.lastName.toLowerCase().indexOf(ln.toLowerCase()) === 0; });
            }
            return list(owners.map(ownerDto));
          }
          if (method === 'POST') {
            var e1 = validateOwner(b); if (e1) { return e1; }
            var o = { id: ++db.seq.owner }; applyOwner(o, b); db.owners.push(o); save();
            return created(ownerDto(o), '/api/owners/' + o.id);
          }
          return res(405);
        }
        if (!isNum(id)) { return res(400); }
        var owner = byId(db.owners, id);
        if (seg.length === 2) {
          if (!owner) { return res(404); }
          if (method === 'GET') { return res(200, ownerDto(owner)); }
          if (method === 'PUT') {
            var e2 = validateOwner(b); if (e2) { return e2; }
            applyOwner(owner, b); save();
            return res(204);
          }
          if (method === 'DELETE') {
            db.pets.filter(function (p) { return p.ownerId === owner.id; })
              .forEach(function (p) { deletePetCascade(p.id); });
            removeWhere(db.owners, function (x) { return x.id === owner.id; }); save();
            return res(204);
          }
          return res(405);
        }
        if (seg[2] === 'pets') {
          if (!owner) { return res(404); }
          if (seg.length === 3) {
            if (method === 'POST') {
              var e3 = validatePet(b); if (e3) { return e3; }
              var np = createPet(owner.id, b); save();
              return created(petDto(np), '/api/pets/' + np.id);
            }
            return res(405);
          }
          var pet = byId(db.pets, seg[3]);
          if (!pet || pet.ownerId !== owner.id) { return res(404); }
          if (seg.length === 4) {
            if (method === 'GET') { return res(200, petDto(pet)); }
            if (method === 'PUT') {
              var e4 = validatePet(b); if (e4) { return e4; }
              updatePet(pet, b); save();
              return res(204);
            }
            return res(405);
          }
          if (seg[4] === 'visits' && seg.length === 5 && method === 'POST') {
            var e5 = validateVisit(b); if (e5) { return e5; }
            var nv = createVisit(pet.id, b); save();
            return created(visitDto(nv), '/api/visits/' + nv.id);
          }
        }
        return res(404);
      }

      // ---------------- /pets
      case 'pets': {
        if (seg.length === 1) {
          if (method === 'GET') { return list(db.pets.slice().sort(function (a, b2) { return a.id - b2.id; }).map(petDto)); }
          if (method === 'POST') {
            var po = byId(db.owners, b.ownerId != null ? b.ownerId : idOf(b.owner));
            if (!po) { return badRequest('ownerId', 'must not be null'); }
            var e6 = validatePet(b); if (e6) { return e6; }
            var p2 = createPet(po.id, b); save();
            return created(petDto(p2), '/api/pets/' + p2.id);
          }
          return res(405);
        }
        if (seg.length !== 2 || !isNum(id)) { return res(404); }
        var pt = byId(db.pets, id);
        if (!pt) { return res(404); }
        if (method === 'GET') { return res(200, petDto(pt)); }
        if (method === 'PUT') {
          var e7 = validatePet(b); if (e7) { return e7; }
          updatePet(pt, b); save();
          return res(204);
        }
        if (method === 'DELETE') { deletePetCascade(pt.id); save(); return res(204); }
        return res(405);
      }

      // ---------------- /visits
      case 'visits': {
        if (seg.length === 1) {
          if (method === 'GET') { return list(db.visits.slice().sort(function (a, b2) { return a.id - b2.id; }).map(visitDto)); }
          if (method === 'POST') {
            var vp = byId(db.pets, b.petId != null ? b.petId : idOf(b.pet));
            if (!vp) { return badRequest('petId', 'must not be null'); }
            var e8 = validateVisit(b); if (e8) { return e8; }
            var v2 = createVisit(vp.id, b); save();
            return created(visitDto(v2), '/api/visits/' + v2.id);
          }
          return res(405);
        }
        if (seg.length !== 2 || !isNum(id)) { return res(404); }
        var vi = byId(db.visits, id);
        if (!vi) { return res(404); }
        if (method === 'GET') { return res(200, visitDto(vi)); }
        if (method === 'PUT') {
          var e9 = validateVisit(b); if (e9) { return e9; }
          vi.date = normDate(b.date); vi.description = str(b.description); save();
          return res(204);
        }
        if (method === 'DELETE') { removeWhere(db.visits, function (x) { return x.id === vi.id; }); save(); return res(204); }
        return res(405);
      }

      // ---------------- /vets
      case 'vets': {
        if (seg.length === 1) {
          if (method === 'GET') { return list(db.vets.slice().sort(function (a, b2) { return a.id - b2.id; }).map(vetDto)); }
          if (method === 'POST') {
            var e10 = required(b, ['firstName', 'lastName']); if (e10) { return e10; }
            var nvet = { id: ++db.seq.vet, firstName: str(b.firstName), lastName: str(b.lastName), specs: resolveSpecs(b.specialties) };
            db.vets.push(nvet); save();
            return created(vetDto(nvet), '/api/vets/' + nvet.id);
          }
          return res(405);
        }
        if (seg.length !== 2 || !isNum(id)) { return res(404); }
        var vet = byId(db.vets, id);
        if (!vet) { return res(404); }
        if (method === 'GET') { return res(200, vetDto(vet)); }
        if (method === 'PUT') {
          var e11 = required(b, ['firstName', 'lastName']); if (e11) { return e11; }
          vet.firstName = str(b.firstName); vet.lastName = str(b.lastName); vet.specs = resolveSpecs(b.specialties); save();
          return res(204);
        }
        if (method === 'DELETE') { removeWhere(db.vets, function (x) { return x.id === vet.id; }); save(); return res(204); }
        return res(405);
      }

      // ---------------- /pettypes and /specialties (same shape)
      case 'pettypes':
      case 'specialties': {
        var isTypes = r0 === 'pettypes';
        var coll = isTypes ? db.types : db.specialties;
        var seqKey = isTypes ? 'type' : 'spec';
        if (seg.length === 1) {
          if (method === 'GET') { return list(coll.slice().sort(function (a, b2) { return a.id - b2.id; }).map(named)); }
          if (method === 'POST') {
            var e12 = required(b, ['name']); if (e12) { return e12; }
            var item = { id: ++db.seq[seqKey], name: str(b.name) };
            coll.push(item); save();
            return created(named(item), '/api/' + r0 + '/' + item.id);
          }
          return res(405);
        }
        if (seg.length !== 2 || !isNum(id)) { return res(404); }
        var it = byId(coll, id);
        if (!it) { return res(404); }
        if (method === 'GET') { return res(200, named(it)); }
        if (method === 'PUT') {
          var e13 = required(b, ['name']); if (e13) { return e13; }
          it.name = str(b.name); save();
          return res(204);
        }
        if (method === 'DELETE') {
          if (isTypes) {
            db.pets.filter(function (p) { return p.typeId === it.id; }).forEach(function (p) { deletePetCascade(p.id); });
          } else {
            db.vets.forEach(function (v) { v.specs = v.specs.filter(function (s) { return s !== it.id; }); });
          }
          removeWhere(coll, function (x) { return x.id === it.id; }); save();
          return res(204);
        }
        return res(405);
      }
    }
    return res(404);
  }

  var STATUS_TEXT = { 200: 'OK', 201: 'Created', 204: 'No Content', 400: 'Bad Request', 404: 'Not Found', 405: 'Method Not Allowed', 500: 'Internal Server Error' };

  function isApiUrl(url) { return typeof url === 'string' && url.indexOf(API_MARK) >= 0; }

  function handle(method, url, rawBody) {
    var full = new URL(url, document.baseURI);
    var idx = full.pathname.indexOf(API_MARK);
    var path = full.pathname.slice(idx + API_MARK.length);
    var body = null;
    var out;
    if (rawBody != null && rawBody !== '') {
      try { body = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody; } catch (e) { out = res(400); }
    }
    if (!out) {
      try {
        syncFromStorage();
        out = route(method, path, full.searchParams, body);
      } catch (e) {
        if (window.console) { console.error('[mock-api] error', e); }
        out = res(500);
      }
    }
    var headers = {};
    Object.keys(out.headers).forEach(function (k) { headers[k.toLowerCase()] = out.headers[k]; });
    var text = out.body == null ? '' : JSON.stringify(out.body);
    if (text) { headers['content-type'] = 'application/json'; }
    if (out.headers.errors) { headers['access-control-expose-headers'] = 'errors, content-type'; }
    return { status: out.status, statusText: STATUS_TEXT[out.status] || '', headers: headers, text: text, url: full.href };
  }

  function runRequest(method, url, body, cancelled) {
    var verb = String(method || 'GET').toUpperCase();
    var started = false;
    function run() {
      started = true;
      return cancelled && cancelled() ? null : handle(verb, url, body);
    }
    // Serialize writes from the gallery frame and an independently opened tab.
    var locks;
    if (!/^(GET|HEAD)$/.test(verb)) {
      try { locks = window.navigator.locks; } catch (e) { /* Web Locks unavailable. */ }
    }
    if (!locks) return Promise.resolve().then(run);
    return locks.request(STORAGE_KEY, run).catch(function (error) {
      if (started) throw error;
      return run();
    });
  }

  // ------------------------------------------------------- XHR interception
  var NativeXHR = window.XMLHttpRequest;
  var EVENTS = ['readystatechange', 'loadstart', 'progress', 'load', 'error', 'abort', 'timeout', 'loadend'];

  // Extends EventTarget so that native (and zone.js-patched) addEventListener /
  // dispatchEvent work exactly as on a real XMLHttpRequest.
  class MockXHR extends EventTarget {
    constructor() {
      super();
      this._real = null;
      this._mock = null;
      this._headers = {};
      this._resp = null;
      this._readyState = 0;
      this._aborted = false;
      this.responseType = '';
      this.withCredentials = false;
      this.timeout = 0;
      this.upload = new EventTarget();
    }
    get readyState() { return this._real ? this._real.readyState : this._readyState; }
    get status() { return this._real ? this._real.status : (this._resp && this._readyState >= 2 ? this._resp.status : 0); }
    get statusText() { return this._real ? this._real.statusText : (this._resp && this._readyState >= 2 ? this._resp.statusText : ''); }
    get responseURL() { return this._real ? this._real.responseURL : (this._resp ? this._resp.url : ''); }
    get responseText() {
      if (this._real) { return this._real.responseText; }
      return this._resp && this._readyState === 4 ? this._resp.text : '';
    }
    get response() {
      if (this._real) { return this._real.response; }
      if (!this._resp || this._readyState !== 4) { return this.responseType === '' || this.responseType === 'text' ? '' : null; }
      var t = this._resp.text;
      switch (this.responseType) {
        case 'json': try { return t ? JSON.parse(t) : null; } catch (e) { return null; }
        case 'blob': return new Blob([t], { type: 'application/json' });
        case 'arraybuffer': return new TextEncoder().encode(t).buffer;
        default: return t;
      }
    }
    get responseXML() { return this._real ? this._real.responseXML : null; }
    open(method, url, async, user, password) {
      url = String(url);
      this._aborted = false;
      this._resp = null;
      if (isApiUrl(url)) {
        this._real = null;
        this._mock = { method: method, url: url };
        this._headers = {};
        this._setState(1);
        return;
      }
      // Pass-through for everything else via a real XHR.
      this._mock = null;
      var real = this._real = new NativeXHR();
      var self = this;
      EVENTS.forEach(function (t) {
        real.addEventListener(t, function () { self._fire(t); });
      });
      if (arguments.length > 2) { real.open(method, url, async !== false, user, password); } else { real.open(method, url); }
    }
    setRequestHeader(name, value) {
      if (this._real) { return this._real.setRequestHeader(name, value); }
      this._headers[String(name).toLowerCase()] = value;
    }
    overrideMimeType(m) { if (this._real) { this._real.overrideMimeType(m); } }
    getResponseHeader(name) {
      if (this._real) { return this._real.getResponseHeader(name); }
      if (!this._resp || this._readyState < 2) { return null; }
      var v = this._resp.headers[String(name).toLowerCase()];
      return v === undefined ? null : v;
    }
    getAllResponseHeaders() {
      if (this._real) { return this._real.getAllResponseHeaders(); }
      if (!this._resp || this._readyState < 2) { return ''; }
      var h = this._resp.headers;
      return Object.keys(h).map(function (k) { return k + ': ' + h[k]; }).join('\r\n') + (Object.keys(h).length ? '\r\n' : '');
    }
    send(body) {
      if (this._real) {
        var r = this._real;
        try { r.responseType = this.responseType; } catch (e) { /* ignore */ }
        r.withCredentials = this.withCredentials;
        if (this.timeout) { r.timeout = this.timeout; }
        return r.send(body);
      }
      if (!this._mock) { throw new Error('InvalidStateError: open() not called'); }
      var self = this;
      var m = this._mock;
      function cancelled() { return self._aborted || self._mock !== m; }
      setTimeout(function () {
        if (cancelled()) return;
        self._fire('loadstart');
        setTimeout(function () {
          if (cancelled()) return;
          runRequest(m.method, m.url, body, cancelled).then(function (response) {
            if (cancelled()) return;
            self._resp = response;
            self._setState(2);
            self._setState(3);
            self._setState(4);
            self._fire('load');
            self._fire('loadend');
          }, function () {
            if (cancelled()) return;
            self._setState(4);
            self._fire('error');
            self._fire('loadend');
          });
        }, LATENCY);
      }, 0);
    }
    abort() {
      if (this._real) { return this._real.abort(); }
      if (this._mock && this._readyState > 0 && this._readyState < 4) {
        this._aborted = true;
        this._readyState = 4;
        this._fire('readystatechange');
        this._fire('abort');
        this._fire('loadend');
      }
      this._readyState = 0;
    }
    _setState(s) { this._readyState = s; this._fire('readystatechange'); }
    _fire(type) {
      var ev = (type === 'progress' || type === 'load' || type === 'loadend' || type === 'loadstart' || type === 'abort' || type === 'error' || type === 'timeout') && typeof ProgressEvent === 'function'
        ? new ProgressEvent(type, { lengthComputable: false, loaded: 0, total: 0 })
        : new Event(type);
      this.dispatchEvent(ev);
    }
  }
  // on<event> handler properties, implemented on top of addEventListener like
  // native IDL event handlers (zone.js may replace these with its own version).
  EVENTS.forEach(function (t) {
    var key = '_on_' + t;
    Object.defineProperty(MockXHR.prototype, 'on' + t, {
      configurable: true,
      enumerable: true,
      get: function () { return this[key] ? this[key].fn : null; },
      set: function (fn) {
        if (this[key]) { this.removeEventListener(t, this[key].wrap); }
        this[key] = null;
        if (typeof fn === 'function') {
          var self = this;
          var entry = { fn: fn, wrap: function (ev) { return fn.call(self, ev); } };
          this[key] = entry;
          this.addEventListener(t, entry.wrap);
        }
      }
    });
  });
  ['UNSENT', 'OPENED', 'HEADERS_RECEIVED', 'LOADING', 'DONE'].forEach(function (n, i) {
    Object.defineProperty(MockXHR, n, { value: i });
    Object.defineProperty(MockXHR.prototype, n, { value: i });
  });
  window.XMLHttpRequest = MockXHR;

  // ----------------------------------------------------- fetch interception
  if (typeof window.fetch === 'function') {
    var nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || String(input);
      if (!isApiUrl(url)) { return nativeFetch(input, init); }
      var method = (init && init.method) || (input && input.method) || 'GET';
      var bodyP = init && init.body != null ? Promise.resolve(init.body)
        : (input && typeof input.text === 'function' && !/^(GET|HEAD)$/i.test(method) ? input.text() : Promise.resolve(null));
      return bodyP.then(function (b) {
        return new Promise(function (resolve) {
          setTimeout(resolve, LATENCY);
        }).then(function () {
          return runRequest(method, url, b);
        }).then(function (r) {
          var nullBody = r.status === 204 || r.status === 205 || r.status === 304;
          return new Response(nullBody ? null : r.text, { status: r.status, statusText: r.statusText, headers: r.headers });
        });
      });
    };
  }

  // Small debugging / reset hook for the gallery host.
  window.__petclinicMock = {
    reset: function () { db = seed(); save(); },
    dump: function () {
      syncFromStorage();
      return JSON.parse(JSON.stringify(db));
    }
  };
})();
