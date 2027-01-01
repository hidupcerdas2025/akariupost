// queue-order.js
// Urutan antrean AkariuPost 0.5.13: manual > manifest antrean > nomor paket.
// State persisten: queue-order-state.json di folder proyek profil.
// Manifest di queue/<platform> diimpor sekali lalu diarsipkan ke
// queue-manifest-archive/<platform> di folder proyek.

const fs = require('fs');
const path = require('path');

const CHANNELS = ['threads', 'instagram', 'facebook'];
// Nama baku antrean-*.txt. Alias daftar-antrean*.txt diterima sebagai
// pengaman agar kesalahan nama agen tidak berubah menjadi konten teks.
const MANIFEST_RE = /^(?:antrean|daftar[-_]antrean)(?:[-_].+)?\.txt$/i;

function isManifestFile(fileName) {
  return MANIFEST_RE.test(path.basename(String(fileName || '')));
}

function stripKnownExtension(name) {
  return String(name || '').trim().replace(/\.(txt|jpg|jpeg|png|mp4)$/i, '');
}

// Nama kelompok yang dipakai poster. IG/FB mempertahankan akhiran jenis
// (_feed/_reels/_video/_story), Threads mempertahankan nama utas tanpa
// _partN/_reply.
function canonicalPackageName(rawName, channel) {
  let name = stripKnownExtension(rawName);
  if (channel === 'instagram' || channel === 'facebook') {
    name = name.replace(/_(?:link|noreply)$/i, '');
    name = name.replace(/_slide\d+$/i, '');
    // Bila manifest menulis nama_feed_link, hasil di atas nama_feed.
    name = name.replace(/_(?:link|noreply)$/i, '');
  } else {
    name = name.replace(/_reply$/i, '');
    name = name.replace(/_slide\d+$/i, '');
    name = name.replace(/_part\d+$/i, '');
    name = name.replace(/_reply$/i, '');
  }
  return name.trim();
}

function packageAliases(rawName, channel) {
  const canonical = canonicalPackageName(rawName, channel);
  const aliases = new Set([canonical.toLowerCase()]);
  if (channel === 'instagram' || channel === 'facebook') {
    const withoutType = canonical.replace(/_(?:feed|reels|video|story)$/i, '');
    aliases.add(withoutType.toLowerCase());
  }
  return aliases;
}

function namesMatch(a, b, channel) {
  const aa = packageAliases(a, channel);
  const bb = packageAliases(b, channel);
  for (const x of aa) if (bb.has(x)) return true;
  // Manifest boleh menulis nama tanpa akhiran jenis, sedangkan kelompok
  // queue memakai _reels/_feed/_video/_story (dan sebaliknya).
  const ca = canonicalPackageName(a, channel).toLowerCase();
  const cb = canonicalPackageName(b, channel).toLowerCase();
  return ca.startsWith(`${cb}_`) || cb.startsWith(`${ca}_`);
}

function validDateString(value) {
  const s = String(value || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return s;
}

function normalizeType(value, packageName) {
  const raw = String(value || '').trim().toLowerCase();
  const aliases = {
    teks: 'text', text: 'text', feed: 'feed', foto: 'feed', gambar: 'feed',
    carousel: 'feed', 'multi-foto': 'feed', reels: 'reels', reel: 'reels',
    video: 'video', story: 'story', utas: 'thread', thread: 'thread',
  };
  if (aliases[raw]) return aliases[raw];
  const name = String(packageName || '').toLowerCase();
  if (name.endsWith('_reels')) return 'reels';
  if (name.endsWith('_video')) return 'video';
  if (name.endsWith('_story')) return 'story';
  if (name.endsWith('_feed')) return 'feed';
  return raw || 'text';
}

function parseManifest(content, channel) {
  const entries = [];
  const errors = [];
  const lines = String(content || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const parts = trimmed.split('|').map((p) => p.trim());
    if (parts.length < 2 || !parts[1]) {
      errors.push(`baris ${idx + 1}: format harus urutan|nama_paket|jenis|tanggal_target`);
      return;
    }
    const order = Number.parseInt(parts[0], 10);
    const name = canonicalPackageName(parts[1], channel);
    if (!name) {
      errors.push(`baris ${idx + 1}: nama paket kosong`);
      return;
    }
    const targetDate = validDateString(parts[3] || '');
    if (parts[3] && !targetDate) {
      errors.push(`baris ${idx + 1}: tanggal_target tidak valid (${parts[3]}), diabaikan`);
    }
    entries.push({
      order: Number.isFinite(order) ? order : idx + 1,
      line: idx + 1,
      name,
      type: normalizeType(parts[2], name),
      targetDate,
    });
  });
  entries.sort((a, b) => (a.order - b.order) || (a.line - b.line));
  return { entries, errors };
}

