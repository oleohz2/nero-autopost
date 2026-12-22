// Monta o Reels do tema: telas animadas + narração + música. Nenhum Reels sai mudo.
const fs = require('fs');
const path = require('path');
const { renderReel } = require('./render');
const { narrar, escolherMusica, montarTrilha } = require('./audio');
const nomesEstilos = Object.keys(require('./musica').ESTILOS);

function cenasEFalas(f) {
  const cenas = [
    { rotulo: f.rotulo, titulo: f.titulo, destaque: f.destaque },
    { rotulo: '01', titulo: f.slides[0].titulo, texto: f.slides[0].texto },
    { rotulo: '02', titulo: f.slides[1].titulo, texto: f.slides[1].texto },
    { rotulo: 'Assessoria Nero', titulo: 'Manda NERO no direct', destaque: 'NERO', texto: f.pergunta },
  ];
  // Frases curtas e pontuadas: a pontuação é o que dá as pausas naturais da voz.
  const falas = [
    f.titulo,
    `${f.slides[0].titulo}. ${f.slides[0].texto}`,
    `${f.slides[1].titulo}. ${f.slides[1].texto}`,
    'Quer isso funcionando na sua clínica? Manda NERO no direct.',
  ];
  return { cenas, falas };
}

async function fazerReel(browser, f, pasta, seed, { voz, arquivo = 'reel.mp4', estilo } = {}) {
  const { cenas, falas } = cenasEFalas(f);
  const tmpAudio = path.join(pasta, `_audio-${path.parse(arquivo).name}`);
  const vozes = await narrar(falas, tmpAudio, voz);
  const duracoes = vozes ? vozes.map((v) => Math.max(3.5, v.seg + 0.9)) : cenas.map(() => 4.5);
  const musica = escolherMusica(seed);
  const saidaAudio = path.join(tmpAudio, 'trilha.m4a');
  let trilha;
  try {
    trilha = montarTrilha({ vozes, duracoes, musica, saida: saidaAudio, tmp: tmpAudio, seed, estilo });
  } catch (e) {
    console.warn('Trilha com voz falhou, seguindo só com música:', e.message);
    trilha = montarTrilha({ vozes: null, duracoes: cenas.map(() => 4.5), musica, saida: saidaAudio, tmp: tmpAudio, seed, estilo });
  }
  await renderReel(browser, cenas, path.join(pasta, arquivo), path.join(pasta, `_quadros-${path.parse(arquivo).name}`),
    { duracoes: vozes ? duracoes : cenas.map(() => 4.5), trilha });
  fs.rmSync(tmpAudio, { recursive: true, force: true });
  return { narracao: !!vozes, voz: vozes ? vozes.voz : null, musica: musica ? path.basename(musica) : `trilha do robô (${estilo || nomesEstilos[seed % nomesEstilos.length]})` };
}

module.exports = { fazerReel, cenasEFalas };
