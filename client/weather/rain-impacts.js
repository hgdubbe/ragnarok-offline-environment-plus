import { POOL_ROUTING } from './rain-pools.js';

// Contact, recoil and collapse. Rows run from the airborne drops down to
// the foot. A single packed uint holds each scanline (two bits per pixel).
const cels = [
    [
        '..............', '..............', '..............',
        '......h.......', '.....hw.......', '.....ww..h....',
        '...h.ww.ww....', '...whwwwww....', '..swwhhhwwws..',
        '...sssssss....',
    ], [
        '...hh.........', '..hww.........', '...w......hw..',
        '..........w...', '.....h........', '.hw..wh....hw.',
        '..ww.whw..hww.', '...wwwswhwww..', '..swhhhwwwwss.',
        '...sswwwssss..',
    ], [
        '..............', '..............', '.h............',
        '.w............', '............h.', '............w.',
        '....hw........', '..h..www..hw..', '.wwwhhhhwwwss.',
        '..ssswwwss....',
    ],
];
const scanlines = cels.flat().map(row => row.split('').reduce((bits,pixel,x) =>
    bits + '.swh'.indexOf(pixel) * 4 ** x, 0) + 'u');

export const RAIN_IMPACTS_FRAGMENT = POOL_ROUTING + `
uniform highp sampler2D uImpactDepth;
uniform highp sampler2D uNativeWaterMask;
uniform vec3 uNativeWater;
uniform mat4 uImpactInverse;
uniform float uImpactRain;
uniform float uImpactSize;
uniform float uImpactGroundReady;
vec3 impactWorld(ivec2 p, ivec2 size, float depth) {
    vec4 w=uImpactInverse*vec4((vec2(p)+.5)/vec2(size)*2.-1.,depth*2.-1.,1.);
    return w.xyz/w.w;
}
float impactHash(vec2 p) {
    vec3 q=fract(p.xyx*.1031);
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}
float cross2(vec2 a, vec2 b) { return a.x*b.y-a.y*b.x; }
vec2 impactMarks(vec2 p, vec2 dx, vec2 dy, float chance, float stream) {
    // Leave room for the lifted spray even at the wider gameplay camera.
    const float cellsPerUnit=.25;
    vec2 grid=p*cellsPerUnit, tile=floor(grid);
    tile+=stream*vec2(37.,53.);
    float r=impactHash(tile+13.);
    float clock=uTime*(1.55+.53*r)+r*19.;
    float cycle=floor(clock), age=fract(clock);
    if (age>.27 || impactHash(tile+cycle*vec2(13.,31.))>chance*.83) return vec2(0.);
    vec2 center=.24+.52*vec2(impactHash(tile+cycle+31.),impactHash(tile-cycle+71.));
    vec2 d=fract(grid)-center;
    float det=cross2(dx,dy);
    if (abs(det)<1e-8) return vec2(0.);
    vec2 pixels=vec2(cross2(d,dy),cross2(dx,d))/(cellsPerUnit*det);
    // Paint in framebuffer pixels around the world anchor. Mirror the whole
    // drawing per event, not its individual limbs, to keep the gesture intact.
    float s=max(.01,min(uImpactSize,2.4));
    if (r>.5) pixels.x=-pixels.x;
    ivec2 uv=ivec2(floor(vec2(7.,8.)+vec2(pixels.x,-pixels.y)/s));
    if (any(lessThan(uv,ivec2(0))) || uv.x>=14 || uv.y>=10) return vec2(0.);
    const highp uint rows[30]=uint[30](${scanlines.join(',')});
    int frame=age<.065?0:(age<.175?1:2);
    highp uint pigment=(rows[frame*10+uv.y] >> (2*uv.x)) & 3u;
    float life=smoothstep(0.,.022,age)*(1.-smoothstep(.19,.27,age));
    return life*vec2(pigment==1u?1.:0.,pigment==3u?1.:(pigment==2u?.64:0.));
}
void main() {
    fragColor=texture(uTexture,vUv);
    if (!uHasDepth || uImpactRain<=.005) return;
    ivec2 size=textureSize(uImpactDepth,0);
    ivec2 p=clamp(ivec2(vUv*vec2(size)),ivec2(0),size-1);
    float depth=texelFetch(uImpactDepth,p,0).r;
    vec3 world=impactWorld(p,size,depth);
    bool groundReady=uImpactGroundReady>.5 && all(equal(size,textureSize(uPoolFloor,0)));
    float floorZ=groundReady?texelFetch(uPoolFloor,p,0).r:1.;
    vec3 ground=impactWorld(p,size,floorZ);
    // Differentiate the continuous ground, not grass and other occluders.
    vec3 dx=dFdx(ground), dy=dFdy(ground);
    float puddle=poolCoverage(vUv).w;
    if (uNativeWater.x>0.) {
        vec3 nearPoint=impactWorld(p,size,0.);
        float rise=world.y-nearPoint.y;
        if (abs(rise)>.00001) {
            float t=(uNativeWater.y-nearPoint.y)/rise;
            vec2 waterPoint=mix(nearPoint.xz,world.xz,t);
            vec2 bounds=vec2(textureSize(uNativeWaterMask,0));
            if (t>=0. && t<=1. && all(greaterThanEqual(waterPoint,vec2(0.))) &&
                all(lessThan(waterPoint,bounds)) && texelFetch(uNativeWaterMask,ivec2(waterPoint),0).r>.5) {
                vec3 water=fragColor.rgb;
                float tone=dot(water,vec3(.30,.57,.13));
                fragColor.rgb+=mix(vec3(1.),water/max(tone,.15),.40)*.36*rainInk(waterPoint);
                return;
            }
        }
    }
    if (!groundReady || floorZ>=1. || abs(floorZ-depth)>9e-8 || uImpactSize<=0. || puddle>0.) return;
    vec3 n=abs(cross(dx,dy));
    float weight=n.x+n.y+n.z;
    if (weight<.0000001 || max(length(dx),length(dy))>.45) return;
    float exposure=smoothstep(.14,.76,n.y/weight);
    vec2 ink=vec2(0.);
    float load=2.*uImpactRain*exposure;
    for(int i=0;i<6;i++) {
        float chance=load-float(i);
        if(chance<=0.) break;
        ink=max(ink,impactMarks(ground.xz,dx.xz,dy.xz,min(chance,1.),float(i)));
    }
    fragColor.rgb=mix(fragColor.rgb*.76,fragColor.rgb,1.-ink.x*.70);
    fragColor.rgb=mix(fragColor.rgb,vec3(.76,.80,.75),ink.y*.49);
}
`;
