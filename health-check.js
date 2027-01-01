const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const crypto = require('crypto');

const HTTP_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    'Accept': 'application/json, text/html, */*'
};

const REQUEST_TIMEOUT_MS = 9000;

function httpRequest(urlStr, options = {}) {
    return new Promise((resolve, reject) => {
        let parsed;
        try {
            parsed = new URL(urlStr);
        } catch (e) {
            return reject(e);
        }
        const lib = parsed.protocol === 'http:' ? http : https;
        const reqOpts = {
            method: options.method || 'GET',
            headers: { ...HTTP_HEADERS, ...(options.headers || {}) },
            timeout: options.timeout || REQUEST_TIMEOUT_MS,
            rejectUnauthorized: false
        };

        const req = lib.request(parsed, reqOpts, (res) => {
            if (
                options.followRedirects !== false &&
                res.statusCode >= 300 &&
                res.statusCode < 400 &&
                res.headers.location
            ) {
                const depth = options._depth || 0;
                if (depth < 4) {
                    const nextUrl = new URL(res.headers.location, parsed).toString();
                    res.resume();
                    return httpRequest(nextUrl, { ...options, _depth: depth + 1 })
                        .then(resolve)
                        .catch(reject);
                }
            }
            const chunks = [];
            let total = 0;
            const maxBytes = options.maxBytes || 262144;
            res.on('data', (chunk) => {
                if (total < maxBytes) {
                    chunks.push(chunk);
                    total += chunk.length;
                }
            });
            res.on('end', () => {
                resolve({
                    status: res.statusCode,
                    headers: res.headers,
                    url: parsed.toString(),
                    body: Buffer.concat(chunks).toString('utf8')
                });
            });
        });

        req.on('timeout', () => {
            req.destroy(new Error('TIMEOUT'));
        });
        req.on('error', reject);

        if (options.body) {
            req.write(options.body);
        }
        req.end();
    });
}

// ---------- Castle TV AES helpers ----------
function castleDeriveKey(b64Key) {
    const raw = Buffer.from(b64Key, 'base64');
    return Buffer.concat([raw, Buffer.from('T!BgJB', 'utf8')]).subarray(0, 16);
}

function castleDecrypt(encB64, keyBuf) {
    const ct = Buffer.from(encB64.trim(), 'base64');
    const decipher = crypto.createDecipheriv('aes-128-cbc', keyBuf, keyBuf);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    return pt.toString('utf8');
}

function castleEncryptReport(jsonStr) {
    const key = Buffer.from('hecQmcWkufMbEsBf', 'utf8');
    const cipher = crypto.createCipheriv('aes-128-cbc', key, key);
    return Buffer.concat([cipher.update(jsonStr, 'utf8'), cipher.final()]).toString('base64');
}

function parseJsonPreserveLongIds(str) {
    const safe = str.replace(/"(id|redirectId|movieId|episodeId)":\s*(\d{15,})/g, '"$1":"$2"');
    return JSON.parse(safe);
}

async function fetchCastleSampleMovie(keyBuf) {
    const homeRes = await httpRequest(
        'https://api.hlowb.com/film-api/v0.1/category/home?channel=IndiaA&clientType=1&clientType=1&lang=en-US&locationId=1001&mode=1&packageName=com.external.castle&page=1&size=10',
        { headers: { 'User-Agent': 'okhttp/4.9.3' } }
    );
    const home = parseJsonPreserveLongIds(castleDecrypt(homeRes.body, keyBuf));
    const candidates = [];
    for (const row of (home.data && home.data.rows) || []) {
        for (const item of row.contents || []) {
            if (item.redirectId && !candidates.includes(String(item.redirectId))) {
                candidates.push(String(item.redirectId));
                if (candidates.length >= 8) break;
            }
        }
        if (candidates.length >= 8) break;
    }
    if (candidates.length === 0) throw new Error('No movie found in Castle home');

    for (const movieId of candidates) {
        try {
            const mdRes = await httpRequest(
                `https://api.hlowb.com/film-api/v1.9.9/movie?channel=IndiaA&clientType=1&clientType=1&lang=en-US&movieId=${movieId}&packageName=com.external.castle`,
                { headers: { 'User-Agent': 'okhttp/4.9.3' } }
            );
            const md = parseJsonPreserveLongIds(castleDecrypt(mdRes.body, keyBuf));
            const ep = ((md.data && md.data.episodes) || [])[0];
            if (ep && ep.id) {
                const langId = ((ep.tracks || [])[0] || {}).languageId || null;
                return { movieId, episodeId: String(ep.id), languageId: langId };
            }
        } catch (_) {}
    }
    throw new Error('No playable episode found across Castle sample movies');
}

