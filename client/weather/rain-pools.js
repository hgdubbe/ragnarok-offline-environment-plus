const unit = value => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

const fillCurve = (lo, hi, value) => {
    const t = unit((value-lo)/(hi-lo));
    return t*t*(3-2*t);
};

// Closed-form fill/drain: the same rain duration gives the same amount at any FPS.
export function advancePools(level, rain, seconds) {
    rain = unit(rain);
    const fill = .024 * rain ** 1.28;
    const drain = .023 * (1 - rain) ** 2 + .002;
    const target = fill / (fill + drain);
    return target + (unit(level) - target) * Math.exp(-(fill + drain) * Math.max(0, seconds || 0));
}

// Flood from open boundaries and native water, always visiting the lowest
// available outlet first. GND Y increases down, so higher Y is lower ground.
// A cell holds only the difference between its floor and its escape level.
function basinDepths(floor, mask, width, height) {
    const queue = [], seen = new Uint8Array(floor.length), cap = new Float32Array(floor.length);
    function push(i, level) {
        seen[i] = 1;
        cap[i] = level;
        let n = queue.length;
        while (n > 0) {
            const parent = (n-1)>>1;
            if (cap[queue[parent]] >= level) break;
            queue[n] = queue[parent]; n = parent;
        }
        queue[n] = i;
    }
    for (let i=0;i<floor.length;i++) {
        const x=i%width;
        if (x===0 || x===width-1 || i<width || i>=floor.length-width || !mask[i*4+1]) push(i,floor[i]);
    }
    while (queue.length) {
        const i=queue[0], last=queue.pop();
        if (queue.length) {
            let n=0;
            while (2*n+1<queue.length) {
                let c=2*n+1;
                if (c+1<queue.length && cap[queue[c+1]]>cap[queue[c]]) c++;
                if (cap[last]>=cap[queue[c]]) break;
                queue[n]=queue[c]; n=c;
            }
            queue[n]=last;
        }
        const x=i%width;
        for (let dz=-1;dz<=1;dz++) for (let dx=-1;dx<=1;dx++) {
            const j=i+dz*width+dx;
            if (x+dx<0 || x+dx>=width || j<0 || j>=floor.length || seen[j]) continue;
            push(j,Math.min(floor[j],cap[i]));
        }
    }
    // Keep the full terrain depression below its natural outlet. Rain
    // controls how much of that footprint fills; opacity is independent.
    for (let i=0;i<floor.length;i++) if (mask[i*4+1]) {
        const depth = floor[i]-cap[i];
        if (depth>=.075) mask[i*4+2]=Math.round(255*unit(depth/.55));
    }
    // Keep relative relief in deep basins, where absolute depth saturates.
    // Without it, a deep saddle and the hollows on either side fill together.
    const component = [];
    for (let i=0;i<floor.length;i++) {
        if (!mask[i*4+2] || mask[i*4+3]) continue;
        component.length=0;
        component.push(i);
        mask[i*4+3]=1;
        let deepest=.55;
        for (let head=0;head<component.length;head++) {
            const j=component[head], x=j%width;
            deepest=Math.max(deepest,floor[j]-cap[j]);
            for (const k of [x>0?j-1:-1,x<width-1?j+1:-1,j-width,j+width]) {
                if (k<0 || k>=floor.length || !mask[k*4+2] || mask[k*4+3]) continue;
                mask[k*4+3]=1;
                component.push(k);
            }
        }
        for (const j of component) mask[j*4+3]=Math.max(1,Math.round(255*(floor[j]-cap[j])/deepest));
    }
}

