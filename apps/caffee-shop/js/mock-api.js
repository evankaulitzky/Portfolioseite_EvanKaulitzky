/*
 * Mock of server.js (Express + MySQL).
 * GET /getraenke     -> SELECT * FROM Getraenke     [{Getraenke_ID, Sorte, Preis}]
 * GET /zusatzstoffe  -> SELECT * FROM Zusatzstoffe  [{Zusatzstoff_ID, Bezeichnung, ZusatzstoffPreis}]
 * The original DB is not reachable; the data below is fictional and based on the
 * Getränk objects defined in menu2.component.ts.
 */
(function (global) {
  'use strict';

  var GETRAENKE = [
    { Getraenke_ID: 110, Sorte: 'Kaffee schwarz klein', Preis: 2.5 },
    { Getraenke_ID: 111, Sorte: 'Kaffee schwarz mittel', Preis: 3.5 },
    { Getraenke_ID: 112, Sorte: 'Kaffee schwarz groß', Preis: 4.5 },
    { Getraenke_ID: 120, Sorte: 'Cappuccino klein', Preis: 3.1 },
    { Getraenke_ID: 122, Sorte: 'Cappuccino mittel', Preis: 4.5 },
    { Getraenke_ID: 123, Sorte: 'Cappuccino groß', Preis: 5.1 },
    { Getraenke_ID: 130, Sorte: 'Latte Macchiato', Preis: 3.9 },
    { Getraenke_ID: 140, Sorte: 'Espresso', Preis: 1.9 }
  ];

  var ZUSATZSTOFFE = [
    { Zusatzstoff_ID: 1, Bezeichnung: 'Milch', ZusatzstoffPreis: 0.3 },
    { Zusatzstoff_ID: 2, Bezeichnung: 'Zucker', ZusatzstoffPreis: 0.1 },
    { Zusatzstoff_ID: 3, Bezeichnung: 'Hafermilch', ZusatzstoffPreis: 0.5 },
    { Zusatzstoff_ID: 4, Bezeichnung: 'Vanillesirup', ZusatzstoffPreis: 0.6 },
    { Zusatzstoff_ID: 5, Bezeichnung: 'Sahne', ZusatzstoffPreis: 0.4 }
  ];

  var routes = {
    'getraenke': GETRAENKE,
    'zusatzstoffe': ZUSATZSTOFFE
  };

  // Mimics HttpClient.get(url).subscribe(cb) with a little latency
  function get(url, cb) {
    var data = routes[url];
    setTimeout(function () {
      if (data) {
        cb(JSON.parse(JSON.stringify(data)));
      } else {
        cb(null, new Error('404 ' + url));
      }
    }, 250);
  }

  global.MockApi = { get: get };
})(window);
