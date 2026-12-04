// Niflheim's denuded earth/leaf litter. Paving and mixed stone stay bare.
export const nifSoil=(map,name)=>/^(?:nif_fild\d+|niflheim)(?:\.(?:gat|rsw|gnd))?$/i.test(String(map)) && /(?:^|[\\/])니플헤임바닥(?:12|13|15|16)\.bmp$/i.test(name);
