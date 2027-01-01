const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { execFileSync, execSync } = require('child_process');

// Configuration: Upstream Repositories
const UPSTREAM_SOURCES = [
    {
        name: 'NivinCNC (CNCVerse)',
        baseUrl: 'https://raw.githubusercontent.com/NivinCNC/CNCVerse-Cloud-Stream-Extension/builds',
        manifestUrl: 'https://raw.githubusercontent.com/NivinCNC/CNCVerse-Cloud-Stream-Extension/builds/plugins.json'
    },
    {
        name: 'phisher98 (PhisherRepo)',
        baseUrl: 'https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/builds',
        manifestUrl: 'https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/builds/plugins.json'
    },
    {
        name: 'MrXtron (Xtron)',
        baseUrl: 'https://raw.githubusercontent.com/MrXtron/CloudStream-Extension/builds',
        manifestUrl: 'https://raw.githubusercontent.com/MrXtron/CloudStream-Extension/builds/plugins.json'
    },
    {
        name: 'AllForU (RVRBEAST76)',
        baseUrl: 'https://raw.githubusercontent.com/RVRBEAST76/allforu-repo/builds',
        manifestUrl: 'https://raw.githubusercontent.com/RVRBEAST76/allforu-repo/builds/plugins.json'
    },
    {
        name: 'Megix-CSX (SaurabhKaperwan)',
        baseUrl: 'https://raw.githubusercontent.com/SaurabhKaperwan/CSX/builds',
        manifestUrl: 'https://raw.githubusercontent.com/SaurabhKaperwan/CSX/builds/plugins.json'
    },
    {
        name: 'Raghav (KSHITIJ8473)',
        baseUrl: 'https://raw.githubusercontent.com/KSHITIJ8473/raghav/builds',
        manifestUrl: 'https://raw.githubusercontent.com/KSHITIJ8473/raghav/builds/plugins.json'
    },
    {
        name: 'Redowan (redowan99)',
        baseUrl: 'https://raw.githubusercontent.com/redowan99/Redowan-CloudStream/builds',
        manifestUrl: 'https://raw.githubusercontent.com/redowan99/Redowan-CloudStream/builds/plugins.json'
    },
    {
        name: 'FlixVerse (senkuboy0-cyber)',
        baseUrl: 'https://raw.githubusercontent.com/senkuboy0-cyber/FlixVerse/builds',
        manifestUrl: 'https://raw.githubusercontent.com/senkuboy0-cyber/FlixVerse/builds/plugins.json'
    },
    {
        name: 'Eclipsia',
        baseUrl: 'https://cs.eclipsia.dpdns.org',
        manifestUrl: 'https://cs.eclipsia.dpdns.org/plugins.json'
    },
    {
        name: 'Sushan64 (NetMirror-Extension)',
        baseUrl: 'https://raw.githubusercontent.com/Sushan64/NetMirror-Extension/builds',
        manifestUrl: 'https://raw.githubusercontent.com/Sushan64/NetMirror-Extension/builds/plugins.json'
    }
];