// ---------- Targeted Live Source Probes ----------
async function probeCastleFlixVerse() {
    const BASE = 'https://api.hlowb.com';
    const skRes = await httpRequest(`${BASE}/v0.1/system/getSecurityKey/1?channel=IndiaA&clientType=1&lang=en-US`, {
        headers: { 'User-Agent': 'okhttp/4.9.3' }
    });
    const sk = JSON.parse(skRes.body).data;
    const keyBuf = castleDeriveKey(sk);
    const sample = await fetchCastleSampleMovie(keyBuf);

    const deviceId = crypto.randomUUID();
    const transientGuid = crypto.randomUUID();
    const makeHeaders = (guid) => ({
        'User-Agent': 'okhttp/4.9.3',
        'Content-Type': 'application/json; charset=utf-8',
        'version': '2.1.5',
        'versionCode': '166',
        'clientType': '1',
        'deviceId': deviceId,
        'guid': guid,
        'channel': 'IndiaA',
        'timestamp': String(Date.now()),
        'nonce': crypto.randomUUID().replace(/-/g, '')
    });

    const report = {
        apkChannel: 'IndiaA',
        apkPackageName: 'com.external.castle',
        apkSignSha1sn: 'ED0955EB04E67A1D9F3305B95454FED485261475',
        apkVersionCode: '166',
        apkVersionName: '2.1.5',
        cid: '',
        customDeviceId: deviceId,
        deviceBrand: 'google',
        deviceName: 'Pixel 7',
        deviceType: '1',
        guid: transientGuid,
        localeIso3Country: 'IND',
        localeIso3Language: 'eng',
        mockLocation: false,
        networkCountryIso: 'in',
        networkMcc: '405',
        networkOperatorCode: '405870',
        networkOperatorName: 'Airtel',
        osName: 'Android',
        osVersion: '13',
        proxy: false,
        root: false,
        simCountryIso: 'in',
        simOperatorName: 'Airtel',
        simulator: false,
        timeZoneId: 'Asia/Kolkata',
        usbDebug: false,
        vpn: false
    };

    const regRes = await httpRequest(
        `${BASE}/share-init/v1.8.7/init/ainit?clientType=1&packageName=com.external.castle&channel=IndiaA&lang=en-US`,
        {
            method: 'POST',
            headers: makeHeaders(transientGuid),
            body: JSON.stringify({ val: castleEncryptReport(JSON.stringify(report)) })
        }
    );
    let regEnc = regRes.body;
    try {
        const parsed = JSON.parse(regRes.body);
        if (parsed && parsed.data) regEnc = parsed.data;
    } catch (_) {}
    const regDec = JSON.parse(castleDecrypt(regEnc, keyBuf));
    const guid = regDec && regDec.data && regDec.data.guid;
    if (!guid) return { ok: false, reason: 'Device registration returned no guid' };

    const body = {
        mode: '1',
        appMarket: 'GuanWang',
        clientType: '1',
        woolUser: 'false',
        apkSignKey: 'ED0955EB04E67A1D9F3305B95454FED485261475',
        androidVersion: '13',
        movieId: sample.movieId,
        episodeId: sample.episodeId,
        isNewUser: 'true',
        resolution: '2',
        packageName: 'com.external.castle',
        channel: 'IndiaA'
    };
    if (sample.languageId != null) body.languageId = String(sample.languageId);

    const vidRes = await httpRequest(
        `${BASE}/film-api/v2.0.7/movie/getVideo2?clientType=1&packageName=com.external.castle&channel=IndiaA&lang=en-US`,
        {
            method: 'POST',
            headers: makeHeaders(guid),
            body: JSON.stringify(body)
        }
    );
    const vidDec = JSON.parse(castleDecrypt(vidRes.body, keyBuf));
    const vd = vidDec.data || {};
    if (vd.inBlacklist) return { ok: false, reason: 'getVideo2 returned inBlacklist=true' };
    if (!vd.videoUrl) return { ok: false, reason: 'getVideo2 returned no videoUrl' };
    return { ok: true, reason: 'Device registered & getVideo2 v2.0.7 returned valid videoUrl' };
}

