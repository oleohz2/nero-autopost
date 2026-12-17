# Nero no automático: Instagram todo dia, de graça

Este robô faz sozinho, todo dia, o conteúdo 3-3-3 da Assessoria Nero e publica no @assessorianero pela API oficial da Meta. Não usa Metricool, não gasta crédito do Claude e não tem assinatura.

## O que ele faz

| Horário (Brasília) | O que sai | De onde vem o texto |
|---|---|---|
| 04:00 | Gera tudo do dia (imagens + Reels) | – |
| 06:30, 07:00, 07:20 | 3 stories "Bom dia, doutor(a)" | Dólar e Selic do Banco Central + manchetes do dia (g1 e Agência Brasil), resumidas por uma IA grátis (Groq). Sem IA, usa os dados como vieram. Nunca inventa número: se a IA escrever um número que não está nas fontes, o texto dela é descartado. |
| 12:00 (seg, qua, sex) | 1 Reels de ~18 s | O carrossel do dia animado |
| 13:30, 14:30, 15:15 | 3 stories de melhoria de clínica (erro comum, dica, chamada para o direct) | Banco de 30 temas em `conteudo/temas.json` (1 mês sem repetir) |
| 19:00 | Carrossel de 4 slides no feed | Mesmo tema da tarde |
| 19:10, 20:00 | Story "post novo no feed" + story "amanhã cedo tem Bom dia, doutor(a)" | Fixo |

Identidade: fundo preto #0c0c0c, laranja #ff6a13, Anton nos títulos, Inter no texto, logo da Nero no topo.

## Quanto custa

Nada:
- **GitHub Actions**: grátis e sem limite de minutos em repositório público.
- **API do Instagram (Meta)**: grátis.
- **Groq** (IA dos textos da manhã): plano grátis, sem cartão. É opcional.

## Como ligar (uma vez só, cerca de 40 minutos)

### 1. Instagram e Facebook
O @assessorianero precisa ser conta profissional e estar ligado a uma Página do Facebook (dá pra conferir no Meta Business Suite > Configurações > Contas). Se a Página pedir "Autorização de publicação de Página", conclua antes.

### 2. App da Meta (grátis)
1. Em developers.facebook.com, crie um app do tipo **Empresa** com o Facebook de quem administra a Página.
2. Adicione o produto **Instagram** (API com login do Facebook). O app pode ficar em modo de desenvolvimento: como vocês são administradores do app e da conta, não precisa de análise da Meta.
3. No **Explorador da Graph API**, escolha o app e gere um token de usuário com as permissões: `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `business_management`.
4. Troque por um token longo (Ferramentas > Depurador de token de acesso > "Estender token de acesso").
5. Com o token longo, chame `me/accounts` e copie o `access_token` da Página da Nero. **Esse token de Página não expira.** Confira no Depurador: "Expira: Nunca".
6. Chame `{id-da-página}?fields=instagram_business_account` e copie o id. Esse é o `IG_USER_ID`.

### 3. Chave grátis da IA (opcional, recomendado)
Crie uma conta em console.groq.com e gere uma API key. Sem ela, os stories da manhã saem só com dólar, Selic e manchetes como vieram.

### 4. GitHub
1. Crie um repositório **público** chamado `nero-autopost` e suba todos os arquivos desta pasta (inclusive a pasta `.github`).
2. Em Settings > Secrets and variables > Actions, crie os segredos: `IG_USER_ID`, `IG_ACCESS_TOKEN` e (opcional) `LLM_API_KEY`. Os segredos não ficam visíveis no repositório público.
3. Em Settings > Actions > General, deixe "Workflow permissions" em **Read and write**.

### 5. Testar antes de publicar
1. Em Actions, desative por enquanto o fluxo **Publicar no Instagram** ("Disable workflow").
2. Rode **Gerar conteúdo do dia** em "Run workflow". Em uns 5 minutos aparece a pasta `saida/AAAA-MM-DD` com as imagens, o Reels e o `plano.json`. Confiram tudo.
3. Gostaram? Reative **Publicar no Instagram**. A partir daí ele publica sozinho.

### 6. Avisos de erro
Se algo falhar, o GitHub marca o fluxo em vermelho e manda e-mail (e notificação no app do GitHub no celular, se instalado). O motivo aparece no log e no `plano.json` (`ultimo_erro`). Cada item tenta até 3 vezes; se passar 3 horas do horário, ele desiste daquele item para não postar fora de contexto.

## Ajustes comuns
- **Horários e dias de Reels**: `config.json`.
- **Novos temas**: acrescente itens no `conteudo/temas.json` no mesmo formato. Uma vez por mês dá pra pedir ao Claude "mais 30 temas no padrão da Nero", o que gasta pouco.
- **Hashtags**: `config.json`.
- **Publicar à mão um dia**: apague o `plano.json` do dia ou mude o `status` de um item para `publicado`.

## O que a API não faz (limites da Meta)
- Stories saem sem enquete, caixinha, link ou música. Por isso os stories pedem "responde este story" e "me chama no direct" no próprio texto.
- O Reels sai sem música da biblioteca do Instagram (a API não acessa). Ele vai com áudio mudo.
- Limite da Meta: 100 publicações por dia pela API. A Nero usa 10.
- O GitHub pode atrasar os horários em alguns minutos nos momentos de pico. O robô confere a cada 10 minutos e publica o que já passou da hora.
- Repositório público sem nenhum commit por 60 dias tem os agendamentos pausados pelo GitHub. Como o robô faz commit todo dia, isso não acontece enquanto ele estiver rodando.
