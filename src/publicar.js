// Publica no Instagram (API oficial da Meta, grátis) os itens do plano de hoje cujo horário já chegou.
// Roda a cada 10 minutos. Não publica nada duas vezes: marca cada item no plano.json.
// Variáveis: IG_USER_ID, IG_ACCESS_TOKEN, MEDIA_BASE_URL (opcional), DRY_RUN=1 (só simula).
const fs = require('fs');
const path = require('path');
const config = require('../config.json');

const V = config.graph_version;
const API = `https://graph.facebook.com/${V}`;
const { IG_USER_ID, IG_ACCESS_TOKEN, DRY_RUN } = process.env;
const BASE = process.env.MEDIA_BASE_URL || `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/main/saida`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function agoraBrasilia() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: config.fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
const emMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

async function api(metodo, caminho, params = {}) {
  const url = new URL(`${API}/${caminho}`);
  const body = new URLSearchParams({ ...params, access_token: IG_ACCESS_TOKEN });
  let r;
  if (metodo === 'GET') { for (const [k, v] of body) url.searchParams.set(k, v); r = await fetch(url); } else { r = await fetch(url, { method: 'POST', body }); }
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`${caminho}: ${j.error ? j.error.message : r.status}`);
  return j;
}

async function esperarPronto(id, maxSeg = 300) {
  for (let s = 0; s < maxSeg; s += 10) {
    const { status_code } = await api('GET', id, { fields: 'status_code' });
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`container ${id} ${status_code}`);
    await sleep(10000);
  }
  throw new Error(`container ${id} não ficou pronto em ${maxSeg}s`);
}

async function publicar(item, data) {
  const url = (arq) => `${BASE}/${data}/${arq}`;
  let criacao;
  if (item.tipo === 'STORY') {
    criacao = (await api('POST', `${IG_USER_ID}/media`, { media_type: 'STORIES', image_url: url(item.arquivos[0]) })).id;
  } else if (item.tipo === 'CAROUSEL') {
    const filhos = [];
    for (const a of item.arquivos) filhos.push((await api('POST', `${IG_USER_ID}/media`, { image_url: url(a), is_carousel_item: 'true' })).id);
    for (const f of filhos) await esperarPronto(f, 120);
    criacao = (await api('POST', `${IG_USER_ID}/media`, { media_type: 'CAROUSEL', children: filhos.join(','), caption: item.legenda })).id;
  } else if (item.tipo === 'IMAGE') {
    criacao = (await api('POST', `${IG_USER_ID}/media`, { image_url: url(item.arquivos[0]), caption: item.legenda })).id;
  } else if (item.tipo === 'REEL') {
    criacao = (await api('POST', `${IG_USER_ID}/media`, { media_type: 'REELS', video_url: url(item.arquivos[0]), caption: item.legenda, share_to_feed: 'true' })).id;
  } else throw new Error(`tipo desconhecido ${item.tipo}`);
  await esperarPronto(criacao);
  const pub = await api('POST', `${IG_USER_ID}/media_publish`, { creation_id: criacao });
  return pub.id;
}

async function main() {
  const { data, min } = agoraBrasilia();
  const arq = path.join(__dirname, '..', 'saida', data, 'plano.json');
    if (!fs.existsSync(arq)) {
    // De madrugada o plano do dia ainda não foi gerado: isso é normal, não é erro.
    const primeiro = Object.values(config.horarios).sort()[0];
    if (min < emMin(primeiro)) { console.log(`Ainda sem plano para ${data}; nada para publicar antes das ${primeiro}.`); return; }
    console.error(`ERRO: não existe plano para ${data} (a geração da madrugada falhou?).`);
    process.exit(1);
  }
  const plano = JSON.parse(fs.readFileSync(arq, 'utf8'));
  const falhas = [];

  for (const item of plano.itens) {
    if (item.status === 'publicado' || item.status === 'perdido') continue;
    const h = emMin(item.hora);
    if (h > min) continue; // ainda não é hora
    if (min - h > config.janela_atraso_min) { item.status = 'perdido'; falhas.push(`${item.id} passou da hora`); continue; }
    if ((item.tentativas || 0) >= 3) continue;
    if (DRY_RUN) { console.log(`[simulação] publicaria ${item.id} (${item.tipo}) das ${item.hora}`); continue; }
    try {
      item.ig_media_id = await publicar(item, data);
      item.status = 'publicado';
      item.publicado_em = new Date().toISOString();
      console.log(`Publicado ${item.id} (${item.tipo}) -> ${item.ig_media_id}`);
    } catch (e) {
      item.tentativas = (item.tentativas || 0) + 1;
      item.ultimo_erro = e.message;
      falhas.push(`${item.id}: ${e.message}`);
      console.error(`Falhou ${item.id}: ${e.message}`);
    }
  }
  if (!DRY_RUN) fs.writeFileSync(arq, JSON.stringify(plano, null, 2));
  // Sair com erro faz o GitHub mandar e-mail/notificação para vocês.
  if (falhas.length) { console.error('ERRO:', falhas.join(' | ')); process.exit(1); }
}

main().catch((e) => { console.error('ERRO ao publicar:', e); process.exit(1); });