// Ordered failover chains: sync picks the first healthy candidate (status != 0 and live probe != failed).
// If a primary source goes down, sync automatically fails over to the next healthy source and
// monotonically bumps the version so CloudStream / Yogesh Streamer auto-updates without reinstall.
const FAILOVER_CHAINS = {
    'CastleTvProvider': [
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['CastleTv', 'CastleTvProvider'], probeKey: 'castle:flixverse' },
        { source: 'NivinCNC (CNCVerse)', names: ['CastleTvProvider'], probeKey: 'castle:nivincnc' }
    ],
    'Netmirror': [
        { source: 'Eclipsia', names: ['NetMirror', 'Netmirror'], probeKey: 'netmirror:eclipsia' },
        { source: 'Sushan64 (NetMirror-Extension)', names: ['Netmirror', 'NetMirror'], probeKey: 'netmirror:sushan64' },
        { source: 'NivinCNC (CNCVerse)', names: ['CNC Verse', 'CNCVerse', 'Netmirror'], probeKey: 'netmirror:nivincnc' }
    ],
    'MovieBoxProvider': [
        { source: 'NivinCNC (CNCVerse)', names: ['MovieBoxProvider'] },
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['MovieBox'] }
    ],
    'EinthusanProvider': [
        { source: 'NivinCNC (CNCVerse)', names: ['EinthusanProvider'] },
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['Einthusan'] }
    ],
    'MLSBDProvider': [
        { source: 'NivinCNC (CNCVerse)', names: ['MLSBDProvider'] },
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['Mlsbd'] }
    ],
    'MovieLinkBDProvider': [
        { source: 'NivinCNC (CNCVerse)', names: ['MovieLinkBDProvider'] },
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['MovieLinkBD'] }
    ],
    'HDhub4u': [
        { source: 'phisher98 (PhisherRepo)', names: ['HDhub4u'] },
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['HDHub4u'] }
    ],
    'FourKHDHub': [
        { source: 'phisher98 (PhisherRepo)', names: ['FourKHDHub'] },
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['FourKHDHub'] }
    ],
    'MoviesDrive': [
        { source: 'phisher98 (PhisherRepo)', names: ['MoviesDrive'] },
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['MoviesDrive'] }
    ],
    'AnimeWorldIndia': [
        { source: 'Raghav (KSHITIJ8473)', names: ['AnimeWorldIndia'], probeKey: 'animeworld:raghav' },
        { source: 'FlixVerse (senkuboy0-cyber)', names: ['AniVortex'] }
    ],
    // Monitored single-source providers (auto-mark status=0 if live probe fails, auto-restore when back online)
    'HDOProvider': [{ source: 'NivinCNC (CNCVerse)', names: ['HDOProvider'], probeKey: 'hdo:vercel' }],
    'Watch32': [{ source: 'NivinCNC (CNCVerse)', names: ['Watch32'], probeKey: 'watch32:peestream' }],
    'NoirX': [{ source: 'AllForU (RVRBEAST76)', names: ['NoirX'], probeKey: 'noirx:site' }],
    // Pinned standalone backup plugins
    'Eclipsia': [{ source: 'Eclipsia', names: ['Eclipsia'] }],
    'EclipsiaAnime': [{ source: 'Eclipsia', names: ['EclipsiaAnime'] }],
    'LiveSports': [{ source: 'Eclipsia', names: ['LiveSports'] }],
    'AniVortex': [{ source: 'FlixVerse (senkuboy0-cyber)', names: ['AniVortex'] }],
    'PvrPlay': [{ source: 'FlixVerse (senkuboy0-cyber)', names: ['PvrPlay'] }],
    'Movies4u': [{ source: 'FlixVerse (senkuboy0-cyber)', names: ['Movies4u'] }]
};

// Minimum effective versions so existing users on older high-numbered upstream builds auto-update seamlessly
const MIN_EFFECTIVE_VERSION = {
    'Netmirror': 119
};

const ALIAS_MAP = {
    'Netmirror': ['NetMirror', 'Netmirror', 'CNC Verse', 'CNCVerse'],
    'CastleTvProvider': ['CastleTv', 'CastleTvProvider']
};

const LOCAL_REPO_URL = 'https://github.com/shahrukh-hack/yogesh-streamer-plugins';
const LOCAL_RAW_BASE = 'https://raw.githubusercontent.com/shahrukh-hack/yogesh-streamer-plugins/builds';
const BUNDLED_ASSETS_DIR = path.resolve(__dirname, '../yogesh-streamer/app/src/main/assets/plugins');
const HTTP_HEADERS = { 'User-Agent': 'YogeshStreamer-Sync/1.0' };

function fetchJson(url) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: HTTP_HEADERS }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                return fetchJson(res.headers.location).then(resolve).catch(reject);
            }
            if (res.statusCode !== 200) {
                return reject(new Error(`Failed to fetch ${url} (status: ${res.statusCode})`));
            }
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(e);
                }
            });
        }).on('error', reject);
    });
}

function downloadBinary(url) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: HTTP_HEADERS }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                return downloadBinary(res.headers.location).then(resolve).catch(reject);
            }
            if (res.statusCode !== 200) {
                return reject(new Error(`Failed to download ${url} (status: ${res.statusCode})`));
            }
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve(Buffer.concat(chunks)));
        }).on('error', reject);
    });
}

function sha256(buf) {
    return 'sha256-' + crypto.createHash('sha256').update(buf).digest('hex');
}

