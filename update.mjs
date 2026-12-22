// Builds movies.json from TMDB (availability by JustWatch). Run by GitHub Actions.
import { writeFileSync } from 'node:fs';
const { TMDB_KEY, OMDB_KEY } = process.env;
if (!TMDB_KEY) throw new Error('Missing TMDB_KEY secret');
const APPS = { 'Pluto TV': /^pluto tv$/i, Tubi: /^tubi( tv)?$/i, Roku: /^(the )?roku channel$/i, Fandango: /fandango.*free/i, YouTube: /^youtube free$/i };
const clean = t => String(t || '').replace(/[<>]/g, '').replace(/"/g, '”');
const tmdb = async (path, params = {}) => {
  const res = await fetch(`https://api.themoviedb.org/3${path}?${new URLSearchParams({ ...params, api_key: TMDB_KEY })}`);
  if (!res.ok) throw new Error(`TMDB error ${res.status}`);
  return res.json();
};

async function details(id, service) {
  const d = await tmdb(`/movie/${id}`, { append_to_response: 'release_dates' });
  const us = d.release_dates?.results.find(r => r.iso_3166_1 === 'US');
  let score = '—';
  if (OMDB_KEY && d.imdb_id) {
    try {
      const o = await (await fetch(`https://www.omdbapi.com/?i=${d.imdb_id}&apikey=${OMDB_KEY}`)).json();
      const rt = o.Ratings?.find(r => r.Source === 'Rotten Tomatoes');
      if (rt) score = parseInt(rt.Value, 10);
    } catch {}
  }
  return {
    title: clean(d.title), year: Number((d.release_date || '').slice(0, 4)),
    rating: clean(us?.release_dates.find(x => x.certification)?.certification || 'NR'),
    runtime: d.runtime ? `${Math.floor(d.runtime / 60)}h ${String(d.runtime % 60).padStart(2, '0')}m` : 'N/A',
    tomatometer: score, service, synopsis: clean(d.overview), emoji: '🎬',
    poster: d.poster_path ? `https://image.tmdb.org/t/p/w500${d.poster_path}` : '',
    watchUrl: `https://www.themoviedb.org/movie/${id}/watch?locale=US`, colors: ['#1d4ed8', '#7c3aed']
  };
}

const providers = (await tmdb('/watch/providers/movie', { watch_region: 'US' })).results;
const family = { certification_country: 'US', 'certification.lte': 'PG' };
const categories = {
  family: [{ ...family, with_genres: '16,10751' }, { ...family, with_genres: '10751' }],
  comedy: [{ with_genres: '35' }],
  drama: [{ with_genres: '18' }]
};
const db = {};
for (const [category, queries] of Object.entries(categories)) {
  db[category] = [];
  for (const [app, pattern] of Object.entries(APPS)) {
    const provider = providers.find(p => pattern.test(p.provider_name));
    if (!provider) { console.warn(`No provider match for ${app}`); continue; }
    const ids = new Set();
    for (const q of queries) {
      if (ids.size >= 10) break;
      const page = await tmdb('/discover/movie', { watch_region: 'US', with_watch_providers: provider.provider_id, with_watch_monetization_types: 'free|ads', sort_by: 'popularity.desc', include_adult: false, 'vote_count.gte': 50, ...q });
      for (const m of page.results) if (ids.size < 10) ids.add(m.id);
    }
    console.log(category, app, ids.size);
    for (const id of ids) db[category].push(await details(id, app));
  }
}
const date = new Date().toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'America/Los_Angeles' });
writeFileSync('movies.json', JSON.stringify({ date, db }));
