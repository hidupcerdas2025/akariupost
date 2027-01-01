// fb-link-commenter.js
// Komentar link pertama Facebook Halaman untuk feed/reels/video jualan.
// fb-poster.js mencatat pekerjaan pending di fb-posted-index.json dengan
// dueAt sekitar 3 menit sesudah tayang. Skrip ringan ini dijadwalkan tiap
// menit, mengirim satu komentar Halaman berisi link dari _link.txt, lalu
// mencoba menyematkannya lewat Graph API. Hasil pin dicatat apa adanya:
// API komentar Meta tidak mendokumentasikan parameter pin, jadi status
// hanya "pinned" bila pembacaan ulang mengonfirmasi is_pinned=true.

require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const FB_PAGE_ID = process.env.FB_PAGE_ID;
const FB_PAGE_ACCESS_TOKEN = process.env.FB_PAGE_ACCESS_TOKEN;
const API_BASE = 'https://graph.facebook.com/v23.0';

const POSTED_INDEX_FILE = path.join(__dirname, 'fb-posted-index.json');
const LOG_FILE = path.join(__dirname, 'fb-link-commenter.log');
const LOCK_FILE = path.join(__dirname, 'fb-link-commenter.lock');
const MAX_ATTEMPTS = 5;
const RETRY_DELAY_MS = 5 * 60 * 1000;

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  console.log(line.trim());
  try { fs.appendFileSync(LOG_FILE, line); } catch (e) {}
}

function errorText(err) {
  const meta = err && err.response && err.response.data && err.response.data.error;
  if (meta) {
    return `${meta.message || 'Error Meta tanpa pesan'} (code ${meta.code ?? '-'}, subcode ${meta.error_subcode ?? '-'}, type ${meta.type || '-'})`;
  }
  if (err && err.response && err.response.data) {
    return typeof err.response.data === 'string' ? err.response.data : JSON.stringify(err.response.data);
  }
  return err && err.message ? err.message : String(err);
}

function loadIndex() {
  if (!fs.existsSync(POSTED_INDEX_FILE)) return [];
  const raw = fs.readFileSync(POSTED_INDEX_FILE, 'utf-8');
  if (!raw.trim()) return [];
  const data = JSON.parse(raw);
  return Array.isArray(data) ? data : [];
}