function patchCs3ManifestVersion(cs3Path, targetVersion) {
    const pyScript = `
import sys, zipfile, json, os
cs3_path = sys.argv[1]
target_ver = int(sys.argv[2])
entries = []
changed = False
with zipfile.ZipFile(cs3_path, 'r') as zin:
    for info in zin.infolist():
        data = zin.read(info.filename)
        if info.filename == 'manifest.json':
            mf = json.loads(data.decode('utf-8'))
            if mf.get('version') != target_ver:
                mf['version'] = target_ver
                data = json.dumps(mf, separators=(',', ':')).encode('utf-8')
                changed = True
        entries.append((info, data))
if changed:
    tmp = cs3_path + '.ver.tmp'
    with zipfile.ZipFile(tmp, 'w', compression=zipfile.ZIP_DEFLATED) as zout:
        for info, data in entries:
            zout.writestr(info, data)
    os.replace(tmp, cs3_path)
`;
    execFileSync('python3', ['-c', pyScript, cs3Path, String(targetVersion)], { stdio: 'pipe' });
}

function loadJsonSafe(filePath, fallback) {
    if (!fs.existsSync(filePath)) return fallback;
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (_) {
        return fallback;
    }
}

function findPluginInList(list, lookupNames) {
    const lowered = lookupNames.map((n) => n.toLowerCase());
    return list.find(
        (u) =>
            (u.internalName && lowered.includes(u.internalName.toLowerCase())) ||
            (u.name && lowered.includes(u.name.toLowerCase()))
    );
}

function selectBestCandidate(local, upstreamsByName, upstreams, sourceProbes) {
    const chain = FAILOVER_CHAINS[local.internalName];
    if (chain && chain.length > 0) {
        let firstAvailable = null;
        let failedReasons = [];

        for (let i = 0; i < chain.length; i++) {
            const step = chain[i];
            const entry = upstreamsByName.get(step.source);
            if (!entry) {
                failedReasons.push(`${step.source}: manifest unreachable`);
                continue;
            }
            const match = findPluginInList(entry.list, step.names);
            if (!match) {
                failedReasons.push(`${step.source}: plugin not found`);
                continue;
            }
            if (!firstAvailable) {
                firstAvailable = { candidate: match, source: entry.source, tier: i, degraded: false };
            }

            const statusDown = match.status === 0;
            const probe = step.probeKey ? sourceProbes[step.probeKey] : null;
            const probeFailed = probe && probe.ok === false;

            if (!statusDown && !probeFailed) {
                return {
                    candidate: match,
                    source: entry.source,
                    isFailover: i > 0,
                    failoverReason: i > 0 ? failedReasons.join('; ') : null,
                    allFailed: false
                };
            }

            if (statusDown) failedReasons.push(`${step.source}: upstream status=0`);
            if (probeFailed) failedReasons.push(`${step.source}: probe failed (${probe.reason})`);
        }

        // All sources in chain failed; keep first available so plugin isn't dropped
        if (firstAvailable) {
            return {
                candidate: firstAvailable.candidate,
                source: firstAvailable.source,
                isFailover: false,
                failoverReason: `ALL sources failed (${failedReasons.join('; ')})`,
                allFailed: true
            };
        }
    }

    // Default behavior for non-chained plugins: highest version across all non-backup upstreams
    const lookupNames = [
        (local.internalName || '').toLowerCase(),
        (local.name || '').toLowerCase(),
        ...((ALIAS_MAP[local.internalName] || []).map((a) => a.toLowerCase())),
        ...((ALIAS_MAP[local.name] || []).map((a) => a.toLowerCase()))
    ].filter(Boolean);

    let bestCandidate = null;
    let bestSource = null;
    for (const { source, list } of upstreams) {
        const match = findPluginInList(list, lookupNames);
        if (match) {
            if (!bestCandidate || match.version > bestCandidate.version) {
                bestCandidate = match;
                bestSource = source;
            }
        }
    }

    if (!bestCandidate) return null;
    return { candidate: bestCandidate, source: bestSource, isFailover: false, failoverReason: null, allFailed: false };
}

