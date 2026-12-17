// Escreve os textos do "Bom dia, doutor(a)" com uma IA grátis (Groq por padrão,
// qualquer API compatível com OpenAI serve). Sem chave ou se a IA falhar, usa um texto pronto.
const config = require('../config.json');

function numeros(s) {
  return (String(s).match(/\d+[\d.,]*/g) || []).map((n) => n.replace(/[.,]$/, ''));
}

// Recusa qualquer número que não esteja nas fontes (a IA não pode inventar dado).
function semNumeroInventado(saida, entrada) {
  const ok = new Set(numeros(entrada));
  return numeros(saida).every((n) => ok.has(n));
}

async function chamarIA(prompt) {
  const key = process.env.LLM_API_KEY;
  if (!key) return null;
  const base = process.env.LLM_BASE_URL || config.llm.base_url_padrao;
  const model = process.env.LLM_MODEL || config.llm.modelo_padrao;
  const r = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model, temperature: 0.4, response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Você escreve stories curtos em português do Brasil para a Assessoria Nero, que ajuda donos de clínicas em Brasília. Responda só com JSON válido.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!r.ok) throw new Error(`IA respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return JSON.parse(j.choices[0].message.content);
}

async function bomDia({ bc, noticias, dataExtenso, ontemCurto }) {
  const fatos = [];
  if (bc.dolar) fatos.push({ texto: `Dólar (PTAX) em ${bc.dolar.data}: R$ ${bc.dolar.valor}, ${bc.dolar.variacao} em relação ao dia anterior`, fonte: 'Banco Central' });
  if (bc.selic) fatos.push({ texto: `Selic (meta) em ${bc.selic.valor}% ao ano`, fonte: 'Banco Central' });

  const entrada = JSON.stringify({ fatos, noticias: noticias.slice(0, 30) });
  const prompt = `Hoje é ${dataExtenso}. Abaixo estão fatos oficiais e manchetes publicadas desde ontem (${ontemCurto}).
${entrada}

Tarefa:
1. Escolha as 3 informações mais úteis para um dono de clínica (economia, saúde, Brasília/DF, redes sociais e tecnologia). Pode usar os fatos oficiais.
2. Reescreva cada uma em até 95 caracteres, com suas palavras, sem acrescentar nada que não esteja na manchete. Guarde a fonte.
3. Para a mais importante, escreva "o_que_muda": até 230 caracteres explicando o que isso muda na rotina de uma clínica, em tom direto e prático.
Regras: não invente números, datas, nomes nem fatos. Só use números que aparecem acima. Nada de política partidária, crime ou tragédia.
Formato: {"itens":[{"texto":"...","fonte":"..."}],"principal":"título curto da mais importante (até 60 caracteres)","o_que_muda":"..."}`;

  try {
    const r = await chamarIA(prompt);
    if (r && Array.isArray(r.itens) && r.itens.length >= 2 && r.o_que_muda) {
      const tudo = JSON.stringify(r);
      if (semNumeroInventado(tudo, entrada + dataExtenso + ontemCurto)) {
        return {
          itens: r.itens.slice(0, 3).map((i) => ({ texto: String(i.texto).slice(0, 110), fonte: String(i.fonte || '').slice(0, 40) })),
          principal: String(r.principal || 'A notícia do dia').slice(0, 70),
          oQueMuda: String(r.o_que_muda).slice(0, 260),
          origem: 'ia',
        };
      }
      console.warn('IA trouxe número que não está nas fontes; usando texto pronto.');
    }
  } catch (e) { console.warn('IA falhou:', e.message); }

  // Texto pronto (sem IA): só fatos oficiais e manchetes como vieram.
  const itens = [...fatos];
  for (const n of noticias) { if (itens.length >= 3) break; itens.push({ texto: n.titulo.slice(0, 110), fonte: n.fonte }); }
  return {
    itens,
    principal: bc.dolar ? `O dólar ${bc.dolar.variacao}` : 'Comece o dia com a agenda confirmada',
    oQueMuda: bc.dolar
      ? 'Câmbio mexe no preço de insumos, materiais e equipamentos importados. Vale acompanhar os custos e reforçar a captação de pacientes particulares.'
      : 'Antes de abrir, confira as consultas de hoje e confirme quem ainda não respondeu. Agenda confirmada é faturamento protegido.',
    origem: 'reserva',
  };
}

module.exports = { bomDia };
