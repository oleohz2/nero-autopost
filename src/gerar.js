// Gera os stories do dia e o Reels diário e grava saida/AAAA-MM-DD/plano.json.
// Uso: node src/gerar.js [AAAA-MM-DD]   (sem data = hoje no fuso de Brasília)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const config = require('../config.json');
const temas = require('../conteudo/temas.json');
const { stories, feed, S, F, abrir, salvarJpg, renderReel } = require('./render');
const { bancoCentral, manchetes } = require('./dados');
const { bomDia } = require('./textos');
const { fazerReel } = require('./reel');

const fuso = config.fuso;
function hojeISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

async function main() {
  const D = process.argv[2] || hojeISO();
  const dia = new Date(`${D}T12:00:00-03:00`);
  const semana = dia.getUTCDay(); // 0 = domingo
  const dataExtenso = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, weekday: 'long', day: 'numeric', month: 'long' }).format(dia);
  const dataCurta = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, weekday: 'long', day: '2-digit', month: '2-digit' }).format(dia);
  const ontemCurto = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit' }).format(new Date(dia - 864e5));

  const pasta = path.join(__dirname, '..', 'saida', D);
  if (fs.existsSync(path.join(pasta, 'plano.json')) && !process.env.REFAZER) {
    console.log(`Já existe plano para ${D}. Nada a fazer.`);
    return;
  }
  fs.mkdirSync(pasta, { recursive: true });

  // Tema do dia: gira pelo banco (30 temas = 1 mês sem repetir).
  const idx = Math.floor(dia.getTime() / 864e5) % temas.length;
  const t = temas[idx];

  const bc = await bancoCentral();
  const noticias = await manchetes(config.rss);
  const bd = await bomDia({ bc, noticias, dataExtenso, ontemCurto });

  const H = config.horarios;
  const itens = [];
  const browser = await abrir();
  const story = async (id, html) => {
    const arq = `${id}.jpg`;
    await salvarJpg(browser, html, S.w, S.h, path.join(pasta, arq));
    itens.push({ id, tipo: 'STORY', hora: H[id], arquivos: [arq], status: 'pendente' });
  };

  try {
    // MANHÃ: série fixa "Bom dia, doutor(a)"
    await story('manha-1', stories.bomdia({ data: dataCurta }));
    if (bd.itens.length) {
      await story('manha-2', stories.lista({ rotulo: 'Enquanto você dormia', titulo: 'O que você precisa saber', destaque: 'precisa saber', itens: bd.itens }));
    } else {
      // Sem notícia confirmada: checklist fixo, nunca um fato inventado.
      await story('manha-2', stories.passos({ rotulo: 'Antes de abrir a clínica', titulo: 'Checklist da manhã', destaque: 'manhã', passos: ['Confira a agenda de hoje e os encaixes', 'Confirme quem ainda não respondeu', 'Responda os directs e o WhatsApp da noite'] }));
    }
    await story('manha-3', stories.texto({ rotulo: 'O que isso muda na sua clínica', titulo: bd.principal, texto: bd.oQueMuda, rodape: 'Responde este story e me conta: isso afeta a sua clínica?' }));

    // TARDE: melhoria de clínica (tema do dia)
    await story('tarde-1', stories.texto({ rotulo: 'Erro comum', titulo: t.erro.titulo, texto: t.erro.texto }));
    await story('tarde-2', stories.passos({ rotulo: 'Dica para aplicar hoje', titulo: t.dica.titulo, passos: t.dica.passos }));
    await story('tarde-3', stories.cta({ rotulo: 'Assessoria Nero', titulo: 'Quer que a gente olhe a sua clínica?', destaque: 'sua clínica', texto: 'Manda PERFIL no direct que a gente analisa o Instagram da sua clínica e te diz o que melhorar primeiro.', botao: 'Me chama no direct' }));

    // NOITE: o feed agora é editorial (fotos e tweets), feito pelo src/editorial.py depois deste script.
    const f = t.feed;
    await story('noite-2', stories.cta({ rotulo: 'Amanhã cedo', titulo: 'Tem Bom dia, doutor(a)', destaque: 'Bom dia, doutor(a)', texto: 'As notícias que mexem com a sua clínica, resumidas antes de você abrir as portas. Ativa as notificações.', botao: '@assessorianero' }));

    // REELS: todo dia no horário do config — o tema do dia animado, com narração e música
    if (config.dias_reels.includes(semana)) {
      const r = await fazerReel(browser, f, pasta, Math.floor(dia.getTime() / 864e5));
      // GANCHO: nos dias marcados em conteudo/ganchos.json, abre o Reels com um vídeo real (batida ou queda).
      // Se der qualquer erro, o Reels sai como sempre, sem gancho.
      let gancho = { gancho: false };
      try {
        const out = execFileSync('python', [path.join(__dirname, 'gancho.py'), 'aplicar', path.join(pasta, 'reel.mp4'), D], { encoding: 'utf8', timeout: 10 * 60 * 1000 });
        gancho = JSON.parse(out.trim().split('\n').pop());
      } catch (e) {
        console.warn('Gancho não entrou hoje, Reels segue sem ele:', e.message);
      }
      const credito = gancho.credito ? `\n\n${gancho.credito}` : '';
      const legReel = `${f.gancho}\n\n${f.subtitulo}\n\nMarketing para clínicas em Brasília: Instagram, Google e anúncios para atrair pacientes novos.\n\nAssessoria Nero\n\n${config.hashtags}${credito}`;
      itens.push({ id: 'reel', tipo: 'REEL', hora: H.reel, arquivos: ['reel.mp4'], legenda: legReel, status: 'pendente', narracao: r.narracao, voz: r.voz, musica: r.musica, gancho: gancho.gancho ? gancho.video : null });
    }
  } finally {
    await browser.close();
  }

  // POSTS AGENDADOS: conteúdos aprovados à parte (conteudo/agendados.json) entram no dia marcado
  itens.push(...require('./agendados')(D, pasta));

  itens.sort((a, b) => a.hora.localeCompare(b.hora));
  const plano = { data: D, tema: t.tema, textos_manha: bd.origem, itens };
  fs.writeFileSync(path.join(pasta, 'plano.json'), JSON.stringify(plano, null, 2));
  console.log(`Plano de ${D} pronto: ${itens.length} itens, tema "${t.tema}", manhã via ${bd.origem}.`);
}

main().catch((e) => { console.error('ERRO ao gerar:', e); process.exit(1); });
