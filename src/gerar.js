// Gera os 9 criativos do dia (e o Reels em seg/qua/sex) e grava saida/AAAA-MM-DD/plano.json.
// Uso: node src/gerar.js [AAAA-MM-DD]   (sem data = hoje no fuso de Brasília)
const fs = require('fs');
const path = require('path');
const config = require('../config.json');
const temas = require('../conteudo/temas.json');
const { stories, feed, S, F, abrir, salvarJpg, renderReel } = require('./render');
const { bancoCentral, manchetes } = require('./dados');
const { bomDia } = require('./textos');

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

    // NOITE: carrossel do feed
    const f = t.feed;
    const slides = [
      ['feed-1.jpg', feed.capa(f)],
      ['feed-2.jpg', feed.conteudo({ n: 1, ...f.slides[0] })],
      ['feed-3.jpg', feed.conteudo({ n: 2, ...f.slides[1] })],
      ['feed-4.jpg', feed.final({ pergunta: f.pergunta })],
    ];
    for (const [arq, html] of slides) await salvarJpg(browser, html, F.w, F.h, path.join(pasta, arq));
    const legenda = `${f.gancho}\n\n${f.slides[0].texto}\n\n${f.slides[1].texto}\n\n${f.pergunta} Conta aqui nos comentários.\n\nQuer ajuda para colocar isso em prática? Chama a gente no direct.\n\n${config.hashtags}`;
    itens.push({ id: 'feed', tipo: 'CAROUSEL', hora: H.feed, arquivos: slides.map((s) => s[0]), legenda, status: 'pendente' });

    const capaB64 = fs.readFileSync(path.join(pasta, 'feed-1.jpg')).toString('base64');
    await story('noite-1', stories.avisoFeed({ capaB64 }));
    await story('noite-2', stories.cta({ rotulo: 'Amanhã cedo', titulo: 'Tem Bom dia, doutor(a)', destaque: 'Bom dia, doutor(a)', texto: 'As notícias que mexem com a sua clínica, resumidas antes de você abrir as portas. Ativa as notificações.', botao: '@assessorianero' }));

    // REELS: seg, qua e sex — o carrossel do dia animado
    if (config.dias_reels.includes(semana)) {
      const cenas = [
        { rotulo: f.rotulo, titulo: f.titulo, destaque: f.destaque },
        { rotulo: '01', titulo: f.slides[0].titulo, texto: f.slides[0].texto },
        { rotulo: '02', titulo: f.slides[1].titulo, texto: f.slides[1].texto },
        { rotulo: 'Assessoria Nero', titulo: 'Manda NERO no direct', destaque: 'NERO', texto: f.pergunta },
      ];
      await renderReel(browser, cenas, path.join(pasta, 'reel.mp4'), path.join(pasta, '_quadros'));
      const legReel = `${f.gancho}\n\n${f.subtitulo}\n\n${f.pergunta}\n\nManda NERO no direct.\n\n${config.hashtags}`;
      itens.push({ id: 'reel', tipo: 'REEL', hora: H.reel, arquivos: ['reel.mp4'], legenda: legReel, status: 'pendente' });
    }
  } finally {
    await browser.close();
  }

  itens.sort((a, b) => a.hora.localeCompare(b.hora));
  const plano = { data: D, tema: t.tema, textos_manha: bd.origem, itens };
  fs.writeFileSync(path.join(pasta, 'plano.json'), JSON.stringify(plano, null, 2));
  console.log(`Plano de ${D} pronto: ${itens.length} itens, tema "${t.tema}", manhã via ${bd.origem}.`);
}

main().catch((e) => { console.error('ERRO ao gerar:', e); process.exit(1); });
