import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const chrome=[process.env.CHROME_BIN,`${process.env.ProgramFiles}/Google/Chrome/Application/chrome.exe`,'/usr/bin/chromium'].find(p=>p&&existsSync(p));
test('rain remains source-over the shaded pool; dry and excluded pixels are unchanged',()=>{
    assert.ok(chrome,'set CHROME_BIN to a Chrome executable');
    const profile=mkdtempSync(join(process.env.TMPDIR||tmpdir(),'pool-rain-'));
    try {
        const page=new URL('./pool-rain-composite.html',import.meta.url);
        const result=spawnSync(chrome,['--headless','--mute-audio','--no-first-run','--disable-extensions',
            '--use-angle=swiftshader','--enable-unsafe-swiftshader','--allow-file-access-from-files',
            '--virtual-time-budget=5000','--user-data-dir='+profile,'--dump-dom',page.href],{encoding:'utf8',timeout:60000});
        assert.equal(result.status,0,result.error?.message||result.stderr);
        assert.equal(result.stdout.match(/<pre id="result">([^<]*)/)?.[1],'PASS');
    } finally {rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
