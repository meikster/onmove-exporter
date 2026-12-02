/**
 * GPX 1.1 file generation.
 *
 * Produces a standard GPX file with Garmin TrackPointExtension for heart rate.
 * Compatible with Strava, Garmin Connect, OpenStreetMap, etc.
 */

function isoTime(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function escapeXml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function generateGPX(session, points, deviceName = "GPS Watch Reader") {
  const lines = [];

  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    '<gpx version="1.1" creator="' + escapeXml(deviceName) + '"',
    '     xmlns="http://www.topografix.com/GPX/1/1"',
    '     xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">'
  );

  lines.push("  <metadata>");
  lines.push(`    <name>${escapeXml(formatSessionName(session))}</name>`);
  lines.push(`    <time>${isoTime(session.date)}</time>`);
  lines.push("  </metadata>");

  lines.push("  <trk>");
  lines.push(`    <name>${escapeXml(formatTrackName(session))}</name>`);
  lines.push("    <trkseg>");

  for (const pt of points) {
    lines.push(`      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}">`);
    lines.push(`        <ele>${pt.alt}</ele>`);
    lines.push(`        <time>${isoTime(pt.time)}</time>`);
    if (pt.hr !== null) {
      lines.push("        <extensions>");
      lines.push("          <gpxtpx:TrackPointExtension>");
      lines.push(`            <gpxtpx:hr>${pt.hr}</gpxtpx:hr>`);
      lines.push("          </gpxtpx:TrackPointExtension>");
      lines.push("        </extensions>");
    }
    lines.push("      </trkpt>");
  }

  lines.push("    </trkseg>");
  lines.push("  </trk>");
  lines.push("</gpx>");

  return lines.join("\n");
}

/** Trigger a file download in the browser. */
export function downloadFile(filename, content, type = "application/gpx+xml") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatSessionName(session) {
  return `Session ${formatDateTime(session.date)}`;
}

function formatTrackName(session) {
  const dur = formatDuration(session.duration);
  const dist = (session.distance / 1000).toFixed(2);
  return `${formatDateTime(session.date)} — ${dist} km in ${dur}`;
}

function formatDateTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function formatDuration(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}m${String(s).padStart(2, "0")}s`;
}
