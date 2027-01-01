// fb-poster.js
// MESIN AUTO-POST FACEBOOK HALAMAN (Pages API resmi)
// Mendukung bahan di QUEUE_FOLDER_FB (subfolder facebook):
// 1. nama.txt saja                       -> postingan teks (link di teks boleh)
// 2. nama_feed.txt + nama_feed.jpg/png   -> satu foto
// 3. nama_feed.txt + nama_feed_slide1.jpg, slide2, ... -> multi-foto
//    (upload published=false lalu /feed dengan attached_media)
// 4. nama_video.txt + nama_video.mp4     -> video feed lewat file_url R2
// 5. nama_reels.txt + nama_reels.mp4     -> reels alur 3 tahap video_reels
//    (start -> upload ke rupload.facebook.com dengan header file_url
//     R2 + Authorization OAuth page token -> finish PUBLISHED)
// 6. nama_feed_link.txt (opsional)       -> link affiliate disimpan di
//    fb-posted-index.json untuk fb-responder.js. Untuk feed/reels/video,
//    fb-link-commenter.js mengirim komentar link pertama sekitar
//    3 menit sesudah tayang lalu mencoba menyematkannya.
// Jalur token: Page Access Token (graph.facebook.com). Media gambar/video
// diupload dulu ke Cloudflare R2, Meta mengambilnya dari URL publik,
// file R2 dibersihkan sesudah tayang. File state dipisah dari channel
// lain (fb-posted-index.json, fb-failed-items.json, failed/facebook).
// Jadwal native Meta (scheduled_publish_time) BELUM termasuk versi ini;
// jam tayang mengikuti Task Scheduler di mesin ini.

require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const queueOrder = require('./queue-order');

// Konfigurasi Folder & File
const QUEUE_DIR = process.env.QUEUE_FOLDER_FB || path.join(__dirname, 'queue', 'facebook');
const POSTED_DIR = process.env.POSTED_FOLDER_FB || path.join(__dirname, 'posted', 'facebook');
const FAILED_DIR = path.join(__dirname, 'failed', 'facebook');

const LOG_FILE = path.join(__dirname, 'fb-poster.log');
const POSTED_INDEX_FILE = path.join(__dirname, 'fb-posted-index.json');
const FAILED_ITEMS_FILE = path.join(__dirname, 'fb-failed-items.json');
const LOCK_FILE = path.join(__dirname, 'fb-poster.lock');
const QUEUE_ORDER_STATE_FILE = path.join(__dirname, 'queue-order-state.json');
const QUEUE_MANIFEST_ARCHIVE_DIR = path.join(__dirname, 'queue-manifest-archive', 'facebook');

const MAX_FAILURES = 3;
const HTTP_TIMEOUT_MS = 120 * 1000; // upload video/reels bisa lebih lama
const MAX_MULTI_PHOTOS = 30;

const IMAGE_EXTS = ['.jpg', '.jpeg', '.png']; // Facebook menerima PNG
const VIDEO_EXTS = ['.mp4'];

// Kredensial Pages API
const FB_PAGE_ID = process.env.FB_PAGE_ID;
const FB_PAGE_ACCESS_TOKEN = process.env.FB_PAGE_ACCESS_TOKEN;
const API_BASE = 'https://graph.facebook.com/v23.0';

const R2_PUBLIC_URL_BASE = (process.env.R2_PUBLIC_URL_BASE || '').replace(/\/$/, '');

// Inisialisasi Cloudflare R2
const r2Client = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

// ====================================================
// FUNGSI BANTUAN (HELPER)
// ====================================================
function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  console.log(line.trim());
  try { fs.appendFileSync(LOG_FILE, line); } catch (e) {}
}

function errMsg(err) {
  if (err && err.response && err.response.data) {
    return typeof err.response.data === 'string' ? err.response.data : JSON.stringify(err.response.data);
  }
  return err && err.message ? err.message : String(err);
}

function readJsonSafe(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    const raw = fs.readFileSync(file, 'utf-8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (err) {
    log(`PERINGATAN: ${path.basename(file)} korup. Dicadangkan ke .bak`);
    try { fs.copyFileSync(file, `${file}.${Date.now()}.bak`); } catch (e) {}
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

function readTextSafe(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return '';
  try { return fs.readFileSync(filePath, 'utf-8').trim(); }
  catch (err) { return ''; }
}

function normalizeAffiliateLink(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>"']*)?/i);
  if (!match) return '';
  return match[0].replace(/[.,;:!?)\]}]+$/, '');
}

