// Busca números oficiais (Banco Central) e manchetes (RSS). Tudo grátis e sem chave.
const TIMEOUT = 15000;

async function get(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'nero-autopost/1.0' } });
    if (!r.ok) throw new Error(`${r.status} em ${url}`);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

const brl = (n, casas = 2) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

// Dólar (PTAX venda, série 1) e Selic meta (série 432) do SGS do Banco Central.
async function bancoCentral() {
  const out = {};
  try {
    const d = JSON.parse(await get('https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/2?formato=json'));
    const [ant, ult] = d;
    out.dolar = { valor: brl(parseFloat(ult.valor), 2), data: ult.data };
    const v = parseFloat(ult.valor), a = parseFloat(ant.valor);
    out.dolar.variacao = v > a ? 'subiu' : v < a ? 'caiu' : 'ficou estável';
  } catch (e) { console.warn('BCB dólar falhou:', e.message); }
  try {
    const s = JSON.parse(await get('https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json'));
    out.selic = { valor: brl(parseFloat(s[0].valor), 2), data: s[0].data };
  } catch (e) { console.warn('BCB Selic falhou:', e.message); }
  return out;
}

function limpar(s) {
  return String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}

async function manchetes(fontes, horas = 30) {
  const lista = [];
  const limite = Date.now() - horas * 3600 * 1000;
  for (const f of fontes) {
    try {
      const xml = await get(f.url);
      for (const m of xml.matchAll(/<item[\s\S]*?<\/item>/g)) {
        const it = m[0];
        const titulo = limpar((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
        const link = limpar((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
        const data = Date.parse(limpar((it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]));
        if (titulo && (!data || data >= limite)) lista.push({ titulo, link, fonte: f.nome.replace(/ (Economia|Saúde)$/, '') });
      }
    } catch (e) { console.warn(`RSS ${f.nome} falhou:`, e.message); }
  }
  return lista.slice(0, 40);
}

module.exports = { bancoCentral, manchetes };
