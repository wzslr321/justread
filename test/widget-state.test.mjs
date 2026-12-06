import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadingShelf, maxRead } from '../widget-state.js';

const pick = { id: 'short-paper', title: 'A paper', focus: 'evals', url: 'https://example.org/paper' };
const save = state => ({ ...state, saved: [pick] });
function memoryStorage() {
  const values = new Map();
  return { setItem: (key, value) => values.set(key, value), getItem: key => values.get(key) ?? null,
    removeItem: key => values.delete(key) };
}

test('host widget snapshot isolates reading UI state and survives remount', async () => {
  const host = { widgetState: { privateContent: { other: true } }, setWidgetState(value) { this.widgetState = value; } };
  const shelf = createReadingShelf({ openai: host }, 'host');
  await shelf.update(save);
  assert.equal(shelf.mode, 'widget');
  assert.equal(host.widgetState.privateContent.other, true);
  assert.deepEqual(createReadingShelf({ openai: host }, 'host').state.saved, [pick]);
});

test('session storage separates host names and reflects changes from another visible card', async () => {
  const browser = { sessionStorage: memoryStorage() };
  const first = createReadingShelf(browser, 'host-one');
  const second = createReadingShelf(browser, 'host-one');
  await first.update(save);
  assert.deepEqual(second.refresh().saved, [pick]);
  assert.deepEqual(createReadingShelf(browser, 'host-two').state.saved, []);
  await second.update(state => ({ ...state, saved: [] }));
  assert.deepEqual(first.refresh().saved, []);
});

test('denied or full storage degrades to a local open-card list', async () => {
  const browser = { sessionStorage: memoryStorage(), openai: { setWidgetState() { throw new Error('Rejected'); } } };
  const session = createReadingShelf(browser, 'host');
  await session.update(save);
  assert.equal(session.mode, 'session');
  browser.sessionStorage.setItem = () => { throw new Error('Quota'); };
  await session.update(state => ({ ...state, recent: pick }));
  assert.equal(session.mode, 'memory');
  assert.equal(session.state.recent.id, pick.id);
  const frame = createReadingShelf({}, 'host');
  await frame.update(save);
  assert.equal(frame.mode, 'memory');
  assert.deepEqual(createReadingShelf({}, 'host').state.saved, []);
});

test('concurrent asynchronous writes preserve both user actions', async () => {
  const host = { widgetState: {}, async setWidgetState(value) {
    await new Promise(resolve => setImmediate(resolve));
    this.widgetState = value;
  }};
  const shelf = createReadingShelf({ openai: host }, 'host');
  await Promise.all([
    shelf.update(save),
    shelf.update(state => ({ ...state, recent: pick })),
  ]);
  assert.deepEqual(shelf.state, { saved:[pick], recent:pick, read:[] });
});

test('version-one states keep bookmarks and acquire an empty read history', async () => {
  const snapshot = { version:1, saved:[pick], recent:pick };
  const host = { widgetState:{ privateContent:{ readingPilot:snapshot } }, setWidgetState(value) { this.widgetState=value; } };
  const shelf = createReadingShelf({openai:host}, 'host');
  assert.deepEqual(shelf.state, {saved:[pick],recent:pick,read:[]});
  await shelf.update(state => ({ ...state, read:[pick] }));
  assert.deepEqual(createReadingShelf({openai:host}, 'host').state.read, [pick]);
});

test('read history snapshots reject bad IDs and respect their size limit', () => {
  const read = [{...pick,id:'//'}, ...Array.from({length:maxRead+5}, (_,i)=>({...pick,id:'paper-'+i}))];
  const host = { widgetState:{ privateContent:{ readingPilot:{ version:1, saved:[], read } } }, setWidgetState() {} };
  const history = createReadingShelf({openai:host}, 'host').state.read;
  assert.equal(history.length,maxRead);
  assert.equal(history[0].id,'paper-0');
});
