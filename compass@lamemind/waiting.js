// La coda di ciò che aspetta l'utente: quali conversazioni aspettano una sua
// risposta, in ogni progetto, e in quale conversazione si risponde a ognuna.
//
// Il record che gli hook del plugin scrivono e le regole di lettura sono il
// contratto di `loom-works-plugin/docs/waiting-format.md`. GEMELLA di
// `scripts/waiting/waiting.py` dello stesso plugin, che stampa la coda in chat:
// nessuna delle due importa l'altra, e una regola cambiata in una sola fa vedere
// due code diverse senza errore. Il banco `plugin-tests/waiting` del cappello le
// esegue sugli stessi file.
//
// Come model.js, nessun widget e nessun `global`: `gjs -m` lo importa fuori da
// GNOME Shell.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

// Cache-busting propagato: vedi la testata di impl.js.
const _Q = import.meta.url.includes('?') ? '?' + import.meta.url.split('?')[1] : '';
const Model = await import('./model.js' + _Q);

export const WAITING_GLYPH = '✋';
export const REASON_GLYPH = {ask: '❓', report: '🚦', preflight: '📐', question: '💬'};

const CHANGE_DEBOUNCE_MS = 500;

function waitingDir() {
    return GLib.build_filenamev([GLib.get_home_dir(), '.local', 'state', 'loom-works', 'waiting']);
}

function readText(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? new TextDecoder().decode(bytes) : null;
    } catch (_e) {
        return null;
    }
}

export function loadRecords(dir = waitingDir()) {
    const records = [];
    let en;
    try {
        en = Gio.File.new_for_path(dir).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    } catch (_e) {
        return records; // nessun hook ha ancora scritto un record
    }
    let info;
    while ((info = en.next_file(null)) !== null) {
        const name = info.get_name();
        if (!name.endsWith('.json')) continue;
        try {
            const record = JSON.parse(readText(GLib.build_filenamev([dir, name])));
            if (`${record.sessionId}.json` === name && Number.isFinite(Date.parse(record.since)))
                records.push(record);
        } catch (_e) {
            // un file che non è un record: la coda mostra gli altri
        }
    }
    en.close(null);
    return records;
}

// `dialog open` è un menu di Claude Code lasciato aperto: nessuno aspetta una
// risposta.
function asksUser(session) {
    return session.status === 'waiting' && session.waitingFor !== 'dialog open';
}

function askEntry(session, loomRegistry) {
    const project = Model.projectForSession(loomRegistry, session);
    const bound = project ? Model.loadSessionMarks(project.dir).get(session.sessionId)?.taskId : null;
    return {
        sessionId:  session.sessionId,
        since:      session.statusUpdatedAt || Date.now(),
        reason:     'ask',
        project:    project?.label ?? GLib.path_get_basename(session.cwd),
        projectDir: session.cwd,
        task:       bound ?? session.name.match(/\bT\d+\b/)?.[0] ?? '',
    };
}

// ✔️ nella tabella di `tasks.md`, oppure una riga che la prune ha tolto.
function isTaskClosed(record) {
    const text = record.task && record.tasksFile ? readText(record.tasksFile) : null;
    if (text === null) return false;
    for (const line of text.split('\n')) {
        const cells = line.split('|').map(c => c.trim());
        if (cells[0] === '' && cells[1] === record.task)
            return cells.slice(2, 4).some(c => c.includes('✔'));
    }
    return true;
}

// Le voci della coda, l'attesa più lunga in testa: una per conversazione.
//
// `live` sono le sole tab, come le dà `Model.loadRegistry`. Una tab chiusa esce
// dalla coda anche se il suo record resta su disco; un turno headless non ha un
// processo mentre aspetta, quindi lo toglie solo la chiusura della sua task.
export function waitingQueue({records, live, loomRegistry}) {
    const tabs    = new Set(live.map(s => s.sessionId));
    const queue   = live.filter(s => s.sessionId && asksUser(s)).map(s => askEntry(s, loomRegistry));
    const asking  = new Set(queue.map(e => e.sessionId));
    for (const record of records) {
        if (asking.has(record.sessionId)) continue;
        if (!tabs.has(record.sessionId) && (!record.headless || isTaskClosed(record))) continue;
        queue.push({...record, since: Date.parse(record.since)});
    }
    return queue.sort((a, b) => a.since - b.since || (a.sessionId < b.sessionId ? -1 : 1));
}

