/* SkillLink places: a small gazetteer plus misspelling helpers.
   Loaded by the server (require) and by the page (<script src="/places.js">, exposes window.SkillPlaces).

   - PLACES   cities with their country and centre point. Used for the demo provider locations (SEED) and for correcting a
              misspelled city ("Davo City" -> "Davao City") before a meeting place is sent to the map.
   - variants(text)  the address queries worth trying, most detailed first (noise such as "Purok 3" or "Unit 4B" removed).
   - suggest(text)   "did you mean" corrections for the city / country part of a typed address.
   Street-level typos cannot be repaired without a fuzzy geocoder, so those fall back to variants() (less detail) plus
   the pin the person can place by hand. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SkillPlaces = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // [name, country, lat, lng, seed?]  seed = used when demo locations are generated for providers
  const RAW = [
    ['Paris', 'France', 48.8566, 2.3522, 1], ['London', 'United Kingdom', 51.5074, -0.1278, 1], ['Tokyo', 'Japan', 35.6762, 139.6503, 1],
    ['Sydney', 'Australia', -33.8688, 151.2093, 1], ['New York', 'United States', 40.7128, -74.006, 1], ['Los Angeles', 'United States', 34.0522, -118.2437, 1],
    ['Toronto', 'Canada', 43.6532, -79.3832, 1], ['Mexico City', 'Mexico', 19.4326, -99.1332, 1], ['Sao Paulo', 'Brazil', -23.5505, -46.6333, 1],
    ['Buenos Aires', 'Argentina', -34.6037, -58.3816, 1], ['Lima', 'Peru', -12.0464, -77.0428, 1], ['Cape Town', 'South Africa', -33.9249, 18.4241, 1],
    ['Nairobi', 'Kenya', -1.2921, 36.8219, 1], ['Cairo', 'Egypt', 30.0444, 31.2357, 1], ['Lagos', 'Nigeria', 6.5244, 3.3792, 1],
    ['Dubai', 'United Arab Emirates', 25.2048, 55.2708, 1], ['Istanbul', 'Turkey', 41.0082, 28.9784, 1], ['Mumbai', 'India', 19.076, 72.8777, 1],
    ['Bangkok', 'Thailand', 13.7563, 100.5018, 1], ['Singapore', 'Singapore', 1.3521, 103.8198, 1], ['Seoul', 'South Korea', 37.5665, 126.978, 1],
    ['Jakarta', 'Indonesia', -6.2088, 106.8456, 1], ['Auckland', 'New Zealand', -36.8509, 174.7645, 1], ['Berlin', 'Germany', 52.52, 13.405, 1],
    ['Madrid', 'Spain', 40.4168, -3.7038, 1], ['Rome', 'Italy', 41.9028, 12.4964, 1], ['Reykjavik', 'Iceland', 64.1466, -21.9426, 1],
    ['Oslo', 'Norway', 59.9139, 10.7522, 1], ['Vancouver', 'Canada', 49.2827, -123.1207, 1], ['Santiago', 'Chile', -33.4489, -70.6693, 1],
    ['Bogota', 'Colombia', 4.711, -74.0721, 1], ['Casablanca', 'Morocco', 33.5731, -7.5898, 1], ['Addis Ababa', 'Ethiopia', 9.03, 38.74, 1],
    ['Hanoi', 'Vietnam', 21.0285, 105.8542, 1], ['Kuala Lumpur', 'Malaysia', 3.139, 101.6869, 1], ['Karachi', 'Pakistan', 24.8607, 67.0011, 1],
    ['Honolulu', 'United States', 21.3069, -157.8583, 1], ['Lisbon', 'Portugal', 38.7223, -9.1393, 1], ['Amsterdam', 'Netherlands', 52.3676, 4.9041, 1],
    ['Athens', 'Greece', 37.9838, 23.7275, 1], ['Anchorage', 'United States', 61.2181, -149.9003, 1], ['Johannesburg', 'South Africa', -26.2041, 28.0473, 1],
    ['Accra', 'Ghana', 5.6037, -0.187, 1], ['Dhaka', 'Bangladesh', 23.8103, 90.4125, 1], ['Hong Kong', 'Hong Kong', 22.3193, 114.1694, 1],
    ['Taipei', 'Taiwan', 25.033, 121.5654, 1], ['Melbourne', 'Australia', -37.8136, 144.9631, 1], ['Chicago', 'United States', 41.8781, -87.6298, 1],
    ['Havana', 'Cuba', 23.1136, -82.3666, 1], ['Quito', 'Ecuador', -0.1807, -78.4678, 1], ['Kathmandu', 'Nepal', 27.7172, 85.324, 1],
    ['Colombo', 'Sri Lanka', 6.9271, 79.8612, 1], ['Perth', 'Australia', -31.9505, 115.8605, 1], ['Stockholm', 'Sweden', 59.3293, 18.0686, 1],
    ['Vienna', 'Austria', 48.2082, 16.3738, 1], ['Warsaw', 'Poland', 52.2297, 21.0122, 1], ['Tunis', 'Tunisia', 36.8065, 10.1815, 1],
    // The Philippines (a few are also used as demo locations)
    ['Manila', 'Philippines', 14.5995, 120.9842, 1], ['Davao City', 'Philippines', 7.0731, 125.6128, 1], ['Cebu City', 'Philippines', 10.3157, 123.8854, 1],
    ['Cagayan de Oro', 'Philippines', 8.4542, 124.6319, 1], ['Iligan', 'Philippines', 8.228, 124.2452, 1], ['Baguio', 'Philippines', 16.4023, 120.596, 1],
    ['Quezon City', 'Philippines', 14.676, 121.0437], ['Zamboanga City', 'Philippines', 6.9214, 122.079], ['General Santos', 'Philippines', 6.1164, 125.1716],
    ['Butuan', 'Philippines', 8.9475, 125.5406], ['Iloilo City', 'Philippines', 10.7202, 122.5621], ['Bacolod', 'Philippines', 10.6713, 122.9511],
    ['Tacloban', 'Philippines', 11.2543, 125.0], ['Puerto Princesa', 'Philippines', 9.7392, 118.7353], ['Dumaguete', 'Philippines', 9.3068, 123.3054],
    ['Tagum', 'Philippines', 7.4478, 125.8078], ['Digos', 'Philippines', 6.7496, 125.3572], ['Mati', 'Philippines', 6.9549, 126.2168],
    ['Kidapawan', 'Philippines', 7.0083, 125.0894], ['Cotabato City', 'Philippines', 7.2236, 124.2464], ['Ozamiz', 'Philippines', 8.1481, 123.8444],
    ['Pagadian', 'Philippines', 7.8257, 123.437], ['Malaybalay', 'Philippines', 8.1575, 125.1278], ['Surigao City', 'Philippines', 9.784, 125.4886],
    ['Marawi', 'Philippines', 8.0013, 124.2928], ['Tagbilaran', 'Philippines', 9.6477, 123.8556], ['Lapu-Lapu', 'Philippines', 10.3103, 123.9494],
    ['Angeles', 'Philippines', 15.145, 120.5887], ['Naga', 'Philippines', 13.6218, 123.1948], ['Legazpi', 'Philippines', 13.1391, 123.7438],
    ['Laoag', 'Philippines', 18.1978, 120.5936], ['Tuguegarao', 'Philippines', 17.6132, 121.727], ['Batangas City', 'Philippines', 13.7565, 121.0583],
    ['Lucena', 'Philippines', 13.9373, 121.617], ['Makati', 'Philippines', 14.5547, 121.0244], ['Mandaue', 'Philippines', 10.3236, 123.9223]
  ];
  const PLACES = RAW.map(([name, country, lat, lng, seed]) => ({ name, country, lat, lng, seed: !!seed }));
  const COUNTRIES = ['Philippines', 'France', 'United Kingdom', 'Japan', 'Australia', 'United States', 'Canada', 'Mexico', 'Brazil', 'Argentina', 'Peru',
    'South Africa', 'Kenya', 'Egypt', 'Nigeria', 'United Arab Emirates', 'Turkey', 'India', 'Thailand', 'Singapore', 'South Korea', 'Indonesia',
    'New Zealand', 'Germany', 'Spain', 'Italy', 'Iceland', 'Norway', 'Chile', 'Colombia', 'Morocco', 'Ethiopia', 'Vietnam', 'Malaysia', 'Pakistan',
    'Portugal', 'Netherlands', 'Greece', 'Ghana', 'Bangladesh', 'China', 'Taiwan', 'Cuba', 'Ecuador', 'Nepal', 'Sri Lanka', 'Sweden', 'Austria',
    'Poland', 'Tunisia'];
  const NAMES = [...PLACES.map(p => ({ name: p.name, place: p })), ...COUNTRIES.map(name => ({ name, place: null }))];

  /** lower case, no accents, letters and digits only, single spaces */
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  /** edit distance where swapping two neighbouring letters counts as one mistake ("Mnaila") */
  function distance(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    const d = Array.from({ length: m + 1 }, (_, i) => { const r = new Array(n + 1).fill(0); r[0] = i; return r; });
    for (let j = 0; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[m][n];
  }

  /** Exact (spelling-insensitive) lookup of a gazetteer city, or null. */
  function lookup(name) {
    const n = norm(name);
    return n ? PLACES.find(p => norm(p.name) === n) || null : null;
  }

  /** The closest known name for a piece of text, or null when nothing is close enough (or the text is already right). */
  function closest(words) {
    const n = norm(words);
    if (n.length < 4 || /\d/.test(n)) return null;
    let best = null;
    for (const c of NAMES) {
      const cn = norm(c.name);
      if (Math.abs(cn.length - n.length) > 3) continue;
      const d = distance(n, cn);
      if (d === 0) return null;                                   // already spelled correctly
      const limit = n.length >= 8 ? 3 : n.length >= 5 ? 2 : 1;
      if (d > limit) continue;
      if (n[0] !== cn[0] && d > 1) continue;                      // a wrong first letter is rare: demand a closer match
      const score = 1 - d / Math.max(n.length, cn.length);
      if (!best || score > best.score || (score === best.score && c.place && !best.place)) best = { name: c.name, place: c.place, score };
    }
    return best;
  }

  const GENERIC = ['city', 'province', 'barangay', 'street', 'avenue', 'road', 'boulevard'];
  /** "Citty" -> "City": one slip in a common address word. Only words that are not already right are touched. */
  function fixWord(w) {
    const n = norm(w);
    if (n.length < 4 || GENERIC.includes(n)) return w;
    const hit = GENERIC.find(g => distance(n, g) === 1 && n[0] === g[0]);
    return hit ? hit[0].toUpperCase() + hit.slice(1) : w;
  }

  /** "Did you mean" corrections for a typed address. The city / country part is checked word group by word group.
   *  Returns [{ from, to, pairs, text, place, score }] best first (pairs = [[typed, corrected], ...]); text is the whole address with the correction applied.
   *  When several parts are misspelled, the first suggestion fixes all of them at once. */
  function suggest(text, max = 3) {
    const segs = String(text || '').split(',').map(s => s.trim());
    const fixes = [];                                                     // { i, fixed, from, to, place, score }
    segs.forEach((seg, i) => {
      const original = seg.split(/\s+/).filter(Boolean);
      if (!original.length) return;
      const words = original.map(fixWord), generic = words.some((w, k) => w !== original[k]);
      let found = null;
      for (let n = Math.min(3, words.length); n >= 1 && !found; n--) {
        const gram = words.slice(words.length - n).join(' '), hit = closest(gram);
        // from = the words exactly as they were typed (so the fix can be applied to the text), to = the corrected words
        if (hit) found = { fixed: [...words.slice(0, words.length - n), hit.name].join(' '), from: original.slice(original.length - n).join(' '), to: hit.name, place: hit.place, score: hit.score };
      }
      if (found) fixes.push({ i, ...found });
      else if (generic) fixes.push({ i, fixed: words.join(' '), from: original.join(' '), to: words.join(' '), place: null, score: 0.9 });
    });
    const apply = list => { const copy = segs.slice(); list.forEach(f => { copy[f.i] = f.fixed; }); return copy.filter(Boolean).join(', '); };
    const out = fixes.map(f => ({ from: f.from, to: f.to, pairs: [[f.from, f.to]], text: apply([f]), place: f.place, score: f.score }));
    if (fixes.length > 1) {
      const place = (fixes.find(f => f.place) || {}).place || null;
      out.push({ from: fixes.map(f => f.from).join(', '), to: fixes.map(f => f.to).join(', '), pairs: fixes.map(f => [f.from, f.to]), text: apply(fixes), place, score: 2 });
    }
    out.sort((a, b) => b.score - a.score);
    return out.filter((s, i) => out.findIndex(o => o.text === s.text) === i).slice(0, max);
  }

  /** "Brgy" -> "Barangay"; lines such as "Purok 3", "Unit 4B", "Blk 2 Lot 5" only confuse a map search. */
  const NOISE = /^(purok|prk|blk|block|lot|unit|room|rm|floor|fl|bldg|building|phase|ph|house|hse|apt|apartment|suite|ste|#)\b/i;
  function clean(text) {
    return String(text || '').replace(/[;|]+/g, ',').replace(/\bbrgy\.?|\bbrg\.?(?=\s)/gi, 'Barangay').replace(/\s+/g, ' ')
      .split(',').map(s => s.trim()).filter(Boolean).join(', ');
  }

  /** The searches to try for an address, most detailed first, never more than four. */
  function variants(text) {
    const full = clean(text);
    if (full.length < 3) return [];
    const segs = full.split(',').map(s => s.trim()).filter(Boolean);
    const quiet = segs.filter(s => !NOISE.test(s));
    const list = [full, quiet.join(', ')];
    if (segs.length >= 3) list.push(quiet.slice(1).join(', '), segs.slice(-2).join(', '));
    else if (segs.length === 2) list.push(segs[1]);
    return list.filter((t, i, all) => t.length >= 3 && all.indexOf(t) === i).slice(0, 4);
  }

  /** Cities used when demo provider locations are generated, in a fixed order that looks random on a map. */
  const hash = str => { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
  const SEED = PLACES.filter(p => p.seed).sort((a, b) => hash(norm(a.name)) - hash(norm(b.name)));

  return { PLACES, COUNTRIES, SEED, norm, distance, lookup, closest, suggest, clean, variants };
});