async function probeCastleNivinCNC() {
    const BASE = 'https://api.hlowb.com';
    const skRes = await httpRequest(`${BASE}/v0.1/system/getSecurityKey/1?channel=IndiaA&clientType=1&lang=en-US`, {
        headers: { 'User-Agent': 'okhttp/4.9.3' }
    });
    const sk = JSON.parse(skRes.body).data;
    const keyBuf = castleDeriveKey(sk);
    const sample = await fetchCastleSampleMovie(keyBuf);

    const body = {
        mode: '1',
        appMarket: 'GuanWang',
        clientType: '1',
        woolUser: 'false',
        apkSignKey: 'ED0955EB04E67A1D9F3305B95454FED485261475',
        androidVersion: '13',
        movieId: sample.movieId,
        episodeId: sample.episodeId,
        isNewUser: 'true',
        resolution: '2',
        packageName: 'com.external.castle'
    };
    if (sample.languageId != null) body.languageId = String(sample.languageId);

    const vidRes = await httpRequest(
        `${BASE}/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=com.external.castle&channel=IndiaA&lang=en-US`,
        {
            method: 'POST',
            headers: {
                'User-Agent': 'okhttp/4.9.3',
                'Content-Type': 'application/json; charset=utf-8'
            },
            body: JSON.stringify(body)
        }
    );
    const vidDec = JSON.parse(castleDecrypt(vidRes.body, keyBuf));
    const vd = vidDec.data || {};
    if (vd.inBlacklist) return { ok: false, reason: 'getVideo2 v2.0.1 returned inBlacklist=true' };
    if (!vd.videoUrl) return { ok: false, reason: 'getVideo2 v2.0.1 returned no videoUrl' };
    return { ok: true, reason: 'getVideo2 v2.0.1 returned valid videoUrl' };
}

async function probeNetmirrorEclipsia() {
    const BASE = 'https://tv.imgcdn.kim/newtv/';
    const hdr = {
        'x-requested-with': 'NetmirrorNewTV v1.0',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0 /OS.GatuNewTV v1.0'
    };
    const otpRes = await httpRequest(`${BASE}otp.php`, { headers: { ...hdr, otp: '111111' } });
    if (otpRes.status !== 200) return { ok: false, reason: `otp.php HTTP ${otpRes.status}` };
    const otpJson = JSON.parse(otpRes.body);
    if (!otpJson.usertoken) return { ok: false, reason: 'otp.php returned no usertoken' };

    const mainRes = await httpRequest(`${BASE}main.php`, {
        headers: { ...hdr, ott: 'nf', Page: 'all', Recentplay: '', Watchlist: '', Usertoken: otpJson.usertoken }
    });
    if (mainRes.status !== 200) return { ok: false, reason: `main.php HTTP ${mainRes.status}` };
    const mainJson = JSON.parse(mainRes.body);
    let sampleId = '80192098';
    for (const cat of mainJson.post || []) {
        const ids = String(cat.ids || '').split(',').map((s) => s.trim()).filter(Boolean);
        if (ids.length > 0) {
            sampleId = ids[0];
            break;
        }
    }

    const playRes = await httpRequest(`${BASE}player.php?id=${encodeURIComponent(sampleId)}`, {
        headers: { ...hdr, ott: 'nf', usertoken: otpJson.usertoken }
    });
    if (playRes.status !== 200) return { ok: false, reason: `player.php HTTP ${playRes.status}` };
    const playJson = JSON.parse(playRes.body);
    if (playJson.status !== 'ok' || !playJson.video_link || !playJson.video_link.includes('?in=')) {
        return { ok: false, reason: `player.php returned invalid link (status=${playJson.status})` };
    }
    return { ok: true, reason: `NewTV otp+player returned signed HLS stream for id=${sampleId}` };
}

async function probeNetmirrorSushan64() {
    const hdr = {
        'X-Requested-With': 'NetmirrorNewTV v1.0',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0 /OS.GatuNewTV v1.0',
        'Accept': 'application/json, text/plain, */*'
    };
    const chk = await httpRequest('https://mobiledetects.com/checknewtv.php', { headers: hdr });
    if (chk.status !== 200) return { ok: false, reason: `checknewtv.php HTTP ${chk.status}` };
    const tok = JSON.parse(chk.body).token_hash;
    if (!tok) return { ok: false, reason: 'checknewtv.php returned no token_hash' };
    const apiBase = Buffer.from(tok, 'base64').toString('utf8').replace(/\/+$/, '');
    const mainRes = await httpRequest(`${apiBase}/newtv/main.php`, {
        headers: { ...hdr, Ott: 'nf', Page: 'all', Recentplay: '', Watchlist: '', Usertoken: '' }
    });
    if (mainRes.status !== 200) return { ok: false, reason: `main.php HTTP ${mainRes.status}` };
    const mainJson = JSON.parse(mainRes.body);
    if (!mainJson.post || mainJson.post.length === 0) return { ok: false, reason: 'main.php returned 0 categories' };
    return { ok: true, reason: `checknewtv -> ${apiBase} returned ${mainJson.post.length} categories` };
}

