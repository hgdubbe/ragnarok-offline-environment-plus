// Only bare-soil materials, never cliff, fossil, road or structure textures.
export const desertSoil=(map,name)=>/^(moc_fild|moc_ruins|ve_fild)/i.test(String(map)) && /(?:^|[\\/])moc_맨땅(?:05|06|07|08)\.bmp$/i.test(name);
export const darkSoil=(pixels,i)=>!!pixels && .299*pixels[i]+.587*pixels[i+1]+.114*pixels[i+2]<157;