// ====================================================
// CEK KELENGKAPAN .env
// ====================================================
function checkEnv() {
  const required = [
    'FB_PAGE_ID', 'FB_PAGE_ACCESS_TOKEN',
    'R2_ACCOUNT_ID', 'R2_BUCKET_NAME', 'R2_PUBLIC_URL_BASE',
    'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY',
    'QUEUE_FOLDER_FB', 'POSTED_FOLDER_FB',
  ];
  const missing = required.filter((k) => !process.env[k] || process.env[k].trim() === '');
  if (missing.length > 0) {
    log(`ERROR: variabel .env belum diisi: ${missing.join(', ')}`);
    return false;
  }
  return true;
}

// ====================================================
// SISTEM LOCK
// ====================================================
let lockOwned = false;
function acquireLock() {
  try {
    const fd = fs.openSync(LOCK_FILE, 'wx');
    fs.closeSync(fd);
    lockOwned = true; return true;
  } catch (err) {
    if (err.code !== 'EEXIST') return true;
    try {
      if (Date.now() - fs.statSync(LOCK_FILE).mtimeMs > 2 * 60 * 60 * 1000) {
        fs.writeFileSync(LOCK_FILE, String(Date.now()));
        lockOwned = true; return true;
      }
    } catch (e) {}
    return false;
  }
}
function releaseLock() {
  if (!lockOwned) return;
  try { fs.unlinkSync(LOCK_FILE); } catch (e) {}
  lockOwned = false;
}

// ====================================================
// 1. SCAN FOLDER QUEUE (FB VERSION)
// Nama kelompok mempertahankan akhiran jenis (_feed/_video/_reels),
// sama seperti ig-poster. Teks saja tanpa akhiran = postingan teks.
// ====================================================
function scanQueue() {
  if (!fs.existsSync(QUEUE_DIR)) throw new Error(`Folder queue tidak ada: ${QUEUE_DIR}`);

  const groups = {};

  for (const fileName of fs.readdirSync(QUEUE_DIR)) {
    if (queueOrder.isManifestFile(fileName)) continue;
    const fullPath = path.join(QUEUE_DIR, fileName);
    if (!fs.statSync(fullPath).isFile()) continue;

    const ext = path.extname(fileName).toLowerCase();
    let baseName = path.basename(fileName, ext);

    // 1. Cek apakah ini file link affiliate
    let isLink = false;
    let isNoReply = false;
    if (baseName.toLowerCase().endsWith('_noreply')) {
      isNoReply = true;
      baseName = baseName.replace(/_noreply$/i, '');
    }
    if (baseName.toLowerCase().endsWith('_link')) {
      isLink = true;
      baseName = baseName.replace(/_link$/i, '');
    }

    // 2. Cek nomor slide (multi-foto)
    let slideNum = 1;
    const slideMatch = baseName.match(/_slide(\d+)$/i);
    if (slideMatch) {
      slideNum = parseInt(slideMatch[1], 10);
      baseName = baseName.replace(/_slide\d+$/i, '');
    }

    // 3. Tentukan jenis dari akhiran nama kelompok
    let type = 'text'; // nama.txt saja
    if (baseName.toLowerCase().endsWith('_reels')) type = 'reels';
    else if (baseName.toLowerCase().endsWith('_video')) type = 'video';
    else if (baseName.toLowerCase().endsWith('_feed')) type = 'feed';

    const fileTime = fs.statSync(fullPath).mtimeMs;

    if (!groups[baseName]) {
      groups[baseName] = { type, earliestTime: fileTime, slides: [] };
    } else if (fileTime < groups[baseName].earliestTime) {
      groups[baseName].earliestTime = fileTime;
    }

    if (isNoReply) {
      groups[baseName].noReply = true;
      groups[baseName].noReplyPath = fullPath;
    } else if (isLink) {
      groups[baseName].linkPath = fullPath;
    } else if (ext === '.txt') {
      groups[baseName].txtPath = fullPath;
    } else if (IMAGE_EXTS.includes(ext) || VIDEO_EXTS.includes(ext)) {
      groups[baseName].slides.push({ path: fullPath, ext, num: slideNum });
    }
  }

  for (const g of Object.values(groups)) {
    g.slides.sort((a, b) => a.num - b.num);
  }

  return groups;
}

