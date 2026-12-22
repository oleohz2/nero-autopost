// Narração e trilha dos Reels. Tudo com fallback: se a voz ou a música falharem,
// o Reels sai do mesmo jeito (só com música, ou mudo), e o post nunca quebra.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const config = require('../config.json');

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, ...opts }).toString();
const duracao = (arq) => parseFloat(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arq]));

// 1) Narração grátis com as vozes neurais da Microsoft (pacote edge-tts).
//    Se NARRACAO_ELEVENLABS_KEY existir, usa ElevenLabs (pago, voz mais humana).
async function narrar(textos, pasta, vozEscolhida) {
  const cfg = config.reels || {};
  if (cfg.narracao === false) return null;
  fs.mkdirSync(pasta, { recursive: true });
  const arquivos = [];
  try {
    for (let i = 0; i < textos.length; i++) {
      const out = path.join(pasta, `voz-${i}.mp3`);
      if (process.env.ELEVENLABS_API_KEY && cfg.voz_elevenlabs) {
        const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${cfg.voz_elevenlabs}`, {
          method: 'POST',
          headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
          body: JSON.stringify({ text: textos[i], model_id: 'eleven_multilingual_v2' }),
        });
        if (!r.ok) throw new Error(`ElevenLabs ${r.status}`);
        fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
      } else {
        // Tenta a voz escolhida; se ela não existir mais, cai para as reservas.
        const tentativas = [vozEscolhida || cfg.voz, ...(cfg.vozes_reserva || ['pt-BR-AntonioNeural'])].filter(Boolean);
        let ok = false, ultimoErro;
        for (const v of tentativas) {
          try {
            run('edge-tts', ['--voice', v, `--rate=${cfg.velocidade || '+0%'}`, `--pitch=${cfg.tom || '+0Hz'}`, '--text', textos[i], '--write-media', out]);
            if (fs.statSync(out).size > 1000) { ok = true; arquivos.voz = v; break; }
          } catch (e) { ultimoErro = e; }
        }
        if (!ok) throw ultimoErro || new Error('voz vazia');
      }
      arquivos.push({ arq: out, seg: duracao(out) });
    }
    return arquivos;
  } catch (e) {
    console.warn('Narração falhou, Reels segue sem voz:', e.message);
    return null;
  }
}

// 2) Música: um arquivo de assets/musicas/, trocando a cada Reels.
function escolherMusica(seed) {
  const dir = path.join(__dirname, '..', 'assets', 'musicas');
  if (!fs.existsSync(dir)) return null;
  const lista = fs.readdirSync(dir).filter((f) => /\.(mp3|m4a|wav)$/i.test(f)).sort();
  return lista.length ? path.join(dir, lista[seed % lista.length]) : null;
}

// 2b) Trilha reserva gerada na hora (acordes suaves), para nenhum Reels sair mudo
//     mesmo sem arquivo de música. É feita pelo próprio robô, então não tem direitos autorais.
function trilhaReserva(total, saida) {
  const acordes = [[220, 261.63, 329.63], [174.61, 220, 261.63], [261.63, 329.63, 392], [196, 246.94, 293.66]];
  const seg = 2.5;
  const termo = (fs_) => fs_.map((f) => `sin(2*PI*${f}*t)`).join('+');
  let expr = '0';
  for (let i = acordes.length - 1; i >= 0; i--) {
    expr = `if(lt(mod(t,${seg * acordes.length}),${seg * (i + 1)}),${termo(acordes[i])}+0.6*sin(2*PI*${acordes[i][0] / 2}*t),${expr})`;
  }
  const env = `(0.35+0.65*min(1,mod(t,${seg})/0.4))*exp(-0.25*mod(t,${seg}))`;
  run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `aevalsrc='0.09*${env}*(${expr})':s=44100:d=${total}`,
    '-af', 'lowpass=f=2200,aecho=0.8:0.7:60|120:0.35|0.25,volume=2.2', '-ac', '2', saida]);
  return saida;
}

// 3) Junta voz (cada cena começa junto com a sua tela) + música baixinha por baixo.
function montarTrilha({ vozes, duracoes, musica, saida, tmp }) {
  const total = duracoes.reduce((a, b) => a + b, 0);
  const cfg = config.reels || {};
  const partes = [];
  let narr = null;
  if (vozes) {
    duracoes.forEach((d, i) => {
      const p = path.join(tmp, `cena-${i}.wav`);
      // 0,3 s de respiro no início da cena, depois a voz, e silêncio até o fim da cena
      run('ffmpeg', ['-y', '-loglevel', 'error', '-i', vozes[i].arq, '-af', `adelay=300|300,apad=whole_dur=${d}`, '-t', String(d), '-ar', '44100', '-ac', '2', p]);
      partes.push(p);
    });
    const lista = path.join(tmp, 'lista.txt');
    fs.writeFileSync(lista, partes.map((p) => `file '${p}'`).join('\n'));
    narr = path.join(tmp, 'narracao.wav');
    run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', narr]);
  }
  if (!musica) musica = trilhaReserva(total + 1, path.join(tmp, 'reserva.wav'));
  const volMusica = vozes ? (cfg.volume_musica_com_voz ?? 0.12) : (cfg.volume_musica_sem_voz ?? 0.35);
  const fadeOut = Math.max(0, total - 1.5).toFixed(2);
  if (narr && musica) {
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', narr, '-stream_loop', '-1', '-i', musica, '-filter_complex',
      `[1:a]atrim=0:${total},asetpts=N/SR/TB,volume=${volMusica},afade=t=in:d=0.6,afade=t=out:st=${fadeOut}:d=1.5[m];[0:a][m]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]`,
      '-map', '[a]', '-t', String(total), '-ar', '44100', '-ac', '2', saida]);
  } else if (narr) {
    fs.copyFileSync(narr, saida);
  } else if (musica) {
    run('ffmpeg', ['-y', '-loglevel', 'error', '-stream_loop', '-1', '-i', musica, '-af',
      `atrim=0:${total},asetpts=N/SR/TB,volume=${volMusica},afade=t=in:d=0.6,afade=t=out:st=${fadeOut}:d=1.5,loudnorm=I=-20:TP=-1.5:LRA=11`,
      '-t', String(total), '-ar', '44100', '-ac', '2', saida]);
  } else {
    // Regra da Nero: nenhum Reels sai mudo. Sem voz e sem música, usa a trilha reserva.
    trilhaReserva(total, saida);
  }
  return saida;
}

module.exports = { narrar, escolherMusica, montarTrilha, trilhaReserva, duracao };