// FNV-1a 64-bit; algoritme yang sama dipakai backend Rust agar manifest
// yang sama tidak diimpor ulang oleh aplikasi maupun poster.
function contentHash(content) {
  let hash = 14695981039346656037n;
  const prime = 1099511628211n;
  const mask = (1n << 64n) - 1n;
  const buf = Buffer.from(String(content || ''), 'utf8');
  for (const byte of buf) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

function emptyChannelState() {
  return { manualOrder: [], manifestEntries: [], importedManifests: [], nextSeq: 1 };
}

function defaultState() {
  return {
    version: 1,
    channels: {
      threads: emptyChannelState(),
      instagram: emptyChannelState(),
      facebook: emptyChannelState(),
    },
  };
}

function normalizeState(raw) {
  const state = defaultState();
  if (!raw || typeof raw !== 'object') return state;
  state.version = 1;
  for (const channel of CHANNELS) {
    const src = raw.channels && raw.channels[channel];
    if (!src || typeof src !== 'object') continue;
    const dst = state.channels[channel];
    dst.manualOrder = Array.isArray(src.manualOrder)
      ? src.manualOrder.map((x) => canonicalPackageName(x, channel)).filter(Boolean)
      : [];
    dst.manifestEntries = Array.isArray(src.manifestEntries)
      ? src.manifestEntries.filter((e) => e && e.name).map((e, i) => ({
        name: canonicalPackageName(e.name, channel),
        type: normalizeType(e.type, e.name),
        targetDate: validDateString(e.targetDate || ''),
        manifest: String(e.manifest || ''),
        order: Number.isFinite(Number(e.order)) ? Number(e.order) : i + 1,
        seq: Number.isFinite(Number(e.seq)) ? Number(e.seq) : i + 1,
        importedAt: String(e.importedAt || ''),
      }))
      : [];
    dst.importedManifests = Array.isArray(src.importedManifests)
      ? src.importedManifests.filter((e) => e && e.hash).map((e) => ({
        file: String(e.file || ''),
        hash: String(e.hash),
        importedAt: String(e.importedAt || ''),
        archivedTo: String(e.archivedTo || ''),
      }))
      : [];
    const maxSeq = dst.manifestEntries.reduce((m, e) => Math.max(m, e.seq || 0), 0);
    dst.nextSeq = Math.max(Number(src.nextSeq) || 1, maxSeq + 1);
  }
  return state;
}

function readState(stateFile, log) {
  if (!stateFile || !fs.existsSync(stateFile)) return defaultState();
  try {
    const raw = fs.readFileSync(stateFile, 'utf8');
    if (!raw.trim()) return defaultState();
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    if (log) log(`PERINGATAN: queue-order-state.json tidak terbaca (${err.message}). Dicadangkan ke .bak, urutan manifest/manual direset.`);
    try { fs.copyFileSync(stateFile, `${stateFile}.${Date.now()}.bak`); } catch (e) {}
    return defaultState();
  }
}

function writeStateAtomic(stateFile, state) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  const tmp = `${stateFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(normalizeState(state), null, 2));
  fs.renameSync(tmp, stateFile);
}

function archiveManifest(sourcePath, archiveDir) {
  fs.mkdirSync(archiveDir, { recursive: true });
  const ext = path.extname(sourcePath);
  const stem = path.basename(sourcePath, ext);
  let dest = path.join(archiveDir, path.basename(sourcePath));
  if (fs.existsSync(dest)) {
    dest = path.join(archiveDir, `${stem}-${new Date().toISOString().replace(/[:.]/g, '-')}${ext}`);
  }
  try {
    fs.renameSync(sourcePath, dest);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    fs.copyFileSync(sourcePath, dest);
    fs.unlinkSync(sourcePath);
  }
  return dest;
}

// Impor semua manifest yang ada di queue platform. Mengembalikan state
// terbaru. Manifest yang hash-nya sudah tercatat tidak diimpor ulang,
// tetapi tetap diarsipkan agar tidak tertinggal di queue.
function importManifests({ queueDir, stateFile, archiveDir, channel, log }) {
  const state = readState(stateFile, log);
  if (!queueDir || !fs.existsSync(queueDir)) return state;
  const channelState = state.channels[channel];
  const files = fs.readdirSync(queueDir)
    .filter((name) => isManifestFile(name))
    .filter((name) => {
      try { return fs.statSync(path.join(queueDir, name)).isFile(); } catch (e) { return false; }
    })
    .sort((a, b) => a.localeCompare(b));
  if (files.length === 0) return state;

  let changed = false;
  for (const fileName of files) {
    const fullPath = path.join(queueDir, fileName);
    let content = '';
    try {
      content = fs.readFileSync(fullPath, 'utf8');
    } catch (err) {
      if (log) log(`PERINGATAN: manifest ${fileName} tidak bisa dibaca (${err.message}); dibiarkan di queue.`);
      continue;
    }
    const hash = contentHash(content);
    const already = channelState.importedManifests.some((m) => m.hash === hash);
    let archivedTo = '';
    if (!already) {
      const parsed = parseManifest(content, channel);
      for (const error of parsed.errors) {
        if (log) log(`PERINGATAN manifest ${fileName}: ${error}.`);
      }
      const importedAt = new Date().toISOString();
      for (const entry of parsed.entries) {
        const existing = channelState.manifestEntries.find((e) => namesMatch(e.name, entry.name, channel));
        if (existing) {
          // Koreksi metadata dari batch berikutnya tidak menggeser posisi
          // yang sudah terimpor; urutan manual tetap mengalahkan semuanya.
          existing.type = entry.type || existing.type;
          existing.targetDate = entry.targetDate || existing.targetDate;
        } else {
          channelState.manifestEntries.push({
            name: entry.name,
            type: entry.type,
            targetDate: entry.targetDate,
            manifest: fileName,
            order: entry.order,
            seq: channelState.nextSeq++,
            importedAt,
          });
        }
      }
      channelState.importedManifests.push({ file: fileName, hash, importedAt, archivedTo: '' });
      changed = true;
      if (log) log(`Manifest antrean ${fileName} diimpor: ${parsed.entries.length} paket (${channel}).`);
    } else if (log) {
      log(`Manifest antrean ${fileName} sudah pernah diimpor; tidak diimpor ulang.`);
    }

    // Simpan state sebelum manifest dipindah: bila proses mati di tengah,
    // urutan yang sudah terimpor tidak hilang bersama file arsipnya.
    if (changed) {
      writeStateAtomic(stateFile, state);
      changed = false;
    }
    try {
      archivedTo = archiveManifest(fullPath, archiveDir);
      const record = channelState.importedManifests.find((m) => m.hash === hash);
      if (record && archivedTo) {
        record.archivedTo = archivedTo;
        changed = true;
      }
      if (log) log(`Manifest antrean ${fileName} diarsipkan ke ${archivedTo}.`);
    } catch (err) {
      if (log) log(`PERINGATAN: manifest ${fileName} gagal diarsipkan (${err.message}); file tetap dikecualikan dari postingan.`);
    }
  }

  if (changed) writeStateAtomic(stateFile, state);
  return state;
}

function findEntry(entries, packageName, channel) {
  return (entries || []).find((e) => namesMatch(e.name, packageName, channel)) || null;
}

function existingOrderKey(candidate) {
  const m = String(candidate.id || '').match(/^(\d{8}-\d{2})-/);
  return m ? [1, m[1]] : [0, ''];
}

function annotateCandidate(candidate, channelState, channel) {
  const manualIndex = channelState.manualOrder.findIndex((name) => namesMatch(name, candidate.id, channel));
  const manifestEntry = findEntry(channelState.manifestEntries, candidate.id, channel);
  return {
    ...candidate,
    manualIndex,
    manifestEntry,
    manifestSeq: manifestEntry ? manifestEntry.seq : null,
    targetDate: manifestEntry ? manifestEntry.targetDate : '',
    queueType: manifestEntry && manifestEntry.type ? manifestEntry.type : candidate.queueType,
    orderSource: manualIndex >= 0 ? 'manual' : (manifestEntry ? 'manifest' : 'nomor'),
  };
}

function compareCandidates(a, b) {
  const tier = (c) => (c.resume ? -1 : (c.manualIndex >= 0 ? 0 : (c.manifestEntry ? 1 : 2)));
  const ta = tier(a); const tb = tier(b);
  if (ta !== tb) return ta - tb;
  if (ta === 0 && a.manualIndex !== b.manualIndex) return a.manualIndex - b.manualIndex;
  if (ta === 1 && a.manifestSeq !== b.manifestSeq) return a.manifestSeq - b.manifestSeq;
  if (ta === 2) {
    const ka = existingOrderKey(a); const kb = existingOrderKey(b);
    if (ka[0] !== kb[0]) return ka[0] - kb[0];
    if (ka[1] !== kb[1]) return ka[1] < kb[1] ? -1 : 1;
  }
  const timeDiff = (a.time || 0) - (b.time || 0);
  if (timeDiff !== 0) return timeDiff;
  return String(a.id).localeCompare(String(b.id));
}

function sortCandidates(candidates, state, channel) {
  const channelState = (state && state.channels && state.channels[channel]) || emptyChannelState();
  return candidates
    .map((candidate) => annotateCandidate(candidate, channelState, channel))
    .sort(compareCandidates);
}

function todayInJakarta(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function isEligibleOn(targetDate, dateString) {
  const target = validDateString(targetDate || '');
  if (!target) return true;
  return dateString >= target;
}

function postedNameSet(indexEntries, channel) {
  const names = [];
  for (const entry of indexEntries || []) {
    if (entry && entry.name) names.push(canonicalPackageName(entry.name, channel));
  }
  return names;
}

function isDuplicate(packageName, postedNames, channel) {
  return (postedNames || []).some((name) => namesMatch(name, packageName, channel));
}

// Pilih paket pertama yang boleh tayang hari ini. Paket target masa depan
// dan paket dobel dilewati (tidak membuang slot), tetapi urutan relatif
// paket eligible tetap mengikuti manual > manifest > nomor paket.
function selectNextCandidate(candidates, state, channel, options = {}) {
  const today = options.today || todayInJakarta(options.now || new Date());
  const postedNames = options.postedNames || [];
  const sorted = sortCandidates(candidates, state, channel);
  const skipped = [];
  for (const candidate of sorted) {
    const duplicate = !candidate.resume && isDuplicate(candidate.id, postedNames, channel);
    if (duplicate) {
      skipped.push({ candidate, reason: 'dobel' });
      continue;
    }
    if (!candidate.resume && !isEligibleOn(candidate.targetDate, today)) {
      skipped.push({ candidate, reason: 'belum-jatuh-tempo' });
      continue;
    }
    return { item: candidate, skipped, sorted };
  }
  return { item: null, skipped, sorted };
}

module.exports = {
  CHANNELS,
  isManifestFile,
  canonicalPackageName,
  namesMatch,
  validDateString,
  normalizeType,
  parseManifest,
  contentHash,
  defaultState,
  normalizeState,
  readState,
  writeStateAtomic,
  importManifests,
  sortCandidates,
  todayInJakarta,
  isEligibleOn,
  postedNameSet,
  isDuplicate,
  selectNextCandidate,
};
