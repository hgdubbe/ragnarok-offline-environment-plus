// Visual presets only: never change the placement eligibility of a tile.
const preset=(label,mask,height,width,tint)=>({label,mask,height,width,tint});
const clean=preset('Clean (classic)','clean',.80,1.35,[1,1,1]);
export const styles={
 clean, wild:preset('Wild (classic)','wild',.80,1.35,[1,1,1]),
 field:preset('Field meadow','field',.83,1.35,[1,1,.98]), lawn:{...clean,label:'Curated lawn',height:clean.height*.6,density:1.5},
 jungle:preset('Jungle ferns and vines','jungle',1.24,1.78,[.82,1,.87]), woodland:preset('Woodland understory','wild',.93,1.50,[.88,.97,.82]),
 coast:preset('Coastal rushes','coast',1.07,.91,[1.09,1,.85]), desert:{...preset('Dry tussocks','desert',.62,1.22,[1,1,1]),dryColor:[.72,.56,.31],layeredTuft:true},
 snow:preset('Frost sedge','snow',.55,.97,[1.05,1.09,1.19]), haunted:{...preset('Withered moor','haunted',.96,1.12,[1,1,1]),dryColor:[.42,.37,.34]}
};
export const selection=value=>Object.hasOwn(styles,value)?value:'auto';
export function resolveGrassStyle(value,name,materials=[]) {
 if(selection(value)!=='auto')return value;
 const id=String(name??'').toLowerCase().split(/[\\/]/).pop().replace(/\.rsw$/,'');
 if(/^(prontera|geffen|payon|aldebaran|yuno|einbroch|einbech|lighthalzen|hugel|rachel|veins|umbala|alberta|izlude|comodo|morocc|ayothaya|gonryun|louyang|amatsu|brasilis|dewata|moscovia|lasagna)$/.test(id))return 'lawn';
 if(/^(nif|gl_|abbey|gef_dun|pay_dun)/.test(id))return 'haunted';
 if(/^(xmas|lutie|ice_|man_fild)/.test(id)||/snowfield|iceground|눈밭/i.test(materials.join(' ')))return 'snow';
 if(/^(um_|ayo_|dew_|bra_|mjolnir|spl_fild)/.test(id))return id.startsWith('mjolnir')?'woodland':'jungle';
 if(/^(moc_|ve_fild|anthell)/.test(id))return 'desert';
 if(/^(beach|cmd_|mal_|iz_dun)/.test(id))return 'coast';
 if(/^(pay_fild|gef_fild|mosk_|ygg)/.test(id))return 'woodland';
 return 'field';
}
