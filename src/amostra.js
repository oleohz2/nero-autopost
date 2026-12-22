// Gera Reels de amostra, um com cada estilo de música feita pelo robô, para ouvir antes de subir.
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
    // Uma amostra por estilo de música, todas com a voz principal do config.
    for (const estilo of Object.keys(require('./musica').ESTILOS)) {
      const arquivo = `reel-musica-${estilo}.mp4`;
      const r = await fazerReel(browser, f, pasta, 0, { voz: config.reels.voz, arquivo, estilo });
      console.log(`${arquivo}: narração ${r.narracao ? 'com ' + r.voz : 'falhou'}, música ${r.musica}`);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('ERRO na amostra:', e); process.exit(1); });