async function main() {
    console.log('====================================================');
    console.log('   🚀 Yogesh Streamer Auto-Failover Sync Engine');
    console.log('====================================================\n');

    const localManifestPath = path.join(__dirname, 'plugins.json');
    const syncStatePath = path.join(__dirname, 'sync-state.json');
    const healthPath = path.join(__dirname, 'health.json');

    if (!fs.existsSync(localManifestPath)) {
        console.error('Error: plugins.json not found in current directory.');
        process.exit(1);
    }

    const localPlugins = JSON.parse(fs.readFileSync(localManifestPath, 'utf8'));
    const syncState = loadJsonSafe(syncStatePath, {});
    const healthReport = loadJsonSafe(healthPath, { sourceProbes: {} });
    const sourceProbes = healthReport.sourceProbes || {};

    console.log(`📦 Loaded ${localPlugins.length} local plugins from plugins.json`);
    if (Object.keys(sourceProbes).length > 0) {
        console.log(`🩺 Loaded ${Object.keys(sourceProbes).length} live source probes from health.json`);
    }

    // Fetch all upstream manifests
    const upstreams = [];
    const upstreamsByName = new Map();
    for (const source of UPSTREAM_SOURCES) {
        process.stdout.write(`🌐 Fetching manifest from ${source.name}... `);
        try {
            const list = await fetchJson(source.manifestUrl);
            const entry = { source, list };
            upstreams.push(entry);
            upstreamsByName.set(source.name, entry);
            console.log(`OK (${list.length} plugins)`);
        } catch (e) {
            console.log(`FAILED (${e.message})`);
        }
    }
    console.log();

    let updatedCount = 0;
    let statusUpdatedCount = 0;
    let stateDirty = false;
    const updateLog = [];

    for (const local of localPlugins) {
        const picked = selectBestCandidate(local, upstreamsByName, upstreams, sourceProbes);
        if (!picked) continue;

        const { candidate: bestCandidate, source: bestSource, isFailover, failoverReason, allFailed } = picked;
        const fileName = path.basename(local.url || `${local.internalName}.cs3`);
        const cs3Path = path.join(__dirname, fileName);
        const fileExists = fs.existsSync(cs3Path);
        const prev = syncState[local.internalName] || null;
        const minEffVer = MIN_EFFECTIVE_VERSION[local.internalName] || 0;

        // Determine whether we actually need to download/re-patch this plugin
        const sourceSwitched = prev ? prev.source !== bestSource.name : false;
        const upstreamChanged = prev
            ? bestCandidate.version !== prev.upstreamVersion ||
              (bestCandidate.fileHash && prev.upstreamHash && bestCandidate.fileHash !== prev.upstreamHash)
            : (bestCandidate.version > local.version || Boolean(FAILOVER_CHAINS[local.internalName] && bestCandidate.version !== local.version));
        const needsVersionFloor = local.version < minEffVer;

        const needsDownload = !fileExists || sourceSwitched || upstreamChanged;

        if (needsDownload) {
            const downloadUrl = bestCandidate.url.startsWith('http')
                ? bestCandidate.url
                : `${bestSource.baseUrl}/${fileName}`;

            const targetVersion = Math.max(
                bestCandidate.version,
                minEffVer,
                (sourceSwitched || upstreamChanged) && bestCandidate.version <= local.version
                    ? (local.version || 0) + 1
                    : bestCandidate.version
            );

            const tag = isFailover ? `⚡ FAILOVER (${failoverReason})` : '⬇️ ';
            process.stdout.write(
                `${tag} Updating [${local.name}] (v${local.version} -> v${targetVersion}, upstream v${bestCandidate.version}) from ${bestSource.name}... `
            );

            try {
                const bin = await downloadBinary(downloadUrl);
                fs.writeFileSync(cs3Path, bin);

                if (targetVersion !== bestCandidate.version) {
                    patchCs3ManifestVersion(cs3Path, targetVersion);
                }

                const finalBuf = fs.readFileSync(cs3Path);
                const newHash = sha256(finalBuf);

                const oldVer = local.version;
                local.version = targetVersion;
                local.fileHash = newHash;
                local.fileSize = finalBuf.length;
                local.repositoryUrl = LOCAL_REPO_URL;
                local.url = `${LOCAL_RAW_BASE}/${fileName}`;
                local.status = allFailed ? 0 : (typeof bestCandidate.status === 'number' ? bestCandidate.status : 1);
                if (bestCandidate.description) {
                    local.description = bestCandidate.description;
                }

                syncState[local.internalName] = {
                    source: bestSource.name,
                    upstreamVersion: bestCandidate.version,
                    upstreamHash: bestCandidate.fileHash || sha256(bin),
                    effectiveVersion: targetVersion,
                    failover: isFailover,
                    updatedAt: new Date().toISOString()
                };
                stateDirty = true;
                updatedCount++;
                console.log(`DONE (${(finalBuf.length / 1024).toFixed(1)} KB)`);

                updateLog.push({
                    name: local.name,
                    fileName,
                    oldVer,
                    newVer: targetVersion,
                    upstreamVer: bestCandidate.version,
                    source: bestSource.name,
                    failover: isFailover,
                    size: finalBuf.length
                });

                const bundledDest = path.join(BUNDLED_ASSETS_DIR, fileName);
                if (fs.existsSync(bundledDest)) {
                    fs.writeFileSync(bundledDest, finalBuf);
                    console.log(`   └─> Synced to app bundled assets: ${fileName}`);
                }
            } catch (err) {
                console.log(`ERROR (${err.message})`);
            }
        } else if (needsVersionFloor) {
            // Bump local manifest.json + plugins.json monotonically so users on older higher versions auto-update
            const oldVer = local.version;
            patchCs3ManifestVersion(cs3Path, minEffVer);
            const finalBuf = fs.readFileSync(cs3Path);
            local.version = minEffVer;
            local.fileHash = sha256(finalBuf);
            local.fileSize = finalBuf.length;
            syncState[local.internalName] = {
                source: bestSource.name,
                upstreamVersion: bestCandidate.version,
                upstreamHash: bestCandidate.fileHash || '',
                effectiveVersion: minEffVer,
                failover: isFailover,
                updatedAt: new Date().toISOString()
            };
            stateDirty = true;
            updatedCount++;
            console.log(`⬆️  Monotonic version bump for [${local.name}]: v${oldVer} -> v${minEffVer} (upstream ${bestSource.name} v${bestCandidate.version})`);
            updateLog.push({
                name: local.name,
                fileName,
                oldVer,
                newVer: minEffVer,
                upstreamVer: bestCandidate.version,
                source: bestSource.name,
                failover: false,
                size: finalBuf.length
            });
        } else {
            // Seed sync-state.json on first run without needlessly re-downloading unchanged binaries
            if (!prev) {
                syncState[local.internalName] = {
                    source: bestSource.name,
                    upstreamVersion: bestCandidate.version,
                    upstreamHash: bestCandidate.fileHash || '',
                    effectiveVersion: local.version,
                    failover: isFailover,
                    updatedAt: new Date().toISOString()
                };
                stateDirty = true;
            }

            const desiredStatus = allFailed
                ? 0
                : (typeof bestCandidate.status === 'number' ? bestCandidate.status : local.status);
            if (typeof desiredStatus === 'number' && local.status !== desiredStatus) {
                console.log(`🔄 Syncing status for [${local.name}]: ${local.status} -> ${desiredStatus} [${bestSource.name}]`);
                local.status = desiredStatus;
                statusUpdatedCount++;
            }
        }
    }

    console.log('\n====================================================');
    if (stateDirty) {
        fs.writeFileSync(syncStatePath, JSON.stringify(syncState, null, 2));
    }

    if (updatedCount > 0 || statusUpdatedCount > 0) {
        fs.writeFileSync(localManifestPath, JSON.stringify(localPlugins, null, 4));
        console.log(`✅ Successfully updated ${updatedCount} plugin(s) and ${statusUpdatedCount} status field(s) in plugins.json!`);

        if (updateLog.length > 0) {
            console.log('\n📋 Summary of Updates:');
            updateLog.forEach((u) => {
                const fo = u.failover ? ' [FAILOVER]' : '';
                console.log(
                    ` • ${u.name.padEnd(28)} v${u.oldVer} -> v${u.newVer} (up v${u.upstreamVer})  (${(u.size / 1024).toFixed(1)} KB)  [${u.source}]${fo}`
                );
            });
        }

        // Run neutralizer & CS3 -> JSON catalog generation only when plugins changed
        try {
            console.log('\n🛡️ Running automated bytecode neutralizer on downloaded plugins...');
            execSync('python3 neutralize_all_plugins.py || python neutralize_all_plugins.py', { stdio: 'inherit', cwd: __dirname });
            console.log('🔄 Triggering automated CS3 -> JSON reverse-engineering...');
            execSync('python3 export_plugins_json.py || python export_plugins_json.py', { stdio: 'inherit', cwd: __dirname });
            execSync('python3 generate_scrapers_json.py || python generate_scrapers_json.py', { stdio: 'inherit', cwd: __dirname });
        } catch (err) {
            console.log('⚠️ Failed to run post-processing scripts:', err.message);
        }
    } else {
        console.log('✨ All plugins are already up-to-date and healthy!');
    }

    console.log('====================================================\n');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
