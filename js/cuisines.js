/* Genres de cuisine, pays d'origine, prix estimé et chaînes.
 * OpenStreetMap donne un tag "cuisine" (pizza, kebab, japanese…) ; on le range
 * dans un genre (une couleur chacun). Quand le tag manque, on devine d'après le nom.
 * Ce fichier sert deux fois : au moment de fabriquer data/restos.json (Node)
 * et dans la page (étiquettes, couleurs). */
(function (root) {
  'use strict';

  var GENRES = [
    { id: 'nord', label: 'Cuisine du Nord & estaminet', short: 'Cuisine du Nord', color: '#b45309', icon: 'beer',
      tags: ['regional', 'flemish', 'northern_french', 'picard', 'estaminet', 'local'],
      words: ['estaminet', 'welsh', 'carbonnade', 'maroilles', 'potjevleesch', "ch'ti", 'chti', 'flamand', 'flandre', 'beffroi', 'picard', 'baraque', 'p\'tit quinquin', 'taverne flamande', 'chicon', 'koning', 'herberge', 'chope', 'comptoir du malt', 'vieux lille', ' het '] },
    { id: 'francais', label: 'Français & brasserie', short: 'Français', color: '#2563eb', icon: 'plate',
      tags: ['french', 'bistro', 'brasserie', 'traditional', 'european', 'auberge', 'savoyard', 'alsatian', 'basque', 'lyonnaise', 'provencal', 'corsican', 'bistronomique', 'routier', 'trucker', 'flammekueche', 'provençale', 'medieval', 'brasserie_flamande', 'bouchon', 'cafeteria', 'cafetaria', 'self'],
      words: ['brasserie', 'bistrot', 'bistro', 'auberge', 'ferme', 'hostellerie', 'relais', 'table d', 'la table', 'atelier', 'guinguette', 'café de', 'cafe de', 'routier', 'chez ', 'taverne', 'bouillon', 'hôtel', 'hotel', 'cheval blanc', 'lion d\'or', 'moulin', 'logis', 'clos d', 'clos de', 'diligence', 'campagne', 'campanile', 'bistronom', 'le comptoir', 'ardoise', 'terroir'] },
    { id: 'gastro', label: 'Gastronomique', short: 'Gastronomique', color: '#7e22ce', icon: 'star',
      tags: ['fine_dining', 'gourmet', 'gastronomic', 'gastronomique'],
      words: ['gastronom', 'gourmand'] },
    { id: 'mer', label: 'Poisson & fruits de mer', short: 'Fruits de mer', color: '#0369a1', icon: 'fish',
      tags: ['seafood', 'fish', 'oyster', 'mussels', 'fish_and_seafood'],
      words: ['marée', 'maree', 'huître', 'huitre', 'moules', 'poisson', 'pêcheur', 'pecheur', 'homard', 'écailler', 'ecailler', 'la mer', 'océan', 'ocean', 'crustac', 'bateau'] },
    { id: 'grill', label: 'Grill & viandes', short: 'Grill', color: '#991b1b', icon: 'flame',
      tags: ['steak_house', 'grill', 'barbecue', 'bbq', 'meat', 'rotisserie', 'brazilian_grill', 'churrascaria', 'plancha', 'beef', 'pork', 'grillades', 'meat_grill'],
      words: ['grill', 'boucherie', 'beef', 'bœuf', 'boeuf', 'steak', 'viande', 'rôtisserie', 'rotisserie', 'bbq', 'barbecue', 'buffalo', 'courtepaille', 'hippopotamus', 'poivre rouge', 'braise', 'plancha', 'bisteack', 'steakhouse'] },
    { id: 'italien', label: 'Italien & pizza', short: 'Italien & pizza', color: '#dc2626', icon: 'pizza',
      tags: ['italian', 'pizza', 'pasta', 'italian_pizza', 'neapolitan', 'sicilian', 'italian_pasta', 'pinsa'],
      words: ['pizz', 'pasta', 'pâtes', 'ristorante', 'trattoria', 'osteria', 'gusto', 'napoli', 'italia', 'italien', 'mamma', 'focaccia', 'del arte', 'piadina', ' bella ', ' roma ', 'venezia', 'sicilia', 'toscana', 'taverna', 'famiglia', 'ciuri', 'azzur', 'serenata', 'raphaello', 'amore', 'dolce', ' vita ', 'piccol', 'bellissimo', ' il ', 'la piazza', 'parma', 'milano', 'firenze', 'sardegna', 'pinsa'] },
    { id: 'friterie', label: 'Friterie', short: 'Friterie', color: '#eab308', icon: 'fries',
      tags: ['friture', 'fries', 'chips', 'fish_and_chips', 'frites', 'friterie', 'belgian'],
      words: ['frite', 'friterie', 'fritkot', 'baraque à frites', 'friture', 'fritur'] },
    { id: 'burger', label: 'Burger & américain', short: 'Burger', color: '#ea580c', icon: 'burger',
      tags: ['burger', 'american', 'tex-mex', 'diner', 'hot_dog', 'tex_mex'],
      words: ['burger', 'diner', 'route 66', 'american', 'memphis', 'five guys', 'mcdonald', 'quick'] },
    { id: 'grec', label: 'Kebab & grec', short: 'Kebab', color: '#7c3aed', icon: 'kebab',
      tags: ['kebab', 'greek', 'turkish', 'doner', 'gyros', 'durum', 'shawarma'],
      words: ['kebab', 'kebap', 'grec', 'istanbul', 'izmir', 'antalya', 'ankara', 'gyros', 'anatolie', 'bosphore', 'doner', 'döner', 'cappadoce', 'durum'] },
    { id: 'rapide', label: 'Poulet, tacos & snack', short: 'Snack & tacos', color: '#ca8a04', icon: 'chicken',
      tags: ['chicken', 'french_tacos', 'tacos', 'fried_chicken', 'wings', 'snack', 'fast_food', 'naan', 'panini', 'potato', 'potatoes', 'baked_potato'],
      words: ['chicken', 'krousty', 'tacos', 'snack', 'kfc', 'o\'tacos', 'otacos', 'panini', 'naan', 'fast'] },
    { id: 'sandwich', label: 'Sandwich, salades & boulangerie', short: 'Sandwich & salades', color: '#65a30d', icon: 'bread',
      tags: ['sandwich', 'bagel', 'bakery', 'salad', 'coffee_shop', 'breakfast', 'brunch', 'soup', 'healthy', 'juice', 'pastry', 'cake', 'dessert', 'ice_cream', 'tea', 'coffee', 'waffle', 'gaufre'],
      words: ['sandwich', 'bagel', 'salade', 'salad', 'brunch', 'boulang', 'subway', 'brioche dorée', 'class\'croute', 'pomme de pain', 'columbus', 'cojean', 'exki', 'gaufre', 'glacier', 'coffee shop', 'théière', ' thé ', 'goûter', 'gouter', 'tea room', 'salon de th'] },
    { id: 'japonais', label: 'Japonais & sushi', short: 'Japonais', color: '#db2777', icon: 'sushi',
      tags: ['japanese', 'sushi', 'ramen', 'poke', 'udon', 'yakitori', 'teppanyaki', 'hawaiian'],
      words: ['sushi', 'zushi', 'japon', 'ramen', 'poke', 'poké', 'tokyo', 'osaka', 'kyoto', 'fuji', 'sakura', 'maki', 'wasabi', 'yaki', 'samouraï', 'samourai', 'nippon', 'kawaii', 'matsuri'] },
    { id: 'asiatique', label: 'Chinois, thaï & vietnamien', short: 'Asiatique', color: '#0d9488', icon: 'bowl',
      tags: ['asian', 'chinese', 'thai', 'vietnamese', 'korean', 'cambodian', 'laotian', 'noodle', 'wok', 'dim_sum', 'malaysian', 'indonesian', 'filipino', 'mongolian', 'taiwanese', 'bubble_tea'],
      words: ['wok', 'asie', 'asia', 'chine', 'chinois', 'thaï', 'thai', ' pho ', 'phở', 'dragon', 'bambou', 'saigon', 'hanoi', 'bangkok', 'mandarin', 'pékin', 'pekin', 'shanghai', 'lotus', 'jade', 'mékong', 'mekong', 'siam', 'korea', 'corée', 'bibimbap', 'dim sum', 'nouille', 'canton', ' nem ', 'chinatown', 'asiat', 'tonkin', 'hong kong', ' zen '] },
    { id: 'indien', label: 'Indien & pakistanais', short: 'Indien', color: '#f59e0b', icon: 'curry',
      tags: ['indian', 'pakistani', 'nepalese', 'sri_lankan', 'bangladeshi', 'tibetan', 'afghan'],
      words: ['india', 'indien', 'taj', 'bollywood', 'curry', 'tandoori', 'punjab', 'maharaja', 'rajasthan', 'kashmir', 'himalaya', 'everest', 'népal', 'nepal', 'bombay', ' goa ', 'delhi', 'masala', 'ganesh'] },
    { id: 'oriental', label: 'Oriental, libanais & africain', short: 'Oriental & africain', color: '#92400e', icon: 'tajine',
      tags: ['moroccan', 'arab', 'lebanese', 'african', 'couscous', 'algerian', 'tunisian', 'middle_eastern', 'oriental', 'senegalese', 'syrian', 'ethiopian', 'iranian', 'persian', 'israeli', 'egyptian', 'west_african', 'ivorian', 'cameroonian', 'congolese', 'mediterranean', 'falafel', 'kurdish', 'maghreb', 'armenian', 'georgian', 'libanaise', 'abyssinienne', 'marocain', 'turque'],
      words: ['couscous', 'liban', 'tajine', 'tagine', 'oriental', 'marrakech', 'fès', 'casablanca', 'sahara', 'atlas', 'médina', 'medina', 'falafel', 'mezze', 'beyrouth', 'damas', 'alger', 'tunis', 'djerba', 'dakar', 'afrique', 'africa', 'abidjan'] },
    { id: 'creperie', label: 'Crêperie', short: 'Crêperie', color: '#0284c7', icon: 'crepe',
      tags: ['crepe', 'crepes', 'galette', 'breton', 'pancake', 'pancakes', 'savory_pancakes'],
      words: ['crêpe', 'crepe', 'crêperie', 'creperie', 'galette', 'breizh', 'bretagne'] },
    { id: 'monde', label: 'Cuisines du monde', short: 'Du monde', color: '#16a34a', icon: 'globe',
      tags: ['portuguese', 'mexican', 'spanish', 'brazilian', 'peruvian', 'caribbean', 'polish', 'russian', 'tapas', 'latin_american', 'international', 'ukrainian', 'german', 'british', 'irish', 'hungarian', 'argentinian', 'colombian', 'venezuelan', 'creole', 'antillean', 'reunion', 'cuban', 'jamaican', 'scandinavian', 'dutch', 'czech', 'balkan', 'serbian', 'croatian', 'romanian', 'bulgarian', 'chilean', 'cajun', 'fusion', 'world'],
      words: ['tapas', 'mexic', 'portug', 'españa', 'espagn', 'brasil', 'brésil', 'creole', 'créole', 'antilles', 'caraïbes', 'cuba', 'polska', 'irish', 'tex mex', 'bodega', 'cantina', 'taqueria'] },
    { id: 'vege', label: 'Végétarien & vegan', short: 'Végé', color: '#059669', icon: 'leaf',
      tags: ['vegetarian', 'vegan', 'raw_food', 'organic', 'plant_based'],
      words: ['végé', 'vege', 'vegan', 'végan', 'veggie', 'green', 'bio '] },
    { id: 'autre', label: 'Autre / non précisé', short: 'Autre', color: '#6b7280', icon: 'plate', tags: [], words: [] },
  ];

  var BY_ID = {};
  GENRES.forEach(function (g, i) { g.index = i; BY_ID[g.id] = g; });

  // Pays (ou région du monde) d'une cuisine, d'après le tag OSM.
  var COUNTRIES = {
    france: { label: 'France', tags: ['french', 'regional', 'flemish', 'northern_french', 'picard', 'bistro', 'brasserie', 'traditional', 'crepe', 'crepes', 'galette', 'breton', 'savoyard', 'alsatian', 'basque', 'lyonnaise', 'provencal', 'corsican', 'friture', 'frites', 'friterie', 'fine_dining', 'estaminet', 'auberge'], genres: ['nord', 'francais', 'creperie', 'friterie'] },
    belgique: { label: 'Belgique', tags: ['belgian', 'waffle', 'gaufre'] },
    italie: { label: 'Italie', tags: ['italian', 'pizza', 'pasta', 'italian_pizza', 'neapolitan'], genres: ['italien'] },
    espagne: { label: 'Espagne', tags: ['spanish', 'tapas', 'paella', 'basque_spanish'] },
    portugal: { label: 'Portugal', tags: ['portuguese'] },
    grece: { label: 'Grèce', tags: ['greek', 'gyros'] },
    turquie: { label: 'Turquie', tags: ['turkish', 'kebab', 'doner', 'durum'], genres: ['grec'] },
    maghreb: { label: 'Maghreb', tags: ['moroccan', 'algerian', 'tunisian', 'couscous', 'maghreb'] },
    liban: { label: 'Liban & Moyen-Orient', tags: ['lebanese', 'syrian', 'middle_eastern', 'arab', 'falafel', 'shawarma', 'israeli', 'iranian', 'persian', 'kurdish', 'egyptian', 'armenian', 'georgian'] },
    afrique: { label: 'Afrique', tags: ['african', 'senegalese', 'ethiopian', 'west_african', 'ivorian', 'cameroonian', 'congolese'] },
    usa: { label: 'États-Unis', tags: ['american', 'burger', 'diner', 'hot_dog', 'bbq', 'barbecue', 'bagel', 'cajun', 'fried_chicken', 'wings'], genres: ['burger'] },
    mexique: { label: 'Mexique & Amérique latine', tags: ['mexican', 'tex-mex', 'tex_mex', 'tacos', 'latin_american', 'peruvian', 'brazilian', 'brazilian_grill', 'churrascaria', 'argentinian', 'colombian', 'venezuelan', 'chilean', 'cuban'] },
    antilles: { label: 'Antilles & Réunion', tags: ['caribbean', 'creole', 'antillean', 'reunion', 'jamaican'] },
    royaumeuni: { label: 'Royaume-Uni & Irlande', tags: ['british', 'irish', 'fish_and_chips'] },
    europe: { label: 'Europe du Nord & de l\'Est', tags: ['german', 'polish', 'russian', 'ukrainian', 'hungarian', 'scandinavian', 'dutch', 'czech', 'balkan', 'serbian', 'croatian', 'romanian', 'bulgarian'] },
    japon: { label: 'Japon', tags: ['japanese', 'sushi', 'ramen', 'udon', 'yakitori', 'teppanyaki'], genres: ['japonais'] },
    chine: { label: 'Chine', tags: ['chinese', 'dim_sum', 'cantonese', 'sichuan', 'taiwanese', 'mongolian'] },
    thailande: { label: 'Thaïlande', tags: ['thai'] },
    vietnam: { label: 'Vietnam & Cambodge', tags: ['vietnamese', 'cambodian', 'laotian', 'pho'] },
    coree: { label: 'Corée', tags: ['korean'] },
    inde: { label: 'Inde & Pakistan', tags: ['indian', 'pakistani', 'bangladeshi', 'sri_lankan', 'afghan'], genres: ['indien'] },
    nepal: { label: 'Népal & Tibet', tags: ['nepalese', 'tibetan'] },
    asie: { label: 'Asie (autres)', tags: ['asian', 'malaysian', 'indonesian', 'filipino', 'hawaiian', 'poke', 'wok', 'noodle', 'bubble_tea'] },
  };
  var COUNTRY_IDS = Object.keys(COUNTRIES);
  var TAG_TO_COUNTRY = {};
  COUNTRY_IDS.forEach(function (c) { COUNTRIES[c].tags.forEach(function (t) { if (!TAG_TO_COUNTRY[t]) TAG_TO_COUNTRY[t] = c; }); });
  var GENRE_TO_COUNTRY = {};
  COUNTRY_IDS.forEach(function (c) { (COUNTRIES[c].genres || []).forEach(function (g) { GENRE_TO_COUNTRY[g] = c; }); });

  function splitTags(cuisine) {
    return String(cuisine || '').toLowerCase().split(/[;,]/).map(function (t) { return t.trim().replace(/\s+/g, '_'); }).filter(Boolean);
  }

  function fromTags(tags) {
    // Le genre le plus précis gagne : "regional;french" -> nord, "pizza;kebab" -> le premier.
    for (var i = 0; i < tags.length; i++) {
      for (var j = 0; j < GENRES.length; j++) {
        if (GENRES[j].tags.indexOf(tags[i]) !== -1) {
          // "french" seul + un tag plus parlant plus loin ? on regarde la suite.
          if ((GENRES[j].id === 'francais') && i + 1 < tags.length) {
            var later = fromTags(tags.slice(i + 1));
            if (later && later !== 'francais' && later !== 'autre') return later;
          }
          return GENRES[j].id;
        }
      }
    }
    return null;
  }

  function fromName(name) {
    var n = ' ' + String(name || '').toLowerCase() + ' ';
    // Ordre voulu : les mots très parlants d'abord (kebab, sushi…), "brasserie" en dernier.
    var order = ['friterie', 'grec', 'japonais', 'indien', 'creperie', 'italien', 'burger', 'rapide', 'asiatique', 'oriental', 'mer', 'grill', 'nord', 'vege', 'gastro', 'monde', 'sandwich', 'francais'];
    for (var j = 0; j < order.length; j++) {
      var w = BY_ID[order[j]].words;
      for (var k = 0; k < w.length; k++) if (n.indexOf(w[k]) !== -1) return order[j];
    }
    return null;
  }

  // Grandes chaînes (en plus du tag OSM "brand").
  var CHAINS = ['mcdonald', 'burger king', 'kfc', 'quick', 'subway', "o'tacos", 'otacos', "domino's", 'dominos', 'pizza hut', 'buffalo grill',
    'courtepaille', 'hippopotamus', 'flunch', 'comptoir du malt', 'bisteack', 'léon de bruxelles', 'leon de bruxelles', 'del arte', 'pizza paï', 'pizza pai', 'la pataterie',
    'au bureau', 'poivre rouge', 'memphis coffee', 'brioche dorée', "class'croute", 'five guys', 'pitaya', 'sushi shop', 'planet sushi',
    'big fernand', 'bistro régent', 'bistrot régent', 'il ristorante', 'tablapizza', '3 brasseurs', 'trois brasseurs', 'la boucherie',
    'crescendo', 'côte à côte', 'woodiz', 'speed burger', 'tacos avenue', 'chamas tacos', 'bagelstein', 'columbus café', 'starbucks',
    'volfoni', 'pizza cosy', 'basilic & co', 'le kiosque à pizzas', 'la mie câline', 'pomme de pain', 'cojean', 'exki', 'popeyes',
    'chicken street', 'french coffee shop', 'tasty crousty', 'black & white burger', 'king marcel', 'les burgers de papa',
    'la criée', 'marie blachère', 'golden chicken', 'wok grill', 'mezzo di pasta', 'nooï', 'eat sushi', 'sushi daily', 'bistro du boucher',
    'campanile', 'cafétéria casino', 'cafeteria casino', 'ikea', 'les fils à maman', 'burger & fries', 'o tacos'];

  function isChain(name, brand) {
    if (brand) return true;
    var n = String(name || '').toLowerCase();
    for (var i = 0; i < CHAINS.length; i++) {
      var c = CHAINS[i];
      if (c.length <= 4 ? new RegExp('(^|[^a-zà-ÿ])' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-zà-ÿ])').test(n) : n.indexOf(c) !== -1) return true;
    }
    return false;
  }

  // Prix ESTIMÉ (1 = €, 2 = €€, 3 = €€€). OpenStreetMap ne donne presque jamais le prix :
  // on le déduit du type d'endroit, et la page le dit clairement.
  var CHEAP = { friterie: 1, grec: 1, rapide: 1, sandwich: 1 };
  function estimatePrice(r, genre) {
    if (r.priceTag) return r.priceTag;
    if (genre === 'gastro') return 3;
    if (r.stars) return 3;
    if (CHEAP[genre]) return 1;
    if (r.amenity === 'fast_food') return 1;
    return 2;
  }

  // Renvoie { genre, guessed, country } pour un restaurant.
  function classify(r) {
    var tags = splitTags(r.cuisine);
    var g = fromTags(tags);
    var guessed = false;
    if (!g) { g = fromName(r.name); guessed = !!g; }
    if (!g && r.amenity === 'fast_food') { g = 'rapide'; guessed = true; }
    if (!g) { g = 'autre'; guessed = !tags.length; }
    // Pays : celui du genre quand il est clair (pizza -> Italie), sinon celui du premier tag connu.
    var country = GENRE_TO_COUNTRY[g] || null;
    for (var i = 0; i < tags.length && !country; i++) country = TAG_TO_COUNTRY[tags[i]] || null;
    return { genre: g, guessed: guessed, country: country };
  }

  // Petits mots français pour les tags OSM qu'on affiche dans la fiche.
  var TAG_FR = {
    french: 'français', bistro: 'bistrot', traditional: 'traditionnel', european: 'européen', regional: 'régional', flemish: 'flamand',
    steak_house: 'grill / viandes', seafood: 'fruits de mer', fish: 'poisson', italian: 'italien', pizza: 'pizza', pasta: 'pâtes',
    kebab: 'kebab', greek: 'grec', turkish: 'turc', burger: 'burger', american: 'américain', 'tex-mex': 'tex-mex', chicken: 'poulet',
    french_tacos: 'tacos français', tacos: 'tacos', sandwich: 'sandwich', friture: 'friterie', fries: 'frites', japanese: 'japonais',
    sushi: 'sushi', asian: 'asiatique', chinese: 'chinois', thai: 'thaï', vietnamese: 'vietnamien', korean: 'coréen', indian: 'indien',
    pakistani: 'pakistanais', nepalese: 'népalais', moroccan: 'marocain', algerian: 'algérien', tunisian: 'tunisien', arab: 'arabe',
    african: 'africain', lebanese: 'libanais', crepe: 'crêpes', galette: 'galettes', portuguese: 'portugais', spanish: 'espagnol',
    mexican: 'mexicain', brazilian: 'brésilien', peruvian: 'péruvien', caribbean: 'antillais', creole: 'créole', coffee_shop: 'café',
    coffee: 'café', tea: 'thé', cake: 'gâteaux', pastry: 'pâtisserie', ice_cream: 'glaces', breakfast: 'petit-déjeuner', brunch: 'brunch',
    salad: 'salades', bagel: 'bagels', grill: 'grill', barbecue: 'barbecue', bbq: 'barbecue', vegetarian: 'végétarien', vegan: 'vegan',
    belgian: 'belge', waffle: 'gaufres', mediterranean: 'méditerranéen', international: 'international', fine_dining: 'gastronomique',
    oyster: 'huîtres', mussels: 'moules', noodle: 'nouilles', ramen: 'ramen', poke: 'poké', wok: 'wok', couscous: 'couscous',
    middle_eastern: 'moyen-oriental', syrian: 'syrien', german: 'allemand', british: 'britannique', irish: 'irlandais', polish: 'polonais',
    russian: 'russe', ukrainian: 'ukrainien', fish_and_chips: 'fish & chips', hot_dog: 'hot-dog', soup: 'soupes', healthy: 'healthy',
    juice: 'jus', donut: 'donuts', bubble_tea: 'bubble tea', dessert: 'desserts', bakery: 'boulangerie', meat: 'viandes',
    rotisserie: 'rôtisserie', savoyard: 'savoyard', alsatian: 'alsacien', basque: 'basque', tapas: 'tapas', wings: 'ailes de poulet',
    fried_chicken: 'poulet frit', diner: 'diner', organic: 'bio', georgian: 'géorgien', armenian: 'arménien', iranian: 'iranien',
    persian: 'persan', ethiopian: 'éthiopien', senegalese: 'sénégalais', afghan: 'afghan', sri_lankan: 'sri-lankais', tibetan: 'tibétain',
    cambodian: 'cambodgien', laotian: 'laotien', indonesian: 'indonésien', malaysian: 'malaisien', hawaiian: 'hawaïen', falafel: 'falafels',
    shawarma: 'chawarma', doner: 'döner', durum: 'dürüm', gyros: 'gyros', panini: 'panini', naan: 'naan', snack: 'snack',
  };
  function tagsFr(cuisine) {
    return splitTags(cuisine).map(function (t) { return TAG_FR[t] || t.replace(/_/g, ' '); }).join(', ');
  }

  var api = {
    GENRES: GENRES, BY_ID: BY_ID, COUNTRIES: COUNTRIES, COUNTRY_IDS: COUNTRY_IDS,
    classify: classify, tagsFr: tagsFr, isChain: isChain, estimatePrice: estimatePrice, splitTags: splitTags,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cuisines = api;
})(this);
