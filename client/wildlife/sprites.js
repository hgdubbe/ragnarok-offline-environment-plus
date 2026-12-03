// Each atlas row contains five side poses, four front poses, and four rear poses.
const rows = [
    ['bird', 1.00, 2.4, 2.8, 8], ['bat', 1.15, 1.4, 1.55, 9],
    ['crow', 1.20, 2.8, 3, 7], ['gull', 1.38, 3.1, 3.3, 5],
    ['snowbird', .88, 2.2, 2.7, 9], ['vulture', 1.58, 3.5, 3.6, 4],
    ['pigeon', 1.04, 2.3, 2.8, 7], ['hare', .91, 0, 0, 6, 'hop'],
    ['fox', 1.25, 0, 1, 7], ['frog', .63, 0, 0, 6, 'hop'],
    ['mouse', .64, 0, .68, 8], ['butterfly', .52, .72, .59, 10],
    ['dragonfly', .65, .80, .72, 11], ['moth', .58, .58, .49, 8],
    ['lizard', .76, 0, .68, 8], ['beetle', .56, 0, .40, 8],
    ['spider', .83, 0, .48, 9], ['scorpion', .86, 0, .51, 7],
    ['crab', .85, 0, .51, 7], ['turtle', .83, 0, .24, 5],
    ['firefly', .31, .60, 0, 5], ['fish', .82, 0, 0, 8],
];

export const species = Object.fromEntries(rows.map(([type,size,lift,speed,fps,motion],row)=>[
    type, {size,lift,speed,fps,motion:row <= 6 && type !== 'bat' ? 'bird' : motion,row},
]));

// Camera depth increases toward the viewer. Normalize the horizontal camera
// axes so a change in camera pitch does not change the facing thresholds.
export function spriteFacing(view, heading) {
    const x = Math.cos(heading), z = Math.sin(heading);
    const right = (view[0]*x + view[8]*z) / (Math.hypot(view[0],view[8]) || 1);
    const toward = (view[2]*x + view[10]*z) / (Math.hypot(view[2],view[10]) || 1);
    if (Math.abs(toward) > Math.abs(right)) {
        return {column:toward > 0 ? 5 : 9, flip:false};
    }
    return {column:0, flip:right < 0};
}

function frameFor(type, column, tick, mode) {
    if (mode === 'rest') return column + (column ? 3 : 4);
    if (mode === 'glide') return column + 1;
    if (column) return column + [0,1,2,1][tick%4];
    return tick % (type === 'fish' ? 5 : 4);
}

const VERTEX = `#version 300 es
precision highp float;
uniform mat4 uView, uProjection;
uniform vec3 uPosition;
uniform float uSize, uFlip;
uniform bool uShadow;
out vec2 vUv;
const vec2 QUAD[6]=vec2[6](vec2(0,0),vec2(1,0),vec2(0,1),vec2(0,1),vec2(1,0),vec2(1,1));
void main(){
    vec2 q=QUAD[gl_VertexID];
    if(uShadow){
        vec2 offset=(q-.5)*uSize*vec2(.68,.4);
        gl_Position=uProjection*uView*vec4(uPosition+vec3(offset.x,0,offset.y),1.0);
        vUv=q;
        return;
    }
    vec4 anchor=uView*vec4(uPosition,1.0);
    gl_Position=uProjection*(anchor+vec4((q.x-.5)*uSize,q.y*uSize,0,0));
    vUv=vec2(mix(q.x,1.0-q.x,uFlip),1.0-q.y);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uAtlas;
uniform vec2 uFrame;
uniform vec3 uLight, uFogColor;
uniform vec2 uFogRange;
uniform float uFade;
uniform bool uFog, uShadow;
in vec2 vUv;
out vec4 fragColor;
void main(){
    if(uShadow){
        float falloff=1.0-smoothstep(.12,.5,length(vUv-.5));
        fragColor=vec4(.14,.12,.15,falloff*uFade);
        return;
    }
    vec2 texel=(uFrame*64.0+vec2(.5)+vUv*63.0)/vec2(textureSize(uAtlas,0));
    vec4 pixel=texture(uAtlas,texel);
    if(pixel.a<0.12) discard;
    vec3 paint=pixel.rgb*uLight;
    if(uFog) paint=mix(paint,uFogColor,smoothstep(uFogRange.x,uFogRange.y,gl_FragCoord.z/gl_FragCoord.w));
    fragColor=vec4(paint,pixel.a*uFade);
}`;

