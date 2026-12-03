// Weather publishes the settled (not instantaneous snowfall) amount at begin.
export let settledSnow = 0;
export function setSettledSnow(value) { settledSnow = value; }
export const grassSnowGLSL = `
vec3 snowOnGrass(vec3 base, float height, float seed, float amount) {
    float rim = mix(1.12, .17, amount) + (fract(seed*13.7)-.5)*.23;
    float cap = smoothstep(rim-.10, rim+.08, height)*amount;
    return mix(base, vec3(.83,.88,.90), cap*.90);
}`;

// Use exactly the base static-mesh transform so EQUAL accepts only the
// original visible fragments. GR2 actors share the models stage but aren't
// included in the documented static depth replay.
const VERTEX = `#version 300 es
precision highp float;
in vec3 aPosition; in vec2 aTextureCoord;
uniform mat4 uView, uProjection;
out vec2 uv; out vec3 world;
void main(){ world=aPosition; uv=aTextureCoord;
    gl_Position=uProjection*uView*vec4(aPosition,1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv; in vec3 world;
uniform sampler2D uDiffuse; uniform float uSnow;
out vec4 fragColor;
void main(){
    vec4 texel=texture(uDiffuse,uv);
    vec3 n=cross(dFdx(world),dFdy(world));
    float shelf=clamp(-n.y/max(length(n),.000001),0.,1.);
    // Green cutout foliage can catch powder even on upright cards.
    float leaf=smoothstep(.01,.12,texel.g-max(texel.r,texel.b));
    float patchiness=.5+.5*sin(dot(world,vec3(3.1,1.3,1.7))+.8*sin(world.z*4.2));
    float affinity=max(shelf,leaf*.68)*(.67+.33*patchiness);
    float cover=smoothstep(.98-.94*uSnow,1.22-.92*uSnow,affinity)*uSnow;
    // Stagger broad lobes in the foliage art, not in screen pixels. Warp the
    // row contours before measuring distance so the lips are not ruled lines.
    vec2 p=uv*vec2(4.,6.);
    p.y+=.21*sin(p.x*3.1)+.09*sin(p.x*6.4+p.y);
    p.x+=.53*floor(p.y)+.11*sin(p.y*4.2);
    vec2 q=fract(p)-.5;
    float radius=length(q*vec2(1.88,2.4));
    float edge=mix(.28,.99,uSnow)-radius;
    float aa=clamp(fwidth(edge)*.5,.025,.13);
    float fill=smoothstep(-aa,aa,edge);
    // Orient the rolled lip toward screen-down regardless of UV mirroring.
    vec2 slope=vec2(dFdx(edge),dFdy(edge));
    float lower=smoothstep(-.1,.64,slope.y/max(length(slope),.0001));
    float belly=lower*(1.-smoothstep(.06,.43,edge));
    float stroke=smoothstep(-.22,.55,sin(p.x*4.7+p.y*2.9));
    float contact=lower*stroke*smoothstep(-.23,-.08,edge)*(1.-fill);
    vec3 pillow=mix(vec3(.94,.95,.93),vec3(.49,.61,.66),belly);
    float capAlpha=fill*smoothstep(.04,.55,uSnow)*(.76+.18*uSnow);
    float inkAlpha=contact*.52*uSnow;
    float treeAlpha=capAlpha+inkAlpha;
    vec3 treePaint=pillow*capAlpha+texel.rgb*.32*inkAlpha;
    // Non-foliage shelves retain their original snow. Blend premultiplied
    // contributions here, then emit straight alpha for the replay pass.
    float alpha=mix(cover*.88,treeAlpha,leaf);
    vec3 paint=mix(vec3(.81,.86,.89)*(.83+.17*texel.g)*cover*.88,treePaint,leaf);
    if(texel.a<.5 || alpha<=.001) discard;
    fragColor=vec4(paint/alpha,alpha);
}`;

export function createScenerySnow(){
    let program,vao;
    return {
        draw(ctx,amount){
            if (!(amount>.004) || !ctx.drawModelsDepth || !ctx.createProgram) return;
            const {gl}=ctx;
            const prev=gl.getParameter(gl.CURRENT_PROGRAM), oldVao=gl.getParameter(gl.VERTEX_ARRAY_BINDING),
                buffer=gl.getParameter(gl.ARRAY_BUFFER_BINDING), unit=gl.getParameter(gl.ACTIVE_TEXTURE),
                depth=gl.isEnabled(gl.DEPTH_TEST), blend=gl.isEnabled(gl.BLEND), func=gl.getParameter(gl.DEPTH_FUNC),
                mask=gl.getParameter(gl.DEPTH_WRITEMASK), factors=[gl.BLEND_SRC_RGB,gl.BLEND_DST_RGB,gl.BLEND_SRC_ALPHA,gl.BLEND_DST_ALPHA].map(x=>gl.getParameter(x)),
                equation=[gl.getParameter(gl.BLEND_EQUATION_RGB),gl.getParameter(gl.BLEND_EQUATION_ALPHA)];
            gl.activeTexture(gl.TEXTURE0);
            const texture=gl.getParameter(gl.TEXTURE_BINDING_2D);
            try {
                program??=ctx.createProgram(VERTEX,FRAGMENT);
                if(!program)return;
                vao??=gl.createVertexArray();
                gl.bindVertexArray(vao); gl.useProgram(program);
                const u=program.uniform;
                gl.uniformMatrix4fv(u.uView,false,ctx.modelView); gl.uniformMatrix4fv(u.uProjection,false,ctx.projection);
                gl.uniform1i(u.uDiffuse,0); gl.uniform1f(u.uSnow,amount);
                gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.EQUAL); gl.depthMask(false);
                gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD);
                gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
                ctx.drawModelsDepth(program);
            } finally {
                gl.bindVertexArray(oldVao); gl.bindBuffer(gl.ARRAY_BUFFER,buffer); gl.useProgram(prev);
                gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,texture); gl.activeTexture(unit);
                gl.depthFunc(func); gl.depthMask(mask); if(!depth)gl.disable(gl.DEPTH_TEST);
                gl.blendFuncSeparate(...factors); gl.blendEquationSeparate(...equation); if(!blend)gl.disable(gl.BLEND);
            }
        },
        free(gl){if(program)gl.deleteProgram(program); if(vao)gl.deleteVertexArray(vao); program=vao=null;},
    };
}