// RGB: material preference, categorical eligibility, depth below the outlet.
// This does not reconstruct ground geometry. The engine's own depth does that.
export function poolTerrain(map) {
    const { width, height, cellTexture, cellHeights, altitude, textureNames } = map ?? {};
    const count = width * height;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
        !cellTexture || cellTexture.length < count || !cellHeights || cellHeights.length < count * 4 ||
        typeof altitude?.cellType !== 'function') return null;
    const materials = (textureNames || []).map(name => /grass|moss|leaf|lawn|초원|잔디|풀|芝|草/i.test(name) ? .52 :
        /dirt|trail|path|sand|soil|흙|모래|길/i.test(name) ? 1 : .86);
    const water = map.water?.();
    const waterY = Number.isFinite(water?.level) && water.vertCount > 0
        ? water.level - Math.abs(water.waveHeight || 0) : Infinity;
    const mask = new Uint8Array(count * 16);
    const stride = width * 2;
    const floor = new Float32Array(count * 4);
    floor.fill(Infinity); // Missing cells are drains, never dams.
    for (let z = 0; z < height; z++) for (let x = 0; x < width; x++) {
        const i = z * width + x;
        if (cellTexture[i] < 0 || !Number.isInteger(cellTexture[i])) continue;
        const a = cellHeights[i * 4], b = cellHeights[i * 4 + 1];
        const c = cellHeights[i * 4 + 2], d = cellHeights[i * 4 + 3];
        if (![a,b,c,d].every(Number.isFinite)) continue;
        // RMS of the two gradients: opposite edges of a saddle must not cancel.
        const grade = Math.SQRT1_2 * .5 * Math.hypot(b-a,d-c,c-a,d-b);
        const retain = (materials[cellTexture[i]] ?? .86) * (1 - .8 * unit((grade - .12) / .95));
        for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) {
            const tx = x * 2 + k, tz = z * 2 + j;
            const p = tz * stride + tx;
            const u=(k+.5)*.5, v=(j+.5)*.5;
            // Same diagonal as GND. Height shapes basins; it never gates depth visibility.
            floor[p] = u>=v ? a+(b-a)*u+(d-b)*v : a+(d-c)*u+(c-a)*v;
            const bits = altitude.cellType(tx,tz);
            // Walkability is navigation data, not a visual floor boundary.
            if ((bits & (altitude.TYPE?.WATER ?? 4)) ||
                Math.min(a,b,c,d) >= waterY) continue;
            mask[p*4] = Math.round(retain * 255);
            mask[p*4 + 1] = 255;
        }
    }
    basinDepths(floor,mask,stride,height*2);
    return mask;
}

