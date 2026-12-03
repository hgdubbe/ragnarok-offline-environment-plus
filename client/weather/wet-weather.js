const clamp = x => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));

export function rainMix(rain) {
    const r = clamp(rain);
    return {gain: .48 * r ** .73, detail: r ** 1.4};
}

export function advanceWet(wet,rain,seconds) {
    const r=clamp(rain), rise=.21*r, drying=.034*(1-r)+.009;
    const target=rise/(rise+drying);
    return target+(clamp(wet)-target)*Math.exp(-(rise+drying)*Math.max(0,seconds));
}

export function wetContacts() {
    const previous = new Map();
    return {
        step(actors, now) {
            const hits=[], present=new Set();
            for (const actor of actors) {
                const {id,x,z,local}=actor;
                if (id==null || !Number.isFinite(x) || !Number.isFinite(z) || present.has(id)) continue;
                present.add(id);
                const old=previous.get(id);
                if (!old || now-old.time>.35) {
                    previous.set(id,{x,z,time:now,travel:0,last:now-.25}); continue;
                }
                const delta=Math.hypot(x-old.x,z-old.z);
                old.x=x; old.z=z; old.time=now;
                if (delta>2.6) {old.travel=0; old.last=now; continue;}
                old.travel+=delta;
                if (delta>.005 && old.travel>=.67 && now-old.last>=.19) {
                    hits.push({id,x,z,local:Boolean(local)}); old.travel=0; old.last=now;
                }
            }
            for (const id of previous.keys()) if (!present.has(id)) previous.delete(id);
            return hits;
        },
        clear() {previous.clear();},
    };
}

// A world-anchored wet-surface treatment on the existing scene, never a second
// terrain mesh or per-tile mask. Face orientation controls sheen only. A tiny
// or discontinuous depth gradient falls back to the same diffuse treatment.
export const WET_FRAGMENT = `
uniform highp sampler2D uWetDepth;
uniform mat4 uWetInverse;
uniform vec3 uWetEye;
uniform float uWetAmount;
vec3 wetWorld(ivec2 px, ivec2 size, float z) {
    vec4 p=uWetInverse*vec4((vec2(px)+.5)/vec2(size)*2.-1., z*2.-1., 1.);
    return p.xyz/p.w;
}
// Keep the usual tangent on continuous surfaces. At silhouettes, prefer
// the same-surface neighbor rather than losing sheen along the depth break.
vec3 wetTangent(ivec2 p, ivec2 size, ivec2 axis, vec3 w) {
    ivec2 next=p+axis;
    bool hasNext=all(lessThan(next,size));
    float z=hasNext ? texelFetch(uWetDepth,next,0).r : 1.;
    vec3 forward=vec3(0.);
    if (z<1.) {
        forward=wetWorld(next,size,z)-w;
        if (length(forward)<=.19) return forward;
    }
    ivec2 prev=p-axis;
    if (all(greaterThanEqual(prev,ivec2(0)))) {
        float backZ=texelFetch(uWetDepth,prev,0).r;
        if (backZ<1.) {
            vec3 backward=w-wetWorld(prev,size,backZ);
            if (z>=1. || length(backward)<length(forward)) return backward;
        }
    }
    return forward;
}
// Walk only connected depth samples. A ridge can change direction without a
// positional jump; a silhouette must stop the walk rather than bleed gloss.
vec3 wetReach(ivec2 p, ivec2 size, ivec2 direction, vec3 center) {
    vec3 last=center;
    for (int step=1;step<=5;step++) {
        ivec2 q=p+step*direction;
        if (any(lessThan(q,ivec2(0))) || any(greaterThanEqual(q,size))) break;
        float z=texelFetch(uWetDepth,q,0).r;
        if (z>=1.) break;
        vec3 point=wetWorld(q,size,z);
        if (length(point-last)>.19) break;
        last=point;
    }
    return last-center;
}
vec3 wetBlendSlope(ivec2 p, ivec2 size, ivec2 axis, vec3 w, vec3 tangent) {
    float span=length(tangent);
    if (span<.00001 || span>.19) return tangent;
    vec3 a=wetReach(p,size,axis,w), b=-wetReach(p,size,-axis,w);
    float weight=length(a)+length(b);
    if (weight<.00001) return tangent;
    vec3 average=(a+b)/weight;
    float kink=1.-dot(average,tangent/span);
    return mix(tangent,average*span,smoothstep(.001,.025,kink));
}
void main() {
    fragColor=texture(uTexture,vUv);
    if (!uHasDepth || uWetAmount<=0.) return;
    ivec2 size=textureSize(uWetDepth,0);
    ivec2 p=clamp(ivec2(vUv*vec2(size)),ivec2(0),size-1);
    float d=texelFetch(uWetDepth,p,0).r;
    if (d>=1.) return;
    vec3 w=wetWorld(p,size,d);
    vec3 dx=wetTangent(p,size,ivec2(1,0),w);
    vec3 dy=wetTangent(p,size,ivec2(0,1),w);
    vec3 normal=cross(wetBlendSlope(p,size,ivec2(1,0),w,dx),
        wetBlendSlope(p,size,ivec2(0,1),w,dy));
    float stable=1.-smoothstep(.19,.62,max(length(dx),length(dy)));
    float upward=abs(normal.y)/max(length(normal),.000001);
    float exposed=mix(.42,smoothstep(.15,.83,upward),stable);
    vec3 col=fragColor.rgb;
    float luminance=dot(col,vec3(.30,.57,.13));
    vec3 view=normalize(uWetEye-w);
    vec3 n=normal/max(length(normal),.000001);
    if (dot(n,view)<0.) n=-n;
    vec3 reflected=reflect(-view,n);
    // Soft overcast sky only: no scene lookup, mirror image or fixed stripes.
    float elevation=-reflected.y;
    float sky=smoothstep(-.18,.32,elevation)*(1.-smoothstep(.59,.98,elevation));
    float film=stable*sky*(.40+.60*exposed);
    float absorb=mix(.10,.033,smoothstep(.20,.80,luminance));
    vec3 soaked=col*(1.-absorb*uWetAmount);
    // The sheen is independent of the painted diffuse brightness, so dark
    // shingles can catch the sky without losing their original texture.
    soaked+=vec3(.139,.146,.152)*film*uWetAmount*uWetAmount*(1.-.40*col);
    fragColor.rgb=soaked;
}
`;