// Urutan tayang 0.5.13: manual > manifest antrean > nomor paket.
// Paket lama tanpa nomor tetap sebelum paket bernomor di kelompok
// tidak terdaftar. Manifest diimpor ke queue-order-state.json lalu
// diarsipkan; file manifest sendiri tidak pernah jadi postingan.
function getNextItem() {
  const state = queueOrder.importManifests({
    queueDir: QUEUE_DIR,
    stateFile: QUEUE_ORDER_STATE_FILE,
    archiveDir: QUEUE_MANIFEST_ARCHIVE_DIR,
    channel: 'facebook',
    log,
  });
  const groups = scanQueue();
  const candidates = [];

  for (const [id, group] of Object.entries(groups)) {
    if (!group.txtPath && group.slides.length === 0) continue;
    candidates.push({ id, group, time: group.earliestTime, queueType: group.type });
  }

  if (candidates.length === 0) return null;
  const postedNames = queueOrder.postedNameSet(readJsonSafe(POSTED_INDEX_FILE, []), 'facebook');
  const { item, skipped } = queueOrder.selectNextCandidate(candidates, state, 'facebook', { postedNames });
  for (const skip of skipped) {
    if (skip.reason === 'dobel') {
      log(`[ANTI-DOBEL] ${skip.candidate.id} dilewati: nama dasar sudah ada di riwayat tayang Facebook. File dibiarkan di queue.`);
    } else if (skip.reason === 'belum-jatuh-tempo') {
      log(`[ANTREAN] ${skip.candidate.id} belum boleh tayang sebelum ${skip.candidate.targetDate}; slot dipakai paket eligible berikutnya bila ada.`);
    }
  }
  return item;
}

// ====================================================
// 2. CLOUDFLARE R2
// ====================================================
async function uploadMedia(mediaPath, ext) {
  const isVideo = VIDEO_EXTS.includes(ext);
  const safeName = path.basename(mediaPath).replace(/[^a-zA-Z0-9._-]/g, '_');
  const objectKey = `fb-auto/${Date.now()}-${safeName}`;

  log(`Upload ke R2: ${path.basename(mediaPath)}...`);
  await r2Client.send(new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: objectKey,
    Body: fs.readFileSync(mediaPath),
    ContentType: isVideo ? 'video/mp4' : (ext === '.png' ? 'image/png' : 'image/jpeg'),
  }));

  return { url: `${R2_PUBLIC_URL_BASE}/${objectKey}`, objectKey };
}

async function deleteFromR2(objectKey) {
  if (!objectKey) return;
  try {
    await r2Client.send(new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: objectKey }));
    log(`[OK] File dihapus dari R2: ${objectKey}`);
  } catch (err) {
    log(`[Peringatan] Gagal menghapus R2: ${errMsg(err)}`);
  }
}

// ====================================================
// 3. META PAGES API
// ====================================================
async function graphPost(edge, params) {
  const res = await axios.post(`${API_BASE}/${FB_PAGE_ID}/${edge}`, null, {
    params: { ...params, access_token: FB_PAGE_ACCESS_TOKEN },
    timeout: HTTP_TIMEOUT_MS,
  });
  return res.data;
}

async function postText(text) {
  const data = await graphPost('feed', { message: text });
  return data.id;
}

async function postSinglePhoto(mediaUrl, text) {
  const params = { url: mediaUrl };
  if (text) params.caption = text;
  const data = await graphPost('photos', params);
  // /photos mengembalikan post_id (id postingan feed) dan id foto.
  return data.post_id || data.id;
}

async function postMultiPhoto(mediaUrls, text) {
  const attached = {};
  for (let i = 0; i < mediaUrls.length; i++) {
    const data = await graphPost('photos', { url: mediaUrls[i], published: false });
    if (!data.id) throw new Error(`Upload foto ke-${i + 1} tidak mengembalikan id.`);
    attached[`attached_media[${i}]`] = JSON.stringify({ media_fbid: data.id });
    log(`Foto ${i + 1}/${mediaUrls.length} terupload (belum diterbitkan).`);
  }
  const params = { ...attached };
  if (text) params.message = text;
  const data = await graphPost('feed', params);
  return data.id;
}

