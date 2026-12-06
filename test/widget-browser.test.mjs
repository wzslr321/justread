import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { selectReading } from '../catalog.mjs';

import { chromium } from 'playwright';

test('portable reading flow across host-persisted, tab-persisted and opaque frames', async () => {
  const browser = await chromium.launch({ executablePath: process.env.READING_CHROMIUM_BINARY || undefined });
  const html = await readFile(new URL('../dist/widget.html', import.meta.url), 'utf8');
  const pick = args => selectReading(args, { publicDemo: true });
  const initial = await pick({});
  const catalog = JSON.parse(await readFile(new URL('../readings.json', import.meta.url), 'utf8'));
  assert.ok(initial.article);
  const secondFocus = initial.focuses.find(item => item.id !== initial.activeFocus).id;

  async function run(mode) {
    const page = await browser.newPage({ viewport: { width: 414, height: 980 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(5000);
    const errors = [];
    let snapshot = {};
    let incoming = {};
    let retire = false;
    let lastCall;
    let copied = '';
    await page.exposeFunction('saveTestClipboard', text => { copied = text; });
    page.on('pageerror', e => errors.push(e.message));
    await page.exposeFunction('saveHostSnapshot', value => { snapshot = value; });
    await page.exposeFunction('hostRecommendation', async args => {
      lastCall = args;
      const result = await pick(args);
      if (retire && args.readingId === initial.article.id) result.article = null;
      return { content: [], structuredContent: result };
    });
    await page.route('https://widget.reader.test/card', route => {
      const hostState = mode === 'widget' ? `<script>Object.defineProperty(navigator,'clipboard',{value:{writeText:text=>window.saveTestClipboard(text)}});window.openai={widgetState:${JSON.stringify(snapshot)},setWidgetState(value){this.widgetState=value;return window.saveHostSnapshot(value);}}</script>` : '';
      return route.fulfill({ contentType: 'text/html', body: html.replace('</head>',hostState+'</head>') });
    });
    await page.route('https://host.reader.test/test', async route => {
      const first = await pick(incoming);
      const sandbox = mode === 'session' ? 'allow-scripts allow-same-origin' : 'allow-scripts';
      await route.fulfill({contentType:'text/html; charset=utf-8', body:`<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}iframe{display:block;width:100%;height:970px;border:0}</style>
<script>
  window.addEventListener("message",async event=>{
    const request=event.data;
    if(request?.jsonrpc!=="2.0")return;
    const send=message=>event.source.postMessage({jsonrpc:"2.0",...message},"*");
    switch(request.method){
      case "ui/initialize": send({id:request.id,result:{protocolVersion:request.params.protocolVersion,hostInfo:{name:"Browser test",version:"1"},hostCapabilities:{openLinks:{},serverTools:{},updateModelContext:{text:{}}},hostContext:{theme:"light"}}});break;
      case "ui/notifications/initialized":
        send({method:"ui/notifications/tool-input",params:{arguments:${JSON.stringify(incoming)}}});
        send({method:"ui/notifications/tool-result",params:{content:[],structuredContent:${JSON.stringify(first)}}});break;
      case "tools/call": send({id:request.id,result:await window.hostRecommendation(request.params.arguments)});break;
      default: if(request.id!==undefined) send({id:request.id,result:{}});
    }
  });
</script><iframe sandbox="${sandbox}" src="https://widget.reader.test/card"></iframe>`});
    });
    const frame = page.frameLocator('iframe');
    const card = frame.locator('#headline');
    await page.goto('https://host.reader.test/test');
    await card.filter({hasText: initial.article.title}).waitFor().catch(async error => {
      throw new Error(`${error.message}; frame: ${await frame.locator("body").innerText()}; ${errors.join(", ")}`);
    });
    if (mode === 'widget') {
      for (const width of [320, 414]) {
        await page.setViewportSize({width,height:980});
        assert.ok(await frame.locator('main').evaluate(el => el.scrollWidth <= document.documentElement.clientWidth));
      }
      if (process.env.READING_WIDGET_SCREENSHOT) {
        await frame.locator('main').screenshot({path:process.env.READING_WIDGET_SCREENSHOT,scale:'device'});
      }
    }
    await frame.locator('#bookmark').click();
    await frame.locator('#bookmark[aria-pressed=true]').waitFor();
    await frame.locator('#shelf-toggle').click();
    const scope = { widget: 'tej karcie rozmowy', session: 'karcie przeglądarki', memory: 'do zamknięcia' };
    await frame.locator('#shelf-scope').filter({ hasText: scope[mode] }).waitFor();
    if (mode === 'memory') {
      await frame.locator('#temporary-hint').waitFor();
      await frame.locator('#copy-shelf').click();
      await frame.locator('#copy-text').waitFor();
      assert.ok((await frame.locator('#copy-text').inputValue()).includes(initial.article.url));
    }
    await frame.locator('#shelf-toggle').click();
    await frame.locator('#quick-time').click();
    await frame.locator('#quick-time[aria-pressed=true]').waitFor();
    const short = await pick({focus:initial.activeFocus,maxMinutes:5});
    assert.ok(short.article.minutes<=5);
    assert.equal(await card.textContent(),short.article.title);
    await frame.locator('#next').click();
    await frame.locator('#result[aria-busy=false]').waitFor();
    assert.equal(lastCall.maxMinutes,5);
    assert.ok(lastCall.exclude.includes(short.article.id));
    await frame.locator('#quick-time').click();
    await frame.locator('#quick-time[aria-pressed=false]').waitFor();
    await frame.locator('#open').click();
    await frame.locator('#shelf-toggle').click();
    await frame.locator('#saved-list .shelf-pick').click();
    await card.filter({ hasText:initial.article.title }).waitFor();
    await frame.locator('#result[aria-busy=false]').waitFor();
    assert.equal(lastCall.readingId, initial.article.id);
    assert.equal(lastCall.maxMinutes, undefined);
    incoming = { focus: secondFocus, intent: 'agent workflow', maxMinutes:40 };
    await page.reload();
    const explicit = await pick(incoming);
    await card.filter({ hasText: explicit.article.title }).waitFor();
    if (mode === 'memory') {
      assert.equal(await frame.locator('#shelf-toggle').isVisible(), false);
    } else {
      await frame.locator('#shelf-toggle').click();
      await frame.locator('#saved-list').getByText(initial.article.title).waitFor();
      await frame.locator('#shelf-toggle').click();
      await frame.locator('#next').click();
      await frame.locator('#result[aria-busy=false]').waitFor();
      assert.equal(lastCall.intent,incoming.intent);
      assert.equal(lastCall.maxMinutes,40);
      retire = true;
      await frame.locator('#shelf-toggle').click();
      await frame.locator('#saved-list .shelf-pick').click();
      await frame.locator('#error').filter({hasText:'już dostępna'}).waitFor();
      assert.equal(await frame.locator('#saved-list .shelf-pick').count(),0);
    }
    // Deliver complete host tool calls as a fresh "give me an article" would.
    async function deliver(args) {
      const result = await pick(args);
      await page.evaluate(({ args, result }) => {
        const widget = document.querySelector("iframe").contentWindow;
        widget.postMessage({jsonrpc:"2.0", method:"ui/notifications/tool-input", params:{arguments:args}}, "*");
        widget.postMessage({jsonrpc:"2.0", method:"ui/notifications/tool-result", params:{
          content:[],structuredContent:result,
        }}, "*");
      }, { args, result });
    }
    retire = false;
    const synthesis = catalog.find(item => item.links?.length > 1);
    await deliver({ focus:synthesis.topics[0], readingId:synthesis.id });
    await card.filter({hasText:synthesis.title}).waitFor();
    await frame.locator('#bookmark').click();
    await frame.locator('#bookmark[aria-pressed=true]').waitFor();
    await frame.locator('#shelf-toggle').click();
    await frame.locator('#copy-shelf').click();
    const markdown = mode === 'widget' ? copied : await frame.locator('#copy-text').inputValue();
    assert.ok(markdown.includes(`[${synthesis.title}](${synthesis.url})`));
    for (const source of synthesis.links) assert.ok(markdown.includes(`[${source.label}](${source.url})`));
    await frame.locator('#shelf-toggle').click();
    await deliver({});
    await card.filter({hasText:initial.article.title}).waitFor();
    const marked = [];
    let item = initial.article;
    while (item) {
      assert.ok(marked.length < catalog.length);
      await frame.locator('#mark-read').click();
      await frame.locator('#mark-read[aria-pressed=true]').waitFor();
      assert.equal(await card.textContent(),item.title);
      marked.push(item.id);
      if (marked.length === 1 && mode !== 'memory') {
        incoming = {};
        await page.reload();
      } else {
        await deliver({});
      }
      item = (await pick({exclude:marked})).article;
      if (item) await card.filter({hasText:item.title}).waitFor();
    }
    await frame.locator('#empty').filter({hasText:'nieprzeczytanej'}).waitFor();
    assert.equal(await frame.locator('#restart').isVisible(), false);
    await deliver({readingId:initial.article.id});
    await card.filter({hasText:initial.article.title}).waitFor();
    await frame.locator('#mark-read[aria-pressed=true]').waitFor();
    await frame.locator('#mark-read').click();
    await frame.locator('#mark-read[aria-pressed=false]').waitFor();
    await deliver({});
    await card.filter({hasText:initial.article.title}).waitFor();
    await frame.locator('#shelf-toggle').click();
    await frame.locator('#read-label').click();
    const remaining = await frame.locator('#read-list .shelf-row').count();
    assert.ok(remaining > 0);
    await frame.locator('#read-list .shelf-remove').first().click();
    assert.equal(await frame.locator('#read-list .shelf-row').count(),remaining-1);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  try {
    for (const mode of ['widget','session','memory']) await run(mode);
  } finally { await browser.close(); }
});