async function probeNetmirrorNivinCNC() {
    const chk = await httpRequest('https://mobiledetects.com/check.php');
    if (chk.status !== 200) return { ok: false, reason: `check.php HTTP ${chk.status}` };
    const tok = JSON.parse(chk.body).token_hash;
    if (!tok) return { ok: false, reason: 'check.php returned no token_hash' };
    const decoded = Buffer.from(tok, 'base64').toString('utf8').trim();
    const origin = new URL(decoded).origin;
    const homeRes = await httpRequest(`${origin}/mobile/home?app=1`);
    if (homeRes.status !== 200) {
        return { ok: false, reason: `check.php resolved ${origin}, /mobile/home returned HTTP ${homeRes.status}` };
    }
    return { ok: true, reason: `check.php -> ${origin}/mobile/home HTTP 200` };
}

async function probeAnimeWorldRaghav() {
    const cfg = await httpRequest('https://raw.githubusercontent.com/KSHITIJ8473/plugin-domains/main/domains.json');
    if (cfg.status !== 200) return { ok: false, reason: `domains.json HTTP ${cfg.status}` };
    const domains = JSON.parse(cfg.body);
    const url = domains.animeworldindia || 'https://watchanimeworld.top';
    const res = await probeHost(url);
    if (res.state === 'down') return { ok: false, reason: `${url} (${res.detail})` };
    return { ok: true, reason: `${url} (${res.detail})` };
}

async function probeHdoVercel() {
    const res = await probeHost('https://hdo-cncverse.vercel.app/api/stream?id=550&type=movie');
    if (res.state === 'down') return { ok: false, reason: res.detail };
    return { ok: true, reason: res.detail };
}

async function probeWatch32Api() {
    const res = await probeHost('https://providers.peestream.in/scrape/source?id=vaplayer&');
    if (res.state === 'down') return { ok: false, reason: `providers.peestream.in (${res.detail})` };
    return { ok: true, reason: `providers.peestream.in (${res.detail})` };
}

async function probeNoirXSite() {
    const res = await probeHost('https://noirx.me');
    if (res.state === 'down') return { ok: false, reason: `noirx.me (${res.detail})` };
    return { ok: true, reason: `noirx.me (${res.detail})` };
}

async function runSafeProbe(name, fn) {
    const start = Date.now();
    try {
        const res = await fn();
        return { ...res, latencyMs: Date.now() - start };
    } catch (e) {
        return { ok: false, reason: e.message || String(e), latencyMs: Date.now() - start };
    }
}

// ---------- Generic Domain Health Probe for Local Plugins ----------
const NOISE_DOMAINS = [
    '1.1.1.1', '8.8.8.8', '9.9.9.9', '1.0.0.1', '8.8.4.4', '127.0.0.1', 'localhost',
    'rzp.io', 'cncverse.pages.dev', 'card.cncverse.dpdns.org', 'allforu-goal.pages.dev',
    'supportbot.phisher2.workers.dev', 'github.com', 'raw.githubusercontent.com',
    'google.com', 'googleapis.com', 'gstatic.com', 'googleusercontent.com',
    'android.com', 'w3.org', 'schema.org', 'themoviedb.org', 'tmdb.org', 'imdb.com',
    'cinemeta.strem.io', 'subdl.com', 'opensubtitles.org', 'wyzie.ru',
    'cloudflare-dns.com', 'dns.google', 'dns.quad9.net', 'coinsend.to',
    't.me', 'discord.gg', 'discord.com', 'youtube.com', 'youtu.be',
    'abyssplayer.com', 'animeav1.uns.bio', 'bysekoze.com', 'cloudy.upns.one',
    'api.gofile.io', 'gofile.io', 'gdflix.dev', 'drivebot.sbs', 'filemoon.sx',
    'challenges.cloudflare.com', 'firebaseremoteconfig.googleapis.com'
];

