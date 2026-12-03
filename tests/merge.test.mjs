import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('one client entry includes all three components and current rain implementation', async () => {
    const entry = new URL('../client/index.js', import.meta.url);
    assert.ok(existsSync(entry), 'Environment+ client entry is missing');
    const { default: init } = await import(entry);
    globalThis.Image = class {};
    const hooks = [], passes = [];
    init({}, { preferences: {get: (_, fallback) => fallback, set() {}}, graphics: {
        hook: hook => hooks.push(hook), registerPass: pass => passes.push(pass),
    }});
    assert.ok(hooks.length >= 3);
    for (const name of ['Wet surfaces', 'Rain impacts', 'Rain pools', 'Regional weather']) assert.ok(passes.some(pass => pass.name === name), name);
});

test('legacy density values migrate independently and resets do not reimport', async () => {
    const { componentPreferences } = await import('../client/preferences.js');
    const old = new Map([['ragnarok:plugin:eG-Details-plus:density', '{"value":80}'], ['ragnarok:plugin:eG-Wildlife-plus:density', '{"frequency":42}']]);
    const data = new Map();
    const current = {get:(k,d)=>data.has(k)?data.get(k):d,set:(k,v)=>data.set(k,v)};
    const make = name => componentPreferences(current,name,key=>old.get(key));
    assert.deepEqual(make('details').get('density',null), {value:80});
    assert.deepEqual(make('wildlife').get('density',null), {frequency:42});
    make('details').set('density',null);
    assert.equal(make('details').get('density',null),null);
    assert.deepEqual(make('wildlife').get('density',null), {frequency:42});
});