function saveIndex(index) {
  const tmp = `${POSTED_INDEX_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(index, null, 2));
  fs.renameSync(tmp, POSTED_INDEX_FILE);
}

let lockOwned = false;
function acquireLock() {
  try {
    const fd = fs.openSync(LOCK_FILE, 'wx');
    fs.closeSync(fd);
    lockOwned = true;
    return true;
  } catch (err) {
    if (err.code !== 'EEXIST') return true;
    try {
      if (Date.now() - fs.statSync(LOCK_FILE).mtimeMs > 30 * 60 * 1000) {
        fs.writeFileSync(LOCK_FILE, String(Date.now()));
        lockOwned = true;
        return true;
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

function normalizeAffiliateLink(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>"']*)?/i);
  if (!match) return '';
  return match[0].replace(/[.,;:!?)\]}]+$/, '');
}

function linkCommentText(affiliateLink) {
  return `Link produknya di sini ya: ${affiliateLink}`;
}

async function findExistingOwnLinkComment(postId, affiliateLink) {
  const res = await axios.get(`${API_BASE}/${postId}/comments`, {
    params: {
      fields: 'id,message,from',
      filter: 'toplevel',
      limit: 100,
      access_token: FB_PAGE_ACCESS_TOKEN,
    },
  });
  const comments = res.data.data || [];
  return comments.find((comment) =>
    comment.from &&
    String(comment.from.id) === String(FB_PAGE_ID) &&
    String(comment.message || '').includes(affiliateLink)
  ) || null;
}

async function postTopLevelComment(postId, text) {
  const res = await axios.post(`${API_BASE}/${postId}/comments`, null, {
    params: { message: text, access_token: FB_PAGE_ACCESS_TOKEN },
  });
  if (!res.data.id) throw new Error('Meta tidak mengembalikan ID komentar link.');
  return res.data.id;
}

async function tryPinComment(commentId) {
  await axios.post(`${API_BASE}/${commentId}`, null, {
    params: { is_pinned: true, access_token: FB_PAGE_ACCESS_TOKEN },
  });

  // Jangan mengklaim tersemat hanya karena POST diterima. Baca ulang bila
  // field-nya tersedia; bila Meta menolak field itu, statusnya belum
  // terverifikasi dan perlu dilihat di Halaman.
  try {
    const res = await axios.get(`${API_BASE}/${commentId}`, {
      params: { fields: 'id,is_pinned', access_token: FB_PAGE_ACCESS_TOKEN },
    });
    if (res.data.is_pinned === true) return 'pinned';
    if (res.data.is_pinned === false) return 'not-pinned';
  } catch (err) {
    log(`[PIN] Komentar ${commentId}: POST pin diterima, verifikasi is_pinned gagal: ${errorText(err)}`);
  }
  return 'pin-unverified';
}

function isDue(entry, now) {
  const job = entry.linkComment;
  if (!job || job.status !== 'pending') return false;
  if (!entry.postId || !normalizeAffiliateLink(entry.affiliateLink)) return false;
  if (!['feed', 'reels', 'video'].includes(entry.postFormat)) return false;
  const dueAt = new Date(job.dueAt || entry.postedAt).getTime();
  return Number.isFinite(dueAt) && dueAt <= now;
}

async function processEntry(entry) {
  entry.affiliateLink = normalizeAffiliateLink(entry.affiliateLink);
  const job = entry.linkComment;
  job.attempts = (job.attempts || 0) + 1;
  job.lastAttemptAt = new Date().toISOString();

  try {
    let commentId = job.commentId || '';
    if (!commentId) {
      const existing = await findExistingOwnLinkComment(entry.postId, entry.affiliateLink);
      if (existing) {
        commentId = existing.id;
        log(`[LINK] Post ${entry.postId}: komentar link Halaman sudah ada (${commentId}), tidak dibuat dobel.`);
      } else {
        commentId = await postTopLevelComment(entry.postId, linkCommentText(entry.affiliateLink));
        log(`[LINK] Post ${entry.postId}: komentar link pertama terkirim (${commentId}).`);
      }
      job.commentId = commentId;
      job.commentPostedAt = job.commentPostedAt || new Date().toISOString();
    }

    try {
      job.pinStatus = await tryPinComment(commentId);
      if (job.pinStatus === 'pinned') {
        log(`[PIN] Komentar ${commentId} terverifikasi tersemat.`);
      } else {
        log(`[PIN] Komentar ${commentId}: status pin ${job.pinStatus}, cek tampilan Halaman.`);
      }
    } catch (err) {
      job.pinStatus = 'pin-failed';
      job.pinError = errorText(err).slice(0, 500);
      log(`[PIN] Komentar ${commentId} gagal disematkan lewat API: ${job.pinError}`);
    }

    job.status = 'done';
    job.completedAt = new Date().toISOString();
    delete job.lastError;
  } catch (err) {
    job.lastError = errorText(err).slice(0, 500);
    if (job.attempts >= MAX_ATTEMPTS) {
      job.status = 'failed';
      log(`[LINK] Post ${entry.postId}: gagal ${job.attempts}x, berhenti mencoba. ${job.lastError}`);
    } else {
      job.dueAt = new Date(Date.now() + RETRY_DELAY_MS).toISOString();
      log(`[LINK] Post ${entry.postId}: gagal percobaan ${job.attempts}, coba lagi 5 menit. ${job.lastError}`);
    }
  }
}

async function main() {
  if (!FB_PAGE_ID || !FB_PAGE_ACCESS_TOKEN) {
    log('ERROR: FB_PAGE_ID/FB_PAGE_ACCESS_TOKEN belum diisi di .env');
    return;
  }
  if (!acquireLock()) return;

  try {
    const index = loadIndex();
    const due = index.filter((entry) => isDue(entry, Date.now()));
    if (due.length === 0) return;

    log(`=== Menjalankan FB Link Commenter: ${due.length} pekerjaan jatuh tempo ===`);
    for (const entry of due) {
      await processEntry(entry);
      saveIndex(index);
    }
  } finally {
    releaseLock();
  }
}

main().catch((err) => log(`ERROR tak terduga: ${errorText(err)}`));
