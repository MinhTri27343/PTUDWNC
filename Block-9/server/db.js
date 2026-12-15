const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { DATA } = require('./common');

fs.mkdirSync(path.join(DATA, 'ctl'), { recursive: true });

function open(file) {
  const db = new DatabaseSync(path.join(DATA, file));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
  return db;
}

const SENDER_SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY, video_id TEXT NOT NULL, version INTEGER NOT NULL, summary TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('READY','DONE')), completed_at INTEGER);
CREATE TABLE IF NOT EXISTS outbox (
  event_id TEXT PRIMARY KEY, job_id TEXT NOT NULL UNIQUE REFERENCES jobs(job_id), raw_body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','DELIVERED','DEAD')),
  next_attempt_at INTEGER NOT NULL, attempts_in_round INTEGER NOT NULL DEFAULT 0,
  replay_round INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS delivery_attempts (
  attempt_id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL REFERENCES outbox(event_id),
  round INTEGER NOT NULL, attempt_no INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('STARTED','ACKNOWLEDGED','RETRYABLE','REJECTED','UNKNOWN')),
  http_status INTEGER, error TEXT, started_at INTEGER NOT NULL, finished_at INTEGER);`;

const RECEIVER_SCHEMA = `
CREATE TABLE IF NOT EXISTS inbox (
  source TEXT NOT NULL, event_id TEXT NOT NULL, payload_hash TEXT NOT NULL, raw_body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RECEIVED','PROCESSED')),
  received_at INTEGER NOT NULL, processed_at INTEGER, PRIMARY KEY (source, event_id));
CREATE TABLE IF NOT EXISTS video_summaries (
  video_id TEXT PRIMARY KEY, version INTEGER NOT NULL, summary TEXT NOT NULL,
  applied_count INTEGER NOT NULL DEFAULT 0, last_event_id TEXT);
CREATE TABLE IF NOT EXISTS mailbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, to_addr TEXT NOT NULL,
  subject TEXT NOT NULL, body TEXT NOT NULL, sent_at INTEGER NOT NULL);`;

function openSender() { const db = open('sender.db'); db.exec(SENDER_SCHEMA); return db; }
function openReceiver() { const db = open('receiver.db'); db.exec(RECEIVER_SCHEMA); return db; }

// BEGIN IMMEDIATE ... COMMIT; ROLLBACK on throw. fn runs synchronously.
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
}

// Reset both DBs to fixtures (DELETE, not file removal, so running services stay valid).
function resetAll() {
  const s = openSender(), r = openReceiver();
  s.exec('DELETE FROM delivery_attempts; DELETE FROM outbox; DELETE FROM jobs;');
  s.exec(`INSERT INTO jobs VALUES
    ('J42','V7',1,'Bản tóm tắt video V7 (phiên bản 1): giới thiệu tổng quan về hệ thống giao sự kiện tin cậy.','READY',NULL),
    ('J43','V7',2,'Bản tóm tắt video V7 (phiên bản 2): bổ sung outbox, inbox và chữ ký webhook.','READY',NULL);`);
  r.exec('DELETE FROM inbox; DELETE FROM video_summaries; DELETE FROM mailbox;');
  for (const f of require('fs').readdirSync(path.join(DATA, 'ctl'))) require('fs').unlinkSync(path.join(DATA, 'ctl', f));
  s.close(); r.close();
}

module.exports = { openSender, openReceiver, tx, resetAll };
