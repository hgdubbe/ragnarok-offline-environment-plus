const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawnSync}=require('node:child_process');
const chrome=[process.env.CHROME_BIN,`${process.env.ProgramFiles}/Google/Chrome/Application/chrome.exe`,'/usr/bin/chromium'].find(p=>p&&fs.existsSync(p));
function render(fragment, impacts=false){
    const canvas=document.querySelector('canvas'), gl=canvas.getContext('webgl2');
    const program=gl.createProgram();
    function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,'#version 300 es\n'+src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(program,s);}
    shader(gl.VERTEX_SHADER,'out vec2 vUv;void main(){vUv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.*vUv-1.,0.,1.);}');
    shader(gl.FRAGMENT_SHADER,'precision highp float;in vec2 vUv;out vec4 fragColor;uniform sampler2D uTexture;uniform bool uHasDepth;uniform float uTime;\n'+fragment);
    gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
    const l=n=>gl.getUniformLocation(program,n), n=canvas.width;
    function tex(unit,name,pattern){
        gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
        const data=Uint8Array.from({length:n*n*4},(_,i)=>i%4===3?255:pattern((i>>2)%n));
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,n,n,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.uniform1i(l(name),unit);
    }
    if(impacts){
        tex(0,'uTexture',()=>96);
        tex(1,'uImpactDepth',x=>x<16?128:x<32?128+4*(x-16):255);
        tex(6,'uPoolFloor',x=>x<16?128:x<32?128+4*(x-16):255);
        gl.uniform1f(l('uImpactGroundReady'),1);
        gl.uniformMatrix4fv(l('uImpactInverse'),false,[6,0,0,0,0,0,6,0,0,2,0,0,0,0,0,1]);
        const coverage=(rate,depth,size=1.6)=>{
            gl.uniform1i(l('uHasDepth'),depth);gl.uniform1f(l('uImpactRain'),rate);
            gl.uniform1f(l('uImpactSize'),size);
            const counts=[0,0,0];
            for(let t=0;t<8;t++){
                gl.uniform1f(l('uTime'),t*.137);gl.drawArrays(gl.TRIANGLES,0,3);
                const out=new Uint8Array(n*n*4);gl.readPixels(0,0,n,n,gl.RGBA,gl.UNSIGNED_BYTE,out);
                for(let i=0;i<out.length;i+=4) if(out[i]!==96) counts[Math.floor((i/4%n)/16)]++;
            }
            return counts;
        };
        const result={dry:coverage(0,1),missing:coverage(1,0),light:coverage(.2,1),heavy:coverage(1,1),small:coverage(1,1,1),large:coverage(1,1,2.4),off:coverage(1,1,0)};
        const rates=[.23,.57,.86,1,1.5,2.5];
        const samples=rates.map(rate=>coverage(rate,1,1)[0]);
        // Previous 1x schedule produced 204 marked pixels at normal rain in this fixed fixture.
        if(samples[3]<300) throw Error('Expected denser ground impacts: '+samples);
        if(!samples.every((count,i)=>!i || count>samples[i-1])) throw Error('Rain response plateau: '+samples);


        // Native framebuffer crop: one impact cell projects to 32 x 24 pixels.
        // Inspect just tile (0,0), so neighbouring hits cannot inflate its bounds.
        tex(1,'uImpactDepth',()=>128);tex(6,'uPoolFloor',()=>128);
        gl.uniform1f(l('uImpactSize'),1);
        gl.uniformMatrix4fv(l('uImpactInverse'),false,[3,0,0,0,0,0,4,0,0,2,0,0,3,0,4,1]);
        // Isolate one stream so the crop measures one glyph, not overlapping hits.
        gl.uniform1f(l('uImpactRain'),.5);
        let silhouette={area:0};
        for(let t=0;t<120;t++){
            gl.uniform1f(l('uTime'),t/60);gl.drawArrays(gl.TRIANGLES,0,3);
            const out=new Uint8Array(32*24*4);gl.readPixels(0,0,32,24,gl.RGBA,gl.UNSIGNED_BYTE,out);
            let xs=[],ys=[],ink=0,body=0;
            const glyph=Array.from({length:24},()=>Array(32).fill('.'));
            for(let i=0;i<32*24;i++){
                const delta=out[i*4]-96;if(Math.abs(delta)<8)continue;
                const x=i%32,y=i>>5;xs.push(x);ys.push(y);
                glyph[y][x]=delta<0?'s':'o';if(delta<0)ink++;else body++;
            }
            if(xs.length<=silhouette.area)continue;
            const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x+1,h=Math.max(...ys)-y+1;
            silhouette={w,h,area:xs.length,ink,body,rows:glyph.slice(y,y+h).reverse().map(row=>row.slice(x,x+w).join(''))};
            // Export actual framebuffer pixels, not a reconstruction of the glyph.
            result.proof=canvas.toDataURL('image/png').split(',')[1];
        }
        result.silhouette=silhouette;

        // Compress either screen axis to exercise horizontal and vertical streaks.
        tex(1,'uImpactDepth',()=>128);
        tex(6,'uPoolFloor',()=>128);
        gl.uniform1f(l('uImpactSize'),2.4);
        let longest=0, bright=0, peak=0;
        for(const [matrix,horizontal] of [
            [[6,0,0,0,0,0,.24,0,0,2,0,0,0,0,2,1],false],
            [[0,0,.24,0,6,0,0,0,0,2,0,0,0,0,2,1],true],
        ]) {
            gl.uniformMatrix4fv(l('uImpactInverse'),false,matrix);
            for(let t=0;t<32;t++){
                gl.uniform1f(l('uTime'),t*.121);gl.drawArrays(gl.TRIANGLES,0,3);
                const out=new Uint8Array(n*n*4);gl.readPixels(0,0,n,n,gl.RGBA,gl.UNSIGNED_BYTE,out);
                for(let x=0;x<n;x++){
                    let run=0;
                    for(let y=0;y<n;y++){
                        const red=out[(horizontal?x*n+y:y*n+x)*4];
                        peak=Math.max(peak,red);
                        if(red>108){bright++;longest=Math.max(longest,++run);}else run=0;
                    }
                }
            }
        }
        tex(1,'uImpactDepth',x=>x<16?128:x<32?128+4*(x-16):255);
        gl.uniformMatrix4fv(l('uImpactInverse'),false,[6,0,0,0,0,0,6,0,0,2,0,0,0,0,0,1]);

        // Same visible floor and scene depth: fully filled cells suppress
        // solid impacts, while the rest of the map still takes them.
        tex(6,'uPoolFloor',x=>x<16?128:x<32?128+4*(x-16):255);
        tex(7,'uPoolTerrain',x=>x<2?255:0);
        gl.uniform1i(l('uPoolSceneDepth'),1);
        gl.uniform2f(l('uPoolMapSize'),n,n);
        gl.uniform1f(l('uPoolAmount'),1);
        gl.uniform1f(l('uPoolOpacity'),1);
        // A separate transform assigns the left screen third to mask x < 2.
        gl.uniformMatrix4fv(l('uPoolClipToWorld'),false,[3,0,0,0,0,0,6,0,0,2,0,0,3,0,6,1]);
        const pooled=coverage(1,1);
        gl.uniform1f(l('uPoolOpacity'),0);
        const hiddenPool=coverage(1,1);
        // Grass blades write scene depth after the ground snapshot. They must
        // not become a canvas for the terrain impact shader.
        tex(6,'uPoolFloor',x=>x<16?142:x<32?128+4*(x-16):255);
        gl.uniform1f(l('uImpactGroundReady'),1);
        const grass=coverage(1,1,2.4);
        gl.uniform1f(l('uImpactGroundReady'),0);

        tex(1,'uImpactDepth',()=>128);
        tex(5,'uNativeWaterMask',x=>x<2?255:0);
        gl.uniform3f(l('uNativeWater'),1,-.15,0);
        gl.uniform1i(l('uHasDepth'),1);
        gl.uniform1f(l('uImpactRain'),1);
        gl.uniform1f(l('uPoolRain'),1);
        gl.uniform1f(l('uImpactSize'),0);
        gl.uniformMatrix4fv(l('uImpactInverse'),false,[3,0,0,0,0,0,3,0,0,2,0,0,3,0,3,1]);
        let nativeInk=0, dryInk=0, coveredWater=0;
        for(let t=0;t<12;t++){
            gl.uniform1f(l('uTime'),t*.121);gl.drawArrays(gl.TRIANGLES,0,3);
            const out=new Uint8Array(n*n*4);gl.readPixels(0,0,n,n,gl.RGBA,gl.UNSIGNED_BYTE,out);
            for(let i=0;i<out.length;i+=4) if(out[i]!==96) ((i/4)%n<16?nativeInk++:dryInk++);
            gl.uniform3f(l('uNativeWater'),1,.15,0);
            gl.drawArrays(gl.TRIANGLES,0,3);gl.readPixels(0,0,n,n,gl.RGBA,gl.UNSIGNED_BYTE,out);
            coveredWater+=out.filter((v,i)=>i%4===0&&v!==96).length;
            gl.uniform3f(l('uNativeWater'),1,-.15,0);
        }
        return {...result,longest,bright,peak,pooled,hiddenPool,grass,nativeInk,dryInk,coveredWater,error:gl.getError()};
    }
    tex(0,'uTexture',x=>x<16?96:x<32?144:188);tex(1,'uWetDepth',()=>128);
    gl.uniform1i(l('uHasDepth'),1);gl.uniform3f(l('uWetEye'),0,-5,9);
    gl.uniformMatrix4fv(l('uWetInverse'),false,[2,0,0,0,0,0,2,0,0,1,0,0,0,0,0,1]);
    function draw(wet){gl.uniform1f(l('uWetAmount'),wet);gl.drawArrays(gl.TRIANGLES,0,3);const out=new Uint8Array(n*4);gl.readPixels(0,24,n,1,gl.RGBA,gl.UNSIGNED_BYTE,out);return Array.from(out).filter((_,i)=>i%4===0);}
    const dry=draw(0), damp=draw(.35), soaked=draw(.95);
    // The pixel immediately beside a depth break still belongs to the
    // original surface; its sheen must not turn into a dry outline.
    tex(1,'uWetDepth',x=>x<12?128:245);
    const besideEdge=draw(.95);
    tex(1,'uWetDepth',x=>Math.max(0,128-Math.max(0,x-8)*12));
    const crease=draw(.95);
    tex(1,'uWetDepth',()=>128);
    gl.uniform3f(l('uWetEye'),-1.3,-9,0);
    const headOn=draw(.95);
    return {dry,damp,soaked,headOn,besideEdge,crease,error:gl.getError()};
}
function runShader(fragment,impacts=false){
    const dir=fs.mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),'weather-wet-film-'));
    try{
        const file=path.join(dir,'test.html');
        fs.writeFileSync(file,`<body><canvas width="48" height="48"></canvas><script>try{document.body.textContent=JSON.stringify((${render})(${JSON.stringify(fragment)},${impacts}));}catch(e){document.body.textContent=String(e.stack);}</script>`);
        const r=spawnSync(chrome,['--headless','--mute-audio','--no-first-run','--disable-extensions','--use-angle=swiftshader','--enable-unsafe-swiftshader','--user-data-dir='+path.join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:60000});
        assert.equal(r.status,0,r.error?.message||r.stderr);
        const m=r.stdout.match(/<body>(\{.*\})<\/body>/);assert.ok(m,r.stdout.slice(0,1000));
        return JSON.parse(m[1]);
    }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
}
test('wet film deepens texture shadows but also brightens existing stone highlights, without bands on uniform stone',{skip:!chrome&&'set CHROME_BIN'},async()=>{
        const {WET_FRAGMENT}=await import('../client/weather/wet-weather.js');
        const {dry,damp,soaked,headOn,besideEdge,crease,error}=runShader(WET_FRAGMENT);
        assert.equal(error,0); assert.deepEqual([dry[8],dry[24],dry[40]],[96,144,188]);
        assert.ok(headOn[8]<dry[8],'dark recesses retain absorption away from the sky sheen');
        assert.ok(soaked[8]>=dry[8]+4 && soaked[8]>damp[8],`dark surface should catch grazing light: ${soaked[8]}`);
        assert.ok(soaked[8]-headOn[8]>=8 && soaked[8]-dry[8]<=28,'angle changes the sheen without a bright wash');
        assert.ok(soaked[40]>=dry[40]+4&&soaked[40]>damp[40],JSON.stringify({damp,soaked}));
        const middle=soaked.slice(18,30);
        assert.ok(Math.max(...middle)-Math.min(...middle)<=3,JSON.stringify(middle));
        assert.ok(Math.abs(besideEdge[11]-soaked[11])<=2,
            `wet sheen breaks beside a depth edge: ${besideEdge[11]} vs ${soaked[11]}`);
        const across=crease.slice(4,13);
        const jump=Math.max(...across.slice(1).map((value,i)=>Math.abs(value-across[i])));
        assert.ok(jump<=8 && Math.abs(across[0]-across.at(-1))>=8,
            `connected slope should blend without flattening the gloss: ${across}`);
});
test('rain marks appear on flat and sloped surfaces, but not sky or missing depth',{skip:!chrome&&'set CHROME_BIN'},async()=>{
    const {RAIN_IMPACTS_FRAGMENT}=await import('../client/weather/rain-impacts.js');
    const {proof,silhouette,dry,missing,light,heavy,small,large,off,longest,bright,peak,pooled,hiddenPool,grass,nativeInk,dryInk,coveredWater,error}=runShader(RAIN_IMPACTS_FRAGMENT,true);
    if(process.env.RAIN_IMPACT_PROOF)fs.writeFileSync(process.env.RAIN_IMPACT_PROOF,Buffer.from(proof,'base64'));
    // These are rendered pixels: verify the raised, detached drops as well as
    // the dense contact mass. A filled rectangle or a wide line must fail.
    const rows=silhouette.rows;
    assert.deepEqual([silhouette.w,silhouette.h],[12,10]);
    assert.ok(rows[0].includes('oo') && /o\.{4,}o/.test(rows[2]) && rows.at(-2).includes('oooooo'));
    console.log('Default impact:',JSON.stringify(silhouette));
    assert.ok(silhouette.w>=10 && silhouette.h>=7 && silhouette.body>=25 && silhouette.ink>=5,'default needs a filled, raised splash with contact shadow');
    assert.ok(grass[0]===0 && grass[1]>0,`foreground depth should reject splashes without losing ground hits: ${grass}`);
    assert.ok(peak<=145, `ground splash highlights exceed the contrast budget: ${peak}`);
    assert.ok(large[0]>=small[0]*2 && large[0]>=100,`large marks need a readable footprint: ${small} → ${large}`);
    // A ten-texel bright stroke scaled to 240% can span 24 samples.
    assert.ok(bright>0 && longest<=24,`stretched impact: ${longest}px, bright pixels: ${bright}`);
    assert.deepEqual(pooled,[0,heavy[1],0]);
    assert.deepEqual(hiddenPool,heavy);
    assert.equal(error,0);
    assert.ok(nativeInk>0,`map water should show ripples even when solid splashes are off: ${JSON.stringify({nativeInk,dryInk,coveredWater,heavy})}`);
    assert.equal(dryInk,0);
    assert.equal(coveredWater,0);
    assert.deepEqual(dry,[0,0,0]);
    assert.deepEqual(missing,[0,0,0]);
    assert.equal(heavy[2],0);
    assert.ok(heavy[0]>small[0] && large[0]>heavy[0], JSON.stringify({small,heavy,large}));
    assert.deepEqual(off,[0,0,0]);
    assert.ok(heavy[0]>light[0] && heavy[1]>light[1] && heavy[1]>0,JSON.stringify({light,heavy}));
});