async function postVideoFeed(mediaUrl, text) {
  const params = { file_url: mediaUrl };
  if (text) params.description = text;
  const data = await graphPost('videos', params);
  return data.id;
}

// Reels alur 3 tahap: start -> upload (rupload, header file_url) -> finish.
async function postReels(mediaUrl, text) {
  const start = await graphPost('video_reels', { upload_phase: 'start' });
  const videoId = start.video_id;
  const uploadUrl = start.upload_url;
  if (!videoId || !uploadUrl) throw new Error('Tahap start reels tidak mengembalikan video_id/upload_url.');

  log(`Reels start OK (video_id ${videoId}), upload dari R2...`);
  await axios.post(uploadUrl, null, {
    headers: {
      Authorization: `OAuth ${FB_PAGE_ACCESS_TOKEN}`,
      file_url: mediaUrl,
    },
    timeout: HTTP_TIMEOUT_MS,
  });

  const params = { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED' };
  if (text) params.description = text;
  const finish = await graphPost('video_reels', params);
  if (finish.success === false) throw new Error(`Tahap finish reels ditolak: ${JSON.stringify(finish)}`);
  return videoId;
}

// ====================================================
// 4. LOGIKA POSTING
// ====================================================
async function postToFacebook({ type, text, slides }) {
  const uploadedKeys = [];

  try {
    if (type === 'text') {
      if (slides.length > 0) throw new Error('Bahan teks saja tidak boleh ada media; pakai akhiran _feed/_video/_reels untuk media.');
      if (!text) throw new Error('Postingan teks kosong. Isi file .txt-nya dulu.');
      log('Membuat postingan teks FB...');
      return await postText(text);
    }

    if (slides.length === 0) throw new Error(`Bahan _${type} belum ada file medianya.`);

    if (type === 'feed') {
      const nonImage = slides.find((s) => !IMAGE_EXTS.includes(s.ext));
      if (nonImage) throw new Error(`Bahan _feed harus gambar (.jpg/.png), bukan ${path.basename(nonImage.path)}. Video pakai _video atau _reels.`);
      if (slides.length > MAX_MULTI_PHOTOS) throw new Error(`Maksimal ${MAX_MULTI_PHOTOS} foto per postingan multi-foto.`);

      const urls = [];
      for (const s of slides) {
        const uploaded = await uploadMedia(s.path, s.ext);
        uploadedKeys.push(uploaded.objectKey);
        urls.push(uploaded.url);
      }
      if (urls.length === 1) {
        log('Membuat postingan satu foto FB...');
        return await postSinglePhoto(urls[0], text);
      }
      log(`Membuat postingan multi-foto FB (${urls.length} foto)...`);
      return await postMultiPhoto(urls, text);
    }

    // video / reels: tepat satu file .mp4
    if (slides.length > 1) throw new Error(`Bahan _${type} hanya boleh satu file video.`);
    if (!VIDEO_EXTS.includes(slides[0].ext)) throw new Error(`Bahan _${type} WAJIB berupa file video (.mp4).`);

    const uploaded = await uploadMedia(slides[0].path, slides[0].ext);
    uploadedKeys.push(uploaded.objectKey);

    if (type === 'reels') {
      log('Membuat reels FB (alur video_reels)...');
      return await postReels(uploaded.url, text);
    }
    log('Membuat video feed FB...');
    return await postVideoFeed(uploaded.url, text);
  } finally {
    for (const key of uploadedKeys) { await deleteFromR2(key); }
  }
}

// ====================================================
// 5. PROSES UTAMA & ERROR HANDLING
// ====================================================
function moveFilesToDir(destDir, filePaths) {
  try { if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true }); } catch (err) { return; }

  for (const p of filePaths) {
    if (!p || !fs.existsSync(p)) continue;
    const dest = path.join(destDir, path.basename(p));
    try { fs.renameSync(p, dest); }
    catch (err) {
      try { fs.copyFileSync(p, dest); fs.unlinkSync(p); } catch (e) {}
    }
  }
}