const POOL_UNIFORMS = `
uniform highp sampler2D uPoolFloor, uPoolTerrain, uPoolSceneDepth;
uniform mat4 uPoolClipToWorld;
uniform vec2 uPoolMapSize;
uniform float uPoolAmount, uPoolRain, uPoolOpacity, uPoolShimmer;
uniform mat4 uPoolContacts;
uniform float uPoolContactStrength;
`;
export const POOL_PATTERN = `
float seed(vec2 p) {
    vec3 v = fract(p.xyx * vec3(.1031,.1030,.0973));
    v += dot(v,v.yzx + 33.33);
    return fract((v.x+v.y)*v.z);
}
float paper(vec2 p) {
    vec2 k = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    return mix(mix(seed(k),seed(k+vec2(1,0)),f.x),mix(seed(k+vec2(0,1)),seed(k+vec2(1,1)),f.x),f.y);
}
vec3 worldAt(vec2 uv, float depth) {
    vec4 p = uPoolClipToWorld * vec4(uv*2.-1.,depth*2.-1.,1.);
    return p.xyz / p.w;
}
float rainInk(vec2 p) {
    if (uPoolRain <= .005) return 0.;
    vec2 q = p / 1.15, tile = floor(q);
    float r = seed(tile + 731.);
    if (r > min(.82,.12+.57*uPoolRain)) return 0.;
    float phase = fract(uTime * (.89+.48*r) + r*13.7);
    if (phase > .72) return 0.;
    vec2 center = .25+.50*vec2(seed(tile+29.),seed(tile+53.));
    vec2 d = fract(q)-center;
    float radius = .035+.31*phase;
    float dist = length(d);
    float stroke = 1.-smoothstep(.011,.026,abs(dist-radius));
    float broken = smoothstep(-.25,.25,cos(atan(d.y,d.x)*3.+r*29.));
    float ring = stroke * broken * (1.-phase/.72);
    // A brief central mark and two outward flecks precede the broken ring.
    float fresh = smoothstep(0.,.018,phase)*(1.-smoothstep(.04,.16,phase));
    vec2 side = vec2(cos(r*6.283),sin(r*6.283));
    vec2 local = vec2(dot(d,side),dot(d,vec2(-side.y,side.x)));
    float core = 1.-smoothstep(.020,.058,length(local*vec2(.82,1.35)));
    vec2 fleck = vec2(abs(local.x)-(.038+.47*phase),local.y-.014);
    float spray = 1.-smoothstep(.011,.037,length(fleck*vec2(1.,1.4)));
    return max(ring, fresh*(.65*core+.32*spray)*smoothstep(.005,.45,uPoolRain));
}
`;
const POOL_COVERAGE = `
vec4 poolCoverage(vec2 uv) {
    if (!uHasDepth || uPoolAmount <= .001 || uPoolOpacity <= 0.) return vec4(0.);
    ivec2 size = textureSize(uPoolFloor,0);
    if (any(notEqual(size,textureSize(uPoolSceneDepth,0)))) return vec4(0.);
    ivec2 px = clamp(ivec2(uv*vec2(size)),ivec2(0),size-1);
    float floorZ = texelFetch(uPoolFloor,px,0).r;
    float sceneZ = texelFetch(uPoolSceneDepth,px,0).r;
    if (floorZ >= 1. || abs(floorZ-sceneZ) > .00000009) return vec4(0.);
    vec2 p = worldAt((vec2(px)+.5)/vec2(size),floorZ).xz;
    if (any(lessThan(p,vec2(0))) || any(greaterThanEqual(p,uPoolMapSize))) return vec4(0.);
    if (texelFetch(uPoolTerrain,ivec2(p),0).g < .5) return vec4(0.);
    vec4 soil = texture(uPoolTerrain,p/uPoolMapSize);
    if (soil.b < .012) return vec4(0.);
    // Fill the deepest available ground first. Subtle world-space strokes
    // break up the contact line without quantizing the shoreline.
    // The same waterline also governs foot contact. As it rises, nearby
    // lobes connect across the lower parts of their natural banks.
    // At onset, keep the shoreline close to the basin bottom. Ease into
    // the original late-storm waterline so broad pools can still form.
    float waterline = mix(.86-.22*uPoolAmount,.65-.46*uPoolAmount,
        smoothstep(.22,.60,uPoolAmount)) + .15*(1.-soil.r);
    float fillDepth = mix(soil.a,soil.b,smoothstep(.35,.76,uPoolAmount));
    float edge = fillDepth-waterline + .045*(paper(p*2.35)-.5);
    float aa = clamp(fwidth(edge)*.8,.014,.080);
    float shore = smoothstep(0.,aa,edge)*smoothstep(.48,.97,soil.g)*smoothstep(.035,.28,uPoolAmount);
    return vec4(p,edge,shore);
}
`;
export const POOL_ROUTING = POOL_UNIFORMS + POOL_PATTERN + POOL_COVERAGE;
import { POOL_RAIN_MATERIAL } from './pool-rain-composite.js';
export const POOL_FRAGMENT = POOL_ROUTING + POOL_RAIN_MATERIAL + `
void main() {
    fragColor = texture(uTexture,vUv);
    vec4 coverage=poolCoverage(vUv);
    vec2 p=coverage.xy;
    float edge=coverage.z, shore=coverage.w;
    if (shore <= 0.) return;
    vec4 substrate = poolSubstrate(fragColor.rgb,vUv);
    vec3 ground = substrate.rgb;
    float tone = dot(ground,vec3(.30,.57,.13));
    // Painted body and a shallow band, with a quiet fill instead of a dark
    // copy of the ground. Leave gaps in the bank ink so it isn't a neon rim.
    // Let suspended sediment carry the local ground hue into the pool.
    // Compress contrast without replacing the mud or sand with a fixed tint.
    vec3 body = vec3(.145 + .31*tone + .035*paper(p*.82));
    body += .68*(ground-tone);
    float shallow = 1.-smoothstep(.04,.27,edge);
    vec3 pool = mix(body,ground*.79,shallow*.56);
    vec3 reflectedInk = mix(vec3(1.),ground/max(tone,.15),.40);
    // Two broken strokes inside the existing shore: dark sediment and a
    // softer inner glint. Neither stroke moves the approved waterline.
    float brush = paper(p*1.42+9.);
    float bankDepth = edge+.037*(paper(p*2.7+23.)-.5);
    float ink = (1.-smoothstep(.022,.082,bankDepth))*smoothstep(.28,.62,brush);
    float wash = smoothstep(.034,.072,bankDepth)*(1.-smoothstep(.087,.15,bankDepth));
    pool *= 1.-.19*ink;
    pool += reflectedInk*.12*wash*smoothstep(.43,.74,brush);
    pool += reflectedInk*.36*rainInk(p)*smoothstep(.025,.12,edge);
    if (uPoolContactStrength > 0.) {
        // Orient a small painted silhouette toward the camera. One brush unit
        // is a boot width, not a screen-pixel radius, so it follows zoom.
        vec2 right=dFdx(p), up=dFdy(p);
        float det=right.x*up.y-right.y*up.x;
        float boot=.30;
        for (int i=0;i<4;i++) {
            vec4 hit=uPoolContacts[i];
            if (hit.w<=0. || hit.z<0. || hit.z>=.46 || abs(det)<1e-10) continue;
            vec2 d=p-hit.xy;
            vec2 q=vec2(d.x*up.y-d.y*up.x,right.x*d.y-right.y*d.x)*length(right)/(det*boot);
            if (max(abs(q.x),abs(q.y))>2.) continue;
            q.x*=seed(hit.xy+13.)<.5 ? -1. : 1.;
            float t=hit.z/.46, lift=4.*t*(1.-t);
            float weight=hit.w*uPoolContactStrength*(1.-smoothstep(.42,1.,t))*smoothstep(.02,.13,edge);
            float shade=1.-smoothstep(.58,1.,length((q-vec2(.07,-.04))/vec2(.73,.19)));
            pool*=1.-.46*weight*shade;

            // A broad root pulls out into unequal curling tongues. Valley cuts
            // and the light catching only the upper lip keep the sheet legible.
            vec2 s=q/vec2(.60+.53*t,.21+.84*lift);
            float x=s.x;
            float lip=.35+.64*exp(-26.*(x-.75)*(x-.75))+.30*exp(-38.*(x+.54)*(x+.54));
            float belly=-.06+.34*x*x;
            float sheet=smoothstep(-.05,.05,min(min(x+.80,1.10-x),min(lip-s.y,s.y-belly)));
            float crest=smoothstep(lip-.22,lip-.04,s.y);
            vec2 bead=(q-vec2(.91+.64*t,.35+1.05*lift))/vec2(.12,.17);
            bead.x-=.40*bead.y;
            vec2 speck=(q-vec2(-.64-.37*t,.28+.81*lift))/vec2(.095,.12);
            float drops=1.-smoothstep(.66,1.,min(length(bead),length(speck)));
            pool+=reflectedInk*weight*(sheet*(.24+.32*crest)+.48*drops);
        }
    }
    if (uPoolShimmer > 0.) {
        // Separate soft glints drift over the water without repeating bands
        // or displacing the ground beneath them.
        vec2 drift = uTime*vec2(.18,-.09);
        float rain = uPoolRain;
        vec2 q = p*vec2(1.05,2.3)+drift;
        float broken = paper(p*3.1-drift*2.7+17.);
        float stroke = smoothstep(.60,.88,paper(q+rain*.72*(broken-.5)));
        stroke *= mix(1.,.35+.65*broken,rain);
        pool += reflectedInk*.110*stroke*uPoolShimmer*smoothstep(.04,.18,edge);
    }
    // Apply only the material change visible through the falling rain.
    fragColor.rgb += (pool-ground)*(shore*.94*uPoolOpacity)*(1.-substrate.a);
}
`;