// Due code con la stessa firma si disegnano uguali, età a parte: il menu aperto
// sotto il puntatore si ricostruisce solo quando cambia qualcosa.
export function signature(queue) {
    return JSON.stringify(queue.map(e => [e.sessionId, e.since, entryLabel(e)]));
}

const GUIDE_LINE = /^Stato:\s*(?:(?:aperto|attiva|in passaggio)\s*·|passata a)\s*([0-9A-Za-z-]+)/m;

// Uno stato scritto da una skill può portare il sessionId corto.
function sameSession(a, b) {
    return a.length >= 8 && b.length >= 8 && (a.startsWith(b) || b.startsWith(a));
}

function guideSession(entry, live) {
    const guide = entry.guideFile ? readText(entry.guideFile)?.match(GUIDE_LINE)?.[1] : null;
    return guide ? live.find(s => s.sessionId && sameSession(s.sessionId, guide)) ?? null : null;
}

// Dove si risponde a una voce:
//   {kind: 'tab', session}  la sua tab, o per un turno headless quella di chi lo
//                           guida: solo quella conversazione può rispondergli
//   {kind: 'running'}       senza guida viva e con un turno in corso: una ripresa
//                           aprirebbe un secondo processo sullo stesso transcript
//   {kind: 'resume'}        nessuna tab: si riprende in una tab nuova
export function answerTarget(entry, live, headless) {
    const session = live.find(s => s.sessionId === entry.sessionId) ?? guideSession(entry, live);
    if (session) return {kind: 'tab', session};
    return {kind: headless.some(s => s.sessionId === entry.sessionId) ? 'running' : 'resume'};
}

function counted(n, singular, plural) {
    return `${n} ${n === 1 ? singular : plural}`;
}

export function reasonText({reason, signals = 0, blocking = 0, questions = 0}) {
    switch (reason) {
    case 'ask':
        return 'domanda o permesso';
    case 'report': {
        const text = `report: ${counted(signals, 'segnalazione', 'segnalazioni')}`;
        return blocking ? `${text}, ${blocking} ${blocking === 1 ? 'blocca' : 'bloccano'}` : text;
    }
    case 'preflight':
        return questions ? `preflight: ${counted(questions, 'domanda', 'domande')}` : 'preflight: proposte';
    default:
        return 'domanda in prosa';
    }
}

export function entryLabel(entry) {
    return [entry.project, entry.task, reasonText(entry)].filter(Boolean).join(' · ');
}

// Più fine di `Model.formatAge`, che sopra l'ora tace i minuti.
export function waitText(ms) {
    const minutes = Math.max(0, Math.floor(ms / 60000));
    if (minutes < 60) return `${minutes}m`;
    if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    return `${Math.floor(minutes / (24 * 60))}g ${Math.floor(minutes / 60) % 24}h`;
}

// Chiama `onChange` quando la coda può essere cambiata: un record scritto o
// cancellato, una conversazione aperta, chiusa o ferma su una domanda. Gli
// annunci D-Bus degli hook non bastano: Claude Code esegue in parallelo gli hook
// di uno stesso evento, e `Stop` può annunciarsi prima che il record sia scritto;
// nessun hook annuncia la risposta a una domanda o a un permesso.
//
// → la funzione che smette di ascoltare.
export function watchQueue(onChange) {
    GLib.mkdir_with_parents(waitingDir(), 0o700);
    const sessionsDir = GLib.build_filenamev([GLib.get_home_dir(), '.claude', 'sessions']);
    let timer = 0;
    const monitors = [];
    for (const dir of [waitingDir(), sessionsDir]) {
        try {
            const monitor = Gio.File.new_for_path(dir).monitor_directory(Gio.FileMonitorFlags.NONE, null);
            monitor.connect('changed', () => {
                timer ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, CHANGE_DEBOUNCE_MS, () => {
                    timer = 0;
                    onChange();
                    return GLib.SOURCE_REMOVE;
                });
            });
            monitors.push(monitor);
        } catch (e) {
            logError(e, `[Compass] coda: ascolto di ${dir}`);
        }
    }
    return () => {
        for (const monitor of monitors) monitor.cancel();
        if (timer) GLib.source_remove(timer);
        timer = 0;
    };
}
