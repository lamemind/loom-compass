// Collaudo della coda di ciò che aspetta l'utente (`waiting.js`): quali
// conversazioni entrano, in quale ordine, con quale testo, e dove si risponde.
//
// Eseguire dalla root del repo:
//
//     gjs -m test/waiting.test.js
//
// Nessun framework, come `twin-title.test.js`. La lettura dei record e del
// registro veri la collauda il banco `plugin-tests/waiting` del cappello, insieme
// all'altro lettore della coda.

import GLib from 'gi://GLib';
import * as Waiting from '../compass@lamemind/waiting.js';

function eq(actual, expected, label) {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e)
        throw new Error(`${label}: atteso ${e}, ottenuto ${a}`);
    print(`ok - ${label}`);
}

const TMP = GLib.dir_make_tmp('compass-waiting-XXXXXX');
const file = (name, text) => {
    const path = GLib.build_filenamev([TMP, name]);
    GLib.file_set_contents(path, text);
    return path;
};
const tasksFile = file('tasks.md',
    '| ID | Pri | Prog | Task |\n| --- | --- | --- | --- |\n' +
    '| T1 | 🔥 | 🟡 | aperta, dopo ✔️ |\n| T12 | 🔥 | ✔️ | chiusa |\n');

const loomRegistry = [{id: 'alfa', label: '🧪 alfa', dir: `${TMP}/alfa`}];
const tab = (sessionId, extra = {}) =>
    ({sessionId, pid: 1, name: '', cwd: `${TMP}/alfa`, status: 'idle', waitingFor: null, statusUpdatedAt: 0, ...extra});
const record = (sessionId, since, extra = {}) =>
    ({sessionId, since, reason: 'question', headless: false, project: '🧪 alfa', projectDir: `${TMP}/alfa`, task: 'T1', ...extra});
const ids = (records, live) =>
    Waiting.waitingQueue({records, live, loomRegistry}).map(e => e.sessionId);

const EARLY = '2026-12-07T10:00:00Z', LATE = '2026-12-07T11:00:00Z';

eq(ids([record('b', LATE), record('a', EARLY)], [tab('a'), tab('b')]), ['a', 'b'], "l'attesa più lunga in testa");
eq(ids([record('chiusa', EARLY)], [tab('altra')]), [], 'una tab chiusa esce dalla coda');
eq(ids([], [tab('a')]), [], 'una tab ferma senza record non compare');

const asking = {status: 'waiting', waitingFor: 'input needed', statusUpdatedAt: Date.parse(LATE)};
const [ask] = Waiting.waitingQueue({records: [], live: [tab('a', {...asking, name: '🧪 alfa · T7 nota'})], loomRegistry});
eq([ask.reason, ask.project, ask.task, ask.since], ['ask', '🧪 alfa', 'T7', Date.parse(LATE)],
    'domanda o permesso dal registro: progetto, task dal titolo, inizio');
eq(ids([], [tab('a', {...asking, waitingFor: 'dialog open'})]), [], 'un menu lasciato aperto non è un attesa');
eq(Waiting.waitingQueue({records: [record('a', EARLY)], live: [tab('a', asking)], loomRegistry}).map(e => e.reason),
    ['ask'], 'una riga per conversazione: la domanda aperta prevale sul record');
eq(Waiting.waitingQueue({records: [], live: [tab('a', {...asking, cwd: '/altrove/nudo'})], loomRegistry})[0].project,
    'nudo', 'fuori dal registry il progetto è la cartella');

const headless = (task, extra = {}) => record('h', EARLY, {headless: true, task, tasksFile, ...extra});
eq(ids([headless('T1')], []), ['h'], 'un turno headless non ha bisogno di un processo vivo');
eq(ids([headless('T12')], []), [], 'un turno headless con la task ✔️ esce');
eq(ids([headless('T99')], []), [], 'un turno headless con la task eliminata dalla prune esce');
eq(ids([headless('T12', {tasksFile: '/non/esiste'})], []), ['h'], 'tasks.md illeggibile: la voce resta');

const GUIDE = '77245eb1-9944-418f-b14c-325f321ba10c';
const kind = (head, live, running = []) => {
    const entry = headless('T1', {guideFile: file('guida.md', `${head}\nTask: T1 · Created on x\n`)});
    const target = Waiting.answerTarget(entry, live, running);
    return target.session ? `${target.kind} ${target.session.sessionId}` : target.kind;
};
eq(kind(`Stato: aperto · ${GUIDE}`, [tab(GUIDE)]), `tab ${GUIDE}`, 'headless: la tab di chi lo guida');
eq(kind('Stato: attiva · 77245eb1', [tab(GUIDE)]), `tab ${GUIDE}`, 'headless: la guida scritta col sessionId corto');
eq(kind(`Stato: passata a ${GUIDE} · da 00000000-0`, [tab(GUIDE)]), `tab ${GUIDE}`, 'headless: la guida passata a un successore');
eq(kind(`Stato: aperto · ${GUIDE}`, []), 'resume', 'headless: guida non più viva → ripresa');
eq(kind(`Stato: chiuso · ${GUIDE}`, [tab(GUIDE)]), 'resume', 'headless: guida che ha chiuso il passo → ripresa');
eq(kind(`Stato: aperto · ${GUIDE}`, [], [tab('h')]), 'running', 'headless: turno in corso senza guida → nessuna ripresa');
eq(kind(`Stato: aperto · ${GUIDE}`, [tab(GUIDE), tab('h')]), 'tab h', 'headless ripreso in una tab → quella tab');
eq(Waiting.answerTarget(record('a', EARLY), [tab('a')], []).session.sessionId, 'a', 'tab: la sua tab');

eq(Waiting.entryLabel(record('a', EARLY, {reason: 'report', signals: 3, blocking: 1})),
    '🧪 alfa · T1 · report: 3 segnalazioni, 1 blocca', 'testo: progetto, task, motivo');
eq(Waiting.entryLabel(record('a', EARLY, {task: '', reason: 'report', signals: 1})), '🧪 alfa · report: 1 segnalazione', 'testo: senza task');
eq(['ask', 'preflight', 'question'].map(reason => Waiting.reasonText({reason, questions: 2})),
    ['domanda o permesso', 'preflight: 2 domande', 'domanda in prosa'], 'testo: gli altri motivi');
eq(Waiting.reasonText({reason: 'preflight'}), 'preflight: proposte', 'testo: preflight di sole proposte');
eq([0, 59, 60, 135, 24 * 60, 51 * 60].map(m => Waiting.waitText(m * 60000)),
    ['0m', '59m', '1h 0m', '2h 15m', '1g 0h', '2g 3h'], 'durata');

file('a.json', '{"sessionId":"a","since":"2026-12-07T10:00:00Z"}');
file('b.json', '{"sessionId":"altro","since":"2026-12-07T10:00:00Z"}');
file('c.json', '{"sessionId":"c","since":"ieri"}');
file('d.json', 'non è json');
eq(Waiting.loadRecords(TMP).map(r => r.sessionId), ['a'], 'record: un file rotto o con un altro nome non entra');
eq(Waiting.loadRecords('/non/esiste'), [], 'record: cartella assente → nessun record');

for (const name of ['tasks.md', 'guida.md', 'a.json', 'b.json', 'c.json', 'd.json'])
    GLib.unlink(GLib.build_filenamev([TMP, name]));
GLib.rmdir(TMP);