// Invert projection * view via pivoted elimination. Handles asymmetric and
// orthographic projections without assuming how the camera stores offsets.
export function clipToWorld(view, projection, out, rows) {
    for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
            rows[r][c] = projection[r]*view[c*4] + projection[4+r]*view[c*4+1] +
                projection[8+r]*view[c*4+2] + projection[12+r]*view[c*4+3];
            rows[r][4+c] = r === c ? 1 : 0;
        }
    }
    for (let c = 0; c < 4; c++) {
        let p = c;
        for (let r = c+1; r < 4; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[p][c])) p = r;
        if (!(Math.abs(rows[p][c]) > 1e-10)) return false;
        if (p !== c) [rows[p],rows[c]] = [rows[c],rows[p]];
        const v = rows[c][c];
        for (let j = 0; j < 8; j++) rows[c][j] /= v;
        for (let r = 0; r < 4; r++) if (r !== c) {
            const m = rows[r][c];
            for (let j = 0; j < 8; j++) rows[r][j] -= m*rows[c][j];
        }
    }
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c*4+r] = rows[r][c+4];
    return true;
}

export function rainPools() {
    let gl, terrain, floor, frame, mask, waterMask, waterLevel, ready = false, size = [0,0], mapSize;
    const inverse = new Float32Array(16), rows = Array.from({length:4},()=>new Float64Array(8));
    function free() {
        if (frame) gl.deleteFramebuffer(frame);
        if (floor) gl.deleteTexture(floor);
        if (terrain) gl.deleteTexture(terrain);
        if (waterMask) gl.deleteTexture(waterMask);
        frame = floor = terrain = mask = null;
        waterMask = null;
        size = [0,0];
        ready = false;
    }
    function newTexture(width,height,format,filter,data) {
        const old = gl.getParameter(gl.TEXTURE_BINDING_2D);
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D,t);
        gl.texStorage2D(gl.TEXTURE_2D,1,format,width,height);
        if (data) gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,data);
        for (const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,k,filter);
        for (const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D,old);
        return t;
    }
    function attach(context,map) {
        free(); gl = context;
        if (typeof gl?.blitFramebuffer !== 'function' || map?.indoors) return;
        mapSize = [map.width*2,map.height*2];
        if (Math.max(...mapSize) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return;
        mask = poolTerrain(map);
        if (mask) terrain = newTexture(...mapSize,gl.RGBA8,gl.LINEAR,mask);
        const water = map.water?.();
        if (!water?.buffer || !(water.vertCount>0) || !Number.isFinite(water.level) || !gl.getBufferSubData) return;
        // Water is translucent and need not write scene depth. Use the actual
        // map water mesh footprint, not the walkability flags below it.
        const vertices = new Float32Array(water.vertCount*5);
        const previous = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
        try {
            gl.bindBuffer(gl.ARRAY_BUFFER,water.buffer);
            if (gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE)<vertices.byteLength) return;
            gl.getBufferSubData(gl.ARRAY_BUFFER,0,vertices);
        } finally { gl.bindBuffer(gl.ARRAY_BUFFER,previous); }
        const [width,height]=mapSize, pixels=new Uint8Array(width*height*4);
        for(let i=0;i+14<vertices.length;i+=15) {
            const ax=vertices[i], az=vertices[i+2], bx=vertices[i+5], bz=vertices[i+7], cx=vertices[i+10], cz=vertices[i+12];
            const det=(bx-ax)*(cz-az)-(cx-ax)*(bz-az);
            if (!Number.isFinite(det) || Math.abs(det)<1e-8) continue;
            for(let z=Math.max(0,Math.floor(Math.min(az,bz,cz)));z<Math.min(height,Math.ceil(Math.max(az,bz,cz)));z++) {
                for(let x=Math.max(0,Math.floor(Math.min(ax,bx,cx)));x<Math.min(width,Math.ceil(Math.max(ax,bx,cx)));x++) {
                    const px=x+.5-ax,pz=z+.5-az;
                    const u=(px*(cz-az)-pz*(cx-ax))/det, v=((bx-ax)*pz-(bz-az)*px)/det;
                    if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001) pixels[(z*width+x)*4]=255;
                }
            }
        }
        waterMask=newTexture(width,height,gl.RGBA8,gl.NEAREST,pixels);
        waterLevel=water.level;
    }
    function capture(ctx,level,groundImpacts=false) {
        ready = false;
        if (!terrain || (level <= .001 && !groundImpacts) || !clipToWorld(ctx.modelView,ctx.projection,inverse,rows)) return;
        const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
        if (!draw || gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER,gl.DEPTH_ATTACHMENT,
            gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE) !== gl.TEXTURE ||
            gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER,gl.DEPTH_ATTACHMENT,
                gl.FRAMEBUFFER_ATTACHMENT_DEPTH_SIZE) !== 24 ||
            gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER,gl.DEPTH_ATTACHMENT,
                gl.FRAMEBUFFER_ATTACHMENT_STENCIL_SIZE) !== 0) return;
        const [x,y,w,h] = gl.getParameter(gl.VIEWPORT);
        if (x || y || !w || !h) return;
        const scissor = gl.isEnabled(gl.SCISSOR_TEST);
        try {
            if (!frame) frame = gl.createFramebuffer();
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,frame);
            if (!floor || size[0] !== w || size[1] !== h) {
                if (floor) gl.deleteTexture(floor);
                floor = newTexture(w,h,gl.DEPTH_COMPONENT24,gl.NEAREST);
                size = [w,h];
                gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,floor,0);
                gl.drawBuffers([gl.NONE]);
            }
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER,draw);
            if (gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return;
            if (scissor) gl.disable(gl.SCISSOR_TEST);
            gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.DEPTH_BUFFER_BIT,gl.NEAREST);
            ready = true;
        } finally {
            if (scissor) gl.enable(gl.SCISSOR_TEST);
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,draw);
        }
    }
    function filledAt(x,z,level) {
        if (!mask || level<=.001 || !Number.isFinite(x) || !Number.isFinite(z) ||
            x<0 || z<0 || x>=mapSize[0] || z>=mapSize[1]) return false;
        const a=(Math.floor(z)*mapSize[0]+Math.floor(x))*4;
        if (!mask[a+1]) return false;
        const x0=Math.floor(x-.5), z0=Math.floor(z-.5), fx=x-.5-x0, fz=z-.5-z0;
        const sample=(dx,dz,c)=>mask[(Math.min(mapSize[1]-1,Math.max(0,z0+dz))*mapSize[0]+Math.min(mapSize[0]-1,Math.max(0,x0+dx)))*4+c]/255;
        const at=c=>(1-fz)*((1-fx)*sample(0,0,c)+fx*sample(1,0,c))+fz*((1-fx)*sample(0,1,c)+fx*sample(1,1,c));
        const blend=fillCurve(.35,.76,level);
        const spread=fillCurve(.22,.60,level);
        const waterline=(.86-.22*level)*(1-spread)+(.65-.46*level)*spread;
        return at(3)*(1-blend)+at(2)*blend>waterline+.15*(1-at(0))+.018;
    }
    function uniforms(level,rain,opacity,shimmer,contacts,contactStrength=0) {
        const active = gl.getParameter(gl.ACTIVE_TEXTURE), program = gl.getParameter(gl.CURRENT_PROGRAM);
        // The engine binds scene depth to unit 1; sample it with explicit high precision.
        gl.uniform1i(gl.getUniformLocation(program,'uPoolSceneDepth'),1);
        for (const [unit,name,t] of [[6,'uPoolFloor',floor],[7,'uPoolTerrain',terrain]]) {
            gl.activeTexture(gl.TEXTURE0+unit);
            gl.bindTexture(gl.TEXTURE_2D,t);
            gl.uniform1i(gl.getUniformLocation(program,name),unit);
        }
        gl.activeTexture(active);
        return {uPoolAmount:ready ? level : 0,uPoolRain:unit(rain),uPoolOpacity:unit(opacity/100),
            uPoolShimmer:unit(shimmer/100),...(contacts ? {uPoolContacts:contacts} : {}),
            uPoolContactStrength:unit(contactStrength/100),uPoolMapSize:mapSize,uPoolClipToWorld:inverse};
    }
    function impactUniforms(level,rain,opacity) {
        const values=uniforms(level,rain,opacity,0);
        const active=gl.getParameter(gl.ACTIVE_TEXTURE), program=gl.getParameter(gl.CURRENT_PROGRAM);
        gl.uniform1i(gl.getUniformLocation(program,'uImpactDepth'),1);
        gl.uniform1i(gl.getUniformLocation(program,'uNativeWaterMask'),waterMask?5:0);
        if (waterMask) {
            gl.activeTexture(gl.TEXTURE0+5);
            gl.bindTexture(gl.TEXTURE_2D,waterMask);
        }
        if (!ready) {
            gl.uniform1i(gl.getUniformLocation(program,'uPoolFloor'),1);
            gl.uniform1i(gl.getUniformLocation(program,'uPoolTerrain'),0);
        }
        gl.activeTexture(active);
        return {...values,uImpactGroundReady:ready?1:0,uNativeWater:[waterMask?1:0,waterLevel??0,0]};
    }
    return {attach,capture,enabled:()=>ready,hasWater:()=>Boolean(waterMask),uniforms,impactUniforms,filledAt,free};
}
