import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';

const chrome=[process.env.CHROME_BIN,`${process.env.ProgramFiles}/Google/Chrome/Application/chrome.exe`,'/usr/bin/chromium'].find(p=>p&&existsSync(p));
test('blizzard peak and lull preserve foreground contrast while obscuring distant detail',async ()=>{
    assert.ok(chrome,'set CHROME_BIN to a Chrome executable');
    const profile=mkdtempSync(join(process.env.TMPDIR||tmpdir(),'blizzard-'));
    // dump-dom can exit while OfflineAudioContext is still rendering on its audio thread.
    const child=spawn(chrome,['--headless','--mute-audio','--no-first-run','--disable-extensions',
        '--use-angle=swiftshader','--enable-unsafe-swiftshader','--allow-file-access-from-files',
        '--remote-debugging-pipe','--user-data-dir='+profile],{stdio:['ignore','ignore','ignore','pipe','pipe']});
    const pending=new Map();let seq=0,buffer='';
    child.stdio[4].setEncoding('utf8').on('data',chunk=>{buffer+=chunk;let end;
        while((end=buffer.indexOf('\0'))>=0){const msg=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
            if(pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id);}}});
    function send(method,params,sessionId){const id=++seq;return new Promise(resolve=>{pending.set(id,resolve);
        child.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');}).then(msg=>{assert.ok(!msg.error,JSON.stringify(msg.error));return msg.result;});}
    const timeout=setTimeout(()=>{child.kill();for(const done of pending.values())done({error:'Chrome timed out'});},45000);
    try {
        const {targetId}=await send('Target.createTarget',{url:'about:blank'});
        const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
        await send('Page.navigate',{url:new URL('./blizzard.html',import.meta.url).href},sessionId);
        let report;for(let i=0;i<200;i++){
            report=(await send('Runtime.evaluate',{expression:'document.getElementById("result")?.textContent'},sessionId)).result.value;
            if(report && report!=='pending')break;await new Promise(r=>setTimeout(r,100));
        }
        assert.match(report??'',/^PASS /);console.log(report);
    } finally {clearTimeout(timeout);if(child.exitCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill();await exited;}
        rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
