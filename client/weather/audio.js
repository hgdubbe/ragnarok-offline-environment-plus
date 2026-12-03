import { rainMix } from './wet-weather.js';

const GESTURES = ['pointerdown', 'click', 'keydown'];

// Close strikes crack hard and stop quickly; distant ones swell slowly into a
// low, long roll. Everything here is a function of normalized distance.
export function thunderShape(distance) {
    const d = Math.min(1, Math.max(0, Number.isFinite(distance) ? distance : 0));
    return {
        delay: .18 + 3.15 * d,
        attack: .003 + .62 * d ** 1.4,
        decay: 1.5 + 3.1 * d,
        lowpass: 7600 / (1 + 5.5 * d),
        highpass: 18 + 40 * d,
        gain: .95 - .34 * d,
    };
}

function ramp(param, method, value, time) {
    if (typeof param?.[method] === 'function') param[method](value, time);
    else if (param && 'value' in param) param.value = value;
}

export function weatherAudio(target = globalThis.window, Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext) {
    let context, thunder, resuming, disposed, rainBed, windBed;
    const steps = new Map();
    const live = new Set();

    function unlock() {
        if (disposed || !Audio) return Promise.resolve(false);
        if (!context) {
            try {
                context = new Audio({ latencyHint: 'interactive' });
            } catch {
                return Promise.resolve(false);
            }
        }
        if (context.state === 'running') return Promise.resolve(true);
        resuming ??= context.resume().then(() => context.state === 'running', () => false)
            .finally(() => { resuming = undefined; });
        return resuming;
    }

    for (const name of GESTURES) target?.addEventListener(name, unlock, true);

    function buildThunder() {
        const rate = context.sampleRate;
        const buffer = context.createBuffer(1, Math.ceil(rate * 5.8), rate);
        const data = buffer.getChannelData(0);
        let deep = 0, body = 0, edge = 0;
        for (let i = 0; i < data.length; i++) {
            const t = i / rate;
            const noise = Math.random() * 2 - 1;
            deep += (230 / rate) * (noise - deep);
            body += (2300 / rate) * (noise - body);
            edge += (8000 / rate) * (noise - edge);
            const crack = (edge + noise * .24) * 2.7 * (1 - Math.exp(-t * 150)) * Math.exp(-t * 16);
            const rolling = (1 - Math.exp(-t * 13)) * Math.exp(-t * .65) *
                (.76 + .17 * Math.sin(t * 10.7) + .12 * Math.sin(t * 22.1));
            const second = Math.max(0, t - .57);
            const echo = (1 - Math.exp(-second * 24)) * Math.exp(-second * 1.8);
            const rumble = rolling * (deep * 9.4 + body * 2.4) + echo * (deep * 2.8 + body * .75);
            data[i] = Math.tanh(crack + rumble) * Math.min(1, (data.length - i) / (rate * .5));
        }
        return buffer;
    }

    function play(distance, heading, volume, delay, sample = false) {
        if (context?.state !== 'running' || !(volume > 0)) return false;
        thunder ??= buildThunder();
        const shape = thunderShape(distance);
        const source = context.createBufferSource();
        source.buffer = thunder;
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = shape.lowpass;
        const cut = context.createBiquadFilter();
        cut.type = 'highpass';
        cut.frequency.value = shape.highpass;
        const pan = context.createStereoPanner();
        pan.pan.value = Math.sin(heading) * .45;
        const gain = context.createGain();
        const peak = volume * shape.gain;
        const at = context.currentTime + Math.max(.01, delay);
        // Swell for distance, cut off quickly up close.
        ramp(gain.gain, 'setValueAtTime', 0, at);
        ramp(gain.gain, 'linearRampToValueAtTime', peak, at + shape.attack);
        ramp(gain.gain, 'exponentialRampToValueAtTime', .0005, at + shape.attack + shape.decay);
        source.connect(filter).connect(cut).connect(pan).connect(gain).connect(context.destination);
        const sound = { source, gain, sample };
        live.add(sound);
        source.onended = () => {
            live.delete(sound);
            source.disconnect();
            filter.disconnect();
            cut.disconnect();
            pan.disconnect();
            gain.disconnect();
        };
        source.start(at);
        return true;
    }

    function noiseBuffer(seconds, color) {
        const rate=context.sampleRate, buffer=context.createBuffer(1,Math.ceil(rate*seconds),rate);
        const data=buffer.getChannelData(0);
        let slow=0, fast=0;
        for (let i=0;i<data.length;i++) {
            const n=Math.random()*2-1;
            slow+=.055*(n-slow); fast+=.31*(n-fast);
            data[i]=color(n,slow,fast,i/rate);
        }
        return buffer;
    }

    function setWind(force, volume) {
        if (context?.state !== 'running') return;
        if (!(force * volume > 0)) {
            if (windBed) {
                const { source, filter, gain } = windBed;
                gain.gain.setTargetAtTime(0, context.currentTime, .035);
                source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
                source.stop(context.currentTime + .2);
                windBed = undefined;
            }
            return;
        }
        if (!windBed) {
            const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
            source.buffer = noiseBuffer(4.7, (n,slow,fast) => 2 * slow + fast * .45);
            source.loop = true;
            filter.type = 'bandpass'; filter.Q.value = .63; gain.gain.value = 0;
            source.connect(filter).connect(gain).connect(context.destination); source.start();
            windBed = { source, filter, gain };
        }
        windBed.filter.frequency.setTargetAtTime(190 + 690 * force, context.currentTime, .16);
        windBed.gain.gain.setTargetAtTime(.8 * force * volume, context.currentTime, .16);
    }

    function setRain(rain,volume) {
        if (context?.state!=='running') return;
        const {gain,detail}=rainMix(rain);
        if (!(gain*volume>0) && !rainBed) return;
        if (!rainBed) {
            rainBed = [false,true].map(bright=>{
                const source=context.createBufferSource(), gain=context.createGain();
                source.buffer=noiseBuffer(bright?5.3:7.1,(n,slow,fast,t)=>bright
                    ? (n-fast)*(.17+.22*Math.max(0,Math.sin(t*37)*Math.sin(t*91))**7)
                    : (fast*.67+slow*.83)*(.9+.1*Math.sin(t*3.1)));
                source.loop=true; gain.gain.value=0;
                source.connect(gain).connect(context.destination); source.start();
                return {source,gain};
            });
        }
        const at=context.currentTime;
        const levels=[gain*volume*(.8-.17*detail),gain*volume*(.12+.55*detail)];
        rainBed.forEach(({gain},i)=>{
            gain.gain.cancelScheduledValues?.(at);
            if (gain.gain.setTargetAtTime) gain.gain.setTargetAtTime(levels[i],at,.18);
            else gain.gain.value=levels[i];
        });
    }

    function footstep(inPool,volume) {
        if (context?.state!=='running' || !(volume>0)) return false;
        if (!steps.has(inPool)) steps.set(inPool,Array.from({length:4},()=>{
            const buffer=noiseBuffer(inPool?.32:.21,(n,slow,fast,t)=>{
                const strike=(1-Math.exp(-t*280))*Math.exp(-t*(inPool?26:34));
                const tail=(1-Math.exp(-t*90))*Math.exp(-t*16);
                return Math.tanh(strike*(slow*3.1+fast*.98)+tail*(inPool?(n-fast)*1.12:(n-fast)*.46));
            });
            const data=buffer.getChannelData(0);
            let peak=0;
            for (const sample of data) peak=Math.max(peak,Math.abs(sample));
            const scale=(inPool?.60:.47)/Math.max(peak,.001);
            for (let i=0;i<data.length;i++) data[i]*=scale;
            return buffer;
        }));
        const source=context.createBufferSource(), gain=context.createGain(), clips=steps.get(inPool);
        source.buffer=clips[Math.floor(Math.random()*clips.length)];
        source.playbackRate.value=.93+Math.random()*.14;
        gain.gain.value=Math.min(1,volume);
        source.connect(gain).connect(context.destination);
        const sound={source,gain,sample:false,foot:true}; live.add(sound);
        source.onended=()=>{live.delete(sound);source.disconnect();gain.disconnect();};
        source.start(); return true;
    }

    function stopSounds(predicate) {
        for (const sound of live) {
            if (!predicate(sound)) continue;
            sound.gain.gain.value = 0;
            sound.source.stop();
            live.delete(sound);
        }
    }

    return {
        rain:setRain, wind:setWind, footstep,
        thunder(distance, heading, volume, elapsed = 0) {
            return play(distance, heading, volume, thunderShape(distance).delay - elapsed);
        },
        async testThunder(volume) {
            if (!(volume > 0) || !await unlock()) return false;
            stopSounds(sound => sound.sample);
            return play(.07, 0, volume, .015, true);
        },
        stop() {
            stopSounds(sound => !sound.sample && !sound.foot);
        },
        dispose() {
            disposed = true;
            for (const name of GESTURES) target?.removeEventListener(name, unlock, true);
            stopSounds(() => true);
            for (const layer of rainBed ?? []) { layer.source.stop(); layer.source.disconnect(); layer.gain.disconnect(); }
            rainBed=undefined;
            setWind(0,0);
            if (context && context.state !== 'closed') context.close().catch(() => {});
        },
    };
}