const NETWORK_ERROR_CODES = ['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'];
const SYSTEM_API_CODES = [190, 102, 4, 17, 32, 613, 9, 2];

function isSystemError(err) {
  if (!err) return false;
  const metaError = err.response?.data?.error;
  if (metaError && metaError.code) return SYSTEM_API_CODES.includes(metaError.code);
  if (!err.response && err.code && NETWORK_ERROR_CODES.includes(err.code)) return true;
  const status = err.response?.status;
  if (status === 401 || status === 403 || status === 429 || status >= 500) return true;
  if (err.$metadata?.httpStatusCode >= 500) return true;
  return false;
}

async function main() {
  log('=== Menjalankan FB Poster ===');
  if (!checkEnv()) return;
  if (!acquireLock()) { log('Proses bot sebelumnya masih berjalan.'); return; }

  try {
    const item = getNextItem();
    if (!item) { log('Antrean kosong. Selesai.'); return; }

    const { id, group } = item;

    try {
      const text = readTextSafe(group.txtPath);
      const rawAffiliateLink = readTextSafe(group.linkPath);
      const affiliateLink = normalizeAffiliateLink(rawAffiliateLink);
      if (rawAffiliateLink && rawAffiliateLink !== affiliateLink) {
        log(affiliateLink
          ? '[LINK] Isi _link.txt dinormalisasi menjadi URL saja.'
          : '[LINK] Isi _link.txt tidak mengandung URL yang terbaca; link affiliate dilewati.');
      }

      log(`Memposting [${id}] - Tipe: ${group.type.toUpperCase()}`);

      const postId = await postToFacebook({ type: group.type, text, slides: group.slides });

      // 1. Simpan ke database posted-index (dibaca Dashboard dan fb-responder)
      let index = readJsonSafe(POSTED_INDEX_FILE, []);
      if (!Array.isArray(index)) index = [];
      const postedAt = new Date();
      const entry = {
        name: id,
        postId: postId,
        type: affiliateLink ? 'jualan' : 'nonjualan',
        postFormat: group.type,
        captionText: text,
        affiliateLink: affiliateLink,
        noReply: !!group.noReply,
        postedAt: postedAt.toISOString()
      };
      if (affiliateLink && !group.noReply && ['feed', 'reels', 'video'].includes(group.type)) {
        entry.linkComment = {
          status: 'pending',
          dueAt: new Date(postedAt.getTime() + 3 * 60 * 1000).toISOString(),
          attempts: 0
        };
      }
      index.push(entry);
      writeJsonAtomic(POSTED_INDEX_FILE, index);

      // 2. Rapikan hitungan gagal & pindah file
      const fails = readJsonSafe(FAILED_ITEMS_FILE, {});
      if (fails[id]) { delete fails[id]; writeJsonAtomic(FAILED_ITEMS_FILE, fails); }

      const allFiles = [group.txtPath, group.linkPath, group.noReplyPath, ...group.slides.map(s => s.path)];
      moveFilesToDir(POSTED_DIR, allFiles);

      log(`[SUKSES] ${id} tayang di Facebook Halaman. Post ID: ${postId}`);

    } catch (err) {
      log(`[GAGAL] memproses ${id}: ${errMsg(err)}`);

      if (isSystemError(err)) {
        log('Kendala sistem/jaringan. File aman, akan dicoba di jadwal berikutnya.');
        return;
      }

      const fails = readJsonSafe(FAILED_ITEMS_FILE, {});
      fails[id] = { count: (fails[id]?.count || 0) + 1, err: errMsg(err).slice(0, 500) };
      writeJsonAtomic(FAILED_ITEMS_FILE, fails);

      if (fails[id].count >= MAX_FAILURES) {
        const allFiles = [group.txtPath, group.linkPath, group.noReplyPath, ...group.slides.map(s => s.path)];
        moveFilesToDir(FAILED_DIR, allFiles);
        log(`[DIPINDAHKAN] ${id} gagal ${MAX_FAILURES}x. Masuk folder failed/facebook.`);
      } else {
        log(`Kegagalan ke-${fails[id].count} dari ${MAX_FAILURES}.`);
      }
    }
  } finally {
    releaseLock();
  }
}

main().catch(err => log(`ERROR tak terduga: ${errMsg(err)}`));
