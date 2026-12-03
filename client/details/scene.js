const VERTEX = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec4 aColor;
out vec4 vColor;
uniform mat4 uView;
uniform mat4 uProjection;
void main() {
    vColor=aColor;
    gl_Position=uProjection*uView*vec4(aPosition,1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;
uniform vec3 uLight;
uniform bool uFog;
uniform vec2 uFogRange;
uniform vec3 uFogColor;
void main(){
    vec3 color=vColor.rgb*uLight;
    if (uFog) color=mix(color,uFogColor,smoothstep(uFogRange.x,uFogRange.y,gl_FragCoord.z/gl_FragCoord.w));
    fragColor=vec4(color,vColor.a);
}`;

export function mesh() {
    let program,buffer,vao,size=0;
    return {
        upload(ctx,vertices,dynamic=false) {
            if (!vertices.length) {
                size=0;
                return;
            }
            const {gl}=ctx;
            if (!ctx.createProgram || !gl.createVertexArray) return;
            if (!program) {
                program=ctx.createProgram(VERTEX,FRAGMENT);
                if (!program) return;
                buffer=gl.createBuffer();
                vao=gl.createVertexArray();
                const previousVao=gl.getParameter(gl.VERTEX_ARRAY_BINDING);
                const previousBuffer=gl.getParameter(gl.ARRAY_BUFFER_BINDING);
                gl.bindVertexArray(vao);
                gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
                for (const [name,components,offset] of [['aPosition',3,0],['aColor',4,12]]) {
                    const at=program.attribute[name];
                    gl.enableVertexAttribArray(at);
                    gl.vertexAttribPointer(at,components,gl.FLOAT,false,28,offset);
                }
                gl.bindVertexArray(previousVao);
                gl.bindBuffer(gl.ARRAY_BUFFER,previousBuffer);
            }
            const previous=gl.getParameter(gl.ARRAY_BUFFER_BINDING);
            gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
            gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),dynamic?gl.DYNAMIC_DRAW:gl.STATIC_DRAW);
            gl.bindBuffer(gl.ARRAY_BUFFER,previous);
            size=vertices.length/7;
        },
        draw({gl,modelView,projection,fog,light}, translucent=false) {
            if (!size || !program) return;
            const previousVao=gl.getParameter(gl.VERTEX_ARRAY_BINDING);
            const previousProgram=gl.getParameter(gl.CURRENT_PROGRAM);
            const cull=gl.isEnabled(gl.CULL_FACE);
            const depth=gl.isEnabled(gl.DEPTH_TEST);
            const blend=gl.isEnabled(gl.BLEND);
            const writeDepth=gl.getParameter(gl.DEPTH_WRITEMASK);
            const blendModes=translucent?[gl.BLEND_SRC_RGB,gl.BLEND_DST_RGB,gl.BLEND_SRC_ALPHA,gl.BLEND_DST_ALPHA].map(n=>gl.getParameter(n)):null;
            const lights=[0,1,2].map(i=>Math.min(1.08,(light?.ambient?.[i]??0.35)+(light?.diffuse?.[i]??0.8)*0.75));
            gl.useProgram(program);
            gl.bindVertexArray(vao);
            gl.disable(gl.CULL_FACE);
            gl.enable(gl.DEPTH_TEST);
            gl.depthMask(!translucent);
            if (translucent) {
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
            } else gl.disable(gl.BLEND);
            const p=program.uniform;
            gl.uniformMatrix4fv(p.uView,false,modelView);
            gl.uniformMatrix4fv(p.uProjection,false,projection);
            gl.uniform3fv(p.uLight,lights);
            gl.uniform1i(p.uFog,Boolean(fog?.use&&fog?.exist));
            gl.uniform2f(p.uFogRange,fog?.near??0,fog?.far??1);
            gl.uniform3fv(p.uFogColor,fog?.color||[1,1,1]);
            gl.drawArrays(gl.TRIANGLES,0,size);
            if (blendModes) gl.blendFuncSeparate(...blendModes);
            if (!blend) gl.disable(gl.BLEND); else gl.enable(gl.BLEND);
            gl.depthMask(writeDepth);
            if (cull) gl.enable(gl.CULL_FACE);
            if (!depth) gl.disable(gl.DEPTH_TEST);
            gl.bindVertexArray(previousVao);
            gl.useProgram(previousProgram);
        },
        free(gl) {
            if (program) gl.deleteProgram(program);
            if (buffer) gl.deleteBuffer(buffer);
            if (vao) gl.deleteVertexArray(vao);
            program=buffer=vao=null;
            size=0;
        },
    };
}

export function triangle(out,a,b,c,color,alpha=1) {
    for (const point of [a,b,c]) out.push(...point,...color,alpha);
}

export function random(x, z, salt) {
    // Mix both coordinates before generating values so adjacent tiles do not share a spawn roll.
    let seed = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77) ^ salt;
    seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
    seed = Math.imul(seed ^ (seed >>> 15), 0x846ca68b);
    seed ^= seed >>> 16;
    let value=seed|0;
    return () => {
        value=(Math.imul(value,1664525)+1013904223)|0;
        return (value>>>0)/4294967296;
    };
}

const korean=new TextDecoder('euc-kr');
export function textureName(name) {
    const text=String(name||'');
    return /[^\x00-\xff]/.test(text) ? text.toLowerCase() : korean.decode(Uint8Array.from(text,c=>c.charCodeAt(0))).toLowerCase();
}

export function surface(map,x,z) {
    if (x<0||z<0||x>=map.width*2||z>=map.height*2||!map.cellHeights) return null;
    const ix=Math.floor(x/2), iz=Math.floor(z/2);
    const f=x/2-ix,g=z/2-iz, i=(ix+iz*map.width)*4;
    const a=map.cellHeights;
    return (a[i]*(1-f)+a[i+1]*f)*(1-g)+(a[i+2]*(1-f)+a[i+3]*f)*g;
}

export function dryWalkable(map,x,z,h) {
    if (!Number.isFinite(h)) return false;
    const {TYPE,cellType}=map.altitude;
    const t=cellType(Math.floor(x),Math.floor(z));
    if (!(t&TYPE.WALKABLE) || (t&TYPE.WATER)) return false;
    const water=map.water?.();
    return !water||!Number.isFinite(water.level)||h<water.level-0.04;
}
