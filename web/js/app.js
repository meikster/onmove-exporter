/**
 * Main application — UI controller.
 *
 * Wires the transport, protocol, driver and GPX modules to the DOM.
 */

import { SerialTransport } from "./transport.js";
import { KalenjiProtocol } from "./protocol.js";
import { allFilters, findDriver } from "./drivers/registry.js";
import { generateGPX, downloadFile } from "./gpx.js";

// ── State ──────────────────────────────────────────────────────────

let transport = null;
let protocol = null;
let driver = null;
let sessions = [];
let downloadedSessions = new Map(); // num → { blocks, points }

// ── DOM refs ───────────────────────────────────────────────────────

const $ = (sel) => document.querySelector(sel);
const btnConnect = $("#btn-connect");
const btnDisconnect = $("#btn-disconnect");
const deviceSection = $("#device-section");
const deviceInfo = $("#device-info");
const sessionsSection = $("#sessions-section");
const sessionsBody = $("#sessions-body");
const btnDownloadAll = $("#btn-download-all");
const statusEl = $("#status");

// ── Status helpers ─────────────────────────────────────────────────

function setStatus(msg, type = "info") {
  statusEl.textContent = msg;
  statusEl.className = `status ${type}`;
}

function clearStatus() {
  statusEl.textContent = "";
  statusEl.className = "status";
}

// ── Connect / Disconnect ───────────────────────────────────────────

async function connect() {
  try {
    setStatus("Sélection du port…");
    transport = new SerialTransport();
    await transport.connect(allFilters(), { baudRate: 57600 });

    protocol = new KalenjiProtocol(transport);

    setStatus("Détection de la montre…");
    console.log("[app] port info:", transport.port.getInfo());
    driver = findDriver(transport.port);
    console.log("[app] findDriver result:", driver?.id ?? "null");

    if (!driver) {
      console.log("[app] fallback: detectDriver via protocol…");
      driver = await detectDriver(protocol);
    }

    if (!driver) {
      throw new Error("Appareil inconnu — aucun driver compatible trouvé.");
    }

    setStatus(`Connecté : ${driver.name}`);
    console.log("[app] connected, driver:", driver.id);
    btnConnect.hidden = true;
    btnDisconnect.hidden = false;

    await showDeviceInfo();
    await listSessions();
  } catch (err) {
    console.error("[app] connect error:", err);
    if (err.name === "NotFoundError") {
      clearStatus();
      return;
    }
    setStatus(friendlyError(err), "error");
    await disconnect();
  }
}

async function disconnect() {
  if (transport) {
    await transport.disconnect();
    transport = null;
    protocol = null;
    driver = null;
  }
  sessions = [];
  downloadedSessions.clear();

  btnConnect.hidden = false;
  btnDisconnect.hidden = true;
  deviceSection.hidden = true;
  sessionsSection.hidden = true;
  clearStatus();
}

async function detectDriver(proto) {
  // Fallback: import all drivers and try getDeviceInfo
  const { onmove700 } = await import("./drivers/onmove700.js");
  try {
    const info = await onmove700.getDeviceInfo(proto);
    if (info.name) return onmove700;
  } catch { /* not this driver */ }
  return null;
}

// ── Device Info ────────────────────────────────────────────────────

async function showDeviceInfo() {
  const info = await driver.getDeviceInfo(protocol);
  let platform = "";
  if (driver.getPlatform) {
    platform = await driver.getPlatform(protocol);
  }

  deviceInfo.innerHTML = buildInfoHTML(info, platform);
  deviceSection.hidden = false;
}

