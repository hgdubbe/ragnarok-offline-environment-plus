import { readRsw,OBJECT } from './rsw.js';
import { textureName,surface } from './scene.js';

export async function treePositions(map) {
    const name=String(map.name||'').replace(/\.(gat|rsw)$/i,'');
    if (!/^[a-zA-Z0-9_@-]+$/.test(name)) return [];
    try {
        const response=await fetch('/data/'+encodeURIComponent(name)+'.rsw');
        if (!response.ok) return [];
        const world=readRsw(new Uint8Array(await response.arrayBuffer()));
        return world.objects
            .filter(o=>o.type===OBJECT.MODEL)
            .filter(o=>/(나무|수목|tree|conifer|pine|willow|palm)/i.test(textureName(o.file)))
            .map(o=>{
                const x=o.position[0]/5+map.width,z=o.position[2]/5+map.height;
                return [x,z,surface(map,x,z)??o.position[1]/5];
            })
            .filter(([x,z])=>x>=0&&z>=0&&x<map.width*2&&z<map.height*2);
    } catch { return []; }
}
