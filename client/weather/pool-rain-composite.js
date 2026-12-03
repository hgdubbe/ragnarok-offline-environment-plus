// Both copies bracket only the native rain draw. Neither texture is ever a render target.
export const RAIN_TINT = 'vec3(.67,.77,.85)';
export const POOL_RAIN_MATERIAL = `
uniform highp sampler2D uBeforeRain, uAfterRain;
uniform float uRainPair;
vec4 poolSubstrate(vec3 scene, vec2 uv) {
    if (uRainPair == 0. || any(notEqual(textureSize(uBeforeRain,0),textureSize(uTexture,0))))
        return vec4(scene,0.);
    ivec2 px=clamp(ivec2(uv*vec2(textureSize(uTexture,0))),ivec2(0),textureSize(uTexture,0)-1);
    vec3 base=texelFetch(uBeforeRain,px,0).rgb;
    vec3 delta=texelFetch(uAfterRain,px,0).rgb-base;
    vec3 direction=${RAIN_TINT}-base;
    // Least-squares source-over alpha, including overlapping strokes. When
    // tint and background coincide the copies carry no recoverable signal.
    float a=clamp(dot(delta,direction)/max(dot(direction,direction),1e-5),0.,1.);
    // Keep intervening wet-surface/impact changes; remove only the rain delta.
    return vec4(scene-delta,a);
}`;

export function poolRainComposite() {
    let images=[], width=0, height=0, pending=false, ready=false;
    function copy(gl,i) {
        const old=gl.getParameter(gl.TEXTURE_BINDING_2D);
        try {
            if (!images[i]) {
                images[i]=gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D,images[i]);
                gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,width,height);
                gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
            } else gl.bindTexture(gl.TEXTURE_2D,images[i]);
            gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,width,height);
        } finally {gl.bindTexture(gl.TEXTURE_2D,old);}
    }
    function free(gl) {
        for (const t of images) gl.deleteTexture(t);
        images=[]; ready=pending=false;
    }
    return {
        reset(){ready=pending=false;}, free,
        before(gl) {
            ready=pending=false;
            const [x,y,w,h]=gl.getParameter(gl.VIEWPORT);
            const draw=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
            if (x || y || !w || !h || gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)!==draw ||
                gl.getParameter(gl.READ_BUFFER)!==(draw?gl.COLOR_ATTACHMENT0:gl.BACK) ||
                (draw && gl.getParameter(gl.SAMPLES)>0)) return;
            if (w!==width || h!==height) {free(gl);width=w;height=h;}
            copy(gl,0); pending=true;
        },
        after(gl) {if (pending) {pending=false;copy(gl,1);ready=true;}},
        uniforms(gl) {
            const p=gl.getParameter(gl.CURRENT_PROGRAM),active=gl.getParameter(gl.ACTIVE_TEXTURE);
            for (const [i,name] of ['uBeforeRain','uAfterRain'].entries()) {
                const unit=ready?8+i:0;
                if (ready) {gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,images[i]);}
                gl.uniform1i(gl.getUniformLocation(p,name),unit);
            }
            gl.activeTexture(active);
            gl.uniform1f(gl.getUniformLocation(p,'uRainPair'),ready?1:0);
        },
    };
}