function buildInfoHTML(info, platform) {
  const rows = [
    ["Appareil", info.name],
    ["Firmware", info.firmware],
    ["Plateforme", platform],
    ["Date montre", info.watchDate],
    ["Utilisateur", `${info.user ?? "—"} (${info.gender}, ${info.weight}kg, ${info.height}cm)`],
    ["Plage FC", `${info.hrMin}–${info.hrMax} bpm`],
    ["Langue", info.language],
  ];
  return rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<div class="info-row"><span class="info-label">${k}</span><span>${v}</span></div>`)
    .join("");
}

// ── Sessions list ──────────────────────────────────────────────────

async function listSessions() {
  setStatus("Lecture des sessions…");
  sessions = await driver.listSessions(protocol);

  sessionsBody.innerHTML = "";

  if (sessions.length === 0) {
    sessionsBody.innerHTML = '<tr><td colspan="6">Aucune session sur la montre.</td></tr>';
    sessionsSection.hidden = false;
    setStatus("Aucune session trouvée.");
    return;
  }

  for (const s of sessions) {
    const tr = document.createElement("tr");
    tr.id = `session-${s.num}`;
    tr.innerHTML = `
      <td>${formatDate(s.date)}</td>
      <td>${formatDuration(s.duration)}</td>
      <td>${(s.distance / 1000).toFixed(2)} km</td>
      <td>${s.nbPoints}</td>
      <td>${s.nbLaps}</td>
      <td class="actions">
        <button class="btn-small btn-dl" data-num="${s.num}">Télécharger</button>
      </td>
    `;
    sessionsBody.appendChild(tr);
  }

  sessionsSection.hidden = false;
  setStatus(`${sessions.length} session(s) trouvée(s).`);

  sessionsBody.querySelectorAll(".btn-dl").forEach((btn) =>
    btn.addEventListener("click", () => downloadAndExport(Number(btn.dataset.num)))
  );
}

// ── Download & Export ──────────────────────────────────────────────

async function downloadAndExport(sessionNum) {
  const session = sessions.find((s) => s.num === sessionNum);
  if (!session) return;

  const btn = sessionsBody.querySelector(`[data-num="${sessionNum}"]`);
  btn.disabled = true;
  btn.textContent = "…";

  try {
    setStatus(`Téléchargement de la session #${sessionNum}…`);

    const blocks = await driver.downloadSession(protocol, session, (n) => {
      btn.textContent = `${n} blk`;
    });

    const points = driver.parsePoints(blocks, session);
    downloadedSessions.set(sessionNum, { blocks, points });

    const actionsCell = btn.parentElement;
    btn.remove();

    const info = document.createElement("span");
    info.className = "point-count";
    info.textContent = `${points.length} pts`;
    actionsCell.prepend(info);

    if (points.length > 0) {
      const hasHR = points.some((p) => p.hr !== null);
      if (hasHR) {
        const hrMin = Math.min(...points.filter((p) => p.hr).map((p) => p.hr));
        const hrMax = Math.max(...points.filter((p) => p.hr).map((p) => p.hr));
        const hrAvg = Math.round(
          points.filter((p) => p.hr).reduce((s, p) => s + p.hr, 0) /
            points.filter((p) => p.hr).length
        );
        info.textContent += ` | HR ${hrMin}–${hrMax} (avg ${hrAvg}) bpm`;
      }

      const exportBtn = document.createElement("button");
      exportBtn.className = "btn-small btn-export";
      exportBtn.textContent = "Exporter GPX";
      exportBtn.addEventListener("click", () => exportGPX(session, points));
      actionsCell.appendChild(exportBtn);
    }

    setStatus(`Session #${sessionNum} : ${points.length} points GPS.`);
  } catch (err) {
    setStatus(`Échec du téléchargement : ${err.message}`, "error");
    btn.disabled = false;
    btn.textContent = "Réessayer";
  }
}

function exportGPX(session, points) {
  const gpx = generateGPX(session, points, driver.name);
  const filename = `${driver.id}_${formatFileDate(session.date)}.gpx`;
  downloadFile(filename, gpx);
  setStatus(`Exporté : ${filename}`);
}

async function downloadAll() {
  btnDownloadAll.disabled = true;
  for (const s of sessions) {
    if (!downloadedSessions.has(s.num)) {
      await downloadAndExport(s.num);
    }
  }
  btnDownloadAll.disabled = false;
}

// ── Formatting ─────────────────────────────────────────────────────

function formatDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

function formatFileDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

function formatDuration(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}m${String(s).padStart(2, "0")}s`;
}

// ── Error handling ─────────────────────────────────────────────────

const isLinux = navigator.userAgent.includes("Linux");

function friendlyError(err) {
  const msg = err.message ?? String(err);

  if (msg.includes("device has been lost")) {
    if (isLinux) {
      return (
        "Montre déconnectée — ModemManager interfère probablement. " +
        'Lancez "sudo systemctl stop ModemManager" puis rebranchez la montre.'
      );
    }
    return "Montre déconnectée. Rebranchez le câble USB et réessayez.";
  }

  if (msg.includes("Read timeout")) {
    return "La montre ne répond pas. Vérifiez qu'elle est allumée et sur l'écran d'accueil.";
  }

  if (msg.includes("Failed to open")) {
    if (isLinux) {
      return (
        "Impossible d'ouvrir le port. Votre utilisateur doit être dans le groupe " +
        '"dialout" (lancez "sudo usermod -aG dialout $USER" puis déconnectez-vous).'
      );
    }
    return "Impossible d'ouvrir le port. Un autre logiciel utilise peut-être la montre (fermez Geonaute Software / ONConnect).";
  }

  if (msg.includes("No matching driver") || msg.includes("Appareil inconnu")) {
    return "Appareil non reconnu. Vérifiez que vous avez sélectionné le bon port.";
  }

  return `Connexion échouée : ${msg}`;
}

// ── WebSerial support check ────────────────────────────────────────

function checkWebSerial() {
  if (!("serial" in navigator)) {
    btnConnect.disabled = true;
    const isFile = location.protocol === "file:";
    const msg = isFile
      ? "WebSerial nécessite un serveur local. Lancez : python -m http.server 8000 — puis ouvrez http://localhost:8000"
      : "WebSerial non supporté. Utilisez Chrome ou Edge (version 89+) sur ordinateur.";
    setStatus(msg, "error");
    return false;
  }
  return true;
}

// ── Init ───────────────────────────────────────────────────────────

checkWebSerial();
btnConnect.addEventListener("click", connect);
btnDisconnect.addEventListener("click", disconnect);
btnDownloadAll.addEventListener("click", downloadAll);