export function sprites() {
    const image = new Image();
    image.src = new URL('./wildlife.png', import.meta.url).href;
    let program, texture, vao;
    return {
        draw(ctx, type, position, time, heading, mode, floor) {
            if (!image.complete||!image.naturalWidth) return;
            const {gl,modelView,projection,light,fog}=ctx;
            if (!program) {
                program=ctx.createProgram(VERTEX,FRAGMENT);
                if (!program) return;
                vao=gl.createVertexArray();
            }
            const priorProgram=gl.getParameter(gl.CURRENT_PROGRAM),priorVao=gl.getParameter(gl.VERTEX_ARRAY_BINDING);
            const priorUnit=gl.getParameter(gl.ACTIVE_TEXTURE),priorDepthMask=gl.getParameter(gl.DEPTH_WRITEMASK);
            const cull=gl.isEnabled(gl.CULL_FACE),depth=gl.isEnabled(gl.DEPTH_TEST),blend=gl.isEnabled(gl.BLEND);
            const blendModes=[gl.BLEND_SRC_RGB,gl.BLEND_DST_RGB,gl.BLEND_SRC_ALPHA,gl.BLEND_DST_ALPHA].map(p=>gl.getParameter(p));
            gl.activeTexture(gl.TEXTURE0);
            const priorTexture=gl.getParameter(gl.TEXTURE_BINDING_2D);
            if (!texture) {
                texture=gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D,texture);
                const priorFlip=gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
                const priorPremultiply=gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
                gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
                gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,priorFlip);
                gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,priorPremultiply);
                gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            }
            const spec=species[type], u=program.uniform;
            gl.bindTexture(gl.TEXTURE_2D,texture);
            gl.useProgram(program);
            gl.bindVertexArray(vao);
            gl.disable(gl.CULL_FACE);
            gl.enable(gl.DEPTH_TEST);
            gl.enable(gl.BLEND);
            gl.depthMask(false);
            gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
            gl.uniform1i(u.uAtlas,0);
            gl.uniformMatrix4fv(u.uView,false,modelView);
            gl.uniformMatrix4fv(u.uProjection,false,projection);
            gl.uniform3fv(u.uPosition,position);
            gl.uniform1f(u.uSize,spec.size);
            const {column,flip} = type === 'firefly' ? {column:0,flip:false} : spriteFacing(modelView,heading);
            gl.uniform1f(u.uFlip,flip?1:0);
            gl.uniform2f(u.uFrame,frameFor(type,column,Math.floor(time*spec.fps),mode),spec.row);
            gl.uniform3fv(u.uLight,[0,1,2].map(i=>type==='firefly'?1:Math.min(1.08,.24+(light?.ambient?.[i]??.3)*.55+(light?.diffuse?.[i]??.8)*.58)));
            gl.uniform1i(u.uFog,Boolean(fog?.use&&fog?.exist));
            gl.uniform2f(u.uFogRange,fog?.near??0,fog?.far??1);
            gl.uniform3fv(u.uFogColor,fog?.color??[1,1,1]);
            if (Number.isFinite(floor)) {
                const altitude = Math.max(0,floor-position[1]);
                gl.uniform1i(u.uShadow,1);
                gl.uniform3f(u.uPosition,position[0],floor-.065,position[2]);
                gl.uniform1f(u.uFade,.27/(1+altitude*.55));
                gl.drawArrays(gl.TRIANGLES,0,6);
                gl.uniform3fv(u.uPosition,position);
            }
            gl.uniform1i(u.uShadow,0);
            gl.uniform1f(u.uFade,type==='firefly'?.58+.28*Math.sin(time*3):type==='fish'?.87:1);
            gl.drawArrays(gl.TRIANGLES,0,6);
            gl.blendFuncSeparate(...blendModes);
            if (!blend) gl.disable(gl.BLEND);
            if (!depth) gl.disable(gl.DEPTH_TEST);
            if (cull) gl.enable(gl.CULL_FACE);
            gl.depthMask(priorDepthMask);
            gl.bindVertexArray(priorVao);
            gl.useProgram(priorProgram);
            gl.bindTexture(gl.TEXTURE_2D,priorTexture);
            gl.activeTexture(priorUnit);
        },
        free(gl) {
            if (texture) gl.deleteTexture(texture);
            if (vao) gl.deleteVertexArray(vao);
            if (program) gl.deleteProgram(program);
            texture=vao=program=null;
        },
    };
}