function isNoiseDomain(host) {
    const h = host.toLowerCase();
    return NOISE_DOMAINS.some((n) => h === n || h.endsWith('.' + n));
}

async function probeHost(url) {
    try {
        const res = await httpRequest(url, { timeout: 7000, maxBytes: 4096 });
        const bl = res.body.toLowerCase();
        if (res.status === 429) return { state: 'degraded', code: 429, detail: 'HTTP 429 rate-limited' };
        if (res.status === 404 && bl.includes('deployment_not_found')) {
            return { state: 'down', code: 404, detail: 'Vercel DEPLOYMENT_NOT_FOUND' };
        }
        if (
            (res.status === 403 || res.status === 503) &&
            (bl.includes('just a moment') || bl.includes('cloudflare') || res.headers['cf-ray'])
        ) {
            return { state: 'cf_protected', code: res.status, detail: `Cloudflare HTTP ${res.status}` };
        }
        if (res.status >= 500) return { state: 'down', code: res.status, detail: `HTTP ${res.status}` };
        if (res.status >= 200 && res.status < 400) {
            if (bl.includes('just a moment...')) {
                return { state: 'cf_protected', code: res.status, detail: 'Cloudflare JS challenge' };
            }
            return { state: 'healthy', code: res.status, detail: `HTTP ${res.status}` };
        }
        return { state: 'healthy', code: res.status, detail: `HTTP ${res.status} (API host reachable)` };
    } catch (e) {
        const msg = e.message || String(e);
        if (msg.includes('ENOTFOUND')) return { state: 'down', code: 0, detail: 'DNS_DEAD' };
        if (msg.includes('TIMEOUT')) return { state: 'down', code: 0, detail: 'TIMEOUT' };
        if (msg.includes('ECONNREFUSED')) return { state: 'down', code: 0, detail: 'CONN_REFUSED' };
        return { state: 'down', code: 0, detail: msg.slice(0, 60) };
    }
}

async function runPool(items, concurrency, worker) {
    const results = new Array(items.length);
    let idx = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (idx < items.length) {
            const cur = idx++;
            results[cur] = await worker(items[cur], cur);
        }
    });
    await Promise.all(runners);
    return results;
}

