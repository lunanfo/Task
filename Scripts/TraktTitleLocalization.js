/**
 * Trakt Titles: official title localization for the Trakt mobile apps.
 * Compatible with Loon, Surge, Quantumult X, Shadowrocket, and Egern.
 *
 * How it works
 * ------------
 * The Trakt apps never ask for localized titles: every list endpoint returns the
 * primary (usually English) `title`, the `original_title` and a list of
 * `available_translations`. Official translations live in a separate, language
 * keyed resource, so this script fetches them itself and patches the response.
 *
 *   1. Read the JSON response, collect `{ type, id }` for every show / movie /
 *      episode that carries a `title`.
 *   2. Ask `https://<api host>/v3/intl/bulk?language=&country=&m=&s=&e=` once for
 *      the ids that are not cached yet. The API key and the bearer token are
 *      forwarded from the intercepted request, so nothing has to be hardcoded.
 *   3. Overwrite `title` with the official translation and hand the body back.
 *
 * The result is cached (12 hours, same as the Trakt web app) in the script
 * store, so repeated screen loads do not trigger repeated API calls.
 *
 * Arguments (all optional)
 * ------------------------
 *   Language=auto   auto (from Accept-Language) | zh | zh-TW | ja | ...
 *   Country=auto    auto (from the language tag) | CN | TW | US | ...
 *   Patch=1         set to 0 to log what would change without rewriting
 */

