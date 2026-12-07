// Collaudo dello stato di una conversazione (`sessionState`), che compass mostra
// sulla sua riga, e del rollup sul pallino del progetto (`loomRollupState`).
//
// Eseguire dalla root del repo:
//
//     gjs -m test/session-state.test.js
//
// Nessun framework, come `twin-title.test.js`.

import * as Model from '../compass@lamemind/model.js';

function eq(actual, expected, label) {
    if (actual !== expected)
        throw new Error(`${label}: atteso ${JSON.stringify(expected)}, ottenuto ${JSON.stringify(actual)}`);
    print(`ok - ${label}`);
}

const channels = (hookState = null) =>
    ({profiles: new Map(), sessions: new Map(hookState ? [['a', {state: hookState}]] : [])});
const session = (status, waitingFor = null) => ({sessionId: 'a', status, waitingFor});
const state = (s, hookState) => Model.sessionState(s, channels(hookState));
const rollup = (...sessions) => Model.loomRollupState(sessions, channels());

eq(state(session('waiting', 'input needed')), 'ask', 'domanda aperta → ask');
eq(state(session('waiting', 'sandbox request')), 'ask', 'permesso → ask');
eq(state(session('waiting')), 'ask', 'waiting senza il motivo → ask: una versione del CLI che non lo scrive resta coperta');
eq(state(session('waiting', 'dialog open')), 'idle', 'un menu lasciato aperto non è una domanda');
eq(state(session('waiting', 'dialog open'), 'done'), 'done', "un menu aperto a turno finito lascia vedere il done dell'hook");
eq(state(session('busy', 'dialog open')), 'running', 'un motivo fuori da waiting non conta');
eq(state(session('shell')), 'idle', 'comando in background a turno finito → idle');

eq(rollup(session('waiting', 'dialog open')), 'idle', 'pallino: un menu lasciato aperto non lo porta su ask');
eq(rollup(session('waiting', 'dialog open'), session('busy')), 'running', 'pallino: accanto a un menu aperto vince chi lavora');
eq(rollup(session('waiting', 'dialog open'), session('waiting', 'input needed')), 'ask', 'pallino: una domanda vera vince');
