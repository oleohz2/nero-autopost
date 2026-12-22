// Gera Reels de amostra, um com cada voz de config.reels.vozes_amostra, para ouvir antes de escolher.
// Não publica nada e não mexe nos planos do dia. Uso: node src/amostra.js
const fs = require('fs');
const path = require('path');
const config = require('../config.json');
const temas = require('../conteudo/temas.json');
const { abrir } = require('./render');
const { fazerReel } = require('./reel');

(async () => {
  const pasta = path.join(__dirname, '..', 'amostras');
  fs.mkdirSync(pasta, { recursive: true });
  const f = temas[0].feed;
  const browser = await abrir();
  try {
    for (const voz of config.reels.vozes_amostra) {
      const arquivo = `reel-${voz.replace(/^pt-BR-|Neural$/g, '')}.mp4`;
      const r = await fazerReel(browser, f, pasta, 0, { voz, arquivo });
      console.log(`${arquivo}: narração ${r.narracao ? 'com ' + r.voz : 'falhou'}, música ${r.musica}`);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('ERRO na amostra:', e); process.exit(1); });
