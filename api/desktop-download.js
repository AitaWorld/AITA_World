// Постійні посилання на ОСТАННЮ версію десктопа Aita — tsk_4DkQjDf1fCsVmFzG.
//
//   /download/mac                 → .dmg (Apple Silicon + Intel)
//   /download/windows             → .exe (x64)
//   /download/windows-arm64       → .exe (ARM, Snapdragon)
//   /download/<os>/beta           → новіша з beta і stable
//
// Сайт не знає номерів версій: функція читає дескриптор electron-updater (`latest-mac.yml` / `latest.yml`) з тієї ж
// стрічки, з якої оновлюється сам застосунок (downloads.aita.world, R2 через Worker, runbook
// docs/runbooks/desktop-release.md §5 у aita-platform), і робить 302 на інсталятор. Новий реліз — посилання на сайті
// ті самі. Дескриптор вивантажується ОСТАННІМ, тож файл, на який він вказує, вже лежить у бакеті.

const FEED = 'https://downloads.aita.world';

const TARGETS = {
    mac: { dir: 'mac/universal', descriptor: 'latest-mac.yml', ext: '.dmg' },
    // Одна збірка Windows дає два інсталятори (x64 і arm64), і дескриптор може називати обидва — беремо свій.
    windows: { dir: 'win/x64', descriptor: 'latest.yml', ext: '.exe', arch: 'x64' },
    'windows-arm64': { dir: 'win/arm64', descriptor: 'latest.yml', ext: '.exe', arch: 'arm64' },
};

const ALIASES = {
    macos: 'mac',
    win: 'windows',
    'win-x64': 'windows',
    'windows-x64': 'windows',
    'win-arm64': 'windows-arm64',
};

// Ім'я файлу з дескриптора йде в Location — лише безпечні символи, без шляхів.
const SAFE_FILE = /^[A-Za-z0-9._-]+$/;

function parseDescriptor(yml, ext, arch) {
    const version = (/^version:\s*['"]?([^'"\s]+)/m.exec(yml) || [])[1];
    const urls = [...yml.matchAll(/^\s*-\s*url:\s*['"]?([^'"\s]+)/gm)].map((m) => m[1]);
    const path = (/^path:\s*['"]?([^'"\s]+)/m.exec(yml) || [])[1];
    const candidates = [...urls, path].filter((u) => u && u.endsWith(ext));
    const file = (arch && candidates.find((u) => u.includes(`-${arch}${ext}`))) || (arch ? undefined : candidates[0]);
    if (!version || !file || !SAFE_FILE.test(file)) return null;
    return { version, file };
}

function compareVersions(a, b) {
    const pa = String(a).split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
    const pb = String(b).split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
}

async function latest(channel, target, fetchImpl) {
    const res = await fetchImpl(`${FEED}/${channel}/${target.dir}/${target.descriptor}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const parsed = parseDescriptor(await res.text(), target.ext, target.arch);
    if (!parsed) return null;
    return { version: parsed.version, url: `${FEED}/${channel}/${target.dir}/${parsed.file}` };
}

/** → { version, url } або null, якщо для цієї ОС ще нічого не опубліковано. */
async function resolve(os, channel, fetchImpl = fetch) {
    const target = TARGETS[ALIASES[os] || os];
    if (!target) return undefined;
    const stable = await latest('stable', target, fetchImpl);
    if (channel !== 'beta') return stable;
    const beta = await latest('beta', target, fetchImpl);
    if (beta && (!stable || compareVersions(beta.version, stable.version) > 0)) return beta;
    return stable;
}

function page(res, status, title, text) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    res.end(
        `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>` +
            `<body style="font-family:-apple-system,'Segoe UI',sans-serif;max-width:560px;margin:15vh auto;padding:0 20px;color:#111">` +
            `<h1 style="font-size:24px">${title}</h1><p>${text}</p><p><a href="/uk/download">aita.world/download</a></p></body></html>`,
    );
}

async function handler(req, res) {
    const q = req.query || {};
    const os = String(q.os || '').toLowerCase();
    const channel = q.channel === 'beta' ? 'beta' : 'stable';
    let found;
    try {
        found = await resolve(os, channel);
    } catch {
        return page(res, 503, 'Сервер завантажень недоступний', 'Спробуйте ще раз за хвилину. / Please try again in a minute.');
    }
    if (found === undefined) return page(res, 404, 'Невідома платформа', 'Unknown platform.');
    if (!found) {
        return page(
            res,
            404,
            'Ця версія ще не опублікована',
            'Збірка для цієї платформи з’явиться найближчим часом. / This build is not published yet.',
        );
    }
    res.statusCode = 302;
    res.setHeader('Location', found.url);
    res.setHeader('X-Aita-Desktop-Version', found.version);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
    res.end();
}

module.exports = handler;
module.exports.resolve = resolve;
module.exports.parseDescriptor = parseDescriptor;
module.exports.compareVersions = compareVersions;
