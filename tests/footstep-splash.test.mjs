import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {POOL_FRAGMENT} from '../client/weather/rain-pools.js';

// Draw the shipped composite over an opaque, fully pooled patch. Compare matched
// frames, not absolute colors, so changing the pool paint cannot fake a splash.
function render(fragment){
    const n=96,gl=document.querySelector('canvas').getContext('webgl2'),program=gl.createProgram();
    for(const [type,src] of [[gl.VERTEX_SHADER,'out vec2 vUv;void main(){vUv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.*vUv-1.,0.,1.);}'],[gl.FRAGMENT_SHADER,'precision highp float;in vec2 vUv;out vec4 fragColor;uniform sampler2D uTexture;uniform bool uHasDepth;uniform float uTime;\n'+fragment]]){
        const s=gl.createShader(type);gl.shaderSource(s,'#version 300 es\n'+src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(program,s);
    }
    gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
    const loc=name=>gl.getUniformLocation(program,name);
    for(const [i,name,value] of [[0,'uTexture',118],[1,'uPoolFloor',128],[2,'uPoolSceneDepth',128],[3,'uPoolTerrain',255]]){
        gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,n,n,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4*n*n).fill(value));
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.uniform1i(loc(name),i);
    }
    gl.uniform2f(loc('uPoolMapSize'),4,4); gl.uniform1i(loc('uHasDepth'),1);
    for(const name of ['uPoolAmount','uPoolOpacity'])gl.uniform1f(loc(name),1);
    gl.uniformMatrix4fv(loc('uPoolClipToWorld'),false,[1,0,0,0,0,0,1.4,0,0,1,0,0,2,0,2,1]);
    function draw(age,strength,rain=0){
        const contacts=new Float32Array(16);contacts.set([2,2,age,1]);gl.uniformMatrix4fv(loc('uPoolContacts'),false,contacts);
        gl.uniform1f(loc('uPoolContactStrength'),strength);gl.uniform1f(loc('uPoolRain'),rain);gl.drawArrays(gl.TRIANGLES,0,3);
        const data=new Uint8Array(n*n*4);gl.readPixels(0,0,n,n,gl.RGBA,gl.UNSIGNED_BYTE,data);return data.filter((_,i)=>!(i%4));
    }
    const base=draw(.13,0),wet=draw(.13,.75),late=draw(.86,.75),rain=draw(.13,0,1);
    let above=0,below=0,shadow=0,left=0,right=0; const lit=new Set();
    for(let i=0;i<base.length;i++){
        const d=wet[i]-base[i],x=i%n-n/2,y=Math.floor(i/n)-n/2;
        if(d>6){lit.add(i);if(y>=0)above++;else below++;if(x<0)left++;else right++;}if(d< -3 && Math.abs(y)<6)shadow++;
    }
    const islands=[];while(lit.size){const q=[lit.values().next().value];lit.delete(q[0]);for(let k=0;k<q.length;k++)for(const d of [-1,1,-n,n])if(lit.delete(q[k]+d))q.push(q[k]+d);islands.push(q.length);}
    const debug=gl.getExtension('WEBGL_debug_renderer_info');
    return {renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),above,below,shadow,left,right,islands,expired:late.every((v,i)=>v===base[i]),rainPixels:rain.filter((v,i)=>v!==base[i]).length,error:gl.getError()};
}

test('walking paints a shaded, asymmetric lifted sheet and detached beads, not a hollow ring',t=>{
    const chrome=[process.env.CHROME_BIN,`${process.env.ProgramFiles}/Google/Chrome/Application/chrome.exe`,'/usr/bin/chromium','/usr/bin/google-chrome'].find(p=>p&&existsSync(p));
    assert.ok(chrome,'set CHROME_BIN for the headless WebGL2 fixture');
    const dir=mkdtempSync(path.join(process.env.TMPDIR||tmpdir(),'foot-splash-'));
    try{
        const file=path.join(dir,'fixture.html');writeFileSync(file,`<body><canvas width="96" height="96"></canvas><script>try{document.body.textContent=JSON.stringify((${render})(${JSON.stringify(POOL_FRAGMENT)}))}catch(e){document.body.textContent=e.stack}</script>`);
        const r=spawnSync(chrome,['--headless','--mute-audio','--no-first-run','--disable-extensions','--enable-gpu','--user-data-dir='+path.join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:60000});assert.equal(r.status,0,r.error?.message||r.stderr);
        const m=r.stdout.match(/<body>(\{.*\})<\/body>/);assert.ok(m,r.stdout);const s=JSON.parse(m[1]);t.diagnostic(JSON.stringify(s));
        assert.equal(s.error,0);assert.ok(s.above>2*s.below,'sheet rises above heel');assert.ok(s.shadow>5,'heel darkens water');assert.ok(Math.max(s.left,s.right)>1.3*Math.min(s.left,s.right),'unequal wings');assert.ok(s.islands.filter(v=>v>=2).length>=3,'sheet and at least two droplets');assert.ok(s.expired);assert.ok(s.rainPixels>0,'ambient rain survives with footsteps off');
    }finally{rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
