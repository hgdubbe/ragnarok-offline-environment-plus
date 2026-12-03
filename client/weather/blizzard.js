// Gate on climate, not the particle slider: boosted flurries are still flurries.
export function blizzardForce(snow, amount, seconds) {
    const t = Math.max(0, Math.min(1, (snow - .60) / .32));
    const wave = .5 - .5 * Math.cos(seconds * Math.PI / 5 + .32 * Math.sin(seconds * .39));
    return t * t * (3 - 2 * t) * Math.min(1, amount) * (.18 + .82 * wave * wave);
}
