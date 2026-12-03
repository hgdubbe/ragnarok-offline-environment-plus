export function random(seed) {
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

export const soilPattern=/(흙|모래|맨땅|자갈|바위|암석|돌|dirt|earth|soil|gravel|rock|stone|sand|cave)/i;
export const vegetation=/(풀|잔디|초원|숲|grass|forest|moss|들판|이끼)/i;

export function surface(map,x,z) {
    if (x<0||z<0||x>=map.width*2||z>=map.height*2||!map.cellHeights) return null;
    const ix=Math.floor(x/2), iz=Math.floor(z/2);
    const f=x/2-ix,g=z/2-iz, i=(ix+iz*map.width)*4;
    const a=map.cellHeights;
    return (a[i]*(1-f)+a[i+1]*f)*(1-g)+(a[i+2]*(1-f)+a[i+3]*f)*g;
}

export function dryWalkable(map,x,z) {
    if (surface(map,x,z)===null||!map.altitude?.width()) return false;
    const {TYPE,cellType}=map.altitude;
    const t=cellType(Math.floor(x),Math.floor(z));
    if (!(t&TYPE.WALKABLE) || (t&TYPE.WATER)) return false;
    const h=surface(map,x,z);
    const water=map.water?.();
    return !water||!Number.isFinite(water.level)||h<water.level-0.04;
}

export function hash(value, seed = 2166136261) {
    for (const ch of String(value)) seed = Math.imul(seed ^ ch.codePointAt(0), 16777619);
    seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
    return seed ^ (seed >>> 15);
}
