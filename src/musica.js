// Trilhas feitas pelo próprio robô (sem direitos autorais, sem conta, sem internet).
// 4 estilos que se revezam a cada Reels. Uso: gerar(estilo, duracaoSeg, arquivoSaida).
const { execFileSync } = require('child_process');
const N = { C3:130.81,D3:146.83,E3:164.81,F3:174.61,G3:196,A3:220,B3:246.94,C4:261.63,D4:293.66,E4:329.63,F4:349.23,G4:392,A4:440,B4:493.88,C5:523.25,D5:587.33,E5:659.25 };
const ESTILOS = {
  corporativo: { bpm: 108, prog: [['C4','E4','G4'],['G3','B3','D4'],['A3','C4','E4'],['F3','A3','C4']], kick: 1, hat: 1, arp: 1, lp: 5000 },
  lofi:        { bpm: 82,  prog: [['A3','C4','E4','G4'],['D4','F4','A4','C5'],['G3','B3','D4','F4'],['C4','E4','G4','B4']], kick: 0.8, hat: 0.6, arp: 0.5, lp: 1800 },
  tech:        { bpm: 120, prog: [['E4','G4','B4'],['C4','E4','G4'],['G3','B3','D4'],['D4','F4','A4']], kick: 1, hat: 1.2, arp: 1, lp: 6000 },
  calmo:       { bpm: 72,  prog: [['F3','A3','C4','E4'],['C4','E4','G4','B4'],['D4','F4','A4','C5'],['A3','C4','E4','G4']], kick: 0, hat: 0, arp: 0.8, lp: 2500 },
};
function expr(e) {
  const b = 60 / e.bpm, bar = 4 * b, loop = bar * e.prog.length;
  const sel = (fn) => { let x = '0'; for (let i = e.prog.length - 1; i >= 0; i--) x = `if(lt(mod(t,${loop}),${bar*(i+1)}),${fn(e.prog[i])},${x})`; return x; };
  const pad = sel((c) => c.map((n) => `sin(2*PI*${N[n]}*t)`).join('+'));
  const bass = sel((c) => `sin(2*PI*${N[c[0]]/2}*t)`);
  // arpejo: uma nota do acorde a cada colcheia
  const arp = sel((c) => { let x = '0'; for (let k = c.length - 1; k >= 0; k--) x = `if(lt(mod(floor(t/${b/2}),${c.length}),${k+1}),sin(2*PI*${N[c[k]]*2}*t),${x})`; return x; });
  const kb = `mod(t,${b})`;
  const kick = `sin(2*PI*(45+90*exp(-35*${kb}))*${kb})*exp(-9*${kb})`;
  const hb = `mod(t+${b/2},${b})`;
  const hat = `(random(0)*2-1)*exp(-70*${hb})`;
  const padEnv = `(0.55+0.45*min(1,mod(t,${bar})/0.6))`;
  return `0.05*${padEnv}*(${pad})+0.16*${bass}*exp(-2.5*${kb})+${0.07*e.arp}*(${arp})*exp(-7*mod(t,${b/2}))+${0.45*e.kick}*${kick}+${0.06*e.hat}*${hat}`;
}
function gerar(nome, dur, saida) {
  const e = ESTILOS[nome];
  execFileSync('ffmpeg', ['-y','-loglevel','error','-f','lavfi','-i',`aevalsrc='${expr(e)}':s=44100:d=${dur}`,
    '-af',`lowpass=f=${e.lp},aecho=0.8:0.6:45|90:0.25|0.15,afade=t=in:d=0.5,loudnorm=I=-18:TP=-1.5`,'-ac','2',saida]);
}
module.exports = { ESTILOS, gerar };

