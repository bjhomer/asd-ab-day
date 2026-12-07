// A/B Day widget for Scriptable (https://scriptable.app)
// Shows whether today is an A or B day at Willowcreek Middle, from the school's calendar feed.
// Add a Scriptable widget (small or medium) to the home screen and pick this script.

// ---- A/B day core (shared by the web page and the Scriptable widget) ----
const FEED_URL = "https://thrillshare-cmsv2.services.thrillshare.com/api/v4/o/29661/cms/events/generate_ical?filter_ids&section_ids";

// Parse an iCalendar feed into [{start, end, allDay, summary}] with start/end as "YYYYMMDD".
function parseICS(text) {
  const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const events = [];
  let cur = null;
  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");
    if (line === "BEGIN:VEVENT") { cur = {}; continue; }
    if (line === "END:VEVENT") {
      if (cur && cur.start) {
        if (!cur.end || cur.end <= cur.start) cur.end = addDays(cur.start, 1);
        events.push({ start: cur.start, end: cur.end, allDay: !!cur.allDay, summary: (cur.summary || "").trim() });
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i), val = line.slice(i + 1);
    const name = key.split(";")[0];
    if (name === "DTSTART") { cur.start = val.slice(0, 8); cur.allDay = !val.includes("T"); }
    else if (name === "DTEND") { cur.end = val.slice(0, 8); if (val.includes("T")) cur.end = addDays(cur.end, 1); }
    else if (name === "SUMMARY") cur.summary = val.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1");
  }
  return events;
}

function ymd(d) {
  return "" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
}
function toDate(s) { return new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)); }
function addDays(s, n) { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); }

const AB_RE = /^(A|B|A\/B) Day$/i;

// What kind of day is `date`?
function dayInfo(events, date) {
  const todays = events.filter(e => e.start <= date && date < e.end);
  const ab = todays.find(e => AB_RE.test(e.summary));
  const allDay = todays.filter(e => e.allDay && !AB_RE.test(e.summary)).map(e => e.summary);
  const dow = toDate(date).getDay();
  return {
    date,
    letter: ab ? ab.summary.match(AB_RE)[1].toUpperCase() : null,
    notes: ab ? allDay : [],                 // e.g. "Minimal Day" on a school day
    closedReason: ab ? null : (allDay[0] || (dow === 0 || dow === 6 ? "Weekend" : null)),
  };
}

// Everything the screen needs, for a given "today" (YYYYMMDD).
function summarize(events, today) {
  const info = dayInfo(events, today);
  let next = null;
  for (let i = 1; i <= 60; i++) {
    const d = addDays(today, i);
    const di = dayInfo(events, d);
    if (di.letter) { next = di; break; }
  }
  return { today: info, next };
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function longDate(s) { const d = toDate(s); return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; }
function relDay(s, today) {
  if (s === addDays(today, 1)) return "Tomorrow";
  const diff = Math.round((toDate(s) - toDate(today)) / 864e5);
  if (diff < 7) return DAYS[toDate(s).getDay()];
  return longDate(s);
}
// ---- end core ----


const COLORS = { A: "#1d4ed8", B: "#ea580c", "A/B": "#7c3aed", off: "#334155" };

async function loadEvents() {
  const fm = FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), "abday-feed.ics");
  try {
    const req = new Request(FEED_URL);
    req.timeoutInterval = 15;
    const text = await req.loadString();
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("bad feed");
    fm.writeString(path, text);
    return { events: parseICS(text), offline: false };
  } catch (e) {
    if (fm.fileExists(path)) return { events: parseICS(fm.readString(path)), offline: true };
    return { events: null, offline: true };
  }
}

function addLine(w, text, size, weight, opacity) {
  const t = w.addText(text);
  t.font = weight === "bold" ? Font.boldRoundedSystemFont(size) : Font.mediumRoundedSystemFont(size);
  t.textColor = new Color("#ffffff", opacity ?? 1);
  t.centerAlignText();
  t.minimumScaleFactor = 0.5;
  t.lineLimit = 2;
  return t;
}

async function build() {
  const { events, offline } = await loadEvents();
  const today = ymd(new Date());
  const medium = config.widgetFamily === "medium" || config.widgetFamily === "large";
  const w = new ListWidget();
  w.setPadding(10, 10, 10, 10);

  const d = toDate(today);
  addLine(w, `${DAYS[d.getDay()].slice(0, 3)} ${MONTHS[d.getMonth()]} ${d.getDate()}`, 13, "medium", 0.85);
  w.addSpacer();

  if (!events) {
    w.backgroundColor = new Color(COLORS.off);
    addLine(w, "?", 56, "bold");
    addLine(w, "Can't reach calendar", 12, "medium", 0.85);
  } else {
    const s = summarize(events, today);
    if (s.today.letter) {
      w.backgroundColor = new Color(COLORS[s.today.letter]);
      addLine(w, s.today.letter, s.today.letter === "A/B" ? 48 : 72, "bold");
      addLine(w, "Day", 18, "medium");
      if (medium && s.today.notes.length) addLine(w, s.today.notes.join(" · "), 12, "medium", 0.85);
    } else {
      w.backgroundColor = new Color(COLORS.off);
      const reason = s.today.closedReason && s.today.closedReason !== "Weekend" ? s.today.closedReason : "No school";
      addLine(w, reason, 22, "bold");
    }
    w.addSpacer();
    const nextText = s.next ? `${relDay(s.next.date, today)}: ${s.next.letter}` : "No more A/B days posted";
    addLine(w, nextText, 13, "medium", 0.85);
  }
  if (offline && events) addLine(w, "offline", 9, "medium", 0.6);

  // Refresh just after midnight (iOS decides exact timing), and also periodically during the day.
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 5);
  const soon = new Date(Date.now() + 3 * 3600 * 1000);
  w.refreshAfterDate = midnight < soon ? midnight : soon;
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentSmall();
Script.complete();