async function main() {
    console.log('====================================================');
    console.log('   🩺 Yogesh Streamer Live Health Check Engine');
    console.log('====================================================\n');

    // 1. Run targeted live API probes for failover-enabled & monitored providers
    const probeDefs = [
        ['castle:flixverse', probeCastleFlixVerse],
        ['castle:nivincnc', probeCastleNivinCNC],
        ['netmirror:eclipsia', probeNetmirrorEclipsia],
        ['netmirror:sushan64', probeNetmirrorSushan64],
        ['netmirror:nivincnc', probeNetmirrorNivinCNC],
        ['animeworld:raghav', probeAnimeWorldRaghav],
        ['hdo:vercel', probeHdoVercel],
        ['watch32:peestream', probeWatch32Api],
        ['noirx:site', probeNoirXSite]
    ];

    const sourceProbes = {};
    const probeResults = await Promise.all(
        probeDefs.map(async ([key, fn]) => [key, await runSafeProbe(key, fn)])
    );
    console.log('🔍 Critical Source API Probes:');
    for (const [key, res] of probeResults) {
        sourceProbes[key] = res;
        const icon = res.ok ? '✅' : '❌';
        console.log(`  ${icon} ${key.padEnd(22)} (${res.latencyMs}ms) — ${res.reason}`);
    }

    // 2. Audit all plugins in plugins.json using scrapers.json target domains
    const pluginsPath = path.join(__dirname, 'plugins.json');
    const scrapersPath = path.join(__dirname, 'scrapers.json');
    const plugins = fs.existsSync(pluginsPath) ? JSON.parse(fs.readFileSync(pluginsPath, 'utf8')) : [];
    const scrapersRaw = fs.existsSync(scrapersPath) ? JSON.parse(fs.readFileSync(scrapersPath, 'utf8')) : { scrapers: [] };
    const scraperMap = new Map();
    for (const s of scrapersRaw.scrapers || []) {
        scraperMap.set((s.internalName || s.id || '').toLowerCase(), s);
    }

    const pluginHealth = {};
    const uniqueHosts = new Set();
    const pluginHosts = new Map();

    for (const p of plugins) {
        const key = (p.internalName || p.name).toLowerCase();
        const sc = scraperMap.get(key) || {};
        const hosts = (sc.targetDomains || [])
            .filter((d) => d && d.includes('.') && !isNoiseDomain(d) && !/[%{}*$]/.test(d))
            .slice(0, 2)
            .map((d) => `https://${d}`);
        pluginHosts.set(p.internalName, hosts);
        hosts.forEach((h) => uniqueHosts.add(h));
    }

    const hostList = Array.from(uniqueHosts);
    const hostResults = new Map();
    await runPool(hostList, 16, async (u) => {
        hostResults.set(u, await probeHost(u));
    });

    const counts = { healthy: 0, cf_protected: 0, dynamic: 0, degraded: 0, down: 0 };
    for (const p of plugins) {
        const iname = p.internalName;
        // Use authoritative live API probe for Castle & Netmirror if available
        if (iname === 'CastleTvProvider') {
            const ok = sourceProbes['castle:flixverse'].ok || sourceProbes['castle:nivincnc'].ok;
            const state = ok ? 'healthy' : 'down';
            counts[state]++;
            pluginHealth[iname] = {
                state,
                manifestStatus: p.status,
                detail: sourceProbes['castle:flixverse'].ok
                    ? `FlixVerse OK (${sourceProbes['castle:flixverse'].reason})`
                    : `FlixVerse FAIL: ${sourceProbes['castle:flixverse'].reason}`
            };
            continue;
        }
        if (iname === 'Netmirror') {
            const ok =
                sourceProbes['netmirror:eclipsia'].ok ||
                sourceProbes['netmirror:sushan64'].ok ||
                sourceProbes['netmirror:nivincnc'].ok;
            const state = ok ? 'healthy' : 'down';
            counts[state]++;
            pluginHealth[iname] = {
                state,
                manifestStatus: p.status,
                detail: sourceProbes['netmirror:eclipsia'].ok
                    ? `Eclipsia OK (${sourceProbes['netmirror:eclipsia'].reason})`
                    : `Eclipsia FAIL: ${sourceProbes['netmirror:eclipsia'].reason}`
            };
            continue;
        }

        const directProbeMap = {
            'HDOProvider': 'hdo:vercel',
            'Watch32': 'watch32:peestream',
            'NoirX': 'noirx:site'
        };
        if (directProbeMap[iname]) {
            const pr = sourceProbes[directProbeMap[iname]];
            const state = pr && pr.ok ? 'healthy' : 'down';
            counts[state]++;
            pluginHealth[iname] = {
                state,
                manifestStatus: p.status,
                detail: pr ? pr.reason : 'Probe unavailable'
            };
            continue;
        }

        const hosts = pluginHosts.get(iname) || [];
        if (hosts.length === 0) {
            counts.dynamic++;
            pluginHealth[iname] = { state: 'dynamic', manifestStatus: p.status, detail: 'Dynamic/config-driven or multi-source plugin' };
            continue;
        }

        const results = hosts.map((h) => ({ url: h, ...hostResults.get(h) }));
        let state = 'down';
        if (results.some((r) => r.state === 'healthy')) state = 'healthy';
        else if (results.some((r) => r.state === 'cf_protected')) state = 'cf_protected';
        else if (results.some((r) => r.state === 'degraded')) state = 'degraded';
        else state = 'down';

        if (p.status === 0 && state !== 'down') {
            state = 'down';
        }

        counts[state]++;
        pluginHealth[iname] = {
            state,
            manifestStatus: p.status,
            detail: results.map((r) => `${r.url} (${r.detail})`).join('; ')
        };
    }

    const report = {
        checkedAt: new Date().toISOString(),
        totalPlugins: plugins.length,
        summary: counts,
        sourceProbes,
        plugins: pluginHealth
    };

    const outPath = path.join(__dirname, 'health.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

    console.log('\n📊 Health Summary:', JSON.stringify(counts));
    const downList = Object.entries(pluginHealth).filter(([, v]) => v.state === 'down');
    if (downList.length > 0) {
        console.log(`\n⚠️  Down Plugins (${downList.length}):`);
        for (const [name, info] of downList) {
            console.log(`  • ${name.padEnd(26)} ${info.detail}`);
        }
    }
    console.log(`\n✅ Saved health report to ${outPath}`);
    console.log('====================================================\n');
}

main().catch((err) => {
    console.error('Health check failed:', err);
    process.exit(1);
});