(function () {
  'use strict';

  const CACHE_KEY = 'trakt-helper.intl.v7';
  const AUTH_KEY = 'trakt-helper.auth';
  const API_KEY_KEY = 'trakt-helper.apiKey';

  const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
  const OVERVIEW_KEY = 'trakt-helper.overview.v8';
  const MAX_OVERVIEW_FETCH = 5;
  const MAX_TITLES_PER_TYPE = 4000;
  const BATCH_SIZE = 100;
  const MAX_BATCHES = 8;
  const REQUEST_TIMEOUT_MS = 8000;
  const TYPES = ['movie', 'show', 'episode'];
  // Match only the Trakt app User-Agent (e.g. `Trakt/1080 CFNetwork/... Darwin/...`)
  // so traffic from other apps talking to api.trakt.tv (e.g. Infuse) is untouched.
  const TRAKT_UA_RE = /^Trakt(?:\/|\s|$)/i;
  // Open-string fields that a SwiftUI card could render. Enum-ish fields
  // (`status`, `genres`, `country`...) are deliberately left alone: an unexpected
  // value can make the whole response fail to decode.
  const PROBE_FIELDS = ['certification', 'tagline', 'overview'];

  // Fallback country for a language when the app only sends a bare language tag.
  const DEFAULT_REGION = {
    zh: 'CN',
    ja: 'JP',
    ko: 'KR',
    fr: 'FR',
    de: 'DE',
    es: 'ES',
    pt: 'PT',
    it: 'IT',
    ru: 'RU',
    nl: 'NL',
    pl: 'PL',
    tr: 'TR',
    sv: 'SE',
    da: 'DK',
    no: 'NO',
    fi: 'FI',
    cs: 'CZ',
    el: 'GR',
    he: 'IL',
    hi: 'IN',
    th: 'TH',
    vi: 'VN',
    id: 'ID',
    uk: 'UA'
  };

  let finished = false;

  function done(value) {
    if (finished) return;
    finished = true;
    if (typeof $done === 'function') $done(value || {});
  }

  const request = typeof $request !== 'undefined' && $request ? $request : {};
  const response = typeof $response !== 'undefined' && $response ? $response : null;
  const args = parseArguments();

  if (!isTraktApp()) {
    done({});
    return;
  }

  // Save auth and api key from any intercepted Trakt request if present
  saveCredentialsFromRequest();

  const variantsEnabled = readBoolArg(['Variants', 'variants'], true);
  const overviewEnabled = readBoolArg(['Overview', 'overview'], true);
  const injectEnabled = readBoolArg(['InjectTranslations', 'injectTranslations'], false);

  // Request phase (`http-request` / `request then script(...)`): the app always
  // asks for its *system* language, so with `Locale=ko-KR` it still fetches
  // `/translations/zh` and there is no Korean text in the response at all. Point
  // that one request at the configured language instead - the server then sends
  // the Korean title *and* overview, and nothing has to be synthesised.
  if (!response) {
    rewriteTranslationRequest(String(request.url || ''));
    return;
  }

  // Response bodies are rewritten; requests are otherwise left exactly as the app
  // sent them (no `extended` injection - `ids` and `title` are base fields).
  const responseStatus = Number(response.statusCode || response.status || 0);
  if (!response.body || responseStatus === 304) {
    done({});
    return;
  }

  const url = String(request.url || '');
  if (!isTraktApi(url) || /\/v3\/intl\//i.test(url)) {
    done({});
    return;
  }

  // Compact request-side trace (`Debug=1`): shows which endpoints and which
  // language variants the app really asks for, which is what decides whether the
  // detail-page overview can be localized at all.
  if (debugEnabled(url)) {
    console.log('[Trakt Titles] diag ' + requestSummary(url));
  }

  const body = String(response.body);
  // Cheap pre-filter: without `ids` there is nothing we could patch.
  if (body.indexOf('"ids"') === -1) {
    // `/…/translations/{lang}` carries no `ids` but is exactly the payload the
    // web app picks its region variant from, so it gets its own handler.
    if (variantsEnabled && isTranslationsEndpoint(url) && handleTranslations(url, body)) return;
    done({});
    return;
  }

  let root;
  try {
    root = JSON.parse(body);
  } catch (error) {
    done({});
    return;
  }

  const targets = collectTargets(root, url);
  if (debugEnabled(url)) {
    console.log(
      '[Trakt Titles] diag ' + requestSummary(url) +
      ' targets=' + targets.length +
      (targets.length ? localizeTitles(root, targets) : '')
    );
  }
  if (!targets.length) {
    done({});
    return;
  }

  const locale = resolveLocale();
  if (!locale || locale.language === 'en') {
    done({});
    return;
  }

  const cache = readCache(locale);
  const missing = pickMissing(targets, cache);

  if (!missing) {
    console.log(
      '[Trakt Titles] cache hit ' + cacheKey(locale) + ' (' + targets.length + ' target(s))'
    );
    finish(targets, cache, root, locale, url);
    return;
  }

  const batches = buildBatches(missing);

  console.log(
    '[Trakt Titles] args=' + summarizeArguments() +
    ' locale=' + locale.language + '-' + locale.country +
    ' cache=' + cacheKey(locale) +
    ' targets=' + targets.length +
    ' missing=' + (missing.movieIds.length + missing.showIds.length + missing.episodeIds.length) +
    ' batches=' + batches.length
  );

  const credentials = resolveCredentials();

  if (!credentials) {
    console.log('[Trakt Titles] Missing credentials, skipping bulk intl request.');
    done({});
    return;
  }

  requestBatches(locale, batches, credentials, (error, batchResults) => {
    if (error) {
      console.log('[Trakt Titles] bulk intl failed: ' + error.message);
      done({});
      return;
    }

    if (batchResults && batchResults.length) {
      batchResults.forEach((item) => {
        mergeBatchTitles(cache, item.payload, item.batch);
      });
      writeCache(locale, cache);
    }

    finish(targets, cache, root, locale, url);
  });

  /* ------------------------------------------------------------------ *
   * Locale
   * ------------------------------------------------------------------ */

  function resolveLocale() {
    // Proxy tools do not always expand their argument templates, so anything
    // that is not a plausible language tag is ignored and the Accept-Language
    // header wins. Both spellings are accepted: the combined `Locale` argument
    // (Locale=zh-CN) and the older separate Language + Country pair.
    const combined = sanitizeTag(args.Locale || args.locale);
    const legacyLanguage = sanitizeTag(args.Language || args.language);
    const legacyCountry = sanitizeCountry(args.Country || args.country);

    // Anything shared by both spellings that should not be treated as "auto":
    // `Language=auto` (the plugin default) must keep auto-detecting.
    const generic = /^(auto|default|system|device)$/i;
    const languageIsAuto = !legacyLanguage || generic.test(legacyLanguage);
    const countryIsAuto = !legacyCountry || generic.test(legacyCountry);

    let tag = combined;
    let overrideCountry = null;
    let auto = !tag;

    if (!tag && !(languageIsAuto && countryIsAuto)) {
      // A bare `Language=zh` keeps the region table, an explicit `Country`
      // still wins on top of it.
      tag = legacyLanguage || headerLanguage();
      overrideCountry = countryIsAuto ? null : legacyCountry;
    }

    if (auto && !tag) tag = headerLanguage();
    if (!tag) return { language: 'en', country: 'US' };

    const parts = tag.replace(/_/g, '-').split('-').filter(Boolean);
    const language = String(parts[0] || 'en').toLowerCase();
    let region = parts.length > 1 ? String(parts[1]).toUpperCase() : '';

    if (region === 'HANS') region = 'CN';
    if (region === 'HANT') region = 'TW';
    if (!region) region = DEFAULT_REGION[language] || 'US';
    if (overrideCountry) region = overrideCountry;

    return { language, country: region };
  }

  function headerLanguage() {
    const accept = header('accept-language') || '';
    return sanitizeTag(String(accept).split(',')[0].split(';')[0]);
  }

  function sanitizeTag(value) {
    const tag = String(value == null ? '' : value).trim();
    if (!tag || /[{}%$#]/.test(tag)) return null;
    if (tag.toLowerCase() === 'auto') return null;
    if (!/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})?$/i.test(tag)) return null;
    return tag;
  }

  function sanitizeCountry(value) {
    const country = String(value == null ? '' : value).trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) return null;
    return country;
  }

  // Built from the resolved locale, never copied from the phone: the endpoints
  // currently ignore `Accept-Language` (verified live - `/v3/intl/bulk` answers
  // identically for zh-CN, ja-JP and en-US, only `language`/`country` matter),
  // but sending a matching header costs nothing and keeps working if Trakt ever
  // starts honouring it.
  function localeAcceptLanguage(locale) {
    const script = locale.language === 'zh'
      ? (locale.country === 'CN' ? 'Hans' : locale.country === 'TW' ? 'Hant' : '')
      : '';
    const primary = locale.language + '-' + locale.country;
    const secondary = script ? locale.language + '-' + script : locale.language;
    return primary + ',' + secondary + ';q=0.9';
  }

  function header(name) {
    const headers = request.headers || {};
    const wanted = name.toLowerCase();
    const keys = Object.keys(headers);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === wanted) return headers[keys[i]];
    }
    return null;
  }

  function isTraktApp() {
    const ua = String(header('user-agent') || '').trim();
    return TRAKT_UA_RE.test(ua);
  }

  function buildApiHeaders(locale, credentials) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: '*/*',
      'trakt-api-version': String(header('trakt-api-version') || '2'),
      'trakt-api-key': credentials.apiKey,
      'Accept-Language': localeAcceptLanguage(locale)
    };
    if (credentials.auth) headers.Authorization = credentials.auth;
    const ua = header('user-agent');
    if (ua) headers['User-Agent'] = String(ua);
    return headers;
  }

  /* ------------------------------------------------------------------ *
   * Credentials
   * ------------------------------------------------------------------ */

  function saveCredentialsFromRequest() {
    const auth = header('authorization');
    const apiKey = header('trakt-api-key');

    if (auth && typeof auth === 'string' && /^Bearer\s+\S+/i.test(auth)) {
      storeWrite(auth.trim(), AUTH_KEY);
    }
    if (apiKey && typeof apiKey === 'string' && apiKey.trim().length > 10) {
      storeWrite(apiKey.trim(), API_KEY_KEY);
    }
  }

  function resolveCredentials() {
    let auth = header('authorization');
    if (!auth || typeof auth !== 'string' || !/^Bearer\s+\S+/i.test(auth)) {
      auth = storeRead(AUTH_KEY);
    }

    let apiKey = header('trakt-api-key');
    if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length <= 10) {
      apiKey = storeRead(API_KEY_KEY);
    }

    auth = typeof auth === 'string' && /^Bearer\s+\S+/i.test(auth.trim()) ? auth.trim() : '';
    apiKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!apiKey) {
      return null;
    }

    return { auth, apiKey };
  }

  /* ------------------------------------------------------------------ *
   * Target collection
   * ------------------------------------------------------------------ */

  // Walks the payload and records every show / movie / episode object that has
  // both `ids.trakt` and a `title`. If `hint` is absent (such as root objects or
  // arrays of bare items), the type is inferred from object shape or URL.
  function collectTargets(payload, requestUrl) {
    const targets = [];
    const seen = new Set();

    function typeOfKey(key) {
      switch (key) {
        case 'show':
          return 'show';
        case 'movie':
          return 'movie';
        case 'episode':
        case 'episodes':
        case 'last_episode':
        case 'next_episode':
        case 'first_episode':
          return 'episode';
        default:
          return null;
      }
    }

    function inferType(node, hint) {
      if (hint) return hint;
      if (!node || typeof node !== 'object') return null;

      if (typeof node.type === 'string') {
        const t = node.type.toLowerCase();
        if (t === 'show' || t === 'movie' || t === 'episode') return t;
      }

      if (typeof node.season === 'number' && typeof node.number === 'number') {
        return 'episode';
      }

      if (
        typeof node.aired_episodes === 'number' ||
        (node.airs && typeof node.airs === 'object') ||
        typeof node.airs_day === 'string'
      ) {
        return 'show';
      }

      if (requestUrl) {
        if (/\/shows(?:\/|\?|$)/i.test(requestUrl)) return 'show';
        if (/\/movies(?:\/|\?|$)/i.test(requestUrl)) return 'movie';
        if (/\/episodes(?:\/|\?|$)/i.test(requestUrl)) return 'episode';
      }

      return null;
    }

    function walk(node, hint) {
      if (!node || typeof node !== 'object') return;
      if (seen.has(node)) return;
      seen.add(node);

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) walk(node[i], hint);
        return;
      }

      const effectiveType = inferType(node, hint);
      if (
        effectiveType &&
        typeof node.title === 'string' &&
        node.ids &&
        typeof node.ids.trakt === 'number'
      ) {
        targets.push({ object: node, type: effectiveType, id: node.ids.trakt });
      }

      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        walk(node[k], typeOfKey(k));
      }
    }

    walk(payload, null);
    return targets;
  }

  function pickMissing(targets, cache) {
    const wanted = { movie: {}, show: {}, episode: {} };

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      // Presence (not truthiness): an empty string marks "the API has no
      // translation for this id", so it must not be requested again.
      if (hasOwn(cache.titles[target.type], target.id)) continue;
      wanted[target.type][target.id] = true;
    }

    const maxIds = BATCH_SIZE * MAX_BATCHES;
    const missing = {
      movieIds: Object.keys(wanted.movie).map(Number).sort((a, b) => a - b).slice(0, maxIds),
      showIds: Object.keys(wanted.show).map(Number).sort((a, b) => a - b).slice(0, maxIds),
      episodeIds: Object.keys(wanted.episode).map(Number).sort((a, b) => a - b).slice(0, maxIds)
    };

    return missing.movieIds.length || missing.showIds.length || missing.episodeIds.length
      ? missing
      : null;
  }

  function buildBatches(missing) {
    const batchCount = Math.min(
      MAX_BATCHES,
      Math.max(
        Math.ceil(missing.movieIds.length / BATCH_SIZE),
        Math.ceil(missing.showIds.length / BATCH_SIZE),
        Math.ceil(missing.episodeIds.length / BATCH_SIZE)
      )
    );

    const batches = [];
    for (let b = 0; b < batchCount; b++) {
      const batch = {
        movieIds: missing.movieIds.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE),
        showIds: missing.showIds.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE),
        episodeIds: missing.episodeIds.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE)
      };
      if (batch.movieIds.length || batch.showIds.length || batch.episodeIds.length) {
        batches.push(batch);
      }
    }
    return batches;
  }

  /* ------------------------------------------------------------------ *
   * Bulk intl requests (with batching)
   * ------------------------------------------------------------------ */

  function requestBatches(locale, batches, credentials, callback) {
    if (!batches.length) {
      callback(null, []);
      return;
    }

    let remaining = batches.length;
    const results = [];
    let completed = false;

    batches.forEach((batch, index) => {
      requestSingleBatch(locale, batch, credentials, (err, payload) => {
        if (completed) return;
        if (!err && payload) {
          results.push({ batch: batch, payload: payload });
        } else if (err) {
          console.log('[Trakt Titles] batch ' + index + ' failed: ' + (err.message || err));
        }

        remaining--;
        if (remaining === 0) {
          completed = true;
          callback(null, results);
        }
      });
    });
  }

  function requestSingleBatch(locale, batch, credentials, callback) {
    const host = hostOf(String(request.url || '')) || 'api.trakt.tv';
    const params = [
      'language=' + encodeURIComponent(locale.language),
      'country=' + encodeURIComponent(locale.country)
    ];

    if (batch.movieIds.length) params.push('m=' + batch.movieIds.join(','));
    if (batch.showIds.length) params.push('s=' + batch.showIds.join(','));
    if (batch.episodeIds.length) params.push('e=' + batch.episodeIds.join(','));

    const target = 'https://' + host + '/v3/intl/bulk?' + params.join('&');
    const headers = buildApiHeaders(locale, credentials);

    httpGet(target, headers, (error, status, data) => {
      if (error) {
        callback(error);
        return;
      }
      if (status === 401 || status === 403) {
        callback(new Error('HTTP ' + status + ' Unauthorized'));
        return;
      }
      if (status !== 200) {
        callback(new Error('HTTP ' + status));
        return;
      }
      try {
        callback(null, JSON.parse(data));
      } catch (parseError) {
        callback(parseError);
      }
    });
  }

  function httpGet(target, headers, callback) {
    if (typeof $task !== 'undefined' && $task && typeof $task.fetch === 'function') {
      $task.fetch({ url: target, method: 'GET', headers: headers }).then(
        (result) => {
          const status = result && Number(result.statusCode || result.status || 0);
          callback(null, status, result && result.body);
        },
        (error) => callback(error || new Error('request failed'))
      );
      return;
    }

    if (typeof $httpClient !== 'undefined' && $httpClient && typeof $httpClient.get === 'function') {
      $httpClient.get({ url: target, headers: headers, timeout: REQUEST_TIMEOUT_MS }, (error, result, data) => {
        const status = result && Number(result.status || result.statusCode || 0);
        callback(error, status, data);
      });
      return;
    }

    callback(new Error('no HTTP client available'));
  }

  /* ------------------------------------------------------------------ *
   * Cache
   * ------------------------------------------------------------------ */

  function emptyCache() {
    return { ts: 0, titles: { movie: {}, show: {}, episode: {} } };
  }

  function readCache(locale) {
    const raw = storeRead(cacheKey(locale));
    if (!raw) return emptyCache();

    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.titles) return emptyCache();
      if (Date.now() - Number(parsed.ts || 0) > CACHE_TTL_MS) return emptyCache();

      const cache = emptyCache();
      cache.ts = Number(parsed.ts) || 0;
      TYPES.forEach((type) => {
        const bucket = parsed.titles[type];
        if (!bucket || typeof bucket !== 'object') return;
        Object.keys(bucket).forEach((id) => {
          if (typeof bucket[id] === 'string') cache.titles[type][id] = bucket[id];
        });
      });
      return cache;
    } catch (error) {
      return emptyCache();
    }
  }

  function writeCache(locale, cache) {
    cache.ts = Date.now();

    TYPES.forEach((type) => {
      const ids = Object.keys(cache.titles[type]);
      if (ids.length <= MAX_TITLES_PER_TYPE) return;
      const trimmed = {};
      ids.slice(ids.length - MAX_TITLES_PER_TYPE).forEach((id) => {
        trimmed[id] = cache.titles[type][id];
      });
      cache.titles[type] = trimmed;
    });

    try {
      const stored = storeWrite(JSON.stringify(cache), cacheKey(locale));
      // storeWrite returns false when the proxy has no writable store: without
      // this line the script silently re-requests every id on every screen.
      if (stored === false || stored === null || stored === undefined) {
        console.log('[Trakt Titles] cache write failed (' + cacheKey(locale) + ')');
      }
    } catch (error) {
      console.log('[Trakt Titles] cache write threw: ' + (error && error.message));
    }
  }

  function mergeBatchTitles(cache, payload, batch) {
    const response = payload && typeof payload === 'object' ? payload : {};

    TYPES.forEach((type) => {
      const bucket = response[type] && typeof response[type] === 'object' ? response[type] : {};
      const ids = (batch && batch[type + 'Ids']) || [];

      ids.forEach((id) => {
        const value = bucket[id];
        const title = value && typeof value.title === 'string' ? value.title.trim() : '';
        // `''` records "asked, the API has no translation" so the next screen
        // load does not ask for the same id again.
        cache.titles[type][id] = title;
      });
    });
  }

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function cacheKey(locale) {
    return CACHE_KEY + '.' + locale.language + '-' + locale.country;
  }

  function storeRead(key) {
    if (typeof $persistentStore !== 'undefined' && $persistentStore && $persistentStore.read) {
      return $persistentStore.read(key);
    }
    if (typeof $prefs !== 'undefined' && $prefs && $prefs.valueForKey) {
      return $prefs.valueForKey(key);
    }
    return null;
  }

  function storeWrite(value, key) {
    if (typeof $persistentStore !== 'undefined' && $persistentStore && $persistentStore.write) {
      return $persistentStore.write(value, key);
    }
    if (typeof $prefs !== 'undefined' && $prefs && $prefs.setValueForKey) {
      return $prefs.setValueForKey(value, key);
    }
    return false;
  }

  /* ------------------------------------------------------------------ *
   * Overviews (from `/…/translations/{lang}`)
   *
   * `/v3/intl/bulk` has no plot summary at all, so a localized title alone
   * leaves the detail screen with a foreign-language overview. The translations
   * resource carries `title` + `overview` + `tagline` for one title at a time,
   * so it is fetched per id and cached like the titles are.
   * ------------------------------------------------------------------ */

  // Titles and overviews come from different resources: `/v3/intl/bulk` only
  // carries `title`, while the plot summary lives in `/…/translations/{lang}`
  // (which the app already fetches for its detail screens). `Overview=1` fills
  // that gap before the body goes back.
  function finish(targetList, titleCache, payload, localeInfo, requestUrl) {
    if (!overviewEnabled) {
      done(applyTitles(targetList, titleCache, payload, localeInfo));
      return;
    }

    // Only detail screens (a single target) pay for the overview pass: list
    // screens would need one request per card, and their cards have no plot text.
    const wanted = targetList.length === 1 ? overviewQueue(targetList, requestUrl, localeInfo) : [];

    // Order matters: `applyTitles` decides on its own whether the body changes,
    // so it runs first and only counts as a change when it produced a body.
    // Overviews are compared against the payload itself, which keeps a title
    // that has an overview but no localized name from swallowing the patch.
    const overviewData = {};
    const emit = () => {
      const titleResult = applyTitles(targetList, titleCache, payload, localeInfo) || {};
      let overviewsChanged = 0;
      Object.keys(overviewData).forEach((key) => {
        overviewsChanged += applyOverview(payload, key, overviewData[key]);
      });
      if (overviewsChanged) {
        console.log('[Trakt Titles] overview ' + localeInfo.language + '-' + localeInfo.country +
          ' -> localized ' + overviewsChanged + ' field(s)');
      }
      done(titleResult.body || overviewsChanged ? { body: JSON.stringify(payload) } : {});
    };

    if (!wanted.length) {
      emit();
      return;
    }

    const credentials = resolveCredentials();
    if (!credentials) {
      emit();
      return;
    }

    let remaining = wanted.length;
    wanted.forEach((entry) => {
      const settle = (error, data) => {
        if (!error && data) {
          overviewData[entry.key] = data;
          writeOverview(localeInfo, entry.key, data);
        } else if (error) {
          console.log('[Trakt Titles] overview ' + entry.key + ' failed: ' + (error.message || error));
        }

        remaining--;
        if (remaining === 0) emit();
      };

      if (entry.cached) {
        settle(null, { overview: entry.cached, title: '' });
        return;
      }
      requestVariant(localeInfo, entry, credentials, settle);
    });
  }

  function overviewCacheKey(locale, key) {
    return OVERVIEW_KEY + '.' + locale.language + '-' + locale.country + '.' + key;
  }

  // `key` is `<type>/<id-or-slug>`, taken straight from the response path.
  function overviewTargetId(url) {
    const match = /\/(movies|shows)\/([^/?]+)/i.exec(String(url || ''));
    if (!match) return null;
    const type = match[1].toLowerCase() === 'movies' ? 'movie' : 'show';
    return { type: type, id: decodeURIComponent(match[2]) };
  }

  function overviewQueue(targets, url, locale) {
    const own = overviewTargetId(url);
    const queue = [];
    const seen = {};

    const push = (key, target) => {
      if (target.type !== 'movie' && target.type !== 'show') return;
      if (seen[key]) return;
      // A cached overview goes through the same `applyOverview` pass as a fresh
      // one, so it lands in the body even when no request is made.
      const cached = readOverview(locale, key);
      if (!cached && queue.length >= MAX_OVERVIEW_FETCH) return;
      seen[key] = true;
      queue.push({ key: key, target: target, cached: cached });
    };

    // The screen's own id first, then whatever else the payload carries.
    if (own) {
      for (let i = 0; i < targets.length; i++) {
        if (targets[i].type === own.type && String(targets[i].id) === own.id) {
          push(own.type + '/' + own.id, targets[i]);
          break;
        }
      }
    }
    for (let i = 0; i < targets.length; i++) {
      push(targets[i].type + '/' + targets[i].id, targets[i]);
    }

    return queue;
  }

  function readOverview(locale, key) {
    const raw = storeRead(overviewCacheKey(locale, key));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      if (Date.now() - Number(parsed.ts || 0) > CACHE_TTL_MS) return null;
      return typeof parsed.overview === 'string' ? parsed.overview : null;
    } catch (error) {
      return null;
    }
  }

  function writeOverview(locale, key, data) {
    try {
      storeWrite(
        JSON.stringify({ ts: Date.now(), title: data.title || '', overview: data.overview || '' }),
        overviewCacheKey(locale, key)
      );
    } catch (error) {
      // Cache failures only cost an extra request next time.
    }
  }

  // `key` is `<type>/<id>`; the API path wants the plural form.
  function requestVariant(locale, entry, credentials, callback) {
    const host = hostOf(String(request.url || '')) || 'api.trakt.tv';
    const plural = entry.key.indexOf('show/') === 0 ? 'shows' : 'movies';
    const id = entry.key.slice(entry.key.indexOf('/') + 1);
    const target = 'https://' + host + '/' + plural + '/' + id +
      '/translations/' + encodeURIComponent(locale.language);

    const headers = buildApiHeaders(locale, credentials);

    httpGet(target, headers, (error, status, data) => {
      if (error) {
        callback(error);
        return;
      }
      if (status !== 200) {
        callback(new Error('HTTP ' + status));
        return;
      }

      let payload;
      try {
        payload = JSON.parse(data);
      } catch (parseError) {
        callback(parseError);
        return;
      }
      if (!Array.isArray(payload) || !payload.length) {
        callback(null, null);
        return;
      }

      const tags = variantTags(target, locale);
      const ordered = reorderTranslations(payload, tags, locale);
      const chosen = ordered[0];
      callback(null, {
        title: typeof chosen.title === 'string' ? chosen.title : '',
        overview: typeof chosen.overview === 'string' ? chosen.overview : ''
      });
    });
  }

  function applyOverview(payload, key, data) {
    if (!data || !data.overview) return 0;
    // Trakt ids are globally unique, so matching `ids.trakt` is enough; the
    // type from the URL path only decides which translations endpoint to ask.
    const id = key.slice(key.indexOf('/') + 1);
    let changed = 0;

    walkPayload(payload, (node) => {
      if (!node.ids || String(node.ids.trakt) !== String(id)) return;
      if (node.overview === data.overview) return;
      node.overview = data.overview;
      changed++;
    });

    return changed;
  }

  /* ------------------------------------------------------------------ *
   * Patching
   * ------------------------------------------------------------------ */

  function applyTitles(targets, cache, payload, locale) {
    let changed = 0;
    const suffix = String(args.Suffix || args.suffix || '');
    // Diagnostic only: some screens may render `original_title` instead of
    // `title`. Turning this on overwrites both so we can tell which field the
    // UI actually reads. Off by default because it destroys the original name.
    const patchOriginal = readBoolArg(['PatchOriginalTitle', 'patchOriginalTitle'], false);
    // Diagnostic only: cards that never render `title` still render the
    // `certification` badge (the little "R" in front of year/runtime). Writing
    // the localized title there is the only way to put text on such a card
    // without touching the UI. Off by default.
    const certificationTitle = readBoolArg(['CertificationTitle', 'certificationTitle'], false);
    // Diagnostic only: stamps every string field that a poster-only card could
    // possibly render with its own name, so one screenshot tells us which field
    // the App actually draws. Off by default.
    const probe = readBoolArg(['Probe', 'probe'], false);

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const title = cache.titles[target.type][target.id];
      if (!title) continue;
      const next = suffix ? title + suffix : title;

      if (certificationTitle && hasOwn(target.object, 'certification')) {
        target.object.certification = next;
        changed++;
      }

      if (probe) {
        PROBE_FIELDS.forEach((field) => {
          if (typeof target.object[field] === 'string' || target.object[field] === null) {
            target.object[field] = field.toUpperCase();
            changed++;
          }
        });
      }

      if (next === target.object.title) continue;
      target.object.title = next;
      if (patchOriginal && typeof target.object.original_title === 'string') {
        target.object.original_title = next;
      }
      changed++;
    }

    if (!changed) return {};

    if (!readBoolArg(['Patch', 'patch'], true)) {
      console.log('[Trakt Titles] Patch=0, would localize ' + changed + ' title(s)');
      return {};
    }

    console.log(
      '[Trakt Titles] ' + locale.language + '-' + locale.country +
      (suffix ? ' suffix=' + suffix : '') +
      (patchOriginal ? ' patchOriginal' : '') +
      (certificationTitle ? ' certificationTitle' : '') +
      (probe ? ' probe' : '') +
      ' -> localized ' + changed + ' title(s)'
    );
    return { body: JSON.stringify(payload) };
  }

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */

  function isTraktApi(value) {
    return /^https:\/\/(?:api|apiz)\.trakt\.tv\//i.test(value);
  }

  function debugEnabled(url) {
    const on = readBoolArg(['Debug', 'debug'], false);
    if (!on) return false;
    // `DebugPath=191798` keeps the trace to the one title being investigated.
    const only = String(args.DebugPath || args.debugPath || '').trim();
    if (!only) return true;
    return String(url || '').indexOf(only) !== -1;
  }

  // `apiz.trakt.tv/movies/191798?extended=cloud9,full` -> `/movies/191798`
  function requestSummary(url) {
    let path = String(url || '').replace(/^https:\/\/[^/]+/i, '');
    const query = path.indexOf('?');
    if (query !== -1) path = path.slice(0, query);
    return path || '/';
  }

  // Visits every object node of a payload; used to patch `overview` in place.
  function walkPayload(node, visit, seen) {
    if (!node || typeof node !== 'object') return;
    const guard = seen || [];
    if (guard.indexOf(node) !== -1) return;
    guard.push(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) walkPayload(node[i], visit, guard);
      return;
    }

    visit(node);
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) walkPayload(node[keys[i]], visit, guard);
  }

  // Compares the titles on the wire with the ones this locale would produce, so
  // the log shows whether the endpoint is localized server-side or not.
  function localizeTitles(payload, targets) {
    const cache = readCache(resolveLocale());
    let active = 0;
    let localized = 0;
    let sample = null;

    for (let i = 0; i < targets.length; i++) {
      const title = cache.titles[targets[i].type][targets[i].id];
      const current = String(targets[i].object.title || '');
      if (current) active++;
      if (title && title !== current) {
        localized++;
        if (!sample) sample = current + ' -> ' + title;
      }
    }

    return (
      ' hasTitle=' + active +
      ' localizable=' + localized +
      (sample ? ' e.g. "' + sample + '"' : '')
    );
  }

  function isTranslationsEndpoint(value) {
    return /\/translations(?:\/|$|\?)/i.test(value);
  }

  /* ------------------------------------------------------------------ *
   * `/…/translations/{lang}` - region variant selection
   *
   * The endpoint returns every variant of one language at once, in no fixed
   * order (e.g. `{zh,tw}` before `{zh,cn}` for one movie, the other way round
   * for the next). The web app fetches the whole array and then picks
   * `country === currentRegion`, falling back to the first entry of the same
   * language. The apps do not do that, so they can land on the sibling variant.
   *
   * Rewriting the body to the array the web app would have chosen from makes
   * every plausible client-side rule agree: index 0 is the right variant, and so
   * is any "first entry of my language" or "country === region" lookup.
   * ------------------------------------------------------------------ */

  function handleTranslations(url, body) {
    const locale = resolveLocale();
    if (!locale || locale.language === 'en') return false;

    let payload;
    try {
      payload = JSON.parse(body);
    } catch (error) {
      return false;
    }
    if (!Array.isArray(payload) || !payload.length) return false;

    const tags = variantTags(url, locale);
    if (!tags.length) return false;

    const key = translationKey(url);

    // Remember every target-language variant the app happens to receive - even
    // one it asked for under a different name - keyed by item id. The detail
    // screen can then reuse it instead of spending a second request.
    const remember = (variants) => {
      if (!key) return;
      for (let i = 0; i < variants.length; i++) {
        const entry = variants[i];
        if (!entry || !entry.language) continue;
        if (normalizeTag(entry.language) !== normalizeTag(locale.language)) continue;
        writeOverview(locale, key, {
          title: entry.title || '',
          overview: entry.overview || '',
          tagline: entry.tagline || ''
        });
        return;
      }
    };

    const emit = (variants, note) => {
      const ordered = reorderTranslations(variants, tags, locale);
      const chosen = ordered[0];
      const moved = ordered.some((entry, i) => entry !== payload[i]) ||
        ordered.length !== payload.length;
      if (!moved) return false;

      if (!readBoolArg(['Patch', 'patch'], true)) {
        console.log(
          '[Trakt Titles] Patch=0, would prefer ' + describeVariant(chosen) +
          ' for /translations (' + locale.language + '-' + locale.country + ')'
        );
        return false;
      }

      console.log(
        '[Trakt Titles] translations ' + tags[0] +
        ' -> ' + describeVariant(chosen) +
        ' (' + payload.length + ' variant(s), fallback kept' + (note || '') + ')'
      );
      done({ body: JSON.stringify(ordered) });
      return true;
    };

    // Usual case after the request-phase rewrite: the body already is the
    // configured language, so only the cache needs filling.
    remember(payload);
    if (payload.some((entry) => variantMatches(entry, tags))) return emit(payload, '');

    // The app asked for a different language (a ko-KR setup still requesting
    // /translations/zh before the rewrite existed): the body has no usable
    // variant, so fetch the right one. Only when the response-side fallback is
    // enabled, otherwise the request rewrite is the intended path.
    if (!injectEnabled) return false;

    console.log(
      '[Trakt Titles] translations ' + requestedTranslationLanguage(url) +
      ' requested by the app, ' + locale.language + '-' + locale.country +
      ' configured - fetching the matching resource'
    );
    requestTranslationsFor(url, locale, (error, variants) => {
      if (error) {
        console.log('[Trakt Titles] translations fetch failed: ' + (error.message || error));
      }
      if (!variants || !variants.length) {
        done({});
        return;
      }
      remember(variants);
      const merged = payload.concat(variants);
      if (!emit(merged, ', target-language variant injected')) {
        done({ body: JSON.stringify(reorderTranslations(merged, tags, locale)) });
      }
    });
    return true;
  }

  // Rewrites `/…/translations/{anything}` to the configured language. Returns
  // without calling `$done` for every other request so the normal response
  // handling still runs.
  function rewriteTranslationRequest(url) {
    if (!isTraktApi(url) || !isTranslationsEndpoint(url)) {
      done({});
      return;
    }

    const locale = resolveLocale();
    const requested = requestedTranslationLanguage(url);
    if (!locale || locale.language === 'en' || !requested) {
      done({});
      return;
    }
    if (requested === normalizeTag(locale.language)) {
      done({});
      return;
    }

    const next = url.replace(
      /(\/translations\/)[a-z0-9-]{2,12}/i,
      '$1' + encodeURIComponent(locale.language)
    );
    if (next === url) {
      done({});
      return;
    }

    const headers = Object.assign({}, request.headers || {});
    const acceptLanguage = localeAcceptLanguage(locale);
    Object.keys(headers).forEach((key) => {
      if (key.toLowerCase() === 'accept-language') delete headers[key];
    });
    headers['Accept-Language'] = acceptLanguage;

    console.log(
      '[Trakt Titles] request /translations/' + requested + ' -> /translations/' +
      locale.language + ' (Accept-Language: ' + acceptLanguage + ')'
    );
    if (typeof $task !== 'undefined' && typeof $httpClient === 'undefined') {
      done({ path: next.replace(/^https:\/\/[^/]+/i, ''), headers: headers });
    } else {
      done({ url: next, headers: headers });
    }
  }

  // `/shows/102311/translations/zh` -> `zh`
  function requestedTranslationLanguage(url) {
    const match = /\/translations\/([a-z0-9-]{2,12})/i.exec(String(url || ''));
    return match ? normalizeTag(match[1]) : null;
  }

  // `/shows/102311/translations/zh` -> `shows/102311`
  function translationKey(url) {
    const match = /\/(movies|shows)\/([^/?]+)\/translations\//i.exec(String(url || ''));
    if (!match) return null;
    return (match[1].toLowerCase() === 'movies' ? 'movie/' : 'show/') + decodeURIComponent(match[2]);
  }

  function requestTranslationsFor(url, locale, callback) {
    const key = translationKey(url);
    if (!key) {
      callback(new Error('cannot resolve id from ' + requestSummary(url)));
      return;
    }

    const credentials = resolveCredentials();
    if (!credentials) {
      callback(new Error('missing credentials'));
      return;
    }

    requestVariant(locale, { key: key }, credentials, (error, data) => {
      if (error) {
        callback(error);
        return;
      }
      if (!data || !data.title) {
        callback(null, []);
        return;
      }
      callback(null, [
        {
          title: data.title,
          overview: data.overview || null,
          tagline: null,
          language: locale.language,
          country: locale.country.toLowerCase()
        }
      ]);
    });
  }

  // The language people ask for plus the variants that live next to it in the
  // same script: `zh-CN` must also catch a body keyed `zh-Hans` or `zh-CN-x`.
  function variantTags(url, locale) {
    const wanted = locale.language + '-' + locale.country;
    const tags = [wanted];
    if (locale.language === 'zh') {
      if (locale.country === 'CN') tags.push('zh-Hans');
      if (locale.country === 'TW') tags.push('zh-Hant');
    }

    // Honour a variant written in the path: /translations/zh-CN.
    const match = /\/translations\/([a-z0-9-]{2,12})/i.exec(url);
    const pathTag = match ? match[1].toLowerCase() : '';
    if (pathTag && pathTag.indexOf(locale.language) === 0) tags.push(pathTag);

    return tags;
  }

  function normalizeTag(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/_/g, '-');
  }

  function variantMatches(entry, tags) {
    const tag = normalizeTag(entry && entry.language) +
      (entry && entry.country ? '-' + normalizeTag(entry.country) : '');
    for (let i = 0; i < tags.length; i++) {
      if (tag === normalizeTag(tags[i])) return true;
    }
    return false;
  }

  function reorderTranslations(payload, tags, locale) {
    const wantedLanguage = normalizeTag(locale.language);
    const first = [];
    const sameLanguage = [];
    const rest = [];

    for (let i = 0; i < payload.length; i++) {
      const entry = payload[i];
      if (variantMatches(entry, tags)) first.push(entry);
      else if (normalizeTag(entry && entry.language) === wantedLanguage) sameLanguage.push(entry);
      else rest.push(entry);
    }

    return first.concat(sameLanguage, rest);
  }

  function describeVariant(entry) {
    if (!entry) return 'nothing';
    const tag = normalizeTag(entry.language) +
      (entry.country ? '-' + normalizeTag(entry.country) : '');
    return tag + (entry.title ? ' "' + entry.title + '"' : '');
  }

  function hostOf(value) {
    const match = /^https:\/\/([^/]+)\//i.exec(value);
    return match ? match[1] : null;
  }

  // Prints the arguments that actually reached the script, so a proxy tool that
  // never expanded `[{Locale}]` is visible in the log instead of looking like a
  // silent no-op.
  function summarizeArguments() {
    const keys = Object.keys(args);
    if (!keys.length) return '(empty)';
    return keys
      .slice(0, 8)
      .map((key) => key + '=' + String(args[key]))
      .join('&');
  }

  function readArg(keys) {
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (hasOwn(args, k) && args[k] !== undefined && args[k] !== null && String(args[k]).trim() !== '') {
        return args[k];
      }
    }
    return undefined;
  }

  function readBoolArg(keys, defaultValue) {
    const value = readArg(keys);
    if (value === undefined) return defaultValue;
    if (typeof value === 'boolean') return value;
    const text = String(value).trim().toLowerCase();
    if (text === '1' || text === 'true' || text === 'yes' || text === 'on') return true;
    if (text === '0' || text === 'false' || text === 'no' || text === 'off') return false;
    return defaultValue;
  }

  function isUnexpandedTemplate(value) {
    return typeof value === 'string' && /[{}%$#]/.test(value);
  }

  function mergeStoreFallback(result) {
    // Fallback for tools without inline argument slots (e.g. Quantumult X via BoxJS)
    // or when a template placeholder like `{{{Locale}}}` was not expanded.
    const mapping = [
      ['Locale', 'trakt_titles_locale'],
      ['Overview', 'trakt_titles_overview'],
      ['Variants', 'trakt_titles_variants'],
      ['InjectTranslations', 'trakt_titles_inject'],
      ['Debug', 'trakt_titles_debug']
    ];
    for (let i = 0; i < mapping.length; i++) {
      const argKey = mapping[i][0];
      const lowerKey = argKey.charAt(0).toLowerCase() + argKey.slice(1);
      const current = hasOwn(result, argKey) ? result[argKey] : result[lowerKey];
      const missing = current === undefined || current === null || String(current).trim() === '' ||
        isUnexpandedTemplate(current);
      if (!missing) continue;
      const stored = storeRead(mapping[i][1]);
      if (stored !== null && stored !== undefined && String(stored).trim() !== '') {
        result[argKey] = String(stored).trim();
      }
    }
    return result;
  }

  function parseArguments() {
    const raw = typeof $argument === 'object' && $argument !== null
      ? $argument
      : String(typeof $argument === 'string' ? $argument : '');
    if (typeof raw === 'object') return mergeStoreFallback(Object.assign({}, raw));

    // Loon 3.5 (.lpx) passes plugin arguments as an object `{${Locale}, ${Overview}}`;
    // Surge / Shadowrocket / Egern pass query strings or bare values.
    const text = raw.trim();
    if (text.charAt(0) === '{') {
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') return mergeStoreFallback(parsed);
      } catch (error) {
        // not JSON, fall through to the key=value parser
      }
    }

    const result = {};
    const assign = (key, value) => {
      const k = String(key || '').trim();
      if (!k) return;
      result[k] = String(value == null ? '' : value).trim();
    };

    text.split(/[&,;]/).forEach((part) => {
      const trimmed = part.trim();
      if (!trimmed) return;
      if (trimmed.indexOf('=') === -1) {
        // Bare value: `argument=auto`, `argument=zh-CN`.
        const bare = trimmed.replace(/^\[|\]$/g, '').trim();
        if (/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})?$/i.test(bare)) result.Locale = bare;
        return;
      }
      const pair = trimmed.split('=');
      assign(pair[0], pair.slice(1).join('='));
    });
    return mergeStoreFallback(result);
  }

  // Safeties: never leave the app hanging if the bulk request never settles.
  try {
    setTimeout(() => done({}), REQUEST_TIMEOUT_MS + 2000);
  } catch (error) {
    // No timer support: the HTTP client timeout still applies.
  }
})();
